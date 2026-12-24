<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One scheduled occurrence of a subscription, plus its execution and delivery
 * bookkeeping. Report rows are never stored here: the recipient's live
 * permissions rebuild the result when the execution is opened.
 */
final class ReportSubscriptionExecution extends Model
{
    public const STATUS_QUEUED = 'QUEUED';

    public const STATUS_RUNNING = 'RUNNING';

    public const STATUS_COMPLETED = 'COMPLETED';

    public const STATUS_FAILED = 'FAILED';

    public const STATUS_CANCELLED = 'CANCELLED';

    protected $table = 'report_subscription_executions';

    /** @var list<string> */
    protected $fillable = [
        'subscription_id',
        'scheduled_for',
        'recipient_user_id',
        'definition_code',
        'as_of',
        'filters_json',
        'status',
        'report_run_id',
        'attempts',
        'worker_token',
        'lease_expires_at',
        'notification_id',
        'failure_reason',
        'started_at',
        'completed_at',
    ];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'subscription_id' => 'integer',
            'scheduled_for' => 'immutable_datetime',
            'recipient_user_id' => 'integer',
            'as_of' => 'immutable_date:Y-m-d',
            'filters_json' => 'array',
            'report_run_id' => 'integer',
            'attempts' => 'integer',
            'lease_expires_at' => 'immutable_datetime',
            'notification_id' => 'integer',
            'started_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
        ];
    }
}
