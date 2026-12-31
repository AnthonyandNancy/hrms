<?php

declare(strict_types=1);

namespace App\Modules\Time\Http;

use App\Modules\Organization\Contracts\CompanyProfileReader;
use App\Modules\Time\Contracts\EmploymentDirectory;
use App\Modules\Time\Contracts\EmploymentSnapshot;
use App\Modules\Time\Contracts\TimeActor;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Shared\Exceptions\NoActiveEmploymentException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;

/**
 * Resolves the caller once per request and applies Time's resource scope. The
 * route capability middleware answers "may this actor use this feature"; this
 * helper answers "may this actor touch this employment". Single company means
 * there is no tenant or legal-entity predicate left.
 */
final class TimeRequestScope
{
    public function __construct(
        private readonly TimeActorResolver $actors,
        private readonly EmploymentDirectory $employments,
        private readonly CompanyProfileReader $company,
        private readonly Clock $clock,
    ) {}

    public function actor(Request $request): TimeActor
    {
        $actor = $this->actors->resolve($request);

        if ($actor === null) {
            throw new AuthenticationException;
        }

        return $actor;
    }

    public function employment(TimeActor $actor, int $employmentId, string $businessDate, ?string $capability = null): EmploymentSnapshot
    {
        BusinessDate::parse($businessDate);

        if ($actor->employmentId === null && $employmentId <= 0) {
            throw new NoActiveEmploymentException('time.self');
        }

        $snapshot = $this->employments->snapshot($employmentId, $businessDate);

        $allowed = $capability !== null
            ? $actor->canAccessEmployment($capability, $employmentId)
            : $actor->canReadEmployment($employmentId);

        if ($snapshot === null || ! $allowed) {
            throw new NotFoundOrForbiddenException;
        }

        return $snapshot;
    }

    /**
     * A schedule may target only an employment that is active for a new
     * management write. A terminated or suspended employment remains readable
     * for history, but cannot receive a new shift.
     */
    public function activeEmployment(TimeActor $actor, int $employmentId, string $businessDate, ?string $capability = null): EmploymentSnapshot
    {
        return $this->assertEmploymentActive(
            $this->employment($actor, $employmentId, $businessDate, $capability),
        );
    }

    /**
     * Resolve a subject for a write/preview and require it to be active for
     * the business date. Row scope is resolved first so an out-of-scope
     * subject still fails with 404 instead of leaking status via 422.
     */
    public function activeSubjectEmployment(
        TimeActor $actor,
        string $businessDate,
        ?int $requestedEmploymentId,
        ?string $capability,
    ): EmploymentSnapshot {
        return $this->assertEmploymentActive(
            $this->subjectEmployment($actor, $businessDate, $requestedEmploymentId, $capability),
        );
    }

    /**
     * Resolve a subject for a management or self command. V2.5 management
     * screens must select the subject explicitly; only a SELF actor with no
     * requested id may fall back to the session employment. For management
     * actors the subject is never silently replaced by the actor's own row.
     */
    public function subjectEmployment(TimeActor $actor, string $businessDate, ?int $requestedEmploymentId = null, ?string $capability = null): EmploymentSnapshot
    {
        $employmentId = $requestedEmploymentId;

        if ($employmentId === null || $employmentId <= 0) {
            if (! $this->isSelfScope($actor, $capability)) {
                if ($capability !== null && $actor->isSelfOnly($capability)) {
                    throw new NoActiveEmploymentException('SELF');
                }

                throw new ValidationException([
                    'employment_id' => ['An explicit employee subject is required for management operations.'],
                ], 'An explicit employee subject is required for management operations.', [
                    'reason' => 'SUBJECT_REQUIRED',
                ]);
            }

            $employmentId = $actor->employmentId;
        }

        if ($employmentId === null || $employmentId <= 0) {
            throw new NoActiveEmploymentException('SELF');
        }

        return $this->employment($actor, $employmentId, $businessDate, $capability);
    }

    /**
     * Management reads always select the employee explicitly. This helper is
     * intentionally separate from session-self convenience used by explicit
     * self modes and commands.
     */
    public function selectedSubjectEmployment(
        TimeActor $actor,
        string $businessDate,
        ?int $requestedEmploymentId,
        ?string $capability,
    ): EmploymentSnapshot {
        if ($requestedEmploymentId === null || $requestedEmploymentId <= 0) {
            throw new ValidationException([
                'employment_id' => ['An explicit employee subject is required for management operations.'],
            ], 'An explicit employee subject is required for management operations.', [
                'reason' => 'SUBJECT_REQUIRED',
            ]);
        }

        return $this->employment($actor, $requestedEmploymentId, $businessDate, $capability);
    }

    /**
     * Resolve the caller's own employment or fail with the explicit SELF
     * business error. Reserved for genuinely self-only reads (for example the
     * legacy self payslip route); management screens use subjectEmployment().
     */
    public function selfEmployment(TimeActor $actor, string $businessDate, ?int $requestedEmploymentId = null): EmploymentSnapshot
    {
        $employmentId = $requestedEmploymentId ?? $actor->employmentId;

        if ($employmentId === null || $employmentId <= 0) {
            throw new NoActiveEmploymentException('SELF');
        }

        return $this->employment($actor, $employmentId, $businessDate);
    }

    /**
     * The company scope used to be proven by a legal-entity id set. There is
     * exactly one company now, so a COMPANY/HR/ADMIN actor is in scope and a
     * SELF/MANAGED actor is not.
     */
    public function assertCompanyScope(TimeActor $actor, ?string $capability = null): void
    {
        if (! $this->canReadCompanyScope($actor, $capability)) {
            throw new NotFoundOrForbiddenException;
        }
    }

    public function canReadCompanyScope(TimeActor $actor, ?string $capability = null): bool
    {
        if ($capability !== null) {
            return $actor->canReadCompanyScope($capability);
        }

        return in_array($actor->scope, ['COMPANY', 'HR', 'ADMIN'], true);
    }

    private function isSelfScope(TimeActor $actor, ?string $capability): bool
    {
        if ($capability === null) {
            return $actor->scope === 'SELF';
        }

        $scope = $actor->scopeFor($capability);

        return $scope !== null
            && $actor->employmentId !== null
            && $scope === [$actor->employmentId];
    }

    private function assertEmploymentActive(EmploymentSnapshot $snapshot): EmploymentSnapshot
    {
        if ($snapshot->archived || ! in_array($snapshot->status, ['ACTIVE', 'PROBATION', 'LEAVE'], true)) {
            throw new ValidationException(
                ['employment_id' => ['The employment is not active on the requested business date.']],
                'The employment is not active on the requested business date.',
                ['reason' => 'EMPLOYMENT_NOT_ACTIVE'],
            );
        }

        return $snapshot;
    }

    public function validateDate(?string $value, string $field, bool $required = true): string
    {
        if ($value === null || $value === '') {
            if (! $required) {
                return $this->today()->value();
            }

            throw new ValidationException([$field => ["The {$field} field is required."]]);
        }

        $date = BusinessDate::tryFrom($value);

        if ($date === null) {
            throw new ValidationException([$field => ["The {$field} field must be a real calendar date in YYYY-MM-DD format."]]);
        }

        return $date->value();
    }

    /**
     * Business dates are company dates: use the company profile timezone and
     * the shared clock, never a server-local or per-tenant timezone.
     */
    public function today(): BusinessDate
    {
        return BusinessDate::today($this->company->current()->timezone, $this->clock);
    }

    public function resolveDate(?string $value, string $field = 'as_of'): string
    {
        return $this->validateDate($value, $field, false);
    }
}
