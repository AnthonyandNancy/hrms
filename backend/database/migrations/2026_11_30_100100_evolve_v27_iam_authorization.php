<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * V2.7 IAM authorization evolution.
 *
 * Existing rows and history are preserved while grants become anchor-key
 * specific, user-role bindings gain stable identities and source bindings gain
 * an independent traceability key.
 *
 * Run this migration in maintenance/offline mode. MySQL auto-commits DDL, so
 * while user_roles.binding_key is added nullable and then made non-null, a
 * writer that bypasses the UserRole model could insert NULL. All current
 * Eloquent writers generate the key in UserRole's creating hook.
 */
return new class extends Migration
{
    public function up(): void
    {
        /*
         * Compute the post-upgrade uniqueness keys before the first DDL. MySQL
         * cannot roll DDL back, so a late duplicate failure would leave a
         * partially upgraded schema.
         */
        $duplicateRoleGrants = $this->duplicateFutureRoleGrantKeys();
        $duplicateAuthorityBindings = $this->duplicateFutureAuthorityBindingKeys();
        $conflicts = [
            ...array_map(
                static fn (string $key): string => 'role_capabilities:'.$key,
                $duplicateRoleGrants,
            ),
            ...array_map(
                static fn (string $key): string => 'authority_bindings:'.$key,
                $duplicateAuthorityBindings,
            ),
        ];
        if ($conflicts !== []) {
            throw new RuntimeException(
                'Cannot add the V2.7 uniqueness keys because future keys would duplicate: '.implode('; ', $conflicts),
            );
        }

        Schema::table('capabilities', function (Blueprint $table): void {
            $table->string('name_zh', 160)->nullable();
            $table->string('module_code', 64)->nullable()->index();
            $table->text('description_zh')->nullable();
            $table->string('state', 16)->default('ACTIVE');
            $table->boolean('protected')->default(false);
            $table->unsignedInteger('version')->default(1);
            $table->string('registry_ref', 160)->nullable();
        });

        Schema::table('roles', function (Blueprint $table): void {
            $table->string('kind', 16)->default('NORMAL');
            $table->string('status', 16)->default('ACTIVE');
        });

        DB::table('roles')
            ->where('code', 'SUPER_ADMIN')
            ->update(['kind' => 'PROTECTED', 'status' => 'ACTIVE']);
        DB::table('roles')
            ->where('code', '!=', 'SUPER_ADMIN')
            ->update(['kind' => 'NORMAL', 'status' => 'ACTIVE']);

        Schema::table('roles', function (Blueprint $table): void {
            $table->dropColumn('is_template');
        });

        Schema::table('users', function (Blueprint $table): void {
            $table->string('display_name', 120)->nullable();
            $table->unsignedInteger('row_version')->default(1);
        });

        Schema::table('role_capabilities', function (Blueprint $table): void {
            $table->string('anchor_mode', 16)->default('FIXED');
            $table->string('anchor_key', 120)->default('0');
        });

        // Null anchors are the canonical zero key. Non-null anchors use the
        // actual id as text so MySQL and SQLite persist the same invariant.
        DB::table('role_capabilities')
            ->whereNotNull('anchor_id')
            ->update(['anchor_key' => DB::raw('CAST(anchor_id AS CHAR)')]);
        DB::table('role_capabilities')
            ->whereNull('anchor_id')
            ->update(['anchor_key' => '0']);

        Schema::table('role_capabilities', function (Blueprint $table): void {
            $table->dropUnique('role_capability_anchor_unique');
            $table->unique(
                ['role_code', 'capability_code', 'anchor_type', 'anchor_mode', 'anchor_key'],
                'role_capability_grant_unique',
            );
        });

        Schema::table('user_roles', function (Blueprint $table): void {
            $table->string('binding_key', 26)->nullable();
            $table->string('state', 16)->default('ACTIVE');
            $table->unsignedInteger('row_version')->default(1);
            $table->timestamp('revoked_at')->nullable();
            $table->unsignedBigInteger('revoked_by')->nullable();
            $table->timestamp('updated_at')->nullable();
        });

        $usedBindingKeys = [];
        foreach (DB::table('user_roles')->orderBy('id')->pluck('id') as $id) {
            do {
                $bindingKey = (string) Str::ulid();
            } while (isset($usedBindingKeys[$bindingKey]));

            $usedBindingKeys[$bindingKey] = true;
            DB::table('user_roles')->where('id', (int) $id)->update(['binding_key' => $bindingKey]);
        }

        Schema::table('user_roles', function (Blueprint $table): void {
            $table->string('binding_key', 26)->nullable(false)->change();
            $table->timestamp('valid_to')->nullable()->change();
            $table->index(['binding_key', 'auth_version'], 'user_roles_binding_version_idx');
            $table->index(['user_id', 'state', 'auth_version'], 'user_roles_user_state_version_idx');
        });

        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->string('source_binding_key', 26)->default('');
        });

        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->dropUnique('authority_binding_version_unique');
            $table->unique(
                ['principal_id', 'capability_code', 'anchor_type', 'anchor_key', 'valid_from', 'auth_version', 'source_binding_key'],
                'authority_binding_source_unique',
            );
            $table->index(['source_binding_key', 'auth_version'], 'authority_binding_source_idx');
        });
    }

    public function down(): void
    {
        // Validate every narrowing key before the first DDL statement. MySQL
        // autocommits DDL, so a late integrity failure would otherwise leave a
        // partially rolled-back schema.
        $duplicateRoleGrants = $this->duplicateKeys(
            'role_capabilities',
            ['role_code', 'capability_code', 'anchor_type'],
        );
        $duplicateAuthorityBindings = $this->duplicateKeys(
            'authority_bindings',
            ['principal_id', 'capability_code', 'anchor_type', 'anchor_key', 'valid_from', 'auth_version'],
        );

        $conflicts = [
            ...array_map(
                static fn (string $key): string => 'role_capabilities:'.$key,
                $duplicateRoleGrants,
            ),
            ...array_map(
                static fn (string $key): string => 'authority_bindings:'.$key,
                $duplicateAuthorityBindings,
            ),
        ];
        if ($conflicts !== []) {
            throw new RuntimeException(
                'Cannot preserve every V2.7 row because the legacy keys would duplicate: '.implode('; ', $conflicts),
            );
        }

        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->dropIndex('authority_binding_source_idx');
            $table->dropUnique('authority_binding_source_unique');
            $table->unique(
                ['principal_id', 'capability_code', 'anchor_type', 'anchor_key', 'valid_from', 'auth_version'],
                'authority_binding_version_unique',
            );
            $table->dropColumn('source_binding_key');
        });

        DB::table('user_roles')
            ->whereNull('valid_to')
            ->update(['valid_to' => '2038-01-19 03:14:06']);

        Schema::table('user_roles', function (Blueprint $table): void {
            $table->dropIndex('user_roles_binding_version_idx');
            $table->dropIndex('user_roles_user_state_version_idx');
            $table->dropColumn([
                'binding_key',
                'state',
                'row_version',
                'revoked_at',
                'revoked_by',
                'updated_at',
            ]);
            $table->timestamp('valid_to')->nullable(false)->change();
        });

        Schema::table('role_capabilities', function (Blueprint $table): void {
            $table->dropUnique('role_capability_grant_unique');
            $table->unique(
                ['role_code', 'capability_code', 'anchor_type'],
                'role_capability_anchor_unique',
            );
            $table->dropColumn(['anchor_mode', 'anchor_key']);
        });

        Schema::table('users', function (Blueprint $table): void {
            $table->dropColumn(['display_name', 'row_version']);
        });

        Schema::table('roles', function (Blueprint $table): void {
            $table->boolean('is_template')->default(false);
        });
        DB::table('roles')
            ->where('kind', 'PROTECTED')
            ->update(['is_template' => true]);

        Schema::table('roles', function (Blueprint $table): void {
            $table->dropColumn(['kind', 'status']);
        });

        Schema::table('capabilities', function (Blueprint $table): void {
            $table->dropIndex(['module_code']);
            $table->dropColumn([
                'name_zh',
                'module_code',
                'description_zh',
                'state',
                'protected',
                'version',
                'registry_ref',
            ]);
        });
    }

    /**
     * @return list<string>
     */
    private function duplicateFutureRoleGrantKeys(): array
    {
        $seen = [];
        $duplicates = [];

        foreach (DB::table('role_capabilities')
            ->select(['role_code', 'capability_code', 'anchor_type', 'anchor_id'])
            ->orderBy('id')
            ->cursor() as $row) {
            $anchorKey = $row->anchor_id === null ? '0' : (string) $row->anchor_id;
            $parts = [
                (string) $row->role_code,
                (string) $row->capability_code,
                (string) $row->anchor_type,
                'FIXED',
                $anchorKey,
            ];
            $signature = implode("\0", $parts);

            if (isset($seen[$signature])) {
                $duplicates[$signature] = sprintf(
                    'role_code=%s,capability_code=%s,anchor_type=%s,anchor_mode=FIXED,anchor_key=%s',
                    $parts[0],
                    $parts[1],
                    $parts[2],
                    $parts[4],
                );

                if (count($duplicates) >= 10) {
                    break;
                }

                continue;
            }

            $seen[$signature] = true;
        }

        return array_values($duplicates);
    }

    /**
     * @return list<string>
     */
    private function duplicateFutureAuthorityBindingKeys(): array
    {
        $seen = [];
        $duplicates = [];

        foreach (DB::table('authority_bindings')
            ->select(['principal_id', 'capability_code', 'anchor_type', 'anchor_key', 'valid_from', 'auth_version'])
            ->orderBy('id')
            ->cursor() as $row) {
            $parts = [
                (string) $row->principal_id,
                (string) $row->capability_code,
                (string) $row->anchor_type,
                (string) ($row->anchor_key ?? 0),
                (string) $row->valid_from,
                (string) $row->auth_version,
                '',
            ];
            $signature = implode("\0", $parts);

            if (isset($seen[$signature])) {
                $duplicates[$signature] = sprintf(
                    'principal_id=%s,capability_code=%s,anchor_type=%s,anchor_key=%s,valid_from=%s,auth_version=%s,source_binding_key=',
                    $parts[0],
                    $parts[1],
                    $parts[2],
                    $parts[3],
                    $parts[4],
                    $parts[5],
                );

                if (count($duplicates) >= 10) {
                    break;
                }

                continue;
            }

            $seen[$signature] = true;
        }

        return array_values($duplicates);
    }

    /**
     * @param  list<string>  $columns
     * @return list<string>
     */
    private function duplicateKeys(string $table, array $columns): array
    {
        return DB::table($table)
            ->select($columns)
            ->groupBy($columns)
            ->havingRaw('COUNT(*) > 1')
            ->limit(10)
            ->get()
            ->map(static function (object $row) use ($columns): string {
                $values = [];
                foreach ($columns as $column) {
                    $values[] = $column.'='.(string) ($row->{$column} ?? 'NULL');
                }

                return implode(',', $values);
            })
            ->all();
    }
};
