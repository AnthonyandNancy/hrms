<?php

declare(strict_types=1);

namespace App\Modules\Talent\Console;

use App\Modules\Talent\Services\PerformanceService;
use App\Modules\Talent\Services\RecruitmentService;
use Illuminate\Console\Command;

final class SeedTalentWorkflowTemplatesCommand extends Command
{
    protected $signature = 'talent:seed-workflow-templates';

    protected $description = 'Ensure recruitment and performance appeal workflow templates are published';

    public function handle(RecruitmentService $recruitment, PerformanceService $performance): int
    {
        $recruitment->ensureRecruitmentTemplates();
        $performance->ensureAppealTemplate();
        $this->info('Talent workflow templates are ready.');

        return self::SUCCESS;
    }
}
