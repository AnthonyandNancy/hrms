<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\Talent\Models\TrainingCheckin;
use App\Modules\Talent\Models\TrainingEnrollment;
use App\Modules\Talent\Models\TrainingExam;
use App\Modules\Talent\Models\TrainingFeedback;
use Tests\Fakes\SpySensitiveAccessAuditor;
use Tests\Support\TalentTestCase;

/**
 * K10 — full training cycle.
 *
 * These tests pin the invariants the frontend must never have to guess:
 * enrolment capacity is enforced, check-ins are idempotent and study time is
 * derived, exams are versioned, feedback is append-only, personal records are
 * live aggregates, and exports are field-whitelisted and audited.
 */
final class TrainingLifecycleTest extends TalentTestCase
{
    public function test_performance_cycle_creates_a_valid_maximum_length_name_and_persists_the_date_range(): void
    {
        $name = str_repeat('P', 120);
        $created = $this->postJson('/v1/performance/cycles', [
            'name' => $name,
            'period_from' => '2026-01-01',
            'period_to' => '2026-12-31',
        ], ['Idempotency-Key' => 'performance-cycle-valid'])->assertCreated()
            ->assertJsonPath('data.name', $name)
            ->assertJsonPath('data.period_from', '2026-01-01')
            ->assertJsonPath('data.period_to', '2026-12-31')
            ->assertJsonPath('data.status', 'ACTIVE');

        $this->assertIsInt($created->json('data.cycle_id'));
        $this->assertDatabaseHas('performance_cycles', [
            'id' => $created->json('data.cycle_id'),
            'name' => $name,
            'period_from' => '2026-01-01',
            'period_to' => '2026-12-31',
            'status' => 'ACTIVE',
        ]);
    }

