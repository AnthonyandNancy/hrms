<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Models;

use Illuminate\Database\Eloquent\Model;

final class ReportSubscriptionSkip extends Model
{
    protected $table = 'report_subscription_skips';

    /** @var list<string> */
    protected $fillable = [
        'subscription_id',
        'schedule_revision',
        'skipped_from',
        'skipped_until',
        'occurrences',
        'reason',
        'observed_at',
    ];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'subscription_id' => 'integer',
            'schedule_revision' => 'integer',
            'skipped_from' => 'immutable_datetime',
            'skipped_until' => 'immutable_datetime',
            'occurrences' => 'integer',
            'observed_at' => 'immutable_datetime',
        ];
    }
}
