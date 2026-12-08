<?php

declare(strict_types=1);

namespace App\Modules\Time\Services;

use App\Modules\IAM\Contracts\Principal;

/** Identity captured at submission; all authority is resolved live by Authorizer. */
final readonly class AttendanceRecalculationPrincipal implements Principal
{
    public function __construct(private int $userId, private int $authVersion) {}

    public function userId(): int
    {
        return $this->userId;
    }

    public function authVersion(): int
    {
        return $this->authVersion;
    }

    public function employmentId(): ?int
    {
        return null;
    }

    public function isPrivileged(): bool
    {
        return false;
    }

    public function hasMfa(): bool
    {
        return false;
    }

    public function sessionId(): ?string
    {
        return null;
    }

    public function breakGlassGrantId(): ?int
    {
        return null;
    }
}
