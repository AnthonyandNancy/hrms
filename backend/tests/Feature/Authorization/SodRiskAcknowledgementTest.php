<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Authorization\SodRules;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Support\Facades\DB;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\SeedsRootOrgUnit;

final class SodRiskAcknowledgementTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;
    use SeedsRootOrgUnit;

    protected function setUp(): void
    {
        parent::setUp();

        $this->clock = new FrozenClock('2026-11-24T09:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->seedRootOrgUnit();
        $this->artisan('iam:seed-role-presets')->assertSuccessful();
        $this->seedFixedRole('SOD_BINDING_MANAGER', 'iam.binding.manage');
        $this->seedFixedRole('SOD_AUDITOR', 'iam.audit.read');
    }

    public function test_an_unacknowledged_cumulative_risk_on_role_binding_replacement_is_rejected(): void
    {
        [, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $beforeEvents = DB::table('auth_events')->count();
        $beforeAudit = DB::table('audit_events')->count();

        $this->putJson("/v1/users/{$target->id}/role-bindings", $this->replacementPayload($target, ['SOD_BINDING_MANAGER', 'SOD_AUDITOR']), $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'SOD_RISK_NOT_ACKNOWLEDGED')
            ->assertJsonPath('data.risks.0.kind', SodRules::KIND_CUMULATIVE)
            ->assertJsonPath('data.risks.0.pair', ['iam.audit.read', 'iam.binding.manage']);

        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id]);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame($beforeEvents, DB::table('auth_events')->count());
        $this->assertSame($beforeAudit, DB::table('audit_events')->count());
    }

    public function test_an_acknowledged_role_binding_replacement_returns_warnings_and_is_audited(): void
    {
        [$actor, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $payload = $this->replacementPayload($target, ['SOD_BINDING_MANAGER', 'SOD_AUDITOR']);
        $risks = SodRules::risks(['iam.binding.manage', 'iam.audit.read']);

        $response = $this->putJson("/v1/users/{$target->id}/role-bindings", [...$payload, 'acknowledge_sod_risk' => true], $headers)
            ->assertOk()
            ->assertJsonPath('data.user_id', (int) $target->id)
            ->assertJsonPath('data.auth_version', 2)
            ->assertJsonPath('data.row_version', 2)
            ->assertJsonPath('data.warnings.0.kind', SodRules::KIND_CUMULATIVE);

        $this->assertSame($risks, $response->json('data.warnings'));
        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertSame(['iam.audit.read', 'iam.binding.manage'], AuthorityBinding::query()
            ->where('principal_id', $target->id)->where('auth_version', 2)->where('source_type', 'ROLE')
            ->orderBy('capability_code')->pluck('capability_code')->all());
        $this->assertPersistedReplacementAudit($actor, $target, $payload, $risks);
    }

    public function test_role_binding_replacement_refuses_a_wildcard_role(): void
    {
        [, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);

        $this->putJson("/v1/users/{$target->id}/role-bindings", [
            ...$this->replacementPayload($target, ['*']),
            'acknowledge_sod_risk' => true,
        ], $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'ROLE_INACTIVE')
            ->assertJsonStructure(['data' => ['fields' => ['bindings.0.role_code']]]);

        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id]);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
    }

    public function test_adding_a_role_to_existing_direct_authority_requires_cumulative_risk_acknowledgement(): void
    {
        [, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(\App\Shared\Authorization\AnchorType::COMPANY, null, \App\Shared\Authorization\FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.binding.manage',
                'source_type' => 'MANUAL',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $payload = $this->replacementPayload($target, ['SOD_AUDITOR']);
        $beforeAuthority = AuthorityBinding::query()->where('principal_id', $target->id)->get()->toArray();
        $beforeEvents = DB::table('auth_events')->count();
        $beforeAudit = DB::table('audit_events')->count();

        $this->putJson("/v1/users/{$target->id}/role-bindings", $payload, [...$headers, 'Idempotency-Key' => 'sod-unacknowledged-addition'])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'SOD_RISK_NOT_ACKNOWLEDGED')
            ->assertJsonPath('data.risks.0.pair', ['iam.audit.read', 'iam.binding.manage']);

        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id, 'role_code' => 'SOD_AUDITOR']);
        $this->assertSame($beforeAuthority, AuthorityBinding::query()->where('principal_id', $target->id)->get()->toArray());
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame($beforeEvents, DB::table('auth_events')->count());
        $this->assertSame($beforeAudit, DB::table('audit_events')->count());
    }

    public function test_an_acknowledged_role_binding_addition_preserves_direct_authority_in_the_new_generation(): void
    {
        [$actor, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $target->id, 1)
            ->anchor(\App\Shared\Authorization\AnchorType::COMPANY, null, \App\Shared\Authorization\FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'iam.binding.manage',
                'source_type' => 'MANUAL',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $payload = $this->replacementPayload($target, ['SOD_AUDITOR']);
        $risks = SodRules::risks(['iam.binding.manage', 'iam.audit.read']);

        $response = $this->putJson("/v1/users/{$target->id}/role-bindings", [...$payload, 'acknowledge_sod_risk' => true], [...$headers, 'Idempotency-Key' => 'sod-acknowledged-addition'])
            ->assertOk()
            ->assertJsonPath('data.auth_version', 2)
            ->assertJsonPath('data.row_version', 2);

        $this->assertSame($risks, $response->json('data.warnings'));
        $this->assertSame(2, (int) $target->fresh()->auth_version);
        $this->assertSame(['iam.audit.read', 'iam.binding.manage'], AuthorityBinding::query()
            ->where('principal_id', $target->id)->where('auth_version', 2)
            ->orderBy('capability_code')->pluck('capability_code')->all());
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => $target->id, 'auth_version' => 2,
            'capability_code' => 'iam.binding.manage', 'source_type' => 'MANUAL',
        ]);
        $this->assertDatabaseHas('authority_bindings', [
            'principal_id' => $target->id, 'auth_version' => 2,
            'capability_code' => 'iam.audit.read', 'source_type' => 'ROLE',
        ]);
        $this->assertPersistedReplacementAudit($actor, $target, $payload, $risks);
    }

    public function test_role_binding_replacement_does_not_trust_client_supplied_capabilities(): void
    {
        [, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $injected = ['capability_code' => '*', 'capabilities' => [['capability_code' => '*']]];
        $payload = $this->replacementPayload($target, ['*']);
        $payload['bindings'][0] = [...$payload['bindings'][0], ...$injected];

        $this->putJson("/v1/users/{$target->id}/role-bindings", [...$payload, ...$injected, 'acknowledge_sod_risk' => true], $headers)
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'ROLE_INACTIVE');
        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id]);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);

        $payload = $this->replacementPayload($target, ['SOD_AUDITOR']);
        $payload['bindings'][0] = [...$payload['bindings'][0], ...$injected];
        $this->putJson("/v1/users/{$target->id}/role-bindings", [...$payload, ...$injected], [...$headers, 'Idempotency-Key' => 'sod-injected-ordinary-role'])
            ->assertOk()->assertJsonPath('data.warnings', []);

        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id, 'capability_code' => '*']);
        $this->assertSame(['iam.audit.read'], AuthorityBinding::query()
            ->where('principal_id', $target->id)->where('auth_version', 2)->where('source_type', 'ROLE')
            ->pluck('capability_code')->all());
    }

    public function test_retired_direct_binding_and_role_writes_remain_gone_without_authority_writes(): void
    {
        [, $headers] = $this->authenticatedManager();
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $beforeEvents = DB::table('auth_events')->count();
        $beforeAudit = DB::table('audit_events')->count();

        foreach (['bindings', 'roles'] as $endpoint) {
            $this->postJson("/v1/users/{$target->id}/{$endpoint}", [
                'role_code' => 'SOD_AUDITOR',
                'capability_code' => 'iam.audit.read',
                'acknowledge_sod_risk' => true,
                'reason' => 'Synthetic retired write rejection.',
            ], [...$headers, 'Idempotency-Key' => 'sod-retired-'.$endpoint])
                ->assertStatus(410)
                ->assertJsonPath('data.reason', 'LEGACY_WRITE_RETIRED')
                ->assertJsonPath('data.replacement', '/v1/users/{id}/role-bindings');
        }

        $this->assertDatabaseMissing('user_roles', ['user_id' => $target->id]);
        $this->assertDatabaseMissing('authority_bindings', ['principal_id' => $target->id]);
        $this->assertSame(1, (int) $target->fresh()->auth_version);
        $this->assertSame(1, (int) $target->fresh()->row_version);
        $this->assertSame($beforeEvents, DB::table('auth_events')->count());
        $this->assertSame($beforeAudit, DB::table('audit_events')->count());
    }

    /** @return array{0: User, 1: array<string, string>} */
    private function authenticatedManager(): array
    {
        $actor = User::factory()->create(['auth_version' => 1]);
        AuthorityBinding::factory()->forPrincipal((int) $actor->id, 1)
            ->anchor(\App\Shared\Authorization\AnchorType::COMPANY, null, \App\Shared\Authorization\FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => '*',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);
        $this->people->employmentByUser[(int) $actor->id] = [1];
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();

        return [$actor, ['X-CSRF-Token' => $auth['csrf'], 'Idempotency-Key' => 'sod-role-replacement']];
    }

    /** @param list<string> $roleCodes
     * @return array<string, mixed>
     */
    private function replacementPayload(User $target, array $roleCodes): array
    {
        return [
            'expected_version' => (int) $target->row_version,
            'catalog_version' => (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version'),
            'bindings' => array_map(static fn (string $roleCode): array => [
                'role_code' => $roleCode,
                'valid_from' => '2026-11-23',
                'valid_to' => '2027-01-01',
            ], $roleCodes),
            'reason' => 'Synthetic cumulative SoD replacement.',
        ];
    }

    private function seedFixedRole(string $code, string $capability): void
    {
        Role::query()->create([
            'code' => $code, 'name' => $code, 'kind' => 'NORMAL', 'status' => 'ACTIVE',
            'version' => 1, 'owner' => 1, 'purpose' => 'Synthetic SoD role fixture.', 'expires_at' => null,
        ]);
        RoleCapability::query()->create([
            'role_code' => $code, 'capability_code' => $capability, 'anchor_type' => 'COMPANY',
            'anchor_mode' => 'FIXED', 'anchor_key' => '0', 'anchor_id' => null, 'field_profile' => 'P1_INTERNAL',
        ]);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  list<array{pair: array{0: string, 1: string}, kind: string}>  $risks
     */
    private function assertPersistedReplacementAudit(User $actor, User $target, array $payload, array $risks): void
    {
        $metadata = $this->persistedSodMetadata((int) $actor->id);
        $this->assertSame((int) $target->id, $metadata['target_user_id']);
        $this->assertSame($payload['reason'], $metadata['reason']);
        $this->assertSame($risks, $metadata['risks']);

        $audit = AuditEvent::query()->where('actor_user_id', $actor->id)
            ->where('action', 'iam.user.role-bindings.replaced')->where('aggregate_id', $target->id)
            ->latest('id')->firstOrFail();
        $this->assertSame(array_column($payload['bindings'], 'role_code'), array_column($audit->after_json['bindings'], 'role_code'));
        $this->assertSame($payload['expected_version'], $audit->metadata_json['expected_version']);
        $this->assertSame($payload['catalog_version'], $audit->metadata_json['catalog_version']);
    }

    /** @return array<string, mixed> */
    private function persistedSodMetadata(int $actorId): array
    {
        $raw = DB::table('auth_events')->where('event_type', 'security.sod_risk_accepted')
            ->where('user_id', $actorId)->value('metadata_json');
        $this->assertIsString($raw);
        $metadata = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);
        $this->assertIsArray($metadata);

        return $metadata;
    }
}
