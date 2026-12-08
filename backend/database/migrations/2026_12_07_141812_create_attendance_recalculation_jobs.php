<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_recalculation_jobs', function (Blueprint $table): void {
            $table->id();
            $table->string('month', 7);
            $table->date('requested_from');
            $table->date('requested_to');
            $table->date('processable_from')->nullable();
            $table->date('processable_to')->nullable();
            $table->unsignedBigInteger('employment_id')->nullable();
            $table->unsignedBigInteger('requested_by');
            $table->unsignedInteger('requested_auth_version');
            $table->string('status', 20)->default('QUEUED');
            $table->unsignedInteger('cursor_offset')->default(0);
            $table->date('cursor_date')->nullable();
            $table->unsignedBigInteger('cursor_employment_id')->default(0);
            $table->string('claim_token', 64)->nullable();
            $table->string('claim_delivery_id', 64)->nullable();
            $table->timestamp('lease_expires_at', 6)->nullable();
            $table->unsignedInteger('processed_units')->default(0);
            $table->unsignedInteger('failed_units')->default(0);
            $table->unsignedInteger('total_units')->default(0);
            $table->string('failure_reason', 1000)->nullable();
            $table->json('not_processed_json')->nullable();
            $table->timestamps(6);

            $table->index(['status', 'id'], 'attendance_recalculation_status_idx');
            $table->index(['month', 'employment_id'], 'attendance_recalculation_scope_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_recalculation_jobs');
    }
};
