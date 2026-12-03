<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Shared\Architecture\ModuleBoundaryScanner;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Tests\TestCase;

final class V27IamSchemaTest extends TestCase
{
    use RefreshDatabase;

    public function test_v27_schema_has_the_required_tables_columns_indexes_and_foreign_keys(): void
    {
        foreach (['iam_pages', 'iam_page_actions', 'iam_catalog_revisions', 'user_role_anchors'] as $table) {
            $this->assertTrue(Schema::hasTable($table), "Missing table {$table}");
        }

        $this->assertTrue(Schema::hasColumns('iam_pages', [
            'id',
            'page_code',
            'node_type',
            'parent_id',
            'route_key',
            'component_key',
            'name_zh',
            'icon_key',
            'sort_order',
            'menu_visible',
            'state',
            'required_read_code',
            'detail_of',
            'protected',
            'origin',
            'version',
            'created_by',
            'updated_by',
            'created_at',
            'updated_at',
        ]));
        $this->assertTrue(Schema::hasColumns('iam_page_actions', [
            'id',
            'page_code',
            'action_key',
            'capability_code',
            'label_zh',
            'sort_order',
            'state',
            'registry_ref',
            'version',
            'created_at',
            'updated_at',
        ]));
        $this->assertTrue(Schema::hasColumns('iam_catalog_revisions', [
            'id',
            'version',
            'registry_digest',
            'status',
            'actor_user_id',
            'diff_json',
            'reason',
            'published_at',
            'created_at',
            'updated_at',
        ]));
        $this->assertTrue(Schema::hasColumns('user_role_anchors', [
            'id',
            'user_role_id',
            'parameter_key',
            'anchor_type',
            'anchor_id',
            'anchor_key',
            'created_at',
            'updated_at',
        ]));

        $this->assertTrue(Schema::hasColumns('capabilities', [
            'name_zh',
            'module_code',
            'description_zh',
            'state',
            'protected',
            'version',
            'registry_ref',
        ]));
        $this->assertTrue(Schema::hasColumns('roles', ['kind', 'status', 'version']));
        $this->assertFalse(Schema::hasColumn('roles', 'is_template'));
        $this->assertTrue(Schema::hasColumns('role_capabilities', ['anchor_mode', 'anchor_key']));
        $this->assertTrue(Schema::hasColumns('user_roles', [
            'binding_key',
            'state',
            'row_version',
            'revoked_at',
            'revoked_by',
            'updated_at',
        ]));
        $this->assertTrue(Schema::hasColumn('authority_bindings', 'source_binding_key'));
        $this->assertTrue(Schema::hasColumns('users', ['display_name', 'row_version']));

        $this->assertContains('page_code', $this->indexSignatures('iam_pages', true));
        $this->assertContains('node_type,state', $this->indexSignatures('iam_pages'));
        $this->assertContains('parent_id,sort_order', $this->indexSignatures('iam_pages'));
        $this->assertContains('page_code,action_key', $this->indexSignatures('iam_page_actions', true));
        $this->assertContains('version', $this->indexSignatures('iam_catalog_revisions', true));
        $this->assertContains('module_code', $this->indexSignatures('capabilities'));
        $this->assertContains('role_code,capability_code,anchor_type,anchor_mode,anchor_key', $this->indexSignatures('role_capabilities', true));
        $this->assertNotContains('role_code,capability_code,anchor_type', $this->indexSignatures('role_capabilities', true));
        $this->assertContains('binding_key,auth_version', $this->indexSignatures('user_roles'));
        $this->assertContains('user_id,state,auth_version', $this->indexSignatures('user_roles'));
        $this->assertContains('user_role_id,parameter_key', $this->indexSignatures('user_role_anchors', true));
        $this->assertContains('anchor_type,anchor_id', $this->indexSignatures('user_role_anchors'));
        $this->assertContains(
            'principal_id,capability_code,anchor_type,anchor_key,valid_from,auth_version,source_binding_key',
            $this->indexSignatures('authority_bindings', true),
        );
        $this->assertContains('source_binding_key,auth_version', $this->indexSignatures('authority_bindings'));
        $this->assertNotContains(
            'principal_id,capability_code,anchor_type,anchor_key,valid_from,auth_version',
            $this->indexSignatures('authority_bindings', true),
        );

        $this->assertContains('page_code', $this->foreignKeyColumns('iam_page_actions'));
        $this->assertContains('capability_code', $this->foreignKeyColumns('iam_page_actions'));
        $this->assertContains('user_role_id', $this->foreignKeyColumns('user_role_anchors'));
    }

