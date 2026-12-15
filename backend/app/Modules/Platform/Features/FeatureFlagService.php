<?php

declare(strict_types=1);

namespace App\Modules\Platform\Features;

use App\Modules\Platform\Services\AuditService;
use App\Shared\RequestContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Server-side feature gates. The code catalogue is authoritative; the table
 * only stores instance-wide overrides. Unknown flags are denied (default deny).
 * Every block and every override change is audited.
 */
final class FeatureFlagService
{
    public function __construct(private readonly AuditService $audit) {}

    /** @var array<string, bool> */
    public const DEFAULTS = [
        'payroll_enabled' => false,
        'time_enabled' => false,
        'self_service_enabled' => false,
        'recruitment_enabled' => false,
        'export_enabled' => false,
    ];

    public function enabled(string $flag): bool
    {
        $this->assertKnown($flag);
        $configured = (bool) config("hrms.feature_flags.{$flag}", self::DEFAULTS[$flag]);
        $override = DB::table('feature_flags')
            ->where('flag', $flag)
            ->value('enabled');

        if ($override !== null) {
            return (bool) $override;
        }

        return $configured;
    }

    /**
     * @return list<string>
     */
    public function flags(): array
    {
        return array_keys(self::DEFAULTS);
    }

    public function set(string $flag, bool $enabled, ?int $actorUserId = null, string $reason = ''): void
    {
        $this->assertKnown($flag);
        $before = $this->enabled($flag);
        $now = CarbonImmutable::now('UTC');

        DB::table('feature_flags')->updateOrInsert(
            ['flag' => $flag],
            [
                'enabled' => $enabled,
                'updated_by' => $actorUserId,
                'reason' => $reason,
                'updated_at' => $now,
                'created_at' => $now,
            ],
        );

        if ($before !== $enabled) {
            $this->audit->record(
                actorUserId: $actorUserId,
                action: 'feature_flag.changed',
                aggregateType: 'feature_flag',
                aggregateId: $flag,
                before: ['enabled' => $before],
                after: ['enabled' => $enabled, 'reason' => $reason],
                metadata: ['request_id' => RequestContext::requestId()],
            );
        }
    }

    public function auditBlocked(string $flag, string $route): void
    {
        $this->audit->record(
            actorUserId: RequestContext::userId(),
            action: 'feature_flag.blocked',
            aggregateType: 'feature_flag',
            aggregateId: $flag,
            after: ['enabled' => false, 'route' => $route],
            metadata: ['request_id' => RequestContext::requestId()],
        );
    }

    private function assertKnown(string $flag): void
    {
        if (! array_key_exists($flag, self::DEFAULTS)) {
            throw new \InvalidArgumentException("Unknown feature flag '{$flag}'.");
        }
    }
}
