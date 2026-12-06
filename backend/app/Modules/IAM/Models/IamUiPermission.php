<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * @property int $id
 * @property string $permission_key
 * @property string $operation_key
 * @property string $page_code
 * @property string $origin
 * @property string $kind
 * @property string $label_zh
 * @property string $operation_label_zh
 * @property string $responsibility_zh
 * @property int $sort_order
 * @property string $state
 * @property int $catalog_version
 * @property string $source_hash
 * @property bool $configured
 * @property bool $source_present
 * @property string|null $label_zh_override
 * @property string|null $operation_label_zh_override
 * @property string|null $responsibility_zh_override
 * @property int|null $sort_order_override
 */
final class IamUiPermission extends Model
{
    protected $table = 'iam_ui_permissions';

    /** @var list<string> */
    protected $fillable = [
        'permission_key', 'operation_key', 'page_code', 'origin', 'kind', 'label_zh',
        'operation_label_zh', 'responsibility_zh', 'sort_order', 'state',
        'catalog_version', 'source_hash', 'configured', 'source_present', 'label_zh_override',
        'operation_label_zh_override', 'responsibility_zh_override', 'sort_order_override',
    ];

    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'sort_order_override' => 'integer',
            'catalog_version' => 'integer',
            'origin' => 'string',
            'configured' => 'boolean',
            'source_present' => 'boolean',
        ];
    }

    /** @return BelongsTo<IamPage, $this> */
    public function page(): BelongsTo
    {
        return $this->belongsTo(IamPage::class, 'page_code', 'page_code');
    }
}
