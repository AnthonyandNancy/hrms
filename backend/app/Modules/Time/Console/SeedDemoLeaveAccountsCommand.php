<?php

declare(strict_types=1);

namespace App\Modules\Time\Console;

use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Time\Models\LeaveLedgerEntry;
use App\Modules\Time\Models\LeaveType;
use App\Modules\Time\Services\LeaveAccountService;
use App\Modules\Time\Services\LeaveLedgerService;
use App\Shared\Time\BusinessDate;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Local-demo opening balances. The audited demo dataset created demo
 * employments without the annual leave account/opening grant that the
 * migration dataset received from `leave_openings` (BUG-0135). This explicit,
 * non-production command opens the real Time-owned account and appends the
 * immutable opening GRANT through LeaveLedgerService; it never runs on read
 * paths and never invents an entitlement when the ANNUAL type is unset.
 */
final class SeedDemoLeaveAccountsCommand extends Command
{
    /** @var list<string> */
    private const DEFAULT_EMPLOYEE_NUMBERS = [
        'DEMO-0001',
        'DEMO-0002',
        'DEMO-0003',
        'DEMO-0004',
        'DEMO-0005',
        'DEMO-0006',
    ];

    protected $signature = 'time:seed-demo
        {--employee-no=* : Explicit synthetic employee numbers to seed}
        {--annual-days= : Opening annual leave days; defaults to the ANNUAL entitlement}
        {--as-of=2026-01-01 : Opening effective date (YYYY-MM-DD)}';

    protected $description = 'Open synthetic demo annual leave accounts and opening balances (local only, idempotent)';

    public function handle(
        PeopleDirectory $people,
        LeaveAccountService $accounts,
        LeaveLedgerService $ledger,
    ): int {
        if (app()->environment('production')) {
            $this->error('time:seed-demo is refused in production.');

            return self::FAILURE;
        }

        $asOf = trim((string) $this->option('as-of'));

        try {
            $asOf = BusinessDate::from($asOf)->value();
        } catch (\Throwable) {
            $this->error('--as-of must be a valid business date (YYYY-MM-DD).');

            return self::INVALID;
        }

        $annual = LeaveType::query()
            ->where('code', 'ANNUAL')
            ->where('status', 'ACTIVE')
            ->first();

        if ($annual === null) {
            $this->error('ANNUAL leave type is missing. Run time:seed-leave-types first.');

            return self::FAILURE;
        }

        $daysOption = $this->option('annual-days');
        $daysRaw = $daysOption !== null && $daysOption !== ''
            ? trim((string) $daysOption)
            : trim((string) ($annual->annual_entitlement_days ?? ''));

        if ($daysRaw === '' || ! preg_match('/^\d{1,3}(\.\d{1,2})?$/', $daysRaw)) {
            $this->error('ANNUAL entitlement is not configured. Supply --annual-days or configure the ANNUAL leave type.');

            return self::FAILURE;
        }

        $days = (float) $daysRaw;

        if ($days <= 0) {
            $this->error('--annual-days must be greater than zero.');

            return self::INVALID;
        }

        /** @var list<string> $option */
        $option = (array) $this->option('employee-no');
        $employeeNumbers = $option === [] ? self::DEFAULT_EMPLOYEE_NUMBERS : array_values(array_unique(array_map(
            static fn (mixed $value): string => trim((string) $value),
            $option,
        )));

        $seeded = 0;
        $skipped = 0;
        $missing = [];

        foreach ($employeeNumbers as $employeeNo) {
            if ($employeeNo === '') {
                continue;
            }

            $employmentId = $people->employmentIdByEmployeeNo($employeeNo);

            if ($employmentId === null) {
                $missing[] = $employeeNo;

                continue;
            }

            $snapshot = $people->employmentSnapshot($employmentId, $asOf);

            if ($snapshot === null || $snapshot->archived) {
                $missing[] = $employeeNo;

                continue;
            }

            $minutes = (int) round($days * $accounts->standardDayMinutes($employmentId, $asOf));

            if ($minutes <= 0) {
                continue;
            }

            $sourceId = 'DEMO:ANNUAL:'.$employeeNo.':'.$asOf;

            $created = DB::transaction(function () use ($accounts, $ledger, $employmentId, $annual, $asOf, $minutes, $sourceId): bool {
                $accounts->ensureAccount($employmentId, (int) $annual->id, $asOf);

                if (LeaveLedgerEntry::query()
                    ->where('employment_id', $employmentId)
                    ->where('leave_type_id', (int) $annual->id)
                    ->where('account', 'GRANT')
                    ->where('source_type', 'DEMO_OPENING')
                    ->where('source_id', $sourceId)
                    ->exists()) {
                    return false;
                }

                // LeaveLedgerService::grant is idempotent on
                // (employment, type, source_type, source_id, account), so a
                // re-run returns the existing opening entry.
                $ledger->grant(
                    employmentId: $employmentId,
                    leaveTypeId: (int) $annual->id,
                    minutes: $minutes,
                    businessDate: $asOf,
                    sourceType: 'DEMO_OPENING',
                    sourceId: $sourceId,
                    reason: '合成演示期初年假余额（非真实人事数据）',
                    effectiveOn: $asOf,
                );

                return true;
            });

            if ($created) {
                $seeded++;
            } else {
                $skipped++;
            }
        }

        if ($seeded === 0 && $missing !== [] && count($missing) === count($employeeNumbers)) {
            $this->error('No matching demo employments were found for: '.implode(', ', $missing));

            return self::FAILURE;
        }

        if ($missing !== []) {
            $this->warn('Skipped missing or inactive demo employments: '.implode(', ', $missing));
        }

        $this->info(sprintf('time:seed-demo complete: employees=%d missing=%d annual_type=%d', $seeded, count($missing), (int) $annual->id));

        return self::SUCCESS;
    }
}
