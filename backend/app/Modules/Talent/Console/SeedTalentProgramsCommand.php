<?php

declare(strict_types=1);

namespace App\Modules\Talent\Console;

use App\Modules\Talent\Models\PerformanceTemplate;
use App\Modules\Talent\Models\TrainingProgram;
use App\Shared\Time\Clock;
use Illuminate\Console\Command;

final class SeedTalentProgramsCommand extends Command
{
    protected $signature = 'talent:seed-demo';

    protected $description = 'Idempotently seed synthetic talent reference data.';

    public function handle(Clock $clock): int
    {
        TrainingProgram::query()->firstOrCreate(
            ['code' => 'DEMO-SAFETY'],
            ['title' => '职场安全培训', 'status' => 'ACTIVE', 'default_capacity' => 20, 'recorded_at' => $clock->now()],
        );

        PerformanceTemplate::query()->firstOrCreate(
            ['code' => 'DEMO-ANNUAL', 'version' => 1],
            ['name' => '年度绩效评估', 'sections_json' => [['key' => 'goals', 'title' => '工作目标', 'weight' => 70], ['key' => 'self_assessment', 'title' => '员工自评', 'weight' => 10], ['key' => 'manager_assessment', 'title' => '主管评估', 'weight' => 20]], 'recorded_at' => $clock->now()],
        );

        $this->info('Talent demo reference data is seeded.');

        return self::SUCCESS;
    }
}
