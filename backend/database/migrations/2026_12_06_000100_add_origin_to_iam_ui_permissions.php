<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('iam_ui_permissions', function (Blueprint $table): void {
            $table->string('origin', 16)->default('COMPILED')->after('page_code')->index();
            $table->string('source_hash', 64)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('iam_ui_permissions', function (Blueprint $table): void {
            $table->dropIndex(['origin']);
            $table->dropColumn('origin');
            $table->string('source_hash', 64)->nullable(false)->change();
        });
    }
};
