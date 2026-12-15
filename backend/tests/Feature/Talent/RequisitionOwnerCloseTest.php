<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Talent\EffectHandlers\OfferApprovalEffectHandler;
use App\Modules\Talent\EffectHandlers\RequisitionApprovalEffectHandler;
use App\Modules\Talent\Models\Candidate;
use App\Modules\Talent\Models\CandidateApplication;
use App\Modules\Talent\Models\Interview;
use App\Modules\Talent\Models\Offer;
use App\Modules\Talent\Models\Requisition;
use App\Modules\Talent\Models\RequisitionOpening;
use App\Modules\Talent\Services\RequisitionOpeningService;
use App\Modules\Workflow\Contracts\DomainEffectCommand;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldSet;
use App\Shared\Authorization\ResourceRef;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Observability\AuditRecorder;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Tests\Support\TalentTestCase;

final class RequisitionOwnerCloseTest extends TalentTestCase
{
    public function test_owner_schema_is_nullable_indexed_and_references_employment_without_cascade_deletion(): void
    {
        $this->assertTrue(Schema::hasColumn('recruitment_requisitions', 'owner_employment_id'));

        $columns = array_column(Schema::getColumns('recruitment_requisitions'), null, 'name');
        $this->assertTrue($columns['owner_employment_id']['nullable']);
        $this->assertNotEmpty(array_filter(
            Schema::getIndexes('recruitment_requisitions'),
            static fn (array $index): bool => $index['columns'] === ['owner_employment_id'],
        ));
        $foreignKeys = array_values(array_filter(
            Schema::getForeignKeys('recruitment_requisitions'),
            static fn (array $foreign): bool => $foreign['columns'] === ['owner_employment_id'],
        ));
        $this->assertCount(1, $foreignKeys);
        $this->assertSame('employments', $foreignKeys[0]['foreign_table']);
        $this->assertSame(['id'], $foreignKeys[0]['foreign_columns']);
        $this->assertNotSame('cascade', strtolower($foreignKeys[0]['on_delete']));
    }

    public function test_nullable_owner_is_not_defaulted_to_the_management_actor(): void
    {
        $org = $this->peopleScenario->orgUnit('OWNER-NULL-ORG');
        $actorEmployment = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-ACTOR');
        $this->peopleScenario->assignment($actorEmployment, $org);
        $this->actAs(10, (int) $actorEmployment->id);

        foreach ([[], ['owner_employment_id' => null]] as $index => $ownerInput) {
            $created = $this->postJson('/v1/recruitment/requisitions', [
                ...$this->input((int) $org->id, 'OWNER-NULL-'.$index),
                ...$ownerInput,
            ], ['Idempotency-Key' => 'owner-null-'.$index])
                ->assertCreated()
                ->assertJsonStructure(['data' => ['owner_employment_id']])
                ->assertJsonPath('data.owner_employment_id', null);

            $this->assertDatabaseHas('recruitment_requisitions', [
                'id' => (int) $created->json('data.requisition_id'),
                'owner_employment_id' => null,
            ]);
        }
    }

    public function test_owner_without_an_account_is_saved_and_read_back_without_changing_actor_or_approver(): void
    {
        $org = $this->peopleScenario->orgUnit('OWNER-SAVE-ORG');
        $owner = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-NO-ACCOUNT');
        $this->peopleScenario->assignment($owner, $org);
        $users = DB::table('users')->count();
        $links = DB::table('employment_user_links')->count();

        $created = $this->postJson('/v1/recruitment/requisitions', [
            ...$this->input((int) $org->id, 'OWNER-SAVE'),
            'owner_employment_id' => (int) $owner->id,
        ], ['Idempotency-Key' => 'owner-save'])
            ->assertCreated()
            ->assertJsonPath('data.owner_employment_id', (int) $owner->id);

        $id = (int) $created->json('data.requisition_id');
        $caseId = (int) $created->json('data.case_id');
        $this->assertDatabaseHas('recruitment_requisitions', ['id' => $id, 'owner_employment_id' => (int) $owner->id]);
        $this->getJson('/v1/recruitment/requisitions?search=OWNER-SAVE')
            ->assertOk()
            ->assertJsonPath('data.items.0.owner_employment_id', (int) $owner->id);
        $this->assertDatabaseHas('cases', ['id' => $caseId, 'requester_user_id' => 10]);
        $this->assertDatabaseHas('workflow_tasks', ['case_id' => $caseId, 'assignee_user_id' => 20]);
        $this->assertSame($users, DB::table('users')->count());
        $this->assertSame($links, DB::table('employment_user_links')->count());
        $this->assertSame(0, DB::table('employment_user_links')->where('employment_id', $owner->id)->count());
    }

