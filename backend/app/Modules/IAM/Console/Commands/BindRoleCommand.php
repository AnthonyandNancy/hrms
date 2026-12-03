<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AuthorizationSnapshot;
use App\Shared\Authorization\BindingValidity;
use App\Shared\Exceptions\ValidationException;
use App\Shared\Time\Clock;
use Carbon\CarbonInterface;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Bind a code-owned role template to a user without going through the API.
 *
 * The command is the installer's role-assignment path. It enforces the
 * wildcard time-box (SUPER_ADMIN 30 days, SYSTEM_ADMIN 366 days), validates
 * that the single-company scope is valid, bumps auth_version so stale sessions
 * die, and is idempotent while the binding is still live.
 */
final class BindRoleCommand extends Command
{
    protected $signature = 'iam:bind-role
        {--user= : User id}
        {--role= : Code-owned role template, e.g. SYSTEM_ADMIN}
        {--days= : Validity in days; defaults to the role ceiling}';

    protected $description = 'Bind a role template to a user, enforcing the wildcard time-box (idempotent)';

    public function handle(Clock $clock): int
    {
        $userId = (int) $this->option('user');
        $roleCode = strtoupper(trim((string) $this->option('role')));
        $user = User::query()->whereKey($userId)->first();
        $template = RoleTemplateCatalog::find($roleCode);

        if ($user === null || $template === null) {
            $this->error('A valid --user and --role are required.');

            return self::FAILURE;
        }

        $maxDays = match ($roleCode) {
            'SUPER_ADMIN' => 30,
            'SYSTEM_ADMIN' => 366,
            default => 366,
        };

        $days = $this->option('days') !== null ? (int) $this->option('days') : $maxDays;

        if ($days < 1 || $days > $maxDays) {
            $this->error("{$roleCode} may be bound for at most {$maxDays} days.");

            return self::FAILURE;
        }

        $now = $clock->now()->utc();
        // Validity is evaluated per UTC calendar day, so persist the day
        // boundary rather than the wall-clock instant.
        $from = $now->startOfDay();
        $to = $from->addDays($days);

        try {
            $alreadyBound = DB::transaction(function () use ($user, $template, $from, $to, $clock, $now): bool {
                /** @var Role|null $role */
                $role = Role::query()->whereKey($template->code)->lockForUpdate()->first();

                if (! $role instanceof Role
                    || (string) $role->status !== 'ACTIVE'
                    || ! BindingValidity::isRoleActiveOn($role->expires_at, $now->toDateString())) {
                    throw new ValidationException(
                        ['role' => ['The role is missing, inactive, or expired.']],
                        'The role cannot be assigned.',
                        ['reason' => 'ROLE_INACTIVE'],
                    );
                }

                $effectiveTo = $to;
                if ($role->expires_at instanceof CarbonInterface) {
                    $roleExpiry = $role->expires_at->utc()->startOfDay();
                    if ($roleExpiry->lessThan($effectiveTo)) {
                        $effectiveTo = $roleExpiry;
                    }
                }
                if ($effectiveTo->lessThanOrEqualTo($from)) {
                    throw new ValidationException(
                        ['role' => ['The assignment window does not intersect the active role window.']],
                        'The role cannot be assigned.',
                        ['reason' => 'ROLE_ASSIGNMENT_WINDOW_INVALID'],
                    );
                }

                /** @var User $locked */
                $locked = User::query()->whereKey($user->id)->lockForUpdate()->firstOrFail();
                $currentVersion = (int) $locked->auth_version;

                $nextDayStart = BindingValidity::nextDayStart($now->toDateString());
                $existing = UserRole::query()
                    ->where('user_id', (int) $locked->id)
                    ->where('role_code', $template->code)
                    ->where('auth_version', $currentVersion)
                    ->where('state', 'ACTIVE')
                    ->whereNull('revoked_at')
                    ->where('valid_from', '<', $nextDayStart)
                    ->where(static fn ($query) => $query
                        ->whereNull('valid_to')
                        ->orWhere('valid_to', '>=', $nextDayStart))
                    ->exists();

                if ($existing) {
                    return true;
                }

                UserRole::query()->create([
                    'user_id' => (int) $locked->id,
                    'role_code' => $template->code,
                    'valid_from' => $from,
                    'valid_to' => $effectiveTo,
                    'granted_by' => null,
                    'reason' => 'CLI iam:bind-role',
                    'auth_version' => $currentVersion,
                    'state' => 'ACTIVE',
                    'created_at' => $clock->now(),
                ]);

                foreach ($template->grants as $grant) {
                    // COMPANY is the whole single-company instance and uses no anchor id.
                    $anchorId = null;

                    AuthorityBinding::query()->firstOrCreate([
                        'principal_id' => (int) $locked->id,
                        'capability_code' => (string) $grant->capabilityCode,
                        'anchor_type' => (string) $grant->anchorType->value,
                        'anchor_key' => 0,
                        'valid_from' => $from,
                        'auth_version' => $currentVersion,
                    ], [
                        'anchor_id' => $anchorId,
                        'field_profile' => (string) $grant->fieldProfile->value,
                        'purpose_code' => 'CLI_'.$template->code,
                        'valid_to' => $effectiveTo,
                        'source_type' => 'CLI',
                        'source_id' => null,
                        'created_at' => $clock->now(),
                    ]);
                }

                app(AuthorizationSnapshot::class)->replay($locked, 'cli.role.bound');

                return false;
            }, 3);
        } catch (ValidationException $exception) {
            $this->error($exception->getMessage());

            return self::FAILURE;
        }

        if ($alreadyBound) {
            $this->info("{$template->code} is already bound to user {$user->id}; nothing changed.");

            return self::SUCCESS;
        }

        $this->info("Bound {$template->code} to user {$user->id} for {$days} day(s).");

        return self::SUCCESS;
    }
}
