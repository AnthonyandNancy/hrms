<?php

declare(strict_types=1);

namespace App\Modules\IAM\Auth;

use App\Modules\IAM\Authorization\CapabilityAvailability;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Services\FieldPolicyService;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType as Anchor;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\BindingGrant;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Authorization\Contracts\AuthorityBindingRepository;
use App\Shared\Authorization\Contracts\CaseMembershipDirectory;
use App\Shared\Authorization\Contracts\ElevationGrantDirectory;
use App\Shared\Authorization\Contracts\OrganizationScopeDirectory;
use App\Shared\Authorization\Contracts\PayrollRunMembershipDirectory;
use App\Shared\Authorization\Contracts\PersonEmploymentDirectory;
use App\Shared\Authorization\Contracts\SensitiveAccessAuditor;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\FieldSet;
use App\Shared\Authorization\ResourceRef;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Time\Clock;
use Illuminate\Database\Eloquent\Builder;

/**
 * Default-deny authorization engine.
 *
 * Resolution order for one binding: principal+auth_version -> capability ->
 * effective dates -> anchor target. The single-company instance has no tenant
 * predicate. Row predicates are unions; field profiles are resolved per
 * covered row and never merged across bindings that do not cover the row.
 */
final class CapabilityAuthorizer implements Authorizer
{
    /**
     * Capabilities whose SELF anchor is the authenticated user account itself.
     * A user is an access subject and may exist before or without an
     * employment record; requiring one here would lock out onboarding,
     * break-glass and password/MFA recovery.
     *
     * @var list<string>
     */
    private const INTRINSIC_SELF_CAPABILITIES = [
        'iam.session.manage',
    ];

