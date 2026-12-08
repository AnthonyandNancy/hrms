<?php

declare(strict_types=1);

namespace App\Modules\IAM\Http\Controllers;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\AuthorizationMaterializer;
use App\Modules\IAM\Services\CatalogPublicationLock;
use App\Modules\IAM\Services\PasswordHasher;
use App\Modules\IAM\Services\RoleValidityLimitService;
use App\Modules\IAM\Services\SecurityEventService;
use App\Modules\IAM\Services\SessionManager;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Contracts\PeopleEmploymentWriter;
use App\Modules\People\Contracts\PeopleWorkspaceDirectory;
use App\Shared\ApiResponse;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Carbon\CarbonInterface;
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
        private readonly PeopleDirectory $people,
        private readonly PeopleWorkspaceDirectory $workspaceProfiles,
        private readonly PeopleEmploymentWriter $employments,
        private readonly CompanyBusinessDate $businessDates,
        private readonly AdminProtectionGuard $adminProtection,
        private readonly UserRoleBindingService $roleBindings,
        private readonly CatalogPublicationLock $catalogLock,
        private readonly RoleValidityLimitService $validityLimits,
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
        $data = $request->validate([
            'valid_from' => ['sometimes', 'nullable', 'string', 'regex:/^\d{4}-\d{2}-\d{2}$/', 'date_format:Y-m-d'],
        ]);
        $target = User::query()->whereKey($id)->first();
        if (! $target instanceof User) {
            throw new NotFoundOrForbiddenException;
        }

        $payload = $this->roleBindings->list($target);
        $start = isset($data['valid_from'])
            ? (string) $data['valid_from']
            : $this->clock->now()->utc()->toDateString();
        $roleCodes = Role::query()
            ->where('status', 'ACTIVE')
            ->orderBy('code')
            ->pluck('code')
            ->map(static fn (mixed $code): string => (string) $code)
            ->all();
        $payload['validity_limits'] = $this->validityLimits->forRoles(
            (int) $this->context->requirePrincipal()->userId(),
            $roleCodes,
            $start,
        );

        return ApiResponse::ok($payload);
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

    private function assertNotLastActiveAdmin(User $user, string $nextStatus): void
    {
        if ($nextStatus === User::STATUS_ACTIVE || ! $user->isActive()) {
            return;
        }

        $this->adminProtection->assertNotLastAdminDisable((int) $user->id);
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
}
