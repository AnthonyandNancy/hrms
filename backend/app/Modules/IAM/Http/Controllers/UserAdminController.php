<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Models\UserRoleAnchor;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PasswordHasher;
use App\Modules\IAM\Services\RoleAssignmentRevalidationHook;
use App\Modules\IAM\Services\SecurityEventService;
use App\Modules\IAM\Services\SessionManager;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Contracts\PeopleEmploymentWriter;
use App\Modules\People\Contracts\PeopleWorkspaceDirectory;
use App\Shared\ApiResponse;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Authorization\SodRules;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

final class UserAdminController
{
    public function __construct(
        private readonly AuthenticationContext $context,
        private readonly PasswordHasher $passwords,
        private readonly SecurityEventService $events,
        private readonly SessionManager $sessions,
        private readonly Clock $clock,
        private readonly AuthorizationMaterializer $materializer,
        private readonly RoleAssignmentRevalidationHook $assignmentRevalidation,
        private readonly PeopleDirectory $people,
        private readonly PeopleWorkspaceDirectory $workspaceProfiles,
        private readonly PeopleEmploymentWriter $employments,
        private readonly CompanyBusinessDate $businessDates,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly UserRoleBindingService $roleBindings,
        private readonly CatalogPublicationLock $catalogLock,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'page' => ['sometimes', 'integer', 'min:1'],
            'page_size' => ['sometimes', 'integer', 'min:1', 'max:100'],
            'q' => ['sometimes', 'nullable', 'string', 'max:120'],
            'status' => ['sometimes', 'nullable', 'string', Rule::in(User::STATUS_ACTIVE, User::STATUS_LOCKED, User::STATUS_DISABLED)],
            'role_code' => ['sometimes', 'nullable', 'string', 'max:64'],
            ...$this->scopeFieldRules(['page', 'page_size', 'q', 'status', 'role_code']),
        ]);
        $page = (int) ($validated['page'] ?? 1);
        $pageSize = (int) ($validated['page_size'] ?? 20);

        $query = User::query()->orderBy('id');

        $search = isset($validated['q']) ? trim((string) $validated['q']) : '';
        if ($search !== '') {
            $term = '%'.str_replace(['%', '_'], ['\%', '\_'], $search).'%';
            $query->where(function ($inner) use ($term): void {
                $inner->where('username', 'like', $term)
                    ->orWhere('email', 'like', $term)
                    ->orWhere('display_name', 'like', $term);
            });
        }

        if (isset($validated['status'])) {
            $query->where('status', (string) $validated['status']);
        }

        $now = $this->clock->now();
        $today = $now->utc()->toDateString();
        $nextDayStart = BindingValidity::nextDayStart($today);
        $businessDate = $this->businessDates->today()->value();

        $roleCode = isset($validated['role_code']) ? strtoupper(trim((string) $validated['role_code'])) : '';
        if ($roleCode !== '') {
            $query->whereExists(function ($sub) use ($roleCode, $nextDayStart, $today): void {
                $sub->selectRaw('1')
                    ->from('user_roles')
                    ->join('roles', 'roles.code', '=', 'user_roles.role_code')
                    ->whereColumn('user_roles.user_id', 'users.id')
                    ->where('roles.status', 'ACTIVE')
                    ->where(static function ($expiry) use ($today): void {
                        $expiry->whereNull('roles.expires_at')
                            ->orWhere('roles.expires_at', '>=', BindingValidity::nextDayStart($today));
                    })
                    ->where('user_roles.role_code', $roleCode)
                    ->where('user_roles.state', 'ACTIVE')
                    ->whereNull('user_roles.revoked_at')
                    ->whereColumn('user_roles.auth_version', 'users.auth_version')
                    ->where('user_roles.valid_from', '<', $nextDayStart)
                    ->where(function ($validity) use ($nextDayStart): void {
                        $validity->whereNull('user_roles.valid_to')
                            ->orWhere('user_roles.valid_to', '>=', $nextDayStart);
                    });
            });
        }

        $total = (int) (clone $query)->count();
        /** @var list<array<string, mixed>> $items */
        $items = [];

        $users = $query->forPage($page, $pageSize)->get();
        $bindings = UserRole::query()
            ->whereIn('user_id', $users->modelKeys())
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where('valid_from', '<', $nextDayStart)
            ->where(function ($validity) use ($nextDayStart): void {
                $validity->whereNull('valid_to')
                    ->orWhere('valid_to', '>=', $nextDayStart);
            })
            ->where(static fn ($query) => $query
                ->whereDoesntHave('role')
                ->orWhereHas('role', static fn ($roleQuery) => BindingValidity::whereRoleActiveOn(
                    $roleQuery->where('status', 'ACTIVE'),
                    $today,
                )))
            ->whereHas('user', static fn ($userQuery) => $userQuery->whereColumn('users.auth_version', 'user_roles.auth_version'))
            ->with('role:code,name')
            ->orderBy('role_code')
            ->get()
            ->groupBy('user_id');

        foreach ($users as $user) {
            $roles = [];
            foreach ($bindings->get((int) $user->id, []) as $role) {
                if ((int) $role->auth_version !== (int) $user->auth_version) {
                    continue;
                }

                $from = $role->getAttribute('valid_from');
                $to = $role->getAttribute('valid_to');
                $roles[] = [
                    'role_code' => (string) $role->role_code,
                    'role_name' => $role->role?->name ?: (string) $role->role_code,
                    'valid_from' => $from instanceof CarbonInterface ? $from->utc()->toDateString() : null,
                    'valid_to' => $to instanceof CarbonInterface ? $to->utc()->toDateString() : null,
                ];
            }

            $employmentId = $this->people->employmentForUser((int) $user->id);
            $binding = null;
            $displayName = trim((string) $user->display_name);

            if ($displayName === '' && $employmentId !== null) {
                $snapshot = $this->people->employmentSnapshot($employmentId, $businessDate);

                if ($snapshot !== null) {
                    $profile = $this->workspaceProfiles->profile($employmentId, $businessDate);
                    $personName = $profile === null ? null : $profile->personName;
                    $binding = [
                        'employment_id' => $snapshot->employmentId,
                        'employee_no' => $snapshot->employeeNo,
                        'person_name' => $personName ?? $snapshot->personName,
                    ];
                    $displayName = $personName ?? $snapshot->personName ?? '';
                }
            } elseif ($employmentId !== null) {
                $snapshot = $this->people->employmentSnapshot($employmentId, $businessDate);
                if ($snapshot !== null) {
                    $profile = $this->workspaceProfiles->profile($employmentId, $businessDate);
                    $personName = $profile === null ? null : $profile->personName;
                    $binding = [
                        'employment_id' => $snapshot->employmentId,
                        'employee_no' => $snapshot->employeeNo,
                        'person_name' => $personName ?? $snapshot->personName,
                    ];
                }
            }

            if ($displayName === '') {
                $displayName = (string) $user->username;
            }

            $items[] = [
                'id' => (int) $user->id,
                'username' => $user->username,
                'display_name' => $displayName,
                'email' => $user->email,
                'status' => $user->status,
                'is_privileged' => (bool) $user->is_privileged,
                'mfa_enrolled' => $user->hasConfirmedMfa(),
                'auth_version' => (int) $user->auth_version,
                'last_login_at' => $user->last_login_at instanceof CarbonInterface
                    ? $user->last_login_at->toIso8601ZuluString()
                    : null,
                'roles' => $roles,
                'employment_binding' => $binding,
            ];
        }

        return ApiResponse::ok(ApiResponse::list($items, $page, $pageSize, $total));
    }

    public function store(Request $request): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'username' => ['required', 'string', 'max:80', 'regex:/^[a-zA-Z0-9._-]+$/'],
            'email' => ['nullable', 'email', 'max:255'],
            'display_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'password' => ['required', 'string', 'min:12', 'max:1024'],
            'employment_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            'reason' => ['sometimes', 'nullable', 'string', 'min:3', 'max:255'],
            ...$this->scopeFieldRules([
                'username', 'email', 'display_name', 'password',
                'employment_id', 'reason',
            ]),
        ]);

        // The cutover removed tenant/legal-entity dimensions from the user
        // workbench. The rules above reject any stale client payload that still
        // tries to choose a scope instead of silently ignoring it.

        $username = mb_strtolower((string) $validated['username']);

        if (User::query()->where('username', $username)->exists()) {
            throw new ValidationException(['username' => ['The username has already been taken.']]);
        }

        $employmentId = isset($validated['employment_id']) ? (int) $validated['employment_id'] : null;

        if ($employmentId !== null && ! $this->people->employmentExistsInTenant($employmentId)) {
            throw new ValidationException(['employment_id' => ['The selected employment does not exist.']]);
        }

        $displayName = isset($validated['display_name']) ? trim((string) $validated['display_name']) : '';

        $user = DB::transaction(function () use ($validated, $username, $principal, $request, $employmentId, $displayName): User {
            /** @var User $created */
            $created = User::query()->create([
                'username' => $username,
                'display_name' => $displayName === '' ? null : $displayName,
                'email' => $validated['email'] ?? null,
                'password_hash' => $this->passwords->hash((string) $validated['password']),
                'status' => User::STATUS_ACTIVE,
                'auth_version' => 1,
                'is_privileged' => false,
            ]);

            if ($employmentId !== null) {
                $this->employments->linkUser(
                    userId: (int) $created->id,
                    employmentId: $employmentId,
                    validFrom: $this->businessDates->today()->value(),
                    validTo: null,
                    actorUserId: $principal->userId(),
                );
            }

            $this->events->record($principal->userId(), 'user.created', 'SUCCESS', [
                'target_user_id' => (int) $created->id,
                'reason' => $displayName !== '' ? $displayName : $username,
            ], $request);

            return $created;
        });

        return ApiResponse::created([
            'id' => (int) $user->id,
            'username' => $user->username,
            'display_name' => $displayName !== '' ? $displayName : $user->username,
            'status' => $user->status,
            'employment_id' => $employmentId,
        ]);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->updateWithCatalogLock($request, $id));
    }

    private function updateWithCatalogLock(Request $request, int $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'display_name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'email' => ['sometimes', 'nullable', 'email', 'max:255'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            ...$this->scopeFieldRules(['display_name', 'email', 'reason', 'status']),
        ]);

        if ($request->has('status')) {
            throw new ValidationException(
                ['status' => ['Use the dedicated disable or enable endpoint to change user status.']],
                'The given data was invalid.',
                ['reason' => 'DEDICATED_USER_STATUS_ENDPOINT'],
            );
        }
        if (! array_key_exists('display_name', $validated) && ! array_key_exists('email', $validated)) {
            throw new ValidationException(['display_name' => ['At least one editable profile field is required.']]);
        }

        /** @var User|null $user */
        $user = User::query()->whereKey($id)->first();
        if (! $user instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $result = DB::transaction(function () use ($user, $validated, $principal, $request): array {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $changes = [];
            if (array_key_exists('display_name', $validated)) {
                $displayName = trim((string) ($validated['display_name'] ?? ''));
                $changes['display_name'] = $displayName === '' ? null : $displayName;
            }
            if (array_key_exists('email', $validated)) {
                $changes['email'] = $validated['email'] === null ? null : mb_strtolower(trim((string) $validated['email']));
            }
            $locked->forceFill($changes)->save();
            $locked->refresh();
            $this->events->record($principal->userId(), 'user.profile.updated', 'SUCCESS', [
                'target_user_id' => (int) $locked->id,
                'reason' => (string) $validated['reason'],
                'changed_fields' => array_keys($changes),
            ], $request);

            return [
                'id' => (int) $locked->id,
                'username' => (string) $locked->username,
                'display_name' => (string) ($locked->display_name ?? $locked->username),
                'email' => $locked->email,
                'auth_version' => (int) $locked->auth_version,
                'row_version' => (int) $locked->row_version,
            ];
        });

        return ApiResponse::ok($result);
    }

    public function disable(Request $request, int $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->changeStatus(
            $request,
            $id,
            User::STATUS_DISABLED,
            'user.disabled',
        ));
    }

    public function enable(Request $request, int $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->changeStatus(
            $request,
            $id,
            User::STATUS_ACTIVE,
            'user.enabled',
        ));
    }

    private function changeStatus(Request $request, int $id, string $status, string $eventType): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);
        /** @var User|null $user */
        $user = User::query()->whereKey($id)->first();
        if (! $user instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $result = DB::transaction(function () use ($user, $validated, $principal, $request, $status, $eventType): array {
            Role::query()->whereKey('SUPER_ADMIN')->lockForUpdate()->first();
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $this->assertNotLastActiveAdmin($locked, $status);
            $before = (string) $locked->status;
            $locked->forceFill(['status' => $status])->save();
            $revokedSessions = $this->sessions->revokeAllForUser((int) $locked->id);
            $this->materializer->rebuildForUser($locked, $eventType, true);
            $locked->refresh();
            $this->events->record($principal->userId(), $eventType, 'SUCCESS', [
                'target_user_id' => (int) $locked->id,
                'reason' => (string) $validated['reason'],
                'status' => $before.'->'.$status,
                'sessions_revoked' => $revokedSessions,
            ], $request);

            return [
                'id' => (int) $locked->id,
                'status' => (string) $locked->status,
                'auth_version' => (int) $locked->auth_version,
                'sessions_revoked' => $revokedSessions,
            ];
        });

        return ApiResponse::ok($result);
    }

    public function resetPassword(Request $request, int $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'new_password' => ['required', 'string', 'min:12', 'max:1024'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);
        /** @var User|null $user */
        $user = User::query()->whereKey($id)->first();
        if (! $user instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $result = DB::transaction(function () use ($user, $validated, $principal, $request): array {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $locked->forceFill([
                'password_hash' => $this->passwords->hash((string) $validated['new_password']),
            ])->save();
            $revokedSessions = $this->sessions->revokeAllForUser((int) $locked->id);
            $this->materializer->rebuildForUser($locked, 'user.password.reset', true);
            $locked->refresh();
            $this->events->record($principal->userId(), 'user.password.reset', 'SUCCESS', [
                'target_user_id' => (int) $locked->id,
                'reason' => (string) $validated['reason'],
                'sessions_revoked' => $revokedSessions,
            ], $request);

            return [
                'id' => (int) $locked->id,
                'status' => (string) $locked->status,
                'auth_version' => (int) $locked->auth_version,
                'sessions_revoked' => $revokedSessions,
            ];
        });

        return ApiResponse::ok($result);
    }

    public function revokeSessions(Request $request, int $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);
        /** @var User|null $user */
        $user = User::query()->whereKey($id)->first();
        if (! $user instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $result = DB::transaction(function () use ($user, $validated, $principal, $request): array {
            /** @var User $locked */
            $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
            $revokedSessions = $this->sessions->revokeAllForUser((int) $locked->id);
            $this->events->record($principal->userId(), 'user.sessions.revoked', 'SUCCESS', [
                'target_user_id' => (int) $locked->id,
                'reason' => (string) $validated['reason'],
                'sessions_revoked' => $revokedSessions,
            ], $request);

            return [
                'id' => (int) $locked->id,
                'sessions_revoked' => $revokedSessions,
                'auth_version' => (int) $locked->auth_version,
            ];
        });

        return ApiResponse::ok($result);
    }

    public function roleBindings(Request $request, int $id): JsonResponse
    {
        $target = User::query()->whereKey($id)->first();
        if (! $target instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        return ApiResponse::ok($this->roleBindings->list($target));
    }

    public function replaceRoleBindings(Request $request, int $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $this->assertStrictRawBindingDates($request);
        $validated = $request->validate([
            'expected_version' => ['required', 'integer', 'min:1'],
            'catalog_version' => ['required', 'integer', 'min:0'],
            'bindings' => ['present', 'array', 'max:50'],
            'bindings.*.binding_id' => ['sometimes', 'string', 'size:26'],
            'bindings.*.role_code' => ['required', 'string', 'max:64'],
            'bindings.*.parameters' => ['sometimes', 'array'],
            'bindings.*.parameters.*' => ['array:key,anchor_type,anchor_id'],
            'bindings.*.parameters.*.key' => ['required_with:bindings.*.parameters', 'string', 'max:64'],
            'bindings.*.parameters.*.anchor_type' => ['required_with:bindings.*.parameters', 'string', Rule::in(['ORG_UNIT', 'ORG_SUBTREE', 'CASE', 'PAYROLL_RUN'])],
            'bindings.*.parameters.*.anchor_id' => ['present', 'nullable', 'integer', 'min:1'],
            'bindings.*.valid_from' => ['required', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
            'bindings.*.valid_to' => ['nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            'acknowledge_sod_risk' => ['sometimes', 'boolean'],
        ]);
        $target = User::query()->whereKey($id)->first();
        if (! $target instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $result = $this->roleBindings->replace(
            userId: $id,
            expectedVersion: (int) $validated['expected_version'],
            catalogVersion: (int) $validated['catalog_version'],
            bindings: $validated['bindings'],
            reason: (string) $validated['reason'],
            actorUserId: (int) $principal->userId(),
            request: $request,
            acknowledgeSodRisk: (bool) ($validated['acknowledge_sod_risk'] ?? false),
        );

        return ApiResponse::ok($result);
    }

    public function retiredRoleWrite(Request $request, int $id, ?string $roleCode = null): JsonResponse
    {
        return ApiResponse::error(
            'LEGACY_WRITE_RETIRED',
            '此写入接口已退役，请使用用户角色绑定接口。',
            410,
            [
                'reason' => 'LEGACY_WRITE_RETIRED',
                'replacement' => '/v1/users/{id}/role-bindings',
            ],
        );
    }

    private function assertStrictRawBindingDates(Request $request): void
    {
        $payload = json_decode($request->getContent(), true);
        $bindings = is_array($payload) ? ($payload['bindings'] ?? null) : null;
        if (! is_array($bindings)) {
            return;
        }

        foreach ($bindings as $index => $binding) {
            if (! is_array($binding)) {
                continue;
            }

            UserRoleBindingService::assertRawParameterIds($binding['parameters'] ?? null, "bindings.{$index}.parameters");

            foreach (['valid_from', 'valid_to'] as $field) {
                $value = $binding[$field] ?? null;
                if (is_string($value) && $value !== trim($value)) {
                    throw new ValidationException([
                        "bindings.{$index}.{$field}" => ['Dates must not contain surrounding whitespace.'],
                    ]);
                }
            }
        }
    }

    public function assignRole(Request $request, int $id): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->assignRoleWithCatalogLock($request, $id));
    }

    private function assignRoleWithCatalogLock(Request $request, int $id): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'role_code' => ['required', 'string', 'max:64'],
            'valid_from' => ['sometimes', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
            'valid_to' => ['sometimes', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d', 'after:valid_from'],
            'reason' => ['required', 'string', 'min:3', 'max:255'],
            'binding_anchors' => ['sometimes', 'array'],
            'binding_anchors.*' => ['integer', 'min:1'],
            'acknowledge_sod_risk' => ['sometimes', 'boolean'],
        ]);

        $roleCode = strtoupper(trim((string) $validated['role_code']));

        if (! RoleTemplateCatalog::validateCode($roleCode)) {
            throw new ValidationException(['role_code' => ['Role codes must be structural uppercase identifiers, not person or department names.']]);
        }

        /** @var User|null $target */
        $target = User::query()->whereKey($id)->first();
        /** @var Role|null $role */
        $role = Role::query()->whereKey($roleCode)->first();

        if ($target === null || $role === null) {
            throw new NotFoundOrForbiddenException;
        }

        $now = $this->clock->now()->utc();
        $utcDate = $now->toDateString();

        if ((string) $role->status !== 'ACTIVE'
            || ! BindingValidity::isRoleActiveOn($role->expires_at, $utcDate)) {
            throw new ValidationException(
                ['role_code' => ['This role is not active for assignment.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_INACTIVE'],
            );
        }

        $providedAnchors = $validated['binding_anchors'] ?? [];
        $providedAnchors = is_array($providedAnchors) ? $providedAnchors : [];
        $grants = RoleCapability::query()->where('role_code', $role->code)->orderBy('id')->get();
        $resolvedAnchors = $this->resolveRoleAnchors($grants, $providedAnchors);

        $from = isset($validated['valid_from'])
            ? CarbonImmutable::parse((string) $validated['valid_from'], 'UTC')->startOfDay()
            : $now->startOfDay();
        $to = isset($validated['valid_to'])
            ? CarbonImmutable::parse((string) $validated['valid_to'], 'UTC')->startOfDay()
            : $from->addYear();

        if ($role->expires_at instanceof CarbonInterface) {
            $roleExpiry = $role->expires_at->utc()->startOfDay();

            if ($roleExpiry->lessThan($to)) {
                $to = $roleExpiry;
            }
        }

        if ($to->lessThanOrEqualTo($from)) {
            throw new ValidationException(
                ['valid_to' => ['The assignment validity must intersect the active role window.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_ASSIGNMENT_WINDOW_INVALID'],
            );
        }

        $this->adminProtection->assertRoleAssignmentWithinActorCeiling(
            (int) $principal->userId(),
            $roleCode,
            $resolvedAnchors,
            $from->format('Y-m-d H:i:s'),
            $to->format('Y-m-d H:i:s'),
        );

        /** @var list<string> $capabilities */
        $capabilities = $grants->pluck('capability_code')->map(static fn (mixed $code): string => (string) $code)->all();
        $combined = array_values(array_unique([...$capabilities, ...$this->currentCapabilityCodes((int) $target->id)]));
        $preflightRisks = SodRules::risks($combined);

        if ($preflightRisks !== [] && ! $request->boolean('acknowledge_sod_risk')) {
            throw new ValidationException(
                ['acknowledge_sod_risk' => ['This grant creates a separation-of-duties risk. Confirm to proceed.']],
                'The given data was invalid.',
                ['reason' => 'SOD_RISK_NOT_ACKNOWLEDGED', 'risks' => $preflightRisks],
            );
        }

        // Explicit test seam: role grants can change after the read-only
        // preflight. The transaction below locks and re-reads them before any
        // assignment or materialization write.
        $this->assignmentRevalidation->afterPreflight();

        /** @var list<array<string, mixed>> $risks */
        $risks = DB::transaction(function () use (
            $target,
            $principal,
            $roleCode,
            $providedAnchors,
            $validated,
            $from,
            $request,
        ): array {
            /** @var User $user */
            $user = User::query()->whereKey($target->id)->lockForUpdate()->firstOrFail();
            UserRole::query()
                ->where('user_id', (int) $user->id)
                ->where('auth_version', (int) $user->auth_version)
                ->orderBy('id')
                ->lockForUpdate()
                ->get();

            /** @var Role $lockedRole */
            $lockedRole = Role::query()->whereKey($roleCode)->lockForUpdate()->firstOrFail();
            $now = $this->clock->now();
            $utcDate = $now->utc()->toDateString();

            if ((string) $lockedRole->status !== 'ACTIVE'
                || ! BindingValidity::isRoleActiveOn($lockedRole->expires_at, $utcDate)) {
                throw new ValidationException(
                    ['role_code' => ['This role is not active for assignment.']],
                    'The given data was invalid.',
                    ['reason' => 'ROLE_INACTIVE'],
                );
            }

            $lockedGrants = RoleCapability::query()
                ->where('role_code', (string) $lockedRole->code)
                ->orderBy('id')
                ->lockForUpdate()
                ->get();
            $lockedAnchors = $this->resolveRoleAnchors($lockedGrants, $providedAnchors);
            $lockedTo = isset($validated['valid_to'])
                ? CarbonImmutable::parse((string) $validated['valid_to'], 'UTC')->startOfDay()
                : $from->addYear();

            if ($lockedRole->expires_at instanceof CarbonInterface) {
                $lockedRoleExpiry = $lockedRole->expires_at->utc()->startOfDay();

                if ($lockedRoleExpiry->lessThan($lockedTo)) {
                    $lockedTo = $lockedRoleExpiry;
                }
            }

            if ($lockedTo->lessThanOrEqualTo($from)) {
                throw new ValidationException(
                    ['valid_to' => ['The assignment validity must intersect the active role window.']],
                    'The given data was invalid.',
                    ['reason' => 'ROLE_ASSIGNMENT_WINDOW_INVALID'],
                );
            }

            $this->adminProtection->assertRoleAssignmentWithinActorCeiling(
                (int) $principal->userId(),
                (string) $lockedRole->code,
                $lockedAnchors,
                $from->format('Y-m-d H:i:s'),
                $lockedTo->format('Y-m-d H:i:s'),
            );

            /** @var list<string> $lockedCapabilities */
            $lockedCapabilities = $lockedGrants
                ->pluck('capability_code')
                ->map(static fn (mixed $code): string => (string) $code)
                ->all();
            $lockedCombined = array_values(array_unique([
                ...$lockedCapabilities,
                ...$this->currentCapabilityCodes((int) $user->id),
            ]));
            $lockedRisks = SodRules::risks($lockedCombined);

            if ($lockedRisks !== [] && ! $request->boolean('acknowledge_sod_risk')) {
                throw new ValidationException(
                    ['acknowledge_sod_risk' => ['This grant creates a separation-of-duties risk. Confirm to proceed.']],
                    'The given data was invalid.',
                    ['reason' => 'SOD_RISK_NOT_ACKNOWLEDGED', 'risks' => $lockedRisks],
                );
            }

            $userRole = UserRole::query()->create([
                'user_id' => (int) $user->id,
                'role_code' => (string) $lockedRole->code,
                'valid_from' => $from,
                'valid_to' => $lockedTo,
                'granted_by' => $principal->userId(),
                'reason' => (string) $validated['reason'],
                'auth_version' => (int) $user->auth_version,
                'state' => 'ACTIVE',
                'created_at' => $now,
            ]);

            foreach ($lockedAnchors as $parameterKey => $anchor) {
                UserRoleAnchor::query()->create([
                    'user_role_id' => (int) $userRole->id,
                    'parameter_key' => $parameterKey,
                    'anchor_type' => (string) $anchor['type'],
                    'anchor_id' => (int) $anchor['id'],
                    'anchor_key' => (string) $anchor['id'],
                    'created_at' => $now,
                ]);
            }

            $this->materializer->rebuildForUser($user, 'role.assigned', true);
            $this->sessions->revokeAllForUser((int) $user->id);
            $this->events->record($principal->userId(), 'role.assigned', 'SUCCESS', [
                'target_user_id' => (int) $user->id,
                'role_code' => (string) $lockedRole->code,
                'reason' => (string) $validated['reason'],
            ], $request);

            if ($lockedRisks !== []) {
                $this->events->record($principal->userId(), 'security.sod_risk_accepted', 'SUCCESS', [
                    'target_user_id' => (int) $user->id,
                    'role_code' => (string) $lockedRole->code,
                    'reason' => (string) $validated['reason'],
                    'risks' => $lockedRisks,
                ], $request);
            }

            return $lockedRisks;
        });

        $payload = ['user_id' => (int) $target->id, 'role_code' => $role->code];

        if ($risks !== []) {
            $payload['warnings'] = $risks;
        }

        return ApiResponse::created($payload);
    }

    public function revokeRole(Request $request, int $id, string $roleCode): JsonResponse
    {
        return $this->catalogLock->run(fn (): JsonResponse => $this->revokeRoleWithCatalogLock($request, $id, $roleCode));
    }

    private function revokeRoleWithCatalogLock(Request $request, int $id, string $roleCode): JsonResponse
    {
        $principal = $this->context->requirePrincipal();
        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:255'],
        ]);

        /** @var User|null $target */
        $target = User::query()->whereKey($id)->first();

        if ($target === null) {
            throw new NotFoundOrForbiddenException;
        }

        $roleCode = strtoupper(trim($roleCode));

        DB::transaction(function () use ($target, $roleCode, $principal, $validated, $request): void {
            /** @var User $user */
            $user = User::query()->whereKey($target->id)->lockForUpdate()->firstOrFail();
            $currentVersion = (int) $user->auth_version;

            $this->adminProtection->assertRoleGrantAllowed((int) $principal->userId(), $roleCode);
            $this->adminProtection->assertNotLastSuperAdminRoleCodeRemoval(
                (int) $user->id,
                $roleCode,
                (int) $principal->userId(),
            );

            $deleted = UserRole::query()
                ->where('user_id', (int) $user->id)
                ->where('role_code', $roleCode)
                ->where('auth_version', $currentVersion)
                ->delete();

            if ($deleted === 0) {
                throw new NotFoundOrForbiddenException;
            }

            $this->materializer->rebuildForUser($user, 'role.revoked', true);
            $this->sessions->revokeAllForUser((int) $user->id);
            $this->events->record($principal->userId(), 'role.revoked', 'SUCCESS', [
                'target_user_id' => (int) $user->id,
                'role_code' => $roleCode,
                'reason' => (string) $validated['reason'],
            ], $request);
        });

        return ApiResponse::ok([
            'user_id' => (int) $target->id,
            'role_code' => $roleCode,
            'revoked' => true,
        ]);
    }

    /**
     * Administrator identity is live authority, not the display-only
     * `is_privileged` flag. The single company must keep at least one enabled
     * administrator, and the rule lives in one place so every mutation path
     * enforces the same predicate.
     */
    private function assertNotLastActiveAdmin(User $user, string $nextStatus): void
    {
        if ($nextStatus === User::STATUS_ACTIVE || ! $user->isActive()) {
            return;
        }

        $this->adminProtection->assertNotLastAdminDisable((int) $user->id);
    }

    /**
     * Resolve every BINDING role grant from the assignment parameters. The
     * legacy top-level anchor type key remains accepted, while the new
     * parameter-key form supports multiple anchors of the same type.
     *
     * @param  Collection<int, RoleCapability>  $grants
     * @param  array<string, mixed>  $provided
     * @return array<string, array{type: string, id: int}>
     */
    private function resolveRoleAnchors($grants, array $provided): array
    {
        $resolved = [];

        foreach ($grants as $grant) {
            $anchor = AnchorType::tryFrom(strtoupper((string) $grant->anchor_type));

            if ($anchor === null) {
                throw new ValidationException(['binding_anchors' => ['A role contains an unknown anchor type.']]);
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
                throw new ValidationException(
                    ['binding_anchors.'.$parameterKey => ['This role requires an anchor id for '.$parameterKey.'.']],
                    'The given data was invalid.',
                    ['reason' => 'ROLE_ANCHOR_REQUIRED', 'parameter_key' => $parameterKey],
                );
            }

            $resolved[$parameterKey] = [
                'type' => $anchor->value,
                'id' => (int) $value,
            ];
        }

        return $resolved;
    }

    /**
     * Single-company deployment: request bodies are whitelisted, so a stale
     * multi-company client payload is rejected instead of being silently
     * ignored. Query-string values are excluded from this check because they
     * are governed by their own rules above.
     *
     * @param  list<string>  $allowed
     * @return array<string, list<string>>
     */
    private function scopeFieldRules(array $allowed): array
    {
        $rules = [];
        foreach (array_keys(request()->request->all()) as $field) {
            if (! in_array($field, $allowed, true)) {
                $rules[(string) $field] = ['prohibited'];
            }
        }

        return $rules;
    }

    /**
     * @return list<string>
     */
    private function currentCapabilityCodes(int $userId): array
    {
        $user = User::query()->whereKey($userId)->first();

        if (! $user instanceof User) {
            return [];
        }

        return BindingValidity::whereActiveOn(
            AuthorityBinding::query()
                ->where('principal_id', $userId)
                ->where('auth_version', (int) $user->auth_version),
            $this->clock->now()->utc()->toDateString(),
        )
            ->pluck('capability_code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
    }
}
