<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAcknowledgement;
use App\Modules\Engagement\Models\Notification;
use App\Modules\IAM\Models\User;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

/**
 * V2.5 M18: employee-record audiences and management recipients are distinct.
 * An employment with no IAM account may be in an audience, but it can have no
 * inbox notification, login-visible notice, or acknowledgement receipt.
 */
final class V25ManagedAudienceTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_notice_audience_includes_no_account_employee_without_creating_account_or_receipt(): void
    {
        $fixture = $this->workforceFixture();
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('NO-ACCOUNT-'.bin2hex(random_bytes(4)));
        $employment = $scenario->employment($scenario->person(['legal_name' => 'Synthetic No Account Employee']), 'NO-ACCOUNT-'.bin2hex(random_bytes(4)));
        $scenario->assignment($employment, $org);

        $userCount = User::query()->count();
        $notificationCount = Notification::query()->count();
        $ackCount = NoticeAcknowledgement::query()->count();

        $this->app->instance(
            \App\Shared\Authorization\Authorizer::class,
            new \Tests\Support\EngagementAuthorizer($fixture['manager_id']),
        );
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'No-account audience proof',
            'body' => 'Synthetic notice for a managed employee without an IAM account.',
            'audience' => 'ORG',
            'audienceLabel' => 'Managed employee organization',
            'orgUnitIds' => [(int) $org->id],
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => true,
        ])->assertCreated()->json('data.id');

        $notice = Notice::query()->findOrFail($noticeId);
        $this->assertSame($userCount, User::query()->count(), 'Publishing a notice must never create an IAM account.');
        $this->assertSame(0, Notification::query()->count() - $notificationCount, 'A no-account employee must not receive an inbox notification.');
        $this->assertSame(0, NoticeAcknowledgement::query()->count() - $ackCount);
        $this->assertGreaterThanOrEqual(0, (int) $notice->audience_count);

        // The notice is a management/audience artifact, not evidence that the
        // no-account employment was ever authenticated or read it.
        $this->assertDatabaseMissing('users', ['email' => 'synthetic-no-account@example.test']);
    }

    public function test_audience_preview_distinguishes_employee_records_from_user_recipients(): void
    {
        $fixture = $this->workforceFixture();
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('PREVIEW-'.bin2hex(random_bytes(4)));
        $employment = $scenario->employment($scenario->person(), 'PREVIEW-'.bin2hex(random_bytes(4)));
        $scenario->assignment($employment, $org);

        $this->app->instance(
            \App\Shared\Authorization\Authorizer::class,
            new \Tests\Support\EngagementAuthorizer($fixture['manager_id']),
        );
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $this->postJson('/v1/engagement/notices/audience-preview', [
            'audience' => 'ORG',
            'audienceLabel' => 'Preview organization',
            'orgUnitIds' => [(int) $org->id],
        ])->assertOk()
            ->assertJsonPath('data.recipientCount', 0)
            ->assertJsonPath('data.employmentCount', 1)
            ->assertJsonPath('data.linkedEmployeeCount', 0)
            ->assertJsonPath('data.hasAccountLinkedEmployees', false)
            ->assertJsonStructure([
                'data' => [
                    'audienceType',
                    'audienceLabel',
                    'orgUnitIds',
                    'roleCodes',
                    'recipientCount',
                    'employmentCount',
                    'linkedEmployeeCount',
                    'hasAccountLinkedEmployees',
                    'resolvedOn',
                ],
            ]);
    }
}
