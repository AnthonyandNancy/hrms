<?php

declare(strict_types=1);

namespace App\Modules\IAM\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Declared page action backed by a compiled capability.
 *
 * @property int $id
 * @property string $page_code
 * @property string $action_key
 * @property string $capability_code
 * @property string $label_zh
 * @property int $sort_order
 * @property string $state
 * @property string $registry_ref
 * @property int $version
 */
final class IamPageAction extends Model
{
    protected $table = 'iam_page_actions';

    /** @var list<string> */
    protected $fillable = [
        'page_code',
        'action_key',
        'capability_code',
        'label_zh',
        'sort_order',
        'state',
        'registry_ref',
        'version',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'sort_order' => 'integer',
            'version' => 'integer',
        ];
    }

    /** @return BelongsTo<IamPage, $this> */
    public function page(): BelongsTo
    {
        return $this->belongsTo(IamPage::class, 'page_code', 'page_code');
    }

    /** @return BelongsTo<Capability, $this> */
    public function capability(): BelongsTo
    {
        return $this->belongsTo(Capability::class, 'capability_code', 'code');
    }
}
