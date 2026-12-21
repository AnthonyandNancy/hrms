<?php

declare(strict_types=1);

namespace App\Modules\Time\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * @property int $id
 * @property int $employment_id
 * @property \Carbon\CarbonImmutable $business_date
 * @property int $minutes
 * @property string $status
 * @property int|null $case_id
 * @property int|null $payroll_run_id
 * @property \Carbon\CarbonImmutable|null $created_at
 */
final class OvertimeRecord extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = [
        'employment_id',
        'business_date',
        'minutes',
        'status',
        'case_id',
        'payroll_run_id',
        'created_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'business_date' => 'immutable_date:Y-m-d',
            'minutes' => 'integer',
            'payroll_run_id' => 'integer',
        ];
    }
}
