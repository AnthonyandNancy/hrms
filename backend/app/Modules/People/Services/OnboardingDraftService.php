<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\OnboardingDraftStore;
use App\Modules\People\Models\OnboardingDraft;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Time\Clock;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use JsonException;

/**
 * Sole writer of People's encrypted onboarding PII drafts.
 */
final class OnboardingDraftService implements OnboardingDraftStore
{
    public function __construct(
        private readonly Clock $clock,
        private readonly AuditRecorder $audit,
    ) {}

    public function reserve(string $employeeNo, string $idempotencyKey, array $person, int $actorUserId): array
    {
        $employeeNo = trim($employeeNo);
        $idempotencyKey = trim($idempotencyKey);

        if ($employeeNo === '' || $idempotencyKey === '') {
            throw new ConflictException('Onboarding draft key and employee number are required.', [
                'reason' => 'ONBOARDING_DRAFT_KEY_REQUIRED',
            ]);
        }

        return DB::transaction(function () use ($employeeNo, $idempotencyKey, $person, $actorUserId): array {
            // The idempotency key identifies the original business intent,
            // including a released terminal draft. Resolve it before the
            // employee reservation so a later rehire cannot steal a replay.
            $existing = OnboardingDraft::query()
                ->where('idempotency_key', $idempotencyKey)
                ->lockForUpdate()
                ->first();
            $existingByIdempotencyKey = $existing !== null;

            if ($existing === null) {
                $existing = OnboardingDraft::query()
                    ->where('pending_employee_no', $employeeNo)
                    ->where('status', OnboardingDraft::STATUS_PENDING)
                    ->orderBy('id')
                    ->lockForUpdate()
                    ->first();
            }

            if ($existing !== null) {
                $this->assertEmployeeNumberMatches($existing, $employeeNo);

                if ($existingByIdempotencyKey && $existing->case_id === null) {
                    $this->assertPersonPayloadMatches($existing, $person);
                }

                return $this->snapshot($existing, replayed: true);
            }

            try {
                $draft = OnboardingDraft::query()->create([
                    'employee_no' => $employeeNo,
                    'pending_employee_no' => $employeeNo,
                    'idempotency_key' => $idempotencyKey,
                    'status' => OnboardingDraft::STATUS_PENDING,
                    'payload_ciphertext' => Crypt::encryptString(json_encode(
                        $person,
                        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR,
                    )),
                    'created_by' => $actorUserId,
                    'created_at' => $this->clock->now(),
                    'updated_at' => $this->clock->now(),
                ]);
            } catch (QueryException) {
                // Concurrent reserve: return the winner only when the
                // employee number or idempotency key identifies the same
                // pending business intent.
                $draft = OnboardingDraft::query()
                    ->where(function ($query) use ($employeeNo, $idempotencyKey): void {
                        $query->where('pending_employee_no', $employeeNo)
                            ->orWhere('idempotency_key', $idempotencyKey);
                    })
                    ->orderByRaw('CASE WHEN idempotency_key = ? THEN 0 ELSE 1 END', [$idempotencyKey])
                    ->orderBy('id')
                    ->first();

                if ($draft === null) {
                    throw new ConflictException('Onboarding draft could not be reserved.', [
                        'reason' => 'ONBOARDING_DRAFT_CONFLICT',
                    ]);
                }

                $this->assertEmployeeNumberMatches($draft, $employeeNo);

                if ((string) $draft->idempotency_key === $idempotencyKey && $draft->case_id === null) {
                    $this->assertPersonPayloadMatches($draft, $person);
                }

                return $this->snapshot($draft, replayed: true);
            }

            return $this->snapshot($draft, replayed: false);
        });
    }

    public function attachCase(int $draftId, int $caseId): void
    {
        DB::transaction(function () use ($draftId, $caseId): void {
            /** @var OnboardingDraft $draft */
            $draft = OnboardingDraft::query()
                ->whereKey($draftId)
                ->lockForUpdate()
                ->firstOrFail();

            if ($draft->case_id !== null && (int) $draft->case_id !== $caseId) {
                throw new ConflictException('The onboarding draft is already attached to another case.', [
                    'reason' => 'ONBOARDING_DRAFT_CASE_MISMATCH',
                    'case_id' => (int) $draft->case_id,
                ]);
            }

            $draft->forceFill([
                'case_id' => $caseId,
                'updated_at' => $this->clock->now(),
            ])->save();
        });
    }

