<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notices', function (Blueprint $table): void {
            $table->timestamp('planned_publish_at')->nullable();
        });
    }

    public function down(): void
    {
        // Forward-only: never erase explicit publication provenance.
    }
};
