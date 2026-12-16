<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * BUG-0148 / D1 option A: old authorization generations are immutable history
 * and keep their physical ACTIVE state forever. Only the current generation
 * (user_roles.auth_version = users.auth_version) may have one effective role
 * binding per (user_id, role_code).
 *
 * This forward-only repair scans current-generation duplicates, keeps the
 * deterministic winner (earliest valid_from then lowest id), revokes every
 * other current-generation duplicate in place (no rows are deleted), and
 * records one audit event per repaired row when the audit table exists.
 * Historical generations are never modified.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('user_roles') || ! Schema::hasTable('users')) {
            return;
        }

        $duplicateGroups = DB::table('user_roles')
            ->join('users', 'users.id', '=', 'user_roles.user_id')
            ->whereColumn('user_roles.auth_version', 'users.auth_version')
            ->where('user_roles.state', 'ACTIVE')
            ->whereNull('user_roles.revoked_at')
            ->groupBy('user_roles.user_id', 'user_roles.role_code')
            ->havingRaw('COUNT(*) > 1')
            ->select('user_roles.user_id', 'user_roles.role_code')
            ->get();

        $now = now();
        $auditAvailable = Schema::hasTable('audit_events');

        foreach ($duplicateGroups as $group) {
            $rows = DB::table('user_roles')
                ->join('users', 'users.id', '=', 'user_roles.user_id')
                ->whereColumn('user_roles.auth_version', 'users.auth_version')
                ->where('user_roles.user_id', (int) $group->user_id)
                ->where('user_roles.role_code', (string) $group->role_code)
                ->where('user_roles.state', 'ACTIVE')
                ->whereNull('user_roles.revoked_at')
                ->orderBy('user_roles.valid_from')
                ->orderBy('user_roles.id')
                ->select('user_roles.*')
                ->get();

            if ($rows->count() < 2) {
                continue;
            }

            // Deterministic winner: earliest effective window, then lowest id.
            $keep = $rows->first();

            foreach ($rows->slice(1) as $row) {
                DB::table('user_roles')
                    ->where('id', (int) $row->id)
                    ->update([
                        'state' => 'REVOKED',
                        'revoked_at' => $now,
                        'revoked_by' => null,
                        'row_version' => (int) $row->row_version + 1,
                        'updated_at' => $now,
                    ]);

                if ($auditAvailable) {
                    DB::table('audit_events')->insert([
                        'actor_user_id' => null,
                        'actor_type' => 'SYSTEM',
                        'action' => 'iam.user_roles.migration_revoked_duplicate',
                        'aggregate_type' => 'user_role',
                        'aggregate_id' => (string) $row->id,
                        'before_json' => json_encode([
                            'user_id' => (int) $row->user_id,
                            'role_code' => (string) $row->role_code,
                            'auth_version' => (int) $row->auth_version,
                            'state' => 'ACTIVE',
                        ], JSON_THROW_ON_ERROR),
                        'after_json' => json_encode([
                            'user_id' => (int) $row->user_id,
                            'role_code' => (string) $row->role_code,
                            'auth_version' => (int) $row->auth_version,
                            'state' => 'REVOKED',
                        ], JSON_THROW_ON_ERROR),
                        'metadata_json' => json_encode([
                            'reason' => 'MIGRATION_CURRENT_GENERATION_DUPLICATE',
                            'kept_user_role_id' => (int) $keep->id,
                            'duplicate_user_role_id' => (int) $row->id,
                        ], JSON_THROW_ON_ERROR),
                        'occurred_at' => $now,
                    ]);
                }
            }
        }
    }

    public function down(): void
    {
        // Forward-only data repair: revoked duplicate rows are retained as
        // audit evidence and are deliberately not restored.
    }
};
