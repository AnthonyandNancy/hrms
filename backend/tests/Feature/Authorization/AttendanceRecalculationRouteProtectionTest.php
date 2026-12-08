<?php

declare(strict_types=1);

namespace Tests\Feature\Authorization;

use App\Modules\IAM\Models\User;
use Tests\Support\AuthenticatesRequests;

final class AttendanceRecalculationRouteProtectionTest extends AuthorizationTestSupport
{
    use AuthenticatesRequests;

    public function test_recalculation_routes_require_a_server_authenticated_session(): void
    {
        $this->postJson('/v1/time/attendance/recalculate', ['month' => '2026-10'])->assertUnauthorized();
        $this->getJson('/v1/time/attendance/recalculations/999')->assertUnauthorized();
        $this->postJson('/v1/time/attendance/recalculations/999/retry')->assertUnauthorized();
        $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
        $this->assertDatabaseCount('attendance_days', 0);
        $this->assertDatabaseCount('idempotency_keys', 0);
    }

    public function test_authenticated_routes_deny_missing_capability_before_ledger_or_job_lookup(): void
    {
        $user = User::factory()->create();
        $auth = $this->loginAs($user);
        $this->withHeader('X-CSRF-Token', $auth['csrf']);
        $this->withHeader('Idempotency-Key', 'synthetic-recalculation-denied');

        $this->postJson('/v1/time/attendance/recalculate', ['month' => '2026-10'])->assertForbidden();
        $this->getJson('/v1/time/attendance/recalculations/999')->assertForbidden();
        $this->postJson('/v1/time/attendance/recalculations/999/retry')->assertForbidden();
        $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
        $this->assertDatabaseCount('attendance_days', 0);
        $this->assertDatabaseCount('idempotency_keys', 0);
    }

    public function test_recalculation_writes_require_csrf_before_ledger_or_job_lookup(): void
    {
        $user = User::factory()->create();
        $this->loginAs($user);
        $this->withHeader('X-CSRF-Token', '');
        $this->withHeader('Idempotency-Key', 'synthetic-recalculation-csrf');

        $this->postJson('/v1/time/attendance/recalculate', ['month' => '2026-10'])->assertStatus(419)->assertJsonPath('code', 'CSRF_FAILED');
        $this->postJson('/v1/time/attendance/recalculations/999/retry')->assertStatus(419)->assertJsonPath('code', 'CSRF_FAILED');
        $this->assertDatabaseCount('attendance_recalculation_jobs', 0);
        $this->assertDatabaseCount('attendance_days', 0);
        $this->assertDatabaseCount('idempotency_keys', 0);
    }
}
