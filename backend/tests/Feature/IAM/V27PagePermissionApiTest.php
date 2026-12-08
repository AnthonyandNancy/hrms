<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\RoleAuthorityPlanner;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsCapabilityStates;
use Tests\TestCase;

/**
 * V2.7 Step 8 shared page-permission relation API and authorization preview.
 */
final class V27PagePermissionApiTest extends TestCase
{
    use AuthenticatesRequests;
    use RefreshDatabase;
    use SeedsCapabilityStates;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();

        config()->set('hrms.default_timezone', 'Asia/Shanghai');
        config()->set('iam.mfa.enabled', false);
        $this->clock = new FrozenClock('2026-12-01T02:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->seedActiveCapabilityStates();
        $this->seedPageAdminBootstrap();
    }

    public function test_move_preview_and_write_publish_one_versioned_change_without_granting_roles(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $payload = $this->permissionMoveFixture($headers);
        $target = '/v1/system/pages/system-permissions/permissions';
        $sourceAction = IamPageAction::query()->where('page_code', 'system-pages')
            ->where('action_key', $payload['move_from']['action_key'])->firstOrFail();
        $auditCount = $this->pagePermissionAuditCount();
        [, $bindHeaders] = $this->limitedActor(['iam.permission.read', 'iam.page.bind-permission']);

        $preview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PAGE',
            'page_code' => 'system-permissions',
            ...$payload,
            'state' => 'DISABLED',
        ], $bindHeaders)->assertOk()
            ->assertJsonPath('data.diff.move.source.page_code', 'system-pages')
            ->assertJsonPath('data.diff.move.source.to_state', 'RETIRED')
            ->assertJsonPath('data.diff.move.target.from_state', null)
            ->assertJsonPath('data.diff.move.target.to_state', 'ACTIVE')
            ->assertJsonPath('data.writes_performed', false)
            ->assertJsonMissingPath('data.diff.state')
            ->assertJsonMissingPath('data.target.name_zh')
            ->json('data');
        $this->assertSame([], $preview['blockers']);
        $this->assertSame($auditCount, $this->pagePermissionAuditCount());
        $this->assertSame('ACTIVE', $sourceAction->refresh()->state);
        $this->assertSame($payload['catalog_version'], $this->catalogVersion());

        $headers = $this->authHeaders($this->loginAs($actor)['csrf']);
        $this->putJson($target, $payload, $this->writeHeaders($headers, 'move-without-confirmation'))
            ->assertUnprocessable()->assertJsonPath('data.reason', 'PAGE_ACTION_MOVE_CONFIRMATION_REQUIRED');
        $this->assertSame($auditCount, $this->pagePermissionAuditCount());
        $this->assertSame($payload['catalog_version'], $this->catalogVersion());

        $payload['confirm_move'] = true;
        $writeHeaders = $this->writeHeaders($headers, 'move-confirmed');
        $written = $this->putJson($target, $payload, $writeHeaders)->assertOk()
            ->assertJsonPath('data.page.version', $payload['expected_version'] + 1)
            ->assertJsonPath('data.catalog_version', $payload['catalog_version'] + 1)
            ->assertJsonPath('data.move.source.page_version', $payload['move_from']['expected_version'] + 1)
            ->assertJsonPath('data.move.target.page_version', $payload['expected_version'] + 1)
            ->json('data');
        $this->putJson($target, $payload, $writeHeaders)->assertOk()->assertJsonPath('data.move', $written['move']);
        $this->putJson($target, $payload, $this->writeHeaders($headers, 'move-stale-retry'))
            ->assertConflict()->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');
        $this->assertSame($auditCount + 2, $this->pagePermissionAuditCount());
        $this->assertSame('RETIRED', $sourceAction->refresh()->state);
        $this->assertSame(2, (int) $sourceAction->version);
        $this->assertDatabaseHas('iam_page_actions', [
            'page_code' => 'system-permissions',
            'action_key' => 'system.permissions.bind-page',
            'state' => 'ACTIVE',
        ]);
        $this->assertSame(0, RoleCapability::query()->count());
        $this->assertTrue(app(PageCatalogRepository::class)
            ->exactRouteState('iam.page.bind-permission', 'PUT', '/v1/system/pages/{pageCode}/permissions')['active']);

        $source = $this->getJson('/v1/system/pages/system-pages/permissions', $headers)->assertOk()->json('data');
        /** @var list<array<string, mixed>> $sourceActionRows */
        $sourceActionRows = $source['actions'];
        $sourceActions = array_values(array_map(
            static fn (array $action): array => array_intersect_key($action, array_flip(['action_key', 'capability_code', 'state', 'sort_order'])),
            array_values(array_filter($sourceActionRows, static fn (array $action): bool => $action['state'] === 'ACTIVE')),
        ));
        $this->putJson('/v1/system/pages/system-pages/permissions', [
            'expected_version' => $source['version'],
            'catalog_version' => $source['catalog_version'],
            'read_capability' => 'iam.page.read',
            'actions' => $sourceActions,
            'reason' => 'Replace active actions after moving ownership.',
        ], $this->writeHeaders($headers, 'replace-after-move'))->assertOk();
        $this->assertModelMissing($sourceAction);
    }

    public function test_move_replay_rechecks_permission_read_after_authority_changes(): void
    {
        [, $setupHeaders] = $this->wildcardActor();
        $payload = $this->permissionMoveFixture($setupHeaders);
        $payload['confirm_move'] = true;
        [$actor, $headers] = $this->limitedActor(['iam.permission.read', 'iam.page.bind-permission']);
        $target = '/v1/system/pages/system-permissions/permissions';
        $this->putJson($target, $payload, $this->writeHeaders($headers, 'move-replay-after-revocation'))
            ->assertOk();

        AuthorityBinding::query()
            ->where('principal_id', $actor->id)
            ->where('capability_code', 'iam.permission.read')->delete();
        $headers = $this->authHeaders($this->loginAs($actor)['csrf']);
        $this->putJson($target, $payload, $this->writeHeaders($headers, 'move-replay-after-revocation'))
            ->assertForbidden();
    }

    public function test_move_preview_requires_bind_and_stale_or_invalid_moves_make_no_catalog_writes(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $payload = $this->permissionMoveFixture($headers);
        $auditCount = $this->pagePermissionAuditCount();
        $preview = ['change_type' => 'PAGE', 'page_code' => 'system-permissions', ...$payload];
        [, $readerHeaders] = $this->limitedActor(['iam.permission.read', 'iam.page.read']);
        $this->postJson('/v1/system/authorization/preview-change', $preview, $readerHeaders)->assertForbidden();
        $this->putJson('/v1/system/pages/system-permissions/permissions', [
            ...$payload, 'confirm_move' => true,
        ], $this->writeHeaders($readerHeaders, 'denied-move'))->assertForbidden();

        $headers = $this->authHeaders($this->loginAs($actor)['csrf']);
        $payload['confirm_move'] = true;
        $changes = [
            'target-stale' => ['expected_version' => $payload['expected_version'] + 1],
            'source-stale' => ['move_from' => [
                ...$payload['move_from'], 'expected_version' => $payload['move_from']['expected_version'] + 1,
            ]],
            'catalog-stale' => ['catalog_version' => $payload['catalog_version'] - 1],
        ];
        foreach ($changes as $key => $change) {
            $this->putJson('/v1/system/pages/system-permissions/permissions', [...$payload, ...$change],
                $this->writeHeaders($headers, $key))->assertConflict()
                ->assertJsonPath('data.reason', $key === 'catalog-stale' ? 'CATALOG_VERSION_CONFLICT' : 'PAGE_VERSION_CONFLICT');
        }

        $employees = $this->createAndPublishPage($headers, 'hr-employees', $payload['catalog_version']);
        $detail = $this->createAndPublishPage($headers, 'employee-detail', $employees['catalog_version']);
        $this->putJson('/v1/system/pages/employee-detail/permissions', [
            'expected_version' => $detail['version'],
            'catalog_version' => $detail['catalog_version'],
            'read_capability' => 'people.employee.read',
            'actions' => [['action_key' => 'employee.change.submit', 'capability_code' => 'people.employee.manage']],
            'reason' => 'Try to move a different API with the same capability.',
            'confirm_move' => true,
            'move_from' => [
                'page_code' => 'hr-employees',
                'action_key' => 'hr.employees.create.employment',
                'expected_version' => $employees['version'],
                'target_action_key' => 'employee.change.submit',
            ],
        ], $this->writeHeaders($headers, 'different-api'))->assertUnprocessable()
            ->assertJsonPath('data.reason', 'PAGE_ACTION_MOVE_IDENTITY_MISMATCH');
        $this->assertSame($auditCount, $this->pagePermissionAuditCount());
        $this->assertSame($detail['catalog_version'], $this->catalogVersion());
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'system-pages', 'version' => $payload['move_from']['expected_version']]);
        $this->assertDatabaseHas('iam_pages', ['page_code' => 'system-permissions', 'version' => $payload['expected_version']]);
        $this->assertDatabaseHas('iam_page_actions', ['page_code' => 'system-pages', 'action_key' => $payload['move_from']['action_key'], 'state' => 'ACTIVE']);
    }

    public function test_move_blocks_roles_that_lose_their_last_owning_page_until_the_role_is_remediated(): void
    {
        [, $headers] = $this->wildcardActor();
        $payload = $this->permissionMoveFixture($headers);
        $payload['confirm_move'] = true;
        $payload['confirm_remove_orphans'] = true;
        $role = $this->role('SYNTHETIC_RELATION_MOVER');
        $grant = RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'iam.page.bind-permission',
            'anchor_type' => AnchorType::COMPANY->value,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'system-pages', 'created_at' => $this->clock->now()]);
        $auditCount = $this->pagePermissionAuditCount();
        $authorityCount = AuthorityBinding::query()->count();

        $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PAGE', 'page_code' => 'system-permissions', ...$payload,
        ], $headers)->assertOk()
            ->assertJsonPath('data.blockers.0.reason', 'PAGE_ACTION_MOVE_ORPHANS_ROLE')
            ->assertJsonPath('data.affected_roles', [$role->code]);
        $this->putJson('/v1/system/pages/system-permissions/permissions', $payload,
            $this->writeHeaders($headers, 'orphaning-move'))->assertConflict()
            ->assertJsonPath('data.reason', 'PAGE_ACTION_MOVE_ORPHANS_ROLE')
            ->assertJsonPath('data.affected_roles', [$role->code]);
        $this->assertSame($auditCount, $this->pagePermissionAuditCount());
        $this->assertSame($payload['catalog_version'], $this->catalogVersion());
        $this->assertSame($authorityCount, AuthorityBinding::query()->count());
        $this->assertModelExists($grant);

        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'system-permissions', 'created_at' => $this->clock->now()]);
        $this->putJson('/v1/system/pages/system-permissions/permissions', $payload,
            $this->writeHeaders($headers, 'remediated-move'))->assertOk();
        $this->assertSame($authorityCount, AuthorityBinding::query()->count());
        $this->assertModelExists($grant);
    }

    public function test_show_and_replace_use_the_compiled_action_contract_without_granting_any_role(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $resource = app(RegisteredResourceCatalog::class)->find('attendance');
        $this->assertNotNull($resource);

        $show = $this->getJson('/v1/system/pages/attendance/permissions', $headers)
            ->assertOk()
            ->assertJsonPath('data.page.page_code', 'attendance')
            ->assertJsonPath('data.read_capability.code', 'time.attendance.read')
            ->json('data');

        $this->assertCount(count($resource['actions']), $show['available_actions']);
        $this->assertCount(count($resource['actions']), $show['actions']);
        $this->assertSame((int) $published['version'], (int) $show['page']['version']);

        $compiled = $this->compiledAction($resource, 'attendance.shift.create');
        $replaced = $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => (string) $compiled['capability_code'],
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
            'reason' => '只保留合成排班创建动作。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-replace'))
            ->assertOk()
            ->assertJsonCount(1, 'data.actions')
            ->assertJsonPath('data.actions.0.action_key', 'attendance.shift.create')
            ->assertJsonPath('data.actions.0.capability_code', 'time.shift.manage')
            ->assertJsonPath('data.page.version', (int) $published['version'] + 1)
            ->json('data');

        $this->assertSame(1, IamPageAction::query()->where('page_code', 'attendance')->count());
        $this->assertDatabaseHas('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
            'capability_code' => 'time.shift.manage',
            'state' => 'ACTIVE',
            'sort_order' => 10,
        ]);
        $this->assertSame(0, RoleCapability::query()->count());
        $this->assertGreaterThan((int) $published['catalog_version'], (int) $replaced['catalog_version']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.permissions.changed',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'attendance',
        ]);

        $this->getJson('/v1/system/pages/attendance/permissions', $headers)
            ->assertOk()
            ->assertJsonCount(1, 'data.actions');
    }

    public function test_replace_rejects_unknown_actions_capability_substitution_and_arbitrary_api_fields_atomically(): void
    {
        [, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $resource = app(RegisteredResourceCatalog::class)->find('attendance');
        $this->assertNotNull($resource);
        $actionCount = IamPageAction::query()->where('page_code', 'attendance')->count();
        $revisionCount = IamCatalogRevision::query()->count();
        $auditCount = \App\Modules\Platform\Models\AuditEvent::query()->count();
        $validAction = $this->compiledAction($resource, 'attendance.shift.create');
        $base = [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'reason' => '非法页面动作合同必须整体回滚。',
            'confirm_remove_orphans' => false,
        ];

        $this->putJson('/v1/system/pages/attendance/permissions', [
            ...$base,
            'actions' => [[
                'action_key' => 'not.registered',
                'capability_code' => 'iam.permission.read',
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
        ], $this->writeHeaders($headers, 'page-permission-unknown-action'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_PAGE_ACTION');

        $this->putJson('/v1/system/pages/attendance/permissions', [
            ...$base,
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => 'iam.permission.read',
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
        ], $this->writeHeaders($headers, 'page-permission-capability-substitution'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ACTION_CAPABILITY_NOT_ALLOWED');

        $this->putJson('/v1/system/pages/attendance/permissions', [
            ...$base,
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => (string) $validAction['capability_code'],
                'sort_order' => 10,
                'state' => 'ACTIVE',
                'api' => 'DELETE /v1/arbitrary',
            ]],
        ], $this->writeHeaders($headers, 'page-permission-arbitrary-api'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ACTION_IDENTITY_IMMUTABLE');

        $this->putJson('/v1/system/pages/attendance/permissions', [
            ...$base,
            'read_capability' => 'iam.permission.read',
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => (string) $validAction['capability_code'],
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
        ], $this->writeHeaders($headers, 'page-permission-read-substitution'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'PAGE_READ_CAPABILITY_IMMUTABLE');

        $this->assertSame($actionCount, IamPageAction::query()->where('page_code', 'attendance')->count());
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
        $this->assertSame($auditCount, \App\Modules\Platform\Models\AuditEvent::query()->count());
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'attendance',
            'version' => (int) $published['version'],
        ]);
    }

    public function test_replace_preserves_existing_uncompiled_retired_history_when_the_client_omits_it(): void
    {
        [, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $compiled = app(RegisteredResourceCatalog::class)->find('attendance');
        $this->assertNotNull($compiled);
        $action = $this->compiledAction($compiled, 'attendance.shift.create');
        $activeRow = IamPageAction::query()
            ->where('page_code', 'attendance')
            ->where('action_key', 'attendance.shift.create')
            ->sole();
        $history = IamPageAction::query()->create([
            'page_code' => 'attendance',
            'action_key' => 'attendance.legacy-import',
            'capability_code' => 'iam.permission.read',
            'label_zh' => '历史导入动作',
            'sort_order' => 77,
            'state' => 'RETIRED',
            'registry_ref' => 'attendance@attendance.legacy-import',
            'version' => 4,
        ]);
        $historyBefore = $history->getAttributes();
        $expectedActionVersion = (int) $activeRow->version + 1;

        $response = $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => (int) $published['version'],
            'catalog_version' => (int) $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => (string) $action['capability_code'],
                'sort_order' => (int) $activeRow->sort_order + 5,
                'state' => 'ACTIVE',
            ]],
            'reason' => '保留未编译的退役历史关系。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-preserve-retired-history'))
            ->assertOk()
            ->assertJsonPath('data.page.version', (int) $published['version'] + 1)
            ->assertJsonPath('data.actions.0.action_key', 'attendance.shift.create')
            ->json('data');

        $this->assertSame(2, IamPageAction::query()->where('page_code', 'attendance')->count());
        $historyAfter = IamPageAction::query()
            ->where('page_code', 'attendance')
            ->where('action_key', 'attendance.legacy-import')
            ->sole()
            ->getAttributes();
        foreach (['page_code', 'action_key', 'capability_code', 'label_zh', 'sort_order', 'state', 'registry_ref', 'version'] as $field) {
            $this->assertSame($historyBefore[$field], $historyAfter[$field], "Historical {$field} must remain unchanged.");
        }
        $this->assertSame('RETIRED', (string) $historyAfter['state']);
        $this->assertSame(4, (int) $historyAfter['version']);

        $activeAfter = IamPageAction::query()
            ->where('page_code', 'attendance')
            ->where('action_key', 'attendance.shift.create')
            ->sole();
        $this->assertSame((int) $activeRow->sort_order + 5, (int) $activeAfter->sort_order);
        $this->assertSame($expectedActionVersion, (int) $activeAfter->version);
        $this->assertCount(2, $response['actions']);
        $this->assertContains('attendance.shift.create', array_column($response['actions'], 'action_key'));
        $this->assertContains('attendance.legacy-import', array_column($response['actions'], 'action_key'));
        $this->assertGreaterThan((int) $published['catalog_version'], (int) $response['catalog_version']);
    }

    public function test_replace_rejects_client_submitted_uncompiled_retired_history_without_mutation(): void
    {
        [, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $history = IamPageAction::query()->create([
            'page_code' => 'attendance',
            'action_key' => 'attendance.legacy-import',
            'capability_code' => 'iam.permission.read',
            'label_zh' => '历史导入动作',
            'sort_order' => 77,
            'state' => 'RETIRED',
            'registry_ref' => 'attendance@attendance.legacy-import',
            'version' => 4,
        ]);
        $historyBefore = $history->getAttributes();
        $revisionCount = IamCatalogRevision::query()->count();
        $auditCount = \App\Modules\Platform\Models\AuditEvent::query()->count();
        $actionRows = IamPageAction::query()->where('page_code', 'attendance')->count();

        $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => (int) $published['version'],
            'catalog_version' => (int) $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [[
                'action_key' => 'attendance.legacy-import',
                'capability_code' => 'iam.permission.read',
                'sort_order' => 77,
                'state' => 'RETIRED',
            ]],
            'reason' => '不得由客户端重新提交历史动作。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-submit-uncompiled-retired-history'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'UNKNOWN_PAGE_ACTION');

        $historyAfter = IamPageAction::query()
            ->where('page_code', 'attendance')
            ->where('action_key', 'attendance.legacy-import')
            ->sole()
            ->getAttributes();
        foreach (['page_code', 'action_key', 'capability_code', 'label_zh', 'sort_order', 'state', 'registry_ref', 'version'] as $field) {
            $this->assertSame($historyBefore[$field], $historyAfter[$field], "Rejected request must preserve historical {$field}.");
        }
        $this->assertSame($actionRows, IamPageAction::query()->where('page_code', 'attendance')->count());
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
        $this->assertSame($auditCount, \App\Modules\Platform\Models\AuditEvent::query()->count());
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'attendance',
            'version' => (int) $published['version'],
        ]);
    }

    public function test_removing_a_shared_capability_keeps_the_other_page_relation_and_role_grant(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $employees = $this->createAndPublishPage($headers, 'hr-employees', 0);
        $detail = $this->createAndPublishPage($headers, 'employee-detail', $employees['catalog_version']);
        $employeeResource = app(RegisteredResourceCatalog::class)->find('hr-employees');
        $detailResource = app(RegisteredResourceCatalog::class)->find('employee-detail');
        $this->assertNotNull($employeeResource);
        $this->assertNotNull($detailResource);

        $employeeAction = $this->compiledAction($employeeResource, 'hr.employees.create.employment');
        $detailAction = $this->compiledAction($detailResource, 'employee.change.submit');
        $this->assertSame('people.employee.manage', $employeeAction['capability_code']);
        $this->assertSame('people.employee.manage', $detailAction['capability_code']);

        $employeeConfigured = $this->putJson('/v1/system/pages/hr-employees/permissions', [
            'expected_version' => $employees['version'],
            'catalog_version' => $detail['catalog_version'],
            'read_capability' => 'people.employee.read',
            'actions' => [[
                'action_key' => 'hr.employees.create.employment',
                'capability_code' => 'people.employee.manage',
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
            'reason' => '共享动作配置一。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-shared-first'))
            ->assertOk()
            ->json('data');

        $detailConfigured = $this->putJson('/v1/system/pages/employee-detail/permissions', [
            'expected_version' => $detail['version'],
            'catalog_version' => $employeeConfigured['catalog_version'],
            'read_capability' => 'people.employee.read',
            'actions' => [[
                'action_key' => 'employee.change.submit',
                'capability_code' => 'people.employee.manage',
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
            'reason' => '共享动作配置二。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-shared-second'))
            ->assertOk()
            ->json('data');

        $role = $this->role('SHARED_PAGE_ROLE');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'people.employee.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        foreach (['hr-employees', 'employee-detail'] as $pageCode) {
            RolePage::query()->create([
                'role_code' => (string) $role->code,
                'page_code' => $pageCode,
                'created_at' => $this->clock->now(),
            ]);
        }
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic shared page relation.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        $authVersion = (int) $actor->auth_version;

        $removed = $this->putJson('/v1/system/pages/hr-employees/permissions', [
            'expected_version' => $employeeConfigured['page']['version'],
            'catalog_version' => $detailConfigured['catalog_version'],
            'read_capability' => 'people.employee.read',
            'actions' => [],
            'reason' => '解除一个共享页面关系。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-shared-remove'))
            ->assertOk()
            ->assertJsonPath('data.orphan_removal.role_count', 0)
            ->json('data');

        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => (string) $role->code,
            'capability_code' => 'people.employee.manage',
        ]);
        $this->assertDatabaseHas('iam_page_actions', [
            'page_code' => 'employee-detail',
            'action_key' => 'employee.change.submit',
            'capability_code' => 'people.employee.manage',
            'state' => 'ACTIVE',
        ]);
        $this->assertSame($authVersion, (int) $actor->fresh()->auth_version);
        $this->assertNotEmpty($removed['shared_capabilities']);
        $this->getJson('/v1/system/pages/employee-detail/permissions', $headers)
            ->assertOk()
            ->assertJsonPath('data.actions.0.capability_code', 'people.employee.manage');
    }

    public function test_orphaned_role_grants_require_confirmation_then_are_removed_and_users_rebuilt_atomically(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $resource = app(RegisteredResourceCatalog::class)->find('attendance');
        $this->assertNotNull($resource);
        $action = $this->compiledAction($resource, 'attendance.shift.create');

        $configured = $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => $published['version'],
            'catalog_version' => $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => 'time.shift.manage',
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
            'reason' => '配置唯一页面动作。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-orphan-configure'))
            ->assertOk()
            ->json('data');

        $role = $this->role('ORPHAN_GRANT_ROLE');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'time.shift.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        RolePage::query()->create([
            'role_code' => (string) $role->code,
            'page_code' => 'attendance',
            'created_at' => $this->clock->now(),
        ]);
        $userRole = UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic orphan role grant.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        $binding = AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, (int) $actor->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'time.shift.manage',
                'source_type' => 'ROLE',
                'source_id' => (int) $userRole->id,
                'source_binding_key' => (string) $userRole->binding_key,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        $versionBefore = (int) $configured['page']['version'];
        Role::query()->whereKey((string) $role->code)->update(['updated_at' => '2026-01-01 00:00:00']);
        $role->refresh();
        $roleVersionBefore = (int) $role->version;
        $roleUpdatedBefore = $role->updated_at;
        $catalogBefore = (int) $configured['catalog_version'];
        $revisionBefore = IamCatalogRevision::query()->count();
        $authVersionBefore = (int) $actor->auth_version;

        $rejected = $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => $configured['page']['version'],
            'catalog_version' => $configured['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [],
            'reason' => '未确认时不得清理角色授权。',
            'confirm_remove_orphans' => false,
        ], $this->writeHeaders($headers, 'page-permission-orphan-reject'))
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED')
            ->assertJsonPath('data.orphaned_capabilities.0', 'time.shift.manage')
            ->json('data');

        $this->assertContains((string) $role->code, $rejected['affected_roles']);
        $this->assertContains((int) $actor->id, $rejected['affected_users']);
        $this->assertDatabaseHas('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
            'state' => 'ACTIVE',
        ]);
        $this->assertDatabaseHas('role_capabilities', [
            'role_code' => (string) $role->code,
            'capability_code' => 'time.shift.manage',
        ]);
        $this->assertDatabaseHas('authority_bindings', ['id' => (int) $binding->id]);
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'attendance',
            'version' => $versionBefore,
        ]);
        $this->assertSame($revisionBefore, IamCatalogRevision::query()->count());
        $this->assertSame($authVersionBefore, (int) $actor->fresh()->auth_version);
        $this->assertSame($catalogBefore, $this->catalogVersion());

        $confirmed = $this->putJson('/v1/system/pages/attendance/permissions', [
            'expected_version' => $configured['page']['version'],
            'catalog_version' => $configured['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [],
            'reason' => '确认清理失去用途的角色授权。',
            'confirm_remove_orphans' => true,
        ], $this->writeHeaders($headers, 'page-permission-orphan-confirm'))
            ->assertOk()
            ->assertJsonPath('data.orphan_removal.role_count', 1)
            ->assertJsonPath('data.orphan_removal.user_count', 1)
            ->json('data');

        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => (string) $role->code,
            'capability_code' => 'time.shift.manage',
        ]);
        $this->assertDatabaseMissing('authority_bindings', [
            'principal_id' => (int) $actor->id,
            'capability_code' => 'time.shift.manage',
            'auth_version' => (int) $actor->fresh()->auth_version,
            'source_type' => 'ROLE',
        ]);
        $this->assertDatabaseMissing('iam_page_actions', [
            'page_code' => 'attendance',
            'action_key' => 'attendance.shift.create',
        ]);
        $cleanupRole = $role->fresh();
        $this->assertSame($roleVersionBefore + 1, (int) $cleanupRole->version);
        $this->assertNotNull($roleUpdatedBefore);
        $this->assertNotNull($cleanupRole->updated_at);
        $this->assertTrue($cleanupRole->updated_at->greaterThan($roleUpdatedBefore));

        [, $staleHeaders] = $this->wildcardActor();
        $staleResponse = $this->putJson('/v1/roles/'.$role->code.'/authorization', [
            'pages' => ['attendance'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'time.shift.manage',
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'expected_version' => $roleVersionBefore,
            'catalog_version' => $this->catalogVersion(),
            'reason' => '旧角色版本不得恢复被清理的授权。',
        ], $this->writeHeaders($staleHeaders, 'page-permission-orphan-stale-role-save'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_AUTHORIZATION_VERSION_CONFLICT');

        $this->assertDatabaseMissing('role_capabilities', [
            'role_code' => (string) $role->code,
            'capability_code' => 'time.shift.manage',
        ]);
        $this->assertSame($authVersionBefore + 1, (int) $actor->fresh()->auth_version);
        $this->assertSame($versionBefore + 1, (int) $confirmed['page']['version']);
        $this->assertGreaterThan($catalogBefore, (int) $confirmed['catalog_version']);
        $this->assertDatabaseHas('audit_events', [
            'actor_user_id' => (int) $actor->id,
            'action' => 'iam.page.permissions.changed',
            'aggregate_type' => 'iam_page',
            'aggregate_id' => 'attendance',
        ]);
    }

    public function test_page_and_catalog_version_conflicts_return_409_without_writing(): void
    {
        [, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $resource = app(RegisteredResourceCatalog::class)->find('attendance');
        $this->assertNotNull($resource);
        $action = $this->compiledAction($resource, 'attendance.shift.create');
        $actionCount = IamPageAction::query()->where('page_code', 'attendance')->count();
        $revisionCount = IamCatalogRevision::query()->count();
        $payload = [
            'catalog_version' => $published['catalog_version'],
            'read_capability' => 'time.attendance.read',
            'actions' => [[
                'action_key' => 'attendance.shift.create',
                'capability_code' => (string) $action['capability_code'],
                'sort_order' => 10,
                'state' => 'ACTIVE',
            ]],
            'reason' => '并发冲突测试。',
            'confirm_remove_orphans' => false,
        ];

        $this->putJson('/v1/system/pages/attendance/permissions', [
            ...$payload,
            'expected_version' => (int) $published['version'] + 1,
        ], $this->writeHeaders($headers, 'page-permission-version-conflict'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PAGE_VERSION_CONFLICT');

        $this->putJson('/v1/system/pages/attendance/permissions', [
            ...$payload,
            'expected_version' => $published['version'],
            'catalog_version' => (int) $published['catalog_version'] - 1,
        ], $this->writeHeaders($headers, 'page-permission-catalog-conflict'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');

        $this->assertSame($actionCount, IamPageAction::query()->where('page_code', 'attendance')->count());
        $this->assertSame($revisionCount, IamCatalogRevision::query()->count());
    }

    public function test_authorization_preview_covers_page_and_permission_changes_without_writing(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $role = $this->role('PAGE_PREVIEW_ROLE');
        RolePage::query()->create([
            'role_code' => (string) $role->code,
            'page_code' => 'attendance',
            'created_at' => $this->clock->now(),
        ]);
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'time.attendance.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic page preview role assignment.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        $actionCount = IamPageAction::query()->where('page_code', 'attendance')->count();
        $capabilityVersion = (int) Capability::query()->whereKey('time.attendance.manage')->value('version');
        $auditCount = \App\Modules\Platform\Models\AuditEvent::query()->count();

        $pagePreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PAGE',
            'page_code' => 'attendance',
            'catalog_version' => $published['catalog_version'],
            'proposed' => [
                'actions' => [],
            ],
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.affected_role_count', 1)
            ->assertJsonPath('data.affected_user_count', 1)
            ->json('data');

        $this->assertCount(10, $pagePreview['diff']['actions_removed']);
        $orphanBlocker = null;
        foreach ((array) $pagePreview['blockers'] as $candidateBlocker) {
            if (is_array($candidateBlocker)
                && ($candidateBlocker['reason'] ?? null) === 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED') {
                $orphanBlocker = $candidateBlocker;
                break;
            }
        }
        $this->assertIsArray($orphanBlocker);
        $this->assertContains('time.attendance.manage', $orphanBlocker['orphaned_capabilities']);
        $this->assertContains((string) $role->code, $orphanBlocker['affected_roles']);
        $this->assertContains((int) $actor->id, $orphanBlocker['affected_users']);

        $inactiveAction = $this->compiledAction(
            app(RegisteredResourceCatalog::class)->find('attendance'),
            'attendance.shift.create',
        );
        Capability::query()->whereKey((string) $inactiveAction['capability_code'])->update(['state' => 'DISABLED']);
        $inactivePreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PAGE',
            'page_code' => 'attendance',
            'catalog_version' => $published['catalog_version'],
            'proposed' => [
                'actions' => [[
                    'action_key' => 'attendance.shift.create',
                    'capability_code' => (string) $inactiveAction['capability_code'],
                    'state' => 'ACTIVE',
                ]],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason(
            $inactivePreview,
            'PAGE_ACTION_CAPABILITY_NOT_ACTIVE',
        ));
        Capability::query()->whereKey((string) $inactiveAction['capability_code'])->update(['state' => 'ACTIVE']);

        $permissionPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PERMISSION',
            'capability_code' => 'time.attendance.manage',
            'catalog_version' => $published['catalog_version'],
            'proposed' => [
                'state' => 'RETIRED',
            ],
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.diff.state.from', 'ACTIVE')
            ->assertJsonPath('data.diff.state.to', 'RETIRED')
            ->assertJsonPath('data.affected_role_count', 1)
            ->assertJsonPath('data.affected_user_count', 1)
            ->json('data');

        $this->assertSame('RETIRED', $permissionPreview['diff']['state']['to']);
        $this->assertSame($actionCount, IamPageAction::query()->where('page_code', 'attendance')->count());
        $this->assertSame($capabilityVersion, (int) Capability::query()->whereKey('time.attendance.manage')->value('version'));
        $this->assertSame($auditCount, \App\Modules\Platform\Models\AuditEvent::query()->count());
    }

    public function test_authorization_preview_reports_role_and_user_deltas_without_writing(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $this->createAndPublishPage($headers, 'attendance', 0);
        $role = $this->role('PREVIEW_ROLE');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'time.attendance.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $reader = $this->role('PREVIEW_READER');
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic preview role assignment.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        $roleGrantCount = RoleCapability::query()->count();
        $auditCount = \App\Modules\Platform\Models\AuditEvent::query()->count();
        $authVersion = (int) $actor->auth_version;

        $preview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'ROLE',
            'role_code' => (string) $role->code,
            'catalog_version' => $this->catalogVersion(),
            'proposed' => [
                'pages' => ['attendance'],
                'grants' => [
                    [
                        'capability' => 'time.attendance.manage',
                        'anchor_type' => 'ORG_UNIT',
                        'anchor_id' => 5,
                        'field_profile' => 'P2_SENSITIVE',
                    ],
                    [
                        'capability' => 'time.attendance.read',
                        'anchor_type' => 'COMPANY',
                        'anchor_id' => null,
                        'field_profile' => 'P1_INTERNAL',
                    ],
                ],
            ],
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.read_only', true)
            ->assertJsonPath('data.writes_performed', false)
            ->assertJsonPath('data.affected_user_count', 1)
            ->json('data');

        $this->assertContains('attendance', $preview['diff']['pages_added']);
        $this->assertNotSame([], $preview['scope_delta']);
        $this->assertNotSame([], $preview['field_delta']);
        $this->assertSame('P1_INTERNAL', $preview['field_delta'][0]['from'] ?? null);
        $this->assertSame('P2_SENSITIVE', $preview['field_delta'][0]['to'] ?? null);

        $userPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $actor->id,
            'catalog_version' => $this->catalogVersion(),
            'proposed' => [
                'roles' => [(string) $role->code, (string) $reader->code],
            ],
        ], $headers)
            ->assertOk()
            ->assertJsonPath('data.affected_user_count', 1)
            ->assertJsonPath('data.affected_role_count', 1)
            ->json('data');

        $this->assertContains((string) $reader->code, $userPreview['diff']['roles_added']);
        $this->assertSame($roleGrantCount, RoleCapability::query()->count());
        $this->assertSame($auditCount, \App\Modules\Platform\Models\AuditEvent::query()->count());
        $this->assertSame($authVersion, (int) $actor->fresh()->auth_version);
    }

    public function test_preview_secondary_iam_authorization_uses_utc_day_across_company_timezone_midnight(): void
    {
        $cases = [
            'Shanghai grants ending on UTC today remain effective before UTC midnight' => [
                'Asia/Shanghai',
                '2026-12-01T16:30:00Z',
                '2026-12-01 00:00:00',
                '2026-12-02 00:00:00',
                true,
            ],
            'Shanghai future-day grant does not authorize the previous UTC day' => [
                'Asia/Shanghai',
                '2026-12-01T16:30:00Z',
                '2026-12-02 00:00:00',
                '2026-12-03 00:00:00',
                false,
            ],
            'Los Angeles local yesterday does not deny a UTC today grant' => [
                'America/Los_Angeles',
                '2026-12-02T00:30:00Z',
                '2026-12-02 00:00:00',
                '2026-12-03 00:00:00',
                true,
            ],
        ];

        foreach ($cases as $caseName => [$timezone, $instant, $validFrom, $validTo, $permitted]) {
            config()->set('hrms.default_timezone', $timezone);
            $this->clock->setNow($instant);

            $actor = User::factory()->create(['auth_version' => 1]);
            foreach ([
                ['iam.permission.read', '2026-12-01 00:00:00', '2026-12-03 00:00:00'],
                ['iam.user.read', $validFrom, $validTo],
            ] as [$capability, $from, $to]) {
                AuthorityBinding::factory()
                    ->forPrincipal((int) $actor->id, 1)
                    ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                    ->create([
                        'capability_code' => $capability,
                        'valid_from' => $from,
                        'valid_to' => $to,
                    ]);
            }

            $auth = $this->loginAs($actor);
            $response = $this->postJson('/v1/system/authorization/preview-change', [
                'change_type' => 'USER',
                'user_id' => (int) $actor->id,
                'proposed' => ['roles' => []],
            ], ['X-CSRF-Token' => $auth['csrf']]);

            if ($permitted) {
                $response->assertOk();
            } else {
                $response->assertForbidden();
            }

            $this->assertSame(0, IamCatalogRevision::query()->count(), $caseName.' preview must not write.');
        }
    }

    public function test_preview_requires_a_secondary_permission_for_each_change_type_even_when_the_route_gate_allows(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        IamPage::query()->create([
            'page_code' => 'attendance',
            'node_type' => 'workspace',
            'parent_id' => null,
            'route_key' => 'attendance',
            'component_key' => 'attendance/index',
            'name_zh' => '合成预览页面',
            'icon_key' => null,
            'description' => null,
            'sort_order' => 1,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'required_read_code' => 'time.attendance.read',
            'detail_of' => null,
            'protected' => false,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);
        $role = $this->role('SECONDARY_AUTH_ROLE');

        $authorizer = \Mockery::mock(Authorizer::class);
        $authorizer->shouldReceive('allows')->andReturnTrue();
        $authorizer->shouldReceive('permits')->andReturnFalse();
        $this->app->instance(Authorizer::class, $authorizer);

        $requests = [
            'PAGE' => [
                'change_type' => 'PAGE',
                'page_code' => 'attendance',
                'proposed' => ['actions' => []],
            ],
            'PERMISSION' => [
                'change_type' => 'PERMISSION',
                'capability_code' => 'time.attendance.manage',
                'proposed' => ['state' => 'RETIRED'],
            ],
            'ROLE' => [
                'change_type' => 'ROLE',
                'role_code' => (string) $role->code,
                'proposed' => ['pages' => [], 'grants' => []],
            ],
            'USER' => [
                'change_type' => 'USER',
                'user_id' => (int) $actor->id,
                'proposed' => ['roles' => []],
            ],
        ];

        foreach ($requests as $changeType => $payload) {
            $this->postJson('/v1/system/authorization/preview-change', $payload, $headers)
                ->assertForbidden();
            $this->assertSame(0, IamCatalogRevision::query()->count(), $changeType.' preview must not write.');
        }
    }

    public function test_page_preview_affected_users_use_only_effective_user_roles(): void
    {
        [, $headers] = $this->wildcardActor();
        $published = $this->createAndPublishPage($headers, 'attendance', 0);
        $role = $this->role('PREVIEW_EFFECTIVE_USER_ROLE');
        RoleCapability::query()->create([
            'role_code' => (string) $role->code,
            'capability_code' => 'time.shift.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $effective = User::factory()->create(['auth_version' => 1]);
        $expired = User::factory()->create(['auth_version' => 1]);
        $future = User::factory()->create(['auth_version' => 1]);
        $revoked = User::factory()->create(['auth_version' => 1]);
        $inactive = User::factory()->create(['auth_version' => 1]);

        $base = [
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic effective user role matrix.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
        ];
        UserRole::query()->create([...$base, 'user_id' => (int) $effective->id]);
        UserRole::query()->create([
            ...$base,
            'user_id' => (int) $expired->id,
            'valid_to' => '2026-11-01 00:00:00',
        ]);
        UserRole::query()->create([
            ...$base,
            'user_id' => (int) $future->id,
            'valid_from' => '2027-01-01 00:00:00',
        ]);
        UserRole::query()->create([
            ...$base,
            'user_id' => (int) $revoked->id,
            'revoked_at' => '2026-11-15 00:00:00',
        ]);
        UserRole::query()->create([
            ...$base,
            'user_id' => (int) $inactive->id,
            'state' => 'REVOKED',
        ]);

        $preview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PAGE',
            'page_code' => 'attendance',
            'catalog_version' => $published['catalog_version'],
            'proposed' => [
                'actions' => [],
            ],
        ], $headers)->assertOk()
            ->assertJsonPath('data.affected_user_count', 1)
            ->assertJsonPath('data.affected_users', [(int) $effective->id])
            ->json('data');

        $orphanBlocker = null;
        foreach ((array) $preview['blockers'] as $blocker) {
            if (is_array($blocker) && ($blocker['reason'] ?? null) === 'ORPHANED_CAPABILITY_CONFIRMATION_REQUIRED') {
                $orphanBlocker = $blocker;
                break;
            }
        }
        $this->assertIsArray($orphanBlocker);
        $this->assertSame([(int) $effective->id], $orphanBlocker['affected_users']);
    }

    public function test_permission_preview_returns_metadata_diff_and_reports_code_owned_identity_fields(): void
    {
        [, $headers] = $this->wildcardActor();
        $capability = Capability::query()->whereKey('time.attendance.manage')->firstOrFail();
        $before = $capability->only([
            'name_zh',
            'module_code',
            'description_zh',
            'resource',
            'actions_json',
            'anchor_types_json',
            'field_profile_max',
            'risk',
            'registry_ref',
        ]);

        $preview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'PERMISSION',
            'capability_code' => 'time.attendance.manage',
            'resource' => 'invented_resource',
            'proposed' => [
                'name_zh' => '合成放大的考勤权限',
                'module_code' => 'ATT',
                'description_zh' => '仅用于 preview metadata diff 的合成说明。',
                'code' => 'invented.permission',
                'actions' => ['delete-everything'],
                'anchor_types' => ['SELF'],
                'field_profile_max' => 'P3_RESTRICTED',
                'risk' => 'critical',
                'registry_ref' => 'invented.registry',
            ],
        ], $headers)->assertOk()->json('data');

        $this->assertSame($capability->name_zh, $preview['diff']['metadata']['name_zh']['from']);
        $this->assertSame('合成放大的考勤权限', $preview['diff']['metadata']['name_zh']['to']);
        $this->assertSame('ATT', $preview['diff']['metadata']['module_code']['to']);
        $this->assertSame('仅用于 preview metadata diff 的合成说明。', $preview['diff']['metadata']['description_zh']['to']);

        $reasons = array_values(array_filter(array_map(
            static fn (mixed $blocker): string => is_array($blocker) ? (string) ($blocker['reason'] ?? '') : '',
            (array) $preview['blockers'],
        )));
        $this->assertSame(7, count(array_keys($reasons, 'CAPABILITY_IDENTITY_IMMUTABLE', true)));
        foreach (['code', 'resource', 'actions', 'anchor_types', 'field_profile_max', 'risk', 'registry_ref'] as $field) {
            $this->assertContains($field, array_column($preview['blockers'], 'field'));
        }

        $this->assertSame($before, $capability->fresh()->only(array_keys($before)));
        $this->assertSame(0, IamCatalogRevision::query()->count());
    }

    public function test_role_preview_rejects_nonassignable_unpublished_pages_and_actions_from_ungranted_pages(): void
    {
        [, $headers] = $this->wildcardActor();
        $this->createAndPublishPage($headers, 'hr-employees', 0);
        $this->createAndPublishPage($headers, 'attendance', $this->catalogVersion());
        $role = $this->role('ROLE_PREVIEW_PARITY');

        IamPage::query()->create([
            'page_code' => 'employee-detail',
            'node_type' => 'detail',
            'parent_id' => null,
            'route_key' => 'employee-detail',
            'component_key' => 'employee/detail',
            'name_zh' => '合成未发布详情页',
            'icon_key' => null,
            'description' => null,
            'sort_order' => 10,
            'menu_visible' => false,
            'state' => 'DRAFT',
            'required_read_code' => 'people.employee.read',
            'detail_of' => 'hr-employees',
            'protected' => false,
            'origin' => IamPage::ORIGIN_CATALOG,
            'version' => 1,
            'created_by' => null,
            'updated_by' => null,
        ]);

        $nonAssignable = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'ROLE',
            'role_code' => (string) $role->code,
            'proposed' => [
                'pages' => ['workspace'],
                'grants' => [],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($nonAssignable, 'UNKNOWN_PAGE_CODE'));

        $unpublished = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'ROLE',
            'role_code' => (string) $role->code,
            'proposed' => [
                'pages' => ['employee-detail'],
                'grants' => [],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($unpublished, 'UNKNOWN_PAGE_CODE'));

        $wrongPage = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'ROLE',
            'role_code' => (string) $role->code,
            'proposed' => [
                'pages' => ['hr-employees'],
                'grants' => [[
                    'capability' => 'time.shift.manage',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ]],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($wrongPage, 'PAGE_REQUIRED_FOR_ACTION'));
    }

    public function test_role_preview_converts_actor_ceiling_refusals_to_blockers(): void
    {
        [, $ownerHeaders] = $this->wildcardActor();
        $this->createAndPublishPage($ownerHeaders, 'attendance', 0);
        $role = $this->role('ROLE_PREVIEW_CEILING');

        [, $readOnlyHeaders] = $this->limitedActor(['iam.permission.read', 'iam.role.read']);

        $preview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'ROLE',
            'role_code' => (string) $role->code,
            'proposed' => [
                'pages' => ['attendance'],
                'grants' => [[
                    'capability' => 'time.shift.manage',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P1_INTERNAL',
                ]],
            ],
        ], $readOnlyHeaders)->assertOk()->json('data');

        $this->assertTrue($this->containsBlockerReason($preview, 'PRIVILEGE_ESCALATION_FORBIDDEN'));
    }

    public function test_user_preview_rejects_inactive_roles_and_invalid_assignment_windows(): void
    {
        [, $headers] = $this->wildcardActor();
        $target = User::factory()->create(['auth_version' => 1]);

        $expired = $this->role('USER_PREVIEW_EXPIRED');
        $expired->forceFill(['expires_at' => '2026-01-01 00:00:00'])->save();
        $active = $this->role('USER_PREVIEW_ACTIVE');

        $expiredPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => [
                'roles' => [(string) $expired->code],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($expiredPreview, 'ROLE_INACTIVE'));

        $windowPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => [
                'roles' => [(string) $active->code],
                'valid_from' => '2026-12-10',
                'valid_to' => '2026-12-01',
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($windowPreview, 'ROLE_ASSIGNMENT_WINDOW_INVALID'));
    }

    public function test_user_preview_reports_role_anchor_actor_ceiling_and_last_super_admin_blockers(): void
    {
        [$actor, $headers] = $this->wildcardActor();
        $target = User::factory()->create(['auth_version' => 1]);

        $escalatingRole = $this->role('USER_PREVIEW_ESCALATING');
        RoleCapability::query()->create([
            'role_code' => (string) $escalatingRole->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '999',
            'anchor_id' => 999,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        [, $limitedPreviewHeaders] = $this->limitedActor(['iam.permission.read', 'iam.user.read']);
        $anchorPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => [
                'roles' => [(string) $escalatingRole->code],
            ],
        ], $limitedPreviewHeaders)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($anchorPreview, 'PRIVILEGE_ESCALATION_FORBIDDEN'));

        $ceilingRole = $this->role('USER_PREVIEW_CEILING');
        RoleCapability::query()->create([
            'role_code' => (string) $ceilingRole->code,
            'capability_code' => 'time.shift.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        [, $userReaderHeaders] = $this->limitedActor(['iam.permission.read', 'iam.user.read']);
        $ceilingPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => [
                'roles' => [(string) $ceilingRole->code],
            ],
        ], $userReaderHeaders)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($ceilingPreview, 'PRIVILEGE_ESCALATION_FORBIDDEN'));

        $auth = $this->loginAs($actor);
        $headers = ['X-CSRF-Token' => $auth['csrf']];

        $superAdmin = Role::query()->create([
            'code' => 'SUPER_ADMIN',
            'name' => '合成最后超级管理员',
            'kind' => 'PROTECTED',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic final super-administrator fixture.',
            'expires_at' => null,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id,
            'role_code' => (string) $superAdmin->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic final super-administrator role.',
            'auth_version' => (int) $actor->auth_version,
            'state' => 'ACTIVE',
        ]);
        $lastAdminPreview = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $actor->id,
            'proposed' => [
                'roles' => [],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($lastAdminPreview, 'LAST_ENABLED_ADMIN_PROTECTED'));
    }

    public function test_user_preview_reports_sod_risks_unless_acknowledged(): void
    {
        [, $headers] = $this->wildcardActor();
        $target = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, (int) $target->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.audit.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        $sodRole = $this->role('USER_PREVIEW_SOD');
        RoleCapability::query()->create([
            'role_code' => (string) $sodRole->code,
            'capability_code' => 'iam.role.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $blocked = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => [
                'roles' => [(string) $sodRole->code],
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertTrue($this->containsBlockerReason($blocked, 'SOD_RISK_NOT_ACKNOWLEDGED'));

        $acknowledged = $this->postJson('/v1/system/authorization/preview-change', [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => [
                'roles' => [(string) $sodRole->code],
                'acknowledge_sod_risk' => true,
            ],
        ], $headers)->assertOk()->json('data');
        $this->assertFalse($this->containsBlockerReason($acknowledged, 'SOD_RISK_NOT_ACKNOWLEDGED'));
    }

    /**
     * @param  array<string, int|string|null>  $bindingOverrides
     * @param  array<string, string>  $roleOverrides
     */
    #[DataProvider('userRoleValidityCases')]
    public function test_user_preview_calculates_role_additions_from_effective_bindings(
        array $bindingOverrides,
        array $roleOverrides,
        bool $isCurrent,
        string $now,
    ): void {
        $this->clock->setNow($now);
        [, $pageAdminHeaders] = $this->wildcardActor();
        $this->createAndPublishPage($pageAdminHeaders, 'system-users', 0);
        [$actor, $headers] = $this->limitedActor(['iam.permission.read', 'iam.user.read', 'iam.role.manage']);
        $target = User::factory()->create(['auth_version' => 2]);
        $role = $this->role('USER_PREVIEW_EFFECTIVE');
        $role->forceFill($roleOverrides)->save();
        foreach (['people.employee.manage', 'iam.role.manage'] as $capability) {
            RoleCapability::query()->create([
                'role_code' => (string) $role->code,
                'capability_code' => $capability,
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]);
        }
        AuthorityBinding::factory()
            ->forPrincipal((int) $target->id, 2)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.audit.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        $binding = UserRole::query()->create([
            'user_id' => (int) $target->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'auth_version' => 2,
            'state' => 'ACTIVE',
            'reason' => 'Synthetic preview role binding.',
            ...$bindingOverrides,
        ]);
        $bindingSnapshot = [];
        foreach (['auth_version', 'state', 'revoked_at', 'valid_from', 'valid_to'] as $field) {
            $bindingSnapshot[$field] = $binding->getRawOriginal($field);
        }
        $planner = app(RoleAuthorityPlanner::class);
        $plannerHasRole = $planner->effectiveUserRoles($target, 2)
            ->contains(static fn (UserRole $effectiveRole): bool => (string) $effectiveRole->role_code === (string) $role->code);
        $this->assertSame($isCurrent, $plannerHasRole, 'The matrix expectation must match RoleAuthorityPlanner UTC-day semantics.');
        $window = ['valid_from' => '2026-11-30', 'valid_to' => '2026-12-02'];
        $previewPayload = [
            'change_type' => 'USER',
            'user_id' => (int) $target->id,
            'proposed' => ['roles' => [(string) $role->code], ...$window],
        ];
        $preview = $this->postJson('/v1/system/authorization/preview-change', $previewPayload, $headers)->assertOk()
            ->assertJsonPath('data.writes_performed', false)
            ->assertJsonPath('data.diff.roles_added', $isCurrent ? [] : [(string) $role->code])
            ->assertJsonPath('data.diff.roles_removed', [])
            ->assertJsonPath('data.diff.capabilities_added', $isCurrent ? [] : ['iam.role.manage', 'people.employee.manage'])
            ->json('data');

        if ($roleOverrides !== []) {
            $this->assertTrue($this->containsBlockerReason($preview, 'ROLE_INACTIVE'));
        } elseif (! $isCurrent) {
            $this->assertTrue($this->containsBlockerReason($preview, 'PRIVILEGE_ESCALATION_FORBIDDEN'));
            $this->assertTrue($this->containsBlockerReason($preview, 'SOD_RISK_NOT_ACKNOWLEDGED'));
        } else {
            $this->assertSame([], $preview['blockers']);
        }
        $persistedBinding = UserRole::query()->whereKey($binding->id)->firstOrFail();
        foreach ($bindingSnapshot as $field => $value) {
            $this->assertSame($value, $persistedBinding->getRawOriginal($field));
        }
        $this->assertSame(1, UserRole::query()->where('user_id', $target->id)->count());
        $this->assertSame(2, (int) $target->refresh()->auth_version);
    }

    /**
     * @return array<string, array{array<string, int|string|null>, array<string, string>, bool, string}>
     */
    public static function userRoleValidityCases(): array
    {
        $utcNow = '2026-11-30T18:00:00Z';

        return [
            'previous authorization generation' => [['auth_version' => 1], [], false, $utcNow],
            'revoked timestamp' => [['revoked_at' => '2026-11-15 00:00:00'], [], false, $utcNow],
            'inactive binding state' => [['state' => 'REVOKED'], [], false, $utcNow],
            'binding begins tomorrow in UTC after local date rolled over' => [['valid_from' => '2026-12-01 12:00:00'], [], false, $utcNow],
            'binding end at local day start remains current in UTC day' => [['valid_to' => '2026-12-01 00:00:00'], [], true, $utcNow],
            'disabled role' => [[], ['status' => 'DISABLED'], false, $utcNow],
            'role expiring at the current instant' => [[], ['expires_at' => '2026-11-30 18:00:00'], false, $utcNow],
            'open-ended binding starting within both current days' => [['valid_from' => '2026-11-30 12:00:00'], [], true, $utcNow],
            'finite binding ending within both current days' => [['valid_to' => '2026-12-01 12:00:00'], [], true, $utcNow],
            'normal company date agrees with UTC date' => [['valid_from' => '2026-12-01 12:00:00'], [], true, '2026-12-01T04:00:00Z'],
        ];
    }

    /**
     * @param  array<string, mixed>  $preview
     */
    private function containsBlockerReason(array $preview, string $reason): bool
    {
        foreach ((array) ($preview['blockers'] ?? []) as $blocker) {
            if (is_array($blocker) && ($blocker['reason'] ?? null) === $reason) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  list<string>  $capabilities
     * @return array{0: User, 1: array<string, string>}
     */
    private function limitedActor(array $capabilities): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2026-01-01 00:00:00',
                    'valid_to' => '2027-01-01 00:00:00',
                ]);
        }
        $auth = $this->loginAs($actor);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    /**
     * @return array{0: User, 1: array<string, string>}
     */
    private function wildcardActor(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
        $auth = $this->loginAs($actor);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, string>
     */
    private function writeHeaders(array $headers, string $key): array
    {
        return [...$headers, 'Idempotency-Key' => $key];
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, mixed>
     */
    private function createAndPublishPage(array $headers, string $pageCode, int $catalogVersion): array
    {
        $resource = app(RegisteredResourceCatalog::class)->find($pageCode);
        $this->assertNotNull($resource, "Registered resource {$pageCode} is missing.");

        $type = match ((string) $resource['kind']) {
            'detail' => 'DETAIL',
            'base' => 'SYSTEM',
            default => 'PAGE',
        };
        $created = $this->postJson('/v1/system/pages', [
            'type' => $type,
            'page_code' => $pageCode,
            'route_key' => (string) $resource['route_key'],
            'component_key' => (string) $resource['component_key'],
            'required_read_code' => (string) $resource['required_read_code'],
            'name_zh' => '合成页面权限关系',
            'sort_order' => 10,
            'menu_visible' => false,
            'catalog_version' => $catalogVersion,
        ], $this->writeHeaders($headers, 'page-permission-create-'.$pageCode))
            ->assertCreated()
            ->json('data');

        return $this->postJson('/v1/system/pages/'.$pageCode.'/publish', [
            'expected_version' => $created['version'],
            'catalog_version' => $created['catalog_version'],
        ], $this->writeHeaders($headers, 'page-permission-publish-'.$pageCode))
            ->assertOk()
            ->json('data');
    }

    /**
     * The integration base enforces exact published page/action ownership on
     * every capability-guarded API. Bootstrap the code-owned page-management
     * surface so Step 8 fixtures exercise the real page administrator rather
     * than weakening that runtime gate.
     */
    private function seedPageAdminBootstrap(): void
    {
        foreach (['system-pages', 'system-roles'] as $pageCode) {
            $resource = app(RegisteredResourceCatalog::class)->find($pageCode);
            $this->assertNotNull($resource);

            IamPage::query()->create([
                'page_code' => $pageCode,
                'node_type' => (string) $resource['kind'],
                'parent_id' => null,
                'route_key' => (string) $resource['route_key'],
                'component_key' => (string) $resource['component_key'],
                'name_zh' => $pageCode === 'system-pages' ? '页面目录管理' : '角色管理',
                'icon_key' => 'Lock',
                'description' => null,
                'sort_order' => 1,
                'menu_visible' => true,
                'state' => 'ACTIVE',
                'required_read_code' => (string) $resource['required_read_code'],
                'detail_of' => null,
                'protected' => true,
                'version' => 1,
                'created_by' => null,
                'updated_by' => null,
            ]);

            foreach ($resource['actions'] as $index => $action) {
                IamPageAction::query()->create([
                    'page_code' => $pageCode,
                    'action_key' => (string) $action['action_key'],
                    'capability_code' => (string) $action['capability_code'],
                    'label_zh' => (string) $action['label'],
                    'sort_order' => $index + 1,
                    'state' => 'ACTIVE',
                    'registry_ref' => $pageCode.'@'.(string) $action['action_key'],
                    'version' => 1,
                ]);
            }
        }
    }

    /**
     * @param  array<string, string>  $headers
     * @return array<string, mixed>
     */
    private function permissionMoveFixture(array $headers): array
    {
        $target = $this->createAndPublishPage($headers, 'system-permissions', 0);
        IamPageAction::query()->where('page_code', 'system-permissions')
            ->where('action_key', 'system.permissions.bind-page')->delete();
        $actions = IamPageAction::query()->where('page_code', 'system-permissions')->orderBy('sort_order')->get()
            ->map(static fn (IamPageAction $row): array => $row->only(['action_key', 'capability_code', 'state', 'sort_order']))
            ->all();
        $actions[] = ['action_key' => 'system.permissions.bind-page', 'capability_code' => 'iam.page.bind-permission'];

        return [
            'expected_version' => $target['version'],
            'catalog_version' => $target['catalog_version'],
            'read_capability' => 'iam.permission.read',
            'actions' => $actions,
            'reason' => 'Move the synthetic page binding relation.',
            'move_from' => [
                'page_code' => 'system-pages',
                'action_key' => 'system.pages.configure-permissions',
                'expected_version' => 1,
                'target_action_key' => 'system.permissions.bind-page',
            ],
        ];
    }

    private function pagePermissionAuditCount(): int
    {
        return $this->app['db']->table('audit_events')->where('action', 'iam.page.permissions.changed')->count();
    }

    private function role(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => '合成页面权限角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic page permission role fixture.',
            'expires_at' => null,
        ]);
    }

    /**
     * @param  array<string, mixed>  $resource
     * @return array<string, mixed>
     */
    private function compiledAction(array $resource, string $actionKey): array
    {
        foreach ($resource['actions'] as $action) {
            if ((string) ($action['action_key'] ?? '') === $actionKey) {
                return $action;
            }
        }

        $this->fail("Compiled action {$actionKey} is missing from {$resource['page_code']}.");
    }

    private function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }
}
