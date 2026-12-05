<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\PageActionCatalog;
use App\Modules\IAM\Authorization\PermissionResourceCatalog;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\PagePermissionService;
use App\Modules\IAM\Services\PageUiPermissionService;
use App\Modules\IAM\Services\PermissionAdminService;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Authorization\SodRules;
use App\Shared\Exceptions\DomainException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\BusinessDate;
use App\Shared\Time\Clock;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Read-only impact preview for page, capability, role and user authorization
 * changes. The endpoint evaluates every proposed change against the same
 * compiled contracts and current IAM rows as the write services, but performs
 * no business-table write and does not bump auth/catalog versions.
 */
final class AuthorizationPreviewController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PermissionAdminService $permissions,
        private readonly PagePermissionService $pagePermissions,
        private readonly CapabilityCatalog $catalog,
        private readonly Clock $clock,
        private readonly Authorizer $authorizer,
        private readonly PermissionResourceCatalog $resourcePages,
        private readonly PageActionCatalog $pageActions,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly UserRoleBindingService $roleBindings,
        private readonly PageUiPermissionService $pageUiPermissions,
    ) {}

    public function preview(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $rawRequest = $request->all();
        $data = $request->validate([
            'change_type' => ['sometimes', 'nullable', 'string', Rule::in(['PAGE', 'PERMISSION', 'ROLE', 'USER', 'UI_PERMISSION', 'page', 'permission', 'role', 'user'])],
            'type' => ['sometimes', 'nullable', 'string'],
            'kind' => ['sometimes', 'nullable', 'string'],
            'target' => ['sometimes', 'nullable', 'array'],
            'proposed' => ['sometimes', 'nullable', 'array'],
            'changes' => ['sometimes', 'nullable', 'array'],
            'catalog_version' => ['sometimes', 'integer', 'min:0'],
            'page_code' => ['sometimes', 'nullable', 'string', 'max:160'],
            'capability_code' => ['sometimes', 'nullable', 'string', 'max:120'],
            'permission_code' => ['sometimes', 'nullable', 'string', 'max:120'],
            'role_code' => ['sometimes', 'nullable', 'string', 'max:64'],
            'user_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'state' => ['sometimes', 'nullable', 'string'],
            'status' => ['sometimes', 'nullable', 'string'],
            'proposed_state' => ['sometimes', 'nullable', 'string'],
            'pages' => ['sometimes', 'array'],
            'page_codes' => ['sometimes', 'array'],
            'roles' => ['sometimes', 'array'],
            'role_codes' => ['sometimes', 'array'],
            'grants' => ['sometimes', 'array'],
            'capability_grants' => ['sometimes', 'array'],
            'capabilities' => ['sometimes', 'array'],
            'actions' => ['sometimes', 'array'],
            'permission_actions' => ['sometimes', 'array'],
            'read_capability' => ['sometimes', 'nullable', 'string', 'max:120'],
        ]);

        $type = strtoupper((string) ($data['change_type'] ?? $data['type'] ?? $data['kind'] ?? ''));
        if (! in_array($type, ['PAGE', 'PERMISSION', 'ROLE', 'USER', 'UI_PERMISSION'], true)) {
            throw new ValidationException(
                ['change_type' => ['change_type must be PAGE, PERMISSION, ROLE, USER or UI_PERMISSION.']],
                'The given data was invalid.',
                ['reason' => 'PREVIEW_CHANGE_TYPE_INVALID'],
            );
        }

        $proposed = is_array($data['proposed'] ?? null)
            ? $data['proposed']
            : (is_array($data['changes'] ?? null) ? $data['changes'] : []);
        $target = is_array($data['target'] ?? null) ? $data['target'] : [];

        if ($request->has('move_from')) {
            if ($type !== 'PAGE') {
                throw new ValidationException(['move_from' => ['Moves require a PAGE preview.']]);
            }

            $data = $request->validate([
                'page_code' => ['required', 'string', 'max:160'],
                'expected_version' => ['required', 'integer', 'min:1'],
                'catalog_version' => ['required', 'integer', 'min:0'],
                'read_capability' => ['required', 'string', 'max:120'],
                'actions' => ['present', 'array', 'max:160'],
                'actions.*' => ['array:action_key,capability_code,sort_order,state'],
                'actions.*.action_key' => ['required', 'string', 'max:120'],
                'actions.*.capability_code' => ['required', 'string', 'max:120'],
                'actions.*.sort_order' => ['sometimes', 'integer', 'min:0', 'max:100000'],
                'actions.*.state' => ['sometimes', 'string', Rule::in(['ACTIVE', 'RETIRED'])],
                'confirm_remove_orphans' => ['sometimes', 'boolean'],
                ...PermissionAdminController::MOVE_RULES,
            ]);
            if (! $this->pagePermissions->canBindPagePermissions($principal)) {
                throw new AuthorizationException;
            }
            $catalogVersion = $this->catalogVersion();
            $result = $this->pagePermissions->previewMove($data);

            return $this->respond('PAGE', $result, [], $catalogVersion);
        }

        $this->assertPreviewAuthorized($principal, $type, $data, $proposed);

        if ($type === 'UI_PERMISSION') {
            $uiData = $request->validate([
                'catalog_version' => ['required', 'integer', 'min:0'],
                'target' => ['required', 'array:page_code'],
                'target.page_code' => ['required', 'string', 'max:160'],
                'proposed' => ['required', 'array:permissions'],
                'proposed.permissions' => ['present', 'array', 'max:256'],
            ]);
            $result = $this->pageUiPermissions->preview(
                (string) $uiData['target']['page_code'], $uiData['proposed'], (int) $uiData['catalog_version'],
                $this->authorizer->allows($principal, 'iam.role.read', new AnchorRef(AnchorType::COMPANY, null), $this->clock->now()->utc()->toDateString()),
            );

            return ApiResponse::ok([
                'change_type' => $type, 'read_only' => true, 'writes_performed' => false,
                'catalog_version' => (int) $uiData['catalog_version'], 'warnings' => [], ...$result,
            ]);
        }

        $catalogVersion = $this->catalogVersion();
        $blockers = [];
        if (isset($data['catalog_version']) && (int) $data['catalog_version'] !== $catalogVersion) {
            $blockers[] = [
                'reason' => 'CATALOG_VERSION_CONFLICT',
                'message' => 'The IAM catalog changed since the preview was requested.',
                'expected_catalog_version' => (int) $data['catalog_version'],
                'current_catalog_version' => $catalogVersion,
            ];
        }

        $result = match ($type) {
            'PAGE' => $this->previewPage($data, $proposed, $target),
            'PERMISSION' => $this->previewPermission($data, $proposed, $target, $rawRequest),
            'ROLE' => $this->previewRole($data, $proposed, $target),
            'USER' => $this->previewUser($data, $proposed, $target, json_decode($request->getContent(), true)),
        };

        return $this->respond($type, $result, $blockers, $catalogVersion);
    }

    /**
     * @param  array<string, mixed>  $result
     * @param  list<array<string, mixed>>  $blockers
     */
    private function respond(string $type, array $result, array $blockers, int $catalogVersion): JsonResponse
    {
        return ApiResponse::ok([
            'change_type' => $type,
            'target' => $result['target'],
            'diff' => $result['diff'],
            'scope_delta' => $result['scope_delta'],
            'field_delta' => $result['field_delta'],
            'affected_role_count' => $result['affected_role_count'],
            'affected_user_count' => $result['affected_user_count'],
            'affected_roles' => $result['affected_roles'],
            'affected_users' => $result['affected_users'],
            'blockers' => [...$blockers, ...$result['blockers']],
            'warnings' => [],
            'catalog_version' => $catalogVersion,
            'read_only' => true,
            'writes_performed' => false,
        ]);
    }

    /**
     * The route keeps its broad iam.permission.read gate for auditability.
     * This second check narrows the preview to the administrative surface
     * whose detail is actually returned.
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     */
    private function assertPreviewAuthorized(
        Principal $principal,
        string $type,
        array $data,
        array $proposed,
    ): void {
        $utcDate = $this->clock->now()->utc()->toDateString();
        $permitted = match ($type) {
            'UI_PERMISSION' => $this->authorizer->allows($principal, 'iam.permission.read', new AnchorRef(AnchorType::COMPANY, null), $utcDate)
                && $this->authorizer->allows($principal, 'iam.page.bind-permission', new AnchorRef(AnchorType::COMPANY, null), $utcDate),
            'PAGE' => $this->authorizer->permits($principal, 'iam.page.read', $utcDate)
                && (! $this->hasPageRelationChange($data, $proposed)
                    || $this->authorizer->permits($principal, 'iam.permission.read', $utcDate)),
            'PERMISSION' => $this->authorizer->permits($principal, 'iam.permission.read', $utcDate),
            'ROLE' => $this->authorizer->permits($principal, 'iam.role.read', $utcDate)
                || $this->authorizer->permits($principal, 'iam.role.manage', $utcDate),
            'USER' => $this->authorizer->permits($principal, 'iam.user.read', $utcDate),
            default => false,
        };

        if (! $permitted) {
            throw new AuthorizationException('Forbidden.');
        }
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     */
    private function hasPageRelationChange(array $data, array $proposed): bool
    {
        foreach (['actions', 'permission_actions', 'read_capability'] as $field) {
            if (array_key_exists($field, $proposed) || array_key_exists($field, $data)) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     * @param  array<string, mixed>  $target
     * @return array<string, mixed>
     */
    private function previewPage(array $data, array $proposed, array $target): array
    {
        $pageCode = (string) ($data['page_code'] ?? $target['page_code'] ?? $target['code'] ?? '');
        $page = $pageCode === '' ? null : IamPage::query()->where('page_code', $pageCode)->first();

        if (! $page instanceof IamPage) {
            throw new NotFoundOrForbiddenException;
        }

        $proposedActions = $this->arrayValue($proposed, 'actions')
            ?? $this->arrayValue($proposed, 'permission_actions')
            ?? $this->arrayValue($data, 'actions')
            ?? $this->arrayValue($data, 'permission_actions');
        $readCapability = $this->value($data, $proposed, 'read_capability');
        $relations = $proposedActions === null && $readCapability === null
            ? []
            : $this->pagePermissions->previewRelationChange(
                $page,
                $readCapability === null ? null : (string) $readCapability,
                $proposedActions,
                ($this->value($data, $proposed, 'confirm_remove_orphans')) === true,
            );

        $proposedState = $this->stateValue($data, $proposed);
        $stateDiff = [
            'from' => (string) $page->state,
            'to' => $proposedState ?? (string) $page->state,
        ];
        $roleCodes = RolePage::query()
            ->where('page_code', $pageCode)
            ->distinct()
            ->orderBy('role_code')
            ->pluck('role_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $userIds = array_values(array_unique([
            ...$this->activeUserIdsForRoles($roleCodes),
            ...($relations['affected_users'] ?? []),
        ]));
        $roleCodes = array_values(array_unique([...$roleCodes, ...($relations['affected_roles'] ?? [])]));
        sort($roleCodes);
        sort($userIds);

        return [
            'target' => [
                'page_code' => $pageCode,
                'name_zh' => (string) $page->name_zh,
                'state' => (string) $page->state,
                'version' => (int) $page->version,
            ],
            'diff' => [
                'state' => $stateDiff,
                'read_capability' => [
                    'from' => $page->required_read_code,
                    'to' => $readCapability ?? $page->required_read_code,
                ],
                'actions_added' => $relations['actions_added'] ?? [],
                'actions_removed' => $relations['actions_removed'] ?? [],
                'actions_changed' => $relations['actions_changed'] ?? [],
                'orphaned_capabilities' => $relations['orphaned_capabilities'] ?? [],
            ],
            'scope_delta' => [],
            'field_delta' => [],
            'affected_role_count' => count($roleCodes),
            'affected_user_count' => count($userIds),
            'affected_roles' => $roleCodes,
            'affected_users' => $userIds,
            'blockers' => $relations['blockers'] ?? [],
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     * @param  array<string, mixed>  $target
     * @param  array<string, mixed>  $rawRequest
     * @return array<string, mixed>
     */
    private function previewPermission(array $data, array $proposed, array $target, array $rawRequest = []): array
    {
        $code = (string) (
            $data['capability_code']
            ?? $data['permission_code']
            ?? $target['capability_code']
            ?? $target['permission_code']
            ?? $target['code']
            ?? ''
        );
        $capability = $code === '' ? null : Capability::query()->whereKey($code)->first();

        if (! $capability instanceof Capability) {
            throw new NotFoundOrForbiddenException;
        }

        $proposedState = $this->stateValue($data, $proposed) ?? (string) $capability->state;
        $metadataDiff = [];
        foreach (['name_zh', 'module_code', 'description_zh'] as $field) {
            if (! array_key_exists($field, $proposed)
                && ! array_key_exists($field, $data)
                && ! array_key_exists($field, $rawRequest)) {
                continue;
            }

            $from = $capability->getAttribute($field);
            $to = array_key_exists($field, $proposed)
                ? $proposed[$field]
                : (array_key_exists($field, $rawRequest) ? $rawRequest[$field] : $this->value($data, $proposed, $field));
            if ($from === $to) {
                continue;
            }

            $metadataDiff[$field] = ['from' => $from, 'to' => $to];
        }

        $blockers = [];
        $identityChanges = array_values(array_unique([
            ...$this->permissions->identityMutationFields($proposed),
            ...$this->permissions->identityMutationFields($rawRequest),
        ]));
        foreach ($identityChanges as $field) {
            $blockers[] = [
                'reason' => 'CAPABILITY_IDENTITY_IMMUTABLE',
                'message' => 'Capability identity, executable API, actions, anchors and field ceiling are code-owned.',
                'field' => $field,
            ];
        }

        if ((bool) $capability->protected && $proposedState !== 'ACTIVE') {
            $blockers[] = [
                'reason' => 'PROTECTED_CAPABILITY_IMMUTABLE',
                'message' => 'A protected recovery-governance capability cannot be disabled or retired.',
            ];
        }
        if ($proposedState === 'ACTIVE') {
            $implementation = $this->permissions->show($code);
            if (($implementation['implementation_state'] ?? null) !== 'IMPLEMENTED') {
                $blockers[] = [
                    'reason' => 'CAPABILITY_NOT_IMPLEMENTED',
                    'message' => 'The capability has no registered API implementation.',
                ];
            }
        }

        $impact = $this->permissions->impact($capability);

        return [
            'target' => [
                'code' => $code,
                'name_zh' => $capability->name_zh,
                'state' => (string) $capability->state,
                'version' => (int) $capability->version,
            ],
            'diff' => [
                'state' => ['from' => (string) $capability->state, 'to' => $proposedState],
                'metadata' => $metadataDiff,
                'role_codes' => $impact['role_codes'],
                'page_codes' => $impact['page_codes'],
            ],
            'scope_delta' => [],
            'field_delta' => [],
            'affected_role_count' => (int) $impact['role_count'],
            'affected_user_count' => (int) $impact['user_count'],
            'affected_roles' => $impact['role_codes'],
            'affected_users' => $impact['user_ids'],
            'blockers' => $blockers,
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     * @param  array<string, mixed>  $target
     * @return array<string, mixed>
     */
    private function previewRole(array $data, array $proposed, array $target): array
    {
        $roleCode = strtoupper((string) ($data['role_code'] ?? $target['role_code'] ?? $target['code'] ?? ''));
        $role = $roleCode === '' ? null : Role::query()->whereKey($roleCode)->first();

        if (! $role instanceof Role) {
            throw new NotFoundOrForbiddenException;
        }

        $currentPages = RolePage::query()
            ->where('role_code', $roleCode)
            ->orderBy('page_code')
            ->pluck('page_code')
            ->map(static fn (mixed $value): string => (string) $value)
            ->all();
        $proposedPagesValue = $this->value($data, $proposed, 'pages') ?? $this->value($data, $proposed, 'page_codes');
        $proposedPages = is_array($proposedPagesValue)
            ? $this->stringList($proposedPagesValue)
            : $currentPages;
        $currentGrants = $this->roleGrantRows($roleCode);
        $proposedGrantRows = $this->arrayValue($proposed, 'grants', $this->arrayValue($proposed, 'capability_grants', $this->arrayValue($data, 'grants', $this->arrayValue($data, 'capability_grants', $this->arrayValue($proposed, 'capabilities', $this->arrayValue($data, 'capabilities'))))));
        $proposedGrants = $proposedGrantRows === null
            ? $currentGrants
            : $this->normaliseProposedGrants($proposedGrantRows);
        [$scopeDelta, $fieldDelta, $grantDiff, $grantBlockers] = $this->grantDiff($currentGrants, $proposedGrants);
        $blockers = $grantBlockers;

        if (is_array($proposedPagesValue)) {
            $assignable = array_fill_keys($this->resourcePages->assignablePageCodes(), true);
            foreach ($proposedPages as $pageCode) {
                if (! isset($assignable[$pageCode])) {
                    $blockers[] = [
                        'reason' => 'UNKNOWN_PAGE_CODE',
                        'message' => 'A proposed page is not assignable or is not published.',
                        'page_code' => $pageCode,
                    ];
                }
            }
        }

        if ($proposedGrantRows !== null) {
            try {
                $this->adminProtection->assertRoleGrantListAllowed(
                    (int) $this->context->requirePrincipal()->userId(),
                    $proposedGrantRows,
                );
            } catch (DomainException $exception) {
                $blockers[] = [
                    'message' => $exception->getMessage(),
                    ...$exception->details(),
                ];
            }

            $selectedPages = array_fill_keys($proposedPages, true);
            foreach ($proposedGrants as $grant) {
                $capability = (string) $grant['capability'];
                $ownedPages = $this->pageActions->pagesForCapability($capability);
                if ($ownedPages === []) {
                    continue;
                }
                if (array_intersect($ownedPages, $proposedPages) !== []) {
                    continue;
                }
                $blockers[] = [
                    'reason' => 'PAGE_REQUIRED_FOR_ACTION',
                    'message' => 'An action capability requires at least one of its owning pages to be selected.',
                    'capability' => $capability,
                    'missing_pages' => $ownedPages,
                    'selected_pages' => array_keys($selectedPages),
                ];
            }
        }
        if ((string) $role->kind === 'PROTECTED' || $roleCode === 'SUPER_ADMIN') {
            $blockers[] = [
                'reason' => 'PROTECTED_ROLE_IMMUTABLE',
                'message' => 'The protected super-administrator role cannot be edited by this preview.',
            ];
        }
        $userIds = $this->activeUserIdsForRoles([$roleCode]);
        $pagesAdded = array_values(array_diff($proposedPages, $currentPages));
        $pagesRemoved = array_values(array_diff($currentPages, $proposedPages));
        sort($pagesAdded);
        sort($pagesRemoved);

        return [
            'target' => [
                'role_code' => $roleCode,
                'name' => (string) $role->name,
                'kind' => (string) $role->kind,
                'status' => (string) $role->status,
                'version' => (int) $role->version,
            ],
            'diff' => [
                'pages_added' => $pagesAdded,
                'pages_removed' => $pagesRemoved,
                ...$grantDiff,
            ],
            'scope_delta' => $scopeDelta,
            'field_delta' => $fieldDelta,
            'affected_role_count' => ($pagesAdded !== [] || $pagesRemoved !== [] || $scopeDelta !== [] || $fieldDelta !== []) ? 1 : 0,
            'affected_user_count' => count($userIds),
            'affected_roles' => [$roleCode],
            'affected_users' => $userIds,
            'blockers' => $blockers,
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     * @param  array<string, mixed>  $target
     * @return array<string, mixed>
     */
    private function previewUser(array $data, array $proposed, array $target, mixed $rawRequest): array
    {
        $userId = (int) ($data['user_id'] ?? $target['user_id'] ?? $target['id'] ?? 0);
        $user = $userId > 0 ? User::query()->whereKey($userId)->first() : null;

        if (! $user instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $utcDate = $this->clock->now()->utc()->toDateString();
        $currentRoles = BindingValidity::whereActiveOn(
            UserRole::query()
                ->where('user_id', $userId)
                ->where('auth_version', (int) $user->auth_version)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                    $query->where('status', 'ACTIVE'),
                    $utcDate,
                )),
            $utcDate,
        )
            ->distinct()
            ->orderBy('role_code')
            ->pluck('role_code')
            ->map(static fn (mixed $value): string => strtoupper((string) $value))
            ->all();
        $proposedRolesValue = $this->value($data, $proposed, 'roles') ?? $this->value($data, $proposed, 'role_codes');
        $proposedRoles = is_array($proposedRolesValue)
            ? $this->stringList($proposedRolesValue, uppercase: true)
            : $currentRoles;
        $rolesAdded = array_values(array_diff($proposedRoles, $currentRoles));
        $rolesRemoved = array_values(array_diff($currentRoles, $proposedRoles));
        $blockers = [];

        /** @var array<string, Role> $addedRoles */
        $addedRoles = [];
        foreach ([...$rolesAdded, ...$rolesRemoved] as $code) {
            $role = Role::query()->whereKey($code)->first();
            if (! $role instanceof Role) {
                $blockers[] = ['reason' => 'UNKNOWN_ROLE', 'message' => 'A proposed role does not exist.', 'role_code' => $code];

                continue;
            }

            if (! in_array($code, $rolesAdded, true)) {
                continue;
            }

            $addedRoles[$code] = $role;
            $expiresAt = $role->expires_at;
            if ((string) $role->status !== 'ACTIVE'
                || ! BindingValidity::isRoleActiveOn($expiresAt, $utcDate)) {
                $blockers[] = [
                    'reason' => 'ROLE_INACTIVE',
                    'message' => 'A proposed role is not active for assignment.',
                    'role_code' => $code,
                ];
            }
        }

        $bindingAnchorsValue = $this->value($data, $proposed, 'binding_anchors');
        $bindingAnchors = is_array($bindingAnchorsValue) ? $bindingAnchorsValue : [];
        $hasParameters = array_key_exists('parameters', $proposed);
        $rawParameters = is_array($rawRequest)
            ? (is_array($rawRequest['proposed'] ?? null) ? $rawRequest['proposed'] : ($rawRequest['changes'] ?? []))
            : [];
        $parameters = is_array($rawParameters) && array_key_exists('parameters', $rawParameters)
            ? $rawParameters['parameters']
            : ($proposed['parameters'] ?? null);
        $fromValue = $this->value($data, $proposed, 'valid_from');
        $toValue = $this->value($data, $proposed, 'valid_to');
        $parsedFrom = $this->assignmentDate($fromValue);
        $parsedTo = $this->assignmentDate($toValue);
        $from = $parsedFrom ?? $this->clock->now()->startOfDay();
        $to = $hasParameters && $toValue === null ? null : ($parsedTo ?? $from->addYear());
        $windowValid = $to === null || $to->greaterThan($from);
        if ($this->hasPresentValue($data, $proposed, 'valid_from') && $parsedFrom === null) {
            $windowValid = false;
        }
        if ($this->hasPresentValue($data, $proposed, 'valid_to') && $parsedTo === null && (! $hasParameters || $toValue !== null)) {
            $windowValid = false;
        }
        if (! $windowValid) {
            $blockers[] = [
                'reason' => 'ROLE_ASSIGNMENT_WINDOW_INVALID',
                'message' => 'The assignment validity must intersect the active role window.',
            ];
        }

        $actorId = (int) $this->context->requirePrincipal()->userId();
        $addedCapabilities = [];
        foreach ($rolesAdded as $code) {
            $role = $addedRoles[$code] ?? null;
            if (! $role instanceof Role || (string) $role->status !== 'ACTIVE') {
                continue;
            }

            $expiresAt = $role->expires_at;
            if ($expiresAt instanceof CarbonInterface && ! BindingValidity::isRoleActiveOn($expiresAt, $utcDate)) {
                continue;
            }

            $grants = RoleCapability::query()
                ->where('role_code', $code)
                ->orderBy('id')
                ->get();
            $roleTo = $to;
            if ($expiresAt instanceof CarbonInterface) {
                $roleExpiry = $expiresAt->utc()->startOfDay();

                if ($roleTo === null || $roleExpiry->lessThan($roleTo)) {
                    $roleTo = $roleExpiry;
                }
            }

            if ($roleTo !== null && $roleTo->lessThanOrEqualTo($from)) {
                $blockers[] = [
                    'reason' => 'ROLE_ASSIGNMENT_WINDOW_INVALID',
                    'message' => 'The assignment validity must intersect the active role window.',
                    'role_code' => $code,
                ];

                continue;
            }

            try {
                if ($hasParameters) {
                    $resolvedAnchors = UserRoleBindingService::resolvedAnchors(
                        $this->roleBindings->validateParameters($code, $parameters, 0),
                    );
                    $anchorBlockers = [];
                } else {
                    [$resolvedAnchors, $anchorBlockers] = $this->resolvePreviewRoleAnchors($grants, $bindingAnchors);
                    $blockers = [...$blockers, ...$anchorBlockers];
                }

                if ($windowValid && $anchorBlockers === []) {
                    $this->adminProtection->assertRoleAssignmentWithinActorCeiling(
                        $actorId,
                        $code,
                        $resolvedAnchors,
                        $from->format('Y-m-d H:i:s'),
                        $roleTo?->format('Y-m-d H:i:s'),
                    );
                }
            } catch (DomainException $exception) {
                $blockers[] = [
                    'message' => $exception->getMessage(),
                    ...$exception->details(),
                ];
            }

            foreach ($grants as $grant) {
                $addedCapabilities[] = (string) $grant->capability_code;
            }
        }

        foreach ($rolesRemoved as $code) {
            try {
                $this->adminProtection->assertRoleGrantAllowed($actorId, $code);
                $this->adminProtection->assertNotLastSuperAdminRoleCodeRemoval($userId, $code, $actorId);
            } catch (DomainException $exception) {
                $blockers[] = [
                    'message' => $exception->getMessage(),
                    ...$exception->details(),
                ];
            }
        }

        $acknowledgeSod = (bool) $this->value($data, $proposed, 'acknowledge_sod_risk');
        if ($addedCapabilities !== []) {
            $currentCapabilities = BindingValidity::whereActiveOn(
                AuthorityBinding::query()
                    ->where('principal_id', $userId)
                    ->where('auth_version', (int) $user->auth_version),
                $this->clock->now()->utc()->toDateString(),
            )
                ->pluck('capability_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all();
            $risks = SodRules::risks(array_values(array_unique([...$currentCapabilities, ...$addedCapabilities])));
            if ($risks !== [] && ! $acknowledgeSod) {
                $blockers[] = [
                    'reason' => 'SOD_RISK_NOT_ACKNOWLEDGED',
                    'message' => 'This grant creates a separation-of-duties risk. Confirm to proceed.',
                    'risks' => $risks,
                ];
            }
        }

        $currentGrantRoles = array_values(array_unique([...$currentRoles]));
        $proposedGrantRoles = is_array($proposedRolesValue) ? $proposedRoles : $currentRoles;
        $currentGrants = $this->roleGrantsForRoleCodes($currentGrantRoles);
        $proposedGrantRows = $this->arrayValue($proposed, 'grants', $this->arrayValue($data, 'grants'));
        $proposedGrants = $proposedGrantRows === null
            ? $this->roleGrantsForRoleCodes($proposedGrantRoles)
            : $this->normaliseProposedGrants($proposedGrantRows);
        [$scopeDelta, $fieldDelta, $grantDiff, $grantBlockers] = $this->grantDiff($currentGrants, $proposedGrants);
        $blockers = [...$blockers, ...$grantBlockers];
        $affectedRoles = array_values(array_unique([...$rolesAdded, ...$rolesRemoved]));
        sort($affectedRoles);

        return [
            'target' => [
                'user_id' => (int) $user->id,
                'username' => (string) $user->username,
                'auth_version' => (int) $user->auth_version,
            ],
            'diff' => [
                'roles_added' => $rolesAdded,
                'roles_removed' => $rolesRemoved,
                ...$grantDiff,
            ],
            'scope_delta' => $scopeDelta,
            'field_delta' => $fieldDelta,
            'affected_role_count' => count($affectedRoles),
            'affected_user_count' => 1,
            'affected_roles' => $affectedRoles,
            'affected_users' => [$userId],
            'blockers' => $blockers,
        ];
    }

    /**
     * @param  Collection<int, RoleCapability>  $grants
     * @param  array<string, mixed>  $provided
     * @return array{0: array<string, array{type: string, id: int}>, 1: list<array<string, mixed>>}
     */
    private function resolvePreviewRoleAnchors($grants, array $provided): array
    {
        $resolved = [];
        $blockers = [];

        foreach ($grants as $grant) {
            $anchor = AnchorType::tryFrom(strtoupper((string) $grant->anchor_type));
            if ($anchor === null) {
                $blockers[] = [
                    'reason' => 'ROLE_ANCHOR_INVALID',
                    'message' => 'A role contains an unknown anchor type.',
                    'parameter_key' => (string) $grant->anchor_key,
                ];

                continue;
            }

            if (strtoupper((string) $grant->anchor_mode) !== 'BINDING') {
                continue;
            }

            $parameterKey = trim((string) $grant->anchor_key);
            if ($parameterKey === '' || isset($resolved[$parameterKey])) {
                continue;
            }

            $value = $provided[$parameterKey]
                ?? $provided[$anchor->value]
                ?? $provided[strtolower($anchor->value)]
                ?? null;

            if (! is_numeric($value) || (int) $value <= 0) {
                $blockers[] = [
                    'reason' => 'ROLE_ANCHOR_REQUIRED',
                    'message' => 'This role requires an anchor id for '.$parameterKey.'.',
                    'parameter_key' => $parameterKey,
                ];

                continue;
            }

            $resolved[$parameterKey] = [
                'type' => $anchor->value,
                'id' => (int) $value,
            ];
        }

        return [$resolved, $blockers];
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     */
    private function hasPresentValue(array $data, array $proposed, string $key): bool
    {
        return array_key_exists($key, $proposed) || array_key_exists($key, $data);
    }

    private function assignmentDate(mixed $value): ?CarbonImmutable
    {
        if ($value === null || $value === '') {
            return null;
        }

        if (! is_string($value) || BusinessDate::tryFrom($value) === null) {
            return null;
        }

        return CarbonImmutable::parse($value.' 00:00:00', 'UTC');
    }

    /**
     * @param  list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>  $current
     * @param  list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>  $proposed
     * @return array{0: list<array<string, mixed>>, 1: list<array<string, mixed>>, 2: array<string, mixed>, 3: list<array<string, mixed>>}
     */
    private function grantDiff(array $current, array $proposed): array
    {
        $identity = static fn (array $grant): string => implode('|', [
            (string) $grant['capability'],
            (string) $grant['anchor_type'],
            $grant['anchor_id'] === null ? '0' : (string) $grant['anchor_id'],
        ]);
        $currentByIdentity = [];
        $proposedByIdentity = [];
        foreach ($current as $grant) {
            $currentByIdentity[$identity($grant)] = $grant;
        }
        foreach ($proposed as $grant) {
            $proposedByIdentity[$identity($grant)] = $grant;
        }

        $scopeDelta = [];
        $changed = [];
        $blockers = [];
        foreach ($proposedByIdentity as $key => $grant) {
            if (! isset($currentByIdentity[$key])) {
                $scopeDelta[] = [...$grant, 'change' => 'ADDED'];
            } elseif ($grant['field_profile'] !== $currentByIdentity[$key]['field_profile']) {
                $changed[] = [
                    'capability' => $grant['capability'],
                    'anchor_type' => $grant['anchor_type'],
                    'anchor_id' => $grant['anchor_id'],
                    'from' => $currentByIdentity[$key]['field_profile'],
                    'to' => $grant['field_profile'],
                ];
            }
        }
        foreach ($currentByIdentity as $key => $grant) {
            if (! isset($proposedByIdentity[$key])) {
                $scopeDelta[] = [...$grant, 'change' => 'REMOVED'];
            }
        }

        $fieldDelta = $changed;
        $currentProfiles = [];
        $proposedProfiles = [];
        foreach ($current as $grant) {
            $currentProfiles[(string) $grant['capability']][] = (string) $grant['field_profile'];
        }
        foreach ($proposed as $grant) {
            $proposedProfiles[(string) $grant['capability']][] = (string) $grant['field_profile'];
        }
        $capabilities = array_values(array_unique([...array_keys($currentProfiles), ...array_keys($proposedProfiles)]));
        sort($capabilities);
        foreach ($capabilities as $capability) {
            $fromProfiles = array_values(array_unique($currentProfiles[$capability] ?? []));
            $toProfiles = array_values(array_unique($proposedProfiles[$capability] ?? []));
            sort($fromProfiles);
            sort($toProfiles);
            if ($fromProfiles === $toProfiles) {
                continue;
            }
            $already = false;
            foreach ($fieldDelta as $row) {
                if ((string) $row['capability'] === $capability) {
                    $already = true;
                    break;
                }
            }
            if ($already) {
                continue;
            }

            $from = $fromProfiles === [] ? null : implode(',', $fromProfiles);
            $to = $toProfiles === [] ? null : implode(',', $toProfiles);
            $direction = 'CHANGE';
            $fromRank = $fromProfiles === [] ? null : FieldProfile::tryFrom($fromProfiles[0])?->rank();
            $toRank = $toProfiles === [] ? null : FieldProfile::tryFrom($toProfiles[0])?->rank();
            if ($fromRank !== null && $toRank !== null) {
                $direction = $toRank > $fromRank ? 'INCREASE' : 'DECREASE';
            }
            $fieldDelta[] = [
                'capability' => $capability,
                'from' => $from,
                'to' => $to,
                'direction' => $direction,
            ];
        }

        $capabilitiesAdded = array_values(array_diff(array_keys($proposedProfiles), array_keys($currentProfiles)));
        $capabilitiesRemoved = array_values(array_diff(array_keys($currentProfiles), array_keys($proposedProfiles)));
        sort($capabilitiesAdded);
        sort($capabilitiesRemoved);

        foreach ($proposed as $grant) {
            $definition = $this->catalog->find((string) $grant['capability']);
            if (! $definition instanceof CapabilityDefinition) {
                $blockers[] = [
                    'reason' => 'UNKNOWN_CAPABILITY',
                    'message' => 'A proposed capability is not in the compiled catalog.',
                    'capability' => $grant['capability'],
                ];

                continue;
            }
            $anchor = AnchorType::tryFrom((string) $grant['anchor_type']);
            if ($anchor === null || ! in_array($anchor, $definition->anchorTypes, true)) {
                $blockers[] = [
                    'reason' => 'CAPABILITY_ANCHOR_NOT_ALLOWED',
                    'message' => 'A proposed capability does not allow the requested anchor.',
                    'capability' => $grant['capability'],
                ];
            }
            $profile = FieldProfile::tryFrom((string) $grant['field_profile']);
            if ($profile === null || $profile->rank() > $definition->fieldProfileMax->rank()) {
                $blockers[] = [
                    'reason' => 'FIELD_PROFILE_EXCEEDS_CAPABILITY',
                    'message' => 'A proposed field profile exceeds the compiled capability ceiling.',
                    'capability' => $grant['capability'],
                ];
            }
            if (! Capability::query()->whereKey((string) $grant['capability'])->where('state', 'ACTIVE')->exists()) {
                $blockers[] = [
                    'reason' => 'CAPABILITY_NOT_ACTIVE',
                    'message' => 'A proposed capability is not active in the published catalog.',
                    'capability' => $grant['capability'],
                ];
            }
        }

        return [
            $scopeDelta,
            $fieldDelta,
            [
                'capabilities_added' => $capabilitiesAdded,
                'capabilities_removed' => $capabilitiesRemoved,
                'grants_added' => array_values(array_filter($scopeDelta, static fn (array $row): bool => $row['change'] === 'ADDED')),
                'grants_removed' => array_values(array_filter($scopeDelta, static fn (array $row): bool => $row['change'] === 'REMOVED')),
            ],
            $blockers,
        ];
    }

    /**
     * @param  array<int|string, mixed>  $rows
     * @return list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string, anchor_mode: string, anchor_key: string, valid_from: string|null, valid_to: string|null}>
     */
    private function normaliseProposedGrants(array $rows): array
    {
        $grants = [];
        foreach (array_values($rows) as $row) {
            if (! is_array($row)) {
                continue;
            }

            $anchorId = isset($row['anchor_id']) ? (int) $row['anchor_id'] : null;
            $grants[] = [
                'capability' => (string) ($row['capability'] ?? $row['capability_code'] ?? ''),
                'anchor_type' => strtoupper((string) ($row['anchor_type'] ?? 'COMPANY')),
                'anchor_id' => $anchorId !== null && $anchorId > 0 ? $anchorId : null,
                'field_profile' => (string) ($row['field_profile'] ?? 'P0_PUBLIC'),
                'anchor_mode' => strtoupper((string) ($row['anchor_mode'] ?? 'FIXED')),
                'anchor_key' => (string) ($row['anchor_key'] ?? ''),
                'valid_from' => isset($row['valid_from']) ? (string) $row['valid_from'] : null,
                'valid_to' => isset($row['valid_to']) ? (string) $row['valid_to'] : null,
            ];
        }

        return $grants;
    }

    /**
     * @return list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>
     */
    private function roleGrantRows(string $roleCode): array
    {
        return RoleCapability::query()
            ->where('role_code', $roleCode)
            ->orderBy('capability_code')
            ->orderBy('anchor_type')
            ->orderBy('anchor_id')
            ->get()
            ->map(static fn (RoleCapability $grant): array => [
                'capability' => (string) $grant->capability_code,
                'anchor_type' => (string) $grant->anchor_type,
                'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                'field_profile' => (string) $grant->field_profile,
            ])->all();
    }

    /**
     * @param  list<string>  $roleCodes
     * @return list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>
     */
    private function roleGrantsForRoleCodes(array $roleCodes): array
    {
        if ($roleCodes === []) {
            return [];
        }

        return RoleCapability::query()
            ->whereIn('role_code', $roleCodes)
            ->orderBy('capability_code')
            ->orderBy('anchor_type')
            ->orderBy('anchor_id')
            ->get()
            ->map(static fn (RoleCapability $grant): array => [
                'capability' => (string) $grant->capability_code,
                'anchor_type' => (string) $grant->anchor_type,
                'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                'field_profile' => (string) $grant->field_profile,
            ])->all();
    }

    /**
     * @param  list<string>  $roleCodes
     * @return list<int>
     */
    private function activeUserIdsForRoles(array $roleCodes): array
    {
        if ($roleCodes === []) {
            return [];
        }

        $utcDate = $this->clock->now()->utc()->toDateString();

        return BindingValidity::whereActiveOn(
            UserRole::query()
                ->whereIn('role_code', $roleCodes)
                ->where('state', 'ACTIVE')
                ->whereNull('revoked_at')
                ->whereHas('role', static fn ($query) => BindingValidity::whereRoleActiveOn(
                    $query->where('status', 'ACTIVE'),
                    $utcDate,
                )),
            $utcDate,
        )
            ->distinct()
            ->orderBy('user_id')
            ->pluck('user_id')
            ->map(static fn (mixed $value): int => (int) $value)
            ->all();
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     */
    private function value(array $data, array $proposed, string $key): mixed
    {
        return $proposed[$key] ?? $data[$key] ?? null;
    }

    /**
     * @param  array<string, mixed>  $data
     * @param  array<string, mixed>  $proposed
     */
    private function stateValue(array $data, array $proposed): ?string
    {
        $value = $proposed['state'] ?? $proposed['status'] ?? $proposed['proposed_state'] ?? $data['proposed_state'] ?? $data['state'] ?? $data['status'] ?? null;

        return $value === null ? null : strtoupper((string) $value);
    }

    /**
     * @return list<string>
     */
    private function stringList(mixed $value, bool $uppercase = false): array
    {
        if (! is_array($value)) {
            return [];
        }

        $rows = array_values(array_unique(array_filter(array_map(
            static fn (mixed $entry): string => trim((string) $entry),
            $value,
        ), static fn (string $entry): bool => $entry !== '')));
        if ($uppercase) {
            $rows = array_map('strtoupper', $rows);
        }
        sort($rows);

        return $rows;
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array<int|string, mixed>|null
     */
    private function arrayValue(array $data, string $key, mixed $default = null): ?array
    {
        $value = $data[$key] ?? null;

        return is_array($value) ? $value : (is_array($default) ? $default : null);
    }

    private function catalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()
            ->where('status', 'PUBLISHED')
            ->max('version') ?? 0);
    }
}
