<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Support;

/**
 * Public template metadata. Chinese headers are backend-owned; clients never
 * submit a header alias as a stable key.
 */
final readonly class ImportTemplateDefinition
{
    /**
     * @param  list<array{key:string, header:string, required:bool, type:string, description:string, dictionary?:list<string>}>  $columns
     */
    public function __construct(
        public string $type,
        public string $label,
        public string $schemaVersion,
        public string $capability,
        public array $columns,
    ) {}

    /**
     * @return list<string>
     */
    public function headers(): array
    {
        return array_map(static fn (array $column): string => (string) $column['header'], $this->columns);
    }

    /**
     * @return array<string, string>
     */
    public function headerToKey(): array
    {
        $map = [];

        foreach ($this->columns as $column) {
            $map[(string) $column['header']] = (string) $column['key'];
        }

        return $map;
    }

    /**
     * @return array<string, array{key:string, header:string, required:bool, type:string, description:string, dictionary?:list<string>}>
     */
    public function columnsByKey(): array
    {
        $columns = [];

        foreach ($this->columns as $column) {
            $columns[(string) $column['key']] = $column;
        }

        return $columns;
    }
}
