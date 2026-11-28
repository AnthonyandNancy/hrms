<?php

declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

/**
 * Platform-owned registration seam. Domain service providers register their
 * handlers during boot; Platform never imports a business module class.
 */
interface ImportHandlerRegistrar
{
    public function register(ImportDomainHandler $handler): void;

    /**
     * Register by factory so module boot does not resolve domain services or
     * their singletons before tests/runtime have composed dependencies.
     *
     * @param  \Closure():ImportDomainHandler  $factory
     */
    public function registerLazy(string $type, \Closure $factory): void;
}
