<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Models\User;
use App\Modules\People\Models\Person;
use App\Modules\Talent\Models\PerformanceReview;
use App\Modules\Talent\Models\TrainingEnrollment;
use App\Modules\Talent\Models\TrainingProgram;
use App\Modules\Talent\Models\TrainingSession;
use Tests\Support\TalentTestCase;

/**
 * V2.5 M15-M17: employees are managed business objects. Performance and
 * training may reference an employment that has no IAM account, and neither
 * flow may create an account implicitly.
 */
final class V25TalentManagedSubjectTest extends TalentTestCase
{
    public function test_performance_review_targets_an_employee_with_no_account(): void
    {
        $employment = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Talent No Account']),
            'TALENT-NO-ACCOUNT',
        );
        $userCount = User::query()->count();
        $personCount = Person::query()->count();
        $cycle = $this->createPerformanceCycle('Managed subject cycle');

        $this->postJson('/v1/performance/reviews', [
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $employment->id,
            'self_rating' => '85',
            'self_assessment' => 'Synthetic managed employee assessment.',
        ], ['Idempotency-Key' => 'v25-performance-no-account'])
            ->assertCreated()
            ->assertJsonPath('data.employment_id', (int) $employment->id);

        $this->assertDatabaseHas('performance_reviews', [
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $employment->id,
        ]);
        $this->assertSame($userCount, User::query()->count(), 'Performance must never create an IAM account.');
        $this->assertSame($personCount, Person::query()->count());
    }

    public function test_training_enrollment_targets_an_employee_with_no_account(): void
    {
        $employment = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Training No Account']),
            'TRAIN-NO-ACCOUNT',
        );
        $userCount = User::query()->count();
        $program = TrainingProgram::query()->create([
            'code' => 'V25-NO-ACCOUNT',
            'title' => 'Synthetic managed training',
            'status' => 'ACTIVE',
            'default_capacity' => 2,
            'recorded_at' => $this->clock->now(),
        ]);
        $session = TrainingSession::query()->create([
            'program_id' => (int) $program->id,
            'starts_on' => '2026-12-10',
            'ends_on' => '2026-12-10',
            'starts_at' => '2026-12-10T09:00:00Z',
            'ends_at' => '2026-12-10T17:00:00Z',
            'capacity' => 2,
            'status' => 'SCHEDULED',
            'recorded_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/training/enrollments', [
            'session_id' => (int) $session->id,
            'employment_id' => (int) $employment->id,
        ], ['Idempotency-Key' => 'v25-training-no-account'])
            ->assertCreated()
            ->assertJsonPath('data.employment_id', (int) $employment->id);

        $this->assertDatabaseHas('training_enrollments', [
            'session_id' => (int) $session->id,
            'employment_id' => (int) $employment->id,
        ]);
        $this->assertSame($userCount, User::query()->count(), 'Training must never create an IAM account.');
    }

    public function test_unpublished_performance_result_never_reaches_payroll_bonus_mapping(): void
    {
        $employment = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Unpublished Performer']),
            'PERF-UNPUBLISHED',
        );
        $cycle = $this->createPerformanceCycle('Unpublished bonus cycle');
        $review = PerformanceReview::query()->create([
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $employment->id,
            'manager_employment_id' => null,
            'status' => 'DRAFT',
            'self_rating' => '90',
            'manager_rating' => '92',
            'recorded_at' => $this->clock->now(),
        ]);

        $this->assertDatabaseCount('performance_result_snapshots', 0);
        $this->assertDatabaseCount('performance_bonus_mappings', 0);
        $this->assertSame('DRAFT', (string) PerformanceReview::query()->findOrFail($review->id)->status);
    }

    public function test_training_completion_is_rejected_for_a_cancelled_enrollment_without_creating_a_result(): void
    {
        $employment = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Cancelled Trainee']),
            'TRAIN-CANCELLED',
        );
        $program = TrainingProgram::query()->create([
            'code' => 'V25-CANCELLED',
            'title' => 'Synthetic cancelled training',
            'status' => 'ACTIVE',
            'default_capacity' => 2,
            'recorded_at' => $this->clock->now(),
        ]);
        $session = TrainingSession::query()->create([
            'program_id' => (int) $program->id,
            'starts_on' => '2026-12-11',
            'ends_on' => '2026-12-11',
            'starts_at' => '2026-12-11T09:00:00Z',
            'ends_at' => '2026-12-11T17:00:00Z',
            'capacity' => 2,
            'status' => 'SCHEDULED',
            'recorded_at' => $this->clock->now(),
        ]);
        $enrollment = TrainingEnrollment::query()->create([
            'session_id' => (int) $session->id,
            'employment_id' => (int) $employment->id,
            'status' => 'CANCELLED',
            'recorded_at' => $this->clock->now(),
        ]);

        $this->postJson('/v1/training/enrollments/'.(int) $enrollment->id.'/complete', [
            'attended' => true,
            'completion_result' => 'PASS',
        ], ['Idempotency-Key' => 'v25-training-cancelled-complete'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'TRAINING_ENROLLMENT_NOT_ACTIVE');

        $this->assertSame('CANCELLED', (string) TrainingEnrollment::query()->findOrFail($enrollment->id)->status);
        $this->assertNull(TrainingEnrollment::query()->findOrFail($enrollment->id)->completed_at);
    }

    public function test_training_history_remains_readable_for_employee_without_account(): void
    {
        $employment = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Training History']),
            'TRAIN-HISTORY',
        );
        $session = $this->seedTrainingSession(2, (int) $employment->id);

        $this->getJson('/v1/training/records?employment_id='.(int) $employment->id)
            ->assertOk()
            ->assertJsonPath('data.items.0.employment_id', (int) $employment->id)
            ->assertJsonPath('data.items.0.session_id', (int) $session->id);

        $this->assertDatabaseHas('training_enrollments', [
            'employment_id' => (int) $employment->id,
            'status' => 'COMPLETED',
        ]);
        $this->assertDatabaseMissing('users', ['email' => 'synthetic-no-account@example.test']);
    }
}
