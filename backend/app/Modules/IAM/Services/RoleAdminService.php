<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\IAM\Authorization\CapabilityAvailability;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\CapabilityDefinition;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RoleCapability;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Exceptions\ConflictException;
use App\Shared\Exceptions\NotFoundOrForbiddenException;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Illuminate\Support\Facades\DB;

/**
 * Ordinary role authoring. Capability semantics are read from the code-owned
 * catalog; this service only writes role/capability selections and delegates
 * user snapshot materialization to the single authorization materializer.
 */
final class RoleAdminService
{
    private const PROTECTED_ROLE_MESSAGE = 'The protected SUPER_ADMIN role cannot be changed through this operation.';

    public function __construct(
        private readonly CapabilityCatalog $catalog,
        private readonly CapabilityAvailability $availability,
        private readonly AuthorizationMaterializer $materializer,
        private readonly Clock $clock,
    ) {}

    /**
     * @param  array{code: string, name: string, purpose: string, owner: int, expires_at?: string|null, capabilities: list<array{capability: string, anchor_type: string, anchor_mode?: string, anchor_key?: string, anchor_id?: int|null, field_profile: string}>}  $data
     * @return array<string, mixed>
     */
    public function create(array $data): array
    {
        $code = strtoupper(trim($data['code']));

        if (! RoleTemplateCatalog::validateCode($code)) {
            throw new ValidationException(['code' => ['Role codes must be structural uppercase identifiers.']], 'The given data was invalid.', ['reason' => 'ROLE_CODE_INVALID']);
        }

        if ($code === 'SUPER_ADMIN') {
            throw new ValidationException(
                ['code' => ['SUPER_ADMIN is reserved for the protected role preset.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_CODE_RESERVED'],
            );
        }

        if (Role::query()->whereKey($code)->exists()) {
            throw new ConflictException('This role code already exists.', ['reason' => 'ROLE_CODE_EXISTS']);
        }

        $this->assertNonEmptyPurpose((string) $data['purpose']);
        $grants = $this->validateGrants($data['capabilities']);

        return DB::transaction(function () use ($data, $code, $grants): array {
            /** @var Role $role */
            $role = Role::query()->create([
                'code' => $code,
                'name' => trim((string) $data['name']),
                'kind' => 'NORMAL',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => (int) $data['owner'],
                'purpose' => trim((string) $data['purpose']),
                'expires_at' => array_key_exists('expires_at', $data) ? $data['expires_at'] : null,
            ]);

            $this->replaceGrants($code, $grants);

            return $this->payload($role);
        });
    }

    /**
     * @param  array{code: string, name: string, purpose: string, owner: int}  $data
     * @return array<string, mixed>
     */
    public function copy(string $sourceCode, array $data): array
    {
        /** @var Role|null $source */
        $source = Role::query()->whereKey(strtoupper(trim($sourceCode)))->first();

        if ($source === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->assertRoleMutable($source);

        $code = strtoupper(trim($data['code']));

        if (! RoleTemplateCatalog::validateCode($code)) {
            throw new ValidationException(['code' => ['Role codes must be structural uppercase identifiers.']], 'The given data was invalid.', ['reason' => 'ROLE_CODE_INVALID']);
        }

        if ($code === 'SUPER_ADMIN') {
            throw new ValidationException(
                ['code' => ['SUPER_ADMIN is reserved for the protected role preset.']],
                'The given data was invalid.',
                ['reason' => 'ROLE_CODE_RESERVED'],
            );
        }

        if (Role::query()->whereKey($code)->exists()) {
            throw new ConflictException('This role code already exists.', ['reason' => 'ROLE_CODE_EXISTS']);
        }

        $this->assertNonEmptyPurpose((string) $data['purpose']);
        $grants = RoleCapability::query()
            ->where('role_code', (string) $source->code)
            ->orderBy('id')
            ->get()
            ->map(static fn (RoleCapability $grant): array => [
                'capability' => (string) $grant->capability_code,
                'anchor_type' => (string) $grant->anchor_type,
                'anchor_mode' => (string) $grant->anchor_mode,
                'anchor_key' => (string) $grant->anchor_key,
                'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                'field_profile' => (string) $grant->field_profile,
            ])->all();

        // A copy preserves fixed anchors and BINDING parameter placeholders
        // exactly as authored. Concrete BINDING ids live on user_role_anchors,
        // never on the role definition.
        $validated = $this->validateGrants($grants, allowUnboundTemplateAnchors: true);

        return DB::transaction(function () use ($data, $code, $validated): array {
            /** @var Role $role */
            $role = Role::query()->create([
                'code' => $code,
                'name' => trim((string) $data['name']),
                'kind' => 'NORMAL',
                'status' => 'ACTIVE',
                'version' => 1,
                'owner' => (int) $data['owner'],
                'purpose' => trim((string) $data['purpose']),
                'expires_at' => $this->clock->now()->addYear(),
            ]);

            $this->replaceGrants($code, $validated);

            return $this->payload($role);
        });
    }

    /**
     * Rename an ordinary role. The code is immutable because it is the
     * identity used by bindings, role_pages and user_roles.
     *
     * @param  array{name: string, purpose?: string|null}  $data
     * @return array<string, mixed>
     */
    public function rename(string $roleCode, array $data): array
    {
        /** @var Role|null $role */
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();

        if ($role === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->assertRoleMutable($role);

        return DB::transaction(function () use ($role, $data): array {
            $role->name = trim((string) $data['name']);

            if (array_key_exists('purpose', $data) && $data['purpose'] !== null) {
                $this->assertNonEmptyPurpose((string) $data['purpose']);
                $role->purpose = trim((string) $data['purpose']);
            }

            $role->save();

            return $this->payload($role->refresh());
        });
    }

    /**
     * Delete an unused ordinary role. Protected SUPER_ADMIN is never
     * deletable, and a role still current for a user is refused rather than
     * silently stripping authority.
     *
     * @return array{role_code: string, deleted: bool}
     */
    public function delete(string $roleCode): array
    {
        /** @var Role|null $role */
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();

        if ($role === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->assertRoleMutable($role);

        $now = $this->clock->now();
        $holders = UserRole::query()
            ->where('role_code', (string) $role->code)
            ->where('state', 'ACTIVE')
            ->whereNull('revoked_at')
            ->where(static fn ($query): mixed => $query
                ->whereNull('valid_to')
                ->orWhere('valid_to', '>', $now))
            ->count();

        if ($holders > 0) {
            throw new ConflictException(
                'This role is still assigned to users.',
                ['reason' => 'ROLE_IN_USE', 'holders' => $holders],
            );
        }

        return DB::transaction(function () use ($role): array {
            RoleCapability::query()->where('role_code', (string) $role->code)->delete();
            RolePage::query()->where('role_code', (string) $role->code)->delete();
            $code = (string) $role->code;
            $role->delete();

            return ['role_code' => $code, 'deleted' => true];
        });
    }

    /**
     * Replace capabilities and rematerialize every current holder exactly once.
     *
     * @param  list<array{capability: string, anchor_type: string, anchor_mode?: string, anchor_key?: string, anchor_id?: int|null, field_profile: string}>  $capabilities
     * @return array<string, mixed>
     */
    public function replaceCapabilities(
        string $roleCode,
        array $capabilities,
        bool $materialize = true,
    ): array {
        /** @var Role|null $role */
        $role = Role::query()->whereKey(strtoupper(trim($roleCode)))->first();

        if ($role === null) {
            throw new NotFoundOrForbiddenException;
        }

        $this->assertRoleMutable($role);
        $grants = $this->validateGrants($capabilities);

        return DB::transaction(function () use ($role, $grants, $materialize): array {
            $this->replaceGrants((string) $role->code, $grants);

            if ($materialize) {
                $this->materializer->rebuildForRole((string) $role->code, 'role.capabilities.changed');
            }

            return $this->payload($role->refresh());
        });
    }

    /**
     * Materialize an already-written role authorization exactly once.
     *
     * @return array<string, mixed>
     */
    public function materializeRoleAuthorization(
        string $roleCode,
        string $reason,
        bool $forceReplay = true,
    ): array {
        return $this->materializer->rebuildForRole(strtoupper(trim($roleCode)), $reason, $forceReplay);
    }

    /**
     * @param  list<array<string, mixed>>  $capabilities
     * @return list<array{capability: string, anchor_type: string, anchor_mode: string, anchor_key: string, anchor_id: int|null, field_profile: string}>
     */
    private function validateGrants(array $capabilities, bool $allowUnboundTemplateAnchors = false): array
    {
        $validated = [];
        $seen = [];

        foreach ($capabilities as $index => $row) {
            $code = (string) ($row['capability'] ?? '');

            /** @var CapabilityDefinition|null $definition */
            $definition = $this->catalog->find($code);

            if ($definition === null) {
                throw new ValidationException(
                    ["capabilities.{$index}.capability" => ['Unknown capability code.']],
                    'The given data was invalid.',
                    ['reason' => 'UNKNOWN_CAPABILITY'],
                );
            }

            if (! $this->availability->isActive($code)) {
                throw new ValidationException(
                    ["capabilities.{$index}.capability" => ['This capability is not active in the published catalog.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_NOT_ACTIVE', 'capability' => $code],
                );
            }

            $anchor = AnchorType::tryFrom(strtoupper((string) ($row['anchor_type'] ?? '')));

            if ($anchor === null || ! in_array($anchor, $definition->anchorTypes, true)) {
                throw new ValidationException(
                    ["capabilities.{$index}.anchor_type" => ['This capability does not allow the requested anchor.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_ANCHOR_NOT_ALLOWED'],
                );
            }

            $profile = FieldProfile::tryFrom((string) ($row['field_profile'] ?? ''));

            if ($profile === null || $profile->rank() > $definition->fieldProfileMax->rank()) {
                throw new ValidationException(
                    ["capabilities.{$index}.field_profile" => ['The field profile exceeds the capability maximum.']],
                    'The given data was invalid.',
                    ['reason' => 'FIELD_PROFILE_EXCEEDS_CAPABILITY'],
                );
            }

            $mode = strtoupper(trim((string) ($row['anchor_mode'] ?? 'FIXED')));
            $rawAnchorId = $row['anchor_id'] ?? null;
            $anchorId = is_numeric($rawAnchorId) && (int) $rawAnchorId > 0 ? (int) $rawAnchorId : null;
            $anchorKey = trim((string) ($row['anchor_key'] ?? ''));

            if (! in_array($mode, ['FIXED', 'BINDING'], true)) {
                throw new ValidationException(
                    ["capabilities.{$index}.anchor_mode" => ['Unknown anchor mode.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_ANCHOR_MODE_INVALID'],
                );
            }

            if ($anchor->requiresAnchorId()) {
                if ($mode === 'BINDING') {
                    if ($anchorId !== null) {
                        throw new ValidationException(
                            ["capabilities.{$index}.anchor_id" => ['A BINDING grant must not carry a concrete anchor id.']],
                            'The given data was invalid.',
                            ['reason' => 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED'],
                        );
                    }

                    if ($anchorKey === '' || $anchorKey === '0') {
                        throw new ValidationException(
                            ["capabilities.{$index}.anchor_key" => ['A BINDING grant requires a parameter key.']],
                            'The given data was invalid.',
                            ['reason' => 'CAPABILITY_ANCHOR_KEY_REQUIRED'],
                        );
                    }
                } else {
                    if ($anchorId === null) {
                        if (! $allowUnboundTemplateAnchors) {
                            throw new ValidationException(
                                ["capabilities.{$index}.anchor_id" => ['This capability anchor requires an anchor id.']],
                                'The given data was invalid.',
                                ['reason' => 'CAPABILITY_ANCHOR_ID_REQUIRED'],
                            );
                        }

                        $anchorKey = '0';
                    } else {
                        $anchorKey = (string) $anchorId;
                    }
                }
            } else {
                if ($mode !== 'FIXED' || $anchorId !== null) {
                    throw new ValidationException(
                        ["capabilities.{$index}.anchor_id" => ['This capability anchor must not carry an id or BINDING mode.']],
                        'The given data was invalid.',
                        ['reason' => 'CAPABILITY_ANCHOR_ID_NOT_ALLOWED'],
                    );
                }

                $anchorKey = '0';
            }

            if (strlen($anchorKey) > 64) {
                throw new ValidationException(
                    ["capabilities.{$index}.anchor_key" => ['The anchor parameter key exceeds 64 characters.']],
                    'The given data was invalid.',
                    ['reason' => 'CAPABILITY_ANCHOR_KEY_TOO_LONG'],
                );
            }

            $key = implode('|', [$code, $anchor->value, $mode, $anchorKey]);

            if (isset($seen[$key])) {
                throw new ValidationException(
                    ["capabilities.{$index}.capability" => ['Duplicate capability and anchor pair.']],
                    'The given data was invalid.',
                    ['reason' => 'DUPLICATE_CAPABILITY_GRANT'],
                );
            }

            $seen[$key] = true;
            $validated[] = [
                'capability' => $code,
                'anchor_type' => $anchor->value,
                'anchor_mode' => $mode,
                'anchor_key' => $anchorKey,
                'anchor_id' => $anchorId,
                'field_profile' => $profile->value,
            ];
        }

        return $validated;
    }

    /**
     * @param  list<array{capability: string, anchor_type: string, anchor_mode: string, anchor_key: string, anchor_id: int|null, field_profile: string}>  $grants
     */
    private function replaceGrants(string $roleCode, array $grants): void
    {
        RoleCapability::query()->where('role_code', $roleCode)->delete();

        foreach ($grants as $grant) {
            RoleCapability::query()->create([
                'role_code' => $roleCode,
                'capability_code' => $grant['capability'],
                'anchor_type' => $grant['anchor_type'],
                'anchor_mode' => $grant['anchor_mode'],
                'anchor_key' => $grant['anchor_key'],
                'anchor_id' => $grant['anchor_id'],
                'field_profile' => $grant['field_profile'],
            ]);
        }
    }

    private function assertRoleMutable(Role $role): void
    {
        if ($this->isProtectedRole($role)) {
            throw new ConflictException(
                self::PROTECTED_ROLE_MESSAGE,
                ['reason' => 'PROTECTED_ROLE_IMMUTABLE'],
            );
        }
    }

    private function isProtectedRole(Role $role): bool
    {
        return $role->isProtected();
    }

    private function assertNonEmptyPurpose(string $purpose): void
    {
        if (mb_strlen(trim($purpose)) < 8) {
            throw new ValidationException(['purpose' => ['A purpose of at least 8 characters is required.']], 'The given data was invalid.', ['reason' => 'ROLE_PURPOSE_REQUIRED']);
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function payload(Role $role): array
    {
        return [
            'code' => (string) $role->code,
            'name' => (string) $role->name,
            'kind' => (string) $role->kind,
            'status' => (string) $role->status,
            'protected' => $this->isProtectedRole($role),
            'version' => (int) ($role->version ?? 1),
            'purpose' => (string) $role->purpose,
            'expires_at' => $role->getAttribute('expires_at') instanceof \Carbon\CarbonInterface
                ? $role->getAttribute('expires_at')->toIso8601ZuluString()
                : null,
            'capabilities' => RoleCapability::query()
                ->where('role_code', (string) $role->code)
                ->orderBy('capability_code')
                ->orderBy('anchor_type')
                ->orderBy('anchor_key')
                ->get()
                ->map(static fn (RoleCapability $grant): array => [
                    'capability' => (string) $grant->capability_code,
                    'anchor_type' => (string) $grant->anchor_type,
                    'anchor_mode' => (string) $grant->anchor_mode,
                    'anchor_key' => (string) $grant->anchor_key,
                    'anchor_id' => $grant->anchor_id === null ? null : (int) $grant->anchor_id,
                    'field_profile' => (string) $grant->field_profile,
                ])->all(),
        ];
    }
}