    public function test_owner_can_be_assigned_by_patch_and_explicitly_cleared_without_erasing_history(): void
    {
        $requisition = $this->approvedRequisition('OWNER-PATCH');
        $owner = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-PATCH-EMP');
        $org = \App\Modules\Organization\Models\OrgUnit::query()->findOrFail($requisition->org_unit_id);
        $this->peopleScenario->assignment($owner, $org);

        $this->patchJson("/v1/recruitment/requisitions/{$requisition->id}", [
            'owner_employment_id' => (int) $owner->id,
        ], ['Idempotency-Key' => 'owner-patch-save'])
            ->assertOk()
            ->assertJsonPath('data.owner_employment_id', (int) $owner->id);
        $this->assertSame((int) $owner->id, $requisition->fresh()->getAttribute('owner_employment_id'));

        $this->patchJson("/v1/recruitment/requisitions/{$requisition->id}", [
            'title' => 'Synthetic changed requisition',
        ], ['Idempotency-Key' => 'owner-patch-omitted'])
            ->assertOk()
            ->assertJsonPath('data.owner_employment_id', (int) $owner->id);

        $this->patchJson("/v1/recruitment/requisitions/{$requisition->id}", [
            'owner_employment_id' => null,
        ], ['Idempotency-Key' => 'owner-patch-clear'])
            ->assertOk()
            ->assertJsonStructure(['data' => ['owner_employment_id']])
            ->assertJsonPath('data.owner_employment_id', null);
        $this->assertNull($requisition->fresh()->getAttribute('owner_employment_id'));
        $this->assertDatabaseHas('employments', ['id' => (int) $owner->id]);
        $this->assertSame(3, DB::table('audit_events')->where('action', 'talent.requisition.updated')->count());
    }

