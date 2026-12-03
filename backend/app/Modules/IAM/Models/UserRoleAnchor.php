<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Actual object anchor selected by a user-role binding.
 *
 * @property int $id
 * @property int $user_role_id
 * @property string $parameter_key
 * @property string $anchor_type
 * @property int|null $anchor_id
 * @property string $anchor_key
 */
final class UserRoleAnchor extends Model
{
    protected $table = 'user_role_anchors';

    /** @var list<string> */
    protected $fillable = [
        'user_role_id',
        'parameter_key',
        'anchor_type',
        'anchor_id',
        'anchor_key',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'user_role_id' => 'integer',
            'anchor_id' => 'integer',
        ];
    }

    /** @return BelongsTo<UserRole, $this> */
    public function userRole(): BelongsTo
    {
        return $this->belongsTo(UserRole::class, 'user_role_id');
    }
}
