<?php

declare(strict_types=1);

namespace Tests\Unit\Workflow;

use App\Modules\Workflow\Services\PublishedTemplateVersionService;
use App\Modules\Workflow\Services\TemplateService;
use Illuminate\Database\QueryException;
use PDOException;
use ReflectionMethod;
use Tests\TestCase;

final class PublishedTemplateVersionServiceTest extends TestCase
{
    public function test_postgres_unique_violation_is_retryable_only_for_workflow_templates(): void
    {
        $service = new PublishedTemplateVersionService(app(TemplateService::class));
        $classifier = new ReflectionMethod(PublishedTemplateVersionService::class, 'isVersionUniqueViolation');

        $templateConflict = new QueryException(
            'pgsql',
            'insert into "workflow_templates" ("code", "version") values (?, ?)',
            ['appeal', 2],
            new PDOException('SQLSTATE[23505]: Unique violation: duplicate key value violates unique constraint "workflow_templates_tenant_code_version_unique"', 23505),
        );

        $unrelatedConflict = new QueryException(
            'pgsql',
            'insert into "workflow_cases" ("code", "version") values (?, ?)',
            ['appeal', 2],
            new PDOException('SQLSTATE[23505]: Unique violation: duplicate key value violates unique constraint "workflow_cases_tenant_code_version_unique"', 23505),
        );

        $this->assertSame('23505', (string) $templateConflict->getCode());
        $this->assertTrue($classifier->invoke($service, $templateConflict));
        $this->assertFalse($classifier->invoke($service, $unrelatedConflict));
    }
}
