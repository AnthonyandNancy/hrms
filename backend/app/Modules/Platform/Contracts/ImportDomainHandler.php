<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

/**
 * A domain-owned import handler. Platform owns the job, file, status machine,
 * validation and audit spine; the owning module alone defines the template
 * schema and executes rows through its own commands.
 */
interface ImportDomainHandler
{
    /** Stable machine key used by the API and job type column. */
    public function type(): string;

    public function label(): string;

    /** Domain capability rechecked at template, upload, validation and commit. */
    public function capability(): string;

    public function schemaVersion(): string;

    /**
     * Ordered column definitions. `header` is the Chinese template header;
     * `key` is the stable internal key.
     *
     * @return list<array{key:string, header:string, required:bool, type:string, description:string, dictionary?:list<string>}>
     */
    public function columns(): array;

    /**
     * Validate one source row and resolve real reference IDs. Must not write.
     * The row is keyed by the stable `key` values from columns().
     *
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     *
     * @throws ImportRowException
     */
    public function normalize(array $row, ImportContext $context): array;

    /**
     * @param  array<string, string>  $row
     */
    public function externalKey(array $row): ?string;

    /**
     * Preview classification. Must not write.
     *
     * @param  array<string, mixed>  $normalized
     * @return array{action:string, summary:array<string, mixed>, conflicts:list<string>}
     */
    public function classify(array $normalized, ImportContext $context): array;

    /**
     * Execute one already validated row through the owning domain command.
     *
     * @param  array<string, mixed>  $normalized
     * @return array{action:string, entity_type:string, entity_id:int|null, warnings?:list<string>}
     */
    public function commit(array $normalized, ImportContext $context): array;

    /**
     * Optional batch validation (for example department cycles). Returns
     * source-row keyed field errors. Zero writes.
     *
     * @param  list<array{source_row:int, normalized:array<string, mixed>|null, error:string|null}>  $entries
     * @return array<int, array{field:string, message:string}>
     */
    public function validateBatch(array $entries, ImportContext $context): array;

    /**
     * Order rows for commit when parent/child references are in the same file.
     *
     * @param  list<array{source_row:int, normalized:array<string, mixed>|null, error:string|null}>  $entries
     * @return list<array{source_row:int, normalized:array<string, mixed>|null, error:string|null}>
     */
    public function orderForCommit(array $entries): array;
}
