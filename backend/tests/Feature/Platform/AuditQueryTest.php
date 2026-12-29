<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Modules\IAM\Models\AuthEvent;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Time\Contracts\TimeActor;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\Time\TimeHttpTestCase;
use Tests\Support\Time\TimeTestFixtures;

final class AuditQueryTest extends TimeHttpTestCase
{
    public function test_audit_query_filters_server_side_and_export_is_whitelisted(): void
    {
        AuthEvent::query()->create([
            'user_id' => 15,
            'event_type' => 'login',
            'result' => 'SUCCESS',
            'request_id' => 'req-audit-1',
            'metadata_json' => ['ip' => '127.0.0.1'],
            'occurred_at' => '2026-11-15 08:00:00',
        ]);
        AuthEvent::query()->create([
            'user_id' => 16,
            'event_type' => 'login',
            'result' => 'FAILURE',
            'request_id' => 'req-audit-2',
            'metadata_json' => ['ip' => '127.0.0.2'],
            'occurred_at' => '2026-11-16 08:00:00',
        ]);

        $this->actAsHttp($this->auditAdmin());

        $this->getJson('/v1/audit/events?actor=15&result=SUCCESS&from=2026-11-01&to=2026-11-30')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.request_id', 'req-audit-1');

        $this->postJson('/v1/audit/events/export', [
            'fields' => ['event_type', 'result', 'occurred_at'],
        ], ['Idempotency-Key' => 'audit-export-1'])
            ->assertOk()
            ->assertJsonPath('data.fields', ['event_type', 'result', 'occurred_at'])
            ->assertJsonStructure(['data' => ['fields', 'rows']]);

        $this->postJson('/v1/audit/events/export', [
            'fields' => ['password'],
        ], ['Idempotency-Key' => 'audit-export-2'])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'EXPORT_FIELD_NOT_ALLOWED');

