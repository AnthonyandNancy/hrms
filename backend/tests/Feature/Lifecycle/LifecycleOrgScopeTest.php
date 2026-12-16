<?php

declare(strict_types=1);

namespace Tests\Feature\Lifecycle;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Lifecycle\Models\LifecycleIntent;
use App\Modules\Lifecycle\Models\LifecycleTask;
use App\Modules\Organization\Authorization\EloquentOrganizationScopeDirectory;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\Workflow\Enums\CaseEffectStatus;
use App\Modules\Workflow\Enums\CaseStatus;
use App\Modules\Workflow\Models\CaseModel;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\LifecycleTestCase;
use Tests\Support\TestPrincipal;

/**
 * Step 6a / BUG-0157: ORG_UNIT lifecycle readers see only their authorized
 * organization's cases and checklist rows.
 */
final class LifecycleOrgScopeTest extends LifecycleTestCase
{
    public function test_org_unit_specialist_reads_only_authorized_lifecycle_cases_and_checklists(): void
    {
        [$inEmployment, $inOrg, $outOrg, $outEmployment] = $this->scopedEmployments();
        $inCaseId = 8101;
        $outCaseId = 8102;
        foreach ([[$inCaseId, (int) $inEmployment->id], [$outCaseId, (int) $outEmployment->id]] as [$caseId, $employmentId]) {
            CaseModel::query()->forceCreate([
                'id' => $caseId,
                'case_no' => 'SCOPE-CASE-'.$caseId,
                'type' => 'ASSIGNMENT_CHANGE',
                'subject_type' => 'employment',
                'subject_id' => $employmentId,
                'title' => 'Synthetic scoped lifecycle case',
                'payload_json' => [],
                'status' => CaseStatus::SUBMITTED,
                'effect_status' => CaseEffectStatus::NONE,
                'requester_user_id' => 10,
                'template_id' => null,
                'template_version' => 1,
                'template_snapshot_json' => [],
                'business_date' => '2026-11-23',
                'submitted_at' => $this->clock->now(),
            ]);
            $this->intent($caseId, $employmentId);
        }
        LifecycleTask::query()->create([
            'case_id' => $inCaseId,
            'employment_id' => (int) $inEmployment->id,
            'task_code' => 'DOC',
            'title' => 'Synthetic in-scope task',
            'status' => LifecycleTask::STATUS_PENDING,
            'required' => true,
            'assignee_role' => 'HR',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
            'source_id' => $inCaseId,
        ]);
        LifecycleTask::query()->create([
            'case_id' => $outCaseId,
            'employment_id' => (int) $outEmployment->id,
            'task_code' => 'DOC',
            'title' => 'Synthetic out-of-scope task',
            'status' => LifecycleTask::STATUS_PENDING,
            'required' => true,
            'assignee_role' => 'HR',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
            'source_id' => $outCaseId,
        ]);

        $this->useRealAuthorization((int) $inOrg->id);

        $list = $this->getJson('/v1/lifecycle/cases?kind=all')->assertOk();
        $caseIds = array_column($list->json('data.items'), 'case_id');
        $this->assertContains($inCaseId, $caseIds);
        $this->assertNotContains($outCaseId, $caseIds);

        $this->getJson("/v1/lifecycle/cases/{$inCaseId}")->assertOk();
        $this->getJson("/v1/lifecycle/cases/{$outCaseId}")->assertNotFound();
        $this->getJson("/v1/employees/{$inEmployment->id}/onboarding-checklist")->assertOk();
        $this->getJson("/v1/employees/{$outEmployment->id}/onboarding-checklist")->assertNotFound();
    }

    /**
     * @return array{0: \App\Modules\People\Models\Employment, 1: \App\Modules\Organization\Models\OrgUnit, 2: \App\Modules\Organization\Models\OrgUnit, 3: \App\Modules\People\Models\Employment}
     */
    private function scopedEmployments(): array
    {
        $inOrg = $this->peopleScenario->orgUnit('SCOPE-IN-ORG');
        $outOrg = $this->peopleScenario->orgUnit('SCOPE-OUT-ORG');
        $inEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic In Scope']), 'SCOPE-IN-1');
        $outEmployment = $this->peopleScenario->employment($this->peopleScenario->person(['legal_name' => 'Synthetic Out Scope']), 'SCOPE-OUT-1');
        $this->peopleScenario->assignment($inEmployment, $inOrg);
        $this->peopleScenario->assignment($outEmployment, $outOrg);

        return [$inEmployment, $inOrg, $outOrg, $outEmployment];
    }

    private function intent(int $caseId, int $employmentId): LifecycleIntent
    {
        return LifecycleIntent::query()->create([
            'case_id' => $caseId,
            'case_type' => 'ASSIGNMENT_CHANGE',
            'status' => 'SUBMITTED',
            'subject_type' => 'employment',
            'subject_id' => $employmentId,
            'intent_json' => [],
            'employment_id' => $employmentId,
            'planned_effective_on' => '2026-12-01',
            'recorded_at' => $this->clock->now(),
            'created_at' => $this->clock->now(),
        ]);
    }

    private function useRealAuthorization(int $orgUnitId): void
    {
        $this->app->bind(PersonEmploymentDirectory::class, EloquentPersonEmploymentDirectory::class);
        $this->app->bind(OrganizationScopeDirectory::class, EloquentOrganizationScopeDirectory::class);
        $this->app->forgetInstance(Authorizer::class);
        $this->app->forgetInstance(CapabilityAuthorizer::class);
        $this->app['router']->aliasMiddleware('capability', \App\Modules\IAM\Http\Middleware\RequireCapability::class);
        config(['iam.mfa.enabled' => false]);

        $user = User::factory()->create([
            'auth_version' => 1,
            'status' => User::STATUS_ACTIVE,
            'mfa_enrolled_at' => $this->clock->now(),
        ]);
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor(AnchorType::ORG_UNIT, $orgUnitId, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'lifecycle.case.read',
                'purpose_code' => 'TEST_LIFECYCLE_SCOPE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);

        $principal = new TestPrincipal(userId: (int) $user->id, employmentId: null, authVersion: 1, mfa: true);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
        $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
    }
}
