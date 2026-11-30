<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Support\Facades\Artisan;

/**
 * Deprecated compatibility entry point. It delegates to the same publication
 * path as iam:sync-catalog and never rewrites roles, role grants or members.
 */
final class SyncCapabilitiesCommand extends Command
{
    protected $signature = 'iam:sync-capabilities';

    protected $description = 'Deprecated alias for iam:sync-catalog; does not write ordinary roles';

    public function handle(): int
    {
        $this->warn('iam:sync-capabilities is deprecated; delegate to iam:sync-catalog instead.');

        $exitCode = Artisan::call('iam:sync-catalog', [
            '--reason' => 'legacy iam:sync-capabilities alias',
        ]);

        $output = trim(Artisan::output());

        if ($output !== '') {
            $this->output->write($output.PHP_EOL);
        }

        return $exitCode;
    }
}
