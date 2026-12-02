<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Additive DATE shadow columns only. Existing TIMESTAMP sources remain
     * untouched and authoritative until a separately approved cutover.
     */
    public function up(): void
    {
        Schema::table('user_roles', function (Blueprint $table): void {
            $table->date('valid_from_date')->nullable();
            $table->date('valid_to_date')->nullable();
        });

        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->date('valid_from_date')->nullable();
            $table->date('valid_to_date')->nullable();
        });

        Schema::table('roles', function (Blueprint $table): void {
            $table->date('expires_at_date')->nullable();
        });
    }

    /**
     * Forward-only data contract. A down migration cannot safely infer whether
     * shadow values were reviewed, so it intentionally drops nothing.
     */
    public function down(): void {}
};
