<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\People\Models\Employment;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Reporting\Models\ReportDefinition;

/**
 * D4 / K12: custom reports are stored definitions over the code-owned
 * whitelist. No caller-supplied SQL, predicates or unknown columns may enter
 * the Reporting module, and a definition read/write never mutates a business
 * fact table.
 */
final class ReportDefinitionTest extends ReportingTestCase
{
    public function test_audit_failure_rolls_back_definition_creation(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $recorder = $this->app->make(\App\Shared\Observability\AuditRecorder::class);
        $failing = new class($recorder) implements \App\Shared\Observability\AuditRecorder
        {
            public bool $fail = true;

            public function __construct(private readonly \App\Shared\Observability\AuditRecorder $recorder) {}

            public function record(?int $actorUserId, string $action, string $aggregateType, int|string $aggregateId, array $before = [], array $after = [], array $metadata = []): void
            {
                $this->recorder->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
                if ($this->fail) {
                    throw new \RuntimeException('Synthetic audit failure.');
                }
            }
        };
        $this->app->instance(\App\Shared\Observability\AuditRecorder::class, $failing);
        $payload = ['code' => 'CUSTOM_AUDIT_ROLLBACK', 'name' => 'Synthetic private summary', 'description' => 'Synthetic private description', 'source_projection' => 'workforce', 'fields' => ['employee_no'], 'filters' => []];
        $headers = ['Idempotency-Key' => 'definition-audit-rollback'];
        $this->postJson('/v1/reporting/definitions', $payload, $headers)->assertStatus(500);
        $this->assertSame(0, ReportDefinition::query()->where('code', 'CUSTOM_AUDIT_ROLLBACK')->count());
        $this->assertSame(0, AuditEvent::query()->where('action', 'reporting.definition.created')->count());
        $failing->fail = false;
        $this->postJson('/v1/reporting/definitions', $payload, $headers)->assertCreated();
        $this->assertSame(1, AuditEvent::query()->where('action', 'reporting.definition.created')->count());
    }

    public function test_custom_definition_rejects_sql_and_unknown_fields(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $this->postJson('/v1/reporting/definitions', [
            'code' => 'CUSTOM_1',
            'name' => 'Custom',
            'source_projection' => 'workforce',
            'fields' => ['employee', 'not_a_field'],
            'filters' => [],
        ], ['Idempotency-Key' => 'rd-unknown-field'])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'UNKNOWN_REPORT_FIELD');

