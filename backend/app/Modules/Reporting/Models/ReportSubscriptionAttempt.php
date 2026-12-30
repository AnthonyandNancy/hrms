<?php

declare(strict_types=1);

namespace App\Modules\Reporting\Models;

use Illuminate\Database\Eloquent\Model;

final class ReportSubscriptionAttempt extends Model
{
    public const STATUS_RUNNING = 'RUNNING';

    public const STATUS_COMPLETED = 'COMPLETED';

    public const STATUS_FAILED = 'FAILED';

    public const TRIGGER_INITIAL = 'INITIAL';

    public const TRIGGER_AUTO_RETRY = 'AUTO_RETRY';

    public const TRIGGER_MANUAL_RETRY = 'MANUAL_RETRY';

    protected $table = 'report_subscription_attempts';

    /** @var list<string> */
    protected $fillable = [
        'execution_id',
        'attempt_no',
        'trigger',
        'config_revision',
        'recipient_user_id',
        'definition_code',
        'definition_version',
        'as_of',
        'filters_json',
        'status',
        'report_run_id',
        'failure_class',
        'failure_reason',
        'worker_token',
        'lease_expires_at',
        'started_at',
        'completed_at',
    ];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'execution_id' => 'integer',
            'attempt_no' => 'integer',
            'config_revision' => 'integer',
            'recipient_user_id' => 'integer',
            'definition_version' => 'integer',
            'as_of' => 'immutable_date:Y-m-d',
            'filters_json' => 'array',
            'report_run_id' => 'integer',
            'lease_expires_at' => 'immutable_datetime',
            'started_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
        ];
    }
}
