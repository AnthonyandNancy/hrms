<?php

declare(strict_types=1);

namespace App\Modules\IAM\Services;

use App\Modules\Engagement\Contracts\MigrationRoleReferenceReader as NoticeRoleReferenceReader;
use App\Modules\IAM\Authorization\CapabilityCatalog;
use App\Modules\IAM\Authorization\RoleTemplateCatalog;
use App\Modules\Lifecycle\Contracts\MigrationRoleReferenceReader as LifecycleRoleReferenceReader;
use App\Modules\Workflow\Contracts\MigrationRoleReferenceReader as WorkflowRoleReferenceReader;
use Illuminate\Support\Facades\DB;

/** Read-only inventory and fail-closed readiness assessment for a V2.7 migration. */
final class V27IamMigrationPlanner
{
    private const REQUIRED_IAM_TABLES = [
        'users', 'roles', 'capabilities', 'role_capabilities', 'role_pages', 'user_roles',
        'user_role_anchors', 'authority_bindings', 'iam_pages', 'iam_page_actions', 'iam_catalog_revisions',
    ];

    public function __construct(private readonly CapabilityCatalog $capabilities) {}

    /** @return array<string, mixed> */
    public function plan(): array
    {
        $connection = DB::connection();
        $schema = $connection->getSchemaBuilder();
        $requiredSchema = [];
        foreach (self::REQUIRED_IAM_TABLES as $table) {
            $requiredSchema[$table] = $schema->hasTable($table);
        }

        $legacySchema = [];
        foreach (['iam_pages', 'iam_page_actions', 'role_pages', 'user_role_anchors', 'authority_bindings'] as $table) {
            $legacySchema[$table] = $schema->hasTable($table);
        }

        $tableCounts = [];
        foreach ([...self::REQUIRED_IAM_TABLES, 'sessions'] as $table) {
            if ($schema->hasTable($table)) {
                $tableCounts[$table] = (int) DB::table($table)->count();
            }
        }
        ksort($tableCounts);

        $capabilityCodes = array_fill_keys($this->capabilities->codes(), true);
        $mappedCodes = $this->approvedCapabilityMappings();
        $existingCapabilityCodes = [];
        foreach (['role_capabilities', 'authority_bindings'] as $table) {
            if ($schema->hasTable($table) && $schema->hasColumn($table, 'capability_code')) {
                foreach (DB::table($table)->distinct()->pluck('capability_code') as $code) {
                    $existingCapabilityCodes[(string) $code] = true;
                }
            }
        }
        $unmappedCapabilities = [];
        foreach (array_keys($existingCapabilityCodes) as $code) {
            if ($code !== '*' && (! isset($capabilityCodes[$code]) || ! isset($mappedCodes[$code]))) {
                $unmappedCapabilities[] = $code;
            }
        }
        sort($unmappedCapabilities);

        $roleReferences = [
            ...app(WorkflowRoleReferenceReader::class)->roleReferences(),
            ...app(LifecycleRoleReferenceReader::class)->roleReferences(),
            ...app(NoticeRoleReferenceReader::class)->roleReferences(),
        ];
        $installedRoleCodes = $schema->hasTable('roles')
            ? array_fill_keys(array_map('strval', \App\Modules\IAM\Models\Role::query()->pluck('code')->all()), true)
            : [];
        $templateRoleCodes = array_fill_keys(array_map(
            static fn ($template): string => $template->code,
            RoleTemplateCatalog::templates(),
        ), true);
        $approvedRoleMappings = $this->approvedRoleMappings();
        $unknownRoleReferences = [];
        $unresolvedRoleMappings = [];
        foreach ($roleReferences as $reference) {
            $rawCode = $reference['role_code'];
            $canonical = ($reference['canonical'] ?? trim($rawCode) === $rawCode) && trim($rawCode) === $rawCode;
            $isKnownCurrentOrTemplate = $canonical && (isset($installedRoleCodes[$rawCode]) || isset($templateRoleCodes[$rawCode]));
            if (! $isKnownCurrentOrTemplate) {
                $unknownRoleReferences[] = $reference;
            }
            if (! isset($approvedRoleMappings[$rawCode])) {
                $unresolvedRoleMappings[] = $reference + [
                    'installed_current_role' => isset($installedRoleCodes[$rawCode]),
                    'template_candidate' => isset($templateRoleCodes[$rawCode]),
                    'status' => 'REVIEW_REQUIRED',
                ];
            }
        }
        $sortRoleReferences = static fn (array $a, array $b): int => [$a['role_code'], $a['source']] <=> [$b['role_code'], $b['source']];
        usort($unknownRoleReferences, $sortRoleReferences);
        usort($unresolvedRoleMappings, $sortRoleReferences);

        $reasons = [];
        if (count(array_filter($requiredSchema)) !== count(self::REQUIRED_IAM_TABLES)) {
            $missing = array_keys(array_filter($requiredSchema, static fn (bool $exists): bool => ! $exists));
            $reasons[] = 'Required V2.7 IAM schema is incomplete: '.implode(', ', $missing).'.';
        }
        if ($mappedCodes === []) {
            $reasons[] = 'MISSING_AUTHORITY_MAP: no authoritative approved V2.7 migration-map.csv capability mappings are available.';
        }
        if ($unmappedCapabilities !== []) {
            $reasons[] = 'Existing IAM capability grants have unknown or unapproved mappings: '.implode(', ', $unmappedCapabilities).'.';
        }
        if ($unknownRoleReferences !== []) {
            $reasons[] = 'Historical workflow/lifecycle/notice data contains unknown or non-canonical raw role codes and blocks migration cutover.';
        }
        if ($unresolvedRoleMappings !== []) {
            $reasons[] = 'Historical role references match installed/template role candidates but have no approved legacy role mapping; cutover remains blocked.';
        }
        if (! app()->isDownForMaintenance()) {
            $reasons[] = 'R01 business write freeze is not confirmed; application maintenance mode is off.';
        }
        if (config('iam.v27_migration.queues_stopped') !== true) {
            $reasons[] = 'R01 queue/scheduler write freeze is not confirmed.';
        }
        $reasons[] = 'R02 protected backup, row-count manifest and authorization baseline capture are not implemented.';
        $reasons[] = 'R03 exact legacy capability/page/role/menu crosswalk is absent or incomplete; candidate identity rows are not approved.';
        $reasons[] = 'R04 role, wildcard and SYSTEM_ADMIN normalization is not implemented.';
        $reasons[] = 'R05 IAM relationship rebuild and identity/history preservation writes are not implemented.';
        $reasons[] = 'R07 catalog publication, auth_version bump, cache invalidation and old-session revocation are not implemented.';
        $reasons[] = 'R08 isolated-copy business-count/hash and financial reconciliation is NOT RUN.';
        $reasons[] = 'R09 tested restore/rollback and monitored service recovery are NOT RUN.';
        $reasons[] = 'V2.7 IAM migration apply path is deliberately disabled until an independently reviewed implementation and SQLite rehearsal are approved.';

        return [
            'status' => 'BLOCKED',
            'connection' => $connection->getName(),
            'driver' => $connection->getDriverName(),
            'database_fingerprint' => $this->databaseFingerprint($connection->getName(), $tableCounts),
            'migration_status' => $this->migrationStatus(),
            'required_schema' => $requiredSchema,
            'legacy_schema' => $legacySchema,
            'row_counts' => $tableCounts,
            'installed_capabilities' => count($capabilityCodes),
            'approved_capability_mappings' => count($mappedCodes),
            'unmapped_capabilities' => $unmappedCapabilities,
            'role_references_scanned' => count($roleReferences),
            'unknown_role_references' => $unknownRoleReferences,
            'unresolved_role_mappings' => $unresolvedRoleMappings,
            'unapproved_role_mapping_count' => count($unresolvedRoleMappings),
            'approved_role_mapping_count' => count($approvedRoleMappings),
            'blocking_reasons' => array_values(array_unique($reasons)),
            'mutation_enabled' => false,
        ];
    }

