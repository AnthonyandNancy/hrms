<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Published IAM page-catalog projection.
 *
 * @property int $id
 * @property string $page_code
 * @property string $node_type
 * @property int|null $parent_id
 * @property string|null $route_key
 * @property string|null $component_key
 * @property string $name_zh
 * @property string|null $description
 * @property int $sort_order
 * @property bool $menu_visible
 * @property string $state
 * @property string|null $required_read_code
 * @property string|null $detail_of
 * @property bool $protected
 * @property string $origin
 * @property int $version
 */
final class IamPage extends Model
{
    public const ORIGIN_CATALOG = 'CATALOG';

    public const ORIGIN_MANUAL = 'MANUAL';

    /**
     * Recovery-critical page codes. Ancestor nodes are protected dynamically
     * by subtree inspection; catalog sync also marks their directories.
     *
     * @var list<string>
     */
    public const PROTECTED_PAGE_CODES = [
        'login',
        'forbidden',
        'not-found',
        'workspace',
        'account',
        'system-pages',
    ];

    protected $table = 'iam_pages';

    /** @var list<string> */
    protected $fillable = [
        'page_code',
        'node_type',
        'parent_id',
        'route_key',
        'component_key',
        'name_zh',
        'icon_key',
        'description',
        'sort_order',
        'menu_visible',
        'state',
        'required_read_code',
        'detail_of',
        'protected',
        'origin',
        'version',
        'created_by',
        'updated_by',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'parent_id' => 'integer',
            'sort_order' => 'integer',
            'menu_visible' => 'boolean',
            'protected' => 'boolean',
            'version' => 'integer',
            'created_by' => 'integer',
            'updated_by' => 'integer',
        ];
    }

    /** @return BelongsTo<IamPage, $this> */
    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /** @return HasMany<IamPage, $this> */
    public function children(): HasMany
    {
        return $this->hasMany(self::class, 'parent_id');
    }

    /** @return HasMany<IamPageAction, $this> */
    public function actions(): HasMany
    {
        return $this->hasMany(IamPageAction::class, 'page_code', 'page_code');
    }
}
