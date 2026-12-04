<?php

declare(strict_types=1);

namespace App\Shared\Health;

interface WorkflowAssigneeConfiguration
{
    public function isConfigured(string $date): bool;
}
