<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('recruitment_requisitions', function (Blueprint $table): void {
            $table->unsignedBigInteger('owner_employment_id')->nullable()->after('org_unit_id')->index('recruitment_requisitions_owner_employment_idx');
            $table->foreign('owner_employment_id', 'recruitment_requisitions_owner_employment_fk')
                ->references('id')
                ->on('employments')
                ->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('recruitment_requisitions', function (Blueprint $table): void {
            $table->dropForeign('recruitment_requisitions_owner_employment_fk');
            $table->dropIndex('recruitment_requisitions_owner_employment_idx');
            $table->dropColumn('owner_employment_id');
        });
    }
};
