<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Contracts\ExternalNotificationChannel;
use App\Modules\Engagement\Services\NotificationService;
use App\Shared\Notifications\NotificationReceipt;
use Illuminate\Support\Facades\DB;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

/**
 * V2.5 M18: a notification is an identifier and a task, never an
 * authorization bypass or a copy of payroll amounts. A retry is idempotent at
 * the business-event level.
 */
final class V25NotificationLinkAndRetryTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_notification_payloads_carry_no_payroll_amounts_and_link_rechecks_revocation(): void
    {
        $fixture = $this->workforceFixture();
        $channel = new RetryReceiptChannel;
        $this->app->instance(ExternalNotificationChannel::class, $channel);

        $service = $this->app->make(NotificationService::class);
        $ids = $service->notify(
            [$fixture['user_a_id']],
            'PAYSLIP_PUBLISHED',
            ['payslip_id' => 901],
            eventKey: 'v25-payslip-901',
        );

        $row = DB::table('notifications')->where('id', $ids[0])->first();
        $payload = json_decode((string) $row->payload_json, true, 512, JSON_THROW_ON_ERROR);
        $this->assertSame(['payslip_id' => 901], $payload);
        $encoded = json_encode($payload, JSON_THROW_ON_ERROR);
        foreach (['gross', 'net', 'amount', 'cents', 'currency'] as $forbidden) {
            $this->assertStringNotContainsString($forbidden, $encoded);
        }

        // The old notification row is not authority: once the target is no
        // longer valid, the inbox hides the payload and mark-read 404s.
        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $visible = $this->getJson('/v1/engagement/notifications')->assertOk()->json('data.0');
        $this->assertFalse((bool) $visible['valid']);
        $this->assertSame([], $visible['payload']);

        DB::table('notifications')->where('id', $ids[0])->update([
            'payload_json' => json_encode(['payslip_id' => 901], JSON_THROW_ON_ERROR),
            'read_at' => null,
        ]);
        // No published payslip exists for this id, so the owning domain
        // invalidates the old link rather than trusting the stored payload.
        $this->postJson('/v1/engagement/notifications/'.$visible['id'].'/read')->assertNotFound();
    }

    public function test_retrying_the_same_business_event_does_not_duplicate_notification_or_delivery(): void
    {
        $fixture = $this->workforceFixture();
        $channel = new RetryReceiptChannel;
        $this->app->instance(ExternalNotificationChannel::class, $channel);
        $service = $this->app->make(NotificationService::class);

        $first = $service->notify(
            [$fixture['user_a_id']],
            'APPROVAL_PENDING',
            ['case_id' => 9901],
            eventKey: 'v25-retry-event',
        );
        $second = $service->notify(
            [$fixture['user_a_id']],
            'APPROVAL_PENDING',
            ['case_id' => 9901],
            eventKey: 'v25-retry-event',
        );

        $this->assertSame($first, $second);
        $this->assertSame(1, DB::table('notifications')->count());
        $this->assertSame(1, DB::table('notification_deliveries')->count());
        $this->assertCount(1, $channel->calls);
    }
}

final class RetryReceiptChannel implements ExternalNotificationChannel
{
    /** @var list<array{type: string, user_id: int, payload: array<string, mixed>}> */
    public array $calls = [];

    public function channel(): string
    {
        return 'LOG_STUB';
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    public function send(string $type, int $userId, array $payload): NotificationReceipt
    {
        $this->calls[] = ['type' => $type, 'user_id' => $userId, 'payload' => $payload];

        return NotificationReceipt::delivered('v25-receipt-'.count($this->calls));
    }
}
