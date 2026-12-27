<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\Engagement\Models\Notice;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamUiPermission;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\RoleUiPermission;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Modules\IAM\Services\RoleAdminService;
use App\Modules\Platform\Models\AuditEvent;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Yaml\Yaml;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27RoleAdminApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_empty_normal_role_is_created_and_defaulted_temporary_roles_require_expiry(): void
    {
        [$actor, $headers] = $this->admin();
        $payload = [
            'code' => 'EMPTY_SPECIALIST',
            'name' => 'Empty specialist',
            'purpose' => 'Synthetic role awaiting authorization.',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'expires_at' => null,
            'reason' => 'Synthetic empty role.',
        ];

        $this->postJson('/v1/roles', $payload, $this->writeHeaders($headers, 'role-empty-create'))
            ->assertCreated()
            ->assertJsonPath('data.code', 'EMPTY_SPECIALIST')
            ->assertJsonPath('data.capabilities', []);
        $this->postJson('/v1/roles', [
            'code' => 'EMPTY_ARRAY_SPECIALIST', 'name' => 'Empty array specialist',
            'purpose' => 'Synthetic role with explicit empty capabilities array.', 'kind' => 'NORMAL',
            'status' => 'ACTIVE', 'capabilities' => [],
        ], $this->writeHeaders($headers, 'role-empty-array-create'))
            ->assertCreated()
            ->assertJsonPath('data.capabilities', []);

        $this->assertDatabaseHas('roles', ['code' => 'EMPTY_SPECIALIST', 'kind' => 'NORMAL', 'status' => 'ACTIVE', 'expires_at' => null]);
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'EMPTY_SPECIALIST']);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'EMPTY_SPECIALIST']);

        $this->postJson('/v1/roles', [
            'code' => 'TEMPORARY_WITHOUT_EXPIRY',
            'name' => 'Temporary without expiry',
            'purpose' => 'Synthetic temporary role lacking expiry.',
            'kind' => 'TEMPORARY',
        ], $this->writeHeaders($headers, 'role-temporary-expiry'))
            ->assertUnprocessable();
        $this->assertDatabaseMissing('roles', ['code' => 'TEMPORARY_WITHOUT_EXPIRY']);
    }

    public function test_patch_cannot_disable_a_role_outside_the_disable_lifecycle(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('PATCH_DISABLE_TARGET', (int) $actor->id);
        $member = User::factory()->create(['auth_version' => 1]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic PATCH lifecycle guard.', 'auth_version' => 1, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);
        Session::query()->create([
            'id' => 'patch-disable-session', 'tenant_id' => (int) $member->tenant_id, 'user_id' => (int) $member->id,
            'token_hash' => hash('sha256', 'patch-token'), 'auth_version' => 1, 'csrf_hash' => hash('sha256', 'patch-csrf'), 'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(), 'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(), 'created_at' => $this->clock->now(),
        ]);

        $this->patchJson('/v1/roles/PATCH_DISABLE_TARGET', [
            'status' => 'DISABLED', 'name' => 'Cannot bypass lifecycle',
        ], $this->writeHeaders($headers, 'patch-role-disable-forbidden'))
            ->assertUnprocessable();

        $this->assertSame('ACTIVE', (string) $role->fresh()->status);
        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'ACTIVE']);
        $this->assertNull(Session::query()->where('id', 'patch-disable-session')->value('revoked_at'));
    }

    public function test_patch_can_omit_name_without_undefined_index_error(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('PATCH_METADATA_ROLE', (int) $actor->id);

        $this->patchJson('/v1/roles/PATCH_METADATA_ROLE', ['purpose' => 'Updated purpose with omitted display name.'],
            $this->writeHeaders($headers, 'patch-omitted-name'))
            ->assertOk()
            ->assertJsonPath('data.name', $role->name)
            ->assertJsonPath('data.purpose', 'Updated purpose with omitted display name.');
    }

    public function test_patch_idempotency_detects_changes_to_every_optional_field_and_null_presence(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('PATCH_METADATA_ROLE', (int) $actor->id);
        $request = ['purpose' => $role->purpose, 'kind' => 'NORMAL'];
        $headers = $this->writeHeaders($headers, 'patch-metadata-idempotency');

        $this->patchJson('/v1/roles/PATCH_METADATA_ROLE', $request, $headers)->assertOk();
        $this->patchJson('/v1/roles/PATCH_METADATA_ROLE', $request, $headers)->assertOk();
        foreach ([
            array_replace($request, ['name' => 'Different metadata role']),
            array_replace($request, ['purpose' => 'Different purpose for role.']),
            array_replace($request, ['kind' => 'TEMPORARY']),
            array_replace($request, ['expires_at' => '2027-11-23']),
            array_replace($request, ['expires_at' => null]),
        ] as $changedRequest) {
            $response = $this->patchJson('/v1/roles/PATCH_METADATA_ROLE', $changedRequest, $headers);
            $response->assertStatus(409)
                ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
        }
    }

    public function test_patch_rejects_expiry_change_with_current_assignment_and_preserves_authority(): void
    {
        [$actor, $headers] = $this->admin();
        $holder = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PATCH_EXPIRY_ROLE', (int) $actor->id);
        $role->forceFill(['kind' => 'TEMPORARY', 'expires_at' => '2027-11-23 00:00:00'])->save();
        RoleCapability::query()->create([
            'role_code' => $role->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
        ]);
        $assignment = $this->roleAssignment($role, $holder, $actor);
        $this->app->make(AuthorizationMaterializer::class)
            ->rebuildForRole((string) $role->code, 'test.role.expiry.seed', true);
        $beforeVersion = (int) $holder->fresh()->auth_version;
        $binding = [
            'principal_id' => $holder->id, 'auth_version' => $beforeVersion,
            'capability_code' => 'people.employee.read', 'source_type' => 'ROLE', 'source_binding_key' => $assignment->binding_key,
        ];
        $this->assertDatabaseHas('authority_bindings', $binding);

        $sequence = 0;
        $roleReads = [];
        $assignmentReads = [];
        DB::listen(static function (QueryExecuted $query) use (&$sequence, &$roleReads, &$assignmentReads): void {
            $sequence++;
            $sql = strtolower($query->sql);
            $bindings = array_map('strval', $query->bindings);
            $normalizedSql = str_replace(['`', '"'], '', $sql);
            if (str_starts_with($sql, 'select') && str_contains($normalizedSql, 'from roles')
                && in_array('PATCH_EXPIRY_ROLE', $bindings, true)) {
                $roleReads[] = ['sequence' => $sequence, 'level' => DB::transactionLevel(), 'sql' => $sql];
            }
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "user_roles"')
                && in_array('PATCH_EXPIRY_ROLE', $bindings, true)) {
                $assignmentReads[] = ['sequence' => $sequence, 'level' => DB::transactionLevel(), 'sql' => $sql];
            }
        });

        $this->patchJson('/v1/roles/PATCH_EXPIRY_ROLE', ['expires_at' => '2026-11-22'],
            $this->writeHeaders($headers, 'patch-expiry-current-assignment'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE');

        $this->assertNotEmpty($roleReads);
        $this->assertNotEmpty($assignmentReads);
        $this->assertGreaterThan($roleReads[0]['sequence'], $assignmentReads[0]['sequence']);
        $this->assertSame($roleReads[0]['level'], $assignmentReads[0]['level']);
        if (DB::connection()->getDriverName() !== 'sqlite') {
            $this->assertStringContainsString('for update', $roleReads[0]['sql']);
        }
        $this->assertStringNotContainsString('for update', $assignmentReads[0]['sql']);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'expires_at' => '2027-11-23 00:00:00', 'version' => 1]);
        $this->assertSame($beforeVersion, (int) $holder->fresh()->auth_version);
        $this->assertDatabaseHas('user_roles', [
            'user_id' => $holder->id, 'auth_version' => $beforeVersion, 'binding_key' => $assignment->binding_key, 'state' => 'ACTIVE',
        ]);
        $this->assertDatabaseHas('authority_bindings', $binding);

        $this->patchJson('/v1/roles/PATCH_EXPIRY_ROLE', [
            'name' => 'Renamed assigned role', 'kind' => 'TEMPORARY', 'expires_at' => '2027-11-23',
        ], $this->writeHeaders($headers, 'patch-same-expiry-assigned-role'))
            ->assertOk()
            ->assertJsonPath('data.name', 'Renamed assigned role')
            ->assertJsonPath('data.version', 1);
        $this->assertSame('2027-11-23 00:00:00', (string) $role->fresh()->getRawOriginal('expires_at'));
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'expires_at' => '2027-11-23 00:00:00', 'version' => 1]);
    }

    public function test_temporary_role_expiry_accepts_only_strict_calendar_dates_and_serializes_date_only(): void
    {
        [$actor, $headers] = $this->admin();
        $base = [
            'name' => 'Synthetic temporary role',
            'purpose' => 'Synthetic temporary role expiry contract.',
            'kind' => 'TEMPORARY',
            'status' => 'ACTIVE',
        ];

        foreach ([
            '2026-12-31T08:00:00+08:00',
            '2026-12-31 00:00:00',
            ' 2026-12-31',
            '2026-02-30',
        ] as $index => $invalidExpiry) {
            $this->postJson('/v1/roles', [
                ...$base,
                'code' => 'STRICT_EXPIRY_'.$index,
                'expires_at' => $invalidExpiry,
            ], $this->writeHeaders($headers, 'strict-role-expiry-invalid-'.$index))
                ->assertUnprocessable();
        }
        $this->assertDatabaseCount('roles', 0);

        $this->postJson('/v1/roles', [
            ...$base,
            'code' => 'STRICT_EXPIRY_VALID',
            'expires_at' => '2026-12-31',
        ], $this->writeHeaders($headers, 'strict-role-expiry-valid'))
            ->assertCreated()
            ->assertJsonPath('data.expires_at', '2026-12-31');

        $this->assertDatabaseHas('roles', [
            'code' => 'STRICT_EXPIRY_VALID',
            'expires_at' => '2026-12-31 00:00:00',
        ]);

        $this->patchJson('/v1/roles/STRICT_EXPIRY_VALID', [
            'expires_at' => '2027-01-01T00:00:00Z',
        ], $this->writeHeaders($headers, 'strict-role-expiry-patch-invalid'))
            ->assertUnprocessable();
        $this->assertDatabaseHas('roles', [
            'code' => 'STRICT_EXPIRY_VALID',
            'expires_at' => '2026-12-31 00:00:00',
        ]);
    }

    public function test_patch_uses_utc_date_start_for_assignment_overlap(): void
    {
        $this->clock->set('2026-11-23T16:30:00Z');
        [$actor, $headers] = $this->admin();
        $role = $this->role('PATCH_BUSINESS_DAY_ROLE', (int) $actor->id);
        $expiredHolder = User::factory()->create(['auth_version' => 1]);
        $expiredAssignment = $this->roleAssignment($role, $expiredHolder, $actor, [
            'valid_from' => '2026-11-20 00:00:00', 'valid_to' => '2026-11-24 00:00:00',
        ]);

        $this->patchJson('/v1/roles/PATCH_BUSINESS_DAY_ROLE', [
            'kind' => 'TEMPORARY', 'expires_at' => '2027-11-24',
        ], $this->writeHeaders($headers, 'patch-expired-at-utc-day-start'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE');
        $this->assertDatabaseHas('user_roles', ['id' => $expiredAssignment->id, 'state' => 'ACTIVE']);
        $this->assertDatabaseHas('roles', ['code' => $role->code, 'kind' => 'NORMAL']);

        $liveRole = $this->role('PATCH_BUSINESS_DAY_LIVE', (int) $actor->id);
        $liveHolder = User::factory()->create(['auth_version' => 1]);
        RoleCapability::query()->create([
            'role_code' => $liveRole->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
        ]);
        $assignment = $this->roleAssignment($liveRole, $liveHolder, $actor, [
            'valid_from' => '2026-11-20 00:00:00', 'valid_to' => '2026-11-24 00:00:01',
        ]);
        $this->app->make(AuthorizationMaterializer::class)->rebuildForRole((string) $liveRole->code, 'test.business-day.seed', true);
        $binding = [
            'principal_id' => $liveHolder->id, 'auth_version' => (int) $liveHolder->fresh()->auth_version,
            'source_type' => 'ROLE', 'source_binding_key' => $assignment->binding_key,
        ];
        $this->assertDatabaseHas('authority_bindings', $binding);

        $this->patchJson('/v1/roles/PATCH_BUSINESS_DAY_LIVE', [
            'kind' => 'TEMPORARY', 'expires_at' => '2027-11-24',
        ], $this->writeHeaders($headers, 'patch-live-after-business-day-start'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE');
        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'ACTIVE']);
        $this->assertDatabaseHas('authority_bindings', $binding);
    }

    public function test_patch_rejects_kind_change_with_scheduled_assignment_but_allows_ended_and_revoked_rows(): void
    {
        [$actor, $headers] = $this->admin();
        $holder = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PATCH_SCHEDULED_ROLE', (int) $actor->id);
        $ended = $this->roleAssignment($role, $holder, $actor, [
            'valid_from' => $this->clock->now()->subYear(), 'valid_to' => $this->clock->now()->startOfDay(),
        ]);
        $scheduled = $this->roleAssignment($role, $holder, $actor, ['valid_from' => $this->clock->now()->addWeek()]);
        $payload = ['kind' => 'TEMPORARY', 'expires_at' => $this->clock->now()->addYear()->toDateString()];

        $this->patchJson('/v1/roles/PATCH_SCHEDULED_ROLE', $payload, $this->writeHeaders($headers, 'patch-scheduled-role'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE');

        $scheduled->forceFill(['state' => 'REVOKED', 'revoked_at' => $this->clock->now()])->save();
        $this->patchJson('/v1/roles/PATCH_SCHEDULED_ROLE', $payload, $this->writeHeaders($headers, 'patch-no-live-assignment'))
            ->assertOk()
            ->assertJsonPath('data.kind', 'TEMPORARY')
            ->assertJsonPath('data.version', 2);
        $this->assertDatabaseHas('user_roles', ['id' => $ended->id, 'state' => 'ACTIVE']);
    }

    public function test_role_detail_returns_versions_capabilities_and_member_counts(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('DETAIL_ROLE', (int) $actor->id);
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
        $member = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => null,
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic detail member.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/roles/DETAIL_ROLE', $headers)
            ->assertOk()
            ->assertJsonPath('data.code', 'DETAIL_ROLE')
            ->assertJsonPath('data.updated_at', $role->updated_at?->utc()->toIso8601ZuluString())
            ->assertJsonStructure(['data' => ['updated_at']])
            ->assertJsonPath('data.version', 1)
            ->assertJsonPath('data.protected', false)
            ->assertJsonPath('data.page_count', 1)
            ->assertJsonPath('data.member_count', 1)
            ->assertJsonPath('data.active_member_count', 1)
            ->assertJsonPath('data.capability_count', 1)
            ->assertJsonPath('data.capabilities.0.capability', 'people.employee.read');
    }

    public function test_role_members_projection_separates_current_and_historical_bindings(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('MEMBER_READ_ROLE', (int) $actor->id);
        $currentUser = User::factory()->create([
            'username' => 'member.current',
            'display_name' => 'Current Member',
            'auth_version' => 1,
        ]);
        $futureUser = User::factory()->create(['username' => 'member.future', 'auth_version' => 1]);
        $revokedUser = User::factory()->create(['username' => 'member.revoked', 'auth_version' => 1]);
        $current = UserRole::query()->create([
            'user_id' => (int) $currentUser->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => null,
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic current member.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        UserRole::query()->create([
            'user_id' => (int) $futureUser->id,
            'role_code' => $role->code,
            'valid_from' => '2026-12-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic future member.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        UserRole::query()->create([
            'user_id' => (int) $revokedUser->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic revoked member.',
            'auth_version' => 1,
            'state' => 'REVOKED',
            'revoked_at' => $this->clock->now(),
            'revoked_by' => (int) $actor->id,
            'row_version' => 2,
            'created_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/roles/MEMBER_READ_ROLE/members', $headers)
            ->assertOk()
            ->assertJsonPath('data.role_code', 'MEMBER_READ_ROLE')
            ->assertJsonPath('data.expected_role_version', 1)
            ->assertJsonPath('data.current.0.binding_id', (string) $current->binding_key)
            ->assertJsonPath('data.current.0.user_id', (int) $currentUser->id)
            ->assertJsonPath('data.current.0.username', 'member.current')
            ->assertJsonPath('data.current.0.display_name', 'Current Member')
            ->assertJsonPath('data.current.0.valid_from', '2026-11-23')
            ->assertJsonPath('data.current.0.valid_to', null)
            ->assertJsonCount(2, 'data.history');
    }

    public function test_role_member_changes_replace_two_users_in_one_replay_and_keep_history(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('MEMBER_BATCH_ROLE', (int) $actor->id);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
        $add = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $remove = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $removedBinding = UserRole::query()->create([
            'user_id' => (int) $remove->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic member to revoke.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        Session::query()->create([
            'id' => 'member-batch-add-session',
            'tenant_id' => (int) $add->tenant_id,
            'user_id' => (int) $add->id,
            'token_hash' => hash('sha256', 'member-batch-add'),
            'auth_version' => 1,
            'csrf_hash' => hash('sha256', 'member-batch-add-csrf'),
            'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(),
            'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(),
            'created_at' => $this->clock->now(),
        ]);
        Session::query()->create([
            'id' => 'member-batch-remove-session',
            'tenant_id' => (int) $remove->tenant_id,
            'user_id' => (int) $remove->id,
            'token_hash' => hash('sha256', 'member-batch-remove'),
            'auth_version' => 1,
            'csrf_hash' => hash('sha256', 'member-batch-remove-csrf'),
            'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(),
            'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(),
            'created_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/roles/MEMBER_BATCH_ROLE/member-changes', [
            'expected_role_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'reason' => 'Synthetic batch member replacement.',
            'changes' => [
                [
                    'user_id' => (int) $add->id,
                    'expected_user_version' => 1,
                    'operation' => 'UPSERT',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
                [
                    'user_id' => (int) $remove->id,
                    'expected_user_version' => 1,
                    'operation' => 'REVOKE',
                    'binding_id' => (string) $removedBinding->binding_key,
                ],
            ],
        ], $this->writeHeaders($headers, 'role-member-batch'))
            ->assertOk()
            ->assertJsonPath('data.role_code', 'MEMBER_BATCH_ROLE')
            ->assertJsonPath('data.expected_role_version', 1)
            ->assertJsonCount(2, 'data.affected_user_ids');

        $this->assertSame(2, (int) $add->fresh()->auth_version);
        $this->assertSame(2, (int) $add->fresh()->row_version);
        $this->assertSame(2, (int) $remove->fresh()->auth_version);
        $this->assertSame(2, (int) $remove->fresh()->row_version);
        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $add->id,
            'role_code' => 'MEMBER_BATCH_ROLE',
            'state' => 'ACTIVE',
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
        ]);
        $this->assertDatabaseHas('user_roles', [
            'id' => (int) $removedBinding->id,
            'state' => 'REVOKED',
            'revoked_by' => (int) $actor->id,
        ]);
        $this->assertNotNull(Session::query()->findOrFail('member-batch-add-session')->revoked_at);
        $this->assertNotNull(Session::query()->findOrFail('member-batch-remove-session')->revoked_at);
        $this->assertSame(2, AuditEvent::query()
            ->where('action', 'iam.user.role-bindings.replaced')
            ->count());
    }

    public function test_role_member_changes_roll_back_the_first_user_when_the_second_user_fails(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('MEMBER_BATCH_ROLLBACK', (int) $actor->id);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
        $first = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $second = User::factory()->create(['auth_version' => 1, 'row_version' => 4]);
        $beforeAudit = AuditEvent::query()->count();

        $this->postJson('/v1/roles/MEMBER_BATCH_ROLLBACK/member-changes', [
            'expected_role_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'reason' => 'Synthetic batch rollback.',
            'changes' => [
                [
                    'user_id' => (int) $first->id,
                    'expected_user_version' => 1,
                    'operation' => 'UPSERT',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
                [
                    'user_id' => (int) $second->id,
                    'expected_user_version' => 2,
                    'operation' => 'UPSERT',
                    'parameters' => [],
                    'valid_from' => '2026-11-23',
                    'valid_to' => '2027-01-01',
                ],
            ],
        ], $this->writeHeaders($headers, 'role-member-batch-rollback'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'USER_VERSION_CONFLICT');

        $this->assertSame(1, (int) $first->fresh()->auth_version);
        $this->assertSame(1, (int) $first->fresh()->row_version);
        $this->assertSame(1, (int) $second->fresh()->auth_version);
        $this->assertSame(4, (int) $second->fresh()->row_version);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $first->id]);
        $this->assertDatabaseMissing('user_roles', ['user_id' => (int) $second->id]);
        $this->assertSame($beforeAudit, AuditEvent::query()->count());
    }

    public function test_role_member_changes_reject_more_than_fifty_users(): void
    {
        [$actor, $headers] = $this->admin();
        $this->role('MEMBER_BATCH_LIMIT', (int) $actor->id);
        $changes = [];
        for ($index = 1; $index <= 51; $index++) {
            $changes[] = [
                'user_id' => $index,
                'expected_user_version' => 1,
                'operation' => 'REVOKE',
                'binding_id' => str_pad((string) $index, 26, '0', STR_PAD_LEFT),
            ];
        }

        $this->postJson('/v1/roles/MEMBER_BATCH_LIMIT/member-changes', [
            'expected_role_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'reason' => 'Synthetic oversized member batch.',
            'changes' => $changes,
        ], $this->writeHeaders($headers, 'role-member-batch-limit'))
            ->assertStatus(422);

        $this->assertDatabaseCount('user_roles', 0);
    }

    private function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /** @param array<string, mixed> $overrides */
    private function roleAssignment(Role $role, User $holder, User $actor, array $overrides = []): UserRole
    {
        return UserRole::query()->create($overrides + [
            'user_id' => (int) $holder->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic expiry assignment.', 'auth_version' => (int) $holder->auth_version,
            'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);
    }

    public function test_patch_edits_regular_preset_but_super_admin_is_only_editable_by_super_admin(): void
    {
        [$actor, $headers] = $this->admin();
        Role::query()->create([
            'code' => 'NORMAL_PRESET', 'name' => 'Normal preset', 'kind' => 'PRESET', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => (int) $actor->id, 'purpose' => 'Synthetic normal role preset.', 'expires_at' => null,
        ]);
        Role::query()->create([
            'code' => 'SUPER_ADMIN', 'name' => 'Protected admin', 'kind' => 'PROTECTED', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => null, 'purpose' => 'Synthetic protected administrator.', 'expires_at' => null,
        ]);

        $this->patchJson('/v1/roles/NORMAL_PRESET', [
            'name' => 'Renamed preset', 'purpose' => 'Updated synthetic role purpose.', 'kind' => 'NORMAL', 'expires_at' => null,
        ], $this->writeHeaders($headers, 'role-patch-preset'))
            ->assertOk()
            ->assertJsonPath('data.name', 'Renamed preset');

        $this->patchJson('/v1/roles/SUPER_ADMIN', ['name' => 'Modified admin'], $this->writeHeaders($headers, 'role-patch-protected'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_ROLE_IMMUTABLE');
    }

    public function test_copy_preserves_authorization_but_not_members_and_starts_draft(): void
    {
        [$actor, $headers] = $this->admin();
        $this->organization->knownUnits[21] = true;
        $source = Role::query()->create([
            'code' => 'COPYABLE_ROLE', 'name' => 'Copyable role', 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => (int) $actor->id, 'purpose' => 'Synthetic source role purpose.', 'expires_at' => null,
        ]);
        RolePage::query()->create(['role_code' => $source->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        RoleCapability::query()->create([
            'role_code' => $source->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'ORG_UNIT',
            'anchor_mode' => 'FIXED', 'anchor_key' => '21', 'anchor_id' => 21, 'field_profile' => 'P1_INTERNAL',
        ]);
        UserRole::query()->create([
            'user_id' => (int) $actor->id, 'role_code' => $source->code, 'valid_from' => $this->clock->now(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id, 'reason' => 'Synthetic membership.',
            'auth_version' => (int) $actor->auth_version, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/roles/COPYABLE_ROLE/copy', [
            'code' => 'COPY_RESULT', 'name' => 'Copy result', 'purpose' => 'Synthetic copied role purpose.',
        ], $this->writeHeaders($headers, 'role-copy-result'))
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT');

        $this->assertDatabaseHas('role_pages', ['role_code' => 'COPY_RESULT', 'page_code' => 'hr-employees']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'COPY_RESULT', 'anchor_mode' => 'FIXED', 'anchor_key' => '21', 'anchor_id' => 21]);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'COPY_RESULT']);
    }

    public function test_copy_preserves_only_available_exact_ui_choices_in_a_draft_and_audits_once(): void
    {
        [$actor, $headers] = $this->admin();
        $source = $this->role('COPY_UI_SOURCE', (int) $actor->id);
        $savedPairs = [
            ['permission_key' => 'people.employee', 'operation_key' => 'create'],
            ['permission_key' => 'people.employee', 'operation_key' => 'read'],
            ['permission_key' => 'people.employee', 'operation_key' => 'delete'],
            ['permission_key' => 'time.attendance', 'operation_key' => 'create'],
        ];
        foreach ($savedPairs as $pair) {
            RoleUiPermission::query()->create([
                'role_code' => $source->code,
                ...$pair,
                'created_at' => $this->clock->now(),
            ]);
        }
        IamUiPermission::query()->where('permission_key', 'people.employee')->where('operation_key', 'delete')->update(['state' => 'RETIRED']);
        IamPage::query()->where('page_code', 'attendance')->update(['state' => 'DISABLED']);
        $member = User::factory()->create();
        $binding = UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => $source->code,
            'valid_from' => $this->clock->now(), 'valid_to' => $this->clock->now()->addYear(),
            'granted_by' => (int) $actor->id, 'reason' => 'Synthetic source membership.',
            'auth_version' => 1, 'state' => 'ACTIVE', 'row_version' => 1, 'created_at' => $this->clock->now(),
        ]);
        $bindingBefore = $binding->fresh()->getAttributes();
        $payload = ['code' => 'COPY_UI_RESULT', 'name' => 'Copy UI result', 'purpose' => 'Synthetic copied UI authorization.'];
        $writeHeaders = $this->writeHeaders($headers, 'copy-ui-result');

        $this->postJson('/v1/roles/'.$source->code.'/copy', $payload, $writeHeaders)
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT');
        $expectedUi = [['permission_key' => 'people.employee', 'operations' => ['create', 'read']]];
        $this->getJson('/v1/roles/COPY_UI_RESULT/authorization', $headers)
            ->assertOk()
            ->assertJsonPath('data.version', 1)
            ->assertJsonPath('data.ui_permissions', $expectedUi);
        $this->assertSame(2, RoleUiPermission::query()->where('role_code', 'COPY_UI_RESULT')->count());
        $this->assertSame(4, RoleUiPermission::query()->where('role_code', $source->code)->count());
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'COPY_UI_RESULT']);
        $this->assertSame($bindingBefore, $binding->fresh()->getAttributes());
        $this->assertSame(1, (int) $source->fresh()->version);
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => 'COPY_UI_RESULT']);
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'COPY_UI_RESULT']);

        $this->postJson('/v1/roles/'.$source->code.'/copy', $payload, $writeHeaders)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
        $audit = AuditEvent::query()->where('action', 'iam.role.copied')->where('aggregate_id', 'COPY_UI_RESULT')->sole();
        $this->assertSame($expectedUi, $audit->after_json['ui_permissions']);
        $this->assertSame((string) $source->code, $audit->metadata_json['source_role_code']);
        $this->assertSame(1, $audit->metadata_json['source_version']);
        $this->assertSame($this->catalogVersion(), $audit->metadata_json['catalog_version']);
    }

    public function test_copy_rechecks_actor_grant_ceiling_against_the_locked_source(): void
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.role.copy', 'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $source = $this->role('COPY_CEILING_SOURCE', (int) $actor->id);
        RoleCapability::query()->create([
            'role_code' => $source->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
        ]);
        $rejected = false;

        try {
            $this->app->make(RoleAdminService::class)->copy((string) $source->code, [
                'code' => 'COPY_CEILING_RESULT', 'name' => 'Copy ceiling result', 'purpose' => 'Synthetic denied copy ceiling.',
                'owner' => (int) $actor->id,
            ]);
        } catch (\App\Modules\IAM\Services\AdminProtectionException $exception) {
            $rejected = true;
            $this->assertSame('PRIVILEGE_ESCALATION_FORBIDDEN', $exception->details()['reason']);
        }

        $this->assertTrue($rejected, 'The locked copy path must enforce the existing actor grant ceiling.');
        $this->assertDatabaseMissing('roles', ['code' => 'COPY_CEILING_RESULT']);
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => 'COPY_CEILING_RESULT']);
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'COPY_CEILING_RESULT']);
        $this->assertDatabaseMissing('role_ui_permissions', ['role_code' => 'COPY_CEILING_RESULT']);
        $this->assertSame(0, AuditEvent::query()->where('action', 'iam.role.copied')->where('aggregate_id', 'COPY_CEILING_RESULT')->count());
    }

    public function test_copy_leaves_unavailable_page_selections_on_the_source_only(): void
    {
        [$actor, $headers] = $this->admin();
        $source = $this->role('COPY_PAGE_STATE_SOURCE', (int) $actor->id);
        foreach (['hr-employees', 'attendance'] as $pageCode) {
            RolePage::query()->create(['role_code' => $source->code, 'page_code' => $pageCode, 'created_at' => $this->clock->now()]);
        }
        IamPage::query()->where('page_code', 'attendance')->update(['state' => 'DISABLED']);

        $this->postJson('/v1/roles/'.$source->code.'/copy', [
            'code' => 'COPY_PAGE_STATE_RESULT', 'name' => 'Copy page state result', 'purpose' => 'Synthetic current available pages.',
        ], $this->writeHeaders($headers, 'copy-page-state-result'))->assertCreated();

        $this->assertSame(['hr-employees'], RolePage::query()->where('role_code', 'COPY_PAGE_STATE_RESULT')->orderBy('page_code')->pluck('page_code')->all());
        $this->assertSame(['attendance', 'hr-employees'], RolePage::query()->where('role_code', $source->code)->orderBy('page_code')->pluck('page_code')->all());
        $this->assertDatabaseHas('roles', ['code' => 'COPY_PAGE_STATE_RESULT', 'status' => 'DRAFT', 'version' => 1]);
    }

    public function test_role_copy_waits_for_catalog_lock_before_creating_a_draft(): void
    {
        [$actor, $headers] = $this->admin();
        $source = $this->role('COPY_UI_LOCK_SOURCE', (int) $actor->id);
        config()->set('iam.catalog.lock_wait_seconds', 0);
        $lock = \Illuminate\Support\Facades\Cache::lock(\App\Modules\IAM\Services\CatalogPublicationLock::KEY, 30);
        $this->assertTrue($lock->get());

        try {
            $this->postJson('/v1/roles/'.$source->code.'/copy', [
                'code' => 'COPY_UI_LOCK_RESULT', 'name' => 'Copy lock result', 'purpose' => 'Synthetic locked role copy.',
            ], $this->writeHeaders($headers, 'copy-ui-locked'))
                ->assertStatus(409)
                ->assertJsonPath('data.reason', 'CATALOG_PUBLICATION_BUSY');
            $this->assertDatabaseMissing('roles', ['code' => 'COPY_UI_LOCK_RESULT']);
            $this->assertSame(0, AuditEvent::query()->where('action', 'iam.role.copied')->where('aggregate_id', 'COPY_UI_LOCK_RESULT')->count());
        } finally {
            $lock->release();
        }
    }

    public function test_disable_previews_then_revokes_members_replays_sessions_and_activate_does_not_restore_membership(): void
    {
        [$actor, $headers] = $this->admin();
        $target = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('DISABLE_TARGET', (int) $actor->id);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $target->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id, 'reason' => 'Synthetic membership.',
            'auth_version' => 1, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);
        $session = Session::query()->create([
            'id' => 'disable-target-session', 'tenant_id' => (int) $target->tenant_id, 'user_id' => (int) $target->id,
            'token_hash' => hash('sha256', 'synthetic-token'), 'auth_version' => 1, 'csrf_hash' => hash('sha256', 'synthetic'), 'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(), 'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(), 'created_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/roles/DISABLE_TARGET/disable-preview', $headers)
            ->assertOk()
            ->assertJsonPath('data.affected_user_count', 1);
        $disableResponse = $this->postJson('/v1/roles/DISABLE_TARGET/disable', [], $this->writeHeaders($headers, 'role-disable-target'));
        $disableResponse->assertOk()
            ->assertJsonPath('data.role.status', 'DISABLED')
            ->assertJsonPath('data.revoked_user_count', 1);

        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'REVOKED']);
        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertNotNull($session->fresh()->revoked_at);
        $this->postJson('/v1/roles/DISABLE_TARGET/activate', [], $this->writeHeaders($headers, 'role-activate-target'))
            ->assertOk()
            ->assertJsonPath('data.role.status', 'ACTIVE');
        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'REVOKED']);
    }

    public function test_delete_rejects_future_memberships_and_workflow_lifecycle_or_engagement_references(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('REFERENCED_ROLE', (int) $actor->id);
        $target = User::factory()->create();
        UserRole::query()->create([
            'user_id' => (int) $target->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->addDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id, 'reason' => 'Future synthetic membership.',
            'auth_version' => 1, 'state' => 'ACTIVE', 'created_at' => $this->clock->now(),
        ]);

        $this->deleteJson('/v1/roles/REFERENCED_ROLE', [], $this->writeHeaders($headers, 'role-delete-future-member'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_IN_USE');
        $this->assertDatabaseHas('roles', ['code' => 'REFERENCED_ROLE']);

        UserRole::query()->where('role_code', $role->code)->delete();
        $this->assertDatabaseMissing('user_roles', ['role_code' => $role->code]);
        Notice::query()->create([
            'title' => 'Synthetic role audience', 'body' => 'Synthetic role audience reference.',
            'audience_json' => ['type' => 'ROLE', 'role_codes' => ['REFERENCED_ROLE']],
            'publish_at' => $this->clock->now(), 'created_by' => (int) $actor->id,
            'status' => 'DRAFT', 'requires_ack' => false, 'audience_count' => 0,
        ]);
        $this->deleteJson('/v1/roles/REFERENCED_ROLE', [], $this->writeHeaders($headers, 'role-delete-engagement-ref'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_REFERENCED')
            ->assertJsonPath('data.references.engagement', 1);
        WorkflowTemplate::query()->create([
            'code' => 'SYNTHETIC_ROLE_REF', 'name' => 'Synthetic role reference', 'version' => 1,
            'status' => 'DRAFT', 'definition_json' => ['nodes' => [[
                'key' => 'approve', 'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'REFERENCED_ROLE'],
            ]]], 'created_at' => $this->clock->now(),
        ]);

        $this->deleteJson('/v1/roles/REFERENCED_ROLE', [], $this->writeHeaders($headers, 'role-delete-workflow-ref'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_REFERENCED')
            ->assertJsonPath('data.references.workflow', 1);
        $this->assertDatabaseHas('roles', ['code' => 'REFERENCED_ROLE']);
    }

    public function test_authorization_get_returns_the_same_stable_union_as_compatibility_pages_read(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('AUTHORIZATION_VIEW');
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        foreach ([10, 11] as $anchorId) {
            RoleCapability::query()->create([
                'role_code' => $role->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'ORG_UNIT',
                'anchor_mode' => 'FIXED', 'anchor_key' => (string) $anchorId, 'anchor_id' => $anchorId, 'field_profile' => 'P1_INTERNAL',
            ]);
        }

        $authorizationResponse = $this->getJson('/v1/roles/AUTHORIZATION_VIEW/authorization', $headers);
        $authorization = $authorizationResponse->assertOk()
            ->assertJsonPath('data.version', 1)
            ->assertJsonCount(2, 'data.grants')
            ->json('data');
        $compatibility = $this->getJson('/v1/roles/AUTHORIZATION_VIEW/pages', $headers)->assertOk()->json('data');
        $this->assertSame($compatibility['version'], $authorization['version']);
        $this->assertSame($compatibility['page_codes'], $authorization['page_codes']);
        $this->assertSame($compatibility['capabilities'], $authorization['grants']);
    }

    public function test_empty_role_has_no_pages_grants_or_members_and_split_authorization_write_is_retired(): void
    {
        [$actor, $headers] = $this->admin();
        $this->postJson('/v1/roles', [
            'code' => 'EMPTY_SPLIT_CHECK', 'name' => 'Empty split check',
            'purpose' => 'Synthetic empty lifecycle role.', 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'expires_at' => null, 'reason' => 'Synthetic lifecycle test.',
        ], $this->writeHeaders($headers, 'empty-split-check'))
            ->assertCreated()
            ->assertJsonPath('data.capabilities', []);

        $this->putJson('/v1/roles/EMPTY_SPLIT_CHECK/pages', ['pages' => ['hr-employees']], $headers)
            ->assertStatus(410)
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');
        $this->assertDatabaseMissing('role_pages', ['role_code' => 'EMPTY_SPLIT_CHECK']);
        $this->assertDatabaseMissing('role_capabilities', ['role_code' => 'EMPTY_SPLIT_CHECK']);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'EMPTY_SPLIT_CHECK']);
    }

    public function test_copy_preserves_pages_grants_and_anchor_keys_without_members(): void
    {
        [$actor, $headers] = $this->admin();
        $this->organization->knownUnits[17] = true;
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::ORG_UNIT, 17, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => 'people.employee.read',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $source = $this->role('COPY_AUTH_SOURCE', (int) $actor->id);
        RolePage::query()->create(['role_code' => $source->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        RoleCapability::query()->create([
            'role_code' => $source->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'ORG_UNIT',
            'anchor_mode' => 'FIXED', 'anchor_key' => '17', 'anchor_id' => 17, 'field_profile' => 'P1_INTERNAL',
        ]);
        $this->postJson('/v1/roles/COPY_AUTH_SOURCE/copy', [
            'code' => 'COPY_AUTH_RESULT', 'name' => 'Copy auth result', 'purpose' => 'Synthetic copied authorization role.',
        ], $this->writeHeaders($headers, 'copy-auth-result'))
            ->assertCreated()
            ->assertJsonPath('data.status', 'DRAFT');
        $this->assertDatabaseHas('role_pages', ['role_code' => 'COPY_AUTH_RESULT', 'page_code' => 'hr-employees']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'COPY_AUTH_RESULT', 'anchor_key' => '17', 'anchor_id' => 17]);
        $this->assertDatabaseMissing('user_roles', ['role_code' => 'COPY_AUTH_RESULT']);
    }

    public function test_role_authorization_openapi_requires_complete_page_ui_snapshots_and_describes_the_get_response(): void
    {
        foreach (['iam.yaml', 'openapi.yaml'] as $filename) {
            $spec = Yaml::parseFile(base_path('../docs/openapi/'.$filename));
            $request = $spec['components']['schemas']['RoleAuthorizationRequest'];
            $this->assertContains('ui_permissions', $request['required']);
            $this->assertContains('pages', $request['required']);
            $this->assertContains('catalog_version', $request['required']);
            $this->assertContains('expected_version', $request['required']);
            $this->assertNotContains('capabilities', $request['required']);
            $path = $filename === 'iam.yaml' ? '/roles/{id}/authorization' : '/v1/roles/{id}/authorization';
            $response = $spec['paths'][$path]['get']['responses']['200']['content']['application/json']['schema'];
            $this->assertSame('#/components/schemas/RoleAuthorizationEnvelope', $response['$ref']);
            $snapshot = $spec['components']['schemas']['RoleAuthorizationEnvelope']['allOf'][1]['properties']['data'];
            foreach (['role_code', 'version', 'catalog_version', 'pages', 'page_codes', 'grants', 'ui_permissions'] as $field) {
                $this->assertContains($field, $snapshot['required']);
            }
        }
    }

    public function test_create_role_openapi_schema_allows_an_empty_capabilities_array(): void
    {
        $spec = Yaml::parseFile(base_path('../docs/openapi/openapi.yaml'));
        $schema = $spec['components']['schemas']['RoleCreateRequest'];

        $this->assertNotContains('capabilities', $schema['required'] ?? []);
        $this->assertArrayNotHasKey('minItems', $schema['properties']['capabilities']);
        $this->assertSame(64, $schema['properties']['capabilities']['maxItems']);
        $patchSchema = $spec['paths']['/v1/roles/{id}']['patch']['requestBody']['content']['application/json']['schema'];
        $this->assertFalse($patchSchema['additionalProperties']);
        $this->assertArrayNotHasKey('status', $patchSchema['properties']);
        $this->assertSame(['NORMAL', 'TEMPORARY'], $patchSchema['properties']['kind']['enum']);
        $this->assertArrayHasKey('expires_at', $patchSchema['properties']);
    }

    public function test_role_delete_locks_and_rechecks_references_inside_its_transaction(): void
    {
        [$actor, $headers] = $this->admin();
        $this->role('DELETE_LOCK_TARGET', (int) $actor->id);
        $sequence = 0;
        $roleSelects = [];
        $idempotencyReads = [];
        $referenceReads = [];
        $holderReads = [];
        $roleDeletes = [];
        DB::listen(static function (QueryExecuted $query) use (&$sequence, &$roleSelects, &$idempotencyReads, &$referenceReads, &$holderReads, &$roleDeletes): void {
            $sequence++;
            $sql = strtolower($query->sql);
            $bindings = array_map('strval', $query->bindings);
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "roles"') && in_array('DELETE_LOCK_TARGET', $bindings, true)) {
                $roleSelects[] = ['sequence' => $sequence, 'level' => DB::transactionLevel(), 'sql' => $sql];
            }
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "idempotency_keys"')) {
                $idempotencyReads[] = ['sequence' => $sequence, 'level' => DB::transactionLevel()];
            }
            if (str_contains($sql, 'from "workflow_templates"') || str_contains($sql, 'from "notices"')) {
                $referenceReads[] = ['sequence' => $sequence, 'level' => DB::transactionLevel()];
            }
            if (str_contains($sql, 'from "user_roles"') && in_array('DELETE_LOCK_TARGET', $bindings, true)) {
                $holderReads[] = ['sequence' => $sequence, 'level' => DB::transactionLevel()];
            }
            if (str_contains($sql, 'delete from "roles"') && in_array('DELETE_LOCK_TARGET', $bindings, true)) {
                $roleDeletes[] = ['sequence' => $sequence, 'level' => DB::transactionLevel()];
            }
        });

        $this->deleteJson('/v1/roles/DELETE_LOCK_TARGET', [], $this->writeHeaders($headers, 'delete-lock-recheck'))
            ->assertOk();
        $this->assertCount(2, $roleSelects);
        $this->assertNotEmpty($idempotencyReads);
        $this->assertGreaterThan($roleSelects[0]['sequence'], $idempotencyReads[0]['sequence']);
        $this->assertGreaterThan($idempotencyReads[0]['sequence'], $roleSelects[1]['sequence']);
        $this->assertGreaterThan($roleSelects[0]['level'], $roleSelects[1]['level']);
        $this->assertNotEmpty($referenceReads);
        $this->assertNotEmpty($holderReads);
        $this->assertCount(1, $roleDeletes);
        foreach ([...$referenceReads, ...$holderReads, $roleDeletes[0]] as $event) {
            $this->assertGreaterThan($roleSelects[1]['sequence'], $event['sequence'], 'All dependency checks and deletion must follow the locked role read.');
            $this->assertSame($roleSelects[1]['level'], $event['level'], 'Dependency checks and deletion must share the explicit delete transaction.');
        }
        if (DB::connection()->getDriverName() !== 'sqlite') {
            $this->assertMatchesRegularExpression('/for update/i', $roleSelects[0]['sql']);
        }
    }

    public function test_role_delete_rolls_back_role_and_authorization_when_child_cleanup_fails(): void
    {
        [$actor] = $this->admin();
        $role = $this->role('ROLLBACK_DELETE_ROLE', (int) $actor->id);
        RoleCapability::query()->create([
            'role_code' => $role->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
        ]);
        RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        DB::listen(static function (QueryExecuted $query): void {
            if (str_starts_with(strtolower($query->sql), 'delete from "role_pages"')
                && in_array('ROLLBACK_DELETE_ROLE', array_map('strval', $query->bindings), true)) {
                throw new \RuntimeException('Synthetic delete cleanup failure after role capabilities were removed.');
            }
        });

        try {
            $this->app->make(RoleAdminService::class)->delete('ROLLBACK_DELETE_ROLE');
            $this->fail('Expected the synthetic child cleanup failure.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('Synthetic delete cleanup failure after role capabilities were removed.', $exception->getMessage());
        }

        $this->assertDatabaseHas('roles', ['code' => 'ROLLBACK_DELETE_ROLE']);
        $this->assertDatabaseHas('role_capabilities', ['role_code' => 'ROLLBACK_DELETE_ROLE', 'capability_code' => 'people.employee.read']);
        $this->assertDatabaseHas('role_pages', ['role_code' => 'ROLLBACK_DELETE_ROLE', 'page_code' => 'hr-employees']);
    }

    public function test_draft_role_can_be_activated_without_restoring_memberships_and_audit_records_transition(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('DRAFT_ACTIVATE_ROLE', (int) $actor->id);
        $role->forceFill(['status' => 'DRAFT'])->save();
        $assignment = UserRole::query()->create([
            'user_id' => (int) $actor->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subDay(),
            'valid_to' => $this->clock->now()->addYear(), 'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic pre-activation history.', 'auth_version' => (int) $actor->auth_version,
            'state' => 'REVOKED', 'revoked_at' => $this->clock->now()->subHour(), 'created_at' => $this->clock->now()->subDay(),
        ]);

        $this->postJson('/v1/roles/DRAFT_ACTIVATE_ROLE/activate', [], $this->writeHeaders($headers, 'role-activate-draft'))
            ->assertOk()
            ->assertJsonPath('data.role.status', 'ACTIVE');

        $this->assertSame('ACTIVE', (string) $role->fresh()->status);
        $this->assertDatabaseHas('user_roles', ['id' => $assignment->id, 'state' => 'REVOKED']);
        $audit = AuditEvent::query()
            ->where('aggregate_type', 'role')
            ->where('aggregate_id', 'DRAFT_ACTIVATE_ROLE')
            ->where('action', 'iam.role.activated')
            ->firstOrFail();
        $this->assertSame(['status' => 'DRAFT'], $audit->before_json);
        $this->assertSame(['status' => 'ACTIVE'], $audit->after_json);
        $this->assertSame(['transition' => 'DRAFT->ACTIVE'], $audit->metadata_json);
    }

    public function test_role_list_offers_activate_for_draft_and_disabled_roles(): void
    {
        [$actor, $headers] = $this->admin();
        $draft = $this->role('DRAFT_ACTION_ROLE', (int) $actor->id);
        $draft->forceFill(['status' => 'DRAFT'])->save();
        $disabled = $this->role('DISABLED_ACTION_ROLE', (int) $actor->id);
        $disabled->forceFill(['status' => 'DISABLED'])->save();

        $roles = (array) $this->getJson('/v1/roles', $headers)->assertOk()->json('data.roles');
        $byCode = [];
        foreach ($roles as $role) {
            if (is_array($role) && isset($role['code'])) {
                $byCode[(string) $role['code']] = $role;
            }
        }

        $this->assertTrue($byCode['DRAFT_ACTION_ROLE']['actions']['activate']);
        $this->assertTrue($byCode['DISABLED_ACTION_ROLE']['actions']['activate']);
    }

    public function test_lifecycle_seeded_template_reference_prevents_role_deletion(): void
    {
        [$actor, $headers] = $this->admin();
        $this->role('HR_ADMIN', (int) $actor->id);

        $this->deleteJson('/v1/roles/HR_ADMIN', [], $this->writeHeaders($headers, 'role-delete-lifecycle-ref'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_REFERENCED')
            ->assertJsonPath('data.references.lifecycle', 7);
        $this->assertDatabaseHas('roles', ['code' => 'HR_ADMIN']);
    }

    public function test_unreferenced_role_can_be_deleted_without_removing_historical_user_role_rows(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('SAFE_DELETE_ROLE', (int) $actor->id);
        $member = User::factory()->create();
        UserRole::query()->create([
            'user_id' => (int) $member->id, 'role_code' => $role->code, 'valid_from' => $this->clock->now()->subYear(),
            'valid_to' => $this->clock->now()->subDay(), 'granted_by' => (int) $actor->id, 'reason' => 'Synthetic historical membership.',
            'auth_version' => 1, 'state' => 'REVOKED', 'revoked_at' => $this->clock->now()->subDay(),
            'created_at' => $this->clock->now()->subYear(),
        ]);

        $this->deleteJson('/v1/roles/SAFE_DELETE_ROLE', [], $this->writeHeaders($headers, 'role-delete-safe'))
            ->assertOk()
            ->assertJsonPath('data.deleted', true);
        $this->assertDatabaseMissing('roles', ['code' => 'SAFE_DELETE_ROLE']);
        $this->assertDatabaseHas('user_roles', ['user_id' => $member->id, 'role_code' => 'SAFE_DELETE_ROLE']);
    }

    public function test_delete_protects_super_admin_and_role_list_exposes_lifecycle_permissions(): void
    {
        [$actor, $headers] = $this->admin();
        Role::query()->create([
            'code' => 'SUPER_ADMIN', 'name' => 'Protected admin', 'kind' => 'PROTECTED', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => null, 'purpose' => 'Synthetic protected administrator.', 'expires_at' => null,
        ]);
        $this->deleteJson('/v1/roles/SUPER_ADMIN', [], $this->writeHeaders($headers, 'delete-super-admin-denied'))
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PROTECTED_ROLE_IMMUTABLE');

        $response = $this->getJson('/v1/roles', $headers)->assertOk();
        $this->assertSame(false, $response->json('data.roles.0.actions.delete'));
        $this->assertDatabaseHas('roles', ['code' => 'SUPER_ADMIN']);
    }

    public function test_role_list_query_count_is_bounded_and_preserves_response_shape(): void
    {
        [$actor, $headers] = $this->admin();
        $createBudgetRole = function (string $code) use ($actor): void {
            $role = $this->role($code, (int) $actor->id);
            RoleCapability::query()->create([
                'role_code' => $role->code, 'capability_code' => 'people.employee.read', 'anchor_type' => 'COMPANY',
                'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
            ]);
            RolePage::query()->create(['role_code' => $role->code, 'page_code' => 'hr-employees', 'created_at' => $this->clock->now()]);
        };

        $createBudgetRole('LIST_BUDGET_A');
        $member = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => 'LIST_BUDGET_A',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic role list budget member.',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $this->getJson('/v1/roles', $headers)->assertOk();

        $queries = 0;
        DB::listen(static function (QueryExecuted $query) use (&$queries): void {
            $queries++;
        });

        $queries = 0;
        $this->getJson('/v1/roles', $headers)->assertOk();
        $singleRoleQueries = $queries;

        foreach (['LIST_BUDGET_B', 'LIST_BUDGET_C', 'LIST_BUDGET_D', 'LIST_BUDGET_E'] as $code) {
            $createBudgetRole($code);
        }

        $queries = 0;
        $response = $this->getJson('/v1/roles', $headers)->assertOk();
        /** @var list<array<string, mixed>> $roles */
        $roles = $response->json('data.roles');
        $byCode = collect($roles)->keyBy(static fn (array $role): string => (string) $role['code']);

        foreach (['LIST_BUDGET_A', 'LIST_BUDGET_B', 'LIST_BUDGET_C', 'LIST_BUDGET_D', 'LIST_BUDGET_E'] as $code) {
            $role = $byCode->get($code);
            $this->assertIsArray($role);
            $this->assertSame(1, $role['capability_count']);
            $this->assertSame(1, $role['counts']['capabilities']);
            $this->assertSame(1, $role['page_count']);
            $expectedMembers = $code === 'LIST_BUDGET_A' ? 1 : 0;
            $this->assertSame($expectedMembers, $role['member_count']);
            $this->assertSame($expectedMembers, $role['active_member_count']);
            $this->assertArrayHasKey('actions', $role);
            $this->assertArrayHasKey('last_superadmin_safe', $role);
            $this->assertArrayHasKey('scope', $role);
            $this->assertArrayHasKey('capabilities', $role);
        }

        $this->assertLessThanOrEqual(
            18,
            $queries,
            'Role list constant queries are capped at 18, including the one batch active-user query.',
        );
        $this->assertSame($singleRoleQueries, $queries, 'Adding roles must not add per-role queries.');
    }

    public function test_role_delete_ignores_historical_generation_active_rows(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('HISTORICAL_ONLY_ROLE', (int) $actor->id);
        $member = User::factory()->create(['auth_version' => 2]);
        UserRole::query()->create([
            'user_id' => (int) $member->id,
            'role_code' => (string) $role->code,
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Historical generation fixture',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $this->deleteJson('/v1/roles/'.$role->code, [], $this->writeHeaders($headers, 'delete-historical-only'))
            ->assertOk()
            ->assertJsonPath('data.deleted', true);

        $this->assertDatabaseMissing('roles', ['code' => (string) $role->code]);
    }

    public function test_role_list_and_disable_preview_ignore_historical_generation_rows(): void
    {
        [$actor, $headers] = $this->admin();
        $role = $this->role('HISTORICAL_COUNT_ROLE', (int) $actor->id);
        $historical = User::factory()->create(['auth_version' => 2]);
        $current = User::factory()->create(['auth_version' => 1]);
        UserRole::query()->create([
            'user_id' => (int) $historical->id,
            'role_code' => (string) $role->code,
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Historical generation fixture',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        UserRole::query()->create([
            'user_id' => (int) $current->id,
            'role_code' => (string) $role->code,
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Current generation fixture',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $roles = collect((array) $this->getJson('/v1/roles', $headers)->assertOk()->json('data.roles'))->keyBy('code');
        $this->assertSame(1, (int) $roles[$role->code]['member_count']);
        $this->assertSame(1, (int) $roles[$role->code]['active_member_count']);

        $this->getJson('/v1/roles/'.$role->code.'/disable-preview', $headers)
            ->assertOk()
            ->assertJsonPath('data.affected_user_count', 1)
            ->assertJsonPath('data.affected_user_ids', [(int) $current->id]);
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function admin(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create(['capability_code' => CapabilityWildcard::WILDCARD, 'valid_from' => '2025-01-01 00:00:00', 'valid_to' => '2030-01-01 00:00:00']);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp($auth['session']);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    private function role(string $code, ?int $owner = null): Role
    {
        return Role::query()->create([
            'code' => $code, 'name' => 'Synthetic role '.strtolower($code), 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => $owner, 'purpose' => 'Synthetic role lifecycle test.', 'expires_at' => null,
        ]);
    }

    /** @param array<string, string> $headers
     * @return array<string, string>
     */
    private function writeHeaders(array $headers, string $key): array
    {
        return ['Idempotency-Key' => $key] + $headers;
    }
}
