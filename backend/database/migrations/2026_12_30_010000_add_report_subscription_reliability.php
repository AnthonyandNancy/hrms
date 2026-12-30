<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('report_subscriptions', function (Blueprint $table): void {
            $table->date('anchor_local_date')->nullable()->after('next_run_at');
            $table->time('anchor_local_time')->nullable()->after('anchor_local_date');
            $table->unsignedInteger('schedule_revision')->default(1)->after('anchor_local_time');
            $table->unsignedInteger('config_revision')->default(1)->after('schedule_revision');
            $table->string('schedule_timezone', 64)->nullable()->after('config_revision');
        });

        Schema::table('report_subscription_executions', function (Blueprint $table): void {
            $table->string('period_key', 40)->nullable()->after('scheduled_for');
            $table->unsignedInteger('schedule_revision')->default(1)->after('period_key');
            $table->unsignedInteger('config_revision')->nullable()->after('schedule_revision');
            $table->date('planned_business_date')->nullable()->after('as_of');
            $table->string('schedule_timezone', 64)->nullable()->after('planned_business_date');
            $table->dateTime('next_attempt_at', 6)->nullable()->after('attempts');
            $table->string('failure_class', 24)->nullable()->after('failure_reason');
            $table->string('result_kind', 16)->nullable()->after('failure_class');
            $table->string('notification_state', 24)->default('PENDING')->after('notification_id');
            $table->unsignedInteger('notification_attempts')->default(0)->after('notification_state');
            $table->dateTime('notification_next_attempt_at', 6)->nullable()->after('notification_attempts');

            $table->index(
                ['subscription_id', 'schedule_revision', 'period_key'],
                'report_sub_schedule_period_idx',
            );
            $table->index(
                ['status', 'next_attempt_at'],
                'report_sub_retry_due_idx',
            );
            $table->index(
                ['notification_state', 'notification_next_attempt_at'],
                'report_sub_notification_due_idx',
            );
        });

        Schema::create('report_subscription_attempts', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('execution_id')->index();
            $table->unsignedInteger('attempt_no');
            $table->string('trigger', 24);
            $table->unsignedInteger('config_revision');
            $table->unsignedBigInteger('recipient_user_id');
            $table->string('definition_code', 80);
            $table->unsignedInteger('definition_version')->nullable();
            $table->date('as_of');
            $table->json('filters_json');
            $table->string('status', 24)->default('RUNNING');
            $table->unsignedBigInteger('report_run_id')->nullable();
            $table->string('failure_class', 24)->nullable();
            $table->string('failure_reason', 500)->nullable();
            $table->string('worker_token', 64)->nullable();
            $table->dateTime('lease_expires_at', 6)->nullable();
            $table->dateTime('started_at', 6);
            $table->dateTime('completed_at', 6)->nullable();
            $table->timestamps(6);

            $table->unique(['execution_id', 'attempt_no'], 'report_sub_attempt_number_unique');
            $table->index(['status', 'lease_expires_at'], 'report_sub_attempt_lease_idx');
        });

        Schema::create('report_subscription_skips', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('subscription_id')->index();
            $table->unsignedInteger('schedule_revision');
            $table->dateTime('skipped_from', 6);
            $table->dateTime('skipped_until', 6);
            $table->unsignedInteger('occurrences');
            $table->string('reason', 40);
            $table->dateTime('observed_at', 6);
            $table->timestamps(6);

            $table->index(
                ['subscription_id', 'schedule_revision', 'skipped_from'],
                'report_sub_skip_subscription_idx',
            );
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_subscription_skips');
        Schema::dropIfExists('report_subscription_attempts');

        Schema::table('report_subscription_executions', function (Blueprint $table): void {
            $table->dropIndex('report_sub_schedule_period_idx');
            $table->dropIndex('report_sub_retry_due_idx');
            $table->dropIndex('report_sub_notification_due_idx');
            $table->dropColumn([
                'period_key',
                'schedule_revision',
                'config_revision',
                'planned_business_date',
                'schedule_timezone',
                'next_attempt_at',
                'failure_class',
                'result_kind',
                'notification_state',
                'notification_attempts',
                'notification_next_attempt_at',
            ]);
        });

        Schema::table('report_subscriptions', function (Blueprint $table): void {
            $table->dropColumn([
                'anchor_local_date',
                'anchor_local_time',
                'schedule_revision',
                'config_revision',
                'schedule_timezone',
            ]);
        });
    }
};
