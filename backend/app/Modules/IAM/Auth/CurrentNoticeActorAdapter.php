<?php

declare(strict_types=1);

namespace App\Modules\IAM\Auth;

use App\Modules\Engagement\Contracts\CurrentNoticeActor;
use App\Modules\IAM\Contracts\Principal;

final class CurrentNoticeActorAdapter implements CurrentNoticeActor
{
    public function __construct(private readonly AuthenticationContext $context) {}

    public function current(): ?Principal
    {
        return $this->context->principalOrNull();
    }
}
