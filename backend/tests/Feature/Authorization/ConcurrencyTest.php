<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Tests\Support\AuthenticatesRequests;

final class ConcurrencyTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_parallel_binding_changes_increment_auth_version_monotonically_without_lost_updates(): void
    {
        $this->freeze();
        $admin = User::factory()->create(['mfa_enrolled_at' => now()]);
        $this->people->employmentByUser[(int) $admin->id] = [1];
        foreach ([1, 2, 3] as $unitId) {
            $this->organization->knownUnits[$unitId] = true;
        }
        $this->grant($admin, 'iam.binding.manage', AnchorType::COMPANY, null);
        \App\Modules\IAM\Models\AuthorityBinding::factory()
            ->forPrincipal((int) $admin->id)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $target = User::factory()->create();
        $this->enableMfa($admin);
        $auth = $this->loginAs($admin);
        $this->stepUp($auth['session']);
        $this->artisan('iam:sync-capabilities')->assertSuccessful();

        $catalogVersion = (int) DB::table('iam_catalog_revisions')->where('status', 'PUBLISHED')->max('version');
        $versions = [];
        $roleCodes = [];
        $currentBindings = [];
        for ($i = 1; $i <= 3; $i++) {
            $roleCode = 'SYNTHETIC_CONCURRENCY_ROLE_'.$i;
            $roleCodes[] = $roleCode;
            Role::query()->create([
                'code' => $roleCode,
                'name' => 'Synthetic concurrency role '.$i,
                'kind' => 'NORMAL',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => (int) $admin->id,
                'purpose' => 'Synthetic role replacement concurrency fixture',
                'expires_at' => null,
            ]);
            RoleCapability::query()->create([
                'role_code' => $roleCode,
                'capability_code' => 'people.employee.read',
                'anchor_type' => 'ORG_UNIT',
                'anchor_mode' => 'FIXED',
                'anchor_key' => (string) $i,
                'anchor_id' => $i,
                'field_profile' => FieldProfile::P1_INTERNAL->value,
            ]);

            $currentBindings[] = [
                'role_code' => $roleCode,
                'valid_from' => '2026-11-23',
                'valid_to' => '2030-01-01',
            ];
            $response = $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
                'expected_version' => (int) DB::table('users')->where('id', $target->id)->value('row_version'),
                'catalog_version' => $catalogVersion,
                'bindings' => $currentBindings,
                'reason' => 'CONCURRENCY_TEST',
            ], ['X-CSRF-Token' => $auth['csrf'], 'Idempotency-Key' => 'concurrency-role-bindings-'.$i]);

            $response->assertOk();
            $versions[] = (int) DB::table('users')->where('id', $target->id)->value('auth_version');
            $currentBindings = array_map(
                static fn (array $binding): array => [
                    'binding_id' => $binding['binding_id'],
                    'role_code' => $binding['role_code'],
                    'valid_from' => $binding['valid_from'],
                    'valid_to' => $binding['valid_to'],
                ],
                $response->json('data.bindings'),
            );
        }

        $this->assertSame([2, 3, 4], $versions);
        $this->assertSame(3, DB::table('user_roles')->where('user_id', $target->id)->where('auth_version', 4)->where('state', 'ACTIVE')->count());
        $this->assertEqualsCanonicalizing($roleCodes, DB::table('user_roles')->where('user_id', $target->id)->where('auth_version', 4)->where('state', 'ACTIVE')->pluck('role_code')->all());
        $this->assertEqualsCanonicalizing([1, 2, 3], DB::table('authority_bindings')->where('principal_id', $target->id)->where('auth_version', 4)->where('source_type', 'ROLE')->where('capability_code', 'people.employee.read')->pluck('anchor_id')->map(static fn (mixed $id): int => (int) $id)->all());
        $this->assertGreaterThan(0, DB::table('user_roles')->where('user_id', $target->id)->where('auth_version', '<', 4)->count(), 'Previous authorization generations remain historical.');
    }

    private function grant(User $user, string $code, AnchorType $anchor, ?int $anchorId): void
    {
        \App\Modules\IAM\Models\AuthorityBinding::factory()
            ->forPrincipal((int) $user->id)
            ->anchor($anchor, $anchorId, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $code,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
    }

    private function freeze(): void
    {
        $this->clock = new FrozenClock(CarbonImmutable::parse('2026-11-23T09:00:00Z', 'UTC'));
        $this->app->instance(Clock::class, $this->clock);
    }
}
