<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class RoleAuthorizationConcurrencyTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_two_versioned_saves_allow_one_winner_and_reject_the_stale_writer(): void
    {
        $headers = $this->wildcardRoleManagerHeaders();
        $this->customRole('TEMP_VERSIONED');
        $catalogVersion = $this->catalogVersion();
        $readGrant = [
            'capability' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ];

        $first = $this->putJson('/v1/roles/TEMP_VERSIONED/authorization', [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [$readGrant],
            'reason' => 'First versioned authorization save.',
        ], [...$headers, 'Idempotency-Key' => 'role-version-first']);

        $first->assertOk()->assertJsonPath('data.role.version', 2);
        $this->assertDatabaseHas('roles', ['code' => 'TEMP_VERSIONED', 'version' => 2]);

        $this->putJson('/v1/roles/TEMP_VERSIONED/authorization', [
            'expected_version' => 1,
            'catalog_version' => $catalogVersion,
            'pages' => ['hr-departments'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'org.unit.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Stale tab must not overwrite the first save.',
        ], [...$headers, 'Idempotency-Key' => 'role-version-stale'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'ROLE_AUTHORIZATION_VERSION_CONFLICT');

        $this->assertSame(['hr-employees'], RolePage::query()
            ->where('role_code', 'TEMP_VERSIONED')
            ->pluck('page_code')
            ->all());
        $this->assertDatabaseHas('roles', ['code' => 'TEMP_VERSIONED', 'version' => 2]);
    }

    public function test_stale_catalog_version_is_rejected_without_any_write(): void
    {
        $headers = $this->wildcardRoleManagerHeaders();
        $this->customRole('TEMP_CATALOG_VERSIONED');

        $this->putJson('/v1/roles/TEMP_CATALOG_VERSIONED/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion() - 1,
            'pages' => ['hr-employees'],
            'ui_permissions' => [],
            'capabilities' => [[
                'capability' => 'people.employee.read',
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => null,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]],
            'reason' => 'Stale catalog tab must not write.',
        ], [...$headers, 'Idempotency-Key' => 'role-catalog-stale'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'CATALOG_VERSION_CONFLICT');

        $this->assertSame(0, RolePage::query()
            ->where('role_code', 'TEMP_CATALOG_VERSIONED')
            ->count());
        $this->assertSame(0, RoleCapability::query()
            ->where('role_code', 'TEMP_CATALOG_VERSIONED')
            ->count());
        $this->assertDatabaseHas('roles', ['code' => 'TEMP_CATALOG_VERSIONED', 'version' => 1]);
    }

    public function test_atomic_role_authorization_accepts_more_than_the_former_64_grant_limit(): void
    {
        $headers = $this->wildcardRoleManagerHeaders();
        $this->customRole('TEMP_LARGE_AUTHORIZATION');

        /** @var PageActionCatalog $catalog */
        $catalog = app(PageActionCatalog::class);
        $pages = app(PermissionResourceCatalog::class)->assignablePageCodes();
        $assignable = array_fill_keys($pages, true);
        $grants = [];
        $seen = [];

        foreach ($catalog->all() as $pageCode => $actions) {
            if (! isset($assignable[(string) $pageCode])) {
                continue;
            }

            foreach ($actions as $action) {
                foreach ((array) $action['anchorTypes'] as $anchorValue) {
                    $anchor = AnchorType::from((string) $anchorValue);
                    $key = $action['capability'].'|'.$anchor->value;

                    if (isset($seen[$key])) {
                        continue;
                    }

                    $seen[$key] = true;
                    $grants[] = [
                        'capability' => (string) $action['capability'],
                        'anchor_type' => $anchor->value,
                        'field_profile' => (string) $action['fieldProfileMax'],
                        ...($anchor->requiresAnchorId() ? ['anchor_id' => 1] : []),
                    ];

                    if (count($grants) === 65) {
                        break 3;
                    }
                }
            }
        }

        $this->assertCount(65, $grants);

        $capabilityCatalog = app(CapabilityCatalog::class);
        $grantedCapabilities = array_fill_keys(array_column($grants, 'capability'), true);

        foreach (app(PermissionResourceCatalog::class)->assignablePages() as $page) {
            $requiredRead = (string) ($page['required_capability'] ?? '');

            if ($requiredRead === '' || $requiredRead === 'public' || isset($grantedCapabilities[$requiredRead])) {
                continue;
            }

            $definition = $capabilityCatalog->find($requiredRead);
            $this->assertNotNull($definition, "Missing capability definition for {$requiredRead}.");
            $anchor = in_array(AnchorType::COMPANY, $definition->anchorTypes, true)
                ? AnchorType::COMPANY
                : $definition->anchorTypes[0];
            $grants[] = [
                'capability' => $requiredRead,
                'anchor_type' => $anchor->value,
                'anchor_mode' => 'FIXED',
                'anchor_id' => $anchor->requiresAnchorId() ? 1 : null,
                'field_profile' => FieldProfile::P0_PUBLIC->value,
            ];
            $grantedCapabilities[$requiredRead] = true;
        }

        $this->assertGreaterThan(64, count($grants));

        $this->putJson('/v1/roles/TEMP_LARGE_AUTHORIZATION/authorization', [
            'expected_version' => 1,
            'catalog_version' => $this->catalogVersion(),
            'pages' => $pages,
            'ui_permissions' => [],
            'capabilities' => $grants,
            'reason' => 'Large atomic action matrix.',
        ], [...$headers, 'Idempotency-Key' => 'role-large-authorization'])
            ->assertOk()
            ->assertJsonPath('data.role.version', 2);

        $this->assertSame(count($grants), RoleCapability::query()
            ->where('role_code', 'TEMP_LARGE_AUTHORIZATION')
            ->count());
    }

    private function catalogVersion(): int
    {
        return (int) (\App\Modules\IAM\Models\IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }

    /**
     * @return array<string, string>
     */
    private function wildcardRoleManagerHeaders(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $actor->id] = [1];
        $this->organization->knownUnits[1] = true;

        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, (int) $actor->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return ['X-CSRF-Token' => $auth['csrf']];
    }

    private function customRole(string $code): Role
    {
        return Role::query()->create([
            'code' => $code,
            'name' => '合成并发授权角色',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => 1,
            'purpose' => 'Synthetic role for authorization concurrency and size tests.',
            'expires_at' => '2027-12-31 00:00:00',
        ]);
    }
}
