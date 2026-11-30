<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class MenuOverrideTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_legacy_menu_create_is_retired_for_every_page_code(): void
    {
        $headers = $this->menuManagerHeaders();

        $this->postJson('/v1/system/menus', [
            'page_code' => 'not-a-registered-page',
            'visible' => false,
        ], [...$headers, 'Idempotency-Key' => 'menu-unknown'])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED')
            ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseCount('menu_overrides', 0);
    }

    public function test_retired_menu_write_cannot_change_runtime_page_authorization(): void
    {
        $headers = $this->menuManagerHeaders(['people.employee.read']);

        $this->postJson('/v1/system/menus', [
            'page_code' => 'hr-employees',
            'visible' => false,
            'sort_order' => 10,
            'label' => 'Hidden employees',
        ], [...$headers, 'Idempotency-Key' => 'menu-hide'])
            ->assertStatus(410)
            ->assertJsonPath('code', 'LEGACY_WRITE_RETIRED');

        $this->assertDatabaseCount('menu_overrides', 0);

        // Presentation retirement is not an authorization decision: the API
        // route still requires and accepts the unchanged code-owned capability.
        $this->getJson('/v1/employees')->assertOk();
    }

    public function test_menu_create_update_and_delete_are_all_read_only_retirement_responses(): void
    {
        $headers = $this->menuManagerHeaders();

        $this->postJson('/v1/system/menus', [
            'page_code' => 'system-roles',
            'visible' => false,
            'sort_order' => 7,
            'label' => 'Roles (hidden)',
        ], [...$headers, 'Idempotency-Key' => 'menu-create'])->assertStatus(410);

        $this->patchJson('/v1/system/menus/system-roles', [
            'visible' => true,
        ], [...$headers, 'Idempotency-Key' => 'menu-update'])
            ->assertStatus(410)
            ->assertJsonPath('data.menu_overrides_written', false);

        $this->deleteJson('/v1/system/menus/system-roles', [], [...$headers, 'Idempotency-Key' => 'menu-delete'])
            ->assertStatus(410)
            ->assertJsonPath('data.menu_overrides_written', false);

        $this->assertDatabaseCount('menu_overrides', 0);
    }

    /**
     * @param  list<string>  $extraCapabilities
     * @return array<string, string>
     */
    private function menuManagerHeaders(array $extraCapabilities = []): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        $this->people->employmentByUser[(int) $actor->id] = [1];

        foreach (['iam.menu.manage', ...$extraCapabilities] as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, 1)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2025-01-01 00:00:00',
                    'valid_to' => '2030-01-01 00:00:00',
                ]);
        }

        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);

        return ['X-CSRF-Token' => $auth['csrf']];
    }
}