    private const FIELD_SCHEMAS = [
        'lifecycle_case' => [
            'employee_name' => FieldProfile::P1_INTERNAL,
        ],
        'employee' => [
            'id' => FieldProfile::P0_PUBLIC,
            'employee_no' => FieldProfile::P0_PUBLIC,
            'employment_id' => FieldProfile::P0_PUBLIC,
            'person_id' => FieldProfile::P0_PUBLIC,
            'person_name' => FieldProfile::P0_PUBLIC,
            'status' => FieldProfile::P0_PUBLIC,
            'employment_type' => FieldProfile::P0_PUBLIC,
            'hire_date' => FieldProfile::P0_PUBLIC,
            'valid_from' => FieldProfile::P0_PUBLIC,
            'valid_to' => FieldProfile::P0_PUBLIC,
            'archived_at' => FieldProfile::P0_PUBLIC,
            'archived_by' => FieldProfile::P0_PUBLIC,
            'archive_reason' => FieldProfile::P0_PUBLIC,
            'org_unit_name' => FieldProfile::P0_PUBLIC,
            'position_title' => FieldProfile::P0_PUBLIC,
            'manager_employment_id' => FieldProfile::P0_PUBLIC,
            'display_name' => FieldProfile::P0_PUBLIC,
            'org_unit' => FieldProfile::P0_PUBLIC,
            'job_title' => FieldProfile::P0_PUBLIC,
            'email' => FieldProfile::P1_INTERNAL,
            'mobile' => FieldProfile::P1_INTERNAL,
            'address' => FieldProfile::P1_INTERNAL,
            'id_number' => FieldProfile::P2_SENSITIVE,
            'bank_account' => FieldProfile::P2_SENSITIVE,
            'contract_amount' => FieldProfile::P2_SENSITIVE,
            'salary' => FieldProfile::P3_RESTRICTED,
            'health' => FieldProfile::P3_RESTRICTED,
            'background_check' => FieldProfile::P3_RESTRICTED,
            'person.id' => FieldProfile::P0_PUBLIC,
            'person.legal_name' => FieldProfile::P0_PUBLIC,
            'person.preferred_name' => FieldProfile::P0_PUBLIC,
            'person.email' => FieldProfile::P1_INTERNAL,
            'terms' => FieldProfile::P1_INTERNAL,
            'terms.id' => FieldProfile::P1_INTERNAL,
            'terms.version' => FieldProfile::P1_INTERNAL,
            'terms.effective_from' => FieldProfile::P1_INTERNAL,
            'terms.effective_to' => FieldProfile::P1_INTERNAL,
            'terms.work_location' => FieldProfile::P1_INTERNAL,
            'terms.work_schedule' => FieldProfile::P1_INTERNAL,
            'terms.salary_scheme_code' => FieldProfile::P1_INTERNAL,
            'terms.notice_period_days' => FieldProfile::P1_INTERNAL,
            'terms.confidentiality' => FieldProfile::P1_INTERNAL,
            'terms.non_compete' => FieldProfile::P1_INTERNAL,
            'terms.probation_end_date' => FieldProfile::P1_INTERNAL,
            'current_assignment' => FieldProfile::P0_PUBLIC,
            'current_assignment.id' => FieldProfile::P0_PUBLIC,
            'current_assignment.org_unit_id' => FieldProfile::P0_PUBLIC,
            'current_assignment.org_unit_name' => FieldProfile::P0_PUBLIC,
            'current_assignment.position_id' => FieldProfile::P0_PUBLIC,
            'current_assignment.position_title' => FieldProfile::P0_PUBLIC,
            'current_assignment.assignment_type' => FieldProfile::P0_PUBLIC,
            'current_assignment.is_primary' => FieldProfile::P0_PUBLIC,
            'current_assignment.valid_from' => FieldProfile::P0_PUBLIC,
            'current_assignment.valid_to' => FieldProfile::P0_PUBLIC,
            'active_contracts' => FieldProfile::P1_INTERNAL,
            'active_contracts.*.id' => FieldProfile::P1_INTERNAL,
            'active_contracts.*.version' => FieldProfile::P1_INTERNAL,
            'active_contracts.*.signed_at' => FieldProfile::P1_INTERNAL,
            'active_contracts.*.expires_at' => FieldProfile::P1_INTERNAL,
            'active_contracts.*.retention_class' => FieldProfile::P1_INTERNAL,
        ],
        'user' => [
            'id' => FieldProfile::P0_PUBLIC,
            'username' => FieldProfile::P0_PUBLIC,
            'status' => FieldProfile::P1_INTERNAL,
            'email' => FieldProfile::P1_INTERNAL,
        ],
        'payslip' => [
            'id' => FieldProfile::P0_PUBLIC,
            'period' => FieldProfile::P0_PUBLIC,
            'gross' => FieldProfile::P3_RESTRICTED,
            'net' => FieldProfile::P3_RESTRICTED,
            'deductions' => FieldProfile::P3_RESTRICTED,
        ],
        'employee_compensation' => [
            'id' => FieldProfile::P0_PUBLIC,
            'employment_id' => FieldProfile::P0_PUBLIC,
            'contract_version_id' => FieldProfile::P1_INTERNAL,
            'effective_from' => FieldProfile::P0_PUBLIC,
            'effective_to' => FieldProfile::P0_PUBLIC,
            'status' => FieldProfile::P0_PUBLIC,
            'currency' => FieldProfile::P0_PUBLIC,
            'salary_scheme_code' => FieldProfile::P1_INTERNAL,
            'payroll_scheme_id' => FieldProfile::P1_INTERNAL,
            'payroll_scheme_version' => FieldProfile::P1_INTERNAL,
            'content_hash' => FieldProfile::P1_INTERNAL,
            'supersedes_id' => FieldProfile::P0_PUBLIC,
            'base_salary_cents' => FieldProfile::P3_RESTRICTED,
            'parameter_overrides' => FieldProfile::P3_RESTRICTED,
        ],
        'benefit_enrollment' => [
            'id' => FieldProfile::P0_PUBLIC,
            'plan_id' => FieldProfile::P0_PUBLIC,
            'employment_id' => FieldProfile::P0_PUBLIC,
            'base_amount_cents' => FieldProfile::P3_RESTRICTED,
            'employee_rate' => FieldProfile::P1_INTERNAL,
            'employer_rate' => FieldProfile::P1_INTERNAL,
            'employee_contribution_cents' => FieldProfile::P3_RESTRICTED,
            'employer_contribution_cents' => FieldProfile::P3_RESTRICTED,
            'effective_from' => FieldProfile::P0_PUBLIC,
            'effective_to' => FieldProfile::P0_PUBLIC,
            'version' => FieldProfile::P0_PUBLIC,
        ],
        'benefit_transaction' => [
            'id' => FieldProfile::P0_PUBLIC,
            'enrollment_id' => FieldProfile::P0_PUBLIC,
            'employment_id' => FieldProfile::P0_PUBLIC,
            'period' => FieldProfile::P0_PUBLIC,
            'base_amount_cents' => FieldProfile::P3_RESTRICTED,
            'employee_amount_cents' => FieldProfile::P3_RESTRICTED,
            'employer_amount_cents' => FieldProfile::P3_RESTRICTED,
            'total_amount_cents' => FieldProfile::P3_RESTRICTED,
            'payroll_run_id' => FieldProfile::P1_INTERNAL,
            'entry_type' => FieldProfile::P0_PUBLIC,
            'reversal_of_id' => FieldProfile::P0_PUBLIC,
            'reversed_by_id' => FieldProfile::P0_PUBLIC,
            'reason' => FieldProfile::P1_INTERNAL,
            'source_hash' => FieldProfile::P1_INTERNAL,
            'status' => FieldProfile::P0_PUBLIC,
        ],
        'salary_adjustment' => [
            'id' => FieldProfile::P0_PUBLIC,
            'employment_id' => FieldProfile::P0_PUBLIC,
            'effective_from' => FieldProfile::P0_PUBLIC,
            'currency' => FieldProfile::P0_PUBLIC,
            'case_id' => FieldProfile::P1_INTERNAL,
            'compensation_id' => FieldProfile::P1_INTERNAL,
            'reason' => FieldProfile::P1_INTERNAL,
            'base_salary_cents' => FieldProfile::P3_RESTRICTED,
        ],
    ];

