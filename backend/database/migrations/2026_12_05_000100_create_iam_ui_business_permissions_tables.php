<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('iam_ui_permissions', function (Blueprint $table): void {
            $table->id();
            $table->string('permission_key', 120);
            $table->string('operation_key', 64);
            $table->string('page_code', 160);
            $table->string('kind', 16);
            $table->string('label_zh', 160);
            $table->string('operation_label_zh', 160);
            $table->string('responsibility_zh', 255);
            $table->integer('sort_order')->default(0);
            $table->string('state', 16)->default('ACTIVE');
            $table->unsignedBigInteger('catalog_version')->default(0);
            $table->string('source_hash', 64);
            $table->timestamps();

            $table->unique(['permission_key', 'operation_key'], 'iam_ui_permission_definition_unique');
            $table->index(['page_code', 'sort_order'], 'iam_ui_permissions_page_sort_idx');
            $table->index(['state', 'catalog_version'], 'iam_ui_permissions_state_version_idx');
            $table->foreign('page_code', 'iam_ui_permissions_page_foreign')
                ->references('page_code')
                ->on('iam_pages');
        });

        Schema::create('role_ui_permissions', function (Blueprint $table): void {
            $table->id();
            $table->string('role_code', 120);
            $table->string('permission_key', 120);
            $table->string('operation_key', 64);
            $table->timestamp('created_at')->nullable();

            $table->unique(['role_code', 'permission_key', 'operation_key'], 'role_ui_permission_unique');
            $table->index(['permission_key', 'operation_key'], 'role_ui_permissions_definition_idx');
            $table->foreign('role_code', 'role_ui_permissions_role_foreign')
                ->references('code')
                ->on('roles')
                ->cascadeOnDelete();
            $table->foreign(['permission_key', 'operation_key'], 'role_ui_permissions_definition_foreign')
                ->references(['permission_key', 'operation_key'])
                ->on('iam_ui_permissions')
                ->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('role_ui_permissions');
        Schema::dropIfExists('iam_ui_permissions');
    }
};