    public function test_v27_date_shadow_columns_are_additive_nullable_dates_without_backfill(): void
    {
        foreach ([
            'user_roles' => ['valid_from_date', 'valid_to_date'],
            'authority_bindings' => ['valid_from_date', 'valid_to_date'],
            'roles' => ['expires_at_date'],
        ] as $table => $shadowColumns) {
            $definitions = collect(Schema::getColumns($table))->keyBy('name');

            foreach ($shadowColumns as $column) {
                $this->assertTrue($definitions->has($column), "Missing {$table}.{$column}");
                $this->assertSame('date', Schema::getColumnType($table, $column));
                $this->assertTrue((bool) $definitions[$column]['nullable'], "{$table}.{$column} must remain nullable");
            }
        }

        $this->assertTrue(Schema::hasColumns('user_roles', ['valid_from', 'valid_to']));
        $this->assertTrue(Schema::hasColumns('authority_bindings', ['valid_from', 'valid_to']));
        $this->assertTrue(Schema::hasColumn('roles', 'expires_at'));

        $user = User::factory()->create();
        $userRole = $this->userRole($user, '2026-12-31 00:00:00');
        $this->assertNull($userRole->fresh()->getAttribute('valid_from_date'));
        $this->assertNull($userRole->fresh()->getAttribute('valid_to_date'));
    }

    public function test_origin_upgrade_backfills_api_created_directories_as_manual(): void
    {
        Schema::table('iam_pages', function (Blueprint $table): void {
            $table->dropIndex('iam_pages_origin_idx');
        });
        Schema::table('iam_pages', function (Blueprint $table): void {
            $table->dropColumn('origin');
        });

        DB::table('iam_pages')->insert([
            [
                'page_code' => 'api-created-directory-before-origin',
                'node_type' => 'DIRECTORY',
                'name_zh' => 'Synthetic API directory before origin',
                'sort_order' => 1,
                'menu_visible' => true,
                'state' => 'ACTIVE',
                'protected' => false,
                'version' => 1,
                'created_by' => 42,
                'updated_by' => 42,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'page_code' => 'catalog-directory-before-origin',
                'node_type' => 'DIRECTORY',
                'name_zh' => 'Synthetic catalog directory before origin',
                'sort_order' => 2,
                'menu_visible' => true,
                'state' => 'ACTIVE',
                'protected' => false,
                'version' => 1,
                'created_by' => null,
                'updated_by' => null,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $migration = require database_path('migrations/2026_11_30_100300_add_origin_to_iam_pages.php');
        $migration->up();

        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'api-created-directory-before-origin',
            'origin' => IamPage::ORIGIN_MANUAL,
        ]);
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'catalog-directory-before-origin',
            'origin' => IamPage::ORIGIN_CATALOG,
        ]);

