<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('iam_catalog_publication_guard', function (Blueprint $table): void {
            $table->unsignedTinyInteger('id')->primary();
        });

        DB::table('iam_catalog_publication_guard')->insert(['id' => 1]);
    }

    public function down(): void
    {
        Schema::dropIfExists('iam_catalog_publication_guard');
    }
};
