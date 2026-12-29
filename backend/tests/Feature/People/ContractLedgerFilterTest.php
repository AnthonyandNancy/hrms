<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Models\EmploymentContract;
use App\Modules\Platform\Models\AuditEvent;
use App\Shared\Authorization\Authorizer;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\DirectoryScopeAuthorizer;
use Tests\Support\PeopleTestCase;
use Tests\Support\TestPrincipal;

final class ContractLedgerFilterTest extends PeopleTestCase
{
    public function test_ledger_filters_by_employee_and_contract_no_on_the_server(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('FILTER-ORG');
        $mine = $scenario->employment($scenario->person(['legal_name' => '合成筛选员工甲']), 'FILTER-0007');
        $other = $scenario->employment($scenario->person(['legal_name' => '合成筛选员工乙']), 'FILTER-0008');
        $scenario->assignment($mine, $org);
        $scenario->assignment($other, $org);

        $this->contract($mine->id, 'HT-0007');
        $this->contract($other->id, 'HT-0008');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&employment_id='.$mine->id.'&q=HT-0007')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.employment_id', $mine->id)
            ->assertJsonPath('data.items.0.contract_no', 'HT-0007')
            ->assertJsonPath('data.items.0.employee_no', 'FILTER-0007')
            ->assertJsonPath('data.items.0.employee_name', '合成筛选员工甲');
    }

    public function test_keyword_searches_employee_name_and_employee_no_without_client_side_trimming(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('KW-ORG');
        $mine = $scenario->employment($scenario->person(['legal_name' => '合成关键词员工']), 'KW-0001');
        $other = $scenario->employment($scenario->person(['legal_name' => '另一个合成员工']), 'KW-0002');
        $scenario->assignment($mine, $org);
        $scenario->assignment($other, $org);

        $this->contract($mine->id, 'KW-CONTRACT-1');
        $this->contract($other->id, 'KW-CONTRACT-2');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&q='.urlencode('关键词员工'))
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'KW-CONTRACT-1');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&q=KW-0002')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'KW-CONTRACT-2');
    }

    public function test_expiry_window_and_expired_filters_are_server_side_and_respect_business_date(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(['legal_name' => '合成到期员工']), 'EXP-FILTER-1');
        $scenario->assignment($employment, $scenario->orgUnit('EXP-FILTER-ORG'));

        $this->contract($employment->id, 'EXP-IN-7', '2026-12-04');
        $this->contract($employment->id, 'EXP-IN-30', '2026-12-20');
        $this->contract($employment->id, 'EXP-IN-60', '2027-01-20');
        $this->contract($employment->id, 'EXP-PAST', '2026-11-01');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&expiry_window=7')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'EXP-IN-7');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&expiry_window=30')
            ->assertOk()
            ->assertJsonPath('data.total', 2);

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&expiry_window=60')
            ->assertOk()
            ->assertJsonPath('data.total', 3);

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&expiry_window=EXPIRED')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'EXP-PAST')
            ->assertJsonPath('data.items.0.display_status', 'EXPIRED');
    }

    public function test_employment_scope_applies_to_keyword_and_expiry_queries_before_pagination(): void
    {
        $scenario = $this->scenario();
        $visibleOrg = $scenario->orgUnit('LEDGER-VISIBLE');
        $hiddenOrg = $scenario->orgUnit('LEDGER-HIDDEN');

        $visible = $scenario->employment($scenario->person(['legal_name' => '合成可见员工']), 'LEDGER-VIS');
        $hidden = $scenario->employment($scenario->person(['legal_name' => '合成不可见员工']), 'LEDGER-HID');
        $scenario->assignment($visible, $visibleOrg);
        $scenario->assignment($hidden, $hiddenOrg);

        $this->contract($visible->id, 'LEDGER-VIS-1', '2026-12-01');
        $this->contract($hidden->id, 'LEDGER-HID-1', '2026-12-01');

        $this->app->instance(TestPrincipal::class, new TestPrincipal(801));
        $this->app->instance(Authorizer::class, new DirectoryScopeAuthorizer(
            app(PeopleDirectory::class),
            app(OrganizationDirectory::class),
            'ORG_UNIT',
            $visibleOrg->id,
        ));

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&q=LEDGER-&page=1&page_size=20')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'LEDGER-VIS-1');

        $this->getJson('/v1/employments/contracts?as_of=2026-11-27&expiry_window=60&page=1&page_size=20')
            ->assertOk()
            ->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.items.0.contract_no', 'LEDGER-VIS-1');
    }

    public function test_detail_reads_the_real_contract_even_beyond_the_first_ledger_page(): void
    {
        $scenario = $this->scenario();
        $deepOrg = $scenario->orgUnit('DEEP-ORG');
        $target = $scenario->employment($scenario->person(['legal_name' => '合成深链员工']), 'DEEP-0001');
        $scenario->assignment($target, $deepOrg);

        $targetContract = $this->contract($target->id, 'DEEP-CONTRACT-1', '2027-12-31');

        for ($index = 0; $index < 25; $index++) {
            $other = $scenario->employment($scenario->person(['legal_name' => "合成分页员工{$index}"]), sprintf('DEEP-%04d', $index + 2));
            $scenario->assignment($other, $deepOrg);
            $this->contract($other->id, sprintf('DEEP-OTHER-%02d', $index), '2028-12-31');
        }

        $firstPage = $this->getJson('/v1/employments/contracts?as_of=2026-11-27&page=1&page_size=20')->assertOk();
        $this->assertNotContains(
            $targetContract->id,
            array_map(static fn (array $row): int => (int) $row['id'], $firstPage->json('data.items')),
        );

        $this->getJson("/v1/employments/{$target->id}/contracts/{$targetContract->id}?as_of=2026-11-27")
            ->assertOk()
            ->assertJsonPath('data.id', $targetContract->id)
            ->assertJsonPath('data.employment_id', $target->id)
            ->assertJsonPath('data.contract_no', 'DEEP-CONTRACT-1')
            ->assertJsonPath('data.employee_no', 'DEEP-0001')
            ->assertJsonPath('data.employee_name', '合成深链员工')
            ->assertJsonPath('data.display_status_label', '生效中');
    }

    public function test_detail_rejects_a_contract_from_a_different_employment_and_unknown_ids(): void
    {
        $scenario = $this->scenario();
        $first = $scenario->employment($scenario->person(['legal_name' => '合成详情员工甲']), 'DETAIL-0001');
        $second = $scenario->employment($scenario->person(['legal_name' => '合成详情员工乙']), 'DETAIL-0002');
        $detailOrg = $scenario->orgUnit('DETAIL-ORG');
        $scenario->assignment($first, $detailOrg);
        $scenario->assignment($second, $detailOrg);

        $contract = $this->contract($second->id, 'DETAIL-CONTRACT-2');

        $this->getJson("/v1/employments/{$first->id}/contracts/{$contract->id}")
            ->assertNotFound();

        $this->getJson("/v1/employments/{$first->id}/contracts/999999")
            ->assertNotFound();
    }

    public function test_export_contains_all_121_matching_managed_contracts_in_ledger_order(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('EXPORT-MANAGED-ORG');
        $manager = $scenario->employment($scenario->person(), 'EXPORT-MANAGER');
        $managerAssignment = $scenario->assignment($manager, $org);
        $subject = $scenario->employment($scenario->person(['legal_name' => 'Synthetic Managed Export']), 'EXPORT-SUBJECT');
        $outside = $scenario->employment($scenario->person(['legal_name' => 'Synthetic Outside Export']), 'EXPORT-OUTSIDE');
        $scenario->assignment($subject, $org, ['manager_assignment_id' => $managerAssignment->id]);
        $scenario->assignment($outside, $org);

        for ($index = 1; $index <= 121; $index++) {
            $this->contract($subject->id, sprintf('EXPORT-MATCH-%03d', $index), '2026-12-01')
                ->forceFill(['start_date' => sprintf('2026-%02d-01', $index % 3 + 1)])->save();
        }
        $this->contract($outside->id, 'EXPORT-MATCH-OUTSIDE-CONTRACT', '2026-12-01');
        $this->contract($manager->id, 'EXPORT-MATCH-MANAGER-CONTRACT', '2026-12-01');
        $this->contract($subject->id, 'UNMATCHED-CONTRACT', '2026-12-01');
        $this->contract($subject->id, 'EXPORT-MATCH-OUTSIDE-WINDOW', '2027-12-31');
        $this->contract($subject->id, 'EXPORT-MATCH-DRAFT', '2026-12-01')->forceFill(['status' => 'DRAFT'])->save();
        $this->contract($subject->id, 'EXPORT-MATCH-SOFT-DELETED', '2026-12-01')->delete();

        $this->actAs(userId: 801, employmentId: $manager->id);
        $this->app->instance(Authorizer::class, new DirectoryScopeAuthorizer(
            app(PeopleDirectory::class),
            app(OrganizationDirectory::class),
            'MANAGED',
        ));
        $filters = ['as_of' => '2026-11-27', 'q' => 'EXPORT-MATCH-', 'status' => 'ACTIVE', 'expiry_window' => '60'];
        $expected = $this->completeLedger($filters);
        $this->assertCount(121, $expected);

        $response = $this->get('/v1/employments/contracts/export?'.http_build_query($filters))->assertOk();
        $csv = $response->streamedContent();
        $rows = $this->csvRows($csv);

        $this->assertCount(122, $rows, 'The CSV must contain one header and the complete scoped ledger.');
        $this->assertSame($this->csvHeaders(), array_shift($rows));
        $this->assertSame($this->ledgerCsvRows($expected), $rows);
        $this->assertCount(121, array_unique(array_column($rows, 0)));
        $this->assertStringNotContainsString('EXPORT-MATCH-OUTSIDE', $csv);
        $this->assertStringNotContainsString('EXPORT-MATCH-MANAGER-CONTRACT', $csv);
        $this->assertStringNotContainsString('EXPORT-MATCH-SOFT-DELETED', $csv);
        $this->assertStringContainsString('employment-contracts-2026-11-27.csv', (string) $response->headers->get('Content-Disposition'));
        $audit = AuditEvent::query()->where('action', 'people.contract.exported')->sole();
        $this->assertSame(801, (int) $audit->actor_user_id);
        $this->assertSame('2026-11-27', $audit->aggregate_id);
        $this->assertSame(['rows' => 121, 'as_of' => '2026-11-27'], $audit->after_json);
        $this->assertSame([
            'phase' => 'FILE_GENERATED',
            'filename' => 'employment-contracts-2026-11-27.csv',
        ], $audit->metadata_json);
    }

    #[DataProvider('exportBoundaries')]
    public function test_export_ignores_valid_paging_and_has_one_header_at_boundaries(int $count): void
    {
        $scenario = $this->scenario();
        $subject = $scenario->employment($scenario->person(), 'EXPORT-BOUNDARY');
        $scenario->assignment($subject, $scenario->orgUnit('EXPORT-BOUNDARY-ORG'));
        for ($index = 1; $index <= $count; $index++) {
            $this->contract($subject->id, sprintf('BOUNDARY-%03d', $index));
        }

        $response = $this->get('/v1/employments/contracts/export?as_of=2026-11-23&page=2&page_size=1')->assertOk();
        $csv = $response->streamedContent();
        $rows = $this->csvRows($csv);

        $this->assertCount($count + 1, $rows);
        $this->assertSame($this->csvHeaders(), array_shift($rows));
        $this->assertSame($count, substr_count($csv, 'BOUNDARY-'));
        $this->assertSame(1, substr_count($csv, '合同编号'));
        $this->assertStringStartsWith(chr(0xEF).chr(0xBB).chr(0xBF), $csv);
        $this->assertStringNotContainsString("\r\n", $csv);
        $audit = AuditEvent::query()->where('action', 'people.contract.exported')->sole();
        $this->assertSame(['rows' => $count, 'as_of' => '2026-11-23'], $audit->after_json);
        $this->assertSame('FILE_GENERATED', $audit->metadata_json['phase'] ?? null);
    }

    /** @return array<string, array{int}> */
    public static function exportBoundaries(): array
    {
        return ['empty' => [0], '20 rows' => [20], '21 rows' => [21], '100 rows' => [100], '101 rows' => [101]];
    }

    #[DataProvider('exportFilters')]
    /** @param array<string, string> $filters */
    public function test_export_reuses_ledger_filters_and_historical_business_date(array $filters, int $expectedCount): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('FILTERCSV-ORG');
        $subject = $scenario->employment($scenario->person(['legal_name' => 'Synthetic Filter Export']), 'FILTERCSV-EMPLOYEE');
        $outside = $scenario->employment($scenario->person(), 'FILTERCSV-OTHER');
        $scenario->assignment($subject, $org);
        $scenario->assignment($outside, $org);
        foreach (['7' => '2026-12-01', '30' => '2026-12-20', '60' => '2027-01-20', 'PAST' => '2026-11-01'] as $window => $endDate) {
            for ($index = 1; $index <= 21; $index++) {
                $this->contract($subject->id, sprintf('FILTERCSV-TARGET-%s-%02d', $window, $index), $endDate);
            }
        }
        $this->contract($subject->id, 'FILTERCSV-DRAFT', '2026-12-01')->forceFill(['status' => 'DRAFT'])->save();
        $this->contract($subject->id, 'FILTERCSV-DELETED', '2026-12-01')->delete();
        $this->contract($outside->id, 'FILTERCSV-TARGET-OUTSIDE', '2026-12-01');
        $filters += ['as_of' => '2026-11-27', 'employment_id' => $subject->id];
        $expected = $this->completeLedger($filters);
        $this->assertCount($expectedCount, $expected);

        $response = $this->get('/v1/employments/contracts/export?'.http_build_query($filters + ['page' => 4, 'page_size' => 2]))->assertOk();
        $csv = $response->streamedContent();
        $rows = $this->csvRows($csv);
        $this->assertSame($this->csvHeaders(), array_shift($rows));
        $this->assertSame($this->ledgerCsvRows($expected), $rows);
        $this->assertStringNotContainsString('FILTERCSV-TARGET-OUTSIDE', $csv);
        $this->assertStringNotContainsString('FILTERCSV-DELETED', $csv);
        $this->assertStringContainsString('employment-contracts-'.$filters['as_of'].'.csv', (string) $response->headers->get('Content-Disposition'));
        $audit = AuditEvent::query()->where('action', 'people.contract.exported')->sole();
        $this->assertSame(['rows' => $expectedCount, 'as_of' => $filters['as_of']], $audit->after_json);
    }

    /** @return array<string, array{array<string, string>, int}> */
    public static function exportFilters(): array
    {
        return [
            'contract keyword and seven days' => [['q' => 'FILTERCSV-TARGET', 'status' => 'ACTIVE', 'expiry_window' => '7'], 21],
            '30 days' => [['expiry_window' => '30'], 42],
            '60 days' => [['expiry_window' => '60'], 63],
            'expired window' => [['expiry_window' => 'EXPIRED'], 21],
            'derived expired status at a later date' => [['status' => 'EXPIRED', 'as_of' => '2026-12-10'], 42],
            'employee number keyword' => [['q' => 'FILTERCSV-EMPLOYEE'], 85],
            'employee name keyword' => [['q' => 'Synthetic Filter Export'], 85],
            'draft status' => [['status' => 'DRAFT'], 1],
        ];
    }

    #[DataProvider('invalidExportFilters')]
    public function test_export_rejects_original_invalid_filters_before_paging_override(string $field, string $value): void
    {
        $this->getJson('/v1/employments/contracts/export?'.http_build_query([$field => $value]))
            ->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_FAILED')
            ->assertJsonStructure(['data' => ['fields' => [$field]]]);
        $this->assertDatabaseMissing('audit_events', ['action' => 'people.contract.exported']);
    }

    /** @return array<string, array{string, string}> */
    public static function invalidExportFilters(): array
    {
        return [
            'invalid calendar date' => ['as_of', '2026-02-30'],
            'invalid date format' => ['as_of', '2026-2-03'],
            'zero page' => ['page', '0'],
            'non-integer page' => ['page', 'later'],
            'zero page size' => ['page_size', '0'],
            'oversized page' => ['page_size', '101'],
            'unknown status' => ['status', 'UNKNOWN'],
            'unknown expiry window' => ['expiry_window', '14'],
            'zero employment' => ['employment_id', '0'],
            'overlong keyword' => ['q', str_repeat('x', 121)],
        ];
    }

    /**
     * @param  array<string, int|string>  $filters
     * @return list<array<string, mixed>>
     */
    private function completeLedger(array $filters): array
    {
        $rows = [];
        for ($page = 1; ; $page++) {
            $response = $this->getJson('/v1/employments/contracts?'.http_build_query($filters + ['page' => $page, 'page_size' => 100]))->assertOk();
            $items = $response->json('data.items');
            array_push($rows, ...$items);
            if (count($items) < 100) {
                $this->assertCount((int) $response->json('data.total'), $rows);

                return $rows;
            }
        }
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return list<list<string>>
     */
    private function ledgerCsvRows(array $rows): array
    {
        return array_map(static fn (array $row): array => array_map(
            static fn (string $field): string => (string) ($row[$field] ?? ''),
            ['contract_no', 'employee_no', 'employee_name', 'contract_type', 'status', 'start_date', 'end_date', 'signed_on'],
        ), $rows);
    }

    /** @return list<string> */
    private function csvHeaders(): array
    {
        return ['合同编号', '员工编号', '员工姓名', '合同类型', '状态', '起始日', '截止日', '签署日'];
    }

    /** @return list<list<string|null>> */
    private function csvRows(string $csv): array
    {
        $this->assertStringStartsWith(chr(0xEF).chr(0xBB).chr(0xBF), $csv);
        $stream = fopen('php://temp', 'w+b');
        $this->assertIsResource($stream);
        try {
            fwrite($stream, substr($csv, 3));
            rewind($stream);
            $rows = [];
            while (($row = fgetcsv($stream, null, ',', '"', chr(92))) !== false) {
                $rows[] = $row;
            }

            return $rows;
        } finally {
            fclose($stream);
        }
    }

    private function contract(int $employmentId, string $contractNo, string $endDate = '2026-12-31'): EmploymentContract
    {
        /** @var EmploymentContract $contract */
        $contract = EmploymentContract::query()->create([
            'employment_id' => $employmentId,
            'contract_no' => $contractNo,
            'contract_type' => 'FIXED_TERM',
            'start_date' => '2026-01-01',
            'end_date' => $endDate,
            'signed_on' => '2025-12-20',
            'status' => 'ACTIVE',
            'version' => 1,
            'recorded_at' => $this->clock->now(),
            'source_type' => 'TEST',
        ]);

        return $contract;
    }
}
