<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Contracts;

use App\Modules\IAM\Contracts\Principal;

interface CurrentNoticeActor
{
    public function current(): ?Principal;
}
