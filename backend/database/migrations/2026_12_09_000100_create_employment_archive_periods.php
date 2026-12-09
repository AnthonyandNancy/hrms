<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employment_archive_periods', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('employment_id');
            $table->date('archived_from');
            $table->date('archived_to')->nullable();
            $table->unsignedBigInteger('archived_by');
            $table->unsignedBigInteger('restored_by')->nullable();
            $table->string('archive_reason', 500);
            $table->string('restore_reason', 500)->nullable();
            $table->timestamp('recorded_at', 6);
            $table->timestamps(6);

            $table->unique(['employment_id', 'archived_from'], 'employment_archive_period_unique_idx');
            $table->index(['employment_id', 'archived_from', 'archived_to'], 'employment_archive_period_scope_idx');
            $table->index(['archived_to', 'employment_id'], 'employment_archive_period_open_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employment_archive_periods');
    }
};
