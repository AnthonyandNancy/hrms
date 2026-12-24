<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Providers;

use App\Modules\People\Contracts\ApproverEmploymentDirectory;
use App\Modules\Time\Contracts\LeaveRequestReader;
use App\Modules\Workflow\Authorization\EloquentCaseMembershipDirectory;
use App\Modules\Workflow\Contracts\ActorDirectory;
use App\Modules\Workflow\Contracts\AssigneeDirectory;
use App\Modules\Workflow\Contracts\AssigneeEligibility;
use App\Modules\Workflow\Contracts\CaseCommandPort;
use App\Modules\Workflow\Contracts\CaseDecisionPort;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use App\Modules\Workflow\Contracts\EffectHandler;
use App\Modules\Workflow\Contracts\MigrationRoleReferenceReader;
use App\Modules\Workflow\Contracts\PayrollApprovalWorkflow;
use App\Modules\Workflow\Contracts\PublishedTemplateVersionPort;
use App\Modules\Workflow\Contracts\ReportingApprovalDirectory;
use App\Modules\Workflow\Contracts\RoleReferenceReader;
use App\Modules\Workflow\Contracts\WorkflowCaseGateway;
use App\Modules\Workflow\Contracts\WorkflowDelegationRevoker;
use App\Modules\Workflow\Contracts\WorkflowPrincipalResolver;
use App\Modules\Workflow\Domain\EffectRegistry;
use App\Modules\Workflow\Services\CaseCommandService;
use App\Modules\Workflow\Services\CaseDecisionService;
use App\Modules\Workflow\Services\DefaultActorDirectory;
use App\Modules\Workflow\Services\DefaultAssigneeDirectory;
use App\Modules\Workflow\Services\DefaultWorkflowPrincipalResolver;
use App\Modules\Workflow\Services\DomainEffectHandlerAdapter;
use App\Modules\Workflow\Services\EloquentRoleReferenceReader;
use App\Modules\Workflow\Services\EmploymentAssigneeEligibility;
use App\Modules\Workflow\Services\MigrationRoleReferenceReaderService;
use App\Modules\Workflow\Services\NullEffectHandler;
use App\Modules\Workflow\Services\PayrollApprovalEffectHandler;
use App\Modules\Workflow\Services\PayrollApprovalWorkflowService;
use App\Modules\Workflow\Services\PublishedTemplateVersionService;
use App\Modules\Workflow\Services\ReportingApprovalDirectoryService;
use App\Modules\Workflow\Services\WorkflowCaseGatewayService;
use App\Modules\Workflow\Services\WorkflowDelegationRevocationService;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Support\ServiceProvider;

final class WorkflowServiceProvider extends ServiceProvider
{
    /**
     * Effect handlers are registered here so the catalog is code-owned. Task 5+
     * replaces or extends these bindings with domain-specific handlers.
     *
     * @var list<class-string<EffectHandler>>
     */
    public const DEFAULT_EFFECT_HANDLERS = [
        NullEffectHandler::class,
        PayrollApprovalEffectHandler::class,
    ];

    /**
     * Contract-only handlers registered by domain modules. They are adapted
     * inside Workflow so no domain module imports Workflow models.
     *
     * @var list<class-string<DomainEffectHandler>>
     */
    public const DEFAULT_DOMAIN_EFFECT_HANDLERS = [];

    /**
     * Explicit effect type catalog. Unknown types in a template are rejected
     * before a Decision is committed.
     *
     * @var list<string>
     */
    public const DEFAULT_EFFECT_TYPES = [
        'workflow.noop',
        'workflow.notify.external',
        'workflow.assignment.activate',
        'workflow.leave.reserve',
        'workflow.contract.renew',
        'workflow.payroll.publish',
        'time.leave.apply',
        'time.leave.reverse',
    ];

    public function register(): void
    {
        $this->app->bind(MigrationRoleReferenceReader::class, MigrationRoleReferenceReaderService::class);
        $this->app->bindIf(ActorDirectory::class, DefaultActorDirectory::class);
        $this->app->bindIf(AssigneeDirectory::class, DefaultAssigneeDirectory::class);
        $this->app->bind(AssigneeEligibility::class, static function (Application $app): EmploymentAssigneeEligibility {
            return new EmploymentAssigneeEligibility(
                $app->make(AccessSubjectStateDirectory::class),
                $app->make(PersonEmploymentDirectory::class),
                $app->make(ApproverEmploymentDirectory::class),
                // The Time read adapter also depends on Workflow decision services.
                static fn (): LeaveRequestReader => $app->make(LeaveRequestReader::class),
            );
        });
        $this->app->bindIf(WorkflowPrincipalResolver::class, DefaultWorkflowPrincipalResolver::class);
        $this->app->bind(CaseCommandPort::class, CaseCommandService::class);
        $this->app->bind(CaseDecisionPort::class, CaseDecisionService::class);
        $this->app->bind(WorkflowCaseGateway::class, WorkflowCaseGatewayService::class);
        $this->app->bind(PublishedTemplateVersionPort::class, PublishedTemplateVersionService::class);
        $this->app->bind(WorkflowDelegationRevoker::class, WorkflowDelegationRevocationService::class);
        $this->app->bind(PayrollApprovalWorkflow::class, PayrollApprovalWorkflowService::class);
        $this->app->bind(RoleReferenceReader::class, EloquentRoleReferenceReader::class);
        $this->app->bindIf(ReportingApprovalDirectory::class, ReportingApprovalDirectoryService::class);
        if (! $this->app->environment('testing')) {
            $this->app->bind(CaseMembershipDirectory::class, EloquentCaseMembershipDirectory::class);
        }

        $this->app->singleton(EffectRegistry::class, function (Application $app): EffectRegistry {
            $handlers = [];

            foreach (self::DEFAULT_EFFECT_HANDLERS as $handlerClass) {
                $handlers[] = static fn (): EffectHandler => $app->make($handlerClass);
            }

            foreach ((array) config('workflow.effect_handlers', []) as $handlerClass) {
                if (is_string($handlerClass) && ! in_array($handlerClass, self::DEFAULT_EFFECT_HANDLERS, true)) {
                    $handlers[] = static fn (): EffectHandler => $app->make($handlerClass);
                }
            }

            foreach ((array) config('workflow.domain_effect_handlers', []) as $key => $handlerClass) {
                if (is_string($handlerClass)) {
                    // Lazy: resolving a domain handler here would construct the
                    // People profile service while Workflow itself is being
                    // resolved, creating a container cycle. The declared type
                    // lets the registry validate ownership without resolving.
                    $declaredType = is_string($key) ? $key : null;
                    $handlers[] = static fn (): EffectHandler => new DomainEffectHandlerAdapter($handlerClass, $declaredType);
                }
            }

            $types = array_values(array_unique([
                ...self::DEFAULT_EFFECT_TYPES,
                ...(array) config('workflow.effect_types', []),
            ]));

            return new EffectRegistry($handlers, $types);
        });
    }
}
