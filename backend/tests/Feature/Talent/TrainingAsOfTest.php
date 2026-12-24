<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\Talent\Models\TrainingEnrollment;
use App\Modules\Talent\Models\TrainingProgram;
use App\Modules\Talent\Models\TrainingSession;
use Tests\Support\TalentTestCase;

final class TrainingAsOfTest extends TalentTestCase
{
    public function test_sessions_and_enrollments_follow_the_requested_business_date(): void
    {
        $program = TrainingProgram::query()->create([
            'code' => 'SYN-ASOF',
            'title' => 'Synthetic as_of programme',
            'status' => 'ACTIVE',
            'recorded_at' => $this->clock->now(),
        ]);

        $singleDay = $this->trainingSession((int) $program->id, '2028-04-10', '2028-04-10');
        $longRunning = $this->trainingSession((int) $program->id, '2028-06-01', '2028-06-15');

        $singleEnrollment = $this->enrollment((int) $singleDay->id, 1);
        $longEnrollment = $this->enrollment((int) $longRunning->id, 2);

        $april = $this->getJson('/v1/training/sessions?program_id='.$program->id.'&as_of=2028-04-10')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.as_of', '2028-04-10');
        $this->assertSame([(int) $singleDay->id], array_column((array) $april->json('data.items'), 'session_id'));

        $june = $this->getJson('/v1/training/sessions?program_id='.$program->id.'&as_of=2028-06-05')
            ->assertOk()
            ->assertJsonPath('data.total', 1);
        $this->assertSame([(int) $longRunning->id], array_column((array) $june->json('data.items'), 'session_id'));

        // Inclusive ends_on: the day after a one-day session excludes it.
        $this->getJson('/v1/training/sessions?program_id='.$program->id.'&as_of=2028-04-11')
            ->assertOk()
            ->assertJsonPath('data.total', 0)
            ->assertJsonPath('data.items', []);

        // The last day of a multi-day session still includes it.
        $lastDay = $this->getJson('/v1/training/sessions?program_id='.$program->id.'&as_of=2028-06-15')
            ->assertOk()
            ->assertJsonPath('data.total', 1);
        $this->assertSame([(int) $longRunning->id], array_column((array) $lastDay->json('data.items'), 'session_id'));

        $this->assertSame([$singleEnrollment], $this->enrollmentIds('/v1/training/enrollments?as_of=2028-04-10'));
        $this->assertSame([], $this->enrollmentIds('/v1/training/enrollments?as_of=2028-04-11'));
        $this->assertSame([$longEnrollment], $this->enrollmentIds('/v1/training/enrollments?as_of=2028-06-05'));
        $this->assertSame([$longEnrollment], $this->enrollmentIds('/v1/training/enrollments?as_of=2028-06-15'));
        $this->assertSame([], $this->enrollmentIds('/v1/training/enrollments?as_of=2028-06-16'));
    }

    private function trainingSession(int $programId, string $startsOn, string $endsOn): TrainingSession
    {
        return TrainingSession::query()->create([
            'program_id' => $programId,
            'starts_on' => $startsOn,
            'ends_on' => $endsOn,
            'starts_at' => $startsOn.' 09:00:00',
            'ends_at' => $endsOn.' 17:00:00',
            'capacity' => 10,
            'location' => 'Synthetic room',
            'status' => 'SCHEDULED',
            'recorded_at' => $this->clock->now(),
        ]);
    }

    private function enrollment(int $sessionId, int $employmentId): int
    {
        return (int) TrainingEnrollment::query()->create([
            'session_id' => $sessionId,
            'employment_id' => $employmentId,
            'status' => 'ENROLLED',
            'attended' => false,
            'recorded_at' => $this->clock->now(),
        ])->id;
    }

    /**
     * @return list<int>
     */
    private function enrollmentIds(string $uri): array
    {
        $response = $this->getJson($uri)->assertOk();

        return array_map('intval', array_column((array) $response->json('data.items'), 'enrollment_id'));
    }
}
