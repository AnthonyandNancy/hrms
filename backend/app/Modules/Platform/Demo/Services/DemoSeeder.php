<?php

declare(strict_types=1);

namespace App\Modules\Platform\Demo\Services;

use App\Modules\Platform\Demo\DemoDataset;
use App\Modules\Platform\Features\FeatureFlagService;
use App\Modules\Platform\Migration\Enums\MigrationDomain;
use App\Modules\Platform\Migration\Enums\MigrationRunMode;
use App\Modules\Platform\Migration\Models\MigrationIssue;
use App\Modules\Platform\Migration\Models\MigrationRun;
use App\Modules\Platform\Migration\Models\MigrationShadowRow;
use App\Modules\Platform\Migration\Models\StagingRow;
use App\Modules\Platform\Migration\Services\MigrationRunner;
use App\Modules\Platform\Migration\Services\MigrationTargetRegistry;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * The demo command is honest about which target it wrote to. Every business
 * module is now merged, so `--live` imports the coherent 12-person dataset into
 * the real People/Payroll/Time tables through the same importer ports. Without
 * `--live` (or when a target is unavailable) the run stays in SHADOW mode: the
 * rows are rehearsed in the shadow target only and the report says so.
 */
final class DemoSeeder
{
    public const DATASET = 'demo';

    public const BUSINESS_DOMAINS = [
        'organizations',
        'people',
        'assignments',
        'terms',
        'leave_openings',
        'payroll_ytd',
    ];

    public function __construct(
        private readonly MigrationRunner $runner,
        private readonly MigrationTargetRegistry $targets,
        private readonly FeatureFlagService $flags,
    ) {}

