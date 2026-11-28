<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('import_jobs', function (Blueprint $table): void {
            $table->id();
            $table->string('type', 64)->index();
            $table->string('schema_version', 32);
            $table->string('format', 16);
            $table->string('status', 24)->default('UPLOADED')->index();
            $table->string('original_name', 255);
            $table->unsignedBigInteger('file_object_id')->nullable()->index();
            $table->char('file_hash', 64);
            $table->unsignedBigInteger('file_size');
            $table->unsignedInteger('total_rows')->default(0);
            $table->unsignedInteger('valid_rows')->default(0);
            $table->unsignedInteger('invalid_rows')->default(0);
            $table->unsignedInteger('committed_rows')->default(0);
            $table->unsignedInteger('failed_rows')->default(0);
            $table->char('preview_hash', 64)->nullable();
            $table->json('preview_json')->nullable();
            $table->unsignedBigInteger('uploaded_by');
            $table->unsignedBigInteger('validated_by')->nullable();
            $table->unsignedBigInteger('committed_by')->nullable();
            $table->dateTime('validated_at', 6)->nullable();
            $table->dateTime('committed_at', 6)->nullable();
            $table->dateTime('expires_at', 6)->nullable();
            $table->timestamps(6);

            $table->index(['type', 'status', 'id'], 'import_jobs_type_status_idx');
        });

        Schema::create('import_rows', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('job_id')->index();
            $table->unsignedInteger('source_row');
            $table->string('external_key', 191)->nullable();
            $table->json('raw_json');
            $table->json('normalized_json')->nullable();
            $table->json('preview_json')->nullable();
            $table->string('validation_status', 24)->default('PENDING');
            $table->string('action', 24)->nullable();
            $table->string('error_code', 64)->nullable();
            $table->string('error_field', 64)->nullable();
            $table->text('error_message')->nullable();
            $table->string('entity_type', 64)->nullable();
            $table->unsignedBigInteger('entity_id')->nullable();
            $table->string('result_status', 24)->nullable();
            $table->boolean('retryable')->default(false);
            $table->timestamps(6);

            $table->unique(['job_id', 'source_row'], 'import_rows_job_source_unique');
            $table->index(['job_id', 'validation_status'], 'import_rows_job_validation_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('import_rows');
        Schema::dropIfExists('import_jobs');
    }
};
