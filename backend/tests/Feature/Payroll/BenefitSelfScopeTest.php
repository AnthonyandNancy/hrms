<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Payroll\Models\BenefitEnrollment;
use App\Modules\Payroll\Models\BenefitPlan;
use App\Modules\Payroll\Models\BenefitTransaction;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\People\Models\Person;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * BUG-0115 regression: a SELF-scoped benefit.read binding must constrain
 * enrollment/transaction rows to the principal's own employment. The test uses
 * the production CapabilityAuthorizer and RequireCapability middleware, not a
 * permissive test double.
 */
final class BenefitSelfScopeTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();

        $this->clock = new FrozenClock('2026-11-23T09:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        config()->set('hrms.default_timezone', 'Asia/Shanghai');

        $this->artisan('iam:sync-catalog', ['--reason' => 'benefit self scope regression'])
            ->assertSuccessful();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
    }

    public function test_self_scoped_benefit_reads_only_return_the_principals_own_rows(): void
    {
        [$self, $other] = $this->employments();
        $user = User::factory()->create(['auth_version' => 1, 'status' => User::STATUS_ACTIVE]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::SELF, null, FieldProfile::P3_RESTRICTED)
            ->create([
                'capability_code' => 'benefit.read',
                'purpose_code' => 'TEST_SELF_BENEFIT_READ',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        $plan = BenefitPlan::query()->create([
            'code' => 'SELF_SCOPE_PLAN',
            'name' => 'Synthetic self scope plan',
            'employer_rate' => '0.100000',
            'employee_rate' => '0.050000',
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => $this->clock->now(),
        ]);
        $otherEnrollment = $this->enrollment($other->id, (int) $plan->id, 900_000);
        $this->transaction($other->id, (int) $otherEnrollment->id, 2026, '2026-01');
        $selfEnrollment = $this->enrollment($self->id, (int) $plan->id, 800_000);
        $this->transaction($self->id, (int) $selfEnrollment->id, 2026, '2026-01');

        EmploymentUserLink::query()->create([
            'user_id' => (int) $user->id,
            'employment_id' => (int) $self->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
            'link_purpose' => EmploymentUserLink::PURPOSE_IDENTITY,
        ]);

        $principal = new AuthenticatedPrincipal(
            userId: (int) $user->id,
            employmentId: (int) $self->id,
            authVersion: 1,
            privileged: false,
            mfa: true,
            sessionId: 'benefit-self-session',
        );
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(AuthenticationContext::class)->set($principal);

        $this->getJson('/v1/benefits/enrollments')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.employment_id', (int) $self->id);
        $this->getJson('/v1/benefits/transactions')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.employment_id', (int) $self->id);
        $this->getJson('/v1/benefits/enrollments?employment_id='.(int) $other->id)
            ->assertOk()
            ->assertJsonPath('data.total', 0);
        $this->getJson('/v1/benefits/transactions?employment_id='.(int) $other->id)
            ->assertOk()
            ->assertJsonPath('data.total', 0);
    }

    /** @return array{0:Employment,1:Employment} */
    private function employments(): array
    {
        $self = $this->employment('BEN-SELF');
        $other = $this->employment('BEN-OTHER');

        return [$self, $other];
    }

    private function employment(string $employeeNo): Employment
    {
        $person = Person::query()->create([
            'legal_name' => 'Synthetic '.$employeeNo,
            'birth_date' => '1990-01-01',
            'created_at' => $this->clock->now(),
            'updated_at' => $this->clock->now(),
        ]);

        return Employment::query()->create([
            'person_id' => (int) $person->id,
            'employee_no' => $employeeNo,
            'employment_type' => 'FULL_TIME',
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'hire_date' => '2026-01-01',
            'seniority_start_date' => '2026-01-01',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
    }

    private function enrollment(int $employmentId, int $planId, int $baseCents): BenefitEnrollment
    {
        return BenefitEnrollment::query()->create([
            'employment_id' => $employmentId,
            'plan_id' => $planId,
            'base_amount_cents' => $baseCents,
            'effective_from' => '2026-01-01',
            'effective_to' => null,
            'version' => 1,
            'created_by' => 1,
            'created_at' => $this->clock->now(),
        ]);
    }

    private function transaction(int $employmentId, int $enrollmentId, int $year, string $period): BenefitTransaction
    {
        return BenefitTransaction::query()->create([
            'employment_id' => $employmentId,
            'enrollment_id' => $enrollmentId,
            'period' => $period,
            'base_amount_cents' => 800_000,
            'employee_amount_cents' => 40_000,
            'employer_amount_cents' => 80_000,
            'total_amount_cents' => 120_000,
            'entry_type' => 'RECORD',
            'status' => 'POSTED',
            'created_by' => 1,
            'created_at' => $this->clock->now(),
        ]);
    }
}
