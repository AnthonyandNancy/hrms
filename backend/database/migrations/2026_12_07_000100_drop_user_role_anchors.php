<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Role scope belongs to the role definition, not to a user-role instance.
 * The binding-level anchor table was never populated in production and is the
 * second authoring path this migration removes for good.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('user_role_anchors');
    }

    public function down(): void
    {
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
};