    public function test_unknown_archived_and_not_current_owners_are_rejected_before_any_business_write(): void
    {
        $org = $this->peopleScenario->orgUnit('OWNER-INVALID-ORG');
        $archived = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-ARCHIVED');
        $this->peopleScenario->assignment($archived, $org);
        $archived->forceFill(['archived_at' => $this->clock->now(), 'archived_by' => 10, 'archive_reason' => 'Synthetic archive'])->save();
        app(EmploymentArchiveDirectory::class)->open((int) $archived->id, '2026-11-23', 10, 'Synthetic archive');
        $future = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-FUTURE', ['valid_from' => '2027-01-01']);
        $expired = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-EXPIRED', ['valid_to' => '2026-11-23']);

        foreach ([999_999, (int) $archived->id, (int) $future->id, (int) $expired->id] as $index => $ownerId) {
            $before = $this->snapshot(['recruitment_requisitions', 'cases', 'workflow_tasks', 'audit_events', 'users', 'employment_user_links']);
            $this->postJson('/v1/recruitment/requisitions', [
                ...$this->input((int) $org->id, 'OWNER-INVALID-'.$index),
                'owner_employment_id' => $ownerId,
            ], ['Idempotency-Key' => 'owner-invalid-'.$index])
                ->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => ['owner_employment_id']]]);
            $this->assertSame($before, $this->snapshot(array_keys($before)));
        }
    }

    public function test_an_owner_outside_the_existing_employee_directory_read_scope_is_rejected(): void
    {
        $requisition = $this->approvedRequisition('OWNER-SCOPE');
        $otherOrg = $this->peopleScenario->orgUnit('OWNER-OTHER-ORG');
        $owner = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-OUTSIDE');
        $this->peopleScenario->assignment($owner, $otherOrg);
        $this->app->instance(Authorizer::class, new class($this->authorizer, (int) $requisition->org_unit_id) implements Authorizer
        {
            public function __construct(private readonly Authorizer $delegate, private readonly int $visibleOrgId) {}

            public function constrain(Builder $query, Principal $p, string $capability, string $businessDate): Builder
            {
                return $this->delegate->constrain($query, $p, $capability, $businessDate);
            }

            public function permits(Principal $p, string $capability, string $businessDate): bool
            {
                return $this->delegate->permits($p, $capability, $businessDate);
            }

            public function allows(Principal $p, string $capability, AnchorRef $anchor, string $businessDate): bool
            {
                if ($capability === 'people.employee.read') {
                    return in_array($anchor->type, [AnchorType::ORG_UNIT, AnchorType::ORG_SUBTREE], true)
                        && $anchor->id === $this->visibleOrgId;
                }

                return $this->delegate->allows($p, $capability, $anchor, $businessDate);
            }

            public function fields(Principal $p, string $capability, ResourceRef $row): FieldSet
            {
                return $this->delegate->fields($p, $capability, $row);
            }
        });

        $before = $this->snapshot(['recruitment_requisitions', 'cases', 'audit_events']);
        $this->patchJson("/v1/recruitment/requisitions/{$requisition->id}", [
            'owner_employment_id' => (int) $owner->id,
        ], ['Idempotency-Key' => 'owner-outside-scope'])
            ->assertUnprocessable()
            ->assertJsonStructure(['data' => ['fields' => ['owner_employment_id']]]);
        $this->assertSame($before, $this->snapshot(array_keys($before)));
    }

    public function test_managed_employee_directory_member_can_be_saved_as_owner(): void
    {
        $org = $this->peopleScenario->orgUnit('OWNER-MANAGED-ORG');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-MANAGER');
        $managerAssignment = $this->peopleScenario->assignment($manager, $org);
        $managed = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-MANAGED');
        $this->peopleScenario->assignment($managed, $org, ['manager_assignment_id' => $managerAssignment->id]);
        $this->actAs(10, (int) $manager->id, privileged: false);
        $this->app->instance(Authorizer::class, $this->managedDirectoryAuthorizer());

        $this->postJson('/v1/recruitment/requisitions', [
            ...$this->input((int) $org->id, 'OWNER-MANAGED-SAVE'),
            'owner_employment_id' => (int) $managed->id,
        ], ['Idempotency-Key' => 'owner-managed-save'])
            ->assertCreated()
            ->assertJsonPath('data.owner_employment_id', (int) $managed->id);

        $this->assertDatabaseHas('recruitment_requisitions', [
            'requisition_no' => 'OWNER-MANAGED-SAVE',
            'owner_employment_id' => (int) $managed->id,
        ]);
    }

    public function test_nonmanaged_employee_in_the_same_org_is_rejected_without_business_write(): void
    {
        $org = $this->peopleScenario->orgUnit('OWNER-NONMANAGED-ORG');
        $manager = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-NONMANAGED-MANAGER');
        $this->peopleScenario->assignment($manager, $org);
        $nonmanaged = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-NONMANAGED');
        $this->peopleScenario->assignment($nonmanaged, $org, ['manager_assignment_id' => null]);
        $this->actAs(10, (int) $manager->id, privileged: false);
        $this->app->instance(Authorizer::class, $this->managedDirectoryAuthorizer());
        $before = $this->snapshot(['recruitment_requisitions', 'cases', 'workflow_tasks', 'audit_events']);

        $this->postJson('/v1/recruitment/requisitions', [
            ...$this->input((int) $org->id, 'OWNER-NONMANAGED-SAVE'),
            'owner_employment_id' => (int) $nonmanaged->id,
        ], ['Idempotency-Key' => 'owner-nonmanaged-save'])
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['data' => ['fields' => ['owner_employment_id']]]);

        $this->assertSame($before, $this->snapshot(array_keys($before)));
    }

    public function test_owner_reference_does_not_authorize_a_requisition_command(): void
    {
        $org = $this->peopleScenario->orgUnit('OWNER-DENIED-ORG');
        $owner = $this->peopleScenario->employment($this->peopleScenario->person(), 'OWNER-DENIED');
        $this->peopleScenario->assignment($owner, $org);
        $this->authorizer->deniedCapabilities = ['recruitment.requisition.manage'];

        $this->postJson('/v1/recruitment/requisitions', [
            ...$this->input((int) $org->id, 'OWNER-DENIED'),
            'owner_employment_id' => (int) $owner->id,
        ], ['Idempotency-Key' => 'owner-does-not-authorize'])->assertForbidden();
        $this->assertDatabaseCount('recruitment_requisitions', 0);
        $this->assertDatabaseCount('cases', 0);
    }

    public function test_closing_changes_only_open_child_openings_and_preserves_downstream_history_and_counts(): void
    {
        $requisition = $this->approvedRequisition('CLOSE-CHILDREN');
        $open = $this->opening($requisition, 'INTERNAL');
        $external = $this->opening($requisition, 'EXTERNAL');
        $closed = $this->opening($requisition, 'REFERRAL', 'CLOSED', '2026-11-20T03:00:00Z');
        $filled = $this->opening($requisition, 'AGENCY', 'FILLED');
        $unrelated = $this->opening($this->approvedRequisition('CLOSE-UNRELATED'), 'INTERNAL');
        $candidate = Candidate::query()->create(['display_name' => 'Synthetic close candidate', 'status' => 'INTERVIEW', 'recorded_at' => $this->clock->now()]);
        CandidateApplication::query()->create(['candidate_id' => $candidate->id, 'requisition_id' => $requisition->id, 'opening_id' => $open->id, 'stage' => 'INTERVIEW', 'status' => 'ACTIVE', 'source' => 'TEST', 'recorded_at' => $this->clock->now()]);
        Interview::query()->create(['candidate_id' => $candidate->id, 'requisition_id' => $requisition->id, 'scheduled_at' => $this->clock->now(), 'duration_minutes' => 60, 'interviewer' => 'Synthetic interviewer', 'mode' => 'VIDEO', 'status' => 'COMPLETED', 'recorded_at' => $this->clock->now()]);
        $this->offer($requisition, $candidate, 'PENDING_APPROVAL');
        $history = $this->snapshot(['candidate_applications', 'candidates', 'offers', 'interviews', 'cases', 'workflow_tasks', 'users', 'employment_user_links']);
        $closedBefore = $closed->getRawOriginal();
        $filledBefore = $filled->getRawOriginal();
        $unrelatedBefore = $unrelated->getRawOriginal();

        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", ['reason' => 'Synthetic cancellation'], ['Idempotency-Key' => 'close-child-openings'])
            ->assertOk()
            ->assertJsonPath('data.status', 'CLOSED')
            ->assertJsonPath('data.replayed', false);

        foreach ([$open, $external] as $opening) {
            $this->assertSame('CLOSED', $opening->fresh()->status);
            $this->assertSame($this->clock->now()->toIso8601ZuluString(), $opening->fresh()->closed_at?->toIso8601ZuluString());
        }
        $this->assertSame($closedBefore['status'], $closed->fresh()->status);
        $this->assertSame($closedBefore['closed_at'], $closed->fresh()->getRawOriginal('closed_at'));
        $this->assertSame($filledBefore['status'], $filled->fresh()->status);
        $this->assertSame($filledBefore['closed_at'], $filled->fresh()->getRawOriginal('closed_at'));
        $this->assertSame($unrelatedBefore['status'], $unrelated->fresh()->status);
        $this->assertSame($unrelatedBefore['closed_at'], $unrelated->fresh()->getRawOriginal('closed_at'));
        $this->assertSame($history, $this->snapshot(array_keys($history)));
        $this->getJson("/v1/recruitment/requisitions/{$requisition->id}/openings")
            ->assertOk()
            ->assertJsonPath('data.total', 4)
            ->assertJsonCount(4, 'data.items');
        $this->getJson('/v1/recruitment/board')
            ->assertOk()
            ->assertJsonPath('data.items.0.openings_count', 4)
            ->assertJsonPath('data.items.0.candidate_count', 1)
            ->assertJsonPath('data.items.0.offer_count', 1);
        $this->getJson('/v1/recruitment/reports')
            ->assertOk()
            ->assertJsonPath('data.items.0.openings_count', 4);
    }

    public function test_close_replays_do_not_reclose_children_or_duplicate_audit_history(): void
    {
        $requisition = $this->approvedRequisition('CLOSE-REPLAY');
        $opening = $this->opening($requisition, 'INTERNAL');
        $payload = ['reason' => 'Synthetic replay cancellation'];
        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", $payload, ['Idempotency-Key' => 'close-replay-key'])
            ->assertOk();
        $this->assertSame('CLOSED', $opening->fresh()->status);
        $before = $this->snapshot(['recruitment_requisitions', 'requisition_openings', 'audit_events']);
        $this->clock->set(CarbonImmutable::parse('2026-11-24T01:00:00Z'));

        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", $payload, ['Idempotency-Key' => 'close-replay-key'])
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');
        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", $payload, ['Idempotency-Key' => 'close-replay-other-key'])
            ->assertOk()
            ->assertJsonPath('data.replayed', true);
        $this->assertSame($before, $this->snapshot(array_keys($before)));
        $this->assertSame(1, DB::table('audit_events')->where('action', 'talent.requisition.closed')->count());
        $this->assertSame(1, DB::table('audit_events')->where('action', 'talent.requisition_opening.closed')->count());
    }

    public function test_close_locks_the_parent_before_reading_open_children_in_deterministic_id_order(): void
    {
        $requisition = $this->approvedRequisition('CLOSE-LOCK-ORDER');
        $this->opening($requisition, 'EXTERNAL');
        $this->opening($requisition, 'INTERNAL');
        $queries = [];
        DB::listen(static function (QueryExecuted $query) use (&$queries): void {
            $sql = strtolower(str_replace(['"', '`'], '', $query->sql));
            if (str_starts_with($sql, 'select')
                && (str_contains($sql, 'from recruitment_requisitions') || str_contains($sql, 'from requisition_openings'))) {
                $queries[] = ['sql' => $sql, 'transaction_level' => DB::transactionLevel()];
            }
        });

        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", [], ['Idempotency-Key' => 'close-lock-order'])
            ->assertOk();

        $childReads = array_values(array_filter($queries, static fn (array $query): bool => str_contains($query['sql'], 'from requisition_openings')));
        $this->assertCount(1, $childReads);
        $this->assertStringContainsString('order by id asc', $childReads[0]['sql']);
        $this->assertGreaterThan(0, $childReads[0]['transaction_level']);
        $parentReads = array_values(array_filter($queries, static fn (array $query): bool => str_contains($query['sql'], 'from recruitment_requisitions') && $query['transaction_level'] > 0));
        $this->assertNotEmpty($parentReads);
        $this->assertLessThan(array_search($childReads[0], $queries, true), array_search($parentReads[0], $queries, true));
    }

    public function test_close_records_child_changes_through_the_opening_owner_service(): void
    {
        $requisition = $this->approvedRequisition('CLOSE-OWNER-SERVICE');
        $first = $this->opening($requisition, 'EXTERNAL');
        $second = $this->opening($requisition, 'INTERNAL');
        $audit = new class(app(AuditRecorder::class)) implements AuditRecorder
        {
            /** @var list<int|string> */
            public array $closedOpeningIds = [];

            public function __construct(private readonly AuditRecorder $delegate) {}

            public function record(?int $actorUserId, string $action, string $aggregateType, int|string $aggregateId, array $before = [], array $after = [], array $metadata = []): void
            {
                if ($action === 'talent.requisition_opening.closed') {
                    $this->closedOpeningIds[] = $aggregateId;
                }

                $this->delegate->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
            }
        };
        $this->app->when(RequisitionOpeningService::class)->needs(AuditRecorder::class)->give(fn (): AuditRecorder => $audit);

        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", ['reason' => 'Synthetic owning-service close'], ['Idempotency-Key' => 'close-owner-service'])
            ->assertOk();

        $this->assertSame([(int) $first->id, (int) $second->id], $audit->closedOpeningIds);
        $this->assertSame('CLOSED', $first->fresh()->status);
        $this->assertSame('CLOSED', $second->fresh()->status);
    }

    public function test_close_child_and_parent_changes_roll_back_together_if_parent_audit_fails(): void
    {
        $requisition = $this->approvedRequisition('CLOSE-ROLLBACK');
        $opening = $this->opening($requisition, 'INTERNAL');
        $before = $this->snapshot(['recruitment_requisitions', 'requisition_openings', 'audit_events']);
        $audit = new class(app(AuditRecorder::class), (int) $opening->id) implements AuditRecorder
        {
            public ?string $childStatusAtParentAudit = null;

            public function __construct(private readonly AuditRecorder $delegate, private readonly int $openingId) {}

            public function record(?int $actorUserId, string $action, string $aggregateType, int|string $aggregateId, array $before = [], array $after = [], array $metadata = []): void
            {
                if ($action === 'talent.requisition.closed') {
                    $this->childStatusAtParentAudit = RequisitionOpening::query()->findOrFail($this->openingId)->status;
                    throw new \RuntimeException('Synthetic close audit failure.');
                }

                $this->delegate->record($actorUserId, $action, $aggregateType, $aggregateId, $before, $after, $metadata);
            }
        };
        $this->app->instance(AuditRecorder::class, $audit);

        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", ['reason' => 'Synthetic failure'], ['Idempotency-Key' => 'close-rollback'])
            ->assertStatus(500);
        $this->assertSame('CLOSED', $audit->childStatusAtParentAudit);
        $this->assertSame($before, $this->snapshot(array_keys($before)));
    }

    public function test_open_publication_rolls_back_on_audit_failure_even_when_called_directly(): void
    {
        $requisition = $this->approvedRequisition('OPEN-ROLLBACK');
        $this->app->instance(AuditRecorder::class, new class implements AuditRecorder
        {
            public function record(?int $actorUserId, string $action, string $aggregateType, int|string $aggregateId, array $before = [], array $after = [], array $metadata = []): void
            {
                throw new \RuntimeException('Synthetic publish audit failure.');
            }
        });

        try {
            app(RequisitionOpeningService::class)->open((int) $requisition->id, 'INTERNAL', 10);
            $this->fail('The synthetic audit failure must be propagated.');
        } catch (\RuntimeException $exception) {
            $this->assertSame('Synthetic publish audit failure.', $exception->getMessage());
        }

        $this->assertDatabaseCount('requisition_openings', 0);
        $this->assertSame('APPROVED', $requisition->fresh()->status);
    }

    public function test_both_open_close_serializations_leave_no_open_child_under_a_closed_parent(): void
    {
        $publishedFirst = $this->approvedRequisition('OPEN-BEFORE-CLOSE');
        $this->postJson("/v1/recruitment/requisitions/{$publishedFirst->id}/openings", ['channel' => 'INTERNAL'], ['Idempotency-Key' => 'open-before-close'])
            ->assertCreated();
        $this->postJson("/v1/recruitment/requisitions/{$publishedFirst->id}/close", [], ['Idempotency-Key' => 'close-after-open'])
            ->assertOk();
        $this->assertSame(0, RequisitionOpening::query()->where('requisition_id', $publishedFirst->id)->where('status', 'OPEN')->count());

        $closedFirst = $this->approvedRequisition('CLOSE-BEFORE-OPEN');
        $this->postJson("/v1/recruitment/requisitions/{$closedFirst->id}/close", [], ['Idempotency-Key' => 'close-before-open'])
            ->assertOk();
        $this->postJson("/v1/recruitment/requisitions/{$closedFirst->id}/openings", ['channel' => 'INTERNAL'], ['Idempotency-Key' => 'open-after-close'])
            ->assertConflict()
            ->assertJsonPath('data.status', 'CLOSED');
        $this->assertSame(0, RequisitionOpening::query()->where('requisition_id', $closedFirst->id)->count());
    }

    public function test_closed_parent_rejects_a_new_application_and_keeps_existing_application_replay(): void
    {
        $requisition = $this->approvedRequisition('CLOSE-APPLICATION');
        $candidate = Candidate::query()->create(['display_name' => 'Synthetic existing applicant', 'status' => 'NEW', 'recorded_at' => $this->clock->now()]);
        $payload = ['requisition_id' => (int) $requisition->id];
        $created = $this->postJson("/v1/recruitment/candidates/{$candidate->id}/applications", $payload, ['Idempotency-Key' => 'existing-application'])
            ->assertCreated();
        $applicationId = (int) $created->json('data.application_id');
        $this->postJson("/v1/recruitment/requisitions/{$requisition->id}/close", [], ['Idempotency-Key' => 'close-applications'])
            ->assertOk();
        $newCandidate = Candidate::query()->create(['display_name' => 'Synthetic late applicant', 'status' => 'NEW', 'recorded_at' => $this->clock->now()]);
        $before = $this->snapshot(['candidate_applications', 'offers']);

        $this->postJson("/v1/recruitment/candidates/{$newCandidate->id}/applications", $payload, ['Idempotency-Key' => 'late-application'])
            ->assertConflict()
            ->assertJsonPath('data.reason', 'REQUISITION_CLOSED');
        $this->postJson("/v1/recruitment/candidates/{$candidate->id}/applications", $payload, ['Idempotency-Key' => 'existing-application-replay'])
            ->assertOk()
            ->assertJsonPath('data.application_id', $applicationId)
            ->assertJsonPath('data.replayed', true);
        $this->assertSame($before, $this->snapshot(array_keys($before)));
    }

    public function test_late_requisition_approval_effect_fails_closed_without_reopening_or_writing_audit(): void
    {
        $requisition = $this->approvedRequisition('LATE-REQUISITION');
        $requisition->forceFill(['status' => 'CLOSED'])->save();
        $before = $this->snapshot(['recruitment_requisitions', 'requisition_openings', 'audit_events', 'offers', 'candidate_applications']);

        try {
            app(RequisitionApprovalEffectHandler::class)->apply($this->effect('talent.requisition.approve', ['requisition_id' => (int) $requisition->id]));
            $this->fail('A late approval effect must not reopen a closed requisition.');
        } catch (ConflictException $exception) {
            $this->assertSame('REQUISITION_CLOSED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame($before, $this->snapshot(array_keys($before)));
    }

    public function test_late_offer_approval_effect_fails_closed_and_preserves_the_pending_offer(): void
    {
        $requisition = $this->approvedRequisition('LATE-OFFER');
        $candidate = Candidate::query()->create(['display_name' => 'Synthetic late offer candidate', 'status' => 'OFFER', 'recorded_at' => $this->clock->now()]);
        $offer = $this->offer($requisition, $candidate, 'PENDING_APPROVAL');
        $requisition->forceFill(['status' => 'CLOSED'])->save();
        $before = $this->snapshot(['recruitment_requisitions', 'offers', 'candidate_applications', 'audit_events']);

        try {
            app(OfferApprovalEffectHandler::class)->apply($this->effect('talent.offer.approve', ['offer_id' => (int) $offer->id]));
            $this->fail('A late approval effect must not approve an offer under a closed requisition.');
        } catch (ConflictException $exception) {
            $this->assertSame('REQUISITION_CLOSED', $exception->details()['reason'] ?? null);
        }

        $this->assertSame($before, $this->snapshot(array_keys($before)));
    }

    /** @return array<string, mixed> */
    private function input(int $orgId, string $number): array
    {
        return ['org_unit_id' => $orgId, 'requisition_no' => $number, 'title' => 'Synthetic requisition '.$number, 'headcount' => 2];
    }

    private function approvedRequisition(string $number): Requisition
    {
        $org = $this->peopleScenario->orgUnit($number.'-ORG');

        return Requisition::query()->create([...$this->input((int) $org->id, $number), 'status' => 'APPROVED', 'recorded_at' => $this->clock->now()]);
    }

    private function opening(Requisition $requisition, string $channel, string $status = 'OPEN', ?string $closedAt = null): RequisitionOpening
    {
        return RequisitionOpening::query()->create(['requisition_id' => $requisition->id, 'channel' => $channel, 'status' => $status, 'published_at' => $this->clock->now(), 'closed_at' => $closedAt, 'recorded_at' => $this->clock->now()]);
    }

    private function offer(Requisition $requisition, Candidate $candidate, string $status): Offer
    {
        return Offer::query()->create(['candidate_id' => $candidate->id, 'requisition_id' => $requisition->id, 'version' => 1, 'status' => $status, 'base_salary_minor' => 500_000, 'salary_currency' => 'CNY', 'start_date' => '2026-12-01', 'recorded_at' => $this->clock->now()]);
    }

    private function managedDirectoryAuthorizer(): Authorizer
    {
        return new class($this->authorizer, app(PeopleDirectory::class)) implements Authorizer
        {
            public function __construct(private readonly Authorizer $delegate, private readonly PeopleDirectory $people) {}

            public function constrain(Builder $query, Principal $principal, string $capability, string $businessDate): Builder
            {
                if ($capability === 'people.employee.read') {
                    $managedEmploymentIds = $principal->employmentId() === null
                        ? []
                        : $this->people->managedEmploymentIds($principal->employmentId(), $businessDate);

                    return $query->whereKey($managedEmploymentIds);
                }

                return $this->delegate->constrain($query, $principal, $capability, $businessDate);
            }

            public function permits(Principal $principal, string $capability, string $businessDate): bool
            {
                return $this->delegate->permits($principal, $capability, $businessDate);
            }

            public function allows(Principal $principal, string $capability, AnchorRef $anchor, string $businessDate): bool
            {
                if ($capability === 'people.employee.read') {
                    return $anchor->type === AnchorType::MANAGED;
                }

                return $this->delegate->allows($principal, $capability, $anchor, $businessDate);
            }

            public function fields(Principal $principal, string $capability, ResourceRef $row): FieldSet
            {
                return $this->delegate->fields($principal, $capability, $row);
            }
        };
    }

    /** @param array<string, mixed> $payload */
    private function effect(string $type, array $payload): DomainEffectCommand
    {
        return new DomainEffectCommand(effectId: 1, caseId: 999, decisionId: 1, effectType: $type, aggregateType: 'case', aggregateId: '999', effectSeq: 1, payload: ['case_payload' => $payload]);
    }

    /**
     * @param  list<string>  $tables
     * @return array<string, list<array<string, mixed>>>
     */
    private function snapshot(array $tables): array
    {
        $rows = [];
        foreach ($tables as $table) {
            $rows[$table] = DB::table($table)->orderBy('id')->get()->map(static function (object $row): array {
                $values = (array) $row;
                ksort($values);

                return $values;
            })->all();
        }

        return $rows;
    }
}
