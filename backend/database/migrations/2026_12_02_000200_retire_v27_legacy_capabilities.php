<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Forward-only retirement of broad V1.1 capabilities whose duties are now
 * expressed by narrower, page-owned capabilities. Existing role definitions
 * receive the replacement grants before the broad grants are removed.
 */
return new class extends Migration
{
    /** @var array<string, list<string>> */
    private const REPLACEMENTS = [
        'notification.manage' => [
            'notification.template.manage',
            'notification.delivery.manage',
        ],
        'reporting.report.create' => [
            'reporting.definition.manage',
        ],
        'time.travel.manage' => [
            'time.travel.request',
            'time.travel.approve',
        ],
    ];

    public function up(): void
    {
        if (! DB::getSchemaBuilder()->hasTable('role_capabilities')) {
            return;
        }

        foreach (self::REPLACEMENTS as $retired => $replacements) {
            $grants = DB::table('role_capabilities')
                ->where('capability_code', $retired)
                ->orderBy('id')
                ->get();

            foreach ($grants as $grant) {
                $row = (array) $grant;
                foreach ($replacements as $replacement) {
                    DB::table('role_capabilities')->updateOrInsert(
                        [
                            'role_code' => (string) $row['role_code'],
                            'capability_code' => $replacement,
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

            DB::table('role_capabilities')->where('capability_code', $retired)->delete();
        }
    }

    public function down(): void
    {
        // Retired broad capabilities are not restored by rollback.
    }
};
