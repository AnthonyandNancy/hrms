<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\Talent\Models\TrainingCheckin;
use App\Modules\Talent\Models\TrainingEnrollment;
use App\Modules\Talent\Models\TrainingExam;
use App\Modules\Talent\Models\TrainingExamAttempt;
use App\Modules\Talent\Services\TrainingExamAttemptService;
use App\Modules\Talent\Services\TrainingService;
use App\Shared\Exceptions\ConflictException;
use Tests\Support\TalentTestCase;

final class TrainingExamAttemptSourceTest extends TalentTestCase
{
    public function test_completion_derives_score_and_pass_from_valid_attempt(): void
    {
        [$enrollment, $exam] = $this->activeEnrollmentWithExam();
        $this->checkin((int) $enrollment->session_id, (int) $enrollment->employment_id);

        $attempt = app(TrainingExamAttemptService::class)->submit(10, (int) $exam->id, (int) $enrollment->id, 80, ['q1' => 'A']);
        $this->assertTrue((bool) $attempt->passed);
        $this->assertSame(1, TrainingExamAttempt::query()->count());

        $completed = app(TrainingService::class)->complete(10, (int) $enrollment->id, [
            'completion_result' => 'FAIL',
            'score' => 0,
            'attended' => true,
        ]);

        $this->assertSame('PASS', $completed['completion_result']);
        $this->assertSame(80, $completed['score']);
        $this->assertSame((int) $attempt->id, $completed['latest_exam_attempt_id']);
        $this->assertSame(80, $completed['latest_exam_attempt_score']);
    }

