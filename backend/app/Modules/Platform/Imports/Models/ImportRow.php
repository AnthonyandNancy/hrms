<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One persisted source row with its validation and execution outcome. Raw
 * JSON is retained for operator evidence; logs and error files never expose
 * full sensitive rows.
 */
final class ImportRow extends Model
{
    public const VALIDATION_PENDING = 'PENDING';

    public const VALIDATION_VALID = 'VALID';

    public const VALIDATION_INVALID = 'INVALID';

    public const VALIDATION_SKIPPED = 'SKIPPED';

    public const RESULT_SUCCEEDED = 'SUCCEEDED';

    public const RESULT_FAILED = 'FAILED';

    public const RESULT_SKIPPED = 'SKIPPED';

    protected $table = 'import_rows';

    /**
     * @var list<string>
     */
    protected $fillable = [
        'job_id',
        'source_row',
        'external_key',
        'raw_json',
        'normalized_json',
        'preview_json',
        'validation_status',
        'action',
        'error_code',
        'error_field',
        'error_message',
        'entity_type',
        'entity_id',
        'result_status',
        'retryable',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'source_row' => 'integer',
            'raw_json' => 'array',
            'normalized_json' => 'array',
            'preview_json' => 'array',
            'entity_id' => 'integer',
            'retryable' => 'boolean',
        ];
    }

    /** @return BelongsTo<ImportJob, $this> */
    public function job(): BelongsTo
    {
        return $this->belongsTo(ImportJob::class, 'job_id');
    }
}