    public function __construct(
        private readonly AuthorityBindingRepository $bindings,
        private readonly PersonEmploymentDirectory $people,
        private readonly OrganizationScopeDirectory $organization,
        private readonly CaseMembershipDirectory $cases,
        private readonly PayrollRunMembershipDirectory $payroll,
        private readonly SensitiveAccessAuditor $auditor,
        private readonly AccessSubjectStateDirectory $subjects,
        private readonly Clock $clock,
        private readonly CapabilityAvailability $capabilities,
        private readonly FieldPolicyService $fieldPolicies,
    ) {}

    public function constrain(Builder $query, Principal $p, string $capability, string $businessDate): Builder
    {
        $this->assertPrincipalIntegrity($p);
        $this->assertLiveSubject($p);

        if (! $this->capabilities->isActive($capability)) {
            return $query->whereRaw('1 = 0');
        }

        $grants = $this->matchingBindings($p, $capability, $businessDate);

        if ($grants === []) {
            // Default deny: an unsatisfiable predicate retains a valid Builder.
            return $query->whereRaw('1 = 0');
        }

        $model = $query->getModel();
        $table = $model->getTable();
        // Resolve the real FROM/alias on the outer builder before entering the
        // nested where() closure: Eloquent creates a fresh inner builder there,
        // which would otherwise reset an aliased query to the model's table.
        $employmentAlias = $this->employmentTableAlias($table, $query);

        return $query->where(function (Builder $outer) use ($grants, $p, $capability, $businessDate, $table, $employmentAlias): void {
            foreach ($grants as $grant) {
                $outer->orWhere(function (Builder $inner) use ($grant, $p, $capability, $businessDate, $table, $employmentAlias): void {
                    $this->constrainForGrant($inner, $grant, $p, $capability, $businessDate, $table, $employmentAlias);
                });
            }
        });
    }

    public function permits(Principal $p, string $capability, string $businessDate): bool
    {
        $this->assertPrincipalIntegrity($p);
        $this->assertLiveSubject($p);

        if (! $this->capabilities->isActive($capability)) {
            return false;
        }

        if ($capability === 'iam.session.manage' && $p->sessionId() !== null) {
            return true;
        }

        if ($p->breakGlassGrantId() !== null && $this->breakGlassAllows($p, $capability)) {
            return true;
        }

        // Feature access follows the capability grant itself, matching the
        // permission-string gate in RuoYi's `@ss.hasPermi`. Row scope is never
        // a feature gate: it is applied by constrain()/allows() or by the
        // owning domain query, all of which deny by default.
        return $this->matchingBindings($p, $capability, $businessDate) !== [];
    }

