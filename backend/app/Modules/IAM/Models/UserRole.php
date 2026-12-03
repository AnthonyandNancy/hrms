<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

final class UserRole extends Model
{
    protected $table = 'user_roles';

    /** @var list<string> */
    protected $fillable = [
        'binding_key',
        'user_id',
        'role_code',
        'valid_from',
        'valid_to',
        'granted_by',
        'reason',
        'auth_version',
        'state',
        'row_version',
        'revoked_at',
        'revoked_by',
        'created_at',
        'updated_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'granted_by' => 'integer',
            'auth_version' => 'integer',
            'row_version' => 'integer',
            'revoked_by' => 'integer',
            'valid_from' => 'immutable_datetime',
            'valid_to' => 'immutable_datetime',
            'revoked_at' => 'immutable_datetime',
            'created_at' => 'immutable_datetime',
            'updated_at' => 'immutable_datetime',
        ];
    }

    /** @return BelongsTo<User, $this> */
    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }

    /** @return BelongsTo<Role, $this> */
    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class, 'role_code', 'code');
    }

    /** @return HasMany<UserRoleAnchor, $this> */
    public function anchors(): HasMany
    {
        return $this->hasMany(UserRoleAnchor::class, 'user_role_id');
    }

    protected static function booted(): void
    {
        self::creating(function (self $userRole): void {
            if ($userRole->binding_key === null || $userRole->binding_key === '') {
                $userRole->binding_key = (string) Str::ulid();
            }
        });
    }
}
