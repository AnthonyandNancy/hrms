<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\SessionManager;
use App\Modules\Talent\Models\Requisition;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Http\Request;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\PeopleScenario;

/**
 * Step 6b / BUG-0151: RECRUITER with an ORG_UNIT grant can use the requisition
 * read/export/create/update/close endpoints, but never for another org unit.
 */
final class RecruitmentOrgUnitScopeTest extends AuthorizationTestSupport
{
    private PeopleScenario $peopleScenario;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        \App\Modules\IAM\Models\Role::query()->firstOrCreate(
            ['code' => 'HR_ADMIN'],
            ['name' => 'Synthetic HR approver role', 'purpose' => 'Recruitment approval fixture', 'status' => 'ACTIVE'],
        );
        $this->app->instance(\App\Modules\Workflow\Contracts\AssigneeDirectory::class, new class implements \App\Modules\Workflow\Contracts\AssigneeDirectory
        {
            public function managerUserIdForSubject(string $subjectType, int $subjectId, string $businessDate): ?int
            {
                return null;
            }

            public function managerUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate, int $caseId, int $requesterUserId, bool $assignedApproval = false): array
            {
                return [];
            }

            public function orgHeadUserIdsForSubject(string $subjectType, int $subjectId, string $businessDate): array
            {
                return [];
            }

            public function userIdsWithRole(string $roleCode, string $businessDate, ?int $assignedApprovalCaseId = null): array
            {
                return [20];
            }

            public function independentAdministratorIds(int $caseId, int $requesterUserId, string $businessDate): array
            {
                return [];
            }

            public function reassignmentCandidates(int $caseId, int $currentAssigneeId, string $businessDate): array
            {
                return [];
            }
        });
        $this->peopleScenario = new PeopleScenario($this->clock);
    }

    public function test_org_unit_recruiter_reads_exports_creates_updates_and_closes_only_in_scope_requisitions(): void
    {
        $root = $this->peopleScenario->orgUnit('REC-SCOPE-ROOT');
        $child = $this->peopleScenario->orgUnit('REC-SCOPE-CHILD', $root);
        $other = $this->peopleScenario->orgUnit('REC-SCOPE-OTHER');
        $this->organization->knownUnits = [
            (int) $root->id => true,
            (int) $child->id => true,
            (int) $other->id => true,
        ];
        $this->organization->descendants[(int) $root->id] = [(int) $root->id, (int) $child->id];

        $rootRow = $this->requisition((int) $root->id, 'REC-SCOPE-IN');
        $otherRow = $this->requisition((int) $other->id, 'REC-SCOPE-OUT');
        $this->actor(AnchorType::ORG_UNIT, (int) $root->id, [
            'recruitment.requisition.read',
            'recruitment.requisition.manage',
            'recruitment.requisition.export',
            'people.employee.read',
        ]);

        $list = $this->getJson('/v1/recruitment/requisitions')->assertOk();
        $ids = array_map('intval', array_column($list->json('data.items'), 'requisition_id'));
        $this->assertSame([(int) $rootRow->id], $ids);

        $export = $this->get('/v1/recruitment/requisitions/export')->assertOk();
        $csv = $export->streamedContent();
        $this->assertStringContainsString('REC-SCOPE-IN', $csv);
        $this->assertStringNotContainsString('REC-SCOPE-OUT', $csv);

        $created = $this->postJson('/v1/recruitment/requisitions', [
            'org_unit_id' => (int) $root->id,
            'requisition_no' => 'REC-SCOPE-CREATED',
            'title' => 'Synthetic scoped requisition',
            'headcount' => 1,
        ], ['Idempotency-Key' => 'rec-scope-create-in'])->assertCreated();
        $createdId = (int) $created->json('data.requisition_id');

        $this->postJson('/v1/recruitment/requisitions', [
            'org_unit_id' => (int) $other->id,
            'requisition_no' => 'REC-SCOPE-CREATE-OUT',
            'title' => 'Synthetic out-of-scope requisition',
            'headcount' => 1,
        ], ['Idempotency-Key' => 'rec-scope-create-out'])->assertNotFound();

        $this->patchJson("/v1/recruitment/requisitions/{$createdId}", [
            'title' => 'Synthetic scoped update',
        ], ['Idempotency-Key' => 'rec-scope-update-in'])->assertOk()
            ->assertJsonPath('data.title', 'Synthetic scoped update');

        $this->patchJson("/v1/recruitment/requisitions/{$otherRow->id}", [
            'title' => 'Synthetic out-of-scope update',
        ], ['Idempotency-Key' => 'rec-scope-update-out'])->assertNotFound();

        $this->patchJson("/v1/recruitment/requisitions/{$rootRow->id}", [
            'org_unit_id' => (int) $other->id,
        ], ['Idempotency-Key' => 'rec-scope-move-out'])->assertNotFound();

        $this->postJson("/v1/recruitment/requisitions/{$createdId}/close", [
            'reason' => 'Synthetic scoped closure.',
        ], ['Idempotency-Key' => 'rec-scope-close-in'])->assertOk()
            ->assertJsonPath('data.status', 'CLOSED');

        $this->postJson("/v1/recruitment/requisitions/{$otherRow->id}/close", [
            'reason' => 'Synthetic out-of-scope closure.',
        ], ['Idempotency-Key' => 'rec-scope-close-out'])->assertNotFound();
    }

    public function test_export_scope_intersects_export_and_read_capabilities(): void
    {
        $inOrg = $this->peopleScenario->orgUnit('REC-EXP-IN');
        $outOrg = $this->peopleScenario->orgUnit('REC-EXP-OUT');
        $in = $this->requisition((int) $inOrg->id, 'REC-EXP-IN-ROW');
        $out = $this->requisition((int) $outOrg->id, 'REC-EXP-OUT-ROW');

        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $this->bindCapability($user, 'recruitment.requisition.read', AnchorType::COMPANY, null);
        $this->bindCapability($user, 'recruitment.requisition.export', AnchorType::ORG_UNIT, (int) $inOrg->id);
        $this->authenticate($user);

        $csv = $this->get('/v1/recruitment/requisitions/export')->assertOk()->streamedContent();
        $this->assertStringContainsString('REC-EXP-IN-ROW', $csv);
        $this->assertStringNotContainsString('REC-EXP-OUT-ROW', $csv);
    }

    /**
     * @param  list<string>  $capabilities
     */
    private function actor(AnchorType $anchor, ?int $anchorId, array $capabilities): User
    {
        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        foreach ($capabilities as $capability) {
            $this->bindCapability($user, $capability, $anchor, $anchorId);
        }
        $this->authenticate($user);

        return $user;
    }

    private function bindCapability(User $user, string $capability, AnchorType $anchor, ?int $anchorId): AuthorityBinding
    {
        return AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, 1)
            ->anchor($anchor, $anchorId, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => $capability,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
                'source_type' => 'TEST',
                'purpose_code' => 'SYNTHETIC_RECRUITMENT_SCOPE',
            ]);
    }

    private function authenticate(User $user): void
    {
        $issued = app(SessionManager::class)->issue($user, Request::create('/v1/recruitment/requisitions', 'POST'));
        $this->withHeader('X-CSRF-Token', $issued['csrf_token']);
        $principal = $this->actingAsUser($user, sessionId: (string) $issued['session']->id);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);
    }

    private function requisition(int $orgUnitId, string $number): Requisition
    {
        return Requisition::query()->create([
            'org_unit_id' => $orgUnitId,
            'requisition_no' => $number,
            'title' => 'Synthetic scoped requisition',
            'headcount' => 1,
            'status' => 'OPEN',
            'recorded_at' => $this->clock->now(),
        ]);
    }
}
