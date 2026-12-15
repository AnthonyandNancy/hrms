<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Platform\Features\FeatureFlagService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\Route;
use Tests\Feature\Authorization\AuthorizationTestSupport;

final class Step42GovernanceServiceBoundaryTest extends AuthorizationTestSupport
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
    }

    public function test_access_review_uses_existing_company_audit_authority_and_never_changes_bindings(): void
    {
        $actor = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $this->grant($actor, 'iam.audit.read');
        $this->actAs($actor);
        $target = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $oldBinding = $this->grant($target, 'iam.binding.manage');
        $oldBinding->forceFill(['created_at' => $this->clock->now()->subDays(100)])->save();
        $this->grant($target, 'iam.audit.read');
        $expired = $this->grant($target, 'payroll.run.prepare');
        $expired->forceFill(['valid_to' => '2026-11-23 00:00:00'])->save();
        $before = AuthorityBinding::query()->orderBy('id')->get()->toArray();

        $data = $this->getJson('/v1/access-review')->assertOk()->json('data');

        $this->assertSame('2026-11-23T09:00:00Z', $data['generated_at']);
        $this->assertContains((int) $oldBinding->id, array_column($data['unused_high_risk_bindings'], 'binding_id'));
        $this->assertNotContains((int) $expired->id, array_column($data['unused_high_risk_bindings'], 'binding_id'));
        $this->assertContains((int) $target->id, array_column($data['sod_risks'], 'principal_id'));
        $this->assertSame($before, AuthorityBinding::query()->orderBy('id')->get()->toArray());
        $this->assertDatabaseCount('role_capabilities', 0);
        $this->assertDatabaseCount('role_ui_permissions', 0);
    }

    public function test_access_review_denies_an_operator_without_audit_authority(): void
    {
        $actor = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $this->grant($actor, 'iam.user.read');
        $this->actAs($actor);

        $this->getJson('/v1/access-review')->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
    }

    public function test_access_review_retains_its_existing_mfa_and_capability_contract(): void
    {
        $route = Route::getRoutes()->getByName('access-review.show');
        $this->assertNotNull($route);
        $this->assertContains('mfa.enrolled', $route->gatherMiddleware());
        $this->assertContains('capability:iam.audit.read,COMPANY', $route->gatherMiddleware());
    }

    public function test_reference_flags_are_not_silently_bound_to_any_live_domain_route(): void
    {
        foreach (Route::getRoutes()->getRoutes() as $route) {
            foreach ($route->gatherMiddleware() as $middleware) {
                $this->assertStringStartsNotWith('feature:', $middleware, $route->uri());
            }
        }
    }

    public function test_disabled_reference_payroll_flag_does_not_disable_a_capability_authorized_live_read(): void
    {
        $actor = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $this->grant($actor, 'payroll.run.read');
        $this->actAs($actor);
        $flags = app(FeatureFlagService::class);
        $this->assertFalse($flags->enabled('payroll_enabled'));

        $this->getJson('/v1/payroll/items')->assertOk()->assertJsonPath('data.items', []);

        $this->assertDatabaseMissing('audit_events', ['action' => 'feature_flag.blocked']);
    }

    public function test_enabling_reference_flag_does_not_grant_payroll_authority(): void
    {
        $actor = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $this->grant($actor, 'platform.feature.manage');
        $this->actAs($actor);
        app(FeatureFlagService::class)->set('payroll_enabled', true, (int) $actor->id, 'Synthetic Q10 reference flag change.');

        $this->getJson('/v1/payroll/items')->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $this->assertDatabaseMissing('audit_events', ['action' => 'feature_flag.blocked']);
    }

    private function actAs(User $user): void
    {
        $principal = $this->actingAsUser($user, sessionId: 'synthetic-q10-governance');
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
    }

    private function grant(User $user, string $code): AuthorityBinding
    {
        return AuthorityBinding::factory()->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => $code, 'source_type' => 'TEST', 'purpose_code' => 'SYNTHETIC_Q10',
                'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00',
            ]);
    }
}
