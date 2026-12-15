<?php

declare(strict_types=1);

namespace Tests\Feature\Organization;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\Organization\Models\OrgUnit;
use App\Modules\Organization\Models\OrgUnitClosure;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class DepartmentMoveImpactTest extends PeopleTestCase
{
    public function test_impact_preview_exposes_cycle_refusal_and_authorization_warning_fields(): void
    {
        $scenario = $this->scenario();
        $root = $scenario->orgUnit('IMPACT-ROOT', null, 'Root', 'DIVISION');
        $child = $scenario->orgUnit('IMPACT-CHILD', $root, 'Child');

        $this->getJson("/v1/org-units/{$root->id}/impact?new_parent_id={$child->id}&as_of=2026-11-23")
            ->assertOk()
            ->assertJsonPath('data.cycle_refused', true)
            ->assertJsonStructure([
                'data' => [
                    'affected_employee_count',
                    'affected_manager_count',
                    'payroll_cost_center_count',
                    'cross_entity_warning',
                    'cycle_refused',
                    'authorization_warning',
                ],
            ]);
    }

    public function test_move_rejects_an_old_only_external_path_starting_at_the_move_date_without_writes(): void
    {
        $scenario = $this->scenario();
        $oldRoot = $scenario->orgUnit('BOUNDARY-OLD-ROOT', null, 'Old root', 'DIVISION');
        $source = $scenario->orgUnit('BOUNDARY-OLD-SOURCE', $oldRoot, 'Source', 'DIVISION');
        $moved = $scenario->orgUnit('BOUNDARY-OLD-MOVED', $source, 'Moved', 'DIVISION');
        $child = $scenario->orgUnit('BOUNDARY-OLD-CHILD', $moved, 'Child');
        $target = $scenario->orgUnit('BOUNDARY-OLD-TARGET', null, 'Target', 'DIVISION');
        DB::table('org_unit_closure')->insert([
            'ancestor_id' => (int) $oldRoot->id,
            'descendant_id' => (int) $child->id,
            'depth' => 3,
            'valid_from' => '2026-12-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-old-only-boundary',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_rejects_an_old_only_external_path_starting_at_the_move_date_for_a_root_target_without_writes(): void
    {
        $scenario = $this->scenario();
        $oldRoot = $scenario->orgUnit('BOUNDARY-NULL-ROOT', null, 'Old root', 'DIVISION');
        $source = $scenario->orgUnit('BOUNDARY-NULL-SOURCE', $oldRoot, 'Source', 'DIVISION');
        $moved = $scenario->orgUnit('BOUNDARY-NULL-MOVED', $source, 'Moved', 'DIVISION');
        $child = $scenario->orgUnit('BOUNDARY-NULL-CHILD', $moved, 'Child');
        DB::table('org_unit_closure')->insert([
            'ancestor_id' => (int) $oldRoot->id,
            'descendant_id' => (int) $child->id,
            'depth' => 3,
            'valid_from' => '2026-12-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => null,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-old-only-boundary-root',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_rejects_a_shared_ancestor_path_starting_at_the_move_date_without_writes(): void
    {
        $scenario = $this->scenario();
        $root = $scenario->orgUnit('BOUNDARY-ROOT', null, 'Root', 'DIVISION');
        $source = $scenario->orgUnit('BOUNDARY-SOURCE', $root, 'Source', 'DIVISION');
        $moved = $scenario->orgUnit('BOUNDARY-MOVED', $source, 'Moved', 'DIVISION');
        $child = $scenario->orgUnit('BOUNDARY-CHILD', $moved, 'Child');
        $target = $scenario->orgUnit('BOUNDARY-TARGET', $root, 'Target', 'DIVISION');
        DB::table('org_unit_closure')->insert([
            'ancestor_id' => (int) $root->id,
            'descendant_id' => (int) $child->id,
            'depth' => 3,
            'valid_from' => '2026-12-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);
        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $root->id,
            'descendant_id' => (int) $child->id,
            'depth' => 3,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
        ]);
        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $root->id,
            'descendant_id' => (int) $child->id,
            'depth' => 3,
            'valid_from' => '2026-12-01',
            'valid_to' => '9999-12-31',
        ]);
        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-shared-ancestor-boundary',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_rejects_a_relevant_stable_parent_cycle_without_unbounded_queries(): void
    {
        $scenario = $this->scenario();
        $parentA = $scenario->orgUnit('CYCLE-A', null, 'A', 'DIVISION');
        $parentB = $scenario->orgUnit('CYCLE-B', $parentA, 'B', 'DIVISION');
        $moved = $scenario->orgUnit('CYCLE-MOVED', $parentA, 'Moved', 'DIVISION');
        $target = $scenario->orgUnit('CYCLE-TARGET', null, 'Target', 'DIVISION');
        DB::table('org_units')->where('id', (int) $parentA->id)->update(['parent_id' => (int) $parentB->id]);
        $this->assertSame((int) $parentB->id, (int) DB::table('org_units')->where('id', (int) $parentA->id)->value('parent_id'));
        $this->assertSame((int) $parentA->id, (int) DB::table('org_units')->where('id', (int) $parentB->id)->value('parent_id'));
        $this->assertSame((int) $parentA->id, (int) DB::table('org_units')->where('id', (int) $moved->id)->value('parent_id'));
        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');
        $parentLookups = 0;
        $listener = function (QueryExecuted $query) use (&$parentLookups): void {
            if (str_contains(strtolower($query->sql), 'select') && str_contains(strtolower($query->sql), 'parent_id')) {
                $parentLookups++;

                if ($parentLookups > 8) {
                    throw new \PHPUnit\Framework\AssertionFailedError('target_unbounded_read: stable parent lookup exceeded cycle watchdog');
                }
            }
        };
        DB::listen($listener);

        try {
            $response = $this->postJson("/v1/org-units/{$moved->id}/move", [
                'new_parent_id' => (int) $target->id,
                'effective_from' => '2026-12-01',
            ], [
                'X-CSRF-Token' => 'test-csrf',
                'Idempotency-Key' => 'move-relevant-stable-cycle',
            ]);
        } finally {
            DB::getEventDispatcher()?->forget(QueryExecuted::class);
        }

        $response->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');
        $this->assertLessThanOrEqual(8, $parentLookups);
        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_ignores_unrelated_closure_conflicts_and_preserves_their_rows(): void
    {
        $scenario = $this->scenario();
        $oldRoot = $scenario->orgUnit('UNRELATED-OLD-ROOT', null, 'Old root', 'DIVISION');
        $newRoot = $scenario->orgUnit('UNRELATED-NEW-ROOT', null, 'New root', 'DIVISION');
        $moved = $scenario->orgUnit('UNRELATED-MOVED', $oldRoot, 'Moved', 'DIVISION');
        $child = $scenario->orgUnit('UNRELATED-CHILD', $moved, 'Child');
        $disjointX = $scenario->orgUnit('UNRELATED-X', null, 'X', 'DIVISION');
        $disjointY = $scenario->orgUnit('UNRELATED-Y', null, 'Y', 'DIVISION');
        $disjointZ = $scenario->orgUnit('UNRELATED-Z', $disjointX, 'Z');
        $zSelf = OrgUnitClosure::query()
            ->where('ancestor_id', $disjointZ->id)
            ->where('descendant_id', $disjointZ->id)
            ->firstOrFail()
            ->getAttributes();
        DB::table('org_unit_closure')->insert([
            ...$zSelf,
            'ancestor_id' => (int) $disjointY->id,
            'descendant_id' => (int) $disjointZ->id,
            'depth' => 1,
        ]);
        $unrelatedIds = [(int) $disjointX->id, (int) $disjointY->id, (int) $disjointZ->id];
        $unrelatedBefore = $this->closureRowsInvolving($this->closureSnapshot(), $unrelatedIds);

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $newRoot->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-unrelated-conflict',
        ])->assertOk()
            ->assertJsonPath('data.org_unit.parent_id', (int) $newRoot->id);

        $this->assertSame(
            $unrelatedBefore,
            $this->closureRowsInvolving($this->closureSnapshot(), $unrelatedIds),
        );
        $this->assertSame(
            [(int) $newRoot->id, (int) $moved->id, (int) $child->id],
            app(OrganizationDirectory::class)->subtreeIds((int) $newRoot->id, '2026-12-01'),
        );
    }

    public function test_move_supports_nested_source_and_target_chains(): void
    {
        $scenario = $this->scenario();
        $sourceGrandparent = $scenario->orgUnit('NESTED-SOURCE-GRANDPARENT', null, 'Source grandparent', 'DIVISION');
        $sourceParent = $scenario->orgUnit('NESTED-SOURCE-PARENT', $sourceGrandparent, 'Source parent', 'DIVISION');
        $moved = $scenario->orgUnit('NESTED-MOVED', $sourceParent, 'Moved', 'DIVISION');
        $child = $scenario->orgUnit('NESTED-CHILD', $moved, 'Child');
        $grandchild = $scenario->orgUnit('NESTED-GRANDCHILD', $child, 'Grandchild');
        $targetGrandparent = $scenario->orgUnit('NESTED-TARGET-GRANDPARENT', null, 'Target grandparent', 'DIVISION');
        $targetParent = $scenario->orgUnit('NESTED-TARGET-PARENT', $targetGrandparent, 'Target parent', 'DIVISION');
        $effectiveFrom = '2026-12-01';
        $beforeClosure = $this->closureSnapshot();

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $targetParent->id,
            'effective_from' => $effectiveFrom,
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-nested-source-target',
        ])->assertOk()
            ->assertJsonPath('data.org_unit.parent_id', (int) $targetParent->id);

        foreach ([
            [(int) $targetParent->id, (int) $moved->id, 1],
            [(int) $targetParent->id, (int) $child->id, 2],
            [(int) $targetParent->id, (int) $grandchild->id, 3],
            [(int) $targetGrandparent->id, (int) $moved->id, 2],
            [(int) $targetGrandparent->id, (int) $child->id, 3],
            [(int) $targetGrandparent->id, (int) $grandchild->id, 4],
        ] as [$ancestorId, $descendantId, $depth]) {
            $this->assertDatabaseHas('org_unit_closure', [
                'ancestor_id' => $ancestorId,
                'descendant_id' => $descendantId,
                'depth' => $depth,
                'valid_from' => $effectiveFrom,
                'valid_to' => '9999-12-31',
            ]);
        }

        foreach ([
            [(int) $moved->id, (int) $child->id],
            [(int) $moved->id, (int) $grandchild->id],
            [(int) $child->id, (int) $grandchild->id],
        ] as [$ancestorId, $descendantId]) {
            $this->assertSame(
                $this->closureRowsFor($beforeClosure, [[$ancestorId, $descendantId]]),
                $this->closureRowsFor($this->closureSnapshot(), [[$ancestorId, $descendantId]]),
            );
        }

        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $sourceGrandparent->id,
            'descendant_id' => (int) $moved->id,
            'depth' => 2,
            'valid_to' => $effectiveFrom,
        ]);
        $this->assertSame(
            [(int) $moved->id, (int) $child->id, (int) $grandchild->id, (int) $targetGrandparent->id, (int) $targetParent->id],
            app(OrganizationDirectory::class)->subtreeIds((int) $targetGrandparent->id, $effectiveFrom),
        );
    }

    public function test_move_preserves_the_entire_nonleaf_subtree_as_of_the_effective_date(): void
    {
        $scenario = $this->scenario();
        $oldRoot = $scenario->orgUnit('MOVE-OLD-ROOT', null, 'Old root', 'DIVISION');
        $newRoot = $scenario->orgUnit('MOVE-NEW-ROOT', null, 'New root', 'DIVISION');
        $moved = $scenario->orgUnit('MOVE-PARENT', $oldRoot, 'Moved parent', 'DIVISION');
        $child = $scenario->orgUnit('MOVE-CHILD', $moved, 'Child');
        $grandchild = $scenario->orgUnit('MOVE-GRANDCHILD', $child, 'Grandchild');
        $directory = app(OrganizationDirectory::class);
        $effectiveFrom = '2026-12-01';
        $payload = ['new_parent_id' => (int) $newRoot->id, 'effective_from' => $effectiveFrom];
        $headers = ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'move-nonleaf-subtree'];

        $this->assertSame(
            [(int) $oldRoot->id, (int) $moved->id, (int) $child->id, (int) $grandchild->id],
            $directory->subtreeIds((int) $oldRoot->id, '2026-11-30'),
        );
        $this->assertSame(
            [(int) $newRoot->id],
            $directory->subtreeIds((int) $newRoot->id, '2026-11-30'),
        );
        $expectedBeforeTree = [
            (int) $oldRoot->id => null,
            (int) $newRoot->id => null,
            (int) $moved->id => (int) $oldRoot->id,
            (int) $child->id => (int) $moved->id,
            (int) $grandchild->id => (int) $child->id,
        ];
        $this->assertSame(
            $expectedBeforeTree,
            $this->treeParentMap($this->getJson('/v1/org-units/tree?as_of=2026-11-30')->assertOk()->json('data.items')),
        );
        $closureBeforeMove = $this->closureSnapshot();

        $firstResponse = $this->postJson("/v1/org-units/{$moved->id}/move", $payload, $headers)
            ->assertOk()
            ->assertJsonPath('data.org_unit.parent_id', (int) $newRoot->id);
        $closureAfterFirstMove = $this->closureSnapshot();
        $this->assertSame(
            $this->closureRowsFor($closureBeforeMove, [
                [(int) $moved->id, (int) $child->id],
                [(int) $moved->id, (int) $grandchild->id],
                [(int) $child->id, (int) $grandchild->id],
                [(int) $oldRoot->id, (int) $oldRoot->id],
                [(int) $newRoot->id, (int) $newRoot->id],
                [(int) $child->id, (int) $child->id],
                [(int) $grandchild->id, (int) $grandchild->id],
            ]),
            $this->closureRowsFor($closureAfterFirstMove, [
                [(int) $moved->id, (int) $child->id],
                [(int) $moved->id, (int) $grandchild->id],
                [(int) $child->id, (int) $grandchild->id],
                [(int) $oldRoot->id, (int) $oldRoot->id],
                [(int) $newRoot->id, (int) $newRoot->id],
                [(int) $child->id, (int) $child->id],
                [(int) $grandchild->id, (int) $grandchild->id],
            ]),
        );
        $oldExternalPairs = [
            [(int) $oldRoot->id, (int) $moved->id],
            [(int) $oldRoot->id, (int) $child->id],
            [(int) $oldRoot->id, (int) $grandchild->id],
        ];
        $oldExternalBefore = $this->closureRowsFor($closureBeforeMove, $oldExternalPairs);
        $oldExternalAfter = $this->closureRowsFor($closureAfterFirstMove, $oldExternalPairs);
        $this->assertCount(count($oldExternalBefore), $oldExternalAfter);

        foreach ($oldExternalBefore as $index => $row) {
            $expectedRow = $row;
            $expectedRow['valid_to'] = $effectiveFrom;
            $expectedRow['superseded_at'] = $oldExternalAfter[$index]['superseded_at'];
            $this->assertSame($expectedRow, $oldExternalAfter[$index]);
        }

        $rootSelfBefore = $this->closureRowsFor($closureBeforeMove, [[(int) $moved->id, (int) $moved->id]]);
        $rootSelfAfter = $this->closureRowsFor($closureAfterFirstMove, [[(int) $moved->id, (int) $moved->id]]);
        $this->assertCount(2, $rootSelfAfter);
        $expectedRootSelf = $rootSelfBefore[0];
        $expectedRootSelf['valid_to'] = $effectiveFrom;
        $expectedRootSelf['superseded_at'] = $rootSelfAfter[0]['superseded_at'];
        $this->assertSame($expectedRootSelf, $rootSelfAfter[0]);

        $this->assertSame(
            [(int) $newRoot->id, (int) $moved->id, (int) $child->id, (int) $grandchild->id],
            $directory->subtreeIds((int) $newRoot->id, $effectiveFrom),
        );
        $this->assertSame([(int) $oldRoot->id], $directory->subtreeIds((int) $oldRoot->id, $effectiveFrom));
        $this->assertSame(
            [(int) $oldRoot->id, (int) $moved->id, (int) $child->id, (int) $grandchild->id],
            $directory->subtreeIds((int) $oldRoot->id, '2026-11-30'),
        );

        $this->assertSame(
            $expectedBeforeTree,
            $this->treeParentMap($this->getJson('/v1/org-units/tree?as_of=2026-11-30')->assertOk()->json('data.items')),
        );
        $this->assertSame(
            [
                (int) $oldRoot->id => null,
                (int) $newRoot->id => null,
                (int) $moved->id => (int) $newRoot->id,
                (int) $child->id => (int) $moved->id,
                (int) $grandchild->id => (int) $child->id,
            ],
            $this->treeParentMap($this->getJson('/v1/org-units/tree?as_of=2026-12-01')->assertOk()->json('data.items')),
        );

        $this->assertSame((int) $newRoot->id, (int) OrgUnit::query()->findOrFail($moved->id)->parent_id);
        $this->assertSame((int) $moved->id, (int) OrgUnit::query()->findOrFail($child->id)->parent_id);
        $this->assertSame((int) $child->id, (int) OrgUnit::query()->findOrFail($grandchild->id)->parent_id);

        foreach ([
            [(int) $oldRoot->id, (int) $moved->id, 1],
            [(int) $oldRoot->id, (int) $child->id, 2],
            [(int) $oldRoot->id, (int) $grandchild->id, 3],
        ] as [$ancestorId, $descendantId, $depth]) {
            $this->assertDatabaseHas('org_unit_closure', [
                'ancestor_id' => $ancestorId,
                'descendant_id' => $descendantId,
                'depth' => $depth,
                'valid_to' => $effectiveFrom,
            ]);
            $this->assertSame(0, OrgUnitClosure::query()
                ->where('ancestor_id', $ancestorId)
                ->where('descendant_id', $descendantId)
                ->where('valid_from', '<=', $effectiveFrom)
                ->where('valid_to', '>', $effectiveFrom)
                ->count());
        }

        foreach ([
            [(int) $newRoot->id, (int) $moved->id, 1],
            [(int) $newRoot->id, (int) $child->id, 2],
            [(int) $newRoot->id, (int) $grandchild->id, 3],
        ] as [$ancestorId, $descendantId, $depth]) {
            $this->assertDatabaseHas('org_unit_closure', [
                'ancestor_id' => $ancestorId,
                'descendant_id' => $descendantId,
                'depth' => $depth,
                'valid_from' => $effectiveFrom,
                'valid_to' => '9999-12-31',
            ]);
        }

        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $moved->id,
            'descendant_id' => (int) $moved->id,
            'depth' => 0,
            'valid_from' => '2026-01-01',
            'valid_to' => $effectiveFrom,
        ]);
        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $moved->id,
            'descendant_id' => (int) $moved->id,
            'depth' => 0,
            'valid_from' => $effectiveFrom,
            'valid_to' => '9999-12-31',
        ]);

        foreach ([
            [(int) $moved->id, (int) $child->id, 1],
            [(int) $moved->id, (int) $grandchild->id, 2],
            [(int) $child->id, (int) $grandchild->id, 1],
        ] as [$ancestorId, $descendantId, $depth]) {
            $this->assertDatabaseHas('org_unit_closure', [
                'ancestor_id' => $ancestorId,
                'descendant_id' => $descendantId,
                'depth' => $depth,
                'valid_from' => '2026-01-01',
                'valid_to' => '9999-12-31',
            ]);
        }

        $unitsAfterFirstMove = $this->tableSnapshot('org_units');
        $auditAfterFirstMove = $this->tableSnapshot('audit_events');
        $outboxAfterFirstMove = $this->tableSnapshot('outbox_events');
        $idempotencyAfterFirstMove = $this->tableSnapshot('idempotency_keys');
        $replayResponse = $this->postJson("/v1/org-units/{$moved->id}/move", $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame($firstResponse->json(), $replayResponse->json());
        $this->assertSame($closureAfterFirstMove, $this->closureSnapshot());
        $this->assertSame($unitsAfterFirstMove, $this->tableSnapshot('org_units'));
        $this->assertSame($auditAfterFirstMove, $this->tableSnapshot('audit_events'));
        $this->assertSame($outboxAfterFirstMove, $this->tableSnapshot('outbox_events'));
        $this->assertSame($idempotencyAfterFirstMove, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_preserves_descendant_path_only_through_its_supported_window(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('WINDOW-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('WINDOW-TARGET', null, 'Target', 'DIVISION');
        $moved = $scenario->orgUnit('WINDOW-PARENT', $source, 'Parent', 'DIVISION');
        $child = $scenario->orgUnit('WINDOW-CHILD', $moved, 'Child', 'DEPARTMENT', '2026-01-01', '2026-12-15');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-descendant-window',
        ])->assertOk();

        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $target->id,
            'descendant_id' => (int) $child->id,
            'depth' => 2,
            'valid_from' => '2026-12-01',
            'valid_to' => '2026-12-15',
        ]);
        $directory = app(OrganizationDirectory::class);
        $this->assertSame(
            [(int) $target->id, (int) $moved->id, (int) $child->id],
            $directory->subtreeIds((int) $target->id, '2026-12-14'),
        );
        $this->assertSame(
            [(int) $target->id, (int) $moved->id],
            $directory->subtreeIds((int) $target->id, '2026-12-15'),
        );
    }

    public function test_move_rejects_target_parent_window_that_cannot_support_the_subtree_without_writes(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('TARGET-WINDOW-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('TARGET-WINDOW-TARGET', null, 'Target', 'DIVISION', '2026-01-01', '2026-12-15');
        $moved = $scenario->orgUnit('TARGET-WINDOW-PARENT', $source, 'Parent', 'DIVISION');
        $scenario->orgUnit('TARGET-WINDOW-CHILD', $moved, 'Child');

        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-target-window-conflict',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_department_open_preserves_clipped_consistent_parent_ancestor_paths(): void
    {
        $scenario = $this->scenario();
        $target = $scenario->orgUnit('OPEN-FINITE-TARGET', null, 'Finite target', 'DIVISION', '2026-01-01', '2026-12-15');
        $targetClosure = OrgUnitClosure::query()
            ->where('ancestor_id', $target->id)
            ->where('descendant_id', $target->id)
            ->firstOrFail();
        DB::table('org_unit_closure')->insert([
            ...$targetClosure->getAttributes(),
            'valid_from' => '2026-06-01',
        ]);

        $response = $this->postJson('/v1/departments', [
            'code' => 'OPEN-FINITE-CHILD',
            'name' => 'Finite child',
            'parent_id' => (int) $target->id,
            'type' => 'DEPARTMENT',
            'valid_from' => '2026-12-01',
            'valid_to' => '2026-12-15',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'open-finite-consistent-ancestors',
        ])->assertCreated()->assertJsonPath('data.code', 'OPEN-FINITE-CHILD');
        $childId = (int) $response->json('data.id');

        $this->assertDatabaseHas('org_unit_closure', [
            'ancestor_id' => (int) $target->id,
            'descendant_id' => $childId,
            'depth' => 1,
            'valid_from' => '2026-12-01',
            'valid_to' => '2026-12-15',
        ]);
        $this->assertSame(1, OrgUnitClosure::query()
            ->where('ancestor_id', $target->id)
            ->where('descendant_id', $childId)
            ->where('valid_from', '2026-12-01')
            ->count());
    }

    public function test_department_move_confirmation_is_idempotent(): void
    {
        $scenario = $this->scenario();
        $unit = $scenario->orgUnit('MOVE-IDEM-UNIT', null, 'Unit', 'DEPARTMENT');
        $target = $scenario->orgUnit('MOVE-IDEM-TARGET', null, 'Target', 'DIVISION');
        $payload = ['new_parent_id' => (int) $target->id, 'effective_from' => '2026-12-01'];
        $headers = ['X-CSRF-Token' => 'test-csrf', 'Idempotency-Key' => 'move-1'];

        $this->postJson("/v1/org-units/{$unit->id}/move", $payload, $headers)->assertOk();
        $closureRowsAfterFirstMove = OrgUnitClosure::query()
            ->where('descendant_id', (int) $unit->id)
            ->where('valid_from', '2026-12-01')
            ->count();

        $this->postJson("/v1/org-units/{$unit->id}/move", $payload, $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true');

        $this->assertSame(
            $closureRowsAfterFirstMove,
            OrgUnitClosure::query()
                ->where('descendant_id', (int) $unit->id)
                ->where('valid_from', '2026-12-01')
                ->count(),
        );
        $this->assertSame(1, OrgUnitClosure::query()
            ->where('ancestor_id', (int) $unit->id)
            ->where('descendant_id', (int) $unit->id)
            ->where('valid_from', '2026-12-01')
            ->count());
    }

    public function test_move_deduplicates_consistent_duplicate_ancestor_paths(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('DUP-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('DUP-TARGET', null, 'Target', 'DIVISION');
        $unit = $scenario->orgUnit('DUP-UNIT', $source, 'Unit');
        $targetClosure = OrgUnitClosure::query()
            ->where('ancestor_id', $target->id)
            ->where('descendant_id', $target->id)
            ->firstOrFail();

        DB::table('org_unit_closure')->insert([
            ...$targetClosure->getAttributes(),
            'valid_from' => '2026-06-01',
        ]);

        $this->postJson("/v1/org-units/{$unit->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-duplicate-consistent',
        ])->assertOk();

        $this->assertSame(1, OrgUnitClosure::query()
            ->where('ancestor_id', $target->id)
            ->where('descendant_id', $unit->id)
            ->where('valid_from', '2026-12-01')
            ->count());
    }

    public function test_move_rejects_future_subtree_closure_versions_without_writes(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('FUTURE-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('FUTURE-TARGET', null, 'Target', 'DIVISION');
        $moved = $scenario->orgUnit('FUTURE-PARENT', $source, 'Parent', 'DIVISION');
        $child = $scenario->orgUnit('FUTURE-CHILD', $moved, 'Child');
        $grandchild = $scenario->orgUnit('FUTURE-GRANDCHILD', $child, 'Grandchild');
        DB::table('org_unit_closure')->insert([
            'ancestor_id' => (int) $target->id,
            'descendant_id' => (int) $grandchild->id,
            'depth' => 3,
            'valid_from' => '2027-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-future-subtree-version',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_rejects_missing_internal_closure_paths_without_writes(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('MISSING-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('MISSING-TARGET', null, 'Target', 'DIVISION');
        $moved = $scenario->orgUnit('MISSING-PARENT', $source, 'Parent', 'DIVISION');
        $child = $scenario->orgUnit('MISSING-CHILD', $moved, 'Child');
        $scenario->orgUnit('MISSING-GRANDCHILD', $child, 'Grandchild');
        DB::table('org_unit_closure')
            ->where('ancestor_id', $moved->id)
            ->where('descendant_id', $child->id)
            ->where('valid_from', '2026-01-01')
            ->delete();

        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$moved->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-missing-subtree-path',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_rejects_distinct_clipped_ancestor_windows_without_writes(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('CLIP-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('CLIP-TARGET', null, 'Target', 'DIVISION');
        $unit = $scenario->orgUnit('CLIP-UNIT', $source, 'Unit');
        $targetClosure = OrgUnitClosure::query()
            ->where('ancestor_id', $target->id)
            ->where('descendant_id', $target->id)
            ->firstOrFail();
        $finiteContribution = $targetClosure->getAttributes();
        $finiteContribution['valid_from'] = '2026-06-01';
        $finiteContribution['valid_to'] = '2026-12-15';
        DB::table('org_unit_closure')->insert($finiteContribution);

        $beforeUnits = $this->tableSnapshot('org_units');
        $beforeClosure = $this->closureSnapshot();
        $beforeAudit = $this->tableSnapshot('audit_events');
        $beforeOutbox = $this->tableSnapshot('outbox_events');
        $beforeIdempotency = $this->tableSnapshot('idempotency_keys');

        $this->postJson("/v1/org-units/{$unit->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-clipped-interval-conflict',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $this->assertSame($beforeUnits, $this->tableSnapshot('org_units'));
        $this->assertSame($beforeClosure, $this->closureSnapshot());
        $this->assertSame($beforeAudit, $this->tableSnapshot('audit_events'));
        $this->assertSame($beforeOutbox, $this->tableSnapshot('outbox_events'));
        $this->assertSame($beforeIdempotency, $this->tableSnapshot('idempotency_keys'));
    }

    public function test_move_rejects_duplicate_ancestor_depth_conflict_without_writes(): void
    {
        $scenario = $this->scenario();
        $source = $scenario->orgUnit('CONFLICT-SOURCE', null, 'Source', 'DIVISION');
        $target = $scenario->orgUnit('CONFLICT-TARGET', null, 'Target', 'DIVISION');
        $unit = $scenario->orgUnit('CONFLICT-UNIT', $source, 'Unit');
        $targetClosure = OrgUnitClosure::query()
            ->where('ancestor_id', $target->id)
            ->where('descendant_id', $target->id)
            ->firstOrFail();

        DB::table('org_unit_closure')->insert([
            ...$targetClosure->getAttributes(),
            'depth' => 1,
            'valid_from' => '2026-06-01',
        ]);

        $beforeClosure = DB::table('org_unit_closure')
            ->where('descendant_id', $unit->id)
            ->orderBy('ancestor_id')
            ->orderBy('valid_from')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();
        $beforeParentId = OrgUnit::query()->whereKey($unit->id)->value('parent_id');
        $beforeAuditCount = DB::table('audit_events')->count();
        $beforeOutboxCount = DB::table('outbox_events')->count();

        $this->postJson("/v1/org-units/{$unit->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-duplicate-depth-conflict',
        ])->assertConflict()
            ->assertJsonPath('data.reason', 'ORG_CLOSURE_CONFLICT');

        $afterClosure = DB::table('org_unit_closure')
            ->where('descendant_id', $unit->id)
            ->orderBy('ancestor_id')
            ->orderBy('valid_from')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();

        $this->assertSame($beforeClosure, $afterClosure);
        $this->assertSame($beforeParentId, OrgUnit::query()->whereKey($unit->id)->value('parent_id'));
        $this->assertSame($beforeAuditCount, DB::table('audit_events')->count());
        $this->assertSame($beforeOutboxCount, DB::table('outbox_events')->count());
    }

    public function test_move_with_cycle_is_rejected_with_stable_reason(): void
    {
        $scenario = $this->scenario();
        $parent = $scenario->orgUnit('CYCLE-PARENT', null, 'Parent', 'DIVISION');
        $child = $scenario->orgUnit('CYCLE-CHILD', $parent, 'Child');

        $this->postJson("/v1/org-units/{$parent->id}/move", [
            'new_parent_id' => (int) $child->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-cycle',
        ])->assertUnprocessable()
            ->assertJsonPath('data.reason', 'ORG_CYCLE');
    }

    public function test_move_requires_manage_capability_and_does_not_write_on_denial(): void
    {
        $scenario = $this->scenario();
        $unit = $scenario->orgUnit('MOVE-DENIED', null, 'Unit', 'DEPARTMENT');
        $target = $scenario->orgUnit('MOVE-DENIED-TARGET', null, 'Target', 'DIVISION');
        $this->actingAsUserWithCapabilities(['org.unit.read']);

        $this->postJson("/v1/org-units/{$unit->id}/move", [
            'new_parent_id' => (int) $target->id,
            'effective_from' => '2026-12-01',
        ], [
            'X-CSRF-Token' => 'test-csrf',
            'Idempotency-Key' => 'move-denied',
        ])->assertForbidden();

        $this->assertDatabaseMissing('org_unit_closure', [
            'descendant_id' => (int) $unit->id,
            'valid_from' => '2026-12-01',
        ]);
    }

    /**
     * @param  list<array<string, mixed>>  $snapshot
     * @param  list<int>  $ids
     * @return list<array<string, mixed>>
     */
    private function closureRowsInvolving(array $snapshot, array $ids): array
    {
        return array_values(array_filter(
            $snapshot,
            static fn (array $row): bool => in_array((int) $row['ancestor_id'], $ids, true)
                || in_array((int) $row['descendant_id'], $ids, true),
        ));
    }

    /**
     * @param  list<array<string, mixed>>  $snapshot
     * @param  list<array{0: int, 1: int}>  $pairs
     * @return list<array<string, mixed>>
     */
    private function closureRowsFor(array $snapshot, array $pairs): array
    {
        $pairKeys = array_map(static fn (array $pair): string => $pair[0].':'.$pair[1], $pairs);

        return array_values(array_filter(
            $snapshot,
            static fn (array $row): bool => in_array(
                ((int) $row['ancestor_id']).':'.((int) $row['descendant_id']),
                $pairKeys,
                true,
            ),
        ));
    }

    /**
     * @param  list<array{id: int, parent_id: int|null}>  $items
     * @return array<int, int|null>
     */
    private function treeParentMap(array $items): array
    {
        $parents = [];

        foreach ($items as $item) {
            $parents[$item['id']] = $item['parent_id'];
        }

        return $parents;
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function closureSnapshot(): array
    {
        return DB::table('org_unit_closure')
            ->orderBy('ancestor_id')
            ->orderBy('descendant_id')
            ->orderBy('valid_from')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function tableSnapshot(string $table): array
    {
        return DB::table($table)
            ->orderBy('id')
            ->get()
            ->map(static fn (object $row): array => (array) $row)
            ->all();
    }
}
