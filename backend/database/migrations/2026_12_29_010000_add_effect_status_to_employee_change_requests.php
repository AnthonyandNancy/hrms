<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_change_requests', function (Blueprint $table): void {
            $table->string('effect_status', 24)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('employee_change_requests', function (Blueprint $table): void {
            $table->dropColumn('effect_status');
        });
    }
};