        $this->artisan('iam:sync-catalog', ['--reason' => 'origin upgrade preservation'])->assertExitCode(0);

        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'api-created-directory-before-origin',
            'state' => 'ACTIVE',
            'origin' => IamPage::ORIGIN_MANUAL,
        ]);
        $this->assertDatabaseHas('iam_pages', [
            'page_code' => 'catalog-directory-before-origin',
            'state' => 'RETIRED',
            'origin' => IamPage::ORIGIN_CATALOG,
        ]);
    }

    public function test_v27_tables_are_owned_by_iam_in_the_architecture_scanner(): void
    {
        $owned = ModuleBoundaryScanner::TABLE_OWNERS['IAM'];

        foreach (['iam_pages', 'iam_page_actions', 'iam_catalog_revisions', 'user_role_anchors'] as $table) {
            $this->assertContains($table, $owned, "IAM must own {$table}");
        }
    }

    public function test_role_capabilities_allows_distinct_org_unit_anchors_and_rejects_an_exact_duplicate_grant(): void
    {
        $defaultAnchor = RoleCapability::query()->create([
            'role_code' => 'TEMP_MULTI_ANCHOR',
            'capability_code' => 'org.unit.manage',
            'anchor_type' => AnchorType::SELF->value,
            'anchor_id' => null,
            'anchor_key' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        $this->assertSame('0', (string) $defaultAnchor->fresh()->anchor_key);
        $this->assertSame('FIXED', (string) $defaultAnchor->fresh()->anchor_mode);

        RoleCapability::query()->create([
            'role_code' => 'TEMP_MULTI_ANCHOR',
            'capability_code' => 'org.unit.manage',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 101,
            'anchor_key' => '101',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        RoleCapability::query()->create([
            'role_code' => 'TEMP_MULTI_ANCHOR',
            'capability_code' => 'org.unit.manage',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 202,
            'anchor_key' => '202',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $this->assertSame(2, RoleCapability::query()
            ->where('role_code', 'TEMP_MULTI_ANCHOR')
            ->where('capability_code', 'org.unit.manage')
            ->where('anchor_type', AnchorType::ORG_UNIT->value)
            ->count());

        $this->expectException(UniqueConstraintViolationException::class);

        RoleCapability::query()->create([
            'role_code' => 'TEMP_MULTI_ANCHOR',
            'capability_code' => 'org.unit.manage',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 101,
            'anchor_key' => '101',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
    }

    public function test_user_roles_accept_null_valid_to_and_keep_distinct_ulid_binding_keys(): void
    {
        $user = User::factory()->create();
        $first = $this->userRole($user, null);
        $second = $this->userRole($user, '2027-01-01 00:00:00');

        $this->assertNull($first->fresh()->valid_to);
        $this->assertTrue(Str::isUlid((string) $first->fresh()->binding_key));
        $this->assertTrue(Str::isUlid((string) $second->fresh()->binding_key));
        $this->assertNotSame($first->fresh()->binding_key, $second->fresh()->binding_key);
        $this->assertSame('ACTIVE', (string) $first->fresh()->state);
        $this->assertSame(1, (int) $first->fresh()->row_version);
        $this->assertNotNull($first->fresh()->updated_at);
    }

    public function test_user_role_generates_a_ulid_binding_key_when_omitted(): void
    {
        $userRole = UserRole::query()->create([
            'user_id' => (int) User::factory()->create()->id,
            'role_code' => 'TEMP_GENERATED_BINDING',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => null,
            'reason' => 'Synthetic omitted binding key',
            'auth_version' => 1,
            'created_at' => now(),
        ]);

        $bindingKey = (string) $userRole->fresh()->binding_key;

        $this->assertSame(26, strlen($bindingKey));
        $this->assertTrue(Str::isUlid($bindingKey));
        $this->assertDatabaseHas('user_roles', [
            'id' => (int) $userRole->id,
            'binding_key' => $bindingKey,
        ]);
    }

    public function test_user_role_anchors_cascade_when_the_user_role_is_deleted(): void
    {
        $userRole = $this->userRole(User::factory()->create(), null);
        $anchor = UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'PRIMARY_ORG_UNIT',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 303,
            'anchor_key' => '303',
        ]);

        $this->assertSame('0', (string) UserRoleAnchor::query()->create([
            'user_role_id' => (int) $userRole->id,
            'parameter_key' => 'DEFAULT',
            'anchor_type' => AnchorType::SELF->value,
            'anchor_id' => null,
        ])->fresh()->anchor_key);
        $this->assertTrue($anchor->userRole->is($userRole));

        $userRole->delete();

        $this->assertDatabaseMissing('user_role_anchors', ['id' => (int) $anchor->id]);
    }

    public function test_authority_bindings_allow_the_same_effective_grant_with_different_source_binding_keys(): void
    {
        $firstKey = (string) Str::ulid();
        $secondKey = (string) Str::ulid();
        $base = [
            'principal_id' => User::factory()->create()->id,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'TEST',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => 'TEST',
            'auth_version' => 1,
            'created_at' => now(),
        ];

        AuthorityBinding::query()->create([...$base, 'source_binding_key' => $firstKey]);
        AuthorityBinding::query()->create([...$base, 'source_binding_key' => $secondKey]);

        $defaultSource = AuthorityBinding::query()->create([
            ...$base,
            'capability_code' => 'people.employee.manage',
        ]);

        $this->assertSame(2, AuthorityBinding::query()
            ->where('principal_id', $base['principal_id'])
            ->where('capability_code', 'people.employee.read')
            ->count());
        $this->assertSame('', (string) $defaultSource->fresh()->source_binding_key);
    }

    public function test_v27_models_expose_catalog_fillable_casts_and_relationships(): void
    {
        $capability = Capability::query()->create([
            'code' => 'test.page.read',
            'resource' => 'test.page',
            'actions_json' => ['read'],
            'anchor_types_json' => [AnchorType::COMPANY->value],
            'field_profile_max' => FieldProfile::P1_INTERNAL->value,
            'risk' => 'LOW',
            'sod_group' => null,
            'description' => 'Synthetic capability',
            'name_zh' => '测试页面读取',
            'module_code' => 'IAM',
            'description_zh' => '合成测试能力',
            'state' => 'ACTIVE',
            'protected' => false,
            'version' => 1,
            'registry_ref' => 'test.page.read',
            'synced_at' => now(),
        ]);

        $page = IamPage::query()->create([
            'page_code' => 'test-page',
            'node_type' => 'PAGE',
            'route_key' => 'test-page',
            'component_key' => 'TestPage',
            'name_zh' => '测试页面',
            'sort_order' => 5,
            'menu_visible' => true,
            'state' => 'ACTIVE',
            'protected' => false,
            'version' => 1,
        ]);
        $action = IamPageAction::query()->create([
            'page_code' => 'test-page',
            'action_key' => 'read',
            'capability_code' => 'test.page.read',
            'label_zh' => '查看',
            'sort_order' => 1,
            'state' => 'ACTIVE',
            'registry_ref' => 'test.page.read',
            'version' => 1,
        ]);
        $revision = IamCatalogRevision::query()->create([
            'version' => 1,
            'registry_digest' => str_repeat('a', 64),
            'status' => 'DRAFT',
            'diff_json' => ['page_code' => 'test-page'],
            'reason' => 'Synthetic catalog revision',
        ]);

        $role = Role::query()->create([
            'code' => 'TEMP_MODEL_ROLE',
            'name' => '合成模型角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic model relationship test',
        ]);
        $grant = RoleCapability::query()->create([
            'role_code' => 'TEMP_MODEL_ROLE',
            'capability_code' => 'test.page.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);

        $this->assertIsArray($capability->fresh()->actions_json);
        $this->assertFalse((bool) $capability->fresh()->protected);
        $this->assertSame(IamPage::ORIGIN_CATALOG, (string) $page->fresh()->origin);
        $this->assertTrue((bool) $page->fresh()->menu_visible);
        $this->assertSame(5, (int) $page->fresh()->sort_order);
        $this->assertTrue($page->actions->contains($action));
        $this->assertTrue($action->page->is($page));
        $this->assertTrue($action->capability->is($capability));
        $this->assertSame(['page_code' => 'test-page'], $revision->fresh()->diff_json);
        $this->assertTrue($grant->role->is($role));
        $this->assertTrue($grant->capability->is($capability));
        $this->assertTrue($role->roleCapabilities->contains($grant));
        $this->assertTrue($capability->pageActions->contains($action));
    }

    public function test_evolution_backfills_existing_iam_rows_and_preserves_history(): void
    {
        $migration = require database_path('migrations/2026_11_30_100100_evolve_v27_iam_authorization.php');
        $migration->down();

        $userId = (int) DB::table('users')->insertGetId([
            'username' => 'v27-backfill-user',
            'email' => 'v27-backfill@example.test',
            'password_hash' => null,
            'status' => 'ACTIVE',
            'auth_version' => 3,
            'person_id' => null,
            'mfa_enrolled_at' => null,
            'is_privileged' => false,
            'last_login_at' => null,
            'created_at' => '2026-01-01 00:00:00',
            'updated_at' => '2026-01-01 00:00:00',
        ]);

        DB::table('capabilities')->insert([
            'code' => 'test.backfill.read',
            'resource' => 'test.backfill',
            'actions_json' => json_encode(['read'], JSON_THROW_ON_ERROR),
            'anchor_types_json' => json_encode([AnchorType::COMPANY->value], JSON_THROW_ON_ERROR),
            'field_profile_max' => FieldProfile::P1_INTERNAL->value,
            'risk' => 'LOW',
            'sod_group' => null,
            'description' => 'Synthetic backfill capability',
            'synced_at' => '2026-01-01 00:00:00',
        ]);

        foreach ([
            ['SUPER_ADMIN', true, 7],
            ['HR_ADMIN', true, 4],
            ['CUSTOM_ROLE', false, 2],
        ] as [$roleCode, $isTemplate, $version]) {
            DB::table('roles')->insert([
                'code' => $roleCode,
                'name' => 'Synthetic '.$roleCode,
                'is_template' => $isTemplate,
                'version' => $version,
                'owner' => null,
                'purpose' => 'Synthetic backfill role',
                'expires_at' => null,
                'created_at' => '2026-01-01 00:00:00',
                'updated_at' => '2026-01-01 00:00:00',
            ]);
        }

        DB::table('role_capabilities')->insert([
            [
                'role_code' => 'CUSTOM_ROLE',
                'capability_code' => 'test.backfill.read',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => 77,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
                'created_at' => '2026-01-01 00:00:00',
                'updated_at' => '2026-01-01 00:00:00',
            ],
            [
                'role_code' => 'CUSTOM_ROLE',
                'capability_code' => 'test.backfill.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
                'created_at' => '2026-01-01 00:00:00',
                'updated_at' => '2026-01-01 00:00:00',
            ],
        ]);

        DB::table('user_roles')->insert([
            [
                'user_id' => $userId,
                'role_code' => 'SUPER_ADMIN',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
                'granted_by' => null,
                'reason' => 'Synthetic first role',
                'auth_version' => 3,
                'created_at' => '2026-01-01 00:00:00',
            ],
            [
                'user_id' => $userId,
                'role_code' => 'HR_ADMIN',
                'valid_from' => '2026-02-01 00:00:00',
                'valid_to' => '2027-02-01 00:00:00',
                'granted_by' => null,
                'reason' => 'Synthetic second role',
                'auth_version' => 3,
                'created_at' => '2026-02-01 00:00:00',
            ],
        ]);

        DB::table('authority_bindings')->insert([
            'principal_id' => $userId,
            'capability_code' => 'test.backfill.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'TEST',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => 'TEST',
            'source_id' => null,
            'auth_version' => 3,
            'last_used_at' => null,
            'created_at' => '2026-01-01 00:00:00',
        ]);

        $migration->up();

        $roles = DB::table('roles')->whereIn('code', ['SUPER_ADMIN', 'HR_ADMIN', 'CUSTOM_ROLE'])->get()->keyBy('code');
        $this->assertSame('PROTECTED', (string) $roles['SUPER_ADMIN']->kind);
        $this->assertSame('NORMAL', (string) $roles['HR_ADMIN']->kind);
        $this->assertSame('NORMAL', (string) $roles['CUSTOM_ROLE']->kind);
        $this->assertSame('ACTIVE', (string) $roles['HR_ADMIN']->status);
        $this->assertSame(4, (int) $roles['HR_ADMIN']->version);
        $this->assertFalse(Schema::hasColumn('roles', 'is_template'));

        $capability = DB::table('capabilities')->where('code', 'test.backfill.read')->firstOrFail();
        $this->assertSame('ACTIVE', (string) $capability->state);
        $this->assertFalse((bool) $capability->protected);
        $this->assertSame(1, (int) $capability->version);

        $grants = DB::table('role_capabilities')->orderBy('id')->get();
        $this->assertSame(['77', '0'], $grants->pluck('anchor_key')->map(static fn (mixed $key): string => (string) $key)->all());
        $this->assertSame(['FIXED', 'FIXED'], $grants->pluck('anchor_mode')->map(static fn (mixed $mode): string => (string) $mode)->all());

        $roleBindings = DB::table('user_roles')->orderBy('id')->pluck('binding_key');
        $this->assertCount(2, $roleBindings);
        foreach ($roleBindings as $key) {
            $this->assertTrue(Str::isUlid((string) $key));
            $this->assertSame(26, strlen((string) $key));
        }
        $this->assertCount(2, array_unique($roleBindings->all()));

        $authority = DB::table('authority_bindings')->where('principal_id', $userId)->firstOrFail();
        $this->assertSame('', (string) $authority->source_binding_key);
        $user = DB::table('users')->where('id', $userId)->firstOrFail();
        $this->assertNull($user->display_name);
        $this->assertSame(1, (int) $user->row_version);
    }

    public function test_evolution_up_preflights_duplicate_keys_before_any_ddl(): void
    {
        $migration = require database_path('migrations/2026_11_30_100100_evolve_v27_iam_authorization.php');
        $migration->down();

        // Remove the legacy guards only inside this isolated test so duplicate
        // future keys can be presented to the migration's preflight.
        Schema::table('role_capabilities', static function (Blueprint $table): void {
            $table->dropUnique('role_capability_anchor_unique');
        });
        Schema::table('authority_bindings', static function (Blueprint $table): void {
            $table->dropUnique('authority_binding_version_unique');
        });

        $grant = [
            'role_code' => 'TEMP_PREFLIGHT',
            'capability_code' => 'org.unit.manage',
            'anchor_type' => AnchorType::ORG_UNIT->value,
            'anchor_id' => 501,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'created_at' => '2026-01-01 00:00:00',
            'updated_at' => '2026-01-01 00:00:00',
        ];
        DB::table('role_capabilities')->insert([$grant, $grant]);

        $authority = [
            'principal_id' => 42,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'TEST',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => 'TEST',
            'source_id' => null,
            'auth_version' => 1,
            'last_used_at' => null,
            'created_at' => '2026-01-01 00:00:00',
        ];
        DB::table('authority_bindings')->insert([$authority, $authority]);

        try {
            $migration->up();
            $this->fail('The migration must preflight duplicate future keys before DDL.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('role_capabilities', $exception->getMessage());
            $this->assertStringContainsString('authority_bindings', $exception->getMessage());
        }

        $this->assertTrue(Schema::hasColumn('roles', 'is_template'));
        $this->assertFalse(Schema::hasColumn('capabilities', 'name_zh'));
        $this->assertFalse(Schema::hasColumn('role_capabilities', 'anchor_mode'));
        $this->assertFalse(Schema::hasColumn('authority_bindings', 'source_binding_key'));
        $this->assertSame(2, DB::table('role_capabilities')->where('role_code', 'TEMP_PREFLIGHT')->count());
        $this->assertSame(2, DB::table('authority_bindings')->where('principal_id', 42)->count());
    }

    public function test_evolution_down_uses_a_mysql_safe_valid_to_sentinel(): void
    {
        $userRole = $this->userRole(User::factory()->create(), null);
        $migration = require database_path('migrations/2026_11_30_100100_evolve_v27_iam_authorization.php');

        $migration->down();

        $this->assertFalse(Schema::hasColumn('user_roles', 'binding_key'));
        $this->assertSame(
            '2038-01-19 03:14:06',
            (string) DB::table('user_roles')->where('id', (int) $userRole->id)->value('valid_to'),
        );
        $this->assertSame(
            'Synthetic schema test',
            (string) DB::table('user_roles')->where('id', (int) $userRole->id)->value('reason'),
        );
    }

    public function test_evolution_down_refuses_to_collapse_distinct_org_unit_grants(): void
    {
        foreach ([401, 402] as $anchorId) {
            RoleCapability::query()->create([
                'role_code' => 'TEMP_DOWN_GUARD',
                'capability_code' => 'org.unit.manage',
                'anchor_type' => AnchorType::ORG_UNIT->value,
                'anchor_id' => $anchorId,
                'anchor_key' => (string) $anchorId,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]);
        }

        $migration = require database_path('migrations/2026_11_30_100100_evolve_v27_iam_authorization.php');

        try {
            $migration->down();
            $this->fail('The migration must not silently collapse distinct anchor grants.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('duplicate', $exception->getMessage());
            $this->assertStringContainsString('role_capabilities', $exception->getMessage());
        }

        $this->assertTrue(Schema::hasColumn('role_capabilities', 'anchor_key'));
        $this->assertSame(2, RoleCapability::query()->where('role_code', 'TEMP_DOWN_GUARD')->count());
    }

    public function test_evolution_down_refuses_to_collapse_distinct_source_bindings(): void
    {
        $base = [
            'principal_id' => User::factory()->create()->id,
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
            'purpose_code' => 'TEST',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => 'TEST',
            'auth_version' => 1,
            'created_at' => now(),
        ];
        AuthorityBinding::query()->create([...$base, 'source_binding_key' => (string) Str::ulid()]);
        AuthorityBinding::query()->create([...$base, 'source_binding_key' => (string) Str::ulid()]);

        $migration = require database_path('migrations/2026_11_30_100100_evolve_v27_iam_authorization.php');

        try {
            $migration->down();
            $this->fail('The migration must not silently merge different source bindings.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('duplicate', $exception->getMessage());
            $this->assertStringContainsString('authority_bindings', $exception->getMessage());
        }

        $this->assertTrue(Schema::hasColumn('authority_bindings', 'source_binding_key'));
        $this->assertSame(2, AuthorityBinding::query()->where('principal_id', $base['principal_id'])->count());
    }

    /**
     * @return list<string>
     */
    private function indexSignatures(string $table, ?bool $unique = null): array
    {
        return collect(Schema::getIndexes($table))
            ->filter(static fn (array $index): bool => $unique === null || (bool) ($index['unique'] ?? false) === $unique)
            ->map(static fn (array $index): string => implode(',', array_map('strval', $index['columns'])))
            ->values()
            ->all();
    }

    /**
     * @return list<string>
     */
    private function foreignKeyColumns(string $table): array
    {
        return collect(Schema::getForeignKeys($table))
            ->flatMap(static fn (array $foreignKey): array => array_map('strval', $foreignKey['columns']))
            ->values()
            ->all();
    }

    private function userRole(User $user, ?string $validTo): UserRole
    {
        return UserRole::query()->create([
            'binding_key' => (string) Str::ulid(),
            'user_id' => (int) $user->id,
            'role_code' => 'TEMP_SCHEMA_ROLE',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => $validTo,
            'granted_by' => null,
            'reason' => 'Synthetic schema test',
            'auth_version' => 1,
            'created_at' => now(),
        ]);
    }

    public function test_authority_bindings_allow_null_valid_to(): void
    {
        $definitions = collect(Schema::getColumns('authority_bindings'))->keyBy('name');

        $this->assertTrue(
            (bool) $definitions['valid_to']['nullable'],
            'authority_bindings.valid_to must be nullable so an open-ended grant is stored as NULL, not a 2038 sentinel.',
        );

        $user = User::factory()->create();
        $binding = AuthorityBinding::factory()->forPrincipal((int) $user->id)->create([
            'valid_to' => null,
        ]);

        $this->assertNull($binding->fresh()->valid_to);
    }
}
