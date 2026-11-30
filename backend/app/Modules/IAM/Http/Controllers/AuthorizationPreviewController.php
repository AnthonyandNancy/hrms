<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\RegisteredResourceCatalog;
use App\Modules\IAM\Models\Capability;
use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\IamPage;
use App\Modules\IAM\Models\IamPageAction;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\PermissionAdminService;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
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
        private readonly CapabilityCatalog $catalog,
        private readonly RegisteredResourceCatalog $registered,
        private readonly Clock $clock,
    ) {}

    public function preview(Request $request): JsonResponse
    {
        $this->context->requirePrincipal();
        $data = $request->validate([
            'change_type' => ['sometimes', 'nullable', 'string', Rule::in(['PAGE', 'PERMISSION', 'ROLE', 'USER', 'page', 'permission', 'role', 'user'])],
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
        if (! in_array($type, ['PAGE', 'PERMISSION', 'ROLE', 'USER'], true)) {
            throw new ValidationException(
                ['change_type' => ['change_type must be PAGE, PERMISSION, ROLE or USER.']],
                'The given data was invalid.',
                ['reason' => 'PREVIEW_CHANGE_TYPE_INVALID'],
            );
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

        $proposed = is_array($data['proposed'] ?? null)
            ? $data['proposed']
            : (is_array($data['changes'] ?? null) ? $data['changes'] : []);
        $target = is_array($data['target'] ?? null) ? $data['target'] : [];

        $result = match ($type) {
            'PAGE' => $this->previewPage($data, $proposed, $target),
            'PERMISSION' => $this->previewPermission($data, $proposed, $target),
            'ROLE' => $this->previewRole($data, $proposed, $target),
            'USER' => $this->previewUser($data, $proposed, $target),
        };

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

        $resource = $this->registered->find($pageCode);
        $compiled = [];
        foreach ($resource['actions'] ?? [] as $action) {
            $compiled[(string) $action['action_key']] = $action;
        }

        $blockers = [];
        $currentActions = IamPageAction::query()
            ->where('page_code', $pageCode)
            ->get()
            ->keyBy('action_key');
        $proposedActionsRaw = $this->arrayValue($proposed, 'actions', $this->arrayValue($proposed, 'permission_actions', $this->arrayValue($data, 'actions', $this->arrayValue($data, 'permission_actions'))));
        $actionsAdded = [];
        $actionsRemoved = [];
        $actionsChanged = [];

        if ($proposedActionsRaw !== null) {
            $proposedActions = [];
            foreach (array_values($proposedActionsRaw) as $index => $action) {
                if (! is_array($action)) {
                    $blockers[] = compact('index') + ['reason' => 'PAGE_ACTION_INVALID', 'message' => 'Each proposed action must be an object.'];

                    continue;
                }

                $actionKey = trim((string) ($action['action_key'] ?? ''));
                if (! isset($compiled[$actionKey])) {
                    $blockers[] = [
                        'reason' => 'UNKNOWN_PAGE_ACTION',
                        'message' => 'A proposed action is not in the compiled page contract.',
                        'action_key' => $actionKey,
                    ];

                    continue;
                }

                $expectedCapability = (string) ($compiled[$actionKey]['capability_code'] ?? '');
                $capability = (string) ($action['capability_code'] ?? $expectedCapability);
                if ($capability !== $expectedCapability) {
                    $blockers[] = [
                        'reason' => 'ACTION_CAPABILITY_NOT_ALLOWED',
                        'message' => 'The proposed capability is not the compiled action capability.',
                        'action_key' => $actionKey,
                        'expected_capability' => $expectedCapability,
                    ];

                    continue;
                }

                $proposedActions[$actionKey] = [
                    'capability_code' => $expectedCapability,
                    'state' => strtoupper((string) ($action['state'] ?? 'ACTIVE')),
                ];
            }

            foreach ($currentActions as $actionKey => $current) {
                if (! isset($proposedActions[$actionKey])) {
                    $actionsRemoved[] = (string) $actionKey;

                    continue;
                }

                if ((string) $current->capability_code !== $proposedActions[$actionKey]['capability_code']
                    || (string) $current->state !== $proposedActions[$actionKey]['state']) {
                    $actionsChanged[] = (string) $actionKey;
                }
            }
            foreach ($proposedActions as $actionKey => $action) {
                if (! $currentActions->has($actionKey)) {
                    $actionsAdded[] = (string) $actionKey;
                }
            }
        }

        $readCapability = $this->value($data, $proposed, 'read_capability');
        if ($readCapability !== null && (string) $readCapability !== (string) $page->required_read_code) {
            $blockers[] = [
                'reason' => 'PAGE_READ_CAPABILITY_IMMUTABLE',
                'message' => 'The page read capability is compiled identity.',
                'expected_capability' => $page->required_read_code,
            ];
        }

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
        $userIds = $this->activeUserIdsForRoles($roleCodes);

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
                'actions_added' => $actionsAdded,
                'actions_removed' => $actionsRemoved,
                'actions_changed' => $actionsChanged,
            ],
            'scope_delta' => [],
            'field_delta' => [],
            'affected_role_count' => count($roleCodes),
            'affected_user_count' => count($userIds),
            'affected_roles' => $roleCodes,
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
    private function previewPermission(array $data, array $proposed, array $target): array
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
        $blockers = [];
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
    private function previewUser(array $data, array $proposed, array $target): array
    {
        $userId = (int) ($data['user_id'] ?? $target['user_id'] ?? $target['id'] ?? 0);
        $user = $userId > 0 ? User::query()->whereKey($userId)->first() : null;

        if (! $user instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $currentRoles = UserRole::query()
            ->where('user_id', $userId)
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

        foreach ([...$rolesAdded, ...$rolesRemoved] as $code) {
            $role = Role::query()->whereKey($code)->first();
            if (! $role instanceof Role) {
                $blockers[] = ['reason' => 'UNKNOWN_ROLE', 'message' => 'A proposed role does not exist.', 'role_code' => $code];
            } elseif ((string) $role->status !== 'ACTIVE') {
                $blockers[] = ['reason' => 'ROLE_NOT_ACTIVE', 'message' => 'A proposed role is not active.', 'role_code' => $code];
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
     * @return list<array{capability: string, anchor_type: string, anchor_id: int|null, field_profile: string}>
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

        $now = $this->clock->now();

        return UserRole::query()
            ->whereIn('role_code', $roleCodes)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<=', $now)
            ->where(static fn ($query) => $query->whereNull('valid_to')->orWhere('valid_to', '>', $now))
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