    public function allows(Principal $p, string $capability, AnchorRef $anchor, string $businessDate): bool
    {
        $this->assertPrincipalIntegrity($p);
        $this->assertLiveSubject($p);

        if (! $this->capabilities->isActive($capability)) {
            return false;
        }

        if ($capability === 'iam.session.manage' && $p->sessionId() !== null) {
            return true;
        }

        if ($p->breakGlassGrantId() !== null && $this->breakGlassAllows($p, $capability)) {
            return true;
        }

        foreach ($this->matchingBindings($p, $capability, $businessDate) as $grant) {
            if (! $this->matchingAnchorType($grant, $anchor, $capability)) {
                continue;
            }

            $anchorId = $anchor->id;

            if ($anchor->type->requiresAnchorId() && $anchorId === null) {
                continue;
            }

            if ($this->anchorAllows($grant, $p->userId(), $capability, $anchorId, $businessDate)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Return concrete binding evidence for the notice scheduler. This method
     * deliberately reuses the same matchingBindings, matchingAnchorType and
     * anchorAllows checks as allows(); session, elevation and intrinsic paths
     * never produce stable evidence.
     *
     * @param  list<AnchorRef>  $anchors
     * @return list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>
     */
    public function noticePublicationEvidence(Principal $p, array $anchors, string $businessDate): array
    {
        $this->assertPrincipalIntegrity($p);
        $this->assertLiveSubject($p);

        if ($p->breakGlassGrantId() !== null || $p->sessionId() === null) {
            return [];
        }

        $evidence = [];
        foreach ($this->matchingBindings($p, 'engagement.notice.publish', $businessDate) as $grant) {
            foreach ($anchors as $anchor) {
                if ($this->matchingAnchorType($grant, $anchor, 'engagement.notice.publish')
                    && (! $anchor->type->requiresAnchorId() || $anchor->id !== null)
                    && $this->anchorAllows($grant, $p->userId(), 'engagement.notice.publish', $anchor->id, $businessDate)) {
                    $evidence[] = $this->normalizeNoticePublicationEvidence([
                        'binding_id' => $grant->id,
                        'capability' => $grant->capabilityCode,
                        'anchor_type' => $anchor->type->value,
                        'anchor_id' => $anchor->id,
                        'valid_to' => $grant->validTo,
                    ]);
                }
            }
        }

        return $evidence;
    }

    /**
     * @param  list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>  $evidence
     * @param  list<AnchorRef>  $anchors
     */
    public function noticePublicationEvidenceIsCurrent(
        int $userId,
        int $authVersion,
        array $evidence,
        array $anchors,
        string $businessDate,
    ): bool {
        if ($evidence === []) {
            return false;
        }

        $current = $this->noticePublicationEvidenceForIdentity($userId, $authVersion, $anchors, $businessDate);

        foreach ($evidence as $captured) {
            foreach ($current as $candidate) {
                if ($this->noticePublicationEvidenceMatches($candidate, $captured)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Runtime runner variant. It uses only the captured human identity and
     * the same binding/anchor evaluation, without constructing a Principal.
     *
     * @param  list<AnchorRef>  $anchors
     * @return list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>
     */
    public function noticePublicationEvidenceForIdentity(int $userId, int $authVersion, array $anchors, string $businessDate): array
    {
        $evidence = [];

        foreach ($this->matchingBindingsForIdentity($userId, $authVersion, 'engagement.notice.publish', $businessDate) as $grant) {
            foreach ($anchors as $anchor) {
                if ($this->matchingAnchorType($grant, $anchor, 'engagement.notice.publish')
                    && (! $anchor->type->requiresAnchorId() || $anchor->id !== null)
                    && $this->anchorAllows($grant, $userId, 'engagement.notice.publish', $anchor->id, $businessDate)) {
                    $evidence[] = $this->normalizeNoticePublicationEvidence([
                        'binding_id' => $grant->id,
                        'capability' => $grant->capabilityCode,
                        'anchor_type' => $anchor->type->value,
                        'anchor_id' => $anchor->id,
                        'valid_to' => $grant->validTo,
                    ]);
                }
            }
        }

        return $evidence;
    }

    /**
     * @param  array<string, mixed>  $evidence
     * @return array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}
     */
    private function normalizeNoticePublicationEvidence(array $evidence): array
    {
        return [
            'binding_id' => (int) ($evidence['binding_id'] ?? 0),
            'capability' => (string) ($evidence['capability'] ?? ''),
            'anchor_type' => strtoupper((string) ($evidence['anchor_type'] ?? '')),
            'anchor_id' => isset($evidence['anchor_id']) ? (int) $evidence['anchor_id'] : null,
            'valid_to' => isset($evidence['valid_to']) ? (string) $evidence['valid_to'] : null,
        ];
    }

    /**
     * @param  array<string, mixed>  $left
     * @param  array<string, mixed>  $right
     */
    private function noticePublicationEvidenceMatches(array $left, array $right): bool
    {
        $left = $this->normalizeNoticePublicationEvidence($left);
        $right = $this->normalizeNoticePublicationEvidence($right);

        return $left['binding_id'] === $right['binding_id']
            && $left['capability'] === $right['capability']
            && $left['anchor_type'] === $right['anchor_type']
            && $left['anchor_id'] === $right['anchor_id']
            && $left['valid_to'] === $right['valid_to'];
    }

    public function fields(Principal $p, string $capability, ResourceRef $row): FieldSet
    {
        $this->assertPrincipalIntegrity($p);
        $this->assertLiveSubject($p);

        if (! $this->capabilities->isActive($capability)) {
            throw new NotFoundOrForbiddenException;
        }

        $schema = self::FIELD_SCHEMAS[$row->resourceType] ?? null;

        if ($schema === null) {
            return new FieldSet([]);
        }

        $businessDate = $row->businessDate ?? $this->today();
        $grants = $this->matchingBindings($p, $capability, $businessDate);
        $max = null;

        foreach ($grants as $grant) {
            if (! $this->resourceCoveredByGrant($grant, $p, $row, $capability, $businessDate)) {
                continue;
            }

            if ($max === null || $grant->fieldProfile->rank() > $max->rank()) {
                $max = $grant->fieldProfile;
            }
        }

        if ($max === null) {
            throw new NotFoundOrForbiddenException;
        }

        $effective = $capability === 'payroll.export' || str_ends_with($capability, '.export')
            ? ($max->rank() < FieldProfile::P3_RESTRICTED->rank() ? $max : FieldProfile::P3_RESTRICTED)
            : $max;

        $compiledSchema = $this->compileSchema($schema, $row->row());
        $policyProfiles = $this->fieldPolicies->effectiveProfiles(array_map(
            fn (string $field): string => $this->policyKey($row->resourceType, $field),
            array_keys($compiledSchema),
        ));
        $profiles = [];
        foreach ($compiledSchema as $field => $sensitivity) {
            $policy = $policyProfiles[$this->policyKey($row->resourceType, $field)] ?? null;
            if ($policy !== null && $policy->rank() > $sensitivity->rank()) {
                $sensitivity = $policy;
            }

            $profiles[$field] = $sensitivity->isAtMost($effective) ? $sensitivity : FieldProfile::P3_RESTRICTED;
        }

        $set = new FieldSet(
            $profiles,
            exportUnlocked: $capability === 'payroll.export' || str_ends_with($capability, '.export'),
            restrictedVisible: $effective->rank() >= FieldProfile::P3_RESTRICTED->rank(),
        );

        $sensitive = [];
        foreach ($set->profiles() as $field => $profile) {
            // P3 is normally hidden and never "accessed"; when a P3 holder can
            // see it, the projection must leave an audit trail of field names.
            $visible = $set->isVisible($field);
            $revealedRestricted = $profile === FieldProfile::P3_RESTRICTED && $effective->rank() >= FieldProfile::P3_RESTRICTED->rank();

            if ($row->resourceType === 'employee' && ! array_key_exists($field, $row->row())) {
                continue;
            }

            if (in_array($profile, [FieldProfile::P2_SENSITIVE, FieldProfile::P3_RESTRICTED], true)
                && ($visible || $revealedRestricted)) {
                $sensitive[] = $field;
            }
        }

        if ($sensitive !== []) {
            $this->auditor->record(
                userId: $p->userId(),
                capabilityCode: $capability,
                resourceType: $row->resourceType,
                resourceId: $row->id,
                fields: $sensitive,
                context: ['profile' => $effective->value],
            );
        }

        return $set;
    }

    private function policyKey(string $resourceType, string $field): string
    {
        $field = preg_replace('/^active_contracts\.\d+(?=\.)/', 'active_contracts.*', $field) ?? $field;

        return $resourceType.'.'.$field;
    }

    /**
     * Expand row-indexed schema entries into the concrete flat field keys that
     * FieldSet::mask() receives. Unknown row fields remain absent by design.
     *
     * @param  array<string, FieldProfile>  $schema
     * @param  array<string, mixed>  $row
     * @return array<string, FieldProfile>
     */
    private function compileSchema(array $schema, array $row): array
    {
        $compiled = [];

        foreach ($schema as $field => $profile) {
            if (! str_contains($field, '*')) {
                $compiled[$field] = $profile;

                continue;
            }

            $pattern = '/^'.str_replace('\\*', '\\d+', preg_quote($field, '/')).'$/';
            foreach (array_keys($row) as $rowField) {
                if (is_string($rowField) && preg_match($pattern, $rowField) === 1) {
                    $compiled[$rowField] = $profile;
                }
            }
        }

        return $compiled;
    }

    /**
     * @return list<BindingGrant>
     */
    private function matchingBindings(Principal $p, string $capability, string $businessDate): array
    {
        return $this->matchingBindingsForIdentity($p->userId(), $p->authVersion(), $capability, $businessDate);
    }

    /** @return list<BindingGrant> */
    private function matchingBindingsForIdentity(int $userId, int $authVersion, string $capability, string $businessDate): array
    {
        $grants = $this->bindings->effectiveBindings($userId, $capability, $authVersion, $businessDate);

        return array_values(array_filter(
            $grants,
            static fn (BindingGrant $grant): bool => $grant->principalId === $userId
                && $grant->authVersion === $authVersion
                && (CapabilityWildcard::is($grant->capabilityCode) || $grant->capabilityCode === $capability)
                && $grant->isEffectiveOn($businessDate),
        ));
    }

    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function constrainForGrant(
        Builder $query,
        BindingGrant $grant,
        Principal $principal,
        string $capability,
        string $businessDate,
        string $table,
        ?string $employmentAlias = null,
    ): void {
        switch ($grant->anchorType) {
            case Anchor::SELF:
                $employmentIds = $this->people->employmentIdsForUser($principal->userId(), $businessDate);
                $this->whereColumnIn($query, $this->employmentColumn($query), $employmentIds);
                break;

            case Anchor::MANAGED:
                $employmentIds = $this->people->managerEmploymentIds($principal->userId(), $businessDate);
                $this->whereColumnIn($query, $this->employmentColumn($query), $employmentIds);
                break;

            case Anchor::ORG_UNIT:
                $unitIds = $grant->anchorId === null ? [] : [$grant->anchorId];
                $this->constrainOrgUnits($query, $unitIds, $businessDate, $employmentAlias);
                break;

            case Anchor::ORG_SUBTREE:
                $unitIds = $grant->anchorId === null
                    ? []
                    : $this->organization->descendantOrgUnitIds($grant->anchorId);
                $this->constrainOrgUnits($query, $unitIds, $businessDate, $employmentAlias);
                break;

            case Anchor::CASE:
                $this->whereColumnIn($query, 'case_id', [$grant->anchorId]);
                break;

            case Anchor::PAYROLL_RUN:
                $this->whereColumnIn($query, 'payroll_run_id', [$grant->anchorId]);
                break;

            case Anchor::COMPANY:
                // COMPANY is the whole single-company instance. It removes the
                // entity predicate but not the organization/ownership predicates
                // carried by other grants. Emit an explicit tautology: an empty
                // orWhere() group would be dropped by the query builder, and the
                // grant would silently stop widening the scope.
                $query->whereRaw('1 = 1');
                break;
        }
    }

    /**
     * @param  list<int|null>  $ids
     */
    /**
     * @param  Builder<TModel>  $query
     * @param  list<int|null>  $ids
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    /**
     * @param  Builder<TModel>  $query
     * @param  list<int|null>  $ids
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function whereColumnIn(Builder $query, string $column, array $ids): void
    {
        $clean = array_values(array_filter($ids, static fn (?int $id): bool => $id !== null && $id > 0));

        if ($clean === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        $query->whereIn($column, $clean);
    }

    /**
     * Apply an organization anchor to the constrained model.
     *
     * `employments` has no direct organization column: an employment's
     * organization lives on its dated assignment rows owned by People.
     * Emitting the generic `org_unit_id` predicate on that table produced an
     * invalid SQL column for multi-role administrators whose OR group carried
     * both a COMPANY and an ORG_UNIT/ORG_SUBTREE grant (BUG-0129). The
     * employment path resolves ids through PersonEmploymentDirectory so IAM
     * never reads People-owned tables directly. A derived table that already
     * projects `org_unit_id` (for example the employee list query) keeps the
     * direct-column path.
     *
     * @param  Builder<TModel>  $query
     * @param  list<int|null>  $unitIds
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function constrainOrgUnits(Builder $query, array $unitIds, string $businessDate, ?string $employmentAlias = null): void
    {
        $clean = array_values(array_filter($unitIds, static fn (?int $id): bool => $id !== null && $id > 0));

        if ($clean === []) {
            $query->whereRaw('1 = 0');

            return;
        }

        if ($employmentAlias !== null) {
            // IAM must not read the People-owned assignments table directly.
            // Resolve the employment ids through the Shared contract, which
            // People implements with the same as-of assignment semantics.
            $employmentIds = $this->people->employmentIdsForOrgUnits($clean, $businessDate);
            $this->whereColumnIn($query, $employmentAlias.'.id', $employmentIds);

            return;
        }

        $orgColumn = $this->orgColumn($query);

        if ($orgColumn !== '') {
            $this->whereColumnIn($query, $orgColumn, $clean);

            return;
        }

        $employmentColumn = $this->explicitEmploymentColumn($query);

        if ($employmentColumn !== null) {
            $employmentIds = $this->people->employmentIdsForOrgUnits($clean, $businessDate);
            $this->whereColumnIn($query, $employmentColumn, $employmentIds);

            return;
        }

        // Unknown model/query shape: fail closed instead of guessing a
        // nonexistent org_unit_id column.
        $query->whereRaw('1 = 0');
    }

    /**
     * The employment-table alias when `employments` is queried directly, or
     * null when the query is a derived table that already projects its own
     * `org_unit_id` column (for example the employee list query). Supporting
     * `employments as e` avoids silently falling back to a nonexistent
     * `org_unit_id` column for aliased employment queries.
     */
    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function employmentTableAlias(string $modelTable, Builder $query): ?string
    {
        if ($modelTable !== 'employments') {
            return null;
        }

        $from = $query->getQuery()->from;

        if (is_string($from)) {
            $trimmed = trim($from);

            if ($trimmed === 'employments') {
                return 'employments';
            }

            if (preg_match('/^`?employments`?\s+(?:as\s+)?`?([A-Za-z_][A-Za-z0-9_]*)`?$/i', $trimmed, $matches) === 1) {
                return $matches[1];
            }

            return null;
        }

        $sql = (string) ($from->getValue($query->getQuery()->getGrammar()) ?? '');

        if (preg_match('/\bas\s+[`"]?([A-Za-z_][A-Za-z0-9_]*)[`"]?\s*$/i', $sql, $matches) === 1) {
            return $matches[1];
        }

        return null;
    }

    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     *
     * Column that identifies the employment on the constrained model. Models
     * built on `employments` are keyed by `id`; child tables use
     * `employment_id`. Guessing `employment_id` everywhere silently produced
     * zero-row scopes for the employee directory.
     */
    private function employmentColumn(Builder $query): string
    {
        $model = $query->getModel();
        $table = $model->getTable();
        $key = $model->getKeyName();

        if ($table === 'employments') {
            return $this->qualifyColumn($query, $key);
        }

        return $this->explicitEmploymentColumn($query) ?? '';
    }

    /**
     * Explicit organization column declared by the owning model. Derived
     * tables that project org_unit_id (for example the employee list query)
     * must declare it; nothing is guessed from the table name.
     */
    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function explicitOrgColumn(Builder $query): ?string
    {
        $model = $query->getModel();

        if (method_exists($model, 'authorizationOrgColumn')) {
            $column = $model->authorizationOrgColumn();

            return is_string($column) && $column !== '' ? $this->qualifyColumn($query, $column) : null;
        }

        return null;
    }

    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function orgColumn(Builder $query): string
    {
        return $this->explicitOrgColumn($query) ?? '';
    }

    /**
     * Explicit employment column declared by the owning model. Used to derive
     * ORG_UNIT/ORG_SUBTREE scope through PersonEmploymentDirectory for tables
     * that do not carry org_unit_id.
     */
    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function explicitEmploymentColumn(Builder $query): ?string
    {
        $model = $query->getModel();

        if (method_exists($model, 'authorizationEmploymentColumn')) {
            $column = $model->authorizationEmploymentColumn();

            return is_string($column) && $column !== '' ? $this->qualifyColumn($query, $column) : null;
        }

        return null;
    }

    /**
     * @param  Builder<TModel>  $query
     *
     * @template TModel of \Illuminate\Database\Eloquent\Model
     */
    private function qualifyColumn(Builder $query, string $column): string
    {
        $from = $query->getQuery()->from;

        if (is_string($from)) {
            $table = $from;
        } else {
            $sql = (string) ($from->getValue($query->getQuery()->getGrammar()) ?? '');
            $table = preg_match('/\bas\s+[`"]?([A-Za-z_][A-Za-z0-9_]*)[`"]?\s*$/i', $sql, $m) === 1
                ? $m[1]
                : $query->getModel()->getTable();
        }

        if (! is_string($table) || $table === '' || str_contains($column, '.')) {
            return $column;
        }

        return $table.'.'.$column;
    }

    private function matchingAnchorType(BindingGrant $grant, AnchorRef $anchor, string $capability): bool
    {
        // The installer-issued COMPANY wildcard is the explicit system
        // administrator grant. It must cover run/case-scoped collection routes
        // even though the route advertises a narrower anchor type; row-level
        // access is still checked by the owning module's membership contract.
        if (CapabilityWildcard::is($grant->capabilityCode)
            && $grant->anchorType === Anchor::COMPANY
            && $grant->anchorId === null) {
            return true;
        }

        // Manager approvals use the existing MANAGED grant. Workflow still
        // verifies the acting grant on the current node before any write.
        return $grant->anchorType === $anchor->type
            || ($capability === 'workflow.case.decide'
                && $anchor->type === Anchor::CASE
                && $grant->anchorType === Anchor::MANAGED);
    }

    private function anchorAllows(BindingGrant $grant, int $userId, string $capability, ?int $anchorId, string $businessDate): bool
    {
        if (CapabilityWildcard::is($grant->capabilityCode)) {
            // `*` covers every capability, but it is still an entity-scoped
            // grant: it must not widen the anchor the template was bound to.
            return match ($grant->anchorType) {
                Anchor::SELF => true,
                Anchor::MANAGED => $this->people->managerEmploymentIds($userId, $businessDate) !== [],
                Anchor::ORG_UNIT => $anchorId !== null
                    && $anchorId === $grant->anchorId
                    && $this->organization->orgUnitExists($anchorId),
                Anchor::ORG_SUBTREE => $anchorId !== null
                    && $this->organization->orgUnitExists($anchorId)
                    && in_array($anchorId, $this->organization->descendantOrgUnitIds($grant->anchorId ?? 0), true),
                Anchor::CASE => $anchorId !== null && $anchorId === $grant->anchorId,
                Anchor::PAYROLL_RUN => $anchorId !== null && $anchorId === $grant->anchorId,
                Anchor::COMPANY => $grant->anchorId === null,
            };
        }

        return match ($grant->anchorType) {
            Anchor::SELF => in_array($capability, self::INTRINSIC_SELF_CAPABILITIES, true)
                || $this->people->employmentIdsForUser($userId, $businessDate) !== [],
            Anchor::MANAGED => $this->people->managerEmploymentIds($userId, $businessDate) !== [],
            Anchor::ORG_UNIT => $anchorId !== null
                && $anchorId === $grant->anchorId
                && $this->organization->orgUnitExists($anchorId),
            Anchor::ORG_SUBTREE => $anchorId !== null
                && $this->organization->orgUnitExists($anchorId)
                && in_array($anchorId, $this->organization->descendantOrgUnitIds($grant->anchorId ?? 0), true),
            Anchor::CASE => $anchorId !== null
                && $anchorId === $grant->anchorId
                && $this->cases->isMember($userId, $anchorId, $capability),
            Anchor::PAYROLL_RUN => $anchorId !== null
                && $anchorId === $grant->anchorId
                && $this->payroll->isMember($userId, $anchorId, $capability),
            Anchor::COMPANY => $grant->anchorId === null,
        };
    }

    private function resourceCoveredByGrant(BindingGrant $grant, Principal $p, ResourceRef $row, string $capability, string $businessDate): bool
    {
        if (CapabilityWildcard::is($grant->capabilityCode)) {
            // Same row scope as a concrete grant; `*` removes only the
            // capability membership check, never the anchor boundary.
            return match ($grant->anchorType) {
                Anchor::SELF => $row->employmentId !== null
                    && in_array($row->employmentId, $this->people->employmentIdsForUser($p->userId(), $businessDate), true)
                    && $grant->anchorId === null,
                Anchor::MANAGED => $row->employmentId !== null
                    && in_array($row->employmentId, $this->people->managerEmploymentIds($p->userId(), $businessDate), true),
                Anchor::ORG_UNIT => $this->resourceOrgUnitId($row, $businessDate) !== null
                    && $this->resourceOrgUnitId($row, $businessDate) === $grant->anchorId,
                Anchor::ORG_SUBTREE => $this->resourceOrgUnitId($row, $businessDate) !== null
                    && $grant->anchorId !== null
                    && in_array(
                        $this->resourceOrgUnitId($row, $businessDate),
                        $this->organization->descendantOrgUnitIds($grant->anchorId),
                        true,
                    ),
                Anchor::CASE => $row->caseId !== null && $row->caseId === $grant->anchorId,
                Anchor::PAYROLL_RUN => $row->payrollRunId !== null && $row->payrollRunId === $grant->anchorId,
                Anchor::COMPANY => $grant->anchorId === null,
            };
        }

        return match ($grant->anchorType) {
            Anchor::SELF => $row->employmentId !== null
                && in_array($row->employmentId, $this->people->employmentIdsForUser($p->userId(), $businessDate), true)
                && $grant->anchorId === null,
            Anchor::MANAGED => $row->employmentId !== null
                && in_array($row->employmentId, $this->people->managerEmploymentIds($p->userId(), $businessDate), true),
            Anchor::ORG_UNIT => $this->resourceOrgUnitId($row, $businessDate) !== null
                && $this->resourceOrgUnitId($row, $businessDate) === $grant->anchorId,
            Anchor::ORG_SUBTREE => $this->resourceOrgUnitId($row, $businessDate) !== null
                && $grant->anchorId !== null
                && in_array(
                    $this->resourceOrgUnitId($row, $businessDate),
                    $this->organization->descendantOrgUnitIds($grant->anchorId),
                    true,
                ),
            Anchor::CASE => $row->caseId !== null
                && $row->caseId === $grant->anchorId
                && $this->cases->isMember($p->userId(), $row->caseId, $capability),
            Anchor::PAYROLL_RUN => $row->payrollRunId !== null
                && $row->payrollRunId === $grant->anchorId
                && $this->payroll->isMember($p->userId(), $row->payrollRunId, $capability),
            Anchor::COMPANY => $grant->anchorId === null,
        };
    }

    private function resourceOrgUnitId(ResourceRef $row, string $businessDate): ?int
    {
        if ($row->orgUnitId !== null) {
            return $row->orgUnitId;
        }

        if ($row->employmentId === null) {
            return null;
        }

        return $this->people->orgUnitIdForEmployment($row->employmentId, $businessDate);
    }

    private function assertLiveSubject(Principal $p): void
    {
        if (! $this->subjects->isEnabled($p->userId())) {
            throw new NotFoundOrForbiddenException;
        }

        if ($this->subjects->currentAuthVersion($p->userId()) !== $p->authVersion()) {
            throw new NotFoundOrForbiddenException;
        }
    }

    private function assertPrincipalIntegrity(Principal $p): void
    {
        if ($p->userId() <= 0 || $p->authVersion() <= 0) {
            throw new NotFoundOrForbiddenException;
        }
    }

    private function breakGlassAllows(Principal $principal, string $capability): bool
    {
        $grantId = $principal->breakGlassGrantId();

        if ($grantId === null) {
            return false;
        }

        $scope = app(ElevationGrantDirectory::class)
            ->activeCapabilities($principal->userId(), $grantId);

        if ($scope === null) {
            return false;
        }

        return in_array('*', $scope, true) || in_array($capability, $scope, true);
    }

    private function today(): string
    {
        return $this->clock->now()->utc()->toDateString();
    }
}
