<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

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

    public const STATUS_WAITING_RETRY = 'WAITING_RETRY';

    public const STATUS_CANCELLED = 'CANCELLED';

    public const RESULT_DATA = 'DATA';

    public const RESULT_EMPTY = 'EMPTY';

    protected $table = 'report_subscription_executions';

    /** @var list<string> */
    protected $fillable = [
        'subscription_id',
        'scheduled_for',
        'period_key',
        'schedule_revision',
        'config_revision',
        'recipient_user_id',
        'definition_code',
        'as_of',
        'planned_business_date',
        'schedule_timezone',
        'filters_json',
        'status',
        'report_run_id',
        'attempts',
        'next_attempt_at',
        'worker_token',
        'lease_expires_at',
        'notification_id',
        'failure_reason',
        'failure_class',
        'result_kind',
        'notification_state',
        'notification_attempts',
        'notification_next_attempt_at',
        'started_at',
        'completed_at',
    ];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'subscription_id' => 'integer',
            'scheduled_for' => 'immutable_datetime',
            'schedule_revision' => 'integer',
            'config_revision' => 'integer',
            'recipient_user_id' => 'integer',
            'as_of' => 'immutable_date:Y-m-d',
            'planned_business_date' => 'immutable_date:Y-m-d',
            'filters_json' => 'array',
            'report_run_id' => 'integer',
            'attempts' => 'integer',
            'next_attempt_at' => 'immutable_datetime',
            'lease_expires_at' => 'immutable_datetime',
            'notification_attempts' => 'integer',
            'notification_next_attempt_at' => 'immutable_datetime',
            'notification_id' => 'integer',
            'started_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
        ];
    }

    /** @return HasMany<ReportSubscriptionAttempt, $this> */
    public function attempts(): HasMany
    {
        return $this->hasMany(ReportSubscriptionAttempt::class, 'execution_id');
    }
}
