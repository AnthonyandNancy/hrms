<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Distinguish compiled catalog nodes from administrator-created manual nodes.
 * Pre-origin API directories were created by an authenticated actor, while
 * catalog sync directories always had a null created_by value.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('iam_pages', function (Blueprint $table): void {
            $table->string('origin', 16)->default('CATALOG')->after('protected')->index('iam_pages_origin_idx');
        });

        DB::table('iam_pages')
            ->where('node_type', 'DIRECTORY')
            ->whereNotNull('created_by')
            ->update(['origin' => 'MANUAL']);
    }

    public function down(): void
    {
        Schema::table('iam_pages', function (Blueprint $table): void {
            $table->dropIndex('iam_pages_origin_idx');
            $table->dropColumn('origin');
        });
    }
};
