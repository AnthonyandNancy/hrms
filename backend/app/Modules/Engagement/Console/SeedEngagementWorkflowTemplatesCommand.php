<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Console;

use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use Illuminate\Console\Command;

final class SeedEngagementWorkflowTemplatesCommand extends Command
{
    protected $signature = 'engagement:seed-workflow-templates';

    protected $description = 'Ensure the notice approval workflow template is published';

    public function handle(NoticeApprovalPort $approval): int
    {
        $approval->ensureTemplate();
        $this->info('Engagement workflow templates are ready.');

        return self::SUCCESS;
    }
}
