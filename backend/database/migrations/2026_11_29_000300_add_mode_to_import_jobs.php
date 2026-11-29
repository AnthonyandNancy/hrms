<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('import_jobs', function (Blueprint $table): void {
            $table->string('mode', 16)->default('create')->after('type');
            $table->index(['mode', 'status'], 'import_jobs_mode_status_idx');
        });
    }

    public function down(): void
    {
        Schema::table('import_jobs', function (Blueprint $table): void {
            $table->dropIndex('import_jobs_mode_status_idx');
            $table->dropColumn('mode');
        });
    }
};
