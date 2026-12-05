<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property string $role_code
 * @property string $permission_key
 * @property string $operation_key
 */
final class RoleUiPermission extends Model
{
    protected $table = 'role_ui_permissions';

    public $timestamps = false;

    /** @var list<string> */
    protected $fillable = ['role_code', 'permission_key', 'operation_key', 'created_at'];

    protected function casts(): array
    {
        return ['created_at' => 'immutable_datetime'];
    }

    /** @return BelongsTo<Role, $this> */
    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class, 'role_code', 'code');
    }

    /** @return BelongsTo<IamUiPermission, $this> */
    public function definition(): BelongsTo
    {
        return $this->belongsTo(IamUiPermission::class, 'permission_key', 'permission_key')
            ->where('operation_key', $this->operation_key);
    }
}
