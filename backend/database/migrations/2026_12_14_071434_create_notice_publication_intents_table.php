<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notice_publication_intents', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('notice_id');
            $table->unsignedInteger('revision_no');
            $table->unsignedBigInteger('initiator_user_id');
            $table->unsignedBigInteger('initiator_auth_version');
            $table->timestamp('authorized_at');
            $table->timestamp('planned_publish_at');
            $table->timestamp('authorization_valid_until')->nullable();
            $table->json('authorization_evidence_json');
            $table->string('status', 24)->default('SCHEDULED');
            $table->timestamp('cancelled_at')->nullable();
            $table->unsignedBigInteger('cancelled_by')->nullable();
            $table->string('cancellation_reason', 500)->nullable();
            $table->timestamp('executed_at')->nullable();
            $table->unsignedInteger('attempts')->default(0);
            $table->text('last_error')->nullable();
            $table->timestamps();

            $table->unique(['notice_id', 'revision_no'], 'notice_publication_notice_revision_unique');
            $table->index(['status', 'planned_publish_at'], 'notice_publication_due_idx');
        });
    }

    public function down(): void
    {
        // Forward-only: never erase publication authorization evidence.
    }
};
