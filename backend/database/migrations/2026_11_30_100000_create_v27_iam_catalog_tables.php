<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * V2.7 IAM page/action catalog and user-role anchor storage.
 *
 * These are new, IAM-owned read models. Component keys and capability codes are
 * references to the compiled catalog; no executable code is stored here.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('iam_pages', function (Blueprint $table): void {
            $table->id();
            $table->string('page_code', 160)->unique();
            $table->string('node_type', 16);
            $table->unsignedBigInteger('parent_id')->nullable()->index();
            $table->string('route_key', 160)->nullable();
            $table->string('component_key', 160)->nullable();
            $table->string('name_zh', 160);
            $table->string('icon_key', 64)->nullable();
            $table->integer('sort_order')->default(0);
            $table->boolean('menu_visible')->default(true);
            $table->string('state', 16)->default('DRAFT');
            $table->string('required_read_code', 120)->nullable();
            $table->string('detail_of', 160)->nullable()->index();
            $table->boolean('protected')->default(false);
            $table->unsignedInteger('version')->default(1);
            $table->unsignedBigInteger('created_by')->nullable();
            $table->unsignedBigInteger('updated_by')->nullable();
            $table->timestamps();

            $table->index(['node_type', 'state'], 'iam_pages_node_state_idx');
            $table->index(['parent_id', 'sort_order'], 'iam_pages_parent_sort_idx');
        });

        Schema::create('iam_catalog_revisions', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('version')->unique();
            $table->string('registry_digest', 64);
            $table->string('status', 16);
            $table->unsignedBigInteger('actor_user_id')->nullable();
            $table->json('diff_json');
            $table->string('reason', 255);
            $table->timestamp('published_at')->nullable();
            $table->timestamps();
        });

        Schema::create('iam_page_actions', function (Blueprint $table): void {
            $table->id();
            $table->string('page_code', 160);
            $table->string('action_key', 120);
            $table->string('capability_code', 120);
            $table->string('label_zh', 160);
            $table->integer('sort_order')->default(0);
            $table->string('state', 16)->default('ACTIVE');
            $table->string('registry_ref', 160);
            $table->unsignedInteger('version')->default(1);
            $table->timestamps();

            $table->unique(['page_code', 'action_key'], 'iam_page_action_unique');
            $table->foreign('page_code', 'iam_page_actions_page_foreign')
                ->references('page_code')
                ->on('iam_pages');
            $table->foreign('capability_code', 'iam_page_actions_capability_foreign')
                ->references('code')
                ->on('capabilities');
        });

        Schema::create('user_role_anchors', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('user_role_id');
            $table->string('parameter_key', 64);
            $table->string('anchor_type', 24);
            $table->unsignedBigInteger('anchor_id')->nullable();
            $table->string('anchor_key', 120)->default('0');
            $table->timestamps();

            $table->unique(['user_role_id', 'parameter_key'], 'user_role_anchor_parameter_unique');
            $table->foreign('user_role_id', 'user_role_anchors_user_role_foreign')
                ->references('id')
                ->on('user_roles')
                ->cascadeOnDelete();
            $table->index(['anchor_type', 'anchor_id'], 'user_role_anchors_anchor_idx');
        });
    }

    public function down(): void
    {
        // Drop child tables before their referenced parents.
        Schema::dropIfExists('iam_page_actions');
        Schema::dropIfExists('user_role_anchors');
        Schema::dropIfExists('iam_catalog_revisions');
        Schema::dropIfExists('iam_pages');
    }
};
