<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Authorization\CapabilityAvailability;
use App\Modules\IAM\Authorization\PageCatalogRepository;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\People\Models\Employment;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Contracts\AuthorityBindingRepository;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\ResourceRef;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Cache\ArrayStore;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

final class V27PermissionProjectionTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();

        $this->clock = new FrozenClock('2026-11-30T10:00:00Z');
        $this->app->instance(Clock::class, $this->clock);

        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic projection baseline'])
            ->assertExitCode(0);
    }

    public function test_menu_hidden_page_remains_accessible_and_uses_database_menu_labels(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PROJECTION_HR');
        $assignment = $this->assignRole($user, $role);
        $this->grantPage($role->code, 'hr-employees');
        $this->grantPage($role->code, 'hr-movements');

        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);
        $this->bind($user, 'lifecycle.case.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);

        $hiddenPage = IamPage::query()->where('page_code', 'hr-employees')->sole();
        $hiddenPage->forceFill(['menu_visible' => false])->save();
        $directory = IamPage::query()->whereKey($hiddenPage->parent_id)->sole();
        $directory->forceFill(['name_zh' => 'Synthetic database navigation'])->save();

        $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class)
            ->forUser((int) $user->id, 1);

        $accessible = $this->rowsByPageCode($projection['accessible_pages']);
        $this->assertArrayHasKey('hr-employees', $accessible);
        $this->assertSame('/hr/employees', $accessible['hr-employees']['path']);
        $this->assertSame(['PROJECTION_HR'], $accessible['hr-employees']['granted_by_role']);
        $this->assertSame($projection['accessible_pages'], $projection['pages']);

        $menuChildren = [];
        foreach ($projection['menus'] as $menu) {
            $this->assertArrayHasKey('children', $menu);
            foreach ($menu['children'] as $child) {
                $menuChildren[] = (string) $child['key'];
            }
        }

        $this->assertNotContains('hr-employees', $menuChildren);
        $this->assertContains('hr-movements', $menuChildren);
        $this->assertNotContains(
            'MENU_HIDDEN',
            array_column($projection['denied'], 'reason'),
            'Hiding a menu item must never deny page access.',
        );

        $directoryLabel = null;
        foreach ($projection['menus'] as $menu) {
            if ($menu['key'] === $directory->page_code) {
                $directoryLabel = (string) $menu['label'];
            }
        }
        $this->assertSame('Synthetic database navigation', $directoryLabel);

        $this->actAs($user);
        $this->registerPageStateProbeRoute('people.employee.read');
        $this->getJson('/v1/v27-page-state-probe')->assertOk();
    }

    public function test_draft_and_disabled_pages_deny_projection_and_resource_api(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PROJECTION_PAGE_STATE');
        $assignment = $this->assignRole($user, $role);
        $this->grantPage($role->code, 'attendance');
        $this->bind($user, 'time.attendance.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);
        $this->actAs($user);
        $this->registerPageStateProbeRoute();

        $attendance = IamPage::query()->where('page_code', 'attendance')->sole();
        $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class);

        foreach (['DRAFT', 'DISABLED'] as $state) {
            $attendance->forceFill(['state' => $state])->save();

            $data = $projection->forUser((int) $user->id, 1);
            $this->assertArrayNotHasKey('attendance', $this->rowsByPageCode($data['accessible_pages']));
            $this->assertArrayNotHasKey('attendance', $this->rowsByPageCode($data['pages']));
            $this->assertContains('attendance', array_column($data['denied'], 'page_code'));

            $this->getJson('/v1/v27-page-state-probe')
                ->assertForbidden()
                ->assertJsonPath('data.reason', 'PAGE_NOT_ACTIVE');
        }
    }

    public function test_wildcard_expands_only_active_capabilities_and_filters_unknown_grants(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('SUPER_ADMIN');
        $assignment = $this->assignRole($user, $role);

        Capability::query()->whereKey('payroll.run.read')->update(['state' => 'DISABLED']);
        Capability::query()->whereKey('time.attendance.read')->update(['state' => 'RETIRED']);

        $this->bind($user, '*', AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED, $assignment);
        $this->bind($user, 'synthetic.unknown.capability', AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED, $assignment);

        $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class)
            ->forUser((int) $user->id, 1);
        $codes = array_values(array_unique(array_column($projection['grants'], 'capability')));

        $this->assertTrue($projection['wildcard']);
        $this->assertContains('people.employee.read', $codes);
        $this->assertNotContains('payroll.run.read', $codes);
        $this->assertNotContains('time.attendance.read', $codes);
        $this->assertNotContains('synthetic.unknown.capability', $codes);
        $this->assertNotContains('*', $codes);
        $this->assertSame($codes, array_values(array_unique($projection['actions'])));
    }

    public function test_authorizer_denies_inactive_and_unknown_capabilities_at_every_entry_point(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('SUPER_ADMIN');
        $assignment = $this->assignRole($user, $role);
        $this->bind($user, '*', AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED, $assignment);

        Capability::query()->whereKey('payroll.run.read')->update(['state' => 'DISABLED']);
        Capability::query()->whereKey('time.attendance.read')->update(['state' => 'RETIRED']);

        $principal = new AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: null,
            authVersion: 1,
            privileged: true,
            mfa: true,
            sessionId: 'synthetic-authorizer-probe',
        );
        $authorizer = app(CapabilityAuthorizer::class);

        $this->assertTrue($authorizer->permits($principal, 'people.employee.read', '2026-11-30'));
        $this->assertFalse($authorizer->permits($principal, 'payroll.run.read', '2026-11-30'));
        $this->assertFalse($authorizer->permits($principal, 'time.attendance.read', '2026-11-30'));
        $this->assertFalse($authorizer->permits($principal, 'synthetic.unknown.capability', '2026-11-30'));

        $this->assertFalse($authorizer->allows(
            $principal,
            'payroll.run.read',
            \App\Shared\Authorization\AnchorRef::company(),
            '2026-11-30',
        ));
        $this->assertSame(0, $authorizer->constrain(
            Employment::query(),
            $principal,
            'payroll.run.read',
            '2026-11-30',
        )->count());

        try {
            $authorizer->fields(
                $principal,
                'payroll.run.read',
                new ResourceRef(resourceType: 'employee', id: 1, row: []),
            );
            $this->fail('Inactive capability fields resolution must throw.');
        } catch (NotFoundOrForbiddenException) {
            $this->addToAssertionCount(1);
        }
    }

    public function test_two_org_unit_grants_are_preserved_separately_with_their_own_profiles(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PROJECTION_SCOPED_HR');
        $assignment = $this->assignRole($user, $role);
        $this->grantPage($role->code, 'hr-employees');

        $first = $this->bind($user, 'people.employee.read', AnchorType::ORG_UNIT, 101, FieldProfile::P1_INTERNAL, $assignment);
        $second = $this->bind($user, 'people.employee.read', AnchorType::ORG_UNIT, 202, FieldProfile::P2_SENSITIVE, $assignment);

        $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class)
            ->forUser((int) $user->id, 1);
        $grants = array_values(array_filter(
            $projection['grants'],
            static fn (array $grant): bool => $grant['capability'] === 'people.employee.read',
        ));

        $this->assertCount(2, $grants);
        $this->assertSame([101, 202], array_column($grants, 'anchor_id'));
        $this->assertSame(['P1_INTERNAL', 'P2_SENSITIVE'], array_column($grants, 'field_profile'));
        $this->assertSame([$first->source_binding_key, $second->source_binding_key], array_column($grants, 'source_binding_key'));
        $this->assertSame(['PROJECTION_SCOPED_HR', 'PROJECTION_SCOPED_HR'], array_column($grants, 'source_role'));
        $this->assertNull(
            $this->rowsByPageCode($projection['accessible_pages'])['hr-employees']['field_profile_max'],
            'Field profiles must not be merged into a synthetic page-level maximum.',
        );
        $this->assertSame(
            ['people.employee.read'],
            array_values(array_filter(
                $projection['actions'],
                static fn (string $code): bool => $code === 'people.employee.read',
            )),
        );
    }

    public function test_page_role_attribution_contains_only_roles_that_grant_the_page(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $grantingRole = $this->role('PROJECTION_PAGE_OWNER');
        $otherRole = $this->role('PROJECTION_CAPABILITY_ONLY');
        $grantingAssignment = $this->assignRole($user, $grantingRole);
        $otherAssignment = $this->assignRole($user, $otherRole);

        $this->grantPage($grantingRole->code, 'hr-employees');
        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $grantingAssignment);
        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE, $otherAssignment);

        $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class)
            ->forUser((int) $user->id, 1);
        $page = $this->rowsByPageCode($projection['accessible_pages'])['hr-employees'];

        $this->assertSame(['PROJECTION_PAGE_OWNER'], $page['granted_by_role']);
        $this->assertSame(
            ['PROJECTION_CAPABILITY_ONLY', 'PROJECTION_PAGE_OWNER'],
            array_column($projection['roles'], 'code'),
        );
        $this->assertEqualsCanonicalizing(
            ['PROJECTION_CAPABILITY_ONLY', 'PROJECTION_PAGE_OWNER'],
            array_values(array_unique(array_column($projection['grants'], 'source_role'))),
        );
    }

    public function test_page_actions_include_only_active_database_actions_awarded_by_current_grants(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PROJECTION_ACTION_HR');
        $assignment = $this->assignRole($user, $role);
        $this->grantPage($role->code, 'hr-employees');
        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);
        $this->bind($user, 'people.employee.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);
        $this->bind($user, 'people.contract.manage', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);

        \App\Modules\IAM\Models\IamPageAction::query()
            ->where('page_code', 'hr-employees')
            ->where('action_key', 'hr.employees.create.employment')
            ->update(['state' => 'DISABLED']);

        $projection = app(\App\Modules\IAM\Authorization\PermissionProjection::class)
            ->forUser((int) $user->id, 1);
        $actions = $projection['page_actions']['hr-employees'] ?? [];

        $this->assertContains('hr.employees.contract.create', $actions);
        $this->assertNotContains('hr.employees.create.employment', $actions);
        $this->assertContains('people.employee.manage', $projection['actions']);
    }

    public function test_catalog_version_and_capability_state_changes_invalidate_binding_cache(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL);
        Cache::flush();

        /** @var AuthorityBindingRepository $bindings */
        $bindings = app(AuthorityBindingRepository::class);
        $bindings->effectiveBindings((int) $user->id, 'people.employee.read', 1, '2026-11-30');
        /** @var ArrayStore $store */
        $store = Cache::getStore();
        $initialKeys = array_keys($store->all());

        IamCatalogRevision::query()->create([
            'version' => 2,
            'registry_digest' => str_repeat('b', 64),
            'status' => 'PUBLISHED',
            'actor_user_id' => null,
            'diff_json' => ['synthetic' => 'catalog version change'],
            'reason' => 'Synthetic catalog version cache test',
            'published_at' => $this->clock->now(),
        ]);

        $bindings->effectiveBindings((int) $user->id, 'people.employee.read', 1, '2026-11-30');
        $versionKeys = array_keys($store->all());

        $this->assertCount(count($initialKeys) + 1, $versionKeys);
        $this->assertNotSame($initialKeys, $versionKeys);

        Capability::query()->whereKey('people.employee.read')->update(['state' => 'DISABLED']);
        $bindings->effectiveBindings((int) $user->id, 'people.employee.read', 1, '2026-11-30');
        $stateKeys = array_keys($store->all());

        $this->assertCount(count($versionKeys) + 1, $stateKeys);
        $this->assertNotSame($versionKeys, $stateKeys);
    }

    public function test_me_capabilities_and_me_permissions_agree_on_current_authority(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = $this->role('PROJECTION_ME');
        $assignment = $this->assignRole($user, $role);
        $this->grantPage($role->code, 'hr-employees');
        $this->bind($user, 'people.employee.read', AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL, $assignment);
        $this->bind($user, 'payroll.run.read', AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE, $assignment);

        Capability::query()->whereKey('payroll.run.read')->update(['state' => 'DISABLED']);
        $this->actAs($user);
        $this->registerMeRoutes();

        $capabilities = $this->getJson('/v1/me/capabilities')->assertOk()->json('data.capabilities');
        $permissions = $this->getJson('/v1/me/permissions')->assertOk()->json('data.actions');

        $this->assertIsArray($capabilities);
        $this->assertIsArray($permissions);

        $capabilityCodes = array_values(array_unique(array_column($capabilities, 'capability')));
        sort($capabilityCodes);
        $permissionCodes = array_values(array_unique($permissions));
        sort($permissionCodes);

        $this->assertSame($capabilityCodes, $permissionCodes);
        $this->assertContains('people.employee.read', $capabilityCodes);
        $this->assertNotContains('payroll.run.read', $capabilityCodes);
    }

    public function test_deprecated_permission_facade_does_not_fall_back_to_compiled_pages_after_publication(): void
    {
        IamPage::query()->update(['state' => 'DISABLED']);

        $facade = app(\App\Modules\IAM\Authorization\PermissionResourceCatalog::class);

        $this->assertSame([], $facade->pages());
        $this->assertNull($facade->find('attendance'));
    }

    public function test_capability_availability_page_repository_and_registered_catalog_contracts(): void
    {
        $availability = app(CapabilityAvailability::class);
        $this->assertTrue($availability->isActive('people.employee.read'));

        Capability::query()->whereKey('people.employee.read')->update(['state' => 'DISABLED']);
        $this->assertFalse($availability->isActive('people.employee.read'));
        $this->assertFalse($availability->isActive('synthetic.unknown.capability'));

        $pages = app(PageCatalogRepository::class);
        $attendance = $pages->findActive('attendance');
        $this->assertNotNull($attendance);
        $this->assertSame('/attendance', $attendance['path']);
        $this->assertGreaterThanOrEqual(17, count($pages->publishedPages()));
        $this->assertSame(1, $pages->catalogVersion());

        $pageRow = IamPage::query()->where('page_code', 'attendance')->sole();
        $parent = IamPage::query()->whereKey($pageRow->parent_id)->sole();
        $parent->forceFill(['state' => 'DRAFT'])->save();
        $this->assertNull($pages->findActive('attendance'), 'An active page under an inactive parent is not published.');
        $parent->forceFill(['state' => 'ACTIVE'])->save();
        $this->assertNotNull($pages->findActive('attendance'));
        $pageRow->forceFill(['state' => 'DRAFT'])->save();
        $this->assertNull($pages->findActive('attendance'));

        $registered = app(RegisteredResourceCatalog::class);
        $registeredPages = $registered->pages();
        $this->assertCount(37, $registeredPages);
        $this->assertNotEmpty($registered->actionsFor('attendance'));
        $this->assertSame(
            'time.attendance.read',
            $this->rowByPageCode($registeredPages, 'attendance')['required_read_code'],
        );
    }

    /**
     * @param  array<array-key, array<string, mixed>>  $rows
     * @return array<string, array<string, mixed>>
     */
    private function rowsByPageCode(array $rows): array
    {
        $indexed = [];
        foreach ($rows as $row) {
            $indexed[(string) $row['page_code']] = $row;
        }

        return $indexed;
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, mixed>
     */
    private function rowByPageCode(array $rows, string $pageCode): array
    {
        foreach ($rows as $row) {
            if ((string) ($row['page_code'] ?? '') === $pageCode) {
                return $row;
            }
        }

        $this->fail("Page {$pageCode} was not found.");
    }

    private function role(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => 'Synthetic '.$code.' role',
            'kind' => $code === 'SUPER_ADMIN' ? 'PROTECTED' : 'NORMAL',
            'status' => 'ACTIVE',
            'owner' => null,
            'purpose' => 'Synthetic permission projection role.',
            'expires_at' => null,
        ]);
    }

    private function assignRole(User $user, Role $role): UserRole
    {
        return UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic projection assignment.',
            'auth_version' => (int) $user->auth_version,
            'state' => 'ACTIVE',
            'created_at' => $this->clock->now(),
        ]);
    }

    private function grantPage(string $roleCode, string $pageCode): void
    {
        RolePage::query()->create([
            'role_code' => $roleCode,
            'page_code' => $pageCode,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function bind(
        User $user,
        string $capability,
        AnchorType $anchor,
        ?int $anchorId,
        FieldProfile $profile,
        ?UserRole $source = null,
    ): AuthorityBinding {
        return AuthorityBinding::query()->create([
            'principal_id' => (int) $user->id,
            'capability_code' => $capability,
            'anchor_type' => $anchor->value,
            'anchor_id' => $anchorId,
            'anchor_key' => $anchorId ?? 0,
            'field_profile' => $profile->value,
            'purpose_code' => $source->role_code ?? 'SYNTHETIC',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'source_type' => $source instanceof UserRole ? 'ROLE' : 'TEST',
            'source_id' => null,
            'source_binding_key' => $source->binding_key ?? '',
            'auth_version' => (int) $user->auth_version,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function actAs(User $user): void
    {
        $principal = new AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: null,
            authVersion: (int) $user->auth_version,
            privileged: false,
            mfa: true,
            sessionId: 'synthetic-projection-session',
        );

        $this->app->instance(Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);
    }

    private function registerMeRoutes(): void
    {
        Route::middleware(['api', 'auth.session'])->prefix('v1')->group(function (): void {
            Route::get('/me/capabilities', [\App\Modules\IAM\Http\Controllers\MeController::class, 'capabilities']);
            Route::get('/me/permissions', [\App\Modules\IAM\Http\Controllers\MeController::class, 'permissions']);
        });
    }

    private function registerPageStateProbeRoute(string $capability = 'time.attendance.read'): void
    {
        Route::middleware([
            'api',
            'auth.session',
            RequireCapability::class.':'.$capability.',COMPANY',
        ])->get('/v1/v27-page-state-probe', static fn () => response()->json(['data' => ['ok' => true]]));
    }
}
