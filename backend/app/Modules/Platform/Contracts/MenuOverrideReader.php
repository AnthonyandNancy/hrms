<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

/**
 * @deprecated IAM runtime authorization and catalog publication must not read
 *             menu overrides. menu_visible is display-only; use the published
 *             iam_pages state through IAM's page catalog instead.
 */
interface MenuOverrideReader
{
    /**
     * @return list<array{page_code: string, label: string|null, visible: bool, sort_order: int}>
     */
    public function overrides(): array;
}
