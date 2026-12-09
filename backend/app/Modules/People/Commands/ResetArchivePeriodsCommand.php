<?php

declare(strict_types=1);

namespace App\Modules\People\Commands;

use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use Illuminate\Console\Command;

/**
 * Drops People's derived archive facts before a demo reseed. The archive
 * intervals are rebuilt from the employment archive flag, so both are cleared
 * together; the owning module performs the write so Platform never touches a
 * People table.
 */
final class ResetArchivePeriodsCommand extends Command
{
    protected $signature = 'people:reset-archive-periods';

    protected $description = 'Clear People archive intervals and employment archive flags before a demo reseed';

    public function handle(EmploymentArchiveDirectory $archives): int
    {
        $deleted = $archives->resetDerivedFacts();

        $this->info("PASS: people:reset-archive-periods deleted={$deleted}");

        return self::SUCCESS;
    }
}
