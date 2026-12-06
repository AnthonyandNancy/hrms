<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Modules\Organization\Contracts\OrganizationBootstrap;
use App\Modules\Organization\Services\OrganizationBootstrapService;

/**
 * Role presets resolve organization anchors against the company's root org
 * unit. The installer creates it before seeding presets; tests that seed
 * presets directly must establish the same precondition instead of relying
 * on a scope-less fixed grant.
 */
trait SeedsRootOrgUnit
{
    protected function seedRootOrgUnit(): int
    {
        $bootstrap = app(OrganizationBootstrap::class) instanceof OrganizationBootstrapService
            ? app(OrganizationBootstrapService::class)->ensureCompanyWithRoot('TEST', 'Synthetic company', 'CN', 'Asia/Shanghai', 'CNY')
            : ['root_org_unit_id' => 1];

        return (int) $bootstrap['root_org_unit_id'];
    }
}
