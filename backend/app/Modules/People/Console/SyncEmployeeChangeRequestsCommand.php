<?php

declare(strict_types=1);

namespace App\Modules\People\Console;

use App\Modules\People\Services\EmployeeChangeRequestProjectionService;
use Illuminate\Console\Command;

final class SyncEmployeeChangeRequestsCommand extends Command
{
    protected $signature = 'people:sync-employee-change-requests {--all : Backfill all linked history}';

    protected $description = 'Synchronize employee change approval and effect facts';

    public function handle(EmployeeChangeRequestProjectionService $projection): int
    {
        $summary = $projection->synchronize((bool) $this->option('all'));
        $this->info(sprintf('scanned=%d changed=%d missing=%d conflicts=%d',
            $summary['scanned'], $summary['changed'], $summary['missing'], $summary['conflicts']));

        return self::SUCCESS;
    }
}
