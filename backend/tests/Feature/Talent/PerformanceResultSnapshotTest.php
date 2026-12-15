<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\People\Models\Employment;
use App\Modules\Talent\Models\PerformanceAppeal;
use App\Modules\Talent\Models\PerformanceResultSnapshot;
use App\Modules\Talent\Models\PerformanceReview;
use App\Modules\Talent\Services\PerformanceBonusMappingService;
use App\Modules\Talent\Services\PerformanceService;
use App\Modules\Workflow\Contracts\WorkflowCaseGateway;
use App\Modules\Workflow\Enums\EffectStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Modules\Workflow\Models\Effect;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Modules\Workflow\Services\EffectExecutor;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldSet;
use App\Shared\Authorization\ResourceRef;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Schema;
use Tests\Support\TalentTestCase;

/**
 * M15 publication ledger and appeal gate. These tests describe the HTTP
 * contract; helper rows only carry synthetic evidence.
 */
final class PerformanceResultSnapshotTest extends TalentTestCase
{
    public function test_publication_requires_an_explicit_rating_instead_of_converting_null_to_zero(): void
    {
        foreach ([null, '', '   '] as $index => $rating) {
            $cycle = $this->createPerformanceCycle('Synthetic unscored cycle '.$index);
            $review = $this->createReview($cycle, 1);
            $review->forceFill([
                'self_rating' => $rating,
                'manager_rating' => null,
                'calibrated_rating' => null,
                'status' => 'SUBMITTED',
                'submitted_at' => $this->clock->now(),
            ])->save();

            $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
                'Idempotency-Key' => 'explicit-rating-'.$index,
            ])->assertConflict()->assertJsonPath('data.reason', 'PERFORMANCE_RATING_REQUIRED');

