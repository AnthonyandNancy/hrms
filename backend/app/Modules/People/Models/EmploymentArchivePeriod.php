<?php

declare(strict_types=1);

namespace App\Modules\People\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Archived interval history. `archived_to` is exclusive; NULL means the
 * employment is still archived. Restoring closes the row and never deletes
 * it. A same-day archive -> restore -> archive reopens that date's row rather
 * than inserting a duplicate under the unique (employment_id, archived_from)
 * key; every action remains recorded in the audit trail.
 *
 * @property int $id
 * @property int $employment_id
 * @property string $archived_from
 * @property string|null $archived_to
 * @property int $archived_by
 * @property int|null $restored_by
 * @property string $archive_reason
 * @property string|null $restore_reason
 */
final class EmploymentArchivePeriod extends Model
{
    protected $table = 'employment_archive_periods';

    /**
     * @var list<string>
     */
    protected $fillable = [
        'employment_id',
        'archived_from',
        'archived_to',
        'archived_by',
        'restored_by',
        'archive_reason',
        'restore_reason',
        'recorded_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'employment_id' => 'integer',
            'archived_from' => 'immutable_date:Y-m-d',
            'archived_to' => 'immutable_date:Y-m-d',
            'archived_by' => 'integer',
            'restored_by' => 'integer',
            'recorded_at' => 'immutable_datetime',
        ];
    }
}
