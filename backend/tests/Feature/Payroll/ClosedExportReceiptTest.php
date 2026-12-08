<?php

declare(strict_types=1);

namespace Tests\Feature\Payroll;

use App\Modules\Payroll\Models\PayrollExportArtifact;
use App\Modules\Payroll\Models\PayrollReceipt;
use App\Modules\Payroll\Models\PayrollRun;
use App\Modules\Payroll\Services\ApprovalService;
use App\Modules\Payroll\Services\CalculationService;
use App\Modules\Payroll\Services\ExportService;
use App\Modules\Payroll\Services\PayrollRunService;
use App\Modules\Payroll\Services\ReceiptReconciliationService;
use App\Shared\Exceptions\ConflictException;
use Tests\Support\PayrollTestCase;

final class ClosedExportReceiptTest extends PayrollTestCase
{
    public function test_closed_export_receipts_match_actual_bytes_and_reject_other_runs_types_and_tampered_hashes(): void
    {
        $run = $this->closedRun('2026-05');
        $otherRun = $this->closedRun('2026-06');
        $beforeRun = $run->getRawOriginal();
        $exports = app(ExportService::class);
        $receipts = app(ReceiptReconciliationService::class);

        $bank = $exports->bankCsv((int) $run->id, 16);
        $tax = $exports->taxCsv((int) $run->id, 16);
        $bankHash = hash('sha256', $bank['content']);
        $taxHash = hash('sha256', $tax['content']);
        $this->assertSame($bankHash, $bank['sha256']);
        $this->assertSame($taxHash, $tax['sha256']);
        $this->assertNotSame($bankHash, $taxHash);

        foreach (['BANK' => $bankHash, 'TAX' => $taxHash] as $type => $fileHash) {
            $receipt = $receipts->record((int) $run->id, $type, 16, $fileHash);

            $this->assertTrue($receipt['reconciled']);
            $this->assertNull($receipt['reason']);
            $this->assertDatabaseHas('payroll_receipts', [
                'id' => $receipt['receipt_id'],
                'run_id' => $run->id,
                'type' => $type,
                'file_hash' => $fileHash,
            ]);
        }

        foreach (['BANK' => $taxHash, 'TAX' => $bankHash] as $type => $wrongTypeHash) {
            $receipt = $receipts->record((int) $run->id, $type, 16, $wrongTypeHash);

            $this->assertFalse($receipt['reconciled']);
            $this->assertSame('EXPORT_HASH_MISMATCH', $receipt['reason']);
            $this->assertNull(PayrollReceipt::query()->findOrFail($receipt['receipt_id'])->reconciled_at);
        }

        $tampered = $receipts->record((int) $run->id, 'BANK', 16, hash('sha256', $bank['content'].'tampered'));
        $this->assertFalse($tampered['reconciled']);
        $this->assertSame('EXPORT_HASH_MISMATCH', $tampered['reason']);

        try {
            $receipts->record((int) $otherRun->id, 'BANK', 16, $bankHash);
            $this->fail('A bank export from another run must not supply receipt evidence.');
        } catch (ConflictException $exception) {
            $this->assertSame('EXPORT_HASH_MISSING', $exception->details()['reason']);
        }

        $this->assertSame($beforeRun, $run->refresh()->getRawOriginal());
        $this->assertSame(0, PayrollReceipt::query()->where('run_id', $otherRun->id)->count());

        $artifact = PayrollExportArtifact::query()->where('run_id', $run->id)->where('type', 'BANK')->firstOrFail();
        $artifact->csv_sha256 = str_repeat('f', 64);
        $this->expectException(\DomainException::class);
        $artifact->save();
    }

    public function test_receipt_uses_legacy_run_hash_when_export_predates_close(): void
    {
        $run = $this->paidRun('2026-07');
        $bank = app(ExportService::class)->bankCsv((int) $run->id, 16);
        $closed = app(ApprovalService::class)->close((int) $run->id, 15);

        $receipt = app(ReceiptReconciliationService::class)->record(
            (int) $closed->id,
            'BANK',
            16,
            $bank['sha256'],
        );

        $this->assertTrue($receipt['reconciled']);
        $this->assertNull($receipt['reason']);
        $this->assertSame(0, PayrollExportArtifact::query()->where('run_id', $run->id)->count());
    }

    public function test_receipt_rejects_unknown_export_type(): void
    {
        $run = $this->closedRun('2026-08');

        $this->expectException(\App\Shared\Exceptions\ValidationException::class);
        app(ReceiptReconciliationService::class)->record((int) $run->id, 'WILDCARD', 16, str_repeat('a', 64));
    }

    private function closedRun(string $period): PayrollRun
    {
        $run = $this->paidRun($period);

        return app(ApprovalService::class)->close((int) $run->id, 15);
    }

    private function paidRun(string $period): PayrollRun
    {
        $base = $this->seedPayrollBase();
        $runs = app(PayrollRunService::class);
        $run = $runs->createRun(10, ['scheme_id' => (int) $base['scheme']->id, 'period' => $period]);
        $run = $runs->lockInputs((int) $run->id, 10);
        app(CalculationService::class)->calculate($run, 10);
        $approval = app(ApprovalService::class);
        $approval->review((int) $run->id, 11);
        $approval->approve((int) $run->id, 12);
        $approval->publish((int) $run->id, 13);

        return $approval->markPaid((int) $run->id, 14, 'SYNTHETIC-CLOSED-RECEIPT');
    }
}