    public function test_performance_cycle_rejects_missing_fields_invalid_dates_and_name_overflow_without_writes(): void
    {
        $valid = ['name' => 'Synthetic performance cycle', 'period_from' => '2026-01-01', 'period_to' => '2026-12-31'];
        $invalid = [];
        foreach (array_keys($valid) as $field) {
            $payload = $valid;
            unset($payload[$field]);
            $invalid[] = [$payload, $field];
        }
        $invalid[] = [[...$valid, 'period_to' => '2026-01-01'], 'period_to'];
        $invalid[] = [[...$valid, 'period_to' => '2025-12-31'], 'period_to'];
        $invalid[] = [[...$valid, 'period_from' => '2026-02-30'], 'period_from'];
        $invalid[] = [[...$valid, 'period_to' => 'not-a-date'], 'period_to'];
        $invalid[] = [[...$valid, 'name' => str_repeat('P', 121)], 'name'];

        foreach ($invalid as $index => [$payload, $field]) {
            $this->postJson('/v1/performance/cycles', $payload, ['Idempotency-Key' => 'performance-cycle-invalid-'.$index])
                ->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => [$field]]]);
        }

        $this->assertDatabaseCount('performance_cycles', 0);
    }

    public function test_checkin_is_idempotent_and_records_are_derived(): void
    {
        $session = $this->seedTrainingSession();
        $this->activateEnrollment($session, 1);

        $first = $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T09:00:00Z',
            'checked_out_at' => '2026-12-01T11:30:00Z',
        ], ['Idempotency-Key' => 'ci-1'])->assertCreated();

        $second = $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
        ], ['Idempotency-Key' => 'ci-2'])->assertOk();

        $this->assertSame($first->json('data.checkin_id'), $second->json('data.checkin_id'));
        $this->assertSame(150, $second->json('data.study_minutes'));
        $this->assertSame(1, TrainingCheckin::query()->where('session_id', $session->id)->count());

        $this->getJson('/v1/training/checkins?session_id='.$session->id)
            ->assertOk()
            ->assertJsonPath('data.items.0.checkin_id', $first->json('data.checkin_id'))
            ->assertJsonPath('data.items.0.study_minutes', 150);

        $this->getJson('/v1/training/records')
            ->assertOk()
            ->assertJsonStructure(['data' => ['items', 'total', 'as_of', 'freshness', 'source_hash']])
            ->assertJsonPath('data.items.0.employment_id', 1)
            ->assertJsonPath('data.items.0.study_minutes', 150);
    }

    public function test_checkout_fills_an_existing_null_time_and_keeps_original_evidence_and_live_aggregates(): void
    {
        $session = $this->seedTrainingSession();
        $this->activateEnrollment($session, 1);
        $plan = \App\Modules\Talent\Models\TrainingPlan::query()->create([
            'code' => 'SYN-CHECKOUT-PLAN',
            'title' => 'Synthetic checkout plan',
            'year' => 2026,
            'budget_cents' => 65000,
            'currency' => 'CNY',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);
        $session->update(['plan_id' => (int) $plan->id]);
        $first = $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T09:00:00Z',
        ], ['Idempotency-Key' => 'ci-before-checkout'])->assertCreated()
            ->assertJsonPath('data.checked_out_at', null)
            ->assertJsonPath('data.study_minutes', 0);

        $checkinId = (int) $first->json('data.checkin_id');
        $before = TrainingCheckin::query()->findOrFail($checkinId)->getRawOriginal();
        $sessionBefore = $session->fresh()?->getRawOriginal();
        $enrollmentBefore = TrainingEnrollment::query()->where('session_id', $session->id)->firstOrFail()->getRawOriginal();
        $originalAudit = \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training_checkin.recorded')
            ->where('aggregate_id', (string) $checkinId)->firstOrFail();
        $auditBefore = $originalAudit->getRawOriginal();
        $this->clock->set('2026-12-01T12:00:00Z');
        $this->actAs(20);

        $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T10:00:00Z',
            'checked_out_at' => '2026-12-01T19:30:00+08:00',
        ], ['Idempotency-Key' => 'ci-fill-checkout'])->assertOk()
            ->assertJsonPath('data.checkin_id', $checkinId)
            ->assertJsonPath('data.checked_in_at', '2026-12-01T09:00:00Z')
            ->assertJsonPath('data.checked_out_at', '2026-12-01T11:30:00Z')
            ->assertJsonPath('data.study_minutes', 150)
            ->assertJsonPath('data.recorded_at', $first->json('data.recorded_at'));

        $after = TrainingCheckin::query()->findOrFail($checkinId)->getRawOriginal();
        unset($before['checked_out_at'], $before['updated_at'], $after['checked_out_at'], $after['updated_at']);
        $this->assertSame($before, $after);
        $this->assertSame($sessionBefore, $session->fresh()?->getRawOriginal());
        $this->assertSame($enrollmentBefore, TrainingEnrollment::query()->where('session_id', $session->id)->firstOrFail()->getRawOriginal());
        $this->assertSame($auditBefore, $originalAudit->fresh()?->getRawOriginal());
        $this->assertDatabaseCount('training_checkins', 1);
        $this->assertDatabaseHas('audit_events', [
            'action' => 'talent.training_checkin.checked_out',
            'aggregate_type' => 'training_checkin',
            'aggregate_id' => (string) $checkinId,
            'actor_user_id' => 20,
        ]);
        $this->assertSame(1, \App\Modules\Platform\Models\AuditEvent::query()->where('action', 'talent.training_checkin.recorded')->count());
        $this->assertSame(1, \App\Modules\Platform\Models\AuditEvent::query()->where('action', 'talent.training_checkin.checked_out')->count());

        $this->getJson('/v1/training/checkins?session_id='.$session->id)->assertOk()
            ->assertJsonPath('data.items.0.checked_out_at', '2026-12-01T11:30:00Z')
            ->assertJsonPath('data.items.0.study_minutes', 150);
        $this->postJson('/v1/training/enrollments/'.$this->enrollmentId($session).'/complete', [
            'completion_result' => 'PASS',
            'score' => 88,
            'attended' => true,
        ], ['Idempotency-Key' => 'complete-after-checkout'])->assertOk();

        $this->getJson('/v1/training/records?employment_id=1')->assertOk()
            ->assertJsonPath('data.items.0.checkin_count', 1)
            ->assertJsonPath('data.items.0.study_minutes', 150)
            ->assertJsonPath('data.items.0.status', 'COMPLETED');
        $this->getJson('/v1/training/reports?plan_id='.$plan->id)->assertOk()
            ->assertJsonPath('data.items.0.study_minutes_total', 150)
            ->assertJsonPath('data.items.0.session_count', 1)
            ->assertJsonPath('data.items.0.enrolled_count', 1)
            ->assertJsonPath('data.items.0.completed_count', 1);
    }

    public function test_checkout_same_key_and_same_instant_replays_do_not_rewrite_evidence_or_audit(): void
    {
        $session = $this->seedTrainingSession();
        $checkin = $this->createCheckoutEvidence((int) $session->id);
        $payload = ['employment_id' => 1, 'checked_out_at' => '2026-12-01T11:30:00Z'];

        $filled = $this->postJson("/v1/training/sessions/{$session->id}/checkins", $payload, ['Idempotency-Key' => 'ci-checkout-replay'])
            ->assertOk()
            ->assertJsonPath('data.checked_out_at', '2026-12-01T11:30:00Z')
            ->assertJsonPath('data.study_minutes', 150);
        $before = $checkin->fresh()?->getRawOriginal();
        $auditBefore = \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->clock->set('2026-12-02T12:00:00Z');
        $this->postJson("/v1/training/sessions/{$session->id}/checkins", $payload, ['Idempotency-Key' => 'ci-checkout-replay'])
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data', $filled->json('data'));
        $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T10:00:00Z',
            'checked_out_at' => '2026-12-01T19:30:00+08:00',
        ], ['Idempotency-Key' => 'ci-checkout-same-instant'])
            ->assertOk()
            ->assertJsonPath('data', $filled->json('data'));
        $this->postJson("/v1/training/sessions/{$session->id}/checkins", ['employment_id' => 1, 'checked_out_at' => null], ['Idempotency-Key' => 'ci-checkout-null-replay'])
            ->assertOk()
            ->assertJsonPath('data', $filled->json('data'));

        $this->assertSame($before, $checkin->fresh()?->getRawOriginal());
        $this->assertSame($auditBefore, \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray());
        $this->assertDatabaseCount('training_checkins', 1);
    }

    public function test_checkout_replay_with_fractional_input_uses_the_persisted_timestamp_precision(): void
    {
        $session = $this->seedTrainingSession();
        $checkin = $this->createCheckoutEvidence((int) $session->id);
        $payload = ['employment_id' => 1, 'checked_out_at' => '2026-12-01T11:30:00.123456Z'];

        $filled = $this->postJson("/v1/training/sessions/{$session->id}/checkins", $payload, ['Idempotency-Key' => 'ci-fraction-first'])
            ->assertOk();
        $before = $checkin->fresh()?->getRawOriginal();
        $auditBefore = \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/training/sessions/{$session->id}/checkins", $payload, ['Idempotency-Key' => 'ci-fraction-replay'])
            ->assertOk()
            ->assertJsonPath('data', $filled->json('data'));

        $this->assertSame($before, $checkin->fresh()?->getRawOriginal());
        $this->assertSame($auditBefore, \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray());
    }

    public function test_checkout_rejects_a_different_completed_time_without_writes(): void
    {
        $session = $this->seedTrainingSession();
        $checkin = $this->createCheckoutEvidence((int) $session->id, '2026-12-01T11:30:00Z');
        $before = $checkin->getRawOriginal();
        $auditBefore = \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_out_at' => '2026-12-01T12:00:00Z',
        ], ['Idempotency-Key' => 'ci-checkout-conflict'])
            ->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'TRAINING_CHECKOUT_CONFLICT');

        $this->assertSame($before, $checkin->fresh()?->getRawOriginal());
        $this->assertSame($auditBefore, \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray());
        $this->assertDatabaseCount('training_checkins', 1);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('existingCheckoutTimes')]
    public function test_checkout_rejects_reverse_time_against_original_checkin_without_writes(?string $existingCheckout): void
    {
        $session = $this->seedTrainingSession();
        $checkin = $this->createCheckoutEvidence((int) $session->id, $existingCheckout);
        $before = $checkin->getRawOriginal();
        $auditBefore = \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray();

        $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T07:00:00Z',
            'checked_out_at' => '2026-12-01T08:00:00Z',
        ], ['Idempotency-Key' => 'ci-checkout-reverse'])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonPath('data.reason', 'TRAINING_CHECKOUT_TIME_INVALID')
            ->assertJsonStructure(['data' => ['fields' => ['checked_out_at']]]);

        $this->assertSame($before, $checkin->fresh()?->getRawOriginal());
        $this->assertSame($auditBefore, \App\Modules\Platform\Models\AuditEvent::query()->orderBy('id')->get()->toArray());
        $this->assertDatabaseCount('training_checkins', 1);
    }

    /** @return array<string, array{0: ?string}> */
    public static function existingCheckoutTimes(): array
    {
        return ['null checkout' => [null], 'completed checkout' => ['2026-12-01T11:30:00Z']];
    }

    private function createCheckoutEvidence(int $sessionId, ?string $checkout = null): TrainingCheckin
    {
        return TrainingCheckin::query()->create([
            'session_id' => $sessionId,
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T09:00:00Z',
            'checked_out_at' => $checkout,
            'recorded_by' => 10,
            'recorded_at' => $this->clock->now(),
        ])->refresh();
    }

    public function test_checkin_requires_an_explicit_offset_and_keeps_null_time_on_the_server_clock(): void
    {
        $session = $this->seedTrainingSession();
        $this->activateEnrollment($session, 1);

        $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T09:00:00',
        ], ['Idempotency-Key' => 'ci-local-time'])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['data' => ['fields' => ['checked_in_at']]]);

        $created = $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => null,
        ], ['Idempotency-Key' => 'ci-server-clock'])->assertCreated();

        $this->assertSame('2026-11-23T01:00:00Z', $created->json('data.checked_in_at'));
    }

    public function test_explicit_offset_checkin_is_normalized_to_utc(): void
    {
        $session = $this->seedTrainingSession();
        $this->activateEnrollment($session, 1);

        $created = $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T09:00:00+08:00',
            'checked_out_at' => '2026-12-01T11:30:00+08:00',
        ], ['Idempotency-Key' => 'ci-offset-time'])->assertCreated();

        $this->assertSame('2026-12-01T01:00:00Z', $created->json('data.checked_in_at'));
        $this->assertSame('2026-12-01T03:30:00Z', $created->json('data.checked_out_at'));
        $this->assertSame(150, $created->json('data.study_minutes'));
    }

    public function test_cancelled_enrollment_cannot_gain_a_new_checkin(): void
    {
        $session = $this->seedTrainingSession();
        $this->activateEnrollment($session, 1);
        $this->postJson('/v1/training/enrollments/'.$this->enrollmentId($session).'/cancel', [
            'reason' => 'Synthetic cancelled enrollment',
        ], ['Idempotency-Key' => 'cancel-before-checkin'])->assertOk();

        $auditCount = \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training_checkin.recorded')
            ->count();

        $this->postJson("/v1/training/sessions/{$session->id}/checkins", [
            'employment_id' => 1,
            'checked_in_at' => '2026-12-01T09:00:00Z',
        ], ['Idempotency-Key' => 'ci-after-cancel'])
            ->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'TRAINING_ENROLLMENT_NOT_ACTIVE');

        $this->assertDatabaseCount('training_checkins', 0);
        $this->assertSame($auditCount, \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training_checkin.recorded')
            ->count());
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('terminalSessionStates')]
    public function test_completed_or_cancelled_session_rejects_new_enrollment_and_keeps_replay(string $status): void
    {
        $session = $this->seedTrainingSession();

        $this->patchJson("/v1/training/sessions/{$session->id}", ['status' => $status], ['Idempotency-Key' => 'session-terminal-before-enrol'])
            ->assertOk();
        $sessionBefore = $session->refresh()->getRawOriginal();
        $enrollment = TrainingEnrollment::query()->where('session_id', $session->id)->firstOrFail();
        $enrollmentBefore = $enrollment->getRawOriginal();
        $enrolledAudits = \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training.enrolled')->orderBy('id')->get()->toArray();

        $this->postJson('/v1/training/enrollments', [
            'session_id' => $session->id,
            'employment_id' => 2,
        ], ['Idempotency-Key' => 'enrol-terminal-session'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'TRAINING_SESSION_NOT_ENROLLABLE');

        $this->assertSame(1, TrainingEnrollment::query()->where('session_id', $session->id)->count());
        $this->postJson('/v1/training/enrollments', [
            'session_id' => $session->id,
            'employment_id' => 1,
        ], ['Idempotency-Key' => 'enrol-terminal-existing-new-key'])
            ->assertOk()
            ->assertJsonPath('data.enrollment_id', (int) $enrollment->id)
            ->assertJsonPath('data.status', 'COMPLETED')
            ->assertJsonPath('data.completion_result', 'PASS');

        $this->assertSame($sessionBefore, $session->refresh()->getRawOriginal());
        $this->assertSame($enrollmentBefore, $enrollment->refresh()->getRawOriginal());
        $this->assertSame($enrolledAudits, \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training.enrolled')->orderBy('id')->get()->toArray());
        $this->assertDatabaseCount('training_checkins', 0);
    }

    #[\PHPUnit\Framework\Attributes\DataProvider('terminalSessionStates')]
    public function test_api_created_empty_terminal_session_rejects_enrollment_without_writes(string $status): void
    {
        $program = $this->postJson('/v1/training/programs', [
            'code' => 'SYN-EMPTY-TERMINAL',
            'title' => 'Synthetic empty terminal programme',
            'default_capacity' => 5,
        ], ['Idempotency-Key' => 'program-empty-terminal'])->assertCreated();
        $created = $this->postJson('/v1/training/sessions', [
            'program_id' => (int) $program->json('data.program_id'),
            'starts_on' => '2026-12-03',
            'ends_on' => '2026-12-03',
            'starts_at' => '2026-12-03T09:00:00Z',
            'ends_at' => '2026-12-03T17:00:00Z',
            'capacity' => 5,
        ], ['Idempotency-Key' => 'session-empty-terminal'])->assertCreated();
        $sessionId = (int) $created->json('data.session_id');
        $this->assertSame(0, TrainingEnrollment::query()->where('session_id', $sessionId)->count());
        $this->assertDatabaseCount('training_checkins', 0);

        $this->patchJson('/v1/training/sessions/'.$sessionId, ['status' => $status], ['Idempotency-Key' => 'empty-session-terminal'])
            ->assertOk();
        $session = \App\Modules\Talent\Models\TrainingSession::query()->findOrFail($sessionId);
        $sessionBefore = $session->getRawOriginal();
        $enrolledAudits = \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training.enrolled')->orderBy('id')->get()->toArray();

        $this->postJson('/v1/training/enrollments', [
            'session_id' => $sessionId,
            'employment_id' => 1,
        ], ['Idempotency-Key' => 'enrol-empty-terminal-new-key'])
            ->assertStatus(409)
            ->assertJsonPath('code', 'CONFLICT')
            ->assertJsonPath('data.reason', 'TRAINING_SESSION_NOT_ENROLLABLE');

        $this->assertSame(0, TrainingEnrollment::query()->where('session_id', $sessionId)->count());
        $this->assertDatabaseCount('training_checkins', 0);
        $this->assertSame($sessionBefore, $session->refresh()->getRawOriginal());
        $this->assertSame($status, (string) $session->status);
        $this->assertSame($enrolledAudits, \App\Modules\Platform\Models\AuditEvent::query()
            ->where('action', 'talent.training.enrolled')->orderBy('id')->get()->toArray());
    }

    /** @return array<string, array{0: string}> */
    public static function terminalSessionStates(): array
    {
        return ['completed' => ['COMPLETED'], 'cancelled' => ['CANCELLED']];
    }

    private function enrollmentId(\App\Modules\Talent\Models\TrainingSession $session): int
    {
        return (int) TrainingEnrollment::query()
            ->where('session_id', (int) $session->id)
            ->where('employment_id', 1)
            ->value('id');
    }

    private function activateEnrollment(\App\Modules\Talent\Models\TrainingSession $session, int $employmentId): void
    {
        TrainingEnrollment::query()
            ->where('session_id', (int) $session->id)
            ->where('employment_id', $employmentId)
            ->update([
                'status' => 'ENROLLED',
                'attended' => false,
                'completion_result' => null,
                'score' => null,
                'completed_at' => null,
            ]);
    }

    public function test_session_capacity_rejects_a_full_session_and_reenrolment_is_idempotent(): void
    {
        $program = $this->postJson('/v1/training/programs', [
            'code' => 'SAFE-CAP-01',
            'title' => 'Synthetic capacity programme',
        ], ['Idempotency-Key' => 'program-cap-1'])->assertCreated();

        $session = $this->postJson('/v1/training/sessions', [
            'program_id' => (int) $program->json('data.program_id'),
            'starts_on' => '2026-12-03',
            'ends_on' => '2026-12-03',
            'starts_at' => '2026-12-03T09:00:00Z',
            'ends_at' => '2026-12-03T17:00:00Z',
            'capacity' => 1,
        ], ['Idempotency-Key' => 'session-cap-1'])->assertCreated();

        $sessionId = (int) $session->json('data.session_id');

        $first = $this->postJson('/v1/training/enrollments', [
            'session_id' => $sessionId,
            'employment_id' => 101,
        ], ['Idempotency-Key' => 'enrol-cap-1'])->assertCreated();

        $replay = $this->postJson('/v1/training/enrollments', [
            'session_id' => $sessionId,
            'employment_id' => 101,
        ], ['Idempotency-Key' => 'enrol-cap-2'])->assertOk();

        $this->assertSame($first->json('data.enrollment_id'), $replay->json('data.enrollment_id'));

        $full = $this->postJson('/v1/training/enrollments', [
            'session_id' => $sessionId,
            'employment_id' => 102,
        ], ['Idempotency-Key' => 'enrol-cap-3'])->assertStatus(409);

        $this->assertSame('TRAINING_CAPACITY_REACHED', $full->json('data.reason'));
        $this->assertSame(1, TrainingEnrollment::query()->where('session_id', $sessionId)->count());
    }

    public function test_publishing_an_exam_freezes_its_version_and_a_change_creates_the_next_version(): void
    {
        $first = $this->postJson('/v1/training/exams', [
            'code' => 'EXAM-SAFE-01',
            'title' => 'Synthetic safety exam',
            'passing_score' => 60,
            'max_score' => 100,
            'publish' => true,
        ], ['Idempotency-Key' => 'exam-1'])->assertCreated();

        $examId = (int) $first->json('data.exam_id');
        $this->assertSame(1, $first->json('data.version'));
        $this->assertSame('PUBLISHED', $first->json('data.status'));

        $second = $this->postJson('/v1/training/exams', [
            'code' => 'EXAM-SAFE-01',
            'title' => 'Synthetic safety exam revised',
            'passing_score' => 70,
            'max_score' => 100,
        ], ['Idempotency-Key' => 'exam-2'])->assertCreated();

        $this->assertSame(2, $second->json('data.version'));
        $this->assertSame('DRAFT', $second->json('data.status'));
        $this->assertSame('Synthetic safety exam', TrainingExam::query()->whereKey($examId)->value('title'));

        $this->postJson("/v1/training/exams/{$examId}/publish", [], ['Idempotency-Key' => 'exam-publish-1'])
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'EXAM_ALREADY_PUBLISHED');

        $titles = $this->getJson('/v1/training/exams')->assertOk()->json('data.items.*.title');
        $this->assertSame(['Synthetic safety exam revised', 'Synthetic safety exam'], $titles);
    }

    public function test_feedback_is_append_only_and_command_replay_is_stable(): void
    {
        $this->seedTrainingSession();
        $enrollmentId = (int) TrainingEnrollment::query()->where('employment_id', 1)->value('id');

        $created = $this->postJson('/v1/training/feedback', [
            'enrollment_id' => $enrollmentId,
            'rating' => 5,
            'comments' => 'Synthetic first feedback',
        ], ['Idempotency-Key' => 'training-feedback-1'])->assertCreated();

        $replayed = $this->postJson('/v1/training/feedback', [
            'enrollment_id' => $enrollmentId,
            'rating' => 5,
            'comments' => 'Synthetic first feedback',
        ], ['Idempotency-Key' => 'training-feedback-1'])->assertOk();

        $replayed->assertHeader('Idempotency-Replayed', 'true');
        $this->assertSame($created->json('data.training_feedback_id'), $replayed->json('data.training_feedback_id'));

        $second = $this->postJson('/v1/training/feedback', [
            'enrollment_id' => $enrollmentId,
            'rating' => 4,
            'comments' => 'Synthetic second feedback',
        ], ['Idempotency-Key' => 'training-feedback-2'])->assertCreated();

        $this->assertNotSame($created->json('data.training_feedback_id'), $second->json('data.training_feedback_id'));
        $this->assertSame(2, TrainingFeedback::query()->where('enrollment_id', $enrollmentId)->count());
        $this->assertSame('Synthetic first feedback', TrainingFeedback::query()->whereKey((int) $created->json('data.training_feedback_id'))->value('comments'));
    }

    public function test_training_records_export_uses_an_audited_field_whitelist(): void
    {
        $auditor = new SpySensitiveAccessAuditor;
        $this->app->instance(\App\Shared\Authorization\Contracts\SensitiveAccessAuditor::class, $auditor);

        $this->seedTrainingSession();

        $exportResponse = $this->getJson('/v1/training/records/export?fields[]=employment_id&fields[]=study_minutes')
            ->assertOk()
            ->assertJsonStructure(['data' => ['items', 'total', 'as_of', 'freshness', 'source_hash']]);
        $export = $exportResponse->json('data');

        $this->assertSame(['employment_id', 'study_minutes'], $export['drilldown']['fields']);
        $this->assertSame(['employment_id', 'study_minutes'], array_keys($export['items'][0]));

        $denied = $this->getJson('/v1/training/records/export?fields[]=national_id')
            ->assertStatus(422);

        $this->assertSame('EXPORT_FIELD_NOT_ALLOWED', $denied->json('data.reason'));
        $this->assertNotEmpty($auditor->records);
        $this->assertSame('training_record_export', $auditor->records[0]['resource_type']);
        $this->assertSame(['employment_id', 'study_minutes'], $auditor->records[0]['fields']);
    }

    public function test_plan_course_and_report_aggregates_are_derived_from_live_rows(): void
    {
        $plan = $this->postJson('/v1/training/plans', [
            'code' => 'PLAN-2027-SAFE',
            'title' => 'Synthetic 2027 safety plan',
            'year' => 2027,
            'budget_cents' => 1250000,
        ], ['Idempotency-Key' => 'plan-1'])->assertCreated();

        $planId = (int) $plan->json('data.plan_id');
        $this->assertSame(1250000, $plan->json('data.budget_cents'));

        $course = $this->postJson('/v1/training/courses', [
            'plan_id' => $planId,
            'code' => 'COURSE-SAFE-01',
            'title' => 'Synthetic safety course',
            'instructor' => 'Synthetic Instructor',
            'delivery_mode' => 'ONSITE',
            'duration_minutes' => 180,
            'cost_cents' => 50000,
        ], ['Idempotency-Key' => 'course-1'])->assertCreated();

        $courseId = (int) $course->json('data.course_id');
        $this->assertSame(50000, $course->json('data.cost_cents'));

        $program = $this->postJson('/v1/training/programs', [
            'code' => 'SAFE-REPORT-01',
            'title' => 'Synthetic report programme',
        ], ['Idempotency-Key' => 'program-report-1'])->assertCreated();

        $session = $this->postJson('/v1/training/sessions', [
            'program_id' => (int) $program->json('data.program_id'),
            'plan_id' => $planId,
            'course_id' => $courseId,
            'starts_on' => '2027-01-10',
            'ends_on' => '2027-01-10',
            'starts_at' => '2027-01-10T09:00:00Z',
            'ends_at' => '2027-01-10T12:00:00Z',
            'capacity' => 5,
        ], ['Idempotency-Key' => 'session-report-1'])->assertCreated();

        $sessionId = (int) $session->json('data.session_id');

        $enrollment = $this->postJson('/v1/training/enrollments', [
            'session_id' => $sessionId,
            'employment_id' => 201,
        ], ['Idempotency-Key' => 'enrol-report-1'])->assertCreated();

        $enrollmentId = (int) $enrollment->json('data.enrollment_id');

        $this->postJson("/v1/training/sessions/{$sessionId}/checkins", [
            'employment_id' => 201,
            'checked_in_at' => '2027-01-10T09:00:00Z',
            'checked_out_at' => '2027-01-10T10:30:00Z',
        ], ['Idempotency-Key' => 'checkin-report-1'])->assertCreated();

        $this->postJson("/v1/training/enrollments/{$enrollmentId}/complete", [
            'attended' => true,
            'completion_result' => 'PASS',
            'score' => 88,
        ], ['Idempotency-Key' => 'complete-report-1'])->assertOk();

        $this->postJson('/v1/training/feedback', [
            'enrollment_id' => $enrollmentId,
            'rating' => 5,
            'comments' => 'Synthetic report feedback',
        ], ['Idempotency-Key' => 'training-feedback-report-1'])->assertCreated();

        $report = $this->getJson('/v1/training/reports?plan_id='.$planId)
            ->assertOk()
            ->assertJsonPath('data.items.0.plan_id', $planId)
            ->assertJsonPath('data.items.0.budget_cents', 1250000)
            ->assertJsonPath('data.items.0.enrolled_count', 1)
            ->assertJsonPath('data.items.0.completed_count', 1)
            ->assertJsonPath('data.items.0.completion_rate_bps', 10000)
            ->assertJsonPath('data.items.0.exam_pass_count', 1)
            ->assertJsonPath('data.items.0.study_minutes_total', 90)
            ->assertJsonPath('data.items.0.feedback_count', 1)
            ->assertJsonPath('data.items.0.average_feedback_rating_bps', 10000);

        $this->assertSame(1250000, $report->json('data.items.0.budget_cents'));
    }
}
