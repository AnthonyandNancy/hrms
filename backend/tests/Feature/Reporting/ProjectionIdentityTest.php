<?php

declare(strict_types=1);

namespace Tests\Feature\Reporting;

use App\Modules\People\Models\Employment;
use App\Modules\Reporting\Models\ProjectionRow;
use App\Modules\Reporting\Services\ProjectionBuilder;

final class ProjectionIdentityTest extends ReportingTestCase
{
    public function test_unchanged_workforce_reuses_the_existing_projection(): void
    {
        $this->seedSyntheticWorkforce();
        $builder = app(ProjectionBuilder::class);
        $builder->ensure(self::BUSINESS_DATE);
        $before = ProjectionRow::query()->where('business_date', self::BUSINESS_DATE)
            ->orderBy('id')->pluck('source_hash', 'id')->all();
        $this->clock->advanceSeconds(60);

        $builder->ensure(self::BUSINESS_DATE);

        $this->assertSame($before, ProjectionRow::query()->where('business_date', self::BUSINESS_DATE)
            ->orderBy('id')->pluck('source_hash', 'id')->all());
    }

    public function test_dashboard_reads_workforce_once_for_all_metrics_and_panels(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $this->authenticate((int) $ids['broad_user']->id, (int) $ids['employment_a1_id'], (int) $ids['broad_user']->auth_version);
        $directory = app(\App\Modules\People\Contracts\WorkforceReportingDirectory::class);
        $counter = new class($directory) implements \App\Modules\People\Contracts\WorkforceReportingDirectory
        {
            public int $calls = 0;

            public function __construct(private \App\Modules\People\Contracts\WorkforceReportingDirectory $inner) {}

            public function rows(string $on): array
            {
                $this->calls++;

                return $this->inner->rows($on);
            }
        };
        $this->app->instance(\App\Modules\People\Contracts\WorkforceReportingDirectory::class, $counter);

        $this->getJson('/v1/reporting/dashboard?as_of='.self::BUSINESS_DATE)->assertOk();

        $this->assertSame(1, $counter->calls);
    }

    public function test_ensure_rebuilds_when_workforce_fingerprint_changes_after_archive(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $employment = Employment::query()->whereKey((int) $ids['employment_a1_id'])->firstOrFail();
        $builder = app(ProjectionBuilder::class);
        $builder->ensure(self::BUSINESS_DATE);

        $before = ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count();

        $employment->forceFill(['archived_at' => $this->clock->now()])->save();
        app(\App\Modules\People\Contracts\EmploymentArchiveDirectory::class)
            ->open((int) $employment->id, self::BUSINESS_DATE, 10, 'Synthetic ensure archive');
        $builder->ensure(self::BUSINESS_DATE);

        $this->assertSame($before - 1, ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count());

        $marker = ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('entity_type', 'SOURCE_SYNC')
            ->where('entity_id', 'workforce')
            ->firstOrFail();
        $this->assertSame('AVAILABLE', (string) $marker->status);
        $this->assertMatchesRegularExpression('/^[a-f0-9]{64}$/', (string) $marker->source_hash);
    }

    public function test_archived_employment_disappears_from_current_workforce_projection(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $employment = Employment::query()->whereKey((int) $ids['employment_a1_id'])->firstOrFail();
        $builder = app(ProjectionBuilder::class);

        $builder->rebuild(self::BUSINESS_DATE);
        $before = ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count();

        $employment->forceFill(['archived_at' => $this->clock->now()])->save();
        app(\App\Modules\People\Contracts\EmploymentArchiveDirectory::class)
            ->open((int) $employment->id, self::BUSINESS_DATE, 10, 'Synthetic projection archive');
        $builder->rebuild(self::BUSINESS_DATE);
        $afterArchive = ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count();

        $this->assertSame($before - 1, $afterArchive);

        $employment->forceFill(['archived_at' => null])->save();
        app(\App\Modules\People\Contracts\EmploymentArchiveDirectory::class)
            ->close((int) $employment->id, self::BUSINESS_DATE, 10, 'Synthetic projection restore');
        $builder->rebuild(self::BUSINESS_DATE);
        $this->assertSame($before, ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count());
    }

    public function test_same_employment_carries_headcount_and_probation_with_stable_identity(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $probation = Employment::query()->whereKey((int) $ids['employment_a1_id'])->firstOrFail();
        $probation->forceFill(['status' => 'PROBATION'])->save();

        $builder = app(ProjectionBuilder::class);
        $builder->rebuild(self::BUSINESS_DATE);

        $rows = ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('entity_type', 'EMPLOYMENT')
            ->where('entity_id', (string) $probation->id)
            ->orderBy('metric_code')
            ->get();

        $this->assertSame(['headcount', 'probation'], $rows->pluck('metric_code')->all());
        $firstHashes = $rows->pluck('source_hash', 'metric_code')->all();

        $builder->rebuild(self::BUSINESS_DATE);

        $again = ProjectionRow::query()
            ->where('business_date', self::BUSINESS_DATE)
            ->where('source_projection', 'workforce')
            ->where('entity_type', 'EMPLOYMENT')
            ->where('entity_id', (string) $probation->id)
            ->orderBy('metric_code')
            ->get();

        $this->assertSame($firstHashes, $again->pluck('source_hash', 'metric_code')->all());
        $this->assertSame(2, $again->count());
    }

    public function test_workforce_projection_respects_archive_intervals(): void
    {
        $ids = $this->seedSyntheticWorkforce();
        $employment = Employment::query()->whereKey((int) $ids['employment_a1_id'])->firstOrFail();
        $builder = app(ProjectionBuilder::class);

        $builder->rebuild('2026-11-23');
        $before = ProjectionRow::query()
            ->where('business_date', '2026-11-23')
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count();

        $this->clock->set('2026-11-23T01:00:00Z');
        $employment->forceFill(['archived_at' => $this->clock->now()])->save();
        app(\App\Modules\People\Contracts\EmploymentArchiveDirectory::class)
            ->open((int) $employment->id, '2026-11-23', 10, 'Synthetic projection archive');

        $builder->rebuild('2026-11-23');
        $this->assertSame($before - 1, ProjectionRow::query()
            ->where('business_date', '2026-11-23')
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count());

        $builder->rebuild('2026-11-22');
        $this->assertSame($before, ProjectionRow::query()
            ->where('business_date', '2026-11-22')
            ->where('source_projection', 'workforce')
            ->where('metric_code', 'headcount')
            ->count());
    }
}
