<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\Engagement\Contracts\RoleReferenceReader as EngagementRoleReferenceReader;
use App\Modules\Lifecycle\Contracts\RoleReferenceReader as LifecycleRoleReferenceReader;
use App\Modules\Workflow\Contracts\RoleReferenceReader as WorkflowRoleReferenceReader;

final class RoleReferenceService
{
    public function __construct(
        private readonly WorkflowRoleReferenceReader $workflow,
        private readonly LifecycleRoleReferenceReader $lifecycle,
        private readonly EngagementRoleReferenceReader $engagement,
    ) {}

    /** @return array{workflow: int, lifecycle: int, engagement: int} */
    public function counts(string $roleCode): array
    {
        return [
            'workflow' => $this->workflow->countRoleReferences($roleCode),
            'lifecycle' => $this->lifecycle->countRoleReferences($roleCode),
            'engagement' => $this->engagement->countRoleReferences($roleCode),
        ];
    }
}
