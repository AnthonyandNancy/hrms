<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('report_subscription_executions')) {
            return;
        }

        Schema::create('report_subscription_executions', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('subscription_id')->index();
            $table->dateTime('scheduled_for', 6);
            $table->unsignedBigInteger('recipient_user_id');
            $table->string('definition_code', 80);
            $table->date('as_of');
            $table->json('filters_json');
            $table->string('status', 24)->default('QUEUED');
            $table->unsignedBigInteger('report_run_id')->nullable();
            $table->unsignedInteger('attempts')->default(0);
            $table->string('worker_token', 64)->nullable();
            $table->dateTime('lease_expires_at', 6)->nullable();
            $table->unsignedBigInteger('notification_id')->nullable();
            $table->string('failure_reason', 255)->nullable();
            $table->dateTime('started_at', 6)->nullable();
            $table->dateTime('completed_at', 6)->nullable();
            $table->timestamps(6);

            $table->unique(['subscription_id', 'scheduled_for'], 'report_sub_exec_occurrence_unique');
            $table->index(['status', 'lease_expires_at'], 'report_sub_exec_lease_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_subscription_executions');
    }
};