    public function releaseForCase(int $caseId, int $actorUserId): void
    {
        DB::transaction(function () use ($caseId, $actorUserId): void {
            /** @var OnboardingDraft|null $draft */
            $draft = OnboardingDraft::query()
                ->where('case_id', $caseId)
                ->lockForUpdate()
                ->first();

            if ($draft === null || (string) $draft->status === OnboardingDraft::STATUS_RELEASED) {
                return;
            }

            if ((string) $draft->status !== OnboardingDraft::STATUS_PENDING) {
                return;
            }

            $draft->forceFill([
                'status' => OnboardingDraft::STATUS_RELEASED,
                'pending_employee_no' => null,
                'updated_at' => $this->clock->now(),
            ])->save();

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'people.onboarding_draft.released',
                aggregateType: 'onboarding_draft',
                aggregateId: (int) $draft->id,
                before: [
                    'status' => OnboardingDraft::STATUS_PENDING,
                    'pending_employee_no' => (string) $draft->employee_no,
                ],
                after: [
                    'status' => OnboardingDraft::STATUS_RELEASED,
                    'pending_employee_no' => null,
                    'case_id' => $caseId,
                ],
            );
        });
    }

    public function personFor(int $draftId): array
    {
        $draft = OnboardingDraft::query()->whereKey($draftId)->first();

        if ($draft === null) {
            throw new NotFoundOrForbiddenException;
        }

        if (! in_array((string) $draft->status, [
            OnboardingDraft::STATUS_PENDING,
            OnboardingDraft::STATUS_CONSUMED,
            OnboardingDraft::STATUS_RELEASED,
        ], true)) {
            throw new ConflictException('The onboarding draft is not consumable.', [
                'reason' => 'ONBOARDING_DRAFT_NOT_CONSUMABLE',
                'status' => (string) $draft->status,
            ]);
        }

        $decoded = json_decode(
            Crypt::decryptString((string) $draft->payload_ciphertext),
            true,
            512,
            JSON_THROW_ON_ERROR,
        );

        if (! is_array($decoded)) {
            throw new ConflictException('The onboarding draft payload is invalid.', [
                'reason' => 'ONBOARDING_DRAFT_INVALID',
            ]);
        }

        return $decoded;
    }

    public function displayNamesForCases(array $draftIdsByCaseId): array
    {
        if ($draftIdsByCaseId === []) {
            return [];
        }

        $drafts = OnboardingDraft::query()
            ->whereKey(array_values($draftIdsByCaseId))
            ->whereIn('case_id', array_keys($draftIdsByCaseId))
            ->where('status', OnboardingDraft::STATUS_PENDING)
            ->get(['id', 'case_id', 'payload_ciphertext']);
        $names = [];

        foreach ($drafts as $draft) {
            $caseId = (int) $draft->case_id;
            if (($draftIdsByCaseId[$caseId] ?? null) !== (int) $draft->id) {
                continue;
            }

            try {
                $person = json_decode(Crypt::decryptString($draft->payload_ciphertext), true, 512, JSON_THROW_ON_ERROR);
            } catch (DecryptException|JsonException) {
                Log::warning('Onboarding draft display name could not be read.', [
                    'case_id' => $caseId,
                    'draft_id' => (int) $draft->id,
                ]);

                continue;
            }

            $name = is_array($person) && is_string($person['legal_name'] ?? null) ? trim($person['legal_name']) : '';
            if ($name !== '') {
                $names[$caseId] = $name;
            }
        }

        return $names;
    }

    public function markConsumed(int $draftId): void
    {
        DB::transaction(function () use ($draftId): void {
            /** @var OnboardingDraft $draft */
            $draft = OnboardingDraft::query()
                ->whereKey($draftId)
                ->lockForUpdate()
                ->firstOrFail();

            if ((string) $draft->status === OnboardingDraft::STATUS_CONSUMED) {
                return;
            }

            if ((string) $draft->status !== OnboardingDraft::STATUS_PENDING) {
                throw new ConflictException('The onboarding draft is not consumable.', [
                    'reason' => 'ONBOARDING_DRAFT_NOT_CONSUMABLE',
                    'status' => (string) $draft->status,
                ]);
            }

            $draft->forceFill([
                'status' => OnboardingDraft::STATUS_CONSUMED,
                'pending_employee_no' => null,
                'consumed_at' => $this->clock->now(),
                'updated_at' => $this->clock->now(),
            ])->save();
        });
    }

    private function assertEmployeeNumberMatches(OnboardingDraft $draft, string $employeeNo): void
    {
        if ((string) $draft->employee_no !== $employeeNo) {
            throw new ValidationException([], 'The onboarding idempotency key belongs to another employee number.', [
                'reason' => 'ONBOARDING_DRAFT_KEY_EMPLOYEE_MISMATCH',
            ]);
        }
    }

    /**
     * An unattached draft can only be replayed when the encrypted person
     * payload is the same. Once attached, the case/idempotency result is the
     * authoritative replay and the submitted payload is ignored.
     *
     * @param  array<string, mixed>  $person
     */
    private function assertPersonPayloadMatches(OnboardingDraft $draft, array $person): void
    {
        try {
            $existing = json_decode(
                Crypt::decryptString((string) $draft->payload_ciphertext),
                true,
                512,
                JSON_THROW_ON_ERROR,
            );
        } catch (DecryptException|JsonException) {
            throw new ConflictException('The onboarding idempotency payload does not match.', [
                'reason' => 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            ]);
        }

        if (! is_array($existing) || $this->canonicalPayload($existing) !== $this->canonicalPayload($person)) {
            throw new ConflictException('The onboarding idempotency payload does not match.', [
                'reason' => 'IDEMPOTENCY_PAYLOAD_MISMATCH',
            ]);
        }
    }

    /**
     * @param  array<mixed>  $payload
     */
    private function canonicalPayload(array $payload): string
    {
        if (! array_is_list($payload)) {
            ksort($payload, SORT_STRING);
        }

        foreach ($payload as $key => $value) {
            if (is_array($value)) {
                $payload[$key] = json_decode($this->canonicalPayload($value), true, 512, JSON_THROW_ON_ERROR);
            }
        }

        return json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    }

    /**
     * @return array{
     *     draft_id:int,
     *     employee_no:string,
     *     case_id:int|null,
     *     idempotency_key:string,
     *     status:string,
     *     replayed:bool
     * }
     */
    private function snapshot(OnboardingDraft $draft, bool $replayed): array
    {
        return [
            'draft_id' => (int) $draft->id,
            'employee_no' => (string) $draft->employee_no,
            'case_id' => $draft->case_id !== null ? (int) $draft->case_id : null,
            'idempotency_key' => (string) $draft->idempotency_key,
            'status' => (string) $draft->status,
            'replayed' => $replayed,
        ];
    }
}