        $this->assertDatabaseHas('audit_events', ['action' => 'iam.audit.exported']);
    }

    /**
     * @param  list<string>  $occurredAt
     */
    #[DataProvider('companyBusinessDays')]
    public function test_audit_list_and_export_use_company_business_day_boundaries(
        string $timezone,
        string $date,
        array $occurredAt,
    ): void {
        $this->actAsHttp($this->auditAdmin());
        $this->setCompanyTimezone($timezone);

        foreach (['before', 'start', 'last', 'after'] as $index => $boundary) {
            $this->createAuditEvent('boundary-'.$boundary, $occurredAt[$index]);
        }
        $this->createAuditEvent('other-actor', $occurredAt[1], userId: 16);
        $this->createAuditEvent('other-action', $occurredAt[1], eventType: 'synthetic.unrelated');
        $this->createAuditEvent('other-result', $occurredAt[1], result: 'FAILURE');

        $filters = [
            'actor' => '15',
            'action' => 'audit-boundary',
            'result' => 'SUCCESS',
            'from' => $date,
            'to' => $date,
            'page_size' => 1,
        ];
        $first = $this->getJson('/v1/audit/events?'.http_build_query($filters))
            ->assertOk()
            ->assertJsonPath('data.total', 2)
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.request_id', 'boundary-last');
        $second = $this->getJson('/v1/audit/events?'.http_build_query($filters + ['page' => 2]))
            ->assertOk()
            ->assertJsonPath('data.total', 2)
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.request_id', 'boundary-start');
        $export = $this->postJson('/v1/audit/events/export', $filters + [
            'fields' => ['request_id', 'occurred_at'],
        ], ['Idempotency-Key' => 'audit-business-day-export'])
            ->assertOk()
            ->assertJsonPath('data.fields', ['request_id', 'occurred_at'])
            ->assertJsonCount(2, 'data.rows');

        $this->assertSame(
            [$first->json('data.items.0.request_id'), $second->json('data.items.0.request_id')],
            array_column($export->json('data.rows'), 'request_id'),
        );
        $this->assertSame(
            [$first->json('data.items.0.occurred_at'), $second->json('data.items.0.occurred_at')],
            array_column($export->json('data.rows'), 'occurred_at'),
        );
        $this->assertSame(7, AuthEvent::query()->count());
        $this->assertSame(
            $occurredAt[2],
            AuthEvent::query()->where('request_id', 'boundary-last')->sole()->getRawOriginal('occurred_at'),
        );
    }

    /**
     * @return array<string, array{string, string, list<string>}>
     */
    public static function companyBusinessDays(): array
    {
        return [
            'UTC' => ['UTC', '2026-11-15', [
                '2026-11-14 23:59:59.999999',
                '2026-11-15 00:00:00.000000',
                '2026-11-15 23:59:59.999999',
                '2026-11-16 00:00:00.000000',
            ]],
            'Shanghai' => ['Asia/Shanghai', '2026-11-15', [
                '2026-11-14 15:59:59.999999',
                '2026-11-14 16:00:00.000000',
                '2026-11-15 15:59:59.999999',
                '2026-11-15 16:00:00.000000',
            ]],
            'DST spring forward' => ['America/New_York', '2026-03-08', [
                '2026-03-08 04:59:59.999999',
                '2026-03-08 05:00:00.000000',
                '2026-03-09 03:59:59.999999',
                '2026-03-09 04:00:00.000000',
            ]],
            'DST fall back' => ['America/New_York', '2026-11-01', [
                '2026-11-01 03:59:59.999999',
                '2026-11-01 04:00:00.000000',
                '2026-11-02 04:59:59.999999',
                '2026-11-02 05:00:00.000000',
            ]],
        ];
    }

    /**
     * @param  array{from?: string|null, to?: string|null}  $filters
     * @param  list<string>  $expectedIds
     */
    #[DataProvider('optionalDateBounds')]
    public function test_audit_list_and_export_apply_only_supplied_date_bounds(array $filters, array $expectedIds): void
    {
        $this->actAsHttp($this->auditAdmin());
        $this->setCompanyTimezone('Asia/Shanghai');
        $this->createAuditEvent('boundary-before', '2026-11-14 15:59:59.999999');
        $this->createAuditEvent('boundary-start', '2026-11-14 16:00:00.000000');
        $this->createAuditEvent('boundary-last', '2026-11-15 15:59:59.999999');
        $this->createAuditEvent('boundary-after', '2026-11-15 16:00:00.000000');

        $list = $this->json('GET', '/v1/audit/events', $filters)
            ->assertOk()
            ->assertJsonPath('data.total', count($expectedIds));
        $export = $this->postJson('/v1/audit/events/export', $filters + [
            'fields' => ['request_id'],
        ], ['Idempotency-Key' => 'audit-optional-bounds-export'])
            ->assertOk()
            ->assertJsonCount(count($expectedIds), 'data.rows');

        $this->assertSame($expectedIds, array_column($list->json('data.items'), 'request_id'));
        $this->assertSame($expectedIds, array_column($export->json('data.rows'), 'request_id'));
    }

    /**
     * @return array<string, array{array{from?: string|null, to?: string|null}, list<string>}>
     */
    public static function optionalDateBounds(): array
    {
        return [
            'from only' => [['from' => '2026-11-15'], ['boundary-after', 'boundary-last', 'boundary-start']],
            'to only' => [['to' => '2026-11-15'], ['boundary-last', 'boundary-start', 'boundary-before']],
            'null to' => [['from' => '2026-11-15', 'to' => null], ['boundary-after', 'boundary-last', 'boundary-start']],
            'null from' => [['from' => null, 'to' => '2026-11-15'], ['boundary-last', 'boundary-start', 'boundary-before']],
            'both null' => [['from' => null, 'to' => null], ['boundary-after', 'boundary-last', 'boundary-start', 'boundary-before']],
            'both omitted' => [[], ['boundary-after', 'boundary-last', 'boundary-start', 'boundary-before']],
            'both empty' => [['from' => '', 'to' => ''], ['boundary-after', 'boundary-last', 'boundary-start', 'boundary-before']],
        ];
    }

    /**
     * @param  array{from?: string|bool, to?: string|bool}  $filters
     */
    #[DataProvider('invalidDateFilters')]
    public function test_audit_rejects_invalid_date_filters_before_export(string $method, array $filters, string $field): void
    {
        $this->actAsHttp($this->auditAdmin());

        if ($method === 'GET') {
            $response = $this->json('GET', '/v1/audit/events', $filters);
        } else {
            $response = $this->postJson('/v1/audit/events/export', $filters + [
                'fields' => ['request_id'],
            ], ['Idempotency-Key' => 'audit-invalid-date-export']);
        }

        $response->assertUnprocessable()->assertJsonValidationErrors([$field], 'data.fields');
        $this->assertSame(0, AuditEvent::query()->where('action', 'iam.audit.exported')->count());
        $this->assertSame(0, AuditEvent::query()->where('action', 'sensitive_field_access')->count());
        $this->assertSame(0, AuthEvent::query()->count());
    }

    /**
     * @return array<string, array{string, array{from?: string|bool, to?: string|bool}, string}>
     */
    public static function invalidDateFilters(): array
    {
        return [
            'list reversed range' => ['GET', ['from' => '2026-11-16', 'to' => '2026-11-15'], 'to'],
            'export reversed range' => ['POST', ['from' => '2026-11-16', 'to' => '2026-11-15'], 'to'],
            'list false from' => ['GET', ['from' => false], 'from'],
            'export false from' => ['POST', ['from' => false], 'from'],
            'list false to' => ['GET', ['to' => false], 'to'],
            'export false to' => ['POST', ['to' => false], 'to'],
        ];
    }

    public function test_audit_routes_reject_callers_without_audit_capability(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(
            userId: 7001,
            scope: 'COMPANY',
            capabilities: ['time.calendar.read'],
        ));

        $this->getJson('/v1/audit/events')->assertForbidden();
        $this->postJson('/v1/audit/events/export', ['fields' => ['result']], ['Idempotency-Key' => 'audit-denied'])
            ->assertForbidden();

        $this->assertSame(0, AuditEvent::query()->where('action', 'iam.audit.exported')->count());
    }

    public function test_read_only_auditor_can_query_but_cannot_export(): void
    {
        $this->actAsHttp(TimeTestFixtures::actor(userId: 9002, scope: 'COMPANY', capabilities: ['iam.audit.read']));

        $this->getJson('/v1/audit/events')->assertOk();
        $this->postJson('/v1/audit/events/export', ['fields' => ['result']], ['Idempotency-Key' => 'read-only-export'])
            ->assertForbidden();

        $this->assertSame(0, AuditEvent::query()->where('action', 'iam.audit.exported')->count());
    }

    public function test_export_requires_an_idempotency_key(): void
    {
        $this->autoIdempotencyTestKeys = false;
        $this->actAsHttp($this->auditAdmin());

        $this->postJson('/v1/audit/events/export', ['fields' => ['result']])
            ->assertUnprocessable()->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');

        $this->assertSame(0, AuditEvent::query()->where('action', 'iam.audit.exported')->count());
    }

    public function test_export_replays_the_same_key_and_body_without_a_second_audit_event(): void
    {
        $this->actAsHttp($this->auditAdmin());
        $body = ['fields' => ['result']];
        $headers = ['Idempotency-Key' => 'export-replay'];
        $first = $this->postJson('/v1/audit/events/export', $body, $headers)->assertOk();
        $replay = $this->postJson('/v1/audit/events/export', $body, $headers)
            ->assertOk()->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame($first->json(), $replay->json());
        $this->assertSame(1, AuditEvent::query()->where('action', 'iam.audit.exported')->count());
        $access = AuditEvent::query()->where('action', 'sensitive_field_access')->where('aggregate_type', 'audit_events')->sole();
        $this->assertSame('iam.audit.export', $access->metadata_json['capability']);
    }

    private function setCompanyTimezone(string $timezone): void
    {
        $this->patchJson('/v1/system/company-profile', [
            'name' => 'Synthetic Audit Company',
            'country_code' => 'CN',
            'timezone' => $timezone,
            'currency_code' => 'CNY',
        ], ['Idempotency-Key' => 'audit-company-timezone'])
            ->assertOk()
            ->assertJsonPath('data.timezone', $timezone);
    }

    private function createAuditEvent(
        string $requestId,
        string $occurredAt,
        int $userId = 15,
        string $eventType = 'synthetic.audit-boundary',
        string $result = 'SUCCESS',
    ): void {
        $event = new AuthEvent;
        $event->setDateFormat('Y-m-d H:i:s.u');
        $event->fill([
            'user_id' => $userId,
            'event_type' => $eventType,
            'result' => $result,
            'request_id' => $requestId,
            'occurred_at' => $occurredAt,
        ])->save();

        $this->assertSame($occurredAt, $event->fresh()->getRawOriginal('occurred_at'));
    }

    private function auditAdmin(): TimeActor
    {
        return TimeTestFixtures::actor(
            userId: 9001,
            employmentId: 1,
            scope: 'COMPANY',
            capabilities: [
                'iam.audit.read',
                'iam.audit.export',
                'system.settings.manage',
                'time.calendar.read',
                'time.calendar.manage',
            ],
        );
    }
}
