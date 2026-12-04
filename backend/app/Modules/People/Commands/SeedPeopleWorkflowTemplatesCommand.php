<?php

declare(strict_types=1);

namespace App\Modules\People\Commands;

use App\Modules\People\Services\EmployeeChangeWorkflowService;
use Illuminate\Console\Command;

final class SeedPeopleWorkflowTemplatesCommand extends Command
{
    protected $signature = 'people:seed-workflow-templates';

    protected $description = 'Ensure the employee profile change workflow template is published';

    public function handle(EmployeeChangeWorkflowService $workflow): int
    {
        $workflow->ensureTemplate();
        $this->info('People workflow templates are ready.');

        return self::SUCCESS;
    }
}
