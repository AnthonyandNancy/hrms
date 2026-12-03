<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * An open-ended authority binding is expressed as valid_to = NULL. The runtime
 * already reads NULL as unbounded, but storage still required a timestamp, so
 * the materialized ROLE rows used a 2038 sentinel instead. Making the column
 * nullable removes the second, conflicting representation of "no end date".
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->timestamp('valid_to')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Narrowing the column cannot keep NULL, so pin it to the same finite
        // sentinel the previous schema implied before tightening it again.
        DB::table('authority_bindings')
            ->whereNull('valid_to')
            ->update(['valid_to' => '2038-01-19 03:14:06']);

        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->timestamp('valid_to')->nullable(false)->change();
        });
    }
};
