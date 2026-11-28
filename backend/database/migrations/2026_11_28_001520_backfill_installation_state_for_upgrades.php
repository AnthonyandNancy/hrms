<?php

declare(strict_types=1);

use App\Modules\Platform\Models\PlatformInstallationState;
use Carbon\CarbonImmutable;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * V2.3 deployments already contain identities and reference data but predate
 * the V2.4 installation marker. Without a completed marker, readiness stays
 * red forever after the code upgrade. This forward-only migration backfills
 * only existing, non-empty installations; a fresh empty database remains
 * unmarked until hrms:install completes.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('platform_installation_states') || ! Schema::hasTable('users')) {
            return;
        }

        $exists = DB::table('platform_installation_states')
            ->where('instance_key', PlatformInstallationState::INSTANCE_KEY)
            ->exists();

        if ($exists) {
            return;
        }

        $admin = DB::table('users')
            ->where('is_privileged', true)
            ->where('status', 'ACTIVE')
            ->orderBy('id')
            ->first(['id', 'username']);

        if ($admin === null) {
            return;
        }

        $now = CarbonImmutable::now('UTC');

        DB::table('platform_installation_states')->insert([
            'instance_key' => PlatformInstallationState::INSTANCE_KEY,
            'status' => PlatformInstallationState::STATUS_COMPLETED,
            'admin_username' => (string) $admin->username,
            'admin_user_id' => (int) $admin->id,
            'application_version' => (string) config('app.version', '1.0.0'),
            'catalog_hash' => null,
            'last_error' => null,
            'started_at' => $now,
            'completed_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
    }

    public function down(): void
    {
        // Forward-only.
    }
};
