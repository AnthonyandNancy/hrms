<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Services;

use App\Modules\Payroll\Enums\PayrollReceiptType;
use App\Modules\Payroll\Enums\PayrollRunStatus;
use App\Modules\Payroll\Models\PayrollExportArtifact;
use App\Modules\Payroll\Models\PayrollReceipt;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

/**
 * Reconciles an external bank/tax acknowledgement file against export evidence
 * for that run. The adapter never clears funds or files tax.
 */
final class ReceiptReconciliationService
{
    public function __construct(
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    /**
     * @return array{reconciled: bool, reason: string|null, receipt_id: int|null}
     */
    public function record(int $runId, string $type, int $actorUserId, string $fileHash, ?string $externalReference = null): array
    {
        $receiptType = PayrollReceiptType::tryFrom($type);

        if ($receiptType === null) {
            throw new ValidationException(['type' => ['The receipt type must be BANK or TAX.']]);
        }

        return DB::transaction(function () use ($runId, $type, $receiptType, $actorUserId, $fileHash, $externalReference): array {
            $run = PayrollStateMachine::lockRun($runId);
            $status = $run->status instanceof PayrollRunStatus
                ? $run->status
                : PayrollRunStatus::from((string) $run->status);

            if (! in_array($status, [PayrollRunStatus::PAID, PayrollRunStatus::CLOSED], true)) {
                throw new ConflictException('Receipts can only be attached to a paid or closed run.', [
                    'reason' => 'RUN_NOT_RECEIPTABLE',
                    'status' => $status->value,
                ]);
            }

            $artifactHashes = PayrollExportArtifact::query()
                ->where('run_id', $runId)
                ->where('type', $receiptType->value)
                ->orderByDesc('id')
                ->pluck('csv_sha256');
            $legacyHash = $receiptType === PayrollReceiptType::BANK
                ? $run->bank_export_hash
                : $run->tax_export_hash;
            $expectedHashes = $artifactHashes->all();

            if ($legacyHash !== null) {
                $expectedHashes[] = (string) $legacyHash;
            }

            if ($expectedHashes === []) {
                throw new ConflictException('No matching export hash exists for this receipt.', [
                    'reason' => 'EXPORT_HASH_MISSING',
                    'type' => $type,
                ]);
            }

            $matchedHash = null;
            foreach ($expectedHashes as $expectedHash) {
                if (hash_equals((string) $expectedHash, $fileHash)) {
                    $matchedHash = (string) $expectedHash;
                    break;
                }
            }
            $matches = $matchedHash !== null;
            $expected = $expectedHashes[0];
            $receipt = PayrollReceipt::query()->create([
                'run_id' => $runId,
                'type' => $receiptType,
                'file_hash' => $fileHash,
                'external_reference' => $externalReference,
                'received_at' => $this->clock->now(),
                'reconciled_at' => $matches ? $this->clock->now() : null,
                'metadata_json' => ['expected_hash' => $matchedHash ?? $expected, 'matched' => $matches],
                'created_at' => $this->clock->now(),
            ]);

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'payroll.receipt.recorded',
                aggregateType: 'payroll_run',
                aggregateId: $runId,
                after: [
                    'receipt_id' => (int) $receipt->id,
                    'type' => $type,
                    'matched' => $matches,
                ],
            );

            return [
                'reconciled' => $matches,
                'reason' => $matches ? null : 'EXPORT_HASH_MISMATCH',
                'receipt_id' => (int) $receipt->id,
            ];
        });
    }
}
