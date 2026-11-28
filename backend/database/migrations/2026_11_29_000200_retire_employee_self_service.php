<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * V2.5 retires the employee self-service portal.
 *
 * Forward-only data migration:
 * - every user, employment, role assignment and audit row is retained;
 * - obsolete SELF business grants on EMPLOYEE-role accounts are expired and
 *   omitted from the new authorization snapshot;
 * - every *other* effective role and authority binding is copied to the next
 *   auth_version, so a mixed management account keeps exactly its explicitly
 *   granted management authority; nothing is upgraded to COMPANY;
 * - the intrinsic iam.session.manage SELF grant remains;
 * - EMPLOYEE role pages are reduced to /workspace and /account;
 * - each affected account's auth_version is bumped so stale sessions die.
 */
return new class extends Migration
{
    /** @var list<string> */
    private const OBSOLETE_SELF_BUSINESS_CAPABILITIES = [
        'people.employee.read',
        'people.contract.read',
        'performance.cycle.read',
        'performance.appeal.manage',
        'training.program.read',
        'time.attendance.read',
        'time.leave.read',
        'time.leave.request',
        'time.leave.request.cancel',
        'time.leave.ledger.read',
        'time.attendance.correct.request',
        'time.calendar.read',
        'time.shift.read',
        'payroll.payslip.read.self',
        'engagement.notice.read',
        'org.tree.read',
        'reporting.dashboard.read',
        'notification.read',
        'time.overtime.read',
        'time.overtime.request',
        'time.travel.read',
        'time.travel.request',
        'time.travel.expense',
        'people.document.download',
        'benefit.read',
        'reporting.report.read',
        'people.document.read',
        'time.timeoff.read',
        'time.travel.policy.read',
        'performance.goal.manage',
        'training.record.read',
    ];

    public function up(): void
    {
        if (! Schema::hasTable('authority_bindings') || ! Schema::hasTable('user_roles')) {
            return;
        }

        $now = now('UTC');

        DB::transaction(function () use ($now): void {
            $employeeUserIds = DB::table('user_roles')
                ->where('role_code', 'EMPLOYEE')
                ->where('valid_to', '>', $now)
                ->distinct()
                ->pluck('user_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();

            if ($employeeUserIds === []) {
                return;
            }

            foreach ($employeeUserIds as $userId) {
                $version = (int) DB::table('users')->where('id', $userId)->value('auth_version');

                if ($version <= 0) {
                    continue;
                }

                // Idempotency guard: only accounts that still hold an active
                // obsolete SELF business grant need a new snapshot. A repeated
                // run must not keep bumping auth_version.
                $hasObsolete = DB::table('authority_bindings')
                    ->where('principal_id', $userId)
                    ->where('auth_version', $version)
                    ->where('anchor_type', 'SELF')
                    ->whereIn('capability_code', self::OBSOLETE_SELF_BUSINESS_CAPABILITIES)
                    ->where('valid_to', '>', $now)
                    ->exists();

                if (! $hasObsolete) {
                    continue;
                }

                $next = $version + 1;

                // Expire the obsolete grants at today's instant. Historical
                // rows remain in the table as evidence; they are not deleted.
                DB::table('authority_bindings')
                    ->where('principal_id', $userId)
                    ->where('auth_version', $version)
                    ->where('anchor_type', 'SELF')
                    ->whereIn('capability_code', self::OBSOLETE_SELF_BUSINESS_CAPABILITIES)
                    ->where('valid_to', '>', $now)
                    ->update(['valid_to' => $now]);

                // Snapshot replay equivalent: copy every surviving effective
                // binding to the new version, dropping only the obsolete SELF
                // grants above. No replacement grant is invented.
                $survivors = DB::table('authority_bindings')
                    ->where('principal_id', $userId)
                    ->where('auth_version', $version)
                    ->where('valid_to', '>', $now)
                    ->orderBy('id')
                    ->get();

                foreach ($survivors as $binding) {
                    DB::table('authority_bindings')->insert([
                        'principal_id' => $userId,
                        'capability_code' => (string) $binding->capability_code,
                        'anchor_type' => (string) $binding->anchor_type,
                        'anchor_id' => $binding->anchor_id,
                        'anchor_key' => $binding->anchor_key,
                        'field_profile' => (string) $binding->field_profile,
                        'purpose_code' => $binding->purpose_code,
                        'valid_from' => $binding->valid_from,
                        'valid_to' => $binding->valid_to,
                        'source_type' => $binding->source_type,
                        'source_id' => $binding->source_id,
                        'auth_version' => $next,
                        'last_used_at' => null,
                        'created_at' => $now,
                    ]);
                }

                // Preserve all effective role assignments (management roles
                // included) at the new auth version.
                $roles = DB::table('user_roles')
                    ->where('user_id', $userId)
                    ->where('auth_version', $version)
                    ->where('valid_to', '>', $now)
                    ->orderBy('id')
                    ->get();

                foreach ($roles as $role) {
                    $exists = DB::table('user_roles')
                        ->where('user_id', $userId)
                        ->where('role_code', (string) $role->role_code)
                        ->where('auth_version', $next)
                        ->exists();

                    if ($exists) {
                        continue;
                    }

                    DB::table('user_roles')->insert([
                        'user_id' => $userId,
                        'role_code' => (string) $role->role_code,
                        'valid_from' => $role->valid_from,
                        'valid_to' => $role->valid_to,
                        'granted_by' => $role->granted_by,
                        'reason' => $role->reason,
                        'auth_version' => $next,
                        'created_at' => $now,
                    ]);
                }

                DB::table('users')
                    ->where('id', $userId)
                    ->update([
                        'auth_version' => $next,
                        'updated_at' => $now,
                    ]);
            }

            // EMPLOYEE role pages are code-owned read models. Reduce the
            // live assignment to the two base-security pages.
            DB::table('role_pages')
                ->where('role_code', 'EMPLOYEE')
                ->whereNotIn('page_code', ['workspace', 'account'])
                ->delete();
        });
    }

    public function down(): void
    {
        // Forward-only: restore removed SELF grants/pages from an explicit
        // backup if a deployment ever needs to roll back the product decision.
    }
};
