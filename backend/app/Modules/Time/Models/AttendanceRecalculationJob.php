<?php

declare(strict_types=1);

namespace App\Modules\Time\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Durable Time-owned work item for a bounded attendance recalculation.
 *
 * @property int $id
 * @property string $month
 * @property \Carbon\CarbonImmutable $requested_from
 * @property \Carbon\CarbonImmutable $requested_to
 * @property \Carbon\CarbonImmutable|null $processable_from
 * @property \Carbon\CarbonImmutable|null $processable_to
 * @property \Carbon\CarbonImmutable|null $cursor_date
 * @property int|null $employment_id
 * @property int $requested_by
 * @property int $requested_auth_version
 * @property string $status
 * @property int $cursor_offset
 * @property int $processed_units
 * @property int $failed_units
 * @property int $total_units
 * @property string|null $failure_reason
 * @property list<string>|null $not_processed_json
 */
final class AttendanceRecalculationJob extends Model
{
    public const STATUS_QUEUED = 'QUEUED';

    public const STATUS_RUNNING = 'RUNNING';

    public const STATUS_COMPLETED = 'COMPLETED';

    public const STATUS_FAILED = 'FAILED';

    public const STATUS_BLOCKED = 'BLOCKED';

    protected $table = 'attendance_recalculation_jobs';

    /** @var list<string> */
    protected $fillable = [
        'month',
        'requested_from',
        'requested_to',
        'processable_from',
        'processable_to',
        'employment_id',
        'requested_by',
        'requested_auth_version',
        'status',
        'cursor_offset',
        'cursor_date',
        'cursor_employment_id',
        'claim_token',
        'claim_delivery_id',
        'lease_expires_at',
        'processed_units',
        'failed_units',
        'total_units',
        'failure_reason',
        'not_processed_json',
        'created_at',
        'updated_at',
    ];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'requested_from' => 'immutable_date',
            'requested_to' => 'immutable_date',
            'processable_from' => 'immutable_date',
            'processable_to' => 'immutable_date',
            'employment_id' => 'integer',
            'requested_by' => 'integer',
            'requested_auth_version' => 'integer',
            'cursor_offset' => 'integer',
            'cursor_date' => 'immutable_date',
            'cursor_employment_id' => 'integer',
            'lease_expires_at' => 'immutable_datetime',
            'processed_units' => 'integer',
            'failed_units' => 'integer',
            'total_units' => 'integer',
            'not_processed_json' => 'array',
        ];
    }
}
