<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Platform-owned import job head. Domain handlers may create business rows
 * only through their owning module commands; they never write another
 * module's tables.
 */
final class ImportJob extends Model
{
    public const MODE_CREATE = 'create';

    public const MODE_UPDATE = 'update';

    public const STATUS_UPLOADED = 'UPLOADED';

    public const STATUS_VALIDATING = 'VALIDATING';

    public const STATUS_INVALID = 'INVALID';

    public const STATUS_READY = 'READY';

    public const STATUS_RUNNING = 'RUNNING';

    public const STATUS_SUCCEEDED = 'SUCCEEDED';

    public const STATUS_PARTIAL = 'PARTIAL';

    public const STATUS_FAILED = 'FAILED';

    public const STATUS_CANCELLED = 'CANCELLED';

    protected $table = 'import_jobs';

    /**
     * @var list<string>
     */
    protected $fillable = [
        'type',
        'mode',
        'schema_version',
        'format',
        'status',
        'original_name',
        'file_object_id',
        'file_hash',
        'file_size',
        'total_rows',
        'valid_rows',
        'invalid_rows',
        'committed_rows',
        'failed_rows',
        'preview_hash',
        'preview_json',
        'uploaded_by',
        'validated_by',
        'committed_by',
        'validated_at',
        'committed_at',
        'expires_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'mode' => 'string',
            'file_size' => 'integer',
            'total_rows' => 'integer',
            'valid_rows' => 'integer',
            'invalid_rows' => 'integer',
            'committed_rows' => 'integer',
            'failed_rows' => 'integer',
            'preview_json' => 'array',
            'validated_at' => 'immutable_datetime',
            'committed_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
        ];
    }

    /** @return HasMany<ImportRow, $this> */
    public function rows(): HasMany
    {
        return $this->hasMany(ImportRow::class, 'job_id')->orderBy('source_row');
    }
}
