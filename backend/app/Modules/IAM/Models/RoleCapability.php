<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

final class RoleCapability extends Model
{
    protected $table = 'role_capabilities';

    /** @var list<string> */
    protected $fillable = [
        'role_code',
        'capability_code',
        'anchor_type',
        'anchor_mode',
        'anchor_key',
        'anchor_id',
        'field_profile',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'anchor_id' => 'integer',
        ];
    }

    /** @return BelongsTo<Role, $this> */
    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class, 'role_code', 'code');
    }

    /** @return BelongsTo<Capability, $this> */
    public function capability(): BelongsTo
    {
        return $this->belongsTo(Capability::class, 'capability_code', 'code');
    }

    protected static function booted(): void
    {
        self::saving(function (self $grant): void {
            if ($grant->anchor_key === null || $grant->anchor_key === '') {
                $grant->anchor_key = $grant->anchor_id === null ? '0' : (string) $grant->anchor_id;
            }
        });
    }
}
