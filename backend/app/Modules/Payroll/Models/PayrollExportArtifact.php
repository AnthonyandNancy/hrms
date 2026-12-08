<?php

declare(strict_types=1);

namespace App\Modules\Payroll\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Append-only evidence of the actual bytes generated for a payroll export.
 * Retention may delete expired rows after legal holds have been considered.
 *
 * @property int $id
 * @property int $run_id
 * @property string $type
 * @property string $csv_sha256
 * @property int $generated_by
 * @property \Carbon\CarbonImmutable $generated_at
 * @property string $format_version
 * @property string $currency
 * @property bool $legal_hold
 */
final class PayrollExportArtifact extends Model
{
    public const CREATED_AT = null;

    public const UPDATED_AT = null;

    protected $table = 'payroll_export_artifacts';

    /** @var list<string> */
    protected $fillable = [
        'run_id',
        'type',
        'csv_sha256',
        'generated_by',
        'generated_at',
        'format_version',
        'currency',
        'legal_hold',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'generated_at' => 'immutable_datetime',
            'legal_hold' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        self::updating(function (): never {
            throw new \DomainException('Payroll export artifacts are append-only.');
        });
    }
}
