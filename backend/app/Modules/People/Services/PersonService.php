<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Models\Person;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Observability\AuditRecorder;
use Illuminate\Support\Facades\DB;

final class PersonService
{
    public function __construct(
        private readonly AuditRecorder $audit,
        private readonly PersonPrivacy $privacy,
    ) {}

    /**
     * @param  array<string, mixed>  $input
     */
    public function open(array $input, ?int $actorUserId): Person
    {
        $idType = isset($input['id_type']) ? mb_strtoupper((string) $input['id_type']) : null;
        $idNumber = isset($input['id_number']) ? (string) $input['id_number'] : null;
        $identityHash = ($idType !== null && $idNumber !== null && $idNumber !== '')
            ? $this->privacy->hashIdentity($idType, $idNumber)
            : null;

        if ($identityHash !== null && Person::query()->where('id_type', $idType)->where('id_number_hash', $identityHash)->exists()) {
            throw new ConflictException(
                'A person with the same identity document already exists.',
                ['reason' => 'PERSON_IDENTITY_DUPLICATE'],
            );
        }

        $person = Person::query()->create([
            'legal_name' => (string) $input['legal_name'],
            'preferred_name' => $input['preferred_name'] ?? null,
            'id_type' => $idType,
            'id_number_ciphertext' => $idNumber !== null && $idNumber !== '' ? $identityHash === null ? null : $idNumber : null,
            'id_number_hash' => $identityHash,
            'birth_date' => $input['birth_date'] ?? null,
            'gender' => $input['gender'] ?? null,
            'nationality' => $input['nationality'] ?? null,
            'mobile_ciphertext' => isset($input['mobile']) ? (string) $input['mobile'] : null,
            'email' => $input['email'] ?? null,
        ]);

        $this->audit->record(
            actorUserId: $actorUserId,
            action: 'people.person.created',
            aggregateType: 'person',
            aggregateId: $person->id,
            after: [
                'person_id' => (int) $person->id,
                'id_type' => $idType,
                'has_identity_hash' => $identityHash !== null,
            ],
        );

        return $person;
    }

    /**
     * Revise the non-identity profile fields that an employee import may
     * update. Mobile is stored through the Person model's encrypted cast, the
     * same encryption-at-rest path used by open(). Audit payloads carry field
     * names and non-sensitive values only; identity and contact values are
     * never written to audit evidence.
     *
     * @param  array<string, mixed>  $changes
     */
    public function revise(int $personId, array $changes, int $actorUserId): Person
    {
        return DB::transaction(function () use ($personId, $changes, $actorUserId): Person {
            $person = Person::query()->whereKey($personId)->lockForUpdate()->first();

            if ($person === null) {
                throw new NotFoundOrForbiddenException;
            }

            $allowed = array_intersect_key($changes, array_flip(['legal_name', 'email', 'mobile']));
            $before = [];
            $after = [];

            foreach ($allowed as $key => $value) {
                $current = $key === 'mobile'
                    ? $person->getAttribute('mobile_ciphertext')
                    : $person->getAttribute($key);

                if ($current === $value) {
                    continue;
                }

                // Platform audit rejects raw contact keys and ADR-0009 requires
                // PII-free evidence. Record the actual legal name but only the
                // presence transition for contact fields.
                if ($key === 'email' || $key === 'mobile') {
                    $before[$key.'_present'] = is_string($current) && $current !== '';
                    $after[$key.'_present'] = is_string($value) && $value !== '';
                } else {
                    $before[$key] = $current;
                    $after[$key] = $value;
                }

                $person->setAttribute($key === 'mobile' ? 'mobile_ciphertext' : $key, $value);
            }

            if ($before === []) {
                return $person;
            }

            $person->save();

            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'people.person.revised',
                aggregateType: 'person',
                aggregateId: $personId,
                before: $before,
                after: $after,
            );

            return $person->refresh();
        });
    }
}
