<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * @property int $id
 * @property string $title
 * @property string $body
 * @property array<string, mixed> $audience_json
 * @property \Carbon\CarbonImmutable $publish_at
 * @property \Carbon\CarbonImmutable|null $planned_publish_at
 * @property \Carbon\CarbonImmutable|null $retract_at
 * @property \Carbon\CarbonImmutable|null $expires_at
 * @property int $created_by
 * @property string $status
 * @property bool $requires_ack
 * @property int $audience_count
 * @property int|null $approval_case_id
 * @property \Carbon\CarbonImmutable|null $approved_at
 * @property int|null $approved_by
 * @property \Carbon\CarbonImmutable|null $archived_at
 * @property int|null $archived_by
 * @property string|null $archive_previous_status
 * @property string|null $archive_reason
 * @property int|null $template_id
 * @property int|null $template_version
 * @property string|null $template_code
 * @property int|null $aggregate_id
 * @property int $revision_no
 * @property int|null $previous_revision_id
 */
final class Notice extends Model
{
    public const STATUS_DRAFT = 'DRAFT';

    public const STATUS_PENDING_APPROVAL = 'PENDING_APPROVAL';

    public const STATUS_APPROVED = 'APPROVED';

    public const STATUS_REJECTED = 'REJECTED';

    public const STATUS_PUBLISHED = 'PUBLISHED';

    public const STATUS_RETRACTED = 'RETRACTED';

    public const STATUS_ARCHIVED = 'ARCHIVED';

    protected $table = 'notices';

    /** @var list<string> */
    protected $fillable = [
        'title',
        'body',
        'audience_json',
        'publish_at',
        'planned_publish_at',
        'retract_at',
        'expires_at',
        'created_by',
        'status',
        'requires_ack',
        'audience_count',
        'approval_case_id',
        'approved_at',
        'approved_by',
        'archived_at',
        'archived_by',
        'archive_previous_status',
        'archive_reason',
        'template_id',
        'template_version',
        'template_code',
        'aggregate_id',
        'revision_no',
        'previous_revision_id',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'audience_json' => 'array',
            'publish_at' => 'immutable_datetime',
            'planned_publish_at' => 'immutable_datetime',
            'retract_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'created_by' => 'integer',
            'requires_ack' => 'boolean',
            'audience_count' => 'integer',
            'approval_case_id' => 'integer',
            'approved_at' => 'immutable_datetime',
            'approved_by' => 'integer',
            'archived_at' => 'immutable_datetime',
            'archived_by' => 'integer',
            'template_id' => 'integer',
            'template_version' => 'integer',
            'aggregate_id' => 'integer',
            'revision_no' => 'integer',
            'previous_revision_id' => 'integer',
        ];
    }

    /** @return BelongsTo<NoticeAggregate, $this> */
    public function aggregate(): BelongsTo
    {
        return $this->belongsTo(NoticeAggregate::class, 'aggregate_id');
    }

    /**
     * Every Engagement-owned notice row must have logical aggregate provenance.
     * Existing migrated rows already satisfy this; the hook covers fixtures and
     * future commands without duplicating aggregate setup at each call site.
     */
    protected static function booted(): void
    {
        self::created(static function (self $notice): void {
            if ($notice->aggregate_id === null) {
                $notice->forceFill(['aggregate_id' => (int) $notice->id, 'revision_no' => 1])->saveQuietly();
                NoticeAggregate::query()->firstOrCreate(
                    ['id' => (int) $notice->id],
                    ['current_revision_id' => (int) $notice->id],
                );
            }
        });
    }

    /** @return BelongsTo<Notice, $this> */
    public function previousRevision(): BelongsTo
    {
        return $this->belongsTo(self::class, 'previous_revision_id');
    }

    /** @return HasMany<NoticeAcknowledgement, $this> */
    public function acknowledgements(): HasMany
    {
        return $this->hasMany(NoticeAcknowledgement::class, 'notice_id');
    }
}
