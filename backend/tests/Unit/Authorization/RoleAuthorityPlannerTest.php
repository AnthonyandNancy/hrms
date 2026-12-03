<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\RoleAuthorityPlanner;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/**
 * The planner is the single projection of role-derived authority. An
 * open-ended user role assignment must stay open-ended all the way into the
 * materialized authority rows; a finite sentinel would silently create an
 * expiry date that no administrator chose.
 */
final class RoleAuthorityPlannerTest extends TestCase
{
    use RefreshDatabase;

    public function test_open_ended_user_role_plans_a_null_valid_to(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        Role::query()->create([
            'code' => 'PLANNER_OPEN_ENDED',
            'name' => 'Synthetic planner open ended',
            'purpose' => 'Synthetic planner fixture',
            'status' => 'ACTIVE',
        ]);
        RoleCapability::query()->create([
            'role_code' => 'PLANNER_OPEN_ENDED',
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'binding_key' => (string) Str::ulid(),
            'user_id' => (int) $user->id,
            'role_code' => 'PLANNER_OPEN_ENDED',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => 1,
            'reason' => 'Synthetic planner open ended',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => now(),
        ]);

        $plan = app(RoleAuthorityPlanner::class)->planForVersion($user->fresh(), 1);

        $this->assertNotEmpty($plan['rows'], 'The open-ended role produced no authority rows.');

        $ends = array_values(array_unique(array_map(
            static fn (array $row): mixed => $row['valid_to'],
            $plan['rows'],
        )));

        $this->assertSame([null], $ends, 'An open-ended role assignment must plan valid_to = NULL.');
    }
}
