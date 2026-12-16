<?php

declare(strict_types=1);

namespace App\Modules\People\Commands;

use App\Modules\IAM\Contracts\DemoUserDirectory;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\EmploymentUserLink;
use App\Shared\Time\AsOfQuery;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Illuminate\Console\Command;

/**
 * Local-demo provisioning for MANAGER_OF_SUBJECT approval lines.
 *
 * Synthetic demo/migrated employments can have a manager assignment whose
 * manager employment has no IAM account link, so workflow submission fails
 * closed with WORKFLOW_ASSIGNEE_UNRESOLVED (BUG-0134). This explicit
 * non-production command links an existing demo approver account to each
 * manager employment that currently has no active link. It never creates IAM
 * users, never widens the workflow resolution contract, and never makes an
 * already-linked manager employment ambiguous.
 */
final class SeedDemoApproversCommand extends Command
{
    protected $signature = 'people:seed-demo-approvers
        {--username=demo.manager : Existing synthetic demo account to link as approver}
        {--as-of=2026-12-15 : Business date used to evaluate assignments and active links}';

    protected $description = 'Link the demo approver account to unlinked manager employments (local only, idempotent)';

    public function handle(Clock $clock, DemoUserDirectory $demoUsers): int
    {
        if (app()->environment('production')) {
            $this->error('people:seed-demo-approvers is refused in production.');

            return self::FAILURE;
        }

        $username = trim((string) $this->option('username'));
        $asOf = trim((string) $this->option('as-of'));

        try {
            $asOf = BusinessDate::from($asOf)->value();
        } catch (\Throwable) {
            $this->error('--as-of must be a valid business date (YYYY-MM-DD).');

            return self::INVALID;
        }

        $userId = $demoUsers->userIdForUsername($username);

        if ($userId === null) {
            $this->error("Demo account [{$username}] does not exist. Run iam:seed-demo first.");

            return self::FAILURE;
        }

        // Manager employments are the assignment owners referenced by another
        // valid assignment's manager_assignment_id today. People owns both
        // tables; no cross-module write happens here.
        $managerAssignmentIds = Assignment::query()
            ->whereNotNull('manager_assignment_id')
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $asOf))
            ->orderBy('manager_assignment_id')
            ->pluck('manager_assignment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->unique()
            ->values()
            ->all();

        if ($managerAssignmentIds === []) {
            $this->warn('No manager assignments exist on '.$asOf.'; nothing to link.');

            return self::SUCCESS;
        }

        $managerEmploymentIds = Assignment::query()
            ->whereIn('id', $managerAssignmentIds)
            ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $asOf))
            ->orderBy('employment_id')
            ->pluck('employment_id')
            ->map(static fn (mixed $id): int => (int) $id)
            ->unique()
            ->values()
            ->all();

        $linked = 0;
        $already = 0;
        $conflicts = 0;

        foreach ($managerEmploymentIds as $employmentId) {
            $activeLinks = EmploymentUserLink::query()
                ->where('employment_id', $employmentId)
                ->tap(fn ($query) => AsOfQuery::whereValidOn($query, $asOf))
                ->orderBy('user_id')
                ->get();

            if ($activeLinks->count() > 0) {
                $activeUserIds = $activeLinks->pluck('user_id')
                    ->map(static fn (mixed $id): int => (int) $id)
                    ->unique()
                    ->values();

                if ($activeUserIds->count() === 1 && (int) $activeUserIds->first() === $userId) {
                    $already++;
                } else {
                    // Never add a second account to a manager employment:
                    // MANAGER_OF_SUBJECT would become ambiguous and fail closed.
                    $conflicts++;
                    $this->warn(sprintf(
                        'Skipped manager employment %d: already linked to user(s) %s.',
                        $employmentId,
                        $activeUserIds->implode(','),
                    ));
                }

                continue;
            }

            EmploymentUserLink::query()->updateOrCreate(
                [
                    'user_id' => $userId,
                    'employment_id' => $employmentId,
                    'valid_from' => '2026-01-01',
                    'link_purpose' => EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
                ],
                [
                    'valid_to' => '9999-12-31',
                    'recorded_at' => $clock->now(),
                    'source_type' => 'DEMO_APPROVER_SEED',
                    'link_purpose' => EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
                ],
            );
            $linked++;
        }

        $this->info(sprintf(
            'people:seed-demo-approvers complete: user=%d linked=%d already=%d skipped=%d',
            $userId,
            $linked,
            $already,
            $conflicts,
        ));

        return self::SUCCESS;
    }
}
