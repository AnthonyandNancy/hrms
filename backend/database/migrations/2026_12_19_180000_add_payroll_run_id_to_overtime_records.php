<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('overtime_records', 'payroll_run_id')) {
            Schema::table('overtime_records', function (Blueprint $table): void {
                $table->unsignedBigInteger('payroll_run_id')->nullable()->after('case_id')->index();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasColumn('overtime_records', 'payroll_run_id')) {
            Schema::table('overtime_records', function (Blueprint $table): void {
                $table->dropColumn('payroll_run_id');
            });
        }
    }
};
