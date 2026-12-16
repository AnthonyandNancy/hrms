<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Talent\Models\PerformanceCalibration;
use App\Modules\Talent\Models\PerformanceCycle;
use App\Modules\Talent\Models\PerformanceFeedback;
use App\Modules\Talent\Models\PerformanceGoal;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Tests\Fakes\FakeOrganizationScopeDirectory;
use Tests\Fakes\FakePersonEmploymentDirectory;
use Tests\Support\TalentTestCase;

/**
 * Step 6d / BUG-0153: LINE_MANAGER (MANAGED) reads and writes performance
 * goals/feedback/calibrations/reports only for subordinate employments.
 */
final class PerformanceManagerScopeTest extends TalentTestCase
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

    public function test_manager_performance_reads_and_writes_are_scoped_to_subordinates(): void
    {
        $inEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic In Scope Performer']), 'PERF-SCOPE-IN');
        $outEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic Out Scope Performer']), 'PERF-SCOPE-OUT');
        $managerEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic Manager']), 'PERF-SCOPE-MGR');
        $cycle = PerformanceCycle::query()->create([
            'name' => 'Synthetic scoped performance cycle',
            'period_from' => '2026-01-01',
            'period_to' => '2026-12-31',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);

        $goalIn = PerformanceGoal::query()->create([
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $inEmployment->id,
            'title' => 'Synthetic in-scope goal',
            'target_value' => '100',
            'weight' => 40,
            'status' => 'DRAFT',
            'recorded_at' => $this->clock->now(),
        ]);
        PerformanceGoal::query()->create([
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $outEmployment->id,
            'title' => 'Synthetic out-of-scope goal',
            'target_value' => '100',
            'weight' => 60,
            'status' => 'DRAFT',
            'recorded_at' => $this->clock->now(),
        ]);
        $reviewIn = $this->createReview($cycle, (int) $inEmployment->id, selfRating: '4');
        $reviewIn->forceFill(['status' => 'SUBMITTED', 'submitted_at' => $this->clock->now()])->save();
        $reviewOut = $this->createReview($cycle, (int) $outEmployment->id, selfRating: '3');
        $feedbackIn = PerformanceFeedback::query()->create([
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $reviewIn->id,
            'from_employment_id' => (int) $managerEmployment->id,
            'to_employment_id' => (int) $inEmployment->id,
            'feedback_type' => 'MANAGER',
            'rating' => '4',
            'comments' => 'Synthetic in-scope feedback.',
            'anonymous' => false,
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
        ]);
        PerformanceFeedback::query()->create([
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $reviewOut->id,
            'from_employment_id' => (int) $managerEmployment->id,
            'to_employment_id' => (int) $outEmployment->id,
            'feedback_type' => 'MANAGER',
            'rating' => '2',
            'comments' => 'Synthetic out-of-scope feedback.',
            'anonymous' => false,
            'status' => 'RECORDED',
            'recorded_at' => $this->clock->now(),
        ]);
        $calibrationIn = PerformanceCalibration::query()->create([
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $reviewIn->id,
            'previous_rating' => '4',
            'calibrated_rating' => '4.5',
            'reason' => 'Synthetic in-scope calibration.',
            'calibrated_by' => 10,
            'recorded_at' => $this->clock->now(),
        ]);
        PerformanceCalibration::query()->create([
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $reviewOut->id,
            'previous_rating' => '3',
            'calibrated_rating' => '3.5',
            'reason' => 'Synthetic out-of-scope calibration.',
            'calibrated_by' => 10,
            'recorded_at' => $this->clock->now(),
        ]);

        $this->actingManager([(int) $inEmployment->id], [
            'performance.goal.manage',
            'performance.feedback.manage',
            'performance.calibration.manage',
            'performance.report.read',
        ]);

        $goals = $this->getJson('/v1/performance/goals?as_of=2026-11-25')->assertOk();
        $this->assertSame([(int) $goalIn->id], array_column($goals->json('data.items'), 'goal_id'));

        $feedback = $this->getJson('/v1/performance/feedback?as_of=2026-11-25')->assertOk();
        $this->assertSame([(int) $feedbackIn->id], array_column($feedback->json('data.items'), 'feedback_id'));

        $calibrations = $this->getJson('/v1/performance/calibration?as_of=2026-11-25')->assertOk();
        $this->assertSame([(int) $calibrationIn->id], array_column($calibrations->json('data.items'), 'calibration_id'));

        $reports = $this->getJson('/v1/performance/reports?as_of=2026-11-25')->assertOk();
        $this->assertSame(1, $reports->json('data.items.0.review_count'));
        $this->assertSame(1, $reports->json('data.items.0.submitted_reviews'));
        $this->assertSame(1, $reports->json('data.items.0.calibrated_reviews'));
        $this->assertSame(0, $reports->json('data.items.0.draft_reviews'));

        // Out-of-scope writes are rejected as 404 with no business writes.
        $goalCount = PerformanceGoal::query()->count();
        $this->postJson('/v1/performance/goals', [
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $outEmployment->id,
            'title' => 'Out-of-scope goal write',
            'target_value' => '50',
            'weight' => 10,
        ], ['Idempotency-Key' => 'perf-scope-goal-out'])->assertNotFound();
        $this->assertSame($goalCount, PerformanceGoal::query()->count());

        $feedbackCount = PerformanceFeedback::query()->count();
        $this->postJson('/v1/performance/feedback', [
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $reviewOut->id,
            'from_employment_id' => (int) $managerEmployment->id,
            'to_employment_id' => (int) $outEmployment->id,
            'feedback_type' => 'MANAGER',
            'comments' => 'Out-of-scope feedback write',
        ], ['Idempotency-Key' => 'perf-scope-feedback-out'])->assertNotFound();
        $this->assertSame($feedbackCount, PerformanceFeedback::query()->count());

        $calibrationCount = PerformanceCalibration::query()->count();
        $this->postJson("/v1/performance/reviews/{$reviewOut->id}/calibration", [
            'calibrated_rating' => '2.5',
            'reason' => 'Out-of-scope calibration write',
        ], ['Idempotency-Key' => 'perf-scope-calibration-out'])->assertNotFound();
        $this->assertSame($calibrationCount, PerformanceCalibration::query()->count());

        // In-scope writes succeed; the from_employment_id is the manager's own
        // employment outside the subordinate list and must not block feedback.
        $this->postJson('/v1/performance/goals', [
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $inEmployment->id,
            'title' => 'In-scope goal write',
            'target_value' => '80',
            'weight' => 20,
        ], ['Idempotency-Key' => 'perf-scope-goal-in'])->assertCreated();

        $this->postJson('/v1/performance/feedback', [
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $reviewIn->id,
            'from_employment_id' => (int) $managerEmployment->id,
            'to_employment_id' => (int) $inEmployment->id,
            'feedback_type' => 'MANAGER',
            'comments' => 'In-scope feedback write',
        ], ['Idempotency-Key' => 'perf-scope-feedback-in'])->assertCreated();

        $this->postJson("/v1/performance/reviews/{$reviewIn->id}/calibration", [
            'calibrated_rating' => '4.8',
            'reason' => 'In-scope calibration write',
        ], ['Idempotency-Key' => 'perf-scope-calibration-in'])->assertOk();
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
                    'purpose_code' => 'SYNTHETIC_PERFORMANCE_SCOPE',
                ]);
        }

        $this->actAs((int) $user->id, 999, privileged: false);

        return $user;
    }
}
