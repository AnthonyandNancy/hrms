<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\Talent\Models\PerformanceIndicator;
use App\Modules\Talent\Models\PerformanceTemplate;
use App\Modules\Talent\Models\TrainingCourse;
use App\Modules\Talent\Models\TrainingPlan;
use App\Modules\Talent\Models\TrainingProgram;
use Tests\Support\TalentTestCase;

/**
 * Step 7 / BUG-0156: TOCTOU unique conflicts become stable 409 responses
 * instead of an uncaught UniqueConstraintViolationException (500).
 */
final class TalentConcurrencyConflictTest extends TalentTestCase
{
    public function test_indicator_create_returns_201_then_409_and_converts_a_race_to_409(): void
    {
        $payload = [
            'code' => 'CONC-INDICATOR-DUP',
            'name' => 'Synthetic concurrent indicator',
        ];

        $this->postJson('/v1/performance/indicators', $payload, ['Idempotency-Key' => 'conc-ind-1'])
            ->assertCreated();
        $this->postJson('/v1/performance/indicators', $payload, ['Idempotency-Key' => 'conc-ind-2'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'PERFORMANCE_INDICATOR_DUPLICATE');
        $this->assertSame(1, PerformanceIndicator::query()->where('code', 'CONC-INDICATOR-DUP')->count());

        PerformanceIndicator::creating(function (PerformanceIndicator $indicator): void {
            if ($indicator->code !== 'CONC-INDICATOR-RACE') {
                return;
            }

            PerformanceIndicator::withoutEvents(fn () => PerformanceIndicator::query()->create([
                'code' => 'CONC-INDICATOR-RACE',
                'name' => 'Concurrent winner',
                'recorded_at' => $this->clock->now(),
            ]));
        });

        $this->postJson('/v1/performance/indicators', [
            'code' => 'CONC-INDICATOR-RACE',
            'name' => 'Concurrent loser',
        ], ['Idempotency-Key' => 'conc-ind-race'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'PERFORMANCE_INDICATOR_DUPLICATE');

        $this->assertSame(0, PerformanceIndicator::query()->where('code', 'CONC-INDICATOR-RACE')->count());
    }

    public function test_template_publish_version_race_becomes_409_and_rolls_back(): void
    {
        PerformanceTemplate::creating(function (PerformanceTemplate $template): void {
            if ($template->code !== 'CONC-PERF-TEMPLATE') {
                return;
            }

            PerformanceTemplate::withoutEvents(fn () => PerformanceTemplate::query()->create([
                'code' => 'CONC-PERF-TEMPLATE',
                'name' => 'Concurrent template winner',
                'sections_json' => [['key' => 'GOALS', 'weight' => 100]],
                'version' => 1,
                'recorded_at' => $this->clock->now(),
            ]));
        });

        $this->postJson('/v1/performance/templates', [
            'code' => 'CONC-PERF-TEMPLATE',
            'name' => 'Concurrent template loser',
            'sections' => [['key' => 'GOALS', 'weight' => 100]],
        ], ['Idempotency-Key' => 'conc-template-race'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'PERFORMANCE_TEMPLATE_VERSION_CONFLICT');

        $this->assertSame(0, PerformanceTemplate::query()->where('code', 'CONC-PERF-TEMPLATE')->count());
    }

    public function test_training_plan_and_course_unique_races_become_409_and_roll_back(): void
    {
        TrainingPlan::creating(function (TrainingPlan $plan): void {
            if ($plan->code !== 'CONC-TRAINING-PLAN') {
                return;
            }

            TrainingPlan::withoutEvents(fn () => TrainingPlan::query()->create([
                'code' => 'CONC-TRAINING-PLAN',
                'title' => 'Concurrent plan winner',
                'year' => 2026,
                'recorded_at' => $this->clock->now(),
            ]));
        });

        $this->postJson('/v1/training/plans', [
            'code' => 'CONC-TRAINING-PLAN',
            'title' => 'Concurrent plan loser',
            'year' => 2026,
        ], ['Idempotency-Key' => 'conc-plan-race'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'TRAINING_PLAN_DUPLICATE');
        $this->assertSame(0, TrainingPlan::query()->where('code', 'CONC-TRAINING-PLAN')->count());

        TrainingCourse::creating(function (TrainingCourse $course): void {
            if ($course->code !== 'CONC-TRAINING-COURSE') {
                return;
            }

            TrainingCourse::withoutEvents(fn () => TrainingCourse::query()->create([
                'code' => 'CONC-TRAINING-COURSE',
                'title' => 'Concurrent course winner',
                'recorded_at' => $this->clock->now(),
            ]));
        });

        $this->postJson('/v1/training/courses', [
            'code' => 'CONC-TRAINING-COURSE',
            'title' => 'Concurrent course loser',
        ], ['Idempotency-Key' => 'conc-course-race'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'TRAINING_COURSE_DUPLICATE');
        $this->assertSame(0, TrainingCourse::query()->where('code', 'CONC-TRAINING-COURSE')->count());
    }

    public function test_training_program_unique_race_becomes_409_and_rolls_back(): void
    {
        TrainingProgram::creating(function (TrainingProgram $program): void {
            if ($program->code !== 'CONC-TRAINING-PROGRAM') {
                return;
            }

            TrainingProgram::withoutEvents(fn () => TrainingProgram::query()->create([
                'code' => 'CONC-TRAINING-PROGRAM',
                'title' => 'Concurrent programme winner',
                'status' => 'ACTIVE',
                'default_capacity' => 3,
                'recorded_at' => $this->clock->now(),
            ]));
        });

        $this->postJson('/v1/training/programs', [
            'code' => 'CONC-TRAINING-PROGRAM',
            'title' => 'Concurrent programme loser',
            'default_capacity' => 5,
        ], ['Idempotency-Key' => 'conc-program-race'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'TRAINING_PROGRAM_DUPLICATE');
        $this->assertSame(0, TrainingProgram::query()->where('code', 'CONC-TRAINING-PROGRAM')->count());
    }
}