    /**
     * @return array{dataset: string, mode: string, created: bool, domains: array<string, array<string, mixed>>, deferred: array<string, string>}
     */
    public function seed(bool $allowLive = false): array
    {
        $fixtureRoot = $this->fixtureRoot();
        $domains = [];
        $deferred = [];
        $targetStatus = $this->targets->status();
        $liveAvailable = true;

        foreach (self::BUSINESS_DOMAINS as $domainValue) {
            if (! ($targetStatus[$domainValue]['available'] ?? false)) {
                $liveAvailable = false;
            }
        }

        $useLive = $allowLive && $liveAvailable;
        $companyRoot = $useLive ? $this->companyRoot() : null;
        $mapping = $this->mappingPath($fixtureRoot, $companyRoot);

        if ($useLive) {
            // leave_openings requires both leave types and an effective policy
            // version. Run the idempotent Time seed before the migration import.
            Artisan::call('time:seed-leave-types', [
                '--annual-days' => '10',
                '--legal-basis' => 'Synthetic demo policy',
            ]);
        }

        foreach (self::BUSINESS_DOMAINS as $domainValue) {
            $domain = MigrationDomain::from($domainValue);
            $file = $fixtureRoot.'/known-good/'.$domainValue.'.csv';

            if ($domain === MigrationDomain::ORGANIZATIONS && $companyRoot !== null) {
                $file = $this->organizationFixturePath($file, $companyRoot);
            }

            $run = $this->runner->apply(
                $domain,
                $file,
                [$mapping],
                MigrationRunMode::APPLY,
                false,
            );
            $domains[$domainValue] = [
                'run_id' => (int) $run->id,
                'status' => $run->status->value,
                'mode' => $useLive ? 'LIVE' : 'SHADOW',
                'rows_read' => $run->rows_read,
                'rows_created' => $run->rows_created,
                'rows_updated' => $run->rows_updated,
                'rows_skipped' => $run->rows_skipped,
            ];

            if (! $useLive) {
                $deferred[$domainValue] = 'SHADOW run requested or a live target was unavailable; data is rehearsal shadow only and not in business tables.';
            }

            if (! $run->status->isSuccessful()) {
                throw new RuntimeException("Demo domain '{$domainValue}' failed with status {$run->status->value}.");
            }
        }

        foreach ($this->flags->flags() as $flag) {
            $this->ensureDefaultFlag($flag);
        }

        $hashParts = [];

        foreach (self::BUSINESS_DOMAINS as $domainValue) {
            $hashParts[] = hash_file('sha256', $fixtureRoot.'/known-good/'.$domainValue.'.csv') ?: '';
        }

        $hash = hash('sha256', implode('|', $hashParts));
        $now = CarbonImmutable::now('UTC');

        $existingDataset = DemoDataset::query()
            ->where('dataset', self::DATASET)
            ->first();
        $created = $existingDataset === null;

        $dataset = DemoDataset::query()->updateOrCreate(
            ['dataset' => self::DATASET],
            [
                'status' => 'READY',
                'mode' => $useLive ? 'LIVE' : 'SHADOW',
                'populated_json' => $domains,
                'deferred_json' => $deferred,
                'fixture_hash' => $hash,
                'seeded_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ],
        );

        return [
            'dataset' => self::DATASET,
            'mode' => $dataset->mode,
            'created' => $created,
            'domains' => $domains,
            'deferred' => $deferred,
        ];
    }

    public function reset(): int
    {
        if (app()->environment('production')) {
            throw new RuntimeException('demo:reset is refused in production environments.');
        }

        $deleted = 0;
        $deleted += MigrationShadowRow::query()->delete();

        $runIds = MigrationRun::query()->pluck('id')->all();

        if ($runIds !== []) {
            MigrationIssue::query()->whereIn('run_id', $runIds)->delete();

            foreach (MigrationDomain::cases() as $domain) {
                StagingRow::forDomain($domain)
                    ->newQuery()
                    ->whereIn('run_id', $runIds)
                    ->delete();
            }

            $deleted += MigrationRun::query()->whereIn('id', $runIds)->delete();
        }

        $deleted += DemoDataset::query()->delete();
        $deleted += DB::table('feature_flags')->delete();

        return $deleted;
    }

    private function ensureDefaultFlag(string $flag): void
    {
        $exists = DB::table('feature_flags')
            ->where('flag', $flag)
            ->exists();

        if (! $exists) {
            $this->flags->set($flag, false, null, 'demo seed default-off risky domain');
        }
    }

    private function fixtureRoot(): string
    {
        $path = base_path('database/migration-fixtures');

        if (! is_dir($path)) {
            throw new RuntimeException('database/migration-fixtures is missing.');
        }

        return $path;
    }

    /**
     * The installer already owns the one company root. Map the fixture's
     * synthetic COMPANY node to that real root so demo seeding cannot create a
     * second root or overwrite the company profile's display name.
     */
    private function companyRoot(): ?object
    {
        return DB::table('org_units')
            ->where('type', 'COMPANY')
            ->whereNull('parent_id')
            ->orderBy('id')
            ->first();
    }

    private function mappingPath(string $fixtureRoot, ?object $companyRoot): string
    {
        $default = $fixtureRoot.'/mapping/demo.csv';

        if ($companyRoot === null) {
            return $default;
        }

        $rootId = (int) $companyRoot->id;
        $rootCode = (string) $companyRoot->code;
        $lines = file($default, FILE_IGNORE_NEW_LINES) ?: [];
        $header = $lines[0] ?? '';
        $output = [$header];
        $hasRootCode = false;

        foreach (array_slice($lines, 1) as $line) {
            if (str_starts_with($line, 'ORGANIZATION,ORG-HQ,')) {
                $line = 'ORGANIZATION,ORG-HQ,'.$rootId;
            }

            if (str_starts_with($line, 'ORGANIZATION,'.$rootCode.',')) {
                $hasRootCode = true;
            }

            $output[] = $line;
        }

        if (! $hasRootCode) {
            $output[] = 'ORGANIZATION,'.$rootCode.','.$rootId;
        }

        $path = tempnam(sys_get_temp_dir(), 'factoryhr-demo-mapping-');

        if ($path === false || file_put_contents($path, implode("\n", $output)."\n") === false) {
            throw new RuntimeException('Could not write the demo mapping crosswalk.');
        }

        return $path;
    }

    /**
     * Rewrite only the live demo organization fixture: the installer-owned
     * company root replaces the fixture's synthetic ORG-HQ root, and child
     * parent references follow that same code. Codes stay stable elsewhere.
     */
    private function organizationFixturePath(string $default, object $companyRoot): string
    {
        $rootCode = (string) $companyRoot->code;
        $rootName = (string) $companyRoot->name;
        $lines = file($default, FILE_IGNORE_NEW_LINES) ?: [];
        $output = [];

        foreach ($lines as $index => $line) {
            if ($index === 0) {
                $output[] = $line;

                continue;
            }

            if (str_starts_with($line, 'ORG-HQ,')) {
                $cells = str_getcsv($line);
                $cells[0] = $rootCode;
                $cells[1] = $rootName;
                $line = $this->csvLine($cells);
            } else {
                $line = preg_replace('/,ORG-HQ(,|$)/', ','.$rootCode.'$1', $line);
            }

            $output[] = $line;
        }

        $path = tempnam(sys_get_temp_dir(), 'factoryhr-demo-organizations-');

        if ($path === false || file_put_contents($path, implode("\n", $output)."\n") === false) {
            throw new RuntimeException('Could not write the live demo organization fixture.');
        }

        return $path;
    }

    /**
     * @param  list<string>  $cells
     */
    private function csvLine(array $cells): string
    {
        return implode(',', array_map(static function (string $cell): string {
            return str_contains($cell, ',') || str_contains($cell, '"')
                ? '"'.str_replace('"', '""', $cell).'"'
                : $cell;
        }, $cells));
    }
}
