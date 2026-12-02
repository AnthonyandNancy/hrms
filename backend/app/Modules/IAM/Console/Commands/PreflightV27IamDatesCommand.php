<?php

declare(strict_types=1);

namespace App\Modules\IAM\Console\Commands;

use App\Shared\Authorization\IamDateShadowPreflight;
use Illuminate\Console\Command;

final class PreflightV27IamDatesCommand extends Command
{
    protected $signature = 'iam:preflight-v27-dates';

    protected $description = 'Read-only preflight of IAM TIMESTAMP-to-DATE shadow mappings (no writes)';

    public function handle(IamDateShadowPreflight $preflight): int
    {
        $result = $preflight->run();
        $this->line((string) json_encode(
            $result->report,
            JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR,
        ));

        return self::SUCCESS;
    }
}