    public function test_attempt_requires_checkin_and_completion_requires_attempt_when_exam_exists(): void
    {
        [$enrollment, $exam] = $this->activeEnrollmentWithExam();

        try {
            app(TrainingExamAttemptService::class)->submit(10, (int) $exam->id, (int) $enrollment->id, 80);
            $this->fail('An attempt without check-in must be rejected.');
        } catch (ConflictException $exception) {
            $this->assertSame('TRAINING_ATTEMPT_CHECKIN_REQUIRED', $exception->details()['reason'] ?? null);
        }

        $this->checkin((int) $enrollment->session_id, (int) $enrollment->employment_id);

        try {
            app(TrainingService::class)->complete(10, (int) $enrollment->id, [
                'completion_result' => 'PASS',
                'score' => 100,
            ]);
            $this->fail('Completion with a published exam must require an attempt.');
        } catch (ConflictException $exception) {
            $this->assertSame('TRAINING_EXAM_ATTEMPT_REQUIRED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(0, TrainingExamAttempt::query()->count());
    }

    public function test_attempt_can_be_submitted_over_http_and_keeps_source_hash(): void
    {
        [$enrollment, $exam] = $this->activeEnrollmentWithExam();
        $this->checkin((int) $enrollment->session_id, (int) $enrollment->employment_id);

        $this->postJson("/v1/training/exams/{$exam->id}/attempts", [
            'enrollment_id' => (int) $enrollment->id,
            'score' => 80,
            'answers' => ['q1' => 'A'],
        ], ['Idempotency-Key' => 'training-attempt-http-1'])
            ->assertCreated()
            ->assertJsonPath('data.exam_id', (int) $exam->id)
            ->assertJsonPath('data.enrollment_id', (int) $enrollment->id)
            ->assertJsonPath('data.score', 80)
            ->assertJsonPath('data.passed', true);

        $attempt = TrainingExamAttempt::query()->firstOrFail();
        $this->assertSame(64, strlen((string) $attempt->source_hash));
    }

    public function test_course_exam_cannot_be_taken_by_another_course_enrollment(): void
    {
        $courseA = $this->trainingCourse('SYNTH-COURSE-A');
        $courseB = $this->trainingCourse('SYNTH-COURSE-B');
        $session = $this->seedTrainingSession(5, 1001);
        $session->forceFill(['course_id' => (int) $courseA->id])->save();
        $enrollment = $this->enrolAndCheckIn($session, 1001);

        $examB = $this->publishedExam($courseB, null, 'EXAM-COURSE-B');

        try {
            app(TrainingExamAttemptService::class)->submit(10, (int) $examB->id, (int) $enrollment->id, 88);
            $this->fail('A cross-course exam attempt must be rejected.');
        } catch (ConflictException $exception) {
            $this->assertSame('TRAINING_EXAM_SESSION_MISMATCH', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(0, TrainingExamAttempt::query()->count());
    }

    public function test_same_course_exam_without_session_is_accepted_and_drives_completion(): void
    {
        $course = $this->trainingCourse('SYNTH-COURSE-SAME');
        $session = $this->seedTrainingSession(5, 1001);
        $session->forceFill(['course_id' => (int) $course->id])->save();
        $enrollment = $this->enrolAndCheckIn($session, 1001);
        $exam = $this->publishedExam($course, null, 'EXAM-SAME-COURSE');

        $attempt = app(TrainingExamAttemptService::class)->submit(10, (int) $exam->id, (int) $enrollment->id, 73);
        $this->assertTrue((bool) $attempt->passed);

        $completed = app(TrainingService::class)->complete(10, (int) $enrollment->id, [
            'completion_result' => 'FAIL',
            'score' => 0,
            'attended' => true,
        ]);

        $this->assertSame('PASS', $completed['completion_result']);
        $this->assertSame(73, $completed['score']);
    }

    public function test_exam_without_session_or_course_cannot_receive_an_attempt(): void
    {
        $session = $this->seedTrainingSession(5, 1001);
        $enrollment = $this->enrolAndCheckIn($session, 1001);
        $exam = TrainingExam::query()->create([
            'session_id' => null,
            'course_id' => null,
            'code' => 'EXAM-NO-SOURCE',
            'title' => 'Synthetic source-less exam',
            'version' => 1,
            'passing_score' => 60,
            'max_score' => 100,
            'status' => 'PUBLISHED',
            'published_at' => $this->clock->now(),
            'recorded_at' => $this->clock->now(),
        ]);

        try {
            app(TrainingExamAttemptService::class)->submit(10, (int) $exam->id, (int) $enrollment->id, 80);
            $this->fail('A source-less exam must not accept an attempt.');
        } catch (ConflictException $exception) {
            $this->assertSame('TRAINING_EXAM_SESSION_MISMATCH', $exception->details()['reason'] ?? null);
        }

        $this->assertSame(0, TrainingExamAttempt::query()->count());
    }

    public function test_completion_ignores_a_legacy_attempt_from_another_course(): void
    {
        $courseA = $this->trainingCourse('SYNTH-LEGACY-A');
        $courseB = $this->trainingCourse('SYNTH-LEGACY-B');
        $session = $this->seedTrainingSession(5, 1001);
        $session->forceFill(['course_id' => (int) $courseA->id])->save();
        $enrollment = $this->enrolAndCheckIn($session, 1001);
        $examB = $this->publishedExam($courseB, null, 'EXAM-LEGACY-B');
        $examA = $this->publishedExam($courseA, null, 'EXAM-LEGACY-A');

        TrainingExamAttempt::query()->create([
            'exam_id' => (int) $examB->id,
            'session_id' => null,
            'enrollment_id' => (int) $enrollment->id,
            'employment_id' => 1001,
            'attempt_no' => 1,
            'score' => 88,
            'passed' => true,
            'answers_json' => null,
            'source_hash' => str_repeat('b', 64),
            'submitted_at' => $this->clock->now(),
            'recorded_by' => 10,
        ]);

        try {
            app(TrainingService::class)->complete(10, (int) $enrollment->id, [
                'completion_result' => 'PASS',
                'score' => 100,
                'attended' => true,
            ]);
            $this->fail('Completion must not consume a foreign-source attempt.');
        } catch (ConflictException $exception) {
            $this->assertSame('TRAINING_EXAM_ATTEMPT_REQUIRED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame('ENROLLED', (string) $enrollment->refresh()->status);
        $this->assertSame(1, TrainingExamAttempt::query()->count());

        app(TrainingExamAttemptService::class)->submit(10, (int) $examA->id, (int) $enrollment->id, 73);
        $completed = app(TrainingService::class)->complete(10, (int) $enrollment->id, [
            'completion_result' => 'FAIL',
            'score' => 0,
            'attended' => true,
        ]);

        $this->assertSame('PASS', $completed['completion_result']);
        $this->assertSame(73, $completed['score']);
    }

    private function trainingCourse(string $code): \App\Modules\Talent\Models\TrainingCourse
    {
        return \App\Modules\Talent\Models\TrainingCourse::query()->create([
            'plan_id' => null,
            'code' => $code,
            'title' => 'Synthetic '.$code,
            'instructor' => 'Synthetic instructor',
            'delivery_mode' => 'ONSITE',
            'duration_minutes' => 60,
            'cost_cents' => 0,
            'currency' => 'CNY',
            'materials' => null,
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);
    }

    private function publishedExam(\App\Modules\Talent\Models\TrainingCourse $course, ?int $sessionId, string $code): TrainingExam
    {
        return TrainingExam::query()->create([
            'session_id' => $sessionId,
            'course_id' => (int) $course->id,
            'code' => $code,
            'title' => 'Synthetic '.$code,
            'version' => 1,
            'passing_score' => 60,
            'max_score' => 100,
            'status' => 'PUBLISHED',
            'published_at' => $this->clock->now(),
            'recorded_at' => $this->clock->now(),
        ]);
    }

    private function enrolAndCheckIn(\App\Modules\Talent\Models\TrainingSession $session, int $employmentId): TrainingEnrollment
    {
        $enrollment = TrainingEnrollment::query()
            ->where('session_id', (int) $session->id)
            ->where('employment_id', $employmentId)
            ->firstOrFail();
        $enrollment->forceFill([
            'status' => 'ENROLLED',
            'attended' => false,
            'completion_result' => null,
            'score' => null,
            'completed_at' => null,
        ])->save();

        $this->checkin((int) $session->id, $employmentId);

        return $enrollment;
    }

    /**
     * @return array{0:TrainingEnrollment,1:TrainingExam}
     */
    private function activeEnrollmentWithExam(): array
    {
        $session = $this->seedTrainingSession(5, 1001);
        $enrollment = TrainingEnrollment::query()
            ->where('session_id', (int) $session->id)
            ->where('employment_id', 1001)
            ->firstOrFail();
        $enrollment->forceFill([
            'status' => 'ENROLLED',
            'attended' => false,
            'completion_result' => null,
            'score' => null,
            'completed_at' => null,
        ])->save();

        $exam = TrainingExam::query()->create([
            'session_id' => (int) $session->id,
            'course_id' => null,
            'code' => 'EXAM-ATTEMPT-'.(int) $enrollment->id,
            'title' => 'Synthetic attempt exam',
            'version' => 1,
            'passing_score' => 60,
            'max_score' => 100,
            'status' => 'PUBLISHED',
            'published_at' => $this->clock->now(),
            'recorded_at' => $this->clock->now(),
        ]);

        return [$enrollment, $exam];
    }

    private function checkin(int $sessionId, int $employmentId): void
    {
        TrainingCheckin::query()->create([
            'session_id' => $sessionId,
            'employment_id' => $employmentId,
            'checked_in_at' => $this->clock->now(),
            'checked_out_at' => $this->clock->now()->addHour(),
            'recorded_by' => 10,
            'recorded_at' => $this->clock->now(),
        ]);
    }
}
