<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Forward-only compatibility bridge for the V2.7 granular IAM capabilities.
 *
 * Existing roles that still hold a coarse management grant receive the
 * equivalent fine-grained grants before the new route/action contracts begin
 * requiring them. Legacy grants are intentionally retained so historical
 * evidence and older projections remain readable.
 */
return new class extends Migration
{
    /** @var array<string, list<string>> */
    private const BRIDGES = [
        'iam.role.manage' => [
            'iam.role.read',
            'iam.role.create',
            'iam.role.update',
            'iam.role.delete',
            'iam.role.copy',
            'iam.role.authorize',
            'iam.role.assign-users',
        ],
        'iam.user.manage' => [
            'iam.user.create',
            'iam.user.update',
            'iam.user.disable',
            'iam.user.reset-password',
            'iam.user.assign-roles',
            'iam.user.revoke-session',
        ],
    ];

    public function up(): void
    {
        if (! DB::getSchemaBuilder()->hasTable('role_capabilities')) {
            return;
        }

        foreach (self::BRIDGES as $coarse => $granularCodes) {
            $grants = DB::table('role_capabilities')
                ->where('capability_code', $coarse)
                ->orderBy('id')
                ->get();

            foreach ($grants as $grant) {
                $row = (array) $grant;
                foreach ($granularCodes as $granularCode) {
                    DB::table('role_capabilities')->updateOrInsert(
                        [
                            'role_code' => (string) $row['role_code'],
                            'capability_code' => $granularCode,
                            'anchor_type' => (string) $row['anchor_type'],
                            'anchor_mode' => (string) ($row['anchor_mode'] ?? 'FIXED'),
                            'anchor_key' => (string) ($row['anchor_key'] ?? '0'),
                        ],
                        [
                            'anchor_id' => $row['anchor_id'] ?? null,
                            'field_profile' => (string) $row['field_profile'],
                            'created_at' => $row['created_at'] ?? now(),
                            'updated_at' => $row['updated_at'] ?? now(),
                        ],
                    );
                }
            }
        }
    }

    public function down(): void
    {
        // Historical compatibility grants are never deleted by a rollback.
    }
};
