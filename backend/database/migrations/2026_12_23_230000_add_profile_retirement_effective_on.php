<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** @var list<string> */
    private const TABLES = [
        'employee_educations',
        'employee_experiences',
        'employee_contacts',
        'employee_certificates',
    ];

    public function up(): void
    {
        foreach (self::TABLES as $table) {
            if (! Schema::hasColumn($table, 'retirement_effective_on')) {
                Schema::table($table, function (Blueprint $blueprint): void {
                    $blueprint->date('retirement_effective_on')->nullable();
                });
            }
        }
    }

    public function down(): void
    {
        foreach (self::TABLES as $table) {
            if (Schema::hasColumn($table, 'retirement_effective_on')) {
                Schema::table($table, function (Blueprint $blueprint): void {
                    $blueprint->dropColumn('retirement_effective_on');
                });
            }
        }
    }
};
