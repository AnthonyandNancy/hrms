<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Talent\Models\TrainingCheckin;
use App\Modules\Talent\Models\TrainingCourse;
use App\Modules\Talent\Models\TrainingEnrollment;
use App\Modules\Talent\Models\TrainingFeedback;
use App\Modules\Talent\Models\TrainingPlan;
use App\Modules\Talent\Models\TrainingProgram;
use App\Modules\Talent\Models\TrainingSession;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Tests\Fakes\FakeOrganizationScopeDirectory;
use Tests\Fakes\FakePersonEmploymentDirectory;
use Tests\Support\TalentTestCase;

/**
 * Step 6c / BUG-0152: a LINE_MANAGER (MANAGED) can read/export/write training
 * feedback, records and reports only for their subordinate employments.
 */
final class TrainingManagerScopeTest extends TalentTestCase
{
    private FakePersonEmploymentDirectory $people;

    protected function setUp(): void
    {
        parent::setUp();

        $this->people = new FakePersonEmploymentDirectory;
        $organization = new FakeOrganizationScopeDirectory;
        $this->app->instance(\App\Shared\Authorization\Contracts\PersonEmploymentDirectory::class, $this->people);
        $this->app->instance(\App\Shared\Authorization\Contracts\OrganizationScopeDirectory::class, $organization);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
    }

    public function test_manager_feedback_records_export_and_reports_are_scoped_to_subordinates(): void
    {
        $inEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic In Scope Trainee']), 'TRAIN-SCOPE-201');
        $outEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic Out Scope Trainee']), 'TRAIN-SCOPE-301');
        $data = $this->seedScopedTrainingData((int) $inEmployment->id, (int) $outEmployment->id);
        $manager = $this->actingManager([(int) $inEmployment->id], [
            'training.feedback.manage',
            'training.record.read',
            'training.report.read',
        ]);

        $feedback = $this->getJson('/v1/training/feedback')->assertOk();
        $feedbackEmploymentIds = array_column($feedback->json('data.items'), 'employment_id');
        $this->assertSame([(int) $inEmployment->id], array_values(array_unique($feedbackEmploymentIds)));
        $this->getJson('/v1/training/feedback?enrollment_id='.$data['enrollment_out'])->assertNotFound();

        $before = TrainingFeedback::query()->count();
        $this->postJson('/v1/training/feedback', [
            'enrollment_id' => $data['enrollment_out'],
            'rating' => 5,
            'comments' => 'Out-of-scope feedback must be rejected.',
        ], ['Idempotency-Key' => 'training-scope-feedback-out'])->assertNotFound();
        $this->assertSame($before, TrainingFeedback::query()->count());

        $this->postJson('/v1/training/feedback', [
            'enrollment_id' => $data['enrollment_in'],
            'rating' => 5,
            'comments' => 'In-scope feedback must be accepted.',
        ], ['Idempotency-Key' => 'training-scope-feedback-in'])->assertCreated();

        $records = $this->getJson('/v1/training/records')->assertOk();
        $recordEmploymentIds = array_column($records->json('data.items'), 'employment_id');
        $this->assertSame([(int) $inEmployment->id], array_values(array_unique($recordEmploymentIds)));
        $this->getJson('/v1/training/records?employment_id='.$outEmployment->id)->assertNotFound();

        $export = $this->getJson('/v1/training/records/export?fields[]=employment_id&fields[]=study_minutes')->assertOk();
        $exportEmploymentIds = array_column($export->json('data.items'), 'employment_id');
        $this->assertSame([(int) $inEmployment->id], array_values(array_unique($exportEmploymentIds)));

        $reports = $this->getJson('/v1/training/reports')->assertOk();
        $planIds = array_column($reports->json('data.items'), 'plan_id');
        $this->assertSame([$data['plan_in']], $planIds);
        $this->assertSame(1, $reports->json('data.items.0.enrolled_count'));
        $this->assertSame(1, $reports->json('data.items.0.completed_count'));
        $this->assertSame(60, $reports->json('data.items.0.study_minutes_total'));
        $this->assertSame(2, $reports->json('data.items.0.feedback_count'));

        $legacy = $this->getJson('/v1/training/report')->assertOk();
        $legacyEmploymentIds = array_column($legacy->json('data.items'), 'employment_id');
        $this->assertSame([(int) $inEmployment->id], array_values(array_unique($legacyEmploymentIds)));
    }

