<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Distinguish compiled catalog nodes from administrator-created manual nodes.
 * Existing rows are catalog-owned because every pre-V2.7 PageAdmin directory
 * was produced by iam:sync-catalog.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('iam_pages', function (Blueprint $table): void {
            $table->string('origin', 16)->default('CATALOG')->after('protected')->index('iam_pages_origin_idx');
        });
    }

    public function down(): void
    {
        Schema::table('iam_pages', function (Blueprint $table): void {
            $table->dropIndex('iam_pages_origin_idx');
            $table->dropColumn('origin');
        });
    }
};
