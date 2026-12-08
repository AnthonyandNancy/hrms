<?php

declare(strict_types=1);

namespace App\Modules\Talent\Services;

use App\Modules\Talent\Contracts\RecruitmentFunnelDirectory;
use App\Modules\Talent\Contracts\RecruitmentFunnelRow;
use App\Modules\Talent\Models\CandidateApplication;

/**
 * Talent-owned Reporting projection over candidate applications.
 *
 * Counts distinct candidates per stage. Applications are the business fact
 * that link a candidate to one requisition and its organization unit; no
 * candidate personal data is exposed to Reporting.
 */
final class EloquentRecruitmentFunnelDirectory implements RecruitmentFunnelDirectory
{
    public function available(): bool
    {
        return true;
    }

    public function unavailableReason(): string
    {
        return '';
    }

    /** @return list<RecruitmentFunnelRow> */
    public function funnel(string $asOf): array
    {
        return CandidateApplication::query()
            ->join('recruitment_requisitions', 'recruitment_requisitions.id', '=', 'candidate_applications.requisition_id')
            ->where('candidate_applications.status', 'ACTIVE')
            ->whereDate('candidate_applications.recorded_at', '<=', $asOf)
            ->selectRaw('candidate_applications.stage as stage, recruitment_requisitions.org_unit_id as org_unit_id, COUNT(DISTINCT candidate_applications.candidate_id) as aggregate')
            ->groupBy('candidate_applications.stage', 'recruitment_requisitions.org_unit_id')
            ->orderBy('candidate_applications.stage')
            ->orderBy('recruitment_requisitions.org_unit_id')
            ->toBase()
            ->get()
            ->map(static fn (object $row): RecruitmentFunnelRow => new RecruitmentFunnelRow(
                (string) $row->stage,
                (int) $row->aggregate,
                $row->org_unit_id !== null ? (int) $row->org_unit_id : null,
            ))
            ->all();
    }
}
