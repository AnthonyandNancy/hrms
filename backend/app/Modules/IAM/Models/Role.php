<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

final class Role extends Model
{
    public $incrementing = false;

    protected $table = 'roles';

    protected $primaryKey = 'code';

    protected $keyType = 'string';

    /** @var list<string> */
    protected $fillable = ['code', 'name', 'kind', 'status', 'version', 'owner', 'purpose', 'expires_at'];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'version' => 'integer',
            'owner' => 'integer',
            'expires_at' => 'immutable_datetime',
        ];
    }

    public function isProtected(): bool
    {
        return strtoupper((string) $this->kind) === 'PROTECTED' || (string) $this->code === 'SUPER_ADMIN';
    }

    /** @return HasMany<RoleCapability, $this> */
    public function roleCapabilities(): HasMany
    {
        return $this->hasMany(RoleCapability::class, 'role_code', 'code');
    }

    /** @return HasMany<UserRole, $this> */
    public function userRoles(): HasMany
    {
        return $this->hasMany(UserRole::class, 'role_code', 'code');
    }
}
