<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Modules\IAM\Http\Middleware\AuthenticateSession;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Platform\Features\FeatureFlagService;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\RequestContext;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Tests\Support\AuthenticatesRequests;
use Tests\TestCase;

/**
 * Regression for BUG-0137: an authenticated HTTP request must populate the
 * request-scoped actor so platform audit rows and request logs are attributed
 * to the real user, with the same request_id as the response header. Direct
 * FeatureFlagService audit writes must also persist the request_id column.
 */
final class AuthenticatedAuditActorTest extends TestCase
{
    use AuthenticatesRequests;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['iam.mfa.enabled' => false]);
        $this->app['router']->aliasMiddleware('auth.session', AuthenticateSession::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->withoutMiddleware(ThrottleRequests::class);
        $this->artisan('iam:sync-catalog', ['--reason' => 'Audit actor test baseline'])->assertExitCode(0);
    }

    public function test_authenticated_platform_writes_record_the_real_actor_and_request_id(): void
    {
        $user = $this->adminUser();
        $this->loginAs($user);

        $flagResponse = $this->putJson('/v1/platform/features/export_enabled', [
            'enabled' => true,
            'reason' => 'Synthetic release window for audit actor regression',
        ]);
        $flagResponse->assertOk();
        $flagRequestId = (string) $flagResponse->headers->get('X-Request-Id');

        $dictionaryResponse = $this->postJson('/v1/system/dictionaries', [
            'type' => 'EMPLOYEE_STATUS',
            'code' => 'AUDIT_ACTOR_PROBE',
            'label' => '审计主体探针',
            'sort_order' => 99,
            'active' => true,
        ], ['Idempotency-Key' => 'audit-actor-dict-1']);
        $dictionaryResponse->assertCreated();
        $dictionaryRequestId = (string) $dictionaryResponse->headers->get('X-Request-Id');

        $parameterResponse = $this->putJson('/v1/system/parameters', [
            'key' => 'audit.actor.probe',
            'scope' => 'COMPANY',
            'value' => 7,
            'sensitive' => false,
        ], ['Idempotency-Key' => 'audit-actor-param-1']);
        $parameterResponse->assertOk();
        $parameterRequestId = (string) $parameterResponse->headers->get('X-Request-Id');

        $this->assertNotSame('', $flagRequestId);
        $this->assertNotSame('', $dictionaryRequestId);
        $this->assertNotSame('', $parameterRequestId);

        $flagAudit = AuditEvent::query()->where('action', 'feature_flag.changed')->latest('id')->firstOrFail();
        $this->assertSame((int) $user->id, (int) $flagAudit->actor_user_id);
        $this->assertSame('USER', (string) $flagAudit->actor_type);
        $this->assertSame($flagRequestId, (string) $flagAudit->request_id);

        $dictionaryAudit = AuditEvent::query()->where('action', 'system.dictionary.created')->latest('id')->firstOrFail();
        $this->assertSame((int) $user->id, (int) $dictionaryAudit->actor_user_id);
        $this->assertSame('USER', (string) $dictionaryAudit->actor_type);
        $this->assertSame($dictionaryRequestId, (string) $dictionaryAudit->request_id);

        $parameterAudit = AuditEvent::query()->where('action', 'system.parameter.updated')->latest('id')->firstOrFail();
        $this->assertSame((int) $user->id, (int) $parameterAudit->actor_user_id);
        $this->assertSame('USER', (string) $parameterAudit->actor_type);
        $this->assertSame($parameterRequestId, (string) $parameterAudit->request_id);
    }

    public function test_feature_flag_service_direct_write_persists_request_id_column(): void
    {
        $context = app(RequestContext::class);
        $context->set('01AUDITREQUESTID0000000000');
        $context->setActor(77, null);

        app(FeatureFlagService::class)->set('time_enabled', true, 77, 'Synthetic direct flag change');

        $audit = AuditEvent::query()->where('action', 'feature_flag.changed')->latest('id')->firstOrFail();
        $this->assertSame(77, (int) $audit->actor_user_id);
        $this->assertSame('USER', (string) $audit->actor_type);
        $this->assertSame('01AUDITREQUESTID0000000000', (string) $audit->request_id);
    }

    public function test_unauthenticated_feature_gate_block_stays_system_actor_with_request_id(): void
    {
        // No login: create a route via the real middleware stack is covered
        // elsewhere; directly prove the service preserves SYSTEM attribution.
        app(RequestContext::class)->set('01UNAUTHREQUEST00000000000');

        app(FeatureFlagService::class)->auditBlocked('payroll_enabled', '/v1/test-blocked');

        $audit = AuditEvent::query()->where('action', 'feature_flag.blocked')->latest('id')->firstOrFail();
        $this->assertNull($audit->actor_user_id);
        $this->assertSame('SYSTEM', (string) $audit->actor_type);
        $this->assertSame('01UNAUTHREQUEST00000000000', (string) $audit->request_id);
    }

    public function test_request_id_middleware_clears_a_stale_actor_before_the_next_request(): void
    {
        $context = app(RequestContext::class);
        $context->setActor(999, 888);

        // Public route: RequestId middleware runs but AuthenticateSession does
        // not, so the stale actor from a previous request must not survive.
        $this->getJson('/v1/meta')->assertOk();

        $this->assertNull($context->userId());
        $this->assertNull($context->employmentId());
    }

    public function test_authenticated_request_followed_by_public_request_does_not_leak_actor(): void
    {
        $user = $this->adminUser();
        $this->loginAs($user);

        $this->getJson('/v1/platform/features')->assertOk();
        $this->assertSame((int) $user->id, app(RequestContext::class)->userId());

        $this->getJson('/v1/meta')->assertOk();
        $this->assertNull(app(RequestContext::class)->userId());
    }

    private function adminUser(): User
    {
        $user = User::factory()->create([
            'auth_version' => 1,
            'is_privileged' => true,
            'status' => User::STATUS_ACTIVE,
        ]);

        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(\App\Shared\Authorization\AnchorType::COMPANY, null, \App\Shared\Authorization\FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => '*',
                'purpose_code' => 'TEST_SUPERADMIN',
                'valid_from' => '2025-01-01 00:00:00',
                'valid_to' => '2030-01-01 00:00:00',
            ]);

        return $user->refresh();
    }
}
