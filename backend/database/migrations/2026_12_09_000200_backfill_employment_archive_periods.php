<?php

declare(strict_types=1);

use Carbon\CarbonImmutable;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $timezone = (string) (DB::table('company_profile')->value('timezone') ?? 'Asia/Shanghai');

        DB::table('employments')
            ->whereNotNull('archived_at')
            ->orderBy('id')
            ->chunkById(200, function ($rows) use ($timezone): void {
                foreach ($rows as $row) {
                    $archivedAt = CarbonImmutable::parse((string) $row->archived_at, 'UTC');

                    DB::table('employment_archive_periods')->insertOrIgnore([
                        'employment_id' => (int) $row->id,
                        'archived_from' => $archivedAt->setTimezone($timezone)->format('Y-m-d'),
                        'archived_to' => null,
                        'archived_by' => (int) ($row->archived_by ?? 0),
                        'archive_reason' => (string) ($row->archive_reason ?? 'Backfilled from employments.archived_at'),
                        'recorded_at' => $archivedAt->format('Y-m-d H:i:s'),
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            });
    }

    public function down(): void
    {
        // Forward-only data migration: the table is dropped by the create migration.
    }
};
