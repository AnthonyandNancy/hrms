<?php

declare(strict_types=1);

namespace App\Modules\Platform\Services;

use App\Modules\Platform\Contracts\IdempotencyRunner;
use App\Modules\Platform\Contracts\IdempotentResult;
use App\Modules\Platform\Models\IdempotencyKey;
use App\Shared\Exceptions\ConflictException;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Database\ConcurrencyErrorDetector;
use Illuminate\Database\DeadlockException;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Reserves an idempotency key before executing an operation, replays the
 * stored HTTP result for the same key+payload, and frees failed reservations.
 * Module services must call this within the same transaction as their write.
 */
final class IdempotencyService implements IdempotencyRunner
{
    private const TTL_SECONDS = 86400;

    /**
     * @param  array<string, mixed>  $payload
     * @param  Closure(): array{http_status: int, body: array<string, mixed>, resource_type?: string, resource_id?: string}  $operation
     */
    public function run(
        int $principalId,
        string $scope,
        string $key,
        array $payload,
        Closure $operation,
        bool $retryOnDeadlock = false,
    ): IdempotentResult {
        $hash = $this->hash($payload);
        $existing = $this->find($principalId, $scope, $key);

        if ($existing !== null) {
            $replay = $this->resume($existing, $hash);

            if ($replay !== null) {
                return $replay;
            }
        }

        try {
            $record = IdempotencyKey::query()->create([
                'principal_id' => $principalId,
                'scope' => $scope,
                'key' => $key,
                'request_hash' => $hash,
                'status' => IdempotencyKey::STATUS_IN_PROGRESS,
                'expires_at' => CarbonImmutable::now('UTC')->addSeconds(self::TTL_SECONDS),
                'created_at' => CarbonImmutable::now('UTC'),
            ]);
        } catch (UniqueConstraintViolationException) {
            // Another process raced us. Its reservation is authoritative.
            $record = $this->find($principalId, $scope, $key);

            if ($record === null) {
                throw new ConflictException(
                    'The request is already being processed.',
                    ['reason' => 'IDEMPOTENCY_IN_PROGRESS'],
                );
            }

            $replay = $this->resume($record, $hash);

            if ($replay !== null) {
                return $replay;
            }

            throw new ConflictException(
                'The request is already being processed.',
                ['reason' => 'IDEMPOTENCY_IN_PROGRESS'],
            );
        }

        $attempts = $retryOnDeadlock ? 3 : 1;
        $attempt = 0;

        while (true) {
            $attempt++;

            try {
                return DB::transaction(fn (): IdempotentResult => $this->execute($record, $operation));
            } catch (Throwable $exception) {
                if ($attempt < $attempts && $this->isDeadlockException($exception)) {
                    usleep(random_int(50_000, 150_000));

                    continue;
                }

                $this->releaseReservation($record);

                throw $exception;
            }
        }
    }

    /**
     * Returns a completed replay, or null when a stale FAILED reservation was
     * removed and the caller may reserve the key again.
     */
    private function resume(IdempotencyKey $record, string $hash): ?IdempotentResult
    {
        if (! hash_equals($record->request_hash, $hash)) {
            throw new ConflictException(
                'The idempotency key was reused with a different request payload.',
                ['reason' => 'IDEMPOTENCY_PAYLOAD_MISMATCH'],
            );
        }

        if ($record->status === IdempotencyKey::STATUS_COMPLETED) {
            return new IdempotentResult(
                (int) $record->response_status,
                (array) ($record->response_body_json ?? []),
                true,
            );
        }

        if ($record->status === IdempotencyKey::STATUS_FAILED) {
            $record->delete();

            return null;
        }

        throw new ConflictException(
            'The request is already being processed.',
            ['reason' => 'IDEMPOTENCY_IN_PROGRESS'],
        );
    }

    /**
     * @param  Closure(): array{http_status: int, body: array<string, mixed>, resource_type?: string, resource_id?: string}  $operation
     */
    private function execute(IdempotencyKey $record, Closure $operation): IdempotentResult
    {
        $result = $operation();

        if (($result['replayable'] ?? true) === false) {
            $record->delete();

            return new IdempotentResult(
                (int) $result['http_status'],
                (array) $result['body'],
                false,
                false,
            );
        }

        $record->forceFill([
            'status' => IdempotencyKey::STATUS_COMPLETED,
            'response_status' => (int) $result['http_status'],
            'response_body_json' => $result['body'],
            'resource_type' => $result['resource_type'] ?? null,
            'resource_id' => $result['resource_id'] ?? null,
        ])->save();

        return new IdempotentResult((int) $result['http_status'], (array) $result['body'], false, true);
    }

    private function releaseReservation(IdempotencyKey $record): void
    {
        try {
            IdempotencyKey::query()->whereKey($record->getKey())->delete();
        } catch (Throwable) {
            // Cleanup must never replace the operation or transaction error.
        }
    }

    private function isDeadlockException(Throwable $exception): bool
    {
        if ($exception instanceof DeadlockException) {
            return true;
        }

        if ($exception instanceof QueryException) {
            $sqlState = (string) ($exception->errorInfo[0] ?? $exception->getCode());
            $driverCode = (int) ($exception->errorInfo[1] ?? 0);

            if ($sqlState === '40001' || $driverCode === 1213 || (int) $exception->getCode() === 40001) {
                return true;
            }
        }

        return (new ConcurrencyErrorDetector)->causedByConcurrencyError($exception)
            || ($exception->getPrevious() !== null && $this->isDeadlockException($exception->getPrevious()));
    }

    private function find(int $principalId, string $scope, string $key): ?IdempotencyKey
    {
        return IdempotencyKey::query()
            ->where('principal_id', $principalId)
            ->where('scope', $scope)
            ->where('key', $key)
            ->first();
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function hash(array $payload): string
    {
        return hash('sha256', json_encode($this->normalize($payload), JSON_THROW_ON_ERROR));
    }

    /**
     * Sort keys recursively so semantically identical JSON objects compare equal.
     *
     * @param  array<mixed>  $payload
     * @return array<mixed>
     */
    private function normalize(array $payload): array
    {
        if (! array_is_list($payload)) {
            ksort($payload);
        }

        foreach ($payload as $key => $value) {
            if (is_array($value)) {
                $payload[$key] = $this->normalize($value);
            }
        }

        return $payload;
    }
}
