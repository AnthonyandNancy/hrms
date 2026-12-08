<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $legacy = $this->indexContaining([
            'source_projection',
            'business_date',
            'entity_type',
            'entity_id',
        ]);

        if ($legacy !== null) {
            Schema::table('reporting_projection_rows', static function (Blueprint $table) use ($legacy): void {
                $table->dropUnique($legacy);
            });
        }

        Schema::table('reporting_projection_rows', function (Blueprint $table): void {
            $table->unique(
                ['source_projection', 'business_date', 'metric_code', 'entity_type', 'entity_id'],
                'reporting_projection_metric_identity_unique',
            );
        });
    }

    public function down(): void
    {
        if (Schema::hasIndex('reporting_projection_rows', 'reporting_projection_metric_identity_unique', 'unique')) {
            Schema::table('reporting_projection_rows', static function (Blueprint $table): void {
                $table->dropUnique('reporting_projection_metric_identity_unique');
            });
        }

        Schema::table('reporting_projection_rows', function (Blueprint $table): void {
            $table->unique(
                ['source_projection', 'business_date', 'entity_type', 'entity_id'],
                'reporting_projection_identity_unique',
            );
        });
    }

    /** @param list<string> $required */
    private function indexContaining(array $required): ?string
    {
        foreach (Schema::getIndexes('reporting_projection_rows') as $index) {
            if (($index['unique'] ?? false) !== true || ($index['primary'] ?? false) === true) {
                continue;
            }

            $columns = array_values(array_map(
                static fn (mixed $column): string => (string) $column,
                $index['columns'],
            ));

            if (array_diff($required, $columns) === [] && ! in_array('metric_code', $columns, true)) {
                return (string) $index['name'];
            }
        }

        return null;
    }
};
