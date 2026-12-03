<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Synced read model of the code-owned catalog. No API writes this table.
 *
 * @property string $code
 * @property list<string> $actions_json
 * @property list<string> $anchor_types_json
 * @property bool $protected
 * @property int $version
 */
final class Capability extends Model
{
    public $timestamps = false;

    public $incrementing = false;

    protected $table = 'capabilities';

    protected $primaryKey = 'code';

    protected $keyType = 'string';

    /** @var list<string> */
    protected $fillable = [
        'code',
        'resource',
        'actions_json',
        'anchor_types_json',
        'field_profile_max',
        'risk',
        'sod_group',
        'description',
        'name_zh',
        'module_code',
        'description_zh',
        'state',
        'protected',
        'version',
        'registry_ref',
        'synced_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'actions_json' => 'array',
            'anchor_types_json' => 'array',
            'protected' => 'boolean',
            'version' => 'integer',
            'synced_at' => 'immutable_datetime',
        ];
    }

    /** @return HasMany<RoleCapability, $this> */
    public function roleCapabilities(): HasMany
    {
        return $this->hasMany(RoleCapability::class, 'capability_code', 'code');
    }

    /** @return HasMany<IamPageAction, $this> */
    public function pageActions(): HasMany
    {
        return $this->hasMany(IamPageAction::class, 'capability_code', 'code');
    }
}
