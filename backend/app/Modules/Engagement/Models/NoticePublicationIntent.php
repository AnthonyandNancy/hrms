<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property int $id
 * @property int $notice_id
 * @property int $revision_no
 * @property int $initiator_user_id
 * @property int $initiator_auth_version
 * @property \Carbon\CarbonImmutable $authorized_at
 * @property \Carbon\CarbonImmutable $planned_publish_at
 * @property \Carbon\CarbonImmutable|null $authorization_valid_until
 * @property list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}> $authorization_evidence_json
 * @property string $status
 * @property \Carbon\CarbonImmutable|null $cancelled_at
 * @property int|null $cancelled_by
 * @property string|null $cancellation_reason
 * @property \Carbon\CarbonImmutable|null $executed_at
 * @property int $attempts
 * @property string|null $last_error
 */
class NoticePublicationIntent extends Model
{
    public const STATUS_SCHEDULED = 'SCHEDULED';

    public const STATUS_RUNNING = 'RUNNING';

    public const STATUS_EXECUTED = 'EXECUTED';

    public const STATUS_CANCELLED = 'CANCELLED';

    public const STATUS_FAILED = 'FAILED';

    protected $table = 'notice_publication_intents';

    /** @var list<string> */
    protected $fillable = [
        'notice_id',
        'revision_no',
        'initiator_user_id',
        'initiator_auth_version',
        'authorized_at',
        'planned_publish_at',
        'authorization_valid_until',
        'authorization_evidence_json',
        'status',
        'cancelled_at',
        'cancelled_by',
        'cancellation_reason',
        'executed_at',
        'attempts',
        'last_error',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'notice_id' => 'integer',
            'revision_no' => 'integer',
            'initiator_user_id' => 'integer',
            'initiator_auth_version' => 'integer',
            'authorized_at' => 'immutable_datetime',
            'planned_publish_at' => 'immutable_datetime',
            'authorization_valid_until' => 'immutable_datetime',
            'authorization_evidence_json' => 'array',
            'cancelled_at' => 'immutable_datetime',
            'cancelled_by' => 'integer',
            'executed_at' => 'immutable_datetime',
            'attempts' => 'integer',
        ];
    }
}
