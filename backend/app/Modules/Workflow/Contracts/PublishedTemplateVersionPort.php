<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Contracts;

interface PublishedTemplateVersionPort
{
    /**
     * @return array<string, mixed>|null
     */
    public function latestPublishedDefinition(string $code): ?array;

    /**
     * Publish a new immutable version when the requested definition is not
     * already the latest published definition. Existing published versions
     * remain untouched.
     *
     * @param  array<string, mixed>  $definition
     */
    public function publishTemplateVersion(string $code, string $name, array $definition): int;
}
