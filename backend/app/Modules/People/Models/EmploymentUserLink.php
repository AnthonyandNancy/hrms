<?php

declare(strict_types=1);

namespace App\Modules\People\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * @property int $user_id
 * @property int $employment_id
 * @property string $valid_from
 * @property string $valid_to
 * @property string $link_purpose
 */
final class EmploymentUserLink extends Model
{
    public const PURPOSE_IDENTITY = 'IDENTITY';

    public const PURPOSE_WORKFLOW_APPROVER = 'WORKFLOW_APPROVER';

    protected $table = 'employment_user_links';

    /**
     * @var list<string>
     */
    protected $fillable = [
        'user_id',
        'employment_id',
        'valid_from',
        'valid_to',
        'recorded_at',
        'source_type',
        'source_id',
        'link_purpose',
    ];

    /**
     * Restrict a link query to account/employment identity links.
     *
     * @param  Builder<EmploymentUserLink>  $query
     * @return Builder<EmploymentUserLink>
     */
    public function scopeIdentity(Builder $query): Builder
    {
        return $query->where('link_purpose', self::PURPOSE_IDENTITY);
    }

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'employment_id' => 'integer',
            'recorded_at' => 'immutable_datetime',
            'link_purpose' => 'string',
        ];
    }
}