            $this->assertSame('ACTIVE', $cycle->refresh()->status);
            $this->assertNull($cycle->published_at);
            $this->assertSame('SUBMITTED', $review->refresh()->status);
            $this->assertSame(0, PerformanceResultSnapshot::query()->where('cycle_id', $cycle->id)->count());
        }
    }

    public function test_explicit_zero_is_published_and_the_result_projection_keeps_explicit_scoring_fields(): void
    {
        $cycle = $this->createPerformanceCycle();
        $review = $this->createReview($cycle, 1, selfRating: '4');
        $review->forceFill([
            'manager_rating' => '0',
            'calibrated_rating' => null,
            'status' => 'SUBMITTED',
            'submitted_at' => $this->clock->now(),
        ])->save();

        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'explicit-zero-publish',
        ])->assertOk()
            ->assertJsonPath('data.results.0.final_rating', '0')
            ->assertJsonPath('data.results.0.grade', '0')
            ->assertJsonPath('data.results.0.score_scaled', null);

        $snapshot = PerformanceResultSnapshot::query()->where('review_id', $review->id)->firstOrFail();
        $revision = (string) $snapshot->source_revision;
        $this->assertNotSame('', $revision);
        $this->assertSame('0', $snapshot->grade);
        $this->assertNull($snapshot->score_scaled, 'No numeric scoring scale may be invented from a rating string.');

        $result = $this->getJson('/v1/performance/results?as_of=2026-11-27')->assertOk();
        $result->assertJsonPath('data.items.0.final_rating', '0')
            ->assertJsonPath('data.items.0.grade', '0')
            ->assertJsonPath('data.items.0.score_scaled', null)
            ->assertJsonPath('data.items.0.source_revision', $revision);
        $this->assertArrayHasKey('score_scaled', $result->json('data.items.0'));
    }

    public function test_blank_higher_priority_ratings_do_not_override_an_explicit_zero(): void
    {
        foreach ([['4', '0', ''], ['0', '   ', null]] as $index => [$selfRating, $managerRating, $calibratedRating]) {
            $cycle = $this->createPerformanceCycle('Synthetic zero with blank evidence '.$index);
            $review = $this->createReview($cycle, 1, selfRating: $selfRating);
            $review->forceFill([
                'manager_rating' => $managerRating,
                'calibrated_rating' => $calibratedRating,
                'status' => 'SUBMITTED',
                'submitted_at' => $this->clock->now(),
            ])->save();
            $reviewBefore = $review->refresh()->getRawOriginal();

            $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
                'Idempotency-Key' => 'zero-with-blank-'.$index,
            ])->assertOk()
                ->assertJsonPath('data.results.0.final_rating', '0')
                ->assertJsonPath('data.results.0.grade', '0')
                ->assertJsonPath('data.results.0.score_scaled', null);

            $this->assertSame($reviewBefore, $review->refresh()->getRawOriginal());
            $snapshot = PerformanceResultSnapshot::query()->where('review_id', $review->id)->firstOrFail();
            $this->assertSame($managerRating, $snapshot->manager_rating);
            $this->assertSame($calibratedRating, $snapshot->calibrated_rating);
        }
    }

    public function test_an_unrated_review_blocks_the_entire_cycle_without_a_partial_snapshot(): void
    {
        $cycle = $this->createPerformanceCycle();
        $zero = $this->createReview($cycle, 1, selfRating: '0');
        $unrated = $this->createReview($cycle, 2);
        $unrated->forceFill(['self_rating' => null, 'manager_rating' => null, 'calibrated_rating' => null])->save();
        PerformanceReview::query()->where('cycle_id', $cycle->id)->update([
            'status' => 'SUBMITTED',
            'submitted_at' => $this->clock->now(),
        ]);

        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'mixed-zero-unrated-publish',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'PERFORMANCE_RATING_REQUIRED')
            ->assertJsonPath('data.unrated_reviews', 1);

        $this->assertSame('ACTIVE', $cycle->refresh()->status);
        $this->assertNull($cycle->published_at);
        $this->assertSame('0', $zero->refresh()->self_rating);
        $this->assertNull($unrated->refresh()->self_rating);
        $this->assertSame(0, PerformanceResultSnapshot::query()->where('cycle_id', $cycle->id)->count());
    }

    public function test_appeal_approval_closes_the_domain_without_rewriting_ratings_snapshots_or_bonus(): void
    {
        [$review, $snapshot, $appeal] = $this->publishedAppeal('approve');
        $snapshotBefore = $snapshot->getRawOriginal();
        $ratingBefore = $review->only(['self_rating', 'manager_rating', 'calibrated_rating', 'goals_text']);
        $bonus = app(PerformanceBonusMappingService::class)->createDraft(10, (int) $snapshot->id, 'MANUAL_ZERO_GRADE_BONUS', '2026-12', 123_456);
        app(PerformanceBonusMappingService::class)->approve(20, (int) $bonus->id);
        $bonusBefore = $bonus->refresh()->getRawOriginal();

        $this->approveCase((int) $appeal->case_id, 'appeal-approved')->assertOk()
            ->assertJsonPath('data.application_status', 'APPROVED')
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertSame('APPROVED', $appeal->refresh()->status);
        $this->assertSame('SUBMITTED', $review->refresh()->status);
        $this->assertSame($ratingBefore, $review->only(array_keys($ratingBefore)));
        $this->assertSame($snapshotBefore, $snapshot->refresh()->getRawOriginal());
        $this->assertSame($bonusBefore, $bonus->refresh()->getRawOriginal());
        $this->assertSame(1, PerformanceResultSnapshot::query()->where('review_id', $review->id)->count());

        $effect = Effect::query()->where('case_id', $appeal->case_id)->firstOrFail();
        $this->assertSame('talent.performance_appeal.close', $effect->effect_type);
        $this->assertSame(1, $effect->attempts);
        app(EffectExecutor::class)->apply((int) $effect->id);
        $this->assertSame(1, $effect->refresh()->attempts, 'APPLIED effects must not be replayed.');
        $this->assertSame($snapshotBefore, $snapshot->refresh()->getRawOriginal());
        $this->assertSame($bonusBefore, $bonus->refresh()->getRawOriginal());

        $this->postJson("/v1/performance/reviews/{$review->id}/calibration", [
            'calibrated_rating' => '5',
            'reason' => 'An approved appeal must not reopen the publication.',
        ], ['Idempotency-Key' => 'appeal-no-old-rescore'])->assertConflict()
            ->assertJsonPath('data.reason', 'CYCLE_PUBLISHED');
    }

    public function test_appeal_rejection_closes_the_domain_and_keeps_the_published_result(): void
    {
        [$review, $snapshot, $appeal] = $this->publishedAppeal('reject');
        $snapshotBefore = $snapshot->getRawOriginal();
        $this->actAs(20, privileged: false);
        $this->bindWorkflowPrincipal(20);

        $this->postJson("/v1/cases/{$appeal->case_id}/decisions", [
            'action' => 'REJECT',
            'comment' => 'Synthetic rejection keeps the published rating.',
        ], ['Idempotency-Key' => 'appeal-rejected'])->assertOk()
            ->assertJsonPath('data.application_status', 'REJECTED')
            ->assertJsonPath('data.effect_status', 'APPLIED');

        $this->assertSame('REJECTED', $appeal->refresh()->status);
        $this->assertSame('SUBMITTED', $review->refresh()->status);
        $this->assertSame('0', $review->manager_rating);
        $this->assertSame($snapshotBefore, $snapshot->refresh()->getRawOriginal());
        $this->assertNotNull(CaseModel::query()->findOrFail((int) $appeal->case_id)->closed_at);
    }

    public function test_new_appeal_template_is_forward_only_and_an_applied_legacy_noop_is_not_repaired(): void
    {
        $gateway = app(WorkflowCaseGateway::class);
        $legacyId = $gateway->ensureTemplate('talent.performance_appeal', 'Synthetic legacy appeal', [
            'nodes' => [
                ['key' => 'start', 'type' => 'START', 'sequence' => 1],
                ['key' => 'hr_review', 'type' => 'APPROVAL', 'sequence' => 2, 'assignee_rule' => ['type' => 'ROLE', 'role_code' => 'HR_ADMIN'], 'required_count' => 1],
                ['key' => 'end', 'type' => 'END', 'sequence' => 3],
            ],
            'effects' => [['type' => 'workflow.noop', 'execution' => 'LOCAL', 'aggregate_type' => 'case', 'aggregate_id_field' => 'case_id']],
        ]);
        $legacyTemplate = WorkflowTemplate::query()->findOrFail($legacyId);
        $templateBefore = $legacyTemplate->getRawOriginal();
        $legacyCase = $gateway->createCase(10, 'PERFORMANCE_APPEAL', 'performance_review', 999, 'Synthetic old appeal', ['review_id' => 999], 'talent.performance_appeal', '2026-11-23', true);
        $caseBefore = CaseModel::query()->findOrFail($legacyCase->id)->template_snapshot_json;
        $legacyEffect = Effect::query()->create([
            'case_id' => $legacyCase->id,
            'effect_type' => 'workflow.noop',
            'aggregate_type' => 'case',
            'aggregate_id' => (string) $legacyCase->id,
            'effect_seq' => 1,
            'status' => EffectStatus::APPLIED,
            'attempts' => 1,
            'applied_at' => $this->clock->now(),
            'payload_json' => ['case_payload' => ['review_id' => 999]],
        ]);

        [, , $appeal] = $this->publishedAppeal('forward');
        $newCase = CaseModel::query()->findOrFail((int) $appeal->case_id);
        $newTemplate = WorkflowTemplate::query()->findOrFail((int) $newCase->template_id);
        $this->assertSame('talent.performance_appeal.close', $newCase->template_snapshot_json['effects'][0]['type']);
        $this->assertSame('talent.performance_appeal.close', $newCase->template_snapshot_json['effects'][0]['outcome_effect_type']);
        $this->assertGreaterThan($legacyTemplate->version, $newTemplate->version);
        $this->assertSame($templateBefore, $legacyTemplate->refresh()->getRawOriginal());
        $this->assertSame($caseBefore, CaseModel::query()->findOrFail($legacyCase->id)->template_snapshot_json);

        $versionCount = WorkflowTemplate::query()->where('code', 'talent.performance_appeal')->count();
        app(PerformanceService::class)->ensureAppealTemplate();
        $this->assertSame($versionCount, WorkflowTemplate::query()->where('code', 'talent.performance_appeal')->count());
        $this->assertSame($newTemplate->id, $gateway->ensureTemplate('talent.performance_appeal', 'Ignored legacy ensure', []));

        app(EffectExecutor::class)->apply((int) $legacyEffect->id);
        $this->assertSame('workflow.noop', $legacyEffect->refresh()->effect_type);
        $this->assertSame(1, $legacyEffect->attempts);
        $this->assertSame(EffectStatus::APPLIED, $legacyEffect->status);
    }

    /** @return array{PerformanceReview, PerformanceResultSnapshot, PerformanceAppeal} */
    private function publishedAppeal(string $suffix): array
    {
        $cycle = $this->createPerformanceCycle('Synthetic appeal '.$suffix);
        $review = $this->createReview($cycle, 1, selfRating: '4');
        $review->forceFill(['status' => 'SUBMITTED', 'manager_rating' => '0', 'submitted_at' => $this->clock->now()])->save();
        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], ['Idempotency-Key' => 'appeal-publish-'.$suffix])->assertOk();
        $snapshot = PerformanceResultSnapshot::query()->where('review_id', $review->id)->firstOrFail();
        $response = $this->postJson("/v1/performance/reviews/{$review->id}/appeals", [
            'reason' => 'Synthetic appeal review of the explicit zero rating.',
        ], ['Idempotency-Key' => 'appeal-create-'.$suffix])->assertCreated();

        return [$review->refresh(), $snapshot, PerformanceAppeal::query()->findOrFail((int) $response->json('data.appeal_id'))];
    }

    public function test_snapshot_table_has_append_only_shape_and_cycle_columns(): void
    {
        $this->assertTrue(Schema::hasTable('performance_result_snapshots'));
        $this->assertTrue(Schema::hasColumns('performance_result_snapshots', [
            'cycle_id',
            'review_id',
            'employment_id',
            'self_rating',
            'manager_rating',
            'calibrated_rating',
            'final_rating',
            'published_at',
            'published_by',
        ]));
        $this->assertTrue(Schema::hasColumns('performance_cycles', ['published_at', 'published_by']));

        $indexes = collect(Schema::getIndexes('performance_result_snapshots'))
            ->keyBy('name');
        $unique = $indexes->get('performance_result_snapshot_unique');
        $this->assertNotNull($unique);
        $this->assertTrue((bool) ($unique['unique'] ?? false));
    }

    public function test_snapshot_model_rejects_update_and_delete(): void
    {
        $cycle = $this->createPerformanceCycle();
        $review = $this->createReview($cycle, 1, selfRating: '4');
        $snapshot = PerformanceResultSnapshot::query()->create([
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $review->id,
            'employment_id' => (int) $review->employment_id,
            'self_rating' => '4',
            'manager_rating' => '4.5',
            'calibrated_rating' => null,
            'final_rating' => '4.5',
            'published_at' => $this->clock->now(),
            'published_by' => 10,
        ]);

        try {
            $snapshot->forceFill(['final_rating' => '1'])->save();
            $this->fail('Snapshot updates must be rejected.');
        } catch (\DomainException $exception) {
            $this->assertSame('Performance result snapshots are append-only.', $exception->getMessage());
        }

        try {
            $snapshot->delete();
            $this->fail('Snapshot deletes must be rejected.');
        } catch (\DomainException $exception) {
            $this->assertSame('Performance result snapshots are append-only.', $exception->getMessage());
        }

        $this->assertDatabaseHas('performance_result_snapshots', [
            'id' => (int) $snapshot->id,
            'final_rating' => '4.5',
        ]);
    }

    public function test_publish_writes_one_snapshot_per_submitted_review_and_replays(): void
    {
        $cycle = $this->createPerformanceCycle();
        $first = $this->createReview($cycle, 1, selfRating: '4');
        $second = $this->createReview($cycle, 2, selfRating: '3');
        PerformanceReview::query()->where('cycle_id', $cycle->id)->update([
            'status' => 'SUBMITTED',
            'manager_rating' => '4.5',
            'submitted_at' => $this->clock->now(),
        ]);

        $response = $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'snapshot-publish-1',
        ])->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED')
            ->assertJsonCount(2, 'data.results')
            ->assertJsonPath('data.published_by', 10);

        $this->assertNotNull($response->json('data.published_at'));
        $this->assertSame(2, PerformanceResultSnapshot::query()->where('cycle_id', $cycle->id)->count());
        $this->assertDatabaseHas('performance_result_snapshots', [
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $first->id,
            'self_rating' => '4',
            'manager_rating' => '4.5',
            'final_rating' => '4.5',
        ]);
        $this->assertDatabaseHas('performance_result_snapshots', [
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $second->id,
            'final_rating' => '4.5',
        ]);

        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'snapshot-publish-1',
        ])->assertOk()->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame(2, PerformanceResultSnapshot::query()->where('cycle_id', $cycle->id)->count());
    }

    public function test_results_read_the_frozen_snapshot_after_underlying_review_rows_change(): void
    {
        $cycle = $this->createPerformanceCycle();
        $review = $this->createReview($cycle, 1, selfRating: '4');
        $review->forceFill([
            'status' => 'SUBMITTED',
            'manager_rating' => '4.5',
            'calibrated_rating' => '4.25',
            'submitted_at' => $this->clock->now(),
        ])->save();

        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'snapshot-freeze-1',
        ])->assertOk();

        // Simulate an out-of-band row edit. The read model must still reflect
        // the publication snapshot, proving it is not a live review join.
        PerformanceReview::query()->whereKey($review->id)->update([
            'self_rating' => '1',
            'manager_rating' => '1',
            'calibrated_rating' => '1',
        ]);

        $this->getJson('/v1/performance/results?as_of=2026-11-27')
            ->assertOk()
            ->assertJsonPath('data.snapshot', true)
            ->assertJsonPath('data.pending', false)
            ->assertJsonPath('data.items.0.review_id', $review->id)
            ->assertJsonPath('data.items.0.self_rating', '4')
            ->assertJsonPath('data.items.0.manager_rating', '4.5')
            ->assertJsonPath('data.items.0.calibrated_rating', '4.25')
            ->assertJsonPath('data.items.0.final_rating', '4.25')
            ->assertJsonPath('data.items.0.snapshot', true);
    }

    public function test_unpublished_results_are_pending_and_reports_count_only_snapshots(): void
    {
        $cycle = $this->createPerformanceCycle();
        $submitted = $this->createReview($cycle, 1, selfRating: '4');
        $submitted->forceFill(['status' => 'SUBMITTED', 'manager_rating' => '4.5', 'submitted_at' => $this->clock->now()])->save();
        $this->createReview($cycle, 2, selfRating: '3');

        $this->getJson('/v1/performance/results?as_of=2026-11-27')
            ->assertOk()
            ->assertJsonPath('data.snapshot', false)
            ->assertJsonPath('data.pending', true)
            ->assertJsonPath('data.items.0.snapshot', false)
            ->assertJsonPath('data.items.0.final_rating', null);

        $this->getJson('/v1/performance/reports?as_of=2026-11-27')
            ->assertOk()
            ->assertJsonPath('data.items.0.review_count', 2)
            ->assertJsonPath('data.items.0.submitted_reviews', 1)
            ->assertJsonPath('data.items.0.draft_reviews', 1)
            ->assertJsonPath('data.items.0.published_reviews', 0)
            ->assertJsonPath('data.items.0.completion_rate', 0)
            ->assertJsonPath('data.items.0.snapshot', false);
    }

    public function test_appeal_before_publication_is_rejected_then_own_published_appeal_succeeds(): void
    {
        $this->actAs(10, 21, false);
        $cycle = $this->createPerformanceCycle();
        $review = $this->createReview($cycle, 21, selfRating: '4');
        $review->forceFill(['status' => 'SUBMITTED', 'manager_rating' => '4.5', 'submitted_at' => $this->clock->now()])->save();

        $this->postJson("/v1/performance/reviews/{$review->id}/appeals", [
            'reason' => 'Synthetic unpublished appeal reason.',
        ], ['Idempotency-Key' => 'snapshot-appeal-before'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'APPEAL_REQUIRES_PUBLISHED_RESULT');

        $this->assertDatabaseCount('performance_appeals', 0);
        $this->assertSame('SUBMITTED', $review->refresh()->status);

        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'snapshot-appeal-publish',
        ])->assertOk();

        $this->postJson("/v1/performance/reviews/{$review->id}/appeals", [
            'reason' => 'Synthetic published appeal reason.',
        ], ['Idempotency-Key' => 'snapshot-appeal-after'])->assertCreated()
            ->assertJsonPath('data.review_status', 'APPEALED')
            ->assertJsonPath('data.review_immutable', true);

        $this->assertDatabaseHas('performance_appeals', [
            'review_id' => (int) $review->id,
            'status' => 'OPEN',
        ]);
        $this->assertSame('APPEALED', $review->refresh()->status);
        $this->assertSame('4.5', $review->manager_rating);
        $this->assertSame('4', $review->self_rating);

        $this->postJson("/v1/performance/reviews/{$review->id}/appeals", [
            'reason' => 'Synthetic duplicate appeal reason.',
        ], ['Idempotency-Key' => 'snapshot-appeal-duplicate'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'PERFORMANCE_APPEAL_DUPLICATE');
    }

    public function test_an_unrelated_self_actor_cannot_appeal_someone_elses_published_review(): void
    {
        $this->actAs(10, 21, false);
        $this->bindScopedAuthorizer(company: false, managed: false, self: true);
        $cycle = $this->createPerformanceCycle();
        $review = $this->createReview($cycle, 22, selfRating: '4');
        $review->forceFill(['status' => 'SUBMITTED', 'submitted_at' => $this->clock->now()])->save();

        PerformanceResultSnapshot::query()->create([
            'cycle_id' => (int) $cycle->id,
            'review_id' => (int) $review->id,
            'employment_id' => (int) $review->employment_id,
            'self_rating' => '4',
            'manager_rating' => '4.5',
            'calibrated_rating' => null,
            'final_rating' => '4.5',
            'published_at' => $this->clock->now(),
            'published_by' => 99,
        ]);
        $cycle->forceFill(['status' => 'PUBLISHED'])->save();

        // SELF principals hold performance.appeal.manage but not the result
        // publisher route; the route group therefore lets the request reach
        // the service, where the self boundary returns a 404.
        $this->postJson("/v1/performance/reviews/{$review->id}/appeals", [
            'reason' => 'Synthetic unrelated appeal attempt.',
        ], ['Idempotency-Key' => 'snapshot-appeal-unrelated'])->assertNotFound();
    }

    public function test_published_cycle_blocks_review_calibration_goal_and_feedback_writes(): void
    {
        $cycle = $this->createPerformanceCycle();
        $review = $this->createReview($cycle, 1, selfRating: '4');
        $review->forceFill(['status' => 'SUBMITTED', 'submitted_at' => $this->clock->now()])->save();

        $this->postJson("/v1/performance/cycles/{$cycle->id}/publish", [], [
            'Idempotency-Key' => 'snapshot-frozen-publish',
        ])->assertOk();

        $this->postJson("/v1/performance/reviews/{$review->id}/calibration", [
            'calibrated_rating' => '1',
            'reason' => 'Synthetic post-publication calibration.',
        ], ['Idempotency-Key' => 'snapshot-frozen-calibration'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'CYCLE_PUBLISHED');

        $this->postJson('/v1/performance/goals', [
            'cycle_id' => $cycle->id,
            'employment_id' => 1,
            'title' => 'Synthetic post-publication goal',
            'target_value' => '100',
        ], ['Idempotency-Key' => 'snapshot-frozen-goal'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'CYCLE_PUBLISHED');

        $this->postJson('/v1/performance/feedback', [
            'cycle_id' => $cycle->id,
            'review_id' => $review->id,
            'from_employment_id' => 2,
            'to_employment_id' => 1,
            'feedback_type' => 'PEER',
            'comments' => 'Synthetic post-publication feedback.',
        ], ['Idempotency-Key' => 'snapshot-frozen-feedback'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'CYCLE_PUBLISHED');

        $this->postJson("/v1/performance/reviews/{$review->id}/submit", [
            'manager_rating' => '1',
        ], ['Idempotency-Key' => 'snapshot-frozen-submit'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'CYCLE_PUBLISHED');
    }

    public function test_subject_and_approver_must_differ_and_self_cannot_write_manager_fields(): void
    {
        [, $report] = $this->managerAndReport();
        $cycle = $this->createPerformanceCycle();
        $this->actAs(30, (int) $report->id, false);
        $this->bindScopedAuthorizer(company: true, managed: false, self: true);

        $this->postJson('/v1/performance/reviews', [
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $report->id,
            'manager_employment_id' => (int) $report->id,
            'self_rating' => '4',
        ], ['Idempotency-Key' => 'snapshot-self-manager-same'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'SUBJECT_APPROVER_NOT_SEPARATED');

        // A non-empty manager field on a self write is rejected rather than
        // silently ignored, so a subject cannot enter the approver's decision.
        $this->postJson('/v1/performance/reviews', [
            'cycle_id' => (int) $cycle->id,
            'employment_id' => (int) $report->id,
            'manager_rating' => '5',
            'manager_assessment' => 'Synthetic self manager assessment.',
            'self_rating' => '4',
        ], ['Idempotency-Key' => 'snapshot-self-manager-field'])->assertStatus(409)
            ->assertJsonPath('data.reason', 'SUBJECT_APPROVER_NOT_SEPARATED')
            ->assertJsonPath('data.field', 'manager_assessment');
    }

    /**
     * @return array{0: Employment, 1: Employment}
     */
    private function managerAndReport(): array
    {
        $org = $this->peopleScenario->orgUnit('PERF-SNAPSHOT-ORG');
        $manager = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Snapshot Manager']),
            'PERF-SNAP-MGR-1',
        );
        $managerAssignment = $this->peopleScenario->assignment($manager, $org);
        $report = $this->peopleScenario->employment(
            $this->peopleScenario->person(['legal_name' => 'Synthetic Snapshot Report']),
            'PERF-SNAP-EMP-2',
        );
        $this->peopleScenario->assignment($report, $org, ['manager_assignment_id' => (int) $managerAssignment->id]);

        return [$manager, $report];
    }

    private function bindScopedAuthorizer(bool $company, bool $managed, bool $self): void
    {
        $this->app->instance(Authorizer::class, new class($company, $managed, $self) implements Authorizer
        {
            public function __construct(
                private readonly bool $company,
                private readonly bool $managed,
                private readonly bool $self,
            ) {}

            public function constrain(Builder $query, Principal $p, string $capability, string $businessDate): Builder
            {
                return $query;
            }

            public function permits(Principal $p, string $capability, string $businessDate): bool
            {
                return true;
            }

            public function allows(Principal $p, string $capability, AnchorRef $anchor, string $businessDate): bool
            {
                return match ($anchor->type) {
                    AnchorType::COMPANY => $this->company,
                    AnchorType::MANAGED => $this->managed,
                    AnchorType::SELF => $this->self,
                    default => false,
                };
            }

            public function fields(Principal $p, string $capability, ResourceRef $row): FieldSet
            {
                return new FieldSet([]);
            }
        });
    }
}
