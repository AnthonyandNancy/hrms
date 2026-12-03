<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Logical notice aggregates and immutable revision provenance.
 *
 * Existing notice IDs remain the revision IDs used by every snapshot,
 * acknowledgement, reminder and notification reference. The aggregate ID is
 * the stable logical identity across retract/republish cycles.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notice_aggregates', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('current_revision_id')->nullable()->index();
            $table->timestamp('trashed_at')->nullable()->index();
            $table->unsignedBigInteger('trashed_by')->nullable();
            $table->string('trash_reason', 500)->nullable();
            $table->string('trash_previous_status', 32)->nullable();
            $table->timestamps();
        });

        Schema::table('notices', function (Blueprint $table): void {
            $table->unsignedBigInteger('aggregate_id')->nullable()->index();
            $table->unsignedInteger('revision_no')->default(1);
            $table->unsignedBigInteger('previous_revision_id')->nullable()->index();

            $table->unique(['aggregate_id', 'revision_no'], 'notices_aggregate_revision_unique');
        });

        $now = now()->utc();
        $noticeIds = DB::table('notices')->orderBy('id')->pluck('id');

        foreach ($noticeIds as $noticeId) {
            $id = (int) $noticeId;
            DB::table('notice_aggregates')->insertOrIgnore([
                'id' => $id,
                'current_revision_id' => $id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('notices')->where('id', $id)->update([
                'aggregate_id' => $id,
                'revision_no' => 1,
            ]);
        }
    }

    public function down(): void
    {
        // Forward-only: historical revision provenance must not be erased.
    }
};