        $this->postJson('/v1/reporting/definitions', [
            'code' => 'CUSTOM_2',
            'name' => 'Custom',
            'source_projection' => 'workforce',
            'fields' => ['employee; DROP TABLE employments'],
            'filters' => [],
        ], ['Idempotency-Key' => 'rd-sql-field'])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'REPORT_SQL_NOT_ALLOWED');

        $this->postJson('/v1/reporting/definitions', [
            'code' => 'CUSTOM_3',
            'name' => 'Custom',
            'source_projection' => 'workforce',
            'fields' => ['employee'],
            'filters' => ['where' => '1 = 1'],
        ], ['Idempotency-Key' => 'rd-sql-filter'])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'UNKNOWN_REPORT_FILTER');

        $this->assertSame(0, ReportDefinition::query()->where('is_system', false)->count());
        $this->assertSame(0, AuditEvent::query()->where('action', 'reporting.definition.created')->count());
    }

    public function test_custom_definition_is_stored_from_the_approved_whitelist_and_runs_as_a_projection(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $employmentsBefore = Employment::query()->count();
        $personsBefore = \App\Modules\People\Models\Person::query()->count();

        $created = $this->postJson('/v1/reporting/definitions', [
            'code' => 'CUSTOM_HEADCOUNT_A',
            'name' => 'Synthetic custom headcount',
            'description' => 'Approved headcount columns only.',
            'source_projection' => 'workforce',
            'fields' => ['employee_no', 'org_path', 'status'],
            'filters' => ['org_unit_id'],
        ], ['Idempotency-Key' => 'rd-create-1'])
            ->assertCreated()
            ->assertJsonPath('data.code', 'CUSTOM_HEADCOUNT_A')
            ->assertJsonPath('data.isSystem', false);

        $definitionId = (int) $created->json('data.id');
        $this->assertGreaterThan(0, $definitionId);
        $this->assertSame(
            ['employee_no', 'org_path', 'status'],
            array_values(array_map(
                static fn (array $field): string => (string) $field['key'],
                (array) $created->json('data.fields'),
            )),
        );

        $list = $this->getJson('/v1/reporting/definitions?page=1&page_size=50')->assertOk();
        $list->assertJsonStructure(['data' => [
            'items', 'page', 'page_size', 'total', 'as_of', 'freshness', 'source_hash',
            'partial', 'partial_reason', 'drilldown',
        ]]);
        $this->assertGreaterThanOrEqual(1, (int) $list->json('data.total'));
        $this->assertContains('CUSTOM_HEADCOUNT_A', array_column((array) $list->json('data.items'), 'code'));

        foreach ((array) $list->json('data.items') as $definition) {
            $this->assertArrayNotHasKey('sourceProjection', (array) $definition);
            $this->assertArrayNotHasKey('source_projection', (array) $definition);
            $this->assertNotSame('', (string) ($definition['domain'] ?? ''));
        }

        $labels = [];
        foreach ((array) $list->json('data.items') as $definition) {
            foreach ((array) ($definition['fields'] ?? []) as $field) {
                $labels[] = (string) ($field['label'] ?? '');
            }
        }
        $this->assertContains('应发工资（元）', $labels);
        $this->assertContains('实发工资（元）', $labels);
        $this->assertNotContains('Gross (minor units)', $labels);

        $run = $this->postJson('/v1/reporting/run', [
            'definition_code' => 'CUSTOM_HEADCOUNT_A',
            'filters' => ['org_unit_id' => $ids['org_a_id']],
            'as_of' => self::BUSINESS_DATE,
        ])->assertOk();

        $run->assertJsonPath('data.subtitle', $created->json('data.description'));
        $run->assertJsonStructure(['data' => [
            'runId', 'definitionCode', 'title', 'subtitle', 'columns' => ['*' => ['key', 'label', 'profile']],
            'rows', 'chart' => ['*' => ['label', 'value']], 'items', 'page', 'page_size', 'total',
            'as_of', 'freshness', 'source_hash', 'partial', 'partial_reason', 'drilldown',
            'totalRows', 'generatedAt', 'watermark',
        ]]);
        $run->assertJsonPath('data.definitionCode', 'CUSTOM_HEADCOUNT_A')
            ->assertJsonPath('data.title', $created->json('data.name'))
            ->assertJsonPath('data.page', 1)
            ->assertJsonPath('data.page_size', 2)
            ->assertJsonPath('data.totalRows', 2)
            ->assertJsonPath('data.partial', false)
            ->assertJsonPath('data.partial_reason', null)
            ->assertJsonPath('data.drilldown', null)
            ->assertJsonPath('data.watermark', null);
        $this->assertSame($run->json('data.items'), $run->json('data.rows'));
        $this->assertGreaterThan(0, (int) $run->json('data.runId'));
        $this->assertSame($this->clock->now()->toIso8601ZuluString(), $run->json('data.generatedAt'));
        $this->assertSame(
            hash('sha256', json_encode($run->json('data.items'), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE)),
            $run->json('data.source_hash'),
        );
        $run->assertJsonPath('data.as_of', self::BUSINESS_DATE)
            ->assertJsonPath('data.freshness', 'MATERIALIZED')
            ->assertJsonPath('data.total', 2);
        $this->assertCount(2, (array) $run->json('data.items'));
        $this->assertArrayNotHasKey('salary', (array) $run->json('data.items.0'));

        $this->assertSame($employmentsBefore, Employment::query()->count());
        $this->assertSame($personsBefore, \App\Modules\People\Models\Person::query()->count());
        $this->assertDatabaseHas('report_definitions', [
            'id' => $definitionId,
            'code' => 'CUSTOM_HEADCOUNT_A',
            'is_system' => false,
        ]);
    }

    public function test_empty_scoped_report_retains_complete_schema_and_rows_alias(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['narrow_user']->id, (int) $ids['employment_a2_id'], (int) $ids['narrow_user']->auth_version);
        $catalog = $this->app->make(\App\Modules\Reporting\Services\ReportDefinitionCatalog::class);
        $definition = $catalog->find('WORKFORCE_HEADCOUNT');
        $this->assertNotNull($definition);

        $run = $this->postJson('/v1/reporting/run', [
            'definition_code' => 'WORKFORCE_HEADCOUNT',
            'filters' => ['org_unit_id' => $ids['org_b_id']],
            'as_of' => self::BUSINESS_DATE,
        ])->assertOk();

        $run->assertJsonStructure(['data' => [
            'runId', 'definitionCode', 'title', 'subtitle', 'columns' => ['*' => ['key', 'label', 'profile']],
            'rows', 'chart', 'items', 'page', 'page_size', 'total', 'as_of', 'freshness', 'source_hash',
            'partial', 'partial_reason', 'drilldown', 'totalRows', 'generatedAt', 'watermark',
        ]]);
        $run->assertJsonPath('data.definitionCode', 'WORKFORCE_HEADCOUNT')
            ->assertJsonPath('data.title', $definition['name'])
            ->assertJsonPath('data.subtitle', $definition['description'])
            ->assertJsonPath('data.items', [])
            ->assertJsonPath('data.rows', [])
            ->assertJsonPath('data.chart', [])
            ->assertJsonPath('data.page', 1)
            ->assertJsonPath('data.page_size', 1)
            ->assertJsonPath('data.total', 0)
            ->assertJsonPath('data.totalRows', 0)
            ->assertJsonPath('data.as_of', self::BUSINESS_DATE)
            ->assertJsonPath('data.freshness', 'MATERIALIZED')
            ->assertJsonPath('data.source_hash', hash('sha256', '[]'))
            ->assertJsonPath('data.partial', false)
            ->assertJsonPath('data.partial_reason', null)
            ->assertJsonPath('data.drilldown', null)
            ->assertJsonPath('data.watermark', null);
        $this->assertSame($run->json('data.items'), $run->json('data.rows'));
        $this->assertGreaterThan(0, (int) $run->json('data.runId'));
        $this->assertSame($this->clock->now()->toIso8601ZuluString(), $run->json('data.generatedAt'));
        $this->assertSame(['employee_no', 'org_path', 'status'], array_column((array) $run->json('data.columns'), 'key'));
    }

    public function test_definition_writes_require_a_capability_and_idempotency_key(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate(
            (int) $ids['broad_user']->id,
            (int) $ids['employment_a1_id'],
            (int) $ids['broad_user']->auth_version,
        );

        $payload = [
            'code' => 'CUSTOM_IDEMPOTENT',
            'name' => 'Synthetic idempotent custom report',
            'source_projection' => 'workforce',
            'fields' => ['employee_no'],
            'filters' => [],
        ];

        $this->postJson('/v1/reporting/definitions', $payload)->assertStatus(422)
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');

        $first = $this->postJson('/v1/reporting/definitions', $payload, ['Idempotency-Key' => 'rd-idem-1'])->assertCreated();
        $this->assertSame(1, AuditEvent::query()->where('action', 'reporting.definition.created')->count());
        $audit = AuditEvent::query()->where('action', 'reporting.definition.created')->firstOrFail();
        $this->assertSame((int) $ids['broad_user']->id, $audit->actor_user_id);
        $this->assertSame('report_definition', $audit->aggregate_type);
        $this->assertSame((string) $first->json('data.id'), $audit->aggregate_id);
        $this->assertNotEmpty($first->json('request_id'));
        $this->assertSame((string) $first->json('request_id'), $audit->request_id);
        $this->assertSame([
            'source_projection' => 'workforce',
            'field_count' => 1,
            'filter_count' => 0,
            'is_system' => false,
        ], $audit->after_json);
        $this->assertNull($audit->before_json);
        $this->assertNull($audit->metadata_json);
        $this->postJson('/v1/reporting/definitions', $payload, ['Idempotency-Key' => 'rd-idem-1'])
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame(1, ReportDefinition::query()->where('code', 'CUSTOM_IDEMPOTENT')->count());
        $this->assertSame(1, AuditEvent::query()->where('action', 'reporting.definition.created')->count());

        $this->postJson('/v1/reporting/definitions', [
            ...$payload,
            'name' => 'Different payload',
        ], ['Idempotency-Key' => 'rd-idem-1'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
        $this->assertSame([$audit->id], AuditEvent::query()->where('action', 'reporting.definition.created')->pluck('id')->all());
    }
}