    /** @return array<string, true> */
    private function approvedRoleMappings(): array
    {
        $path = base_path('../docs/implementation/v27/migration-map.csv');
        if (! is_file($path) || ! is_readable($path)) {
            return [];
        }
        $file = fopen($path, 'rb');
        if ($file === false) {
            return [];
        }
        try {
            $header = fgetcsv($file);
            if ($header !== ['source_kind', 'legacy_code', 'target_code', 'page_code', 'capability_code', 'disposition', 'owner', 'validation', 'status']) {
                return [];
            }
            $approved = [];
            while (($row = fgetcsv($file)) !== false) {
                if (count($row) !== count($header)) {
                    continue;
                }
                $entry = array_combine($header, $row);
                if (($entry['source_kind'] ?? '') !== 'ROLE'
                    || ($entry['status'] ?? '') !== 'APPROVED'
                    || ($entry['legacy_code'] ?? '') === ''
                    || ($entry['legacy_code'] ?? '') !== ($entry['target_code'] ?? '')) {
                    continue;
                }
                $approved[$entry['legacy_code']] = true;
            }

            return $approved;
        } finally {
            fclose($file);
        }
    }

    /** @return array<string, true> */
    private function approvedCapabilityMappings(): array
    {
        $path = base_path('../docs/implementation/v27/migration-map.csv');
        if (! is_file($path) || ! is_readable($path)) {
            return [];
        }
        $file = fopen($path, 'rb');
        if ($file === false) {
            return [];
        }
        try {
            $header = fgetcsv($file);
            if ($header !== ['source_kind', 'legacy_code', 'target_code', 'page_code', 'capability_code', 'disposition', 'owner', 'validation', 'status']) {
                return [];
            }
            $approved = [];
            while (($row = fgetcsv($file)) !== false) {
                if (count($row) !== count($header)) {
                    continue;
                }
                $entry = array_combine($header, $row);
                if (($entry['source_kind'] ?? '') !== 'CAPABILITY'
                    || ($entry['status'] ?? '') !== 'APPROVED'
                    || ($entry['legacy_code'] ?? '') === ''
                    || ($entry['legacy_code'] ?? '') !== ($entry['target_code'] ?? '')) {
                    continue;
                }
                $approved[$entry['legacy_code']] = true;
            }

            return $approved;
        } finally {
            fclose($file);
        }
    }

    /** @param array<string, int> $tableCounts */
    private function databaseFingerprint(string $connection, array $tableCounts): string
    {
        $name = (string) config('database.connections.'.$connection.'.database', '');
        $identity = [
            'connection' => $connection,
            'driver' => DB::connection($connection)->getDriverName(),
            'database' => $name === ':memory:' ? ':memory:' : basename(str_replace('\\', '/', $name)),
            'table_counts' => $tableCounts,
        ];

        return hash('sha256', json_encode($identity, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
    }

    /** @return array{table_present:bool,ran:int,pending_files:int,latest:string|null} */
    private function migrationStatus(): array
    {
        $repository = app('migrator')->getRepository();
        if (! $repository->repositoryExists()) {
            return ['table_present' => false, 'ran' => 0, 'pending_files' => count(glob(database_path('migrations/*.php')) ?: []), 'latest' => null];
        }
        $ran = $repository->getRan();
        $files = array_map(static fn (string $file): string => pathinfo($file, PATHINFO_FILENAME), glob(database_path('migrations/*.php') ?: []));
        $pending = array_values(array_diff($files, $ran));

        return ['table_present' => true, 'ran' => count($ran), 'pending_files' => count($pending), 'latest' => $ran[0] ?? null];
    }
}
