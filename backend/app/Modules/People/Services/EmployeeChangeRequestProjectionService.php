<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\EmployeeChangeApprovalPort;
use App\Modules\People\Models\EmployeeChangeRequest;
use Illuminate\Support\Facades\DB;

/** Projects Workflow-owned facts; it never records an approval or runs an effect. */
final class EmployeeChangeRequestProjectionService
{
    private const TERMINAL_STATUSES = ['APPROVED', 'REJECTED', 'WITHDRAWN', 'CANCELLED'];

    public function __construct(private readonly EmployeeChangeApprovalPort $approvals) {}

    /**
     * @param  list<array<string, mixed>>  $items
     * @return list<array<string, mixed>>
     */
    public function decorate(array $items): array
    {
        $caseIds = [];

        foreach ($items as $item) {
            $caseId = $this->positiveId($item['case_id'] ?? null);
            if ($caseId !== null) {
                $caseIds[] = $caseId;
            }
        }

        $snapshots = $caseIds === [] ? [] : $this->approvals->resultsById(array_values(array_unique($caseIds)));

        return array_map(function (array $item) use ($snapshots): array {
            $caseId = $this->positiveId($item['case_id'] ?? null);

            if ($caseId === null || $this->positiveId($item['employment_id'] ?? null) === null) {
                return $item;
            }

            $facts = $this->project($item, $snapshots[$caseId] ?? null);

            foreach ($facts as $field => $value) {
                if (array_key_exists($field, $item) && ! is_array($item[$field])) {
                    $item[$field] = $value;
                }
            }

            return $item;
        }, $items);
    }

    /** @return array{scanned: int, changed: int, missing: int, conflicts: int} */
    public function synchronize(bool $all = false): array
    {
        $summary = ['scanned' => 0, 'changed' => 0, 'missing' => 0, 'conflicts' => 0];
        $cursor = 0;

        while (true) {
            $query = EmployeeChangeRequest::query()->whereNotNull('case_id')->where('id', '>', $cursor);

            if (! $all) {
                $query->where(function ($pending): void {
                    $pending->whereIn('status', ['SUBMITTED', 'IN_APPROVAL'])
                        ->orWhere('effect_status', 'FAILED')->orWhereNull('effect_status');
                });
            }

            $batch = $query->orderBy('id')->limit(100)->get(['id', 'case_id', 'employment_id']);

            if ($batch->isEmpty()) {
                break;
            }

            $cursor = (int) $batch->last()->getKey();
            $caseIds = $batch->map(static fn (EmployeeChangeRequest $request): int => (int) $request->getAttribute('case_id'))->all();
            $snapshots = $this->approvals->resultsById(array_values(array_unique($caseIds)));

            DB::transaction(function () use ($batch, $snapshots, &$summary): void {
                $locked = EmployeeChangeRequest::query()->whereKey($batch->modelKeys())->orderBy('id')->lockForUpdate()->get()->keyBy('id');

                foreach ($batch as $selected) {
                    $summary['scanned']++;
                    $request = $locked->get($selected->getKey());

                    if ($request === null
                        || $request->getAttribute('case_id') !== $selected->getAttribute('case_id')
                        || (int) $request->getAttribute('employment_id') !== (int) $selected->getAttribute('employment_id')) {
                        $summary['conflicts']++;

                        continue;
                    }

                    $facts = $this->project($request->attributesToArray(), $snapshots[(int) $selected->getAttribute('case_id')] ?? null);
                    $issue = $facts['projection_issue'];

                    if ($issue !== null) {
                        $summary[$issue === 'CHANGE_CASE_NOT_FOUND' ? 'missing' : 'conflicts']++;

                        continue;
                    }

                    $request->forceFill(array_intersect_key($facts, array_flip(['status', 'effect_status', 'decided_by', 'decided_at'])));

                    if ($request->isDirty()) {
                        $request->save();
                        $summary['changed']++;
                    }
                }
            });
        }

        return $summary;
    }

    /**
     * @param  array<string, mixed>  $request
     * @param  array<string, mixed>|null  $snapshot
     * @return array<string, mixed>
     */
    private function project(array $request, ?array $snapshot): array
    {
        if ($snapshot === null) {
            return ['projection_issue' => 'CHANGE_CASE_NOT_FOUND'];
        }

        if ($this->positiveId($snapshot['case_id'] ?? null) !== $this->positiveId($request['case_id'] ?? null)
            || ($snapshot['type'] ?? null) !== EmployeeChangeWorkflowService::CASE_TYPE
            || ($snapshot['subject_type'] ?? null) !== 'employment'
            || $this->positiveId($snapshot['subject_id'] ?? null) !== $this->positiveId($request['employment_id'] ?? null)) {
            return ['projection_issue' => 'CHANGE_CASE_MISMATCH'];
        }

        $issue = $snapshot['projection_issue'] ?? null;

        if ($issue !== null) {
            return ['projection_issue' => in_array($issue, ['CHANGE_DECISION_MISSING', 'CHANGE_DECISION_MISMATCH'], true)
                ? $issue : 'CHANGE_CASE_MISMATCH'];
        }

        $status = ($snapshot['status'] ?? null) === 'IN_REVIEW' ? 'IN_APPROVAL' : ($snapshot['status'] ?? null);
        $storedStatus = $request['status'] ?? null;
        $storedTerminal = in_array($storedStatus, self::TERMINAL_STATUSES, true);
        $terminal = in_array($status, self::TERMINAL_STATUSES, true);

        if ($storedTerminal && $terminal && $storedStatus !== $status) {
            return ['projection_issue' => 'CHANGE_OUTCOME_CONFLICT'];
        }

        if ($storedTerminal && ! $terminal) {
            return ['case_no' => $snapshot['case_no'] ?? null, 'projection_issue' => null];
        }

        $facts = array_intersect_key($snapshot, array_flip([
            'case_no', 'effect_status', 'decision_id', 'decided_by', 'decided_at',
            'effect_failure_reason', 'effect_attempts', 'effect_requires_escalation',
        ]));
        $facts['status'] = $status;
        $facts['projection_issue'] = null;

        if (($request['effect_status'] ?? null) === 'APPLIED'
            || ($storedStatus === 'APPROVED' && ($request['effect_status'] ?? null) === null)) {
            $facts['effect_status'] = 'APPLIED';

            if (($snapshot['effect_status'] ?? null) !== 'APPLIED') {
                $facts['effect_failure_reason'] = null;
                $facts['effect_attempts'] = null;
                $facts['effect_requires_escalation'] = null;
            }
        }

        return $facts;
    }

    private function positiveId(mixed $value): ?int
    {
        return is_int($value) && $value > 0 ? $value : null;
    }
}
