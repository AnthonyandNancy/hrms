<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use App\Modules\IAM\Services\V27IamMigrationPlanner;
use Illuminate\Console\Command;

final class MigrateV27IamCommand extends Command
{
    protected $signature = 'iam:migrate-v27
        {--dry-run : Print a read-only migration inventory and blocker list}
        {--backup-confirmed : Assert that an external restricted backup was verified}
        {--apply : Request migration apply; currently always blocked}
        {--reason= : Operator change-ticket or reason}';

    protected $description = 'Inventory V2.7 IAM migration readiness without writing data (apply is disabled)';

    public function handle(V27IamMigrationPlanner $planner): int
    {
        if ($this->option('apply')) {
            if (! $this->option('backup-confirmed')) {
                $this->error('BLOCKED: --apply requires --backup-confirmed. No data was changed.');

                return self::FAILURE;
            }
            $reason = trim((string) $this->option('reason'));
            if ($reason === '') {
                $this->error('BLOCKED: --apply requires a non-empty --reason. No data was changed.');

                return self::FAILURE;
            }
        } elseif ($this->option('backup-confirmed') || trim((string) $this->option('reason')) !== '') {
            $this->error('--backup-confirmed and --reason are only accepted with --apply. No data was changed.');

            return self::INVALID;
        }

        $plan = $planner->plan();
        $this->line('dry-run inventory='.json_encode($plan, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
        $this->line('status='.$plan['status'].' mutation_enabled=false');
        foreach ($plan['blocking_reasons'] as $reason) {
            $this->warn('BLOCKED: '.$reason);
        }

        if ($this->option('apply')) {
            $this->error('BLOCKED: MISSING_AUTHORITY_MAP; apply path is deliberately disabled. The plan is read-only; no data was changed.');

            return self::FAILURE;
        }

        $this->info('dry-run complete; no database writes performed.');

        return self::SUCCESS;
    }
}
