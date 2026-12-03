<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Auth\PrincipalResolver;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\PasswordHasher;
use App\Modules\IAM\Services\SessionManager;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Mockery;
use Mockery\MockInterface;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\AuthenticatesRequests;

final class V27UserAdminApiTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_principal_employment_link_uses_the_server_utc_date(): void
    {
        $this->clock->set('2026-11-23T16:30:00Z');
        $user = User::factory()->create(['auth_version' => 1]);
        $token = 'synthetic-principal-utc-token';
        Session::query()->create([
            'id' => 'synthetic-principal-utc-session',
            'tenant_id' => (int) $user->tenant_id,
            'user_id' => (int) $user->id,
            'token_hash' => hash('sha256', $token),
            'auth_version' => 1,
            'csrf_hash' => hash('sha256', 'synthetic-principal-utc-csrf'),
            'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(),
            'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(),
            'created_at' => $this->clock->now(),
        ]);
        /** @var PersonEmploymentDirectory&MockInterface $people */
        $people = Mockery::mock(PersonEmploymentDirectory::class);
        $people->shouldReceive('employmentIdsForUser')
            ->once()
            ->with((int) $user->id, '2026-11-23')
            ->andReturn([42]);
        $cookieName = (string) config('iam.session.cookie', 'hrms_session');
        $request = Request::create('/v1/me', 'GET', [], [$cookieName => $token]);

        $resolver = new PrincipalResolver(
            app(SessionManager::class),
            $people,
            $this->clock,
        );
        [$principal] = $resolver->resolve($request);

        $this->assertSame(42, $principal->employmentId());
    }

    public function test_create_user_persists_display_name_without_employee_or_default_roles_and_rejects_client_privilege_flag(): void
    {
        [$actor, $headers] = $this->admin();
        $email = 'synthetic.admin.user@example.test';

        $created = $this->postJson('/v1/users', [
            'username' => 'synthetic.admin.user',
            'email' => $email,
            'display_name' => 'Synthetic Admin User',
            'password' => 'Correct-Horse-9!',
            'reason' => 'Synthetic account creation.',
        ], $this->writeHeaders($headers, 'user-create-no-employee'))
            ->assertCreated()
            ->assertJsonPath('data.display_name', 'Synthetic Admin User')
            ->json('data');

        $user = User::query()->whereKey((int) $created['id'])->sole();
        $this->assertSame('Synthetic Admin User', $user->display_name);
        $this->assertSame($email, $user->email);
        $this->assertArrayNotHasKey((int) $user->id, $this->people->employmentByUser);
        $this->assertSame(0, UserRole::query()->where('user_id', (int) $user->id)->count());
        $this->assertSame(0, RoleCapability::query()->whereIn('role_code', UserRole::query()->where('user_id', (int) $user->id)->pluck('role_code'))->count());
        $this->assertFalse((bool) $user->is_privileged);

        $this->postJson('/v1/users', [
            'username' => 'synthetic.privileged.client',
            'display_name' => 'Synthetic Privileged Client',
            'password' => 'Correct-Horse-9!',
            'is_privileged' => true,
        ], $this->writeHeaders($headers, 'user-create-client-privilege'))
            ->assertStatus(422);
        $this->assertDatabaseMissing('users', ['username' => 'synthetic.privileged.client']);
    }

    public function test_patch_updates_display_name_and_email_but_rejects_status_changes(): void
    {
        [$actor, $headers] = $this->admin();
        $user = User::factory()->create([
            'username' => 'synthetic.patch.user',
            'display_name' => 'Before Name',
            'email' => 'before@example.test',
            'auth_version' => 1,
            'row_version' => 1,
        ]);

        $this->patchJson('/v1/users/'.$user->id, [
            'display_name' => 'After Name',
            'email' => 'after@example.test',
            'reason' => 'Synthetic profile update.',
        ], $this->writeHeaders($headers, 'user-profile-update'))
            ->assertOk()
            ->assertJsonPath('data.display_name', 'After Name')
            ->assertJsonPath('data.email', 'after@example.test');

        $this->assertSame('After Name', (string) $user->fresh()->display_name);
        $this->assertSame('after@example.test', (string) $user->fresh()->email);
        $this->assertSame(1, (int) $user->fresh()->auth_version);

        $this->patchJson('/v1/users/'.$user->id, [
            'status' => User::STATUS_DISABLED,
            'reason' => 'Synthetic obsolete status update.',
        ], $this->writeHeaders($headers, 'user-status-patch-rejected'))
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'DEDICATED_USER_STATUS_ENDPOINT');
        $this->assertSame(User::STATUS_ACTIVE, (string) $user->fresh()->status);
    }

    public function test_user_disable_locks_super_admin_role_before_the_target_user(): void
    {
        [$actor, $headers] = $this->admin();
        $target = User::factory()->create(['auth_version' => 1]);
        $targetId = (string) $target->id;
        $roleSequences = [];
        $userSequences = [];
        $sequence = 0;
        DB::listen(static function (QueryExecuted $query) use (&$sequence, &$roleSequences, &$userSequences, $targetId): void {
            $level = DB::transactionLevel();
            if ($query->sql === '' || $level === 0) {
                return;
            }
            $sequence++;
            $sql = strtolower($query->sql);
            $bindings = array_map('strval', $query->bindings);
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "roles"') && in_array('SUPER_ADMIN', $bindings, true)) {
                $roleSequences[] = ['sequence' => $sequence, 'level' => $level];
            }
            if (str_starts_with($sql, 'select') && str_contains($sql, 'from "users"') && in_array($targetId, $bindings, true)) {
                $userSequences[] = ['sequence' => $sequence, 'level' => $level];
            }
        });

        $this->postJson('/v1/users/'.$target->id.'/disable', [
            'reason' => 'Synthetic role-first lock order check.',
        ], $this->writeHeaders($headers, 'user-disable-role-first-lock'))->assertOk();

        $this->assertNotEmpty($roleSequences);
        $roleLock = $roleSequences[0];
        $targetUserRead = collect($userSequences)->first(
            static fn (array $read): bool => $read['sequence'] > $roleLock['sequence'] && $read['level'] === $roleLock['level'],
        );
        $this->assertNotNull($targetUserRead, json_encode(['roles' => $roleSequences, 'users' => $userSequences], JSON_THROW_ON_ERROR));
    }

    public function test_dedicated_disable_and_enable_change_status_and_revoke_sessions_without_restoring_roles(): void
    {
        [$actor, $headers] = $this->admin();
        $user = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $role = Role::query()->create([
            'code' => 'USER_LIFECYCLE_ROLE',
            'name' => 'User lifecycle role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $actor->id,
            'purpose' => 'Synthetic lifecycle role.',
            'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $role->code,
            'capability_code' => 'people.employee.read',
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic lifecycle assignment.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        $session = $this->userSession($user, 'synthetic-user-disable-session');

        $this->postJson('/v1/users/'.$user->id.'/disable', [
            'reason' => 'Synthetic dedicated disable.',
        ], $this->writeHeaders($headers, 'user-disable'))
            ->assertOk()
            ->assertJsonPath('data.status', User::STATUS_DISABLED)
            ->assertJsonPath('data.auth_version', 1);

        $this->assertSame(User::STATUS_DISABLED, (string) $user->fresh()->status);
        $this->assertNotNull($session->fresh()->revoked_at);
        $this->assertSame('ACTIVE', (string) $assignment->fresh()->state);

        $this->postJson('/v1/users/'.$user->id.'/enable', [
            'reason' => 'Synthetic dedicated enable.',
        ], $this->writeHeaders($headers, 'user-enable'))
            ->assertOk()
            ->assertJsonPath('data.status', User::STATUS_ACTIVE)
            ->assertJsonPath('data.auth_version', 2);

        $this->assertSame(User::STATUS_ACTIVE, (string) $user->fresh()->status);
        $this->assertSame(1, UserRole::query()
            ->where('user_id', (int) $user->id)
            ->where('role_code', $role->code)
            ->where('auth_version', (int) $user->fresh()->auth_version)
            ->where('state', 'ACTIVE')
            ->count());
    }

    public function test_reset_password_changes_hash_revokes_sessions_bumps_auth_version_and_keeps_roles(): void
    {
        [$actor, $headers] = $this->admin();
        $user = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $role = Role::query()->create([
            'code' => 'PASSWORD_RESET_ROLE',
            'name' => 'Password reset role',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $actor->id,
            'purpose' => 'Synthetic password reset role.',
            'expires_at' => null,
        ]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic password reset assignment.',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);
        $oldHash = (string) $user->password_hash;
        $session = $this->userSession($user, 'synthetic-password-reset-session');

        $this->postJson('/v1/users/'.$user->id.'/reset-password', [
            'new_password' => 'New-Correct-Horse-9!',
            'reason' => 'Synthetic administrator password reset.',
        ], $this->writeHeaders($headers, 'user-reset-password'))
            ->assertOk()
            ->assertJsonPath('data.auth_version', 2)
            ->assertJsonMissingPath('data.password')
            ->assertJsonMissingPath('data.new_password');

        $fresh = $user->fresh();
        $this->assertNotSame($oldHash, (string) $fresh->password_hash);
        $this->assertTrue(app(PasswordHasher::class)->verify('New-Correct-Horse-9!', (string) $fresh->password_hash));
        $this->assertNotNull($session->fresh()->revoked_at);
        $this->assertSame(2, (int) $fresh->auth_version);
        $this->assertSame('ACTIVE', (string) $assignment->fresh()->state);
    }

    public function test_revoke_sessions_only_revokes_sessions_without_changing_auth_version_or_roles(): void
    {
        [$actor, $headers] = $this->admin();
        $user = User::factory()->create(['auth_version' => 4, 'row_version' => 2]);
        $session = $this->userSession($user, 'synthetic-revoke-sessions-only');
        $assignment = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'SESSION_ONLY_ROLE',
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => (int) $actor->id,
            'reason' => 'Synthetic session-only assignment.',
            'auth_version' => 4,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'created_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/users/'.$user->id.'/revoke-sessions', [
            'reason' => 'Synthetic administrator session revocation.',
        ], $this->writeHeaders($headers, 'user-revoke-sessions'))
            ->assertOk()
            ->assertJsonPath('data.sessions_revoked', 1)
            ->assertJsonPath('data.auth_version', 4);

        $this->assertNotNull($session->fresh()->revoked_at);
        $this->assertSame(4, (int) $user->fresh()->auth_version);
        $this->assertSame(2, (int) $user->fresh()->row_version);
        $this->assertSame('ACTIVE', (string) $assignment->fresh()->state);
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function admin(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $actor->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => CapabilityWildcard::WILDCARD,
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp($auth['session']);

        return [$actor, ['X-CSRF-Token' => $auth['csrf']]];
    }

    private function userSession(User $user, string $id): Session
    {
        return Session::query()->create([
            'id' => $id,
            'tenant_id' => (int) $user->tenant_id,
            'user_id' => (int) $user->id,
            'token_hash' => hash('sha256', $id),
            'auth_version' => (int) $user->auth_version,
            'csrf_hash' => hash('sha256', $id.'-csrf'),
            'mfa_verified' => true,
            'last_seen_at' => $this->clock->now(),
            'idle_expires_at' => $this->clock->now()->addHour(),
            'absolute_expires_at' => $this->clock->now()->addDay(),
            'created_at' => $this->clock->now(),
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
