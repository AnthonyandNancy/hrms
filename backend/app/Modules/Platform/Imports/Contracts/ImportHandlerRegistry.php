<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Contracts;

use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportHandlerRegistrar;
use App\Modules\Platform\Imports\Support\ImportTemplateDefinition;
use App\Shared\Exceptions\NotFoundException;

/**
 * Platform-owned registry. Domain service providers register their own
 * handlers; Platform never imports a business module class.
 */
final class ImportHandlerRegistry implements ImportHandlerRegistrar
{
    /** @var array<string, ImportDomainHandler|\Closure():ImportDomainHandler> */
    private array $handlers = [];

    public function register(ImportDomainHandler $handler): void
    {
        $this->handlers[$handler->type()] = $handler;
    }

    public function registerLazy(string $type, \Closure $factory): void
    {
        $this->handlers[$type] = $factory;
    }

    public function get(string $type): ImportDomainHandler
    {
        $handler = $this->handlers[$type] ?? throw new NotFoundException;

        if ($handler instanceof \Closure) {
            $resolved = $handler();
            if (! $resolved instanceof ImportDomainHandler) {
                throw new \RuntimeException('Import handler factory returned an invalid handler.');
            }
            $this->handlers[$type] = $resolved;

            return $resolved;
        }

        return $handler;
    }

    public function has(string $type): bool
    {
        return isset($this->handlers[$type]);
    }

    /**
     * @return list<ImportDomainHandler>
     */
    public function all(): array
    {
        return array_map(fn (string $type): ImportDomainHandler => $this->get($type), array_keys($this->handlers));
    }

    /**
     * @return list<ImportTemplateDefinition>
     */
    public function templates(): array
    {
        return array_map(
            fn (string $type): ImportTemplateDefinition => new ImportTemplateDefinition(
                type: $this->get($type)->type(),
                label: $this->get($type)->label(),
                schemaVersion: $this->get($type)->schemaVersion(),
                capability: $this->get($type)->capability(),
                columns: $this->get($type)->columns(),
            ),
            array_keys($this->handlers),
        );
    }
}
