<?php

declare(strict_types=1);

namespace App\Modules\Talent\Imports;

use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportPreviewKeySanitizer;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use App\Modules\Talent\Models\Candidate;
use App\Modules\Talent\Models\CandidateApplication;
use App\Modules\Talent\Models\Requisition;
use App\Modules\Talent\Services\RecruitmentFunnelService;
use App\Modules\Talent\Services\RecruitmentService;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;

/**
 * Candidate import for the V2.5 import platform.
 *
 * Preview is owned by Platform and must be side-effect free. This handler only
 * resolves Talent references: create mode delegates to RecruitmentFunnelService
 * (preserving its contact-hash dedupe and audit behavior), while update mode
 * delegates the allowlisted profile changes to RecruitmentService. It never
 * creates an employee or an IAM account.
 */
final class CandidateImportHandler implements ImportDomainHandler, ImportPreviewKeySanitizer
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'candidates';

    public function __construct(
        private readonly RecruitmentFunnelService $funnel,
        private readonly RecruitmentService $recruitment,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '招聘候选人';
    }

    public function capability(): string
    {
        return 'recruitment.candidate.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'candidate_key', 'header' => '候选人编号', 'required' => false, 'type' => 'string', 'description' => '更新模式必填：候选人列表中的候选人编号；新增模式可留空。'],
            ['key' => 'display_name', 'header' => '姓名', 'required' => true, 'type' => 'string', 'description' => '候选人显示姓名，最多 120 个字符。'],
            ['key' => 'email', 'header' => '邮箱', 'required' => false, 'type' => 'string', 'description' => '可选；填写时必须是有效邮箱，并作为重复联系人判断依据。'],
            ['key' => 'mobile', 'header' => '手机号', 'required' => false, 'type' => 'string', 'description' => '可选；填写时作为重复联系人判断依据。'],
            ['key' => 'source', 'header' => '来源', 'required' => false, 'type' => 'string', 'description' => '可选；候选人来源渠道，最多 64 个字符。'],
            ['key' => 'requisition_no', 'header' => '招聘需求编号', 'required' => false, 'type' => 'string', 'description' => '可选；填写时必须是当前招聘需求编号。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $context);
        }

        $displayName = $this->requiredString($row, 'display_name', '姓名', 120);
        $email = $this->optionalString($row, 'email', '邮箱', 254);
        $mobile = $this->optionalString($row, 'mobile', '手机号', 40);
        $source = $this->optionalString($row, 'source', '来源', 64);
        $requisitionNo = $this->optionalString($row, 'requisition_no', '招聘需求编号', 64);

        if ($email !== null) {
            $email = mb_strtolower($email);

            if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                throw new ImportRowException('INVALID_EMAIL', 'email', '邮箱格式不正确。');
            }
        }

        $requisitionId = null;

        if ($requisitionNo !== null) {
            $requisition = Requisition::query()
                ->where('requisition_no', $requisitionNo)
                ->first();

            if (! $requisition instanceof Requisition) {
                throw new ImportRowException('REQUISITION_NOT_FOUND', 'requisition_no', '招聘需求编号不存在。');
            }

            $requisitionId = (int) $requisition->id;
        }

        return [
            'display_name' => $displayName,
            'email' => $email,
            'mobile' => $mobile,
            'source' => $source,
            'requisition_no' => $requisitionNo,
            'requisition_id' => $requisitionId,
            'email_hash' => $email !== null ? $this->hash($email) : null,
            'mobile_hash' => $mobile !== null ? $this->hash($mobile) : null,
        ];
    }

    public function externalKey(array $row): ?string
    {
        $email = mb_strtolower(trim((string) ($row['email'] ?? '')));
        $mobile = trim((string) ($row['mobile'] ?? ''));

        if ($email === '' && $mobile === '') {
            return null;
        }

        $requisitionNo = trim((string) ($row['requisition_no'] ?? ''));

        return ($requisitionNo === '' ? '-' : $requisitionNo).'|'.($email !== '' ? $email : $mobile);
    }

    /**
     * The persisted preview is platform evidence and is returned by the job
     * API. Candidate business keys contain contact data in create mode, so
     * both modes persist an HMAC-derived opaque row identity instead. The raw
     * key remains available internally through externalKey() for duplicate
     * detection and commit.
     *
     * @param  array<string, string>  $row
     */
    public function previewExternalKey(array $row, ImportContext $context): ?string
    {
        $candidateKey = trim((string) ($row['candidate_key'] ?? ''));
        $email = mb_strtolower(trim((string) ($row['email'] ?? '')));
        $mobile = trim((string) ($row['mobile'] ?? ''));

        if ($context->mode === 'update' && $candidateKey !== '') {
            $identity = 'candidate-key|'.$candidateKey;
        } elseif ($email !== '') {
            $identity = 'email|'.$email;
        } elseif ($mobile !== '') {
            $identity = 'mobile|'.$mobile;
        } else {
            return null;
        }

        return 'candidate:'.substr($this->hash($identity), 0, 24);
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            $existing = $this->candidateForUpdate($normalized);

            if ($existing === null) {
                throw new ImportRowException(
                    'CANDIDATE_NOT_FOUND',
                    (string) ($normalized['key_field'] ?? 'candidate_key'),
                    '更新模式下候选人必须存在。',
                );
            }

            $this->assertCandidateKeyMatches($existing, $normalized);
            $this->assertCandidateNotConverted($existing, $normalized);

            return [
                'action' => 'update',
                'summary' => [
                    'old' => $this->existingSummary($existing),
                    'new' => $this->intentSummary($normalized, $existing),
                ],
                'conflicts' => [],
            ];
        }

        $existing = $this->existingCandidate($normalized);

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => [
                    'old' => ['candidate_id' => (int) $existing->id],
                    'new' => null,
                ],
                'conflicts' => ['CANDIDATE_CONTACT_EXISTS'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => [
                'old' => null,
                'new' => [
                    'display_name' => (string) $normalized['display_name'],
                    'has_email' => $normalized['email'] !== null,
                    'has_mobile' => $normalized['mobile'] !== null,
                    'requisition_id' => $normalized['requisition_id'],
                    'requisition_no' => $normalized['requisition_no'],
                    'source' => $normalized['source'],
                ],
            ],
            'conflicts' => [],
        ];
    }

    public function commit(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->commitUpdate($normalized, $context);
        }

        if ($this->existingCandidate($normalized) !== null) {
            throw new ImportRowException('CANDIDATE_CONTACT_EXISTS', 'email', '候选人邮箱或手机号已存在，已跳过重复创建。');
        }

        $result = $this->funnel->importCandidates($context->principal->userId(), [
            'rows' => [[
                'display_name' => (string) $normalized['display_name'],
                'email' => $normalized['email'],
                'mobile' => $normalized['mobile'],
                'source' => $normalized['source'],
            ]],
            'requisition_id' => $normalized['requisition_id'] !== null ? (int) $normalized['requisition_id'] : null,
            'source' => 'IMPORT',
        ]);

        $report = (array) ($result['rows'][0] ?? []);

        if (($report['status'] ?? null) !== 'ACCEPTED') {
            $reason = (string) ($report['reason'] ?? 'IMPORT_ROW_REJECTED');

            throw match ($reason) {
                'CANDIDATE_DUPLICATE' => new ImportRowException(
                    'CANDIDATE_CONTACT_EXISTS',
                    'email',
                    '候选人邮箱或手机号已存在，已跳过重复创建。',
                ),
                default => new ImportRowException(
                    'CANDIDATE_IMPORT_REJECTED',
                    'display_name',
                    '候选人导入失败，请检查姓名、邮箱和手机号。',
                ),
            };
        }

        return [
            'action' => 'new',
            'entity_type' => 'candidate_import',
            'entity_id' => (int) $result['import_id'],
            'warnings' => [],
        ];
    }

    /**
     * Update mode uses the stable candidate number column, which lets one row
     * re-key both contacts or clear both. The column is optional in the
     * template so create-mode downloads remain usable; update rows must carry
     * it. Preview and commit retain the candidate's current contact hashes so
     * the owning service can reject a concurrent re-key under its lock.
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, ImportContext $context): array
    {
        $emailRaw = trim((string) ($row['email'] ?? ''));
        $mobileRaw = trim((string) ($row['mobile'] ?? ''));
        $candidateKey = trim((string) ($row['candidate_key'] ?? ''));

        // Validate the supplied email before key resolution so an invalid
        // address always returns the create path's stable row error.
        if ($emailRaw !== '' && $emailRaw !== '__CLEAR__') {
            $emailCandidate = mb_strtolower($emailRaw);

            if (filter_var($emailCandidate, FILTER_VALIDATE_EMAIL) === false) {
                throw new ImportRowException('INVALID_EMAIL', 'email', '邮箱格式不正确。');
            }
        }

        if ($candidateKey === '') {
            throw new ImportRowException('CANDIDATE_KEY_REQUIRED', 'candidate_key', '更新模式下候选人编号为必填项。');
        }

        if (preg_match('/^[1-9]\d*$/', $candidateKey) !== 1) {
            throw new ImportRowException('CANDIDATE_NOT_FOUND', 'candidate_key', '更新模式下候选人编号必须存在。');
        }

        $existing = Candidate::query()->whereKey((int) $candidateKey)->first();
        $keyField = 'candidate_key';

        if (! $existing instanceof Candidate) {
            throw new ImportRowException('CANDIDATE_NOT_FOUND', $keyField, '更新模式下候选人编号必须存在。');
        }

        $this->assertRequisitionUnchanged($row, $existing);

        $nameIntent = $this->importIntent($row, 'display_name', true, $context->mode);

        if ($nameIntent->kind === 'value' && mb_strlen((string) $nameIntent->value) > 120) {
            throw new ImportRowException('FIELD_TOO_LONG', 'display_name', '姓名不能超过 120 个字符。');
        }

        $emailIntent = $this->importIntent($row, 'email', false, $context->mode);

        if ($emailIntent->kind === 'value') {
            $email = mb_strtolower((string) $emailIntent->value);

            if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                throw new ImportRowException('INVALID_EMAIL', 'email', '邮箱格式不正确。');
            }

            $emailIntent = ImportUpdateIntent::value($email);
        }

        $mobileIntent = $this->importIntent($row, 'mobile', false, $context->mode);

        if ($mobileIntent->kind === 'value' && mb_strlen((string) $mobileIntent->value) > 40) {
            throw new ImportRowException('FIELD_TOO_LONG', 'mobile', '手机号不能超过 40 个字符。');
        }

        $sourceIntent = $this->importIntent($row, 'source', false, $context->mode);

        if ($sourceIntent->kind === 'value' && mb_strlen((string) $sourceIntent->value) > 64) {
            throw new ImportRowException('FIELD_TOO_LONG', 'source', '来源不能超过 64 个字符。');
        }

        return [
            'candidate_id' => (int) $existing->id,
            'candidate_key' => $candidateKey,
            'key_field' => $keyField,
            'expected_email_hash' => $existing->email_hash !== null ? (string) $existing->email_hash : null,
            'expected_mobile_hash' => $existing->mobile_hash !== null ? (string) $existing->mobile_hash : null,
            'display_name_intent' => $nameIntent,
            'email_intent' => $emailIntent,
            'mobile_intent' => $mobileIntent,
            'source_intent' => $sourceIntent,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $existing = $this->candidateForUpdate($normalized);

        if ($existing === null) {
            throw new ImportRowException(
                'CANDIDATE_NOT_FOUND',
                (string) ($normalized['key_field'] ?? 'email'),
                '更新模式下候选人必须存在。',
            );
        }

        $changes = [];
        $nameIntent = $this->intentFrom($normalized['display_name_intent'] ?? null);

        if ($nameIntent->kind === 'value' && (string) $existing->display_name !== $nameIntent->value) {
            $changes['display_name'] = $nameIntent->value;
        }

        $sourceIntent = $this->intentFrom($normalized['source_intent'] ?? null);

        if ($sourceIntent->kind === 'value' && (string) $existing->source !== $sourceIntent->value) {
            $changes['source'] = $sourceIntent->value;
        } elseif ($sourceIntent->kind === 'clear' && $existing->source !== null) {
            $changes['source'] = null;
        }

        $emailIntent = $this->intentFrom($normalized['email_intent'] ?? null);

        if ($emailIntent->kind === 'value') {
            $email = mb_strtolower((string) $emailIntent->value);

            if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
                throw new ImportRowException('INVALID_EMAIL', 'email', '邮箱格式不正确。');
            }

            if ((string) $existing->email !== $email) {
                $changes['email'] = $email;
            }
        } elseif ($emailIntent->kind === 'clear' && $existing->email !== null) {
            $changes['email'] = null;
        }

        $mobileIntent = $this->intentFrom($normalized['mobile_intent'] ?? null);
        $currentMobile = $existing->getAttribute('mobile_ciphertext');

        if ($mobileIntent->kind === 'value' && $currentMobile !== $mobileIntent->value) {
            $changes['mobile'] = $mobileIntent->value;
        }

        if ($mobileIntent->kind === 'clear' && $currentMobile !== null) {
            $changes['mobile'] = null;
        }

        $expectedContactHashes = $this->expectedContactHashes($normalized);
        $expectedCandidateId = (int) ($normalized['candidate_key'] ?? 0);

        if ($changes === []) {
            // A no-op row still re-checks existence, converted state, the
            // captured contact identity and the stable candidate identity
            // under the owning service's lock before it is reported as skipped.
            try {
                $this->recruitment->updateCandidate(
                    $context->principal->userId(),
                    (int) $existing->id,
                    [],
                    $expectedContactHashes,
                    $expectedCandidateId,
                );
            } catch (ConflictException $exception) {
                throw $this->candidateUpdateConflict($exception, $normalized);
            } catch (NotFoundOrForbiddenException) {
                throw new ImportRowException(
                    'CANDIDATE_NOT_FOUND',
                    (string) ($normalized['key_field'] ?? 'email'),
                    '更新模式下候选人必须存在。',
                );
            }

            return [
                'action' => 'skipped',
                'entity_type' => 'candidate',
                'entity_id' => (int) $existing->id,
                'warnings' => ['没有需要更新的字段。'],
            ];
        }

        try {
            $updated = $this->recruitment->updateCandidate(
                $context->principal->userId(),
                (int) $existing->id,
                $changes,
                $expectedContactHashes,
                $expectedCandidateId,
            );
        } catch (ConflictException $exception) {
            throw $this->candidateUpdateConflict($exception, $normalized);
        } catch (NotFoundOrForbiddenException) {
            throw new ImportRowException(
                'CANDIDATE_NOT_FOUND',
                (string) ($normalized['key_field'] ?? 'email'),
                '更新模式下候选人必须存在。',
            );
        }

        return [
            'action' => 'update',
            'entity_type' => 'candidate',
            'entity_id' => (int) ($updated['id'] ?? $existing->id),
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function candidateUpdateConflict(ConflictException $exception, array $normalized): ImportRowException
    {
        $reason = (string) ($exception->details()['reason'] ?? 'CANDIDATE_UPDATE_CONFLICT');

        if ($reason === 'CANDIDATE_IDENTITY_MISMATCH') {
            return new ImportRowException(
                'CANDIDATE_NOT_FOUND',
                'candidate_key',
                '更新模式下候选人标识与记录不一致。',
            );
        }

        return new ImportRowException(
            $reason,
            $reason === 'CANDIDATE_CONTACT_CHANGED'
                ? 'candidate_key'
                : (string) ($normalized['key_field'] ?? 'candidate_key'),
            match ($reason) {
                'CANDIDATE_ALREADY_CONVERTED' => '已转换的候选人不能更新。',
                'CANDIDATE_CONTACT_CHANGED' => '候选人的联系方式在预览后已变更，请重新预览。',
                default => '候选人联系方式与现有记录冲突。',
            },
        );
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array{email:?string, mobile:?string}
     */
    private function expectedContactHashes(array $normalized): array
    {
        $email = $normalized['expected_email_hash'] ?? null;
        $mobile = $normalized['expected_mobile_hash'] ?? null;

        return [
            'email' => is_string($email) ? $email : null,
            'mobile' => is_string($mobile) ? $mobile : null,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function assertCandidateNotConverted(Candidate $candidate, array $normalized): void
    {
        if (! $this->recruitment->isCandidateConverted($candidate)) {
            return;
        }

        throw new ImportRowException(
            'CANDIDATE_ALREADY_CONVERTED',
            (string) ($normalized['key_field'] ?? 'candidate_key'),
            '已转换的候选人不能更新。',
        );
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function candidateForUpdate(array $normalized): ?Candidate
    {
        $candidateId = (int) ($normalized['candidate_id'] ?? 0);

        if ($candidateId <= 0) {
            return null;
        }

        $candidate = Candidate::query()->whereKey($candidateId)->first();

        if (! $candidate instanceof Candidate) {
            return null;
        }

        // Commit re-checks the stable key against the row it locks in
        // RecruitmentService before applying any change. This lookup only
        // builds the preview/change candidate and is never trusted alone.
        return $candidate;
    }

    /**
     * @param  array<string, mixed>  $normalized
     */
    private function assertCandidateKeyMatches(Candidate $candidate, array $normalized): void
    {
        if ((int) $candidate->id === (int) ($normalized['candidate_key'] ?? 0)) {
            return;
        }

        throw new ImportRowException(
            'CANDIDATE_NOT_FOUND',
            'candidate_key',
            '更新模式下候选人标识与记录不一致。',
        );
    }

    /**
     * A real requisition change is not updatable. A repeated current
     * requisition number is accepted as identity evidence from the template.
     *
     * @param  array<string, string>  $row
     */
    private function assertRequisitionUnchanged(array $row, Candidate $candidate): void
    {
        $supplied = trim((string) ($row['requisition_no'] ?? ''));

        if ($supplied === '') {
            return;
        }

        if ($supplied === '__CLEAR__') {
            throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'requisition_no', '候选人导入更新模式不能修改招聘需求编号。');
        }

        $current = $this->currentRequisitionNo($candidate);

        if ($current !== null && $supplied === $current) {
            return;
        }

        throw new ImportRowException('IMPORT_FIELD_NOT_UPDATABLE', 'requisition_no', '候选人导入更新模式不能修改招聘需求编号。');
    }

    private function currentRequisitionNo(Candidate $candidate): ?string
    {
        $requisitionId = CandidateApplication::query()
            ->where('candidate_id', (int) $candidate->id)
            ->orderByDesc('id')
            ->value('requisition_id');

        if ($requisitionId === null) {
            return null;
        }

        $number = Requisition::query()->whereKey((int) $requisitionId)->value('requisition_no');

        return is_string($number) ? $number : null;
    }

    /**
     * Preview summaries are persisted and exposed by the job API. Contact
     * fields therefore carry presence flags and intent descriptors only.
     *
     * @return array<string, mixed>
     */
    private function existingSummary(Candidate $candidate): array
    {
        return [
            'candidate_id' => (int) $candidate->id,
            'display_name' => (string) $candidate->display_name,
            'source' => $candidate->source !== null ? (string) $candidate->source : null,
            'has_email' => $candidate->email_hash !== null,
            'has_mobile' => $candidate->mobile_hash !== null,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function intentSummary(array $normalized, Candidate $existing): array
    {
        $nameIntent = $this->intentFrom($normalized['display_name_intent'] ?? null);
        $sourceIntent = $this->intentFrom($normalized['source_intent'] ?? null);

        return [
            'display_name' => $nameIntent->kind === 'value' && (string) $existing->display_name !== $nameIntent->value
                ? $nameIntent->value
                : 'unchanged',
            'source' => match ($sourceIntent->kind) {
                'value' => (string) $existing->source === $sourceIntent->value ? 'unchanged' : $sourceIntent->value,
                'clear' => 'clear',
                default => 'unchanged',
            },
            'email' => $this->intentDescriptor($this->intentFrom($normalized['email_intent'] ?? null)),
            'mobile' => $this->intentDescriptor($this->intentFrom($normalized['mobile_intent'] ?? null)),
        ];
    }

    private function intentDescriptor(ImportUpdateIntent $intent): string
    {
        return match ($intent->kind) {
            'value' => 'set',
            'clear' => 'clear',
            default => 'unchanged',
        };
    }

    private function intentFrom(mixed $intent): ImportUpdateIntent
    {
        if ($intent instanceof ImportUpdateIntent) {
            return $intent;
        }

        // Platform persists normalized rows as JSON and commit hydrates them
        // back as arrays. Resume the immutable value object from kind/value.
        if (is_array($intent)) {
            $kind = (string) ($intent['kind'] ?? 'absent');

            if ($kind === 'value') {
                return ImportUpdateIntent::value((string) ($intent['value'] ?? ''));
            }

            if ($kind === 'clear') {
                return ImportUpdateIntent::clear();
            }
        }

        return ImportUpdateIntent::absent();
    }

    public function validateBatch(array $entries, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->validateUpdateBatch($entries);
        }

        $errors = [];
        $emails = [];
        $mobiles = [];

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];

            if (! is_array($normalized)) {
                continue;
            }

            $sourceRow = (int) $entry['source_row'];
            $email = $normalized['email'] ?? null;
            $mobile = $normalized['mobile'] ?? null;

            if (is_string($email) && $email !== '') {
                if (isset($emails[$email])) {
                    $errors[$sourceRow] = [
                        'field' => 'email',
                        'message' => '导入文件内邮箱重复（首次出现在第 '.$emails[$email].' 行）。',
                    ];

                    continue;
                }

                $emails[$email] = $sourceRow;
            }

            if (is_string($mobile) && $mobile !== '') {
                if (isset($mobiles[$mobile])) {
                    $errors[$sourceRow] = [
                        'field' => 'mobile',
                        'message' => '导入文件内手机号重复（首次出现在第 '.$mobiles[$mobile].' 行）。',
                    ];

                    continue;
                }

                $mobiles[$mobile] = $sourceRow;
            }
        }

        return $errors;
    }

    /**
     * Update rows are keyed by the candidate resolved at preview time, not by
     * the mutable contact cells. Clear markers are legitimate on contact
     * fields and must not be treated as duplicate business values.
     *
     * @param  list<array{source_row:int, normalized:array<string, mixed>|null, error:string|null}>  $entries
     * @return array<int, array{field:string, message:string}>
     */
    private function validateUpdateBatch(array $entries): array
    {
        $errors = [];
        $seen = [];

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];

            if (! is_array($normalized)) {
                continue;
            }

            $candidateKey = trim((string) ($normalized['candidate_key'] ?? ''));
            if ($candidateKey === '') {
                $candidateKey = (string) (int) ($normalized['candidate_id'] ?? 0);
            }
            $sourceRow = (int) $entry['source_row'];

            if ($candidateKey === '0') {
                continue;
            }

            if (isset($seen[$candidateKey])) {
                $message = '导入文件内业务键重复（第 '.$seen[$candidateKey].' 行与第 '.$sourceRow.' 行）。';
                $errors[$seen[$candidateKey]] = [
                    'field' => 'candidate_key',
                    'message' => $message,
                    'code' => 'IMPORT_DUPLICATE_KEY',
                ];
                $errors[$sourceRow] = [
                    'field' => 'candidate_key',
                    'message' => $message,
                    'code' => 'IMPORT_DUPLICATE_KEY',
                ];

                continue;
            }

            $seen[$candidateKey] = $sourceRow;
        }

        return $errors;
    }

    public function orderForCommit(array $entries): array
    {
        usort($entries, static fn (array $left, array $right): int => (int) $left['source_row'] <=> (int) $right['source_row']);

        return $entries;
    }

    /**
     * Resolve an existing candidate by the same HMAC contact hashes used by the
     * owning recruitment service. Read-only and Talent-owned.
     *
     * @param  array<string, mixed>  $normalized
     */
    private function existingCandidate(array $normalized): ?Candidate
    {
        $emailHash = $normalized['email_hash'] ?? null;
        $mobileHash = $normalized['mobile_hash'] ?? null;

        if ($emailHash === null && $mobileHash === null) {
            return null;
        }

        return Candidate::query()
            ->where(function ($query) use ($emailHash, $mobileHash): void {
                if (is_string($emailHash)) {
                    $query->where('email_hash', $emailHash);
                }

                if (is_string($mobileHash)) {
                    if (is_string($emailHash)) {
                        $query->orWhere('mobile_hash', $mobileHash);
                    } else {
                        $query->where('mobile_hash', $mobileHash);
                    }
                }
            })
            ->first();
    }

    private function hash(string $value): string
    {
        return hash_hmac('sha256', $value, (string) config('hrms.pii_hmac_key'));
    }
}
