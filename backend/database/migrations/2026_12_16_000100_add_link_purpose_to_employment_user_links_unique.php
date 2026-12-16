<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employment_user_links', function (Blueprint $table): void {
            $table->dropUnique('employment_user_links_user_id_employment_id_valid_from_unique');
            $table->unique(
                ['user_id', 'employment_id', 'valid_from', 'link_purpose'],
                'employment_user_links_purpose_unique',
            );
        });
    }

    public function down(): void
    {
        // Forward-only: the purpose-aware key preserves both historical
        // WORKFLOW_APPROVER evidence and later IDENTITY links for the same
        // user/employment/valid_from tuple.
    }
};
