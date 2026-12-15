<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employment_user_links', function (Blueprint $table): void {
            $table->string('link_purpose', 32)->default('IDENTITY')->after('source_type');
        });

        DB::table('employment_user_links')
            ->update(['link_purpose' => 'IDENTITY']);

        DB::table('employment_user_links')
            ->where('source_type', 'DEMO_APPROVER_SEED')
            ->update(['link_purpose' => 'WORKFLOW_APPROVER']);
    }

    public function down(): void
    {
        // Forward-only: link purpose preserves the meaning of historical links.
    }
};
