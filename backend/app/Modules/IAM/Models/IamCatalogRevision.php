<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Immutable revision evidence for a published IAM catalog.
 *
 * @property int $id
 * @property int $version
 * @property string $registry_digest
 * @property string $status
 * @property int|null $actor_user_id
 * @property array<string, mixed> $diff_json
 * @property string $reason
 * @property \Carbon\CarbonImmutable|null $published_at
 */
final class IamCatalogRevision extends Model
{
    protected $table = 'iam_catalog_revisions';

    /** @var list<string> */
    protected $fillable = [
        'version',
        'registry_digest',
        'status',
        'actor_user_id',
        'diff_json',
        'reason',
        'published_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'version' => 'integer',
            'actor_user_id' => 'integer',
            'diff_json' => 'array',
            'published_at' => 'immutable_datetime',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_user_id');
    }
}
