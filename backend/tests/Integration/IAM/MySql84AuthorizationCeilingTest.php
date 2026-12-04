<?php

declare(strict_types=1);

namespace Tests\Integration\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\RoleAuthoritySource;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\MySql84\MySql84Environment;

final class MySql84AuthorizationCeilingTest extends TestCase
{
    use AuthenticatesRequests;

    private const VALID_FROM = '2026-11-23';

    private const ROLE = 'R11_OPEN_ENDED_TEST_ROLE';

    private const CAPABILITY = 'people.employee.read';

    private User $actor;

    private User $target;

    protected function setUp(): void
    {
        MySql84Environment::assertRunnerEnvironment();
        parent::setUp();
        MySql84Environment::assertCompatibleServer(DB::connection()->getPdo());

        DB::beginTransaction();
        $this->beforeApplicationDestroyed(static fn () => DB::rollBack());

        $this->app->instance(Clock::class, new FrozenClock('2026-11-23T09:00:00Z'));
        $this->artisan('iam:sync-catalog', ['--reason' => 'Synthetic R11 authorization ceiling fixture'])
            ->assertSuccessful();

        $this->actor = User::factory()->create(['auth_version' => 1, 'is_privileged' => true]);
        $this->target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);

        foreach (['iam.user.assign-roles', 'iam.user.read', self::CAPABILITY] as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $this->actor->id, 1)
                ->anchor(AnchorType::COMPANY, null)
                ->openEnded()
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => self::VALID_FROM.' 00:00:00',
                ]);
        }

        Role::query()->create([
            'code' => self::ROLE,
            'name' => 'Synthetic R11 role',
            'purpose' => 'Synthetic open-ended authorization boundary',
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'version' => 1,
            'owner' => (int) $this->actor->id,
        ]);
        RoleCapability::query()->create([
            'role_code' => self::ROLE,
            'capability_code' => self::CAPABILITY,
            'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'anchor_id' => null,
            'field_profile' => 'P1_INTERNAL',
        ]);

        $this->enableMfa($this->actor);
        $auth = $this->loginAs($this->actor);
        $this->stepUp($auth['session']);
    }

    public function test_early_open_end_is_denied_without_writes(): void
    {
        $roleBindings = DB::table('user_roles')->where('user_id', (int) $this->target->id);
        $authorityBindings = DB::table('authority_bindings')->where('principal_id', (int) $this->target->id);
        $audit = DB::table('audit_events')
            ->where('aggregate_type', 'user')
            ->where('aggregate_id', (string) $this->target->id)
            ->whereIn('action', ['iam.user.role-bindings.replaced', 'authorization.role.materialized'])
            ->where(fn ($query) => $query->where('actor_user_id', (int) $this->actor->id)->orWhereNull('actor_user_id'));
        $authEvents = DB::table('auth_events')->whereIn('user_id', [(int) $this->actor->id, (int) $this->target->id]);

        $beforeAudit = $audit->orderBy('id')->pluck('id')->all();
        $beforeAuth = $authEvents->orderBy('id')->pluck('id')->all();
        $this->assertNotEmpty($beforeAuth, 'Login and MFA must have recorded auth events before the write.');

        $this->replaceRoleBinding('2026-11-22')
            ->assertForbidden()
            ->assertJsonPath('data.reason', AdminProtectionGuard::REASON_ESCALATION);

        $this->assertSame(1, $this->target->refresh()->auth_version);
        $this->assertSame(1, $this->target->row_version);
        $this->assertFalse($roleBindings->exists());
        $this->assertFalse($authorityBindings->exists());
        $this->assertSame($beforeAudit, $audit->pluck('id')->all());
        $this->assertSame($beforeAuth, $authEvents->pluck('id')->all());
    }

    public function test_equal_start_materializes_null_in_live_preview(): void
    {
        $response = $this->replaceRoleBinding(self::VALID_FROM)->assertOk();
        $currentVersion = (int) $this->target->refresh()->auth_version;
        $response->assertJsonPath('data.auth_version', $currentVersion);

        $binding = DB::table('user_roles')
            ->where('user_id', (int) $this->target->id)
            ->where('auth_version', $currentVersion)
            ->where('role_code', self::ROLE)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->sole();
        $this->assertSame(self::VALID_FROM.' 00:00:00', $binding->valid_from);
        $this->assertNull($binding->valid_to);
        $this->assertNotEmpty($binding->binding_key);

        $grant = DB::table('authority_bindings')
            ->where('principal_id', (int) $this->target->id)
            ->where('auth_version', $currentVersion)
            ->where('capability_code', self::CAPABILITY)
            ->where('source_type', 'ROLE')
            ->where('source_id', $binding->id)
            ->where('source_binding_key', $binding->binding_key)
            ->sole();
        $this->assertSame(RoleAuthoritySource::purposeCode(self::ROLE), $grant->purpose_code);
        $this->assertSame(self::VALID_FROM.' 00:00:00', $grant->valid_from);
        $this->assertNull($grant->valid_to);

        $preview = $this->getJson('/v1/users/'.$this->target->id.'/permissions-preview')
            ->assertOk()
            ->assertJsonPath('data.auth_version', $currentVersion)
            ->assertJsonCount(1, 'data.roles')
            ->assertJsonStructure(['data' => ['roles' => [['valid_to']]]])
            ->assertJsonPath('data.roles.0.code', self::ROLE)
            ->assertJsonPath('data.roles.0.valid_from', self::VALID_FROM)
            ->assertJsonPath('data.roles.0.valid_to', null);

        $grants = collect((array) $preview->json('data.grants'))->where('capability', self::CAPABILITY);
        $this->assertCount(1, $grants);
        $previewGrant = $grants->sole();
        $this->assertArrayHasKey('valid_to', $previewGrant);
        $this->assertNull($previewGrant['valid_to']);
        $this->assertSame(self::VALID_FROM, $previewGrant['valid_from']);
        $this->assertSame(self::ROLE, $previewGrant['source_role']);
        $this->assertSame($binding->binding_key, $previewGrant['source_binding_key']);
    }

    /** @return TestResponse<JsonResponse> */
    private function replaceRoleBinding(string $validFrom): TestResponse
    {
        return $this->putJson('/v1/users/'.$this->target->id.'/role-bindings', [
            'expected_version' => (int) $this->target->row_version,
            'catalog_version' => (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'),
            'bindings' => [[
                'role_code' => self::ROLE,
                'parameters' => [],
                'valid_from' => $validFrom,
                'valid_to' => null,
            ]],
            'reason' => 'Synthetic R11 open-ended role binding',
        ]);
    }
}
