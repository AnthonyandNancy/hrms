<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Benefit enrollment revisions keep the original effective date and append a
 * new version row. The business key therefore includes version: one movement
 * may have multiple immutable revisions without rewriting prior evidence.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('benefit_enrollments', function (Blueprint $table): void {
            $table->dropUnique('benefit_enrollments_employment_id_plan_id_effective_from_unique');
        });

        Schema::table('benefit_enrollments', function (Blueprint $table): void {
            $table->unique(
                ['employment_id', 'plan_id', 'effective_from', 'version'],
                'benefit_enrollments_effective_version_unique',
            );
        });
    }

    public function down(): void
    {
        Schema::table('benefit_enrollments', function (Blueprint $table): void {
            $table->dropUnique('benefit_enrollments_effective_version_unique');
        });

        Schema::table('benefit_enrollments', function (Blueprint $table): void {
            $table->unique(
                ['employment_id', 'plan_id', 'effective_from'],
                'benefit_enrollments_employment_id_plan_id_effective_from_unique',
            );
        });
    }
};
