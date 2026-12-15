<?php

declare(strict_types=1);

namespace App\Modules\Workflow\Services;

use App\Modules\Workflow\Contracts\PublishedTemplateVersionPort;
use App\Modules\Workflow\Models\WorkflowTemplate;
use App\Shared\Exceptions\ConflictException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

final class PublishedTemplateVersionService implements PublishedTemplateVersionPort
{
    public function __construct(private readonly TemplateService $templates) {}

    /**
     * @return array<string, mixed>|null
     */
    public function latestPublishedDefinition(string $code): ?array
    {
        $template = WorkflowTemplate::query()
            ->where('code', $code)
            ->where('status', 'PUBLISHED')
            ->orderByDesc('version')
            ->first();

        return $template instanceof WorkflowTemplate ? $template->definition_json : null;
    }

    /**
     * @param  array<string, mixed>  $definition
     */
    public function publishTemplateVersion(string $code, string $name, array $definition): int
    {
        for ($attempt = 0; $attempt < 3; $attempt++) {
            try {
                return DB::transaction(function () use ($code, $name, $definition): int {
                    $latest = WorkflowTemplate::query()
                        ->where('code', $code)
                        ->where('status', 'PUBLISHED')
                        ->orderByDesc('version')
                        ->lockForUpdate()
                        ->first();

                    if ($latest !== null && $latest->definition_json === $definition) {
                        return (int) $latest->id;
                    }

                    $version = ((int) WorkflowTemplate::query()
                        ->where('code', $code)
                        ->max('version')) + 1;

                    $template = $this->templates->create(0, [
                        'code' => $code,
                        'name' => $name,
                        'version' => max(1, $version),
                        'status' => 'PUBLISHED',
                        'definition' => $definition,
                    ]);

                    return (int) $template->id;
                });
            } catch (QueryException $exception) {
                if (! $this->isVersionUniqueViolation($exception)) {
                    throw $exception;
                }
            } catch (ConflictException $exception) {
                if (($exception->details()['reason'] ?? null) !== 'WORKFLOW_TEMPLATE_VERSION_IMMUTABLE') {
                    throw $exception;
                }
            }
        }

        throw new ConflictException(
            'A concurrent published workflow template version could not be allocated.',
            ['reason' => 'WORKFLOW_TEMPLATE_VERSION_CONFLICT', 'code' => $code],
        );
    }

    private function isVersionUniqueViolation(QueryException $exception): bool
    {
        $message = strtolower($exception->getMessage());

        return in_array((string) $exception->getCode(), ['23000', '23505'], true)
            && str_contains($message, 'workflow_templates');
    }
}
