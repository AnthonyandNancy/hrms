<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Models\PayrollScheme;
use App\Modules\Payroll\Services\EloquentPayrollCostDirectory;
use App\Modules\Talent\Models\Candidate;
use App\Modules\Talent\Models\CandidateApplication;
use App\Modules\Talent\Models\Requisition;
use App\Modules\Talent\Services\EloquentRecruitmentFunnelDirectory;

final class PayrollRecruitmentDirectoryTest extends ReportingTestCase
{
    public function test_payroll_directory_includes_only_published_runs_up_to_as_of(): void
    {
        $scheme = PayrollScheme::query()->create([
            'code' => 'SYNTH-REPORT',
            'name' => 'Synthetic reporting scheme',
            'currency' => 'CNY',
            'version' => 1,
            'status' => 'ACTIVE',
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'proration_divisor' => 'ANNUAL_DAYS_365',
            'rounding_mode' => 'HALF_UP',
            'overtime_multiplier' => '1.500000',
            'allow_negative_net' => false,
            'base_salary_cents' => 0,
        ]);
        $base = [
            'scheme_id' => (int) $scheme->id,
            'period' => '2026-11',
            'earning_period_start' => '2026-11-01',
            'earning_period_end' => '2026-11-30',
            'posting_period' => '2026-11',
            'pay_date' => '2026-11-20',
            'cutoff_at' => '2026-11-20 00:00:00',
            'run_type' => 'REGULAR',
            'prepared_by' => 10,
            'snapshot_version' => 1,
        ];
        PayrollRun::query()->create(array_merge($base, [
            'status' => 'PUBLISHED',
            'published_at' => '2026-11-20 00:00:00',
            'gross_cents' => 200000,
            'net_cents' => 150000,
            'employer_cost_cents' => 123456,
        ]));
        PayrollRun::query()->create(array_merge($base, [
            'period' => '2026-10',
            'earning_period_start' => '2026-10-01',
            'earning_period_end' => '2026-10-31',
            'posting_period' => '2026-10',
            'pay_date' => '2026-10-31',
            'cutoff_at' => '2026-10-31 00:00:00',
            'status' => 'DRAFT',
            'published_at' => null,
            'gross_cents' => 999999,
            'net_cents' => 999999,
            'employer_cost_cents' => 999999,
        ]));
        PayrollRun::query()->create(array_merge($base, [
            'period' => '2026-12',
            'earning_period_start' => '2026-12-01',
            'earning_period_end' => '2026-12-31',
            'posting_period' => '2026-12',
            'pay_date' => '2026-12-20',
            'cutoff_at' => '2026-12-20 00:00:00',
            'status' => 'PUBLISHED',
            'published_at' => '2026-12-20 00:00:00',
            'gross_cents' => 888888,
            'net_cents' => 888888,
            'employer_cost_cents' => 888888,
        ]));

        $rows = (new EloquentPayrollCostDirectory)->costByEntity('2026-11-23');

        $this->assertCount(1, $rows);
        $this->assertSame(200000, $rows[0]->grossCents);
        $this->assertSame(150000, $rows[0]->netCents);
        $this->assertSame(123456, $rows[0]->employerCostCents);
        $this->assertSame('CNY', $rows[0]->currencyCode);
    }

    public function test_recruitment_directory_counts_distinct_active_candidates_by_stage_and_org(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $requisitionScreening = Requisition::query()->create([
            'org_unit_id' => (int) $ids['org_a_id'],
            'requisition_no' => 'SYNTH-REQ-SCREEN',
            'title' => 'Synthetic screening role',
            'status' => 'APPROVED',
            'headcount' => 1,
            'recorded_at' => '2026-11-01 00:00:00',
        ]);
        $requisitionPipeline = Requisition::query()->create([
            'org_unit_id' => (int) $ids['org_a_id'],
            'requisition_no' => 'SYNTH-REQ-PIPE',
            'title' => 'Synthetic pipeline role',
            'status' => 'APPROVED',
            'headcount' => 1,
            'recorded_at' => '2026-11-01 00:00:00',
        ]);
        $candidateA = Candidate::query()->create([
            'display_name' => 'Synthetic Candidate A',
            'status' => 'ACTIVE',
            'recorded_at' => '2026-11-01 00:00:00',
        ]);
        $candidateB = Candidate::query()->create([
            'display_name' => 'Synthetic Candidate B',
            'status' => 'ACTIVE',
            'recorded_at' => '2026-11-01 00:00:00',
        ]);
        CandidateApplication::query()->create([
            'candidate_id' => (int) $candidateA->id,
            'requisition_id' => (int) $requisitionScreening->id,
            'stage' => 'SCREENING',
            'status' => 'ACTIVE',
            'recorded_at' => '2026-11-02 00:00:00',
        ]);
        CandidateApplication::query()->create([
            'candidate_id' => (int) $candidateB->id,
            'requisition_id' => (int) $requisitionScreening->id,
            'stage' => 'SCREENING',
            'status' => 'ACTIVE',
            'recorded_at' => '2026-11-03 00:00:00',
        ]);
        CandidateApplication::query()->create([
            'candidate_id' => (int) $candidateA->id,
            'requisition_id' => (int) $requisitionPipeline->id,
            'stage' => 'INTERVIEW',
            'status' => 'ACTIVE',
            'recorded_at' => '2026-11-04 00:00:00',
        ]);
        CandidateApplication::query()->create([
            'candidate_id' => (int) $candidateB->id,
            'requisition_id' => (int) $requisitionPipeline->id,
            'stage' => 'REJECTED',
            'status' => 'REJECTED',
            'recorded_at' => '2026-11-05 00:00:00',
        ]);

        $rows = (new EloquentRecruitmentFunnelDirectory)->funnel('2026-11-23');
        $byStage = [];
        foreach ($rows as $row) {
            $byStage[$row->stage] = [$row->count, $row->orgUnitId];
        }

        $this->assertSame([2, (int) $ids['org_a_id']], $byStage['SCREENING']);
        $this->assertSame([1, (int) $ids['org_a_id']], $byStage['INTERVIEW']);
        $this->assertArrayNotHasKey('REJECTED', $byStage);
    }
}
