<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('payroll_export_artifacts', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('run_id')->index();
            $table->string('type', 8);
            $table->char('csv_sha256', 64);
            $table->unsignedBigInteger('generated_by');
            $table->dateTime('generated_at', 6);
            $table->string('format_version', 32);
            $table->string('currency', 3);
            $table->boolean('legal_hold')->default(false);

            $table->unique(['run_id', 'type', 'csv_sha256'], 'payroll_export_artifact_identity_unique');
            $table->index(['generated_at'], 'payroll_export_artifact_retention_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('payroll_export_artifacts');
    }
};