    /**
     * @param  list<int>  $subordinateEmploymentIds
     * @param  list<string>  $capabilities
     */
    private function actingManager(array $subordinateEmploymentIds, array $capabilities): User
    {
        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $this->people->managedByUser[(int) $user->id] = $subordinateEmploymentIds;
        $this->people->employmentByUser[(int) $user->id] = [999];

        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $user->id, 1)
                ->anchor(AnchorType::MANAGED, null, FieldProfile::P1_INTERNAL)
                ->create([
                    'capability_code' => $capability,
                    'valid_from' => '2026-01-01 00:00:00',
                    'valid_to' => '2027-01-01 00:00:00',
                    'source_type' => 'TEST',
                    'purpose_code' => 'SYNTHETIC_TRAINING_SCOPE',
                ]);
        }

        $this->actAs((int) $user->id, 999, privileged: false);

        return $user;
    }

    /**
     * @return array{plan_in: int, plan_out: int, enrollment_in: int, enrollment_out: int}
     */
    private function seedScopedTrainingData(int $inEmploymentId, int $outEmploymentId): array
    {
        $program = TrainingProgram::query()->create([
            'code' => 'TRAIN-SCOPE-PROGRAM',
            'title' => 'Synthetic scoped programme',
            'status' => 'ACTIVE',
            'default_capacity' => 10,
            'recorded_at' => $this->clock->now(),
        ]);
        $planIn = TrainingPlan::query()->create([
            'code' => 'TRAIN-PLAN-IN',
            'title' => 'Synthetic in-scope plan',
            'year' => 2026,
            'budget_cents' => 100000,
            'currency' => 'CNY',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);
        $planOut = TrainingPlan::query()->create([
            'code' => 'TRAIN-PLAN-OUT',
            'title' => 'Synthetic out-of-scope plan',
            'year' => 2026,
            'budget_cents' => 200000,
            'currency' => 'CNY',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);
        $courseIn = TrainingCourse::query()->create([
            'plan_id' => (int) $planIn->id,
            'code' => 'TRAIN-COURSE-IN',
            'title' => 'Synthetic in-scope course',
            'delivery_mode' => 'ONSITE',
            'duration_minutes' => 120,
            'cost_cents' => 10000,
            'currency' => 'CNY',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);
        $courseOut = TrainingCourse::query()->create([
            'plan_id' => (int) $planOut->id,
            'code' => 'TRAIN-COURSE-OUT',
            'title' => 'Synthetic out-of-scope course',
            'delivery_mode' => 'ONLINE',
            'duration_minutes' => 240,
            'cost_cents' => 20000,
            'currency' => 'CNY',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);
        $sessionIn = TrainingSession::query()->create([
            'program_id' => (int) $program->id,
            'plan_id' => (int) $planIn->id,
            'course_id' => (int) $courseIn->id,
            'starts_on' => '2026-11-20',
            'ends_on' => '2026-11-20',
            'starts_at' => '2026-11-20T09:00:00Z',
            'ends_at' => '2026-11-20T11:00:00Z',
            'capacity' => 5,
            'location' => 'Synthetic room A',
            'status' => 'SCHEDULED',
            'recorded_at' => $this->clock->now(),
        ]);
        $sessionOut = TrainingSession::query()->create([
            'program_id' => (int) $program->id,
            'plan_id' => (int) $planOut->id,
            'course_id' => (int) $courseOut->id,
            'starts_on' => '2026-11-21',
            'ends_on' => '2026-11-21',
            'starts_at' => '2026-11-21T09:00:00Z',
            'ends_at' => '2026-11-21T13:00:00Z',
            'capacity' => 5,
            'location' => 'Synthetic room B',
            'status' => 'SCHEDULED',
            'recorded_at' => $this->clock->now(),
        ]);
        $enrollmentIn = TrainingEnrollment::query()->create([
            'session_id' => (int) $sessionIn->id,
            'employment_id' => $inEmploymentId,
            'status' => 'COMPLETED',
            'attended' => true,
            'completion_result' => 'PASS',
            'score' => 90,
            'completed_at' => $this->clock->now(),
            'recorded_at' => $this->clock->now(),
        ]);
        $enrollmentOut = TrainingEnrollment::query()->create([
            'session_id' => (int) $sessionOut->id,
            'employment_id' => $outEmploymentId,
            'status' => 'COMPLETED',
            'attended' => true,
            'completion_result' => 'PASS',
            'score' => 80,
            'completed_at' => $this->clock->now(),
            'recorded_at' => $this->clock->now(),
        ]);
        TrainingCheckin::query()->create([
            'session_id' => (int) $sessionIn->id,
            'employment_id' => $inEmploymentId,
            'checked_in_at' => '2026-11-20T09:00:00Z',
            'checked_out_at' => '2026-11-20T10:00:00Z',
            'recorded_by' => 1,
            'recorded_at' => $this->clock->now(),
        ]);
        TrainingCheckin::query()->create([
            'session_id' => (int) $sessionOut->id,
            'employment_id' => $outEmploymentId,
            'checked_in_at' => '2026-11-21T09:00:00Z',
            'checked_out_at' => '2026-11-21T11:00:00Z',
            'recorded_by' => 1,
            'recorded_at' => $this->clock->now(),
        ]);
        TrainingFeedback::query()->create([
            'enrollment_id' => (int) $enrollmentIn->id,
            'session_id' => (int) $sessionIn->id,
            'employment_id' => $inEmploymentId,
            'rating' => 4,
            'comments' => 'Synthetic in-scope feedback.',
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
        ]);
        TrainingFeedback::query()->create([
            'enrollment_id' => (int) $enrollmentOut->id,
            'session_id' => (int) $sessionOut->id,
            'employment_id' => $outEmploymentId,
            'rating' => 2,
            'comments' => 'Synthetic out-of-scope feedback.',
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
        ]);

        return [
            'plan_in' => (int) $planIn->id,
            'plan_out' => (int) $planOut->id,
            'enrollment_in' => (int) $enrollmentIn->id,
            'enrollment_out' => (int) $enrollmentOut->id,
        ];
    }
}
