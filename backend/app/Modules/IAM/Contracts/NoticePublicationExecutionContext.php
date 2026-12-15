<?php

declare(strict_types=1);

namespace App\Modules\IAM\Contracts;

interface NoticePublicationExecutionContext
{
    public function executorKind(): string;

    public function executorId(): string;

    public function isNonHuman(): bool;
}
