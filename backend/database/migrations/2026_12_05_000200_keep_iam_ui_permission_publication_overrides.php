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
            $table->boolean('configured')->default(true)->after('source_hash');
            $table->boolean('source_present')->default(true)->after('configured');
            $table->string('label_zh_override', 160)->nullable()->after('configured');
            $table->string('operation_label_zh_override', 160)->nullable()->after('label_zh_override');
            $table->string('responsibility_zh_override', 255)->nullable()->after('operation_label_zh_override');
            $table->integer('sort_order_override')->nullable()->after('responsibility_zh_override');
        });
    }

    public function down(): void
    {
        Schema::table('iam_ui_permissions', function (Blueprint $table): void {
            $table->dropColumn([
                'configured',
                'source_present',
                'label_zh_override',
                'operation_label_zh_override',
                'responsibility_zh_override',
                'sort_order_override',
            ]);
        });
    }
};
