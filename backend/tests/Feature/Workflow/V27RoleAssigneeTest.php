<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\IamAssigneeDirectory;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PeopleTestCase;

final class V27RoleAssigneeTest extends PeopleTestCase
{
    /**
     * @param  array<string, mixed>  $userData
     * @param  array<string, mixed>  $roleData
     * @param  array<string, mixed>  $bindingData
     */
    #[DataProvider('membershipCases')]
    public function test_role_assignees_are_limited_to_effective_role_membership(
        bool $effective,
        array $userData = [],
        array $roleData = [],
        array $bindingData = [],
    ): void {
        $user = User::factory()->create($userData + ['auth_version' => 3]);
        $role = Role::query()->create($roleData + ['code' => 'V27_ASSIGNEE_TEST', 'name' => 'Synthetic assignee role', 'purpose' => 'Test']);
        UserRole::query()->create($bindingData + [
            'user_id' => $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-20 00:00:00',
            'valid_to' => '2026-11-26 00:00:00',
            'auth_version' => 3,
            'reason' => 'Synthetic test binding',
        ]);

        $directory = app(IamAssigneeDirectory::class);

        $this->assertSame(
            $effective ? [$user->id] : [],
            $directory->userIdsWithRole($role->code, '2026-11-24'),
        );
    }

    /** @return iterable<string, list<mixed>> */
    public static function membershipCases(): iterable
    {
        yield 'role expires one second after current instant' => [true, [], ['expires_at' => '2026-11-23 01:00:01']];
        yield 'current version on requested day' => [true, [], ['expires_at' => '2026-11-25 00:00:00']];
        yield 'old auth version' => [false, [], [], ['auth_version' => 2]];
        yield 'disabled user' => [false, ['status' => User::STATUS_DISABLED]];
        yield 'disabled role' => [false, [], ['status' => 'DISABLED']];
        yield 'role expiry at current instant' => [false, [], ['expires_at' => '2026-11-23 01:00:00']];
        yield 'role expired before current instant' => [false, [], ['expires_at' => '2026-11-23 00:59:59']];
        yield 'binding ended at start of requested day' => [false, [], [], ['valid_to' => '2026-11-24 00:00:00']];
        yield 'binding starts at end of requested day' => [false, [], [], ['valid_from' => '2026-11-25 00:00:00']];
        yield 'open-ended binding' => [true, [], [], ['valid_to' => null]];
        yield 'revoked state' => [false, [], [], ['state' => 'REVOKED']];
        yield 'revocation timestamp' => [false, [], [], ['revoked_at' => '2026-11-23 00:00:00']];
    }
}
