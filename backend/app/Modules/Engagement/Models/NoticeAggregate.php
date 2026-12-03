<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Stable logical notice identity. Revisions are individual notice rows; all
 * historical evidence remains attached to the exact revision ID.
 *
 * @property int $id
 * @property int|null $current_revision_id
 * @property \Carbon\CarbonImmutable|null $trashed_at
 * @property int|null $trashed_by
 * @property string|null $trash_reason
 * @property string|null $trash_previous_status
 */
final class NoticeAggregate extends Model
{
    protected $table = 'notice_aggregates';

    public $incrementing = false;

    protected $keyType = 'int';

    /** @var list<string> */
    protected $fillable = [
        'id',
        'current_revision_id',
        'trashed_at',
        'trashed_by',
        'trash_reason',
        'trash_previous_status',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'id' => 'integer',
            'current_revision_id' => 'integer',
            'trashed_at' => 'immutable_datetime',
            'trashed_by' => 'integer',
        ];
    }

    /** @return BelongsTo<Notice, $this> */
    public function currentRevision(): BelongsTo
    {
        return $this->belongsTo(Notice::class, 'current_revision_id');
    }

    /** @return HasMany<Notice, $this> */
    public function revisions(): HasMany
    {
        return $this->hasMany(Notice::class, 'aggregate_id')->orderByDesc('revision_no');
    }

    public function isTrashed(): bool
    {
        return $this->trashed_at !== null;
    }
}
