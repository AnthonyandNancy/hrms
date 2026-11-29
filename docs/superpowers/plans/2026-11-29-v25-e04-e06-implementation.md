# V2.5 E04/E06 Grade Validation and Update Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reject unknown/inactive position grades and add a real `create|update` import mode across all nine import domains, with blank-means-unchanged and `__CLEAR__` explicit clearing.

**Architecture:** Platform owns the job `mode`, the shared blank/clear resolver and the mode-bound preview hash. Each domain handler resolves an existing object in `classify()` and applies only its allow-listed fields in `commit()` through the owning service. Position grade validation is a read-only catalogue lookup shared by import and manual writes.

**Tech Stack:** Laravel 13 / PHP 8.4, MySQL 8.4, Laravel Pint, PHPStan, PHPUnit, Vue 3.5 + TypeScript, Element Plus, Vitest, Playwright, OpenAPI 3.1.

**Spec:** `docs/superpowers/specs/2026-11-29-v25-e04-e06-design.md`

## Global Constraints

- Management actor and employee subject stay separate; no business SELF surface.
- Employee import never creates an IAM user, role or session.
- One writer per table; every write goes through the owning domain service.
- Migrations are forward-only anonymous classes; never edit a merged migration.
- Money stays integer minor units; rates are decimal strings; no PHP float.
- OpenAPI 3.1 is the contract; route, schema, generated client and tests move together.
- No new dependency and no second UI library.
- `__CLEAR__` is reserved; blank means unchanged in update mode.
- Unexecuted checks are `BLOCKED`, failures are `FAIL`, never `PASS`.
- Run PHP with `cd backend && ../.tools/php/php.exe -d memory_limit=1G ...` on this Windows host.
- Commit after each task; never squash unrelated work into a task.

---

### Task 1: Persist and validate import mode

**Files:**
- Create: `backend/database/migrations/2026_11_29_000300_add_mode_to_import_jobs.php`
- Modify: `backend/app/Modules/Platform/Imports/Models/ImportJob.php`
- Modify: `backend/app/Modules/Platform/Contracts/ImportContext.php`
- Modify: `backend/app/Modules/Platform/Imports/Services/ImportJobService.php`
- Modify: `backend/app/Modules/Platform/Imports/Http/Controllers/ImportController.php`
- Modify: `backend/app/Modules/Platform/Imports/Services/ImportValidationService.php`
- Modify: `backend/app/Modules/Platform/Imports/Services/ImportTemplateDefinition.php` (only if a mode field is needed for template text)
- Modify: `docs/openapi/openapi.yaml`
- Modify: `frontend/src/generated/api.ts` (regenerate, do not hand-edit)
- Modify: `frontend/src/modules/platform/imports/api.ts`
- Test: `backend/tests/Feature/Imports/ImportModeTest.php` (Add)
- Test: `frontend/tests/unit/importWizard.spec.ts`

**Interfaces:**
- Consumes: existing `ImportJobService::upload()` callers, `ImportContext` constructor.
- Produces:
  - `ImportJob::MODE_CREATE = 'create'`, `ImportJob::MODE_UPDATE = 'update'`
  - `ImportContext::__construct(AuthenticatedPrincipal $principal, int $jobId, string $businessDate, string $scopeHash, string $mode = 'create')` using a plain string so the contract layer does not depend on the Platform Imports model
  - `ImportJobService::upload(AuthenticatedPrincipal $principal, string $type, string $originalName, string $contents, string $businessDate, string $mode = ImportJob::MODE_CREATE): ImportJob`
  - `ImportJobService::template(string $type, string $format, string $mode = ImportJob::MODE_CREATE): array`
  - OpenAPI `ImportJob.mode: create|update`
  - Frontend `ImportJob.mode: 'create' | 'update'`, `uploadImportFile(type, file, mode, idempotencyKey)`, `downloadImportTemplate(type, format, mode)`

- [ ] **Step 1: Write the failing migration/model test**

```php
// backend/tests/Feature/Imports/ImportModeTest.php
declare(strict_types=1);

namespace Tests\Feature\Imports;

use App\Modules\Platform\Imports\Models\ImportJob;
use Illuminate\Support\Facades\Schema;
use Tests\Support\PeopleTestCase;

final class ImportModeTest extends PeopleTestCase
{
    public function test_import_jobs_have_a_mode_defaulting_to_create(): void
    {
        $this->assertTrue(Schema::hasColumn('import_jobs', 'mode'));
        $job = ImportJob::query()->create([
            'type' => 'employees',
            'schema_version' => 'v1',
            'format' => 'csv',
            'status' => ImportJob::STATUS_UPLOADED,
            'original_name' => 'synthetic.csv',
            'file_hash' => str_repeat('a', 64),
            'file_size' => 10,
            'uploaded_by' => 1,
        ]);
        $this->assertSame(ImportJob::MODE_CREATE, $job->refresh()->mode);
    }
}
```

- [ ] **Step 2: Run it and confirm it fails for the missing column**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter=ImportModeTest --colors=never`
Expected: FAIL because `mode` does not exist.

- [ ] **Step 3: Add the forward-only migration**

```php
// backend/database/migrations/2026_11_29_000300_add_mode_to_import_jobs.php
<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('import_jobs', function (Blueprint $table): void {
            $table->string('mode', 16)->default('create')->after('type');
            $table->index(['mode', 'status'], 'import_jobs_mode_status_idx');
        });
    }

    public function down(): void
    {
        Schema::table('import_jobs', function (Blueprint $table): void {
            $table->dropIndex('import_jobs_mode_status_idx');
            $table->dropColumn('mode');
        });
    }
};
```

- [ ] **Step 4: Add model constants and fillable**

```php
// inside ImportJob
public const MODE_CREATE = 'create';
public const MODE_UPDATE = 'update';
// add 'mode' to $fillable and add 'mode' => 'string' to casts
```

- [ ] **Step 5: Extend ImportContext**

```php
public function __construct(
    public AuthenticatedPrincipal $principal,
    public int $jobId,
    public string $businessDate,
    public string $scopeHash,
    public string $mode = 'create',
) {}
```

Import `App\Modules\Platform\Imports\Models\ImportJob` in `ImportContext.php`.

- [ ] **Step 6: Thread mode through service, controller and preview hash**

```php
// ImportJobService::upload signature
public function upload(
    AuthenticatedPrincipal $principal,
    string $type,
    string $originalName,
    string $contents,
    string $businessDate,
    string $mode = ImportJob::MODE_CREATE,
): ImportJob {
    if (! in_array($mode, [ImportJob::MODE_CREATE, ImportJob::MODE_UPDATE], true)) {
        throw new \App\Shared\Exceptions\ValidationException(
            ['mode' => ['导入模式必须是 create 或 update。']],
            'The import mode is invalid.',
            ['reason' => 'IMPORT_MODE_INVALID'],
        );
    }
    // ... existing body ...
    // add 'mode' => $mode to ImportJob::create([...])
}
```

```php
// ImportJobService::context()
return new ImportContext(
    principal: $principal,
    jobId: (int) $job->id,
    businessDate: $businessDate,
    scopeHash: hash('sha256', json_encode([
        'actor' => $principal->userId(),
        'type' => $job->type,
        'schema' => $job->schema_version,
        'file' => $job->file_hash,
        'mode' => $job->mode,
    ], JSON_THROW_ON_ERROR)),
    mode: (string) $job->mode,
);
```

```php
// ImportValidationService::preview() preview hash
$previewHash = hash('sha256', json_encode([
    'schema_version' => $handler->schemaVersion(),
    'file_hash' => $job->file_hash,
    'scope_hash' => $context->scopeHash,
    'mode' => $context->mode,
    'rows' => $preview['rows'],
], JSON_THROW_ON_ERROR));
```

```php
// ImportController::template
'mode' => ['nullable', 'string', 'in:create,update'],
// pass (string) ($data['mode'] ?? 'create') to $this->imports->template(...)
// set X-Import-Mode header

// ImportController::upload
'mode' => ['nullable', 'string', 'in:create,update'],
// pass (string) ($data['mode'] ?? 'create') as the sixth upload argument
```

Add `mode` to `jobPayload()` and to `preview['mode']`.

- [ ] **Step 7: Update OpenAPI and regenerate**

Add to `ImportJob` schema: `mode: {type: string, enum: [create, update]}`. Add `mode` query parameter to the template operation and `mode` multipart form field to `POST /v1/imports/jobs`. Then run:

```bash
node deploy/scripts/openapi-lint.mjs
pnpm openapi:generate
pnpm openapi:check
```

- [ ] **Step 8: Update the frontend API client**

```ts
export type ImportMode = 'create' | 'update'
export type ImportJob = { /* ...existing... */ mode: ImportMode }
// normaliseJob: mode: value.mode === 'update' ? 'update' : 'create'
export async function uploadImportFile(type: string, file: File, mode: ImportMode, idempotencyKey: string): Promise<ImportJob> {
  const body = new FormData()
  body.append('type', type)
  body.append('mode', mode)
  body.append('file', file, file.name)
  // existing axios call unchanged
}
export function importTemplateUrl(type: string, format: 'xlsx' | 'csv', mode: ImportMode): string {
  return `${apiBase().replace(/\/$/, '')}/imports/types/${encodeURIComponent(type)}/template?mode=${mode}&format=${format}`
}
```

Update `downloadImportTemplate` to accept and forward `mode`.

- [ ] **Step 9: Add controller tests for both modes**

```php
public function test_upload_persists_the_requested_mode_and_rejects_unknown_mode(): void
{
    // build a real import file with the employee template helper used by ImportPlatformTest
    $this->postJson('/v1/imports/jobs', [
        'type' => 'employees',
        'mode' => 'update',
        'file' => $this->syntheticEmployeeCsv(),
    ], ['Idempotency-Key' => 'mode-update'])->assertCreated()->assertJsonPath('data.mode', 'update');

    $this->postJson('/v1/imports/jobs', [
        'type' => 'employees',
        'mode' => 'replace-all',
        'file' => $this->syntheticEmployeeCsv(),
    ], ['Idempotency-Key' => 'mode-invalid'])->assertStatus(422);
}
```

Reuse the existing employee CSV fixture builder from `ImportPlatformTest`; extract it to `Tests\Support\ImportFileFixtures` in this step if it is private.

- [ ] **Step 10: Run the focused tests**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='ImportModeTest|ImportPlatformTest' --colors=never`
Expected: PASS.

Run: `cd frontend && pnpm exec vitest run tests/unit/importWizard.spec.ts`
Expected: PASS after Step 11's UI change; until then expected FAIL on the new signature.

- [ ] **Step 11: Update the ImportWizard mode selector**

```vue
<!-- add after the type select -->
<label class="import-wizard__label" for="import-mode">导入模式</label>
<ElSelect id="import-mode" v-model="mode" class="import-wizard__control" data-testid="import-mode">
  <ElOption label="新增" value="create" />
  <ElOption label="更新" value="update" />
</ElSelect>
<p v-if="mode === 'update'" class="import-wizard__hint">
  更新模式：空白单元格表示不修改；填写 __CLEAR__ 表示清空可空字段。
</p>
```

```ts
const mode = ref<ImportMode>('create')
// downloadTemplate(): downloadImportTemplate(selectedType.value, format.value, mode.value)
// uploadAndValidate(): uploadImportFile(selectedType.value, selectedFile.value, mode.value, ...)
```

- [ ] **Step 12: Commit**

```bash
git add backend/database/migrations/2026_11_29_000300_add_mode_to_import_jobs.php \
  backend/app/Modules/Platform/Imports backend/app/Modules/Platform/Contracts/ImportContext.php \
  backend/tests/Feature/Imports/ImportModeTest.php \
  docs/openapi/openapi.yaml frontend/src/generated/api.ts \
  frontend/src/modules/platform/imports/api.ts frontend/src/shared/ui/ImportWizard.vue \
  frontend/tests/unit/importWizard.spec.ts
git commit -m "feat(import): persist and validate create/update mode"
```

---

### Task 2: Shared blank/clear resolver

**Files:**
- Create: `backend/app/Modules/Platform/Contracts/Concerns/ResolvesImportUpdates.php`
- Modify: `backend/app/Modules/Platform/Contracts/ImportRowException.php` (only if a named constructor is needed)
- Test: `backend/tests/Unit/Platform/ImportUpdateResolverTest.php` (Add)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `ResolvesImportUpdates::importIntent(array $row, string $key, bool $required): ImportIntent`
  - `ImportIntent` readonly class with `kind` (`absent|value|clear`), `value` (?string), and static factories `absent()`, `value(string)`, `clear()`.
  - Stable error codes `IMPORT_CLEAR_IN_CREATE`, `IMPORT_CLEAR_NOT_ALLOWED`, `IMPORT_VALUE_REQUIRED`.

- [ ] **Step 1: Write the failing resolver test**

```php
// backend/tests/Unit/Platform/ImportUpdateResolverTest.php
declare(strict_types=1);

namespace Tests\Unit\Platform;

use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use PHPUnit\Framework\TestCase;

final class ImportUpdateResolverTest extends TestCase
{
    private object $resolver;

    protected function setUp(): void
    {
        $this->resolver = new class {
            use ResolvesImportUpdates;
            public function intent(array $row, string $key, bool $required, string $mode): ImportUpdateIntent
            {
                return $this->importIntent($row, $key, $required, $mode);
            }
        };
    }

    public function test_blank_is_absent_and_text_is_a_value(): void
    {
        $this->assertSame('absent', $this->resolver->intent(['name' => '  '], 'name', false, 'update')->kind);
        $this->assertSame('value', $this->resolver->intent(['name' => 'Synthetic'], 'name', false, 'update')->kind);
        $this->assertSame('Synthetic', $this->resolver->intent(['name' => 'Synthetic'], 'name', false, 'update')->value);
    }

    public function test_clear_marker_is_only_valid_in_update_mode(): void
    {
        $this->assertSame('clear', $this->resolver->intent(['name' => '__CLEAR__'], 'name', false, 'update')->kind);

        $this->expectException(ImportRowException::class);
        $this->resolver->intent(['name' => '__CLEAR__'], 'name', false, 'create');
    }

    public function test_required_field_cannot_be_cleared(): void
    {
        $this->expectException(ImportRowException::class);
        $this->resolver->intent(['name' => '__CLEAR__'], 'name', true, 'update');
    }
}
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter=ImportUpdateResolverTest --colors=never`
Expected: FAIL because `ResolvesImportUpdates` and `ImportUpdateIntent` do not exist.

- [ ] **Step 3: Implement the intent value object**

```php
// backend/app/Modules/Platform/Contracts/ImportUpdateIntent.php
declare(strict_types=1);

namespace App\Modules\Platform\Contracts;

final readonly class ImportUpdateIntent
{
    private function __construct(public string $kind, public ?string $value) {}

    public static function absent(): self { return new self('absent', null); }

    public static function value(string $value): self { return new self('value', $value); }

    public static function clear(): self { return new self('clear', null); }
}
```

- [ ] **Step 4: Implement the trait**

```php
// backend/app/Modules/Platform/Contracts/Concerns/ResolvesImportUpdates.php
declare(strict_types=1);

namespace App\Modules\Platform\Contracts\Concerns;

use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;

trait ResolvesImportUpdates
{
    /** @param array<string, string> $row */
    protected function importIntent(array $row, string $key, bool $required, string $mode): ImportUpdateIntent
    {
        $raw = trim((string) ($row[$key] ?? ''));
        if ($raw === '') {
            return ImportUpdateIntent::absent();
        }
        if ($raw === '__CLEAR__') {
            if ($mode !== 'update') {
                throw new ImportRowException('IMPORT_CLEAR_IN_CREATE', $key, '新增模式不能使用 __CLEAR__ 清空字段。');
            }
            if ($required) {
                throw new ImportRowException('IMPORT_CLEAR_NOT_ALLOWED', $key, '必填字段不能清空。');
            }
            return ImportUpdateIntent::clear();
        }
        return ImportUpdateIntent::value($raw);
    }
}
```

- [ ] **Step 5: Run the test**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter=ImportUpdateResolverTest --colors=never`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/Modules/Platform/Contracts/ImportUpdateIntent.php \
  backend/app/Modules/Platform/Contracts/Concerns/ResolvesImportUpdates.php \
  backend/tests/Unit/Platform/ImportUpdateResolverTest.php
git commit -m "feat(import): add blank and explicit-clear intent resolver"
```

---

### Task 3: E04 grade catalogue validation

**Files:**
- Modify: `backend/app/Modules/Organization/Services/PositionCatalogService.php`
- Modify: `backend/app/Modules/Organization/Http/Controllers/PositionController.php`
- Modify: `backend/app/Modules/Organization/Imports/PositionImportHandler.php`
- Test: `backend/tests/Feature/Organization/PositionGradeValidationTest.php` (Add)
- Test: `backend/tests/Feature/Imports/OrganizationImportHandlersTest.php`

**Interfaces:**
- Consumes: `PositionGrade` model.
- Produces: `PositionCatalogService::assertActiveGrade(?string $code): ?PositionGrade` throwing `ValidationException` with reason `POSITION_GRADE_NOT_FOUND`.

- [ ] **Step 1: Write the failing test**

```php
// backend/tests/Feature/Organization/PositionGradeValidationTest.php
declare(strict_types=1);

namespace Tests\Feature\Organization;

use Tests\Support\PeopleTestCase;

final class PositionGradeValidationTest extends PeopleTestCase
{
    public function test_position_create_rejects_an_unknown_grade(): void
    {
        $this->postJson('/v1/positions', [
            'code' => 'POS-UNKNOWN-GRADE',
            'title' => '合成未知职级岗位',
            'grade' => 'NOT-A-GRADE',
            'valid_from' => '2026-12-01',
        ], ['Idempotency-Key' => 'position-unknown-grade'])
            ->assertStatus(422)
            ->assertJsonPath('data.reason', 'POSITION_GRADE_NOT_FOUND');

        $this->assertDatabaseMissing('positions', ['code' => 'POS-UNKNOWN-GRADE']);
    }
}
```

- [ ] **Step 2: Run it and confirm it fails by persisting the row**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter=PositionGradeValidationTest --colors=never`
Expected: FAIL because the position is created with an arbitrary grade.

- [ ] **Step 3: Implement the catalogue check**

```php
// PositionCatalogService
public function assertActiveGrade(?string $code): ?\App\Modules\Organization\Models\PositionGrade
{
    if ($code === null || trim($code) === '') {
        return null;
    }

    $grade = \App\Modules\Organization\Models\PositionGrade::query()
        ->where('code', trim($code))
        ->where('active', true)
        ->first();

    if ($grade === null) {
        throw new \App\Shared\Exceptions\ValidationException(
            ['grade' => ['职级不存在或已停用。']],
            'The position grade is unknown or inactive.',
            ['reason' => 'POSITION_GRADE_NOT_FOUND'],
        );
    }

    return $grade;
}
```

Call it from `PositionController::store` and `update` before the command runs, and from `PositionImportHandler::normalize` (through a new `PositionCatalogService` constructor dependency). In the import handler, convert the `ValidationException` into `ImportRowException('POSITION_GRADE_NOT_FOUND', 'grade', '职级不存在或已停用。')` so preview stays zero-write.

- [ ] **Step 4: Update the handler test and add unknown/inactive cases**

```php
public function test_unknown_and_inactive_grades_are_rejected_without_writes(): void
{
    $before = $this->businessCounts();
    try {
        $this->positionHandler()->normalize([
            'code' => 'IMPORT-GRADE-BAD', 'title' => '合成岗位',
            'org_unit_code' => '', 'grade' => 'NO-SUCH-GRADE',
            'headcount_limit' => '', 'valid_from' => '2026-12-01', 'valid_to' => '',
        ], $this->context());
        $this->fail('An unknown grade must be rejected.');
    } catch (\App\Modules\Platform\Contracts\ImportRowException $exception) {
        $this->assertSame('POSITION_GRADE_NOT_FOUND', $exception->errorCode);
        $this->assertSame('grade', $exception->field);
    }
    $this->assertSame($before, $this->businessCounts());
}
```

- [ ] **Step 5: Run both focused suites**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='PositionGradeValidationTest|OrganizationImportHandlersTest' --colors=never`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/Modules/Organization/Services/PositionCatalogService.php \
  backend/app/Modules/Organization/Http/Controllers/PositionController.php \
  backend/app/Modules/Organization/Imports/PositionImportHandler.php \
  backend/tests/Feature/Organization/PositionGradeValidationTest.php \
  backend/tests/Feature/Imports/OrganizationImportHandlersTest.php
git commit -m "feat(org): reject unknown and inactive position grades"
```

---

### Task 4: Employee and department update import

**Files:**
- Modify: `backend/app/Modules/People/Imports/EmployeeImportHandler.php`
- Modify: `backend/app/Modules/People/Contracts/PeopleDirectory.php`
- Modify: `backend/app/Modules/People/Services/PeopleDirectoryService.php`
- Modify: `backend/app/Modules/People/Services/PersonService.php`
- Modify: `backend/app/Modules/Organization/Imports/DepartmentImportHandler.php`
- Test: `backend/tests/Feature/Imports/EmployeeUpdateImportTest.php` (Add)
- Test: `backend/tests/Feature/Imports/DepartmentUpdateImportTest.php` (Add)

**Interfaces:**
- Consumes: `ResolvesImportUpdates`, `ImportContext::$mode`.
- Produces:
  - `PeopleDirectory::personForEmployment(int $employmentId): ?array{person_id:int, legal_name:string, email:?string, mobile:?string}`
  - `PersonService::revise(int $personId, array $changes, int $actorUserId): Person`
  - `EmployeeImportHandler` classify returns `action=update` for an existing employee number in update mode.
  - `DepartmentImportHandler` classify returns `action=update` for an existing code in update mode.

- [ ] **Step 1: Write the failing employee update test**

```php
// backend/tests/Feature/Imports/EmployeeUpdateImportTest.php
declare(strict_types=1);

namespace Tests\Feature\Imports;

use Illuminate\Support\Facades\DB;
use Tests\Support\PeopleTestCase;

final class EmployeeUpdateImportTest extends PeopleTestCase
{
    public function test_update_mode_changes_only_supplied_profile_fields(): void
    {
        $employment = $this->employee('UP-0001', 'Synthetic Before');
        DB::table('people')->where('id', $employment->person_id)->update([
            'legal_name' => 'Synthetic Before', 'email' => 'before@example.test', 'mobile' => '13800000001',
        ]);

        $context = $this->contextWithMode('update');
        $normalized = $this->employeeHandler()->normalize([
            'employee_no' => 'UP-0001',
            'legal_name' => 'Synthetic After',
            'email' => '',
            'mobile' => '__CLEAR__',
            'org_unit_code' => $this->scenario()->orgUnit('UP-ORG', null, '合成更新部门')->code,
            'position_code' => '',
            'hire_date' => '2026-01-01',
            'employment_type' => 'FULL_TIME',
            'work_location' => '',
            'salary_minor' => '',
            'currency' => '',
        ], $context);

        $preview = $this->employeeHandler()->classify($normalized, $context);
        $this->assertSame('update', $preview['action']);

        $this->employeeHandler()->commit($normalized, $context);
        $person = DB::table('people')->where('id', $employment->person_id)->first();
        $this->assertSame('Synthetic After', $person->legal_name);
        $this->assertSame('before@example.test', $person->email);
        $this->assertNull($person->mobile);
        $this->assertSame(0, DB::table('users')->where('username', 'UP-0001')->count());
    }
}
```

Add `contextWithMode(string $mode): ImportContext` to `PeopleTestCase`:

```php
protected function contextWithMode(string $mode): \App\Modules\Platform\Contracts\ImportContext
{
    $base = $this->context();
    return new \App\Modules\Platform\Contracts\ImportContext(
        principal: $base->principal,
        jobId: $base->jobId,
        businessDate: $base->businessDate,
        scopeHash: $base->scopeHash,
        mode: $mode,
    );
}
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter=EmployeeUpdateImportTest --colors=never`
Expected: FAIL because `classify()` returns `skipped` and no update occurs.

- [ ] **Step 3: Add the person read/write seam**

```php
// PeopleDirectory
/** @return array{person_id:int, legal_name:string, email:?string, mobile:?string}|null */
public function personForEmployment(int $employmentId): ?array;
```

```php
// PersonService
public function revise(int $personId, array $changes, int $actorUserId): Person
{
    return DB::transaction(function () use ($personId, $changes, $actorUserId): Person {
        $person = Person::query()->whereKey($personId)->lockForUpdate()->first();
        if ($person === null) { throw new NotFoundOrForbiddenException; }
        $before = $person->only(['legal_name', 'email', 'mobile']);
        $allowed = array_intersect_key($changes, array_flip(['legal_name', 'email', 'mobile']));
        $person->forceFill($allowed)->save();
        $this->audit->record($actorUserId, 'people.person.revised', 'person', $personId, $before, $person->only(['legal_name', 'email', 'mobile']));
        return $person->refresh();
    });
}
```

- [ ] **Step 4: Implement employee update branch**

```php
// EmployeeImportHandler::normalize
if ($context->mode === 'update') {
    $existing = $this->people->employmentIdByEmployeeNo($employeeNo);
    if ($existing === null) {
        throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '更新模式下员工编号必须存在。');
    }
    $name = $this->importIntent($row, 'legal_name', false, $context->mode);
    $email = $this->importIntent($row, 'email', false, $context->mode);
    $mobile = $this->importIntent($row, 'mobile', false, $context->mode);
    return [
        'employee_no' => $employeeNo,
        'employment_id' => $existing,
        'person_id' => (int) $this->people->personForEmployment($existing)['person_id'],
        'name_intent' => $name, 'email_intent' => $email, 'mobile_intent' => $mobile,
    ];
}
// create mode keeps the current body unchanged
```

```php
// EmployeeImportHandler::classify update branch
if ($context->mode === 'update') {
    $old = $this->people->personForEmployment((int) $normalized['employment_id']);
    return [
        'action' => 'update',
        'summary' => ['old' => $old, 'new' => $this->intentSummary($normalized)],
        'conflicts' => [],
    ];
}
```

```php
// EmployeeImportHandler::commit update branch
if ($context->mode === 'update') {
    $changes = [];
    foreach (['name_intent' => 'legal_name', 'email_intent' => 'email', 'mobile_intent' => 'mobile'] as $intentKey => $column) {
        $intent = $normalized[$intentKey];
        if ($intent->kind === 'value') { $changes[$column] = $intent->value; }
        if ($intent->kind === 'clear') { $changes[$column] = null; }
    }
    if ($changes === []) {
        return ['action' => 'skipped', 'entity_type' => 'person', 'entity_id' => (int) $normalized['person_id'], 'warnings' => ['没有需要更新的字段。']];
    }
    $person = $this->peopleWriter->revise((int) $normalized['person_id'], $changes, $context->principal->userId());
    return ['action' => 'update', 'entity_type' => 'person', 'entity_id' => (int) $person->id];
}
```

Inject `PersonService $peopleWriter` into the handler constructor and register it in the People service provider like the other handler dependencies.

- [ ] **Step 5: Implement department update branch the same way**

`DepartmentImportHandler::normalize` in update mode requires `code` to exist; allowed intents are `name` (non-nullable) and `manager_employee_no` (nullable, resolved through the people contract). `commit` calls `OrgUnitService::revise()`. Reject `parent_code`, `type`, `valid_from`, `valid_to` changes in update mode with `IMPORT_FIELD_NOT_UPDATABLE`.

- [ ] **Step 6: Write the failing department test**

```php
public function test_department_update_changes_name_and_manager_only(): void
{
    $unit = $this->scenario()->orgUnit('UP-DEPT', null, '旧部门名');
    $context = $this->contextWithMode('update');
    $normalized = $this->departmentHandler()->normalize([
        'code' => 'UP-DEPT', 'name' => '新部门名', 'parent_code' => '',
        'type' => 'DEPARTMENT', 'valid_from' => '2026-01-01', 'valid_to' => '',
        'manager_employee_no' => '__CLEAR__',
    ], $context);
    $this->assertSame('update', $this->departmentHandler()->classify($normalized, $context)['action']);
    $this->departmentHandler()->commit($normalized, $context);
    $this->assertSame('新部门名', (string) DB::table('org_units')->where('id', $unit->id)->value('name'));
    $this->assertNull(DB::table('org_units')->where('id', $unit->id)->value('manager_employment_id'));
}
```

- [ ] **Step 7: Run both suites**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='EmployeeUpdateImportTest|DepartmentUpdateImportTest|ImportPlatformTest' --colors=never`
Expected: PASS; create-mode tests remain green.

- [ ] **Step 8: Commit**

```bash
git add backend/app/Modules/People backend/app/Modules/Organization/Imports/DepartmentImportHandler.php \
  backend/tests/Feature/Imports/EmployeeUpdateImportTest.php \
  backend/tests/Feature/Imports/DepartmentUpdateImportTest.php \
  backend/tests/Support/PeopleTestCase.php
git commit -m "feat(import): add employee and department update mode"
```

---

### Task 5: Position, contract and candidate update import

**Files:**
- Modify: `backend/app/Modules/Organization/Imports/PositionImportHandler.php`
- Modify: `backend/app/Modules/People/Imports/ContractImportHandler.php`
- Modify: `backend/app/Modules/Talent/Imports/CandidateImportHandler.php`
- Modify: `backend/app/Modules/Talent/Services/RecruitmentService.php`
- Test: `backend/tests/Feature/Imports/PositionUpdateImportTest.php` (Add)
- Test: `backend/tests/Feature/Imports/ContractUpdateImportTest.php` (Add)
- Test: `backend/tests/Feature/Imports/CandidateUpdateImportTest.php` (Add)

**Interfaces:**
- Consumes: `ImportUpdateIntent`, `ImportContext::$mode`, `PositionService::revise()`, `ContractLifecycleService::amend()`, `RecruitmentService`.
- Produces: each handler returns `action=update`; each commit returns `action=update` with the persisted `entity_type`/`entity_id`.

- [ ] **Step 1: Write the three failing tests**

```php
// PositionUpdateImportTest
public function test_update_mode_changes_title_grade_and_headcount_only(): void
{
    $grade = $this->postJson('/v1/positions/grades', [
        'code' => 'UP-P6', 'name' => '合成六级', 'level' => 6,
    ], ['Idempotency-Key' => 'up-grade-p6'])->assertCreated()->json('data');
    $position = $this->postJson('/v1/positions', [
        'code' => 'UP-POS', 'title' => '旧岗位', 'grade' => 'UP-P6', 'headcount_limit' => 2,
        'valid_from' => '2026-01-01',
    ], ['Idempotency-Key' => 'up-pos'])->assertCreated()->json('data');

    $normalized = $this->positionHandler()->normalize([
        'code' => 'UP-POS', 'title' => '新岗位', 'org_unit_code' => '',
        'grade' => 'UP-P6', 'headcount_limit' => '5',
        'valid_from' => '2026-01-01', 'valid_to' => '',
    ], $this->contextWithMode('update'));

    $this->assertSame('update', $this->positionHandler()->classify($normalized, $this->contextWithMode('update'))['action']);
    $this->positionHandler()->commit($normalized, $this->contextWithMode('update'));
    $this->assertDatabaseHas('positions', ['id' => (int) $position['id'], 'title' => '新岗位', 'headcount_limit' => 5]);
    $this->assertSame('UP-P6', (string) DB::table('positions')->where('id', (int) $position['id'])->value('grade'));
}
```

```php
// ContractUpdateImportTest
public function test_update_mode_amends_a_draft_contract_only(): void
{
    $employment = $this->employee('UP-C-0001', 'Synthetic Contract');
    $contract = $this->postJson('/v1/employments/'.$employment->id.'/contracts', [
        'contract_no' => 'UP-CT-001', 'contract_type' => 'FIXED_TERM',
        'valid_from' => '2026-01-01', 'valid_to' => '2026-12-31', 'status' => 'DRAFT',
    ], ['Idempotency-Key' => 'up-contract'])->assertCreated()->json('data');

    $normalized = $this->contractHandler()->normalize([
        'employee_no' => 'UP-C-0001', 'contract_no' => 'UP-CT-001',
        'contract_type' => 'FIXED_TERM', 'valid_from' => '2026-01-01',
        'valid_to' => '2027-06-30', 'notes' => '合成更新备注',
    ], $this->contextWithMode('update'));

    $this->assertSame('update', $this->contractHandler()->classify($normalized, $this->contextWithMode('update'))['action']);
    $this->contractHandler()->commit($normalized, $this->contextWithMode('update'));
    $this->assertSame('2027-06-30', (string) DB::table('employment_contracts')->where('id', (int) $contract['id'])->value('valid_to'));
}
```

```php
// CandidateUpdateImportTest
public function test_update_mode_changes_profile_fields_but_not_stage(): void
{
    $candidate = $this->postJson('/v1/recruitment/candidates', [
        'display_name' => '旧候选人', 'email' => 'old@example.test', 'source' => '招聘网站',
    ], ['Idempotency-Key' => 'up-candidate'])->assertCreated()->json('data');

    $normalized = $this->candidateHandler()->normalize([
        'display_name' => '新候选人', 'email' => 'old@example.test', 'mobile' => '',
        'source' => '内部推荐', 'requisition_code' => '', 'notes' => '',
    ], $this->contextWithMode('update'));

    $this->assertSame('update', $this->candidateHandler()->classify($normalized, $this->contextWithMode('update'))['action']);
    $this->candidateHandler()->commit($normalized, $this->contextWithMode('update'));
    $this->assertDatabaseHas('candidates', ['id' => (int) $candidate['candidate_id'], 'display_name' => '新候选人', 'source' => '内部推荐']);
}
```

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='PositionUpdateImportTest|ContractUpdateImportTest|CandidateUpdateImportTest' --colors=never`
Expected: FAIL because each handler returns `skipped` for an existing key.

- [ ] **Step 3: Implement the three update branches**

For each handler:

```php
// classify(), update mode
if ($context->mode === 'update') {
    $existing = /* the owning lookup by code/number/contact */;
    if ($existing === null) {
        throw new ImportRowException('<DOMAIN>_NOT_FOUND', '<key>', '更新模式下目标对象必须存在。');
    }
    return [
        'action' => 'update',
        'summary' => ['old' => $this->existingSummary($existing), 'new' => $this->intentSummary($normalized)],
        'conflicts' => [],
    ];
}
```

```php
// commit(), update mode
if ($context->mode === 'update') {
    $changes = $this->resolvedChanges($normalized); // only allow-listed keys
    if ($changes === []) {
        return ['action' => 'skipped', 'entity_type' => '<type>', 'entity_id' => (int) $existing->id, 'warnings' => ['没有需要更新的字段。']];
    }
    $updated = $this->service-><owning method>($existing->id, $changes, $context->principal->userId());
    return ['action' => 'update', 'entity_type' => '<type>', 'entity_id' => (int) $updated['id'] ?? (int) $updated->id];
}
```

Allowed update changes per handler:

- Position: `title`, `grade`, `headcount_limit`. Reject `org_unit_code`, `valid_from`, `valid_to` when supplied in update mode with `IMPORT_FIELD_NOT_UPDATABLE`.
- Contract: only a `DRAFT` contract; allowed `valid_to`, `notes`. Reject employee/type/valid_from changes. Non-draft → `CONTRACT_NOT_DRAFT`.
- Candidate: `display_name`, `email`, `mobile`, `source`. Converted candidate (`employee_id` not null) → `CANDIDATE_ALREADY_CONVERTED`.

- [ ] **Step 4: Add `RecruitmentService::updateCandidate()`**

```php
public function updateCandidate(int $actorUserId, int $candidateId, array $changes): array
{
    return DB::transaction(function () use ($actorUserId, $candidateId, $changes): array {
        $candidate = Candidate::query()->whereKey($candidateId)->lockForUpdate()->first();
        if ($candidate === null) { throw new NotFoundOrForbiddenException; }
        if ($candidate->employee_id !== null) {
            throw new ConflictException('A converted candidate cannot be updated.', ['reason' => 'CANDIDATE_ALREADY_CONVERTED']);
        }
        $before = $candidate->only(['display_name', 'email', 'mobile', 'source']);
        $candidate->forceFill(array_intersect_key($changes, $before))->save();
        $this->audit->record($actorUserId, 'recruitment.candidate.updated', 'candidate', $candidateId, $before, $candidate->only(array_keys($before)));
        return $candidate->refresh()->toArray();
    });
}
```

- [ ] **Step 5: Run the three suites plus the existing create-mode handler suites**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='PositionUpdateImportTest|ContractUpdateImportTest|CandidateUpdateImportTest|OrganizationImportHandlersTest|ContractImportHandlerTest|CandidateImportHandlerTest' --colors=never`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/Modules/Organization/Imports/PositionImportHandler.php \
  backend/app/Modules/People/Imports/ContractImportHandler.php \
  backend/app/Modules/Talent/Imports/CandidateImportHandler.php \
  backend/app/Modules/Talent/Services/RecruitmentService.php \
  backend/tests/Feature/Imports/PositionUpdateImportTest.php \
  backend/tests/Feature/Imports/ContractUpdateImportTest.php \
  backend/tests/Feature/Imports/CandidateUpdateImportTest.php
git commit -m "feat(import): add position, contract and candidate update mode"
```

---

### Task 6: Punch, leave-opening, compensation and benefit update import

**Files:**
- Modify: `backend/app/Modules/Time/Imports/PunchImportHandler.php`
- Modify: `backend/app/Modules/Time/Imports/LeaveOpeningImportHandler.php`
- Modify: `backend/app/Modules/Payroll/Imports/CompensationImportHandler.php`
- Modify: `backend/app/Modules/Payroll/Imports/BenefitImportHandler.php`
- Modify: `backend/app/Modules/Time/Services/PunchService.php` (only if no same-key correction method exists)
- Modify: `backend/app/Modules/Time/Services/LeaveLedgerService.php` (only if no same-source-key adjustment exists)
- Test: `backend/tests/Feature/Imports/PunchUpdateImportTest.php` (Add)
- Test: `backend/tests/Feature/Imports/LeaveOpeningUpdateImportTest.php` (Add)
- Test: `backend/tests/Feature/Imports/CompensationUpdateImportTest.php` (Add)
- Test: `backend/tests/Feature/Imports/BenefitUpdateImportTest.php` (Add)

**Interfaces:**
- Consumes: existing external keys and owning services.
- Produces: update-mode `action=update` for all four domains; stable errors `PUNCH_NOT_FOUND`, `LEAVE_LEDGER_ENTRY_NOT_FOUND`, `COMPENSATION_NOT_FOUND`, `BENEFIT_ENROLLMENT_NOT_FOUND`, `BENEFIT_NOT_UPDATABLE`.

- [ ] **Step 1: Write the four failing tests**

```php
// PunchUpdateImportTest
public function test_update_mode_corrects_a_punch_by_its_source_key(): void
{
    $this->employee('UP-P-0001', 'Synthetic Punch Update');
    $context = $this->contextWithMode('update');
    $row = [
        'employee_no' => 'UP-P-0001', 'punched_at' => '2026-12-01 09:00:00',
        'source' => 'IMPORT', 'source_key' => 'UP-PUNCH-0001',
    ];
    $create = $this->punchHandler()->normalize($row, $this->contextWithMode('create'));
    $this->punchHandler()->commit($create, $this->contextWithMode('create'));

    $normalized = $this->punchHandler()->normalize([...$row, 'punched_at' => '2026-12-01 09:05:00'], $context);
    $this->assertSame('update', $this->punchHandler()->classify($normalized, $context)['action']);
    $this->punchHandler()->commit($normalized, $context);
    $this->assertDatabaseHas('attendance_punches', ['source_key' => 'UP-PUNCH-0001', 'punched_at' => '2026-12-01 01:05:00']);
}
```

```php
// LeaveOpeningUpdateImportTest
public function test_update_mode_adjusts_the_same_opening_ledger_source(): void
{
    // use the existing leave type and employment fixtures from TimeImportHandlersTest
    // create 480 minutes, then update to 960 for source_id import:77:0007:ANNUAL
    // assert one GRANT ledger row for the source and the new amount
}
```

```php
// CompensationUpdateImportTest
public function test_update_mode_changes_an_unlocked_compensation_by_external_key(): void
{
    // use CompensationImportHandlerTest fixtures; create, then update salary_minor and effective_from
    // assert one compensation row updated in place (or a superseding version) and no duplicate
    // assert a published/locked payroll input rejects the update with COMPENSATION_LOCKED
}
```

```php
// BenefitUpdateImportTest
public function test_update_mode_changes_base_amount_but_never_a_reversed_transaction(): void
{
    // use BenefitImportHandlerTest fixtures; create enrollment, then update base_amount_cents
    // assert history append and exactly one active enrollment version
    // reverse a transaction, then attempt update of that transaction -> BENEFIT_NOT_UPDATABLE
}
```

Each test follows the same three assertions: `classify()->action === 'update'`, commit persists the intended change, and a replay with the same idempotency key performs no second write.

- [ ] **Step 2: Run them and confirm they fail**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='PunchUpdateImportTest|LeaveOpeningUpdateImportTest|CompensationUpdateImportTest|BenefitUpdateImportTest' --colors=never`
Expected: FAIL because existing-key classification is `skipped`.

- [ ] **Step 3: Implement the update branches**

For each domain, resolve the existing row by its stable external/source key inside `classify()` and `commit()`, apply only the allow-listed fields, and delegate to the owning service:

- Punch: allowed `punched_at`, `source`; same `source_key`; archive/terminated employment rejected.
- Leave opening: allowed `minutes`, `effective_date`; same `source_id`; append an ADJUST/REVERSE ledger entry rather than mutating history.
- Compensation: allowed `effective_from`, `base_salary_minor`, `currency`; reject if a published or calculated payroll snapshot references the record.
- Benefit: allowed `base_amount_cents`, `effective_from`; append an enrollment version; reject reversed transactions.

Every clear of a nullable field must be an explicit `__CLEAR__` and the resolved change must appear in the preview `new` summary.

- [ ] **Step 4: Run the four suites plus all existing import suites**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='PunchUpdateImportTest|LeaveOpeningUpdateImportTest|CompensationUpdateImportTest|BenefitUpdateImportTest|TimeImportHandlersTest|PayrollImportHandlersTest|ImportPlatformTest|ImportPlatformSecurityTest' --colors=never`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/Modules/Time/Imports backend/app/Modules/Payroll/Imports \
  backend/app/Modules/Time/Services backend/tests/Feature/Imports
git commit -m "feat(import): add punch, leave, compensation and benefit update mode"
```

---

### Task 7: Duplicate-key and clear-confirmation safeguards

**Files:**
- Modify: each of the nine handlers' `validateBatch()` methods
- Modify: `backend/app/Modules/Platform/Imports/Services/ImportValidationService.php`
- Modify: `frontend/src/shared/ui/ImportWizard.vue`
- Test: `backend/tests/Feature/Imports/ImportUpdateSafetyTest.php` (Add)
- Test: `frontend/tests/unit/importWizard.spec.ts`

**Interfaces:**
- Consumes: Task 2 resolver and Task 4–6 handler updates.
- Produces:
  - Batch error `IMPORT_DUPLICATE_KEY` for duplicate external keys within one update file.
  - Preview flag `requires_clear_confirmation: true` when any row clears a field.
  - UI blocks commit until the operator confirms the clear list.

- [ ] **Step 1: Write the failing duplicate-key test**

```php
public function test_two_rows_with_the_same_update_key_are_rejected_before_commit(): void
{
    $rows = [
        ['employee_no' => 'UP-DUP-1', 'display_name' => 'A', 'email' => 'a@example.test', 'mobile' => '', 'source' => '', 'requisition_code' => '', 'notes' => ''],
        ['employee_no' => 'UP-DUP-1', 'display_name' => 'B', 'email' => 'b@example.test', 'mobile' => '', 'source' => '', 'requisition_code' => '', 'notes' => ''],
    ];
    $errors = $this->candidateHandler()->validateBatch(
        array_map(static fn (array $row, int $index): array => [
            'source_row' => $index + 2, 'normalized' => $row, 'error' => null,
        ], $rows, array_keys($rows)),
        $this->contextWithMode('update'),
    );
    $this->assertSame('IMPORT_DUPLICATE_KEY', $errors[3]['code']);
}
```

- [ ] **Step 2: Run it and confirm it fails**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter=ImportUpdateSafetyTest --colors=never`
Expected: FAIL because update duplicates are not rejected.

- [ ] **Step 3: Implement duplicate detection and the clear flag**

```php
// each handler validateBatch(), update mode
$seen = [];
foreach ($entries as $entry) {
    if ($entry['normalized'] === null) continue;
    $key = (string) ($entry['normalized']['<business key>'] ?? '');
    if ($key === '') continue;
    if (isset($seen[$key])) {
        $errors[(int) $entry['source_row']] = ['field' => '<key>', 'message' => '同一文件内业务键重复。', 'code' => 'IMPORT_DUPLICATE_KEY'];
        $errors[$seen[$key]] = ['field' => '<key>', 'message' => '同一文件内业务键重复。', 'code' => 'IMPORT_DUPLICATE_KEY'];
        continue;
    }
    $seen[$key] = (int) $entry['source_row'];
}
```

```php
// ImportValidationService::preview()
$clearRows = array_values(array_filter($preview['rows'], static function (array $row): bool {
    return is_array($row['new'] ?? null) && (bool) ($row['new']['clears_any_field'] ?? false);
}));
$preview['requires_clear_confirmation'] = $clearRows !== [];
$preview['clear_rows'] = array_map(static fn (array $row): int => (int) $row['source_row'], $clearRows);
```

- [ ] **Step 4: Add the UI confirmation gate**

```ts
const clearConfirmed = ref(false)
const clearRowNumbers = computed(() => (job.value?.preview?.clearRows ?? []).join(', '))
const needsClearConfirmation = computed(() => job.value?.preview?.requiresClearConfirmation === true)
const canCommit = computed(
  () => job.value !== null
    && job.value.status === 'READY'
    && job.value.previewHash !== null
    && job.value.invalidRows === 0
    && (!needsClearConfirmation.value || clearConfirmed.value),
)
```

```vue
<el-alert
  v-if="needsClearConfirmation"
  type="warning"
  :closable="false"
  show-icon
  title="本次更新会清空部分字段"
  :description="`第 ${clearRowNumbers} 行包含显式清空，请确认后提交。`"
/>
<el-checkbox v-if="needsClearConfirmation" v-model="clearConfirmed" data-testid="import-clear-confirm">
  我确认这些字段将被清空
</el-checkbox>
```

- [ ] **Step 5: Run backend and frontend suites**

Run: `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='ImportUpdateSafetyTest|ImportPlatformTest' --colors=never`
Expected: PASS.

Run: `cd frontend && pnpm exec vitest run tests/unit/importWizard.spec.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/Modules backend/tests/Feature/Imports/ImportUpdateSafetyTest.php \
  frontend/src/shared/ui/ImportWizard.vue frontend/tests/unit/importWizard.spec.ts
git commit -m "feat(import): reject duplicate update keys and require clear confirmation"
```

---

### Task 8: Real browser E04/E06 acceptance

**Files:**
- Modify: `frontend/tests/e2e/real/employee-records.spec.ts`
- Modify: `frontend/tests/e2e/real/recruitment-workspace.spec.ts`
- Create: `frontend/tests/e2e/real/import-update.spec.ts`
- Modify: `scripts/seed_v25_release_fixtures.mjs` (only if a deterministic update fixture is needed)
- Test: `docs/evidence/v25/step13/` (new gate transcripts)

**Interfaces:**
- Consumes: Task 1–7.
- Produces: real browser evidence that update mode changes a value, preserves a blank field, clears a confirmed optional field and rejects an unknown grade.

- [ ] **Step 1: Write the failing real browser test**

```ts
// frontend/tests/e2e/real/import-update.spec.ts
import { expect, test } from '@playwright/test'

test('@real import update mode preserves blanks and applies a confirmed clear', async ({ page }) => {
  await page.goto('/hr/employees', { waitUntil: 'domcontentloaded' })
  await page.getByTestId('employee-import').click()
  await page.getByTestId('import-mode').click()
  await page.getByRole('option', { name: '更新' }).click()
  await page.locator('input[type=file]').setInputFiles('test-results/fixtures/employee-update.csv')
  await page.getByTestId('import-upload-validate').click()
  await expect(page.getByTestId('import-preview')).toContainText('更新')
  await expect(page.getByTestId('import-clear-confirm')).toBeVisible()
  await page.getByTestId('import-clear-confirm').check()
  await page.getByRole('button', { name: '确认提交导入' }).click()
  await expect(page.getByTestId('import-result')).toContainText('全部成功')
})
```

- [ ] **Step 2: Generate the deterministic fixture in the test setup**

```ts
// before the test body
import { mkdirSync, writeFileSync } from 'node:fs'
mkdirSync('test-results/fixtures', { recursive: true })
writeFileSync('test-results/fixtures/employee-update.csv', [
  '员工编号,姓名,部门编码,岗位编码,入职日期,雇佣类型,工作地点,基本工资(分),币种,邮箱,手机号',
  'DEMO-0002,Synthetic Updated,DEMO-ORG,,2020-02-01,FULL_TIME,HQ,,,kept@example.test,__CLEAR__',
].join('\n'))
```

Use the real employee number and org code present in the release fixture; if the clean stack uses `DEMO-0002` and the upgrade stack uses `E002`, read `process.env.HRMS_UPGRADE_EMPLOYEE_NO` as the existing time suite does.

- [ ] **Step 3: Add the unknown-grade browser assertion**

```ts
test('@real position import rejects an unknown grade', async ({ page }) => {
  await page.goto('/hr/positions', { waitUntil: 'domcontentloaded' })
  await page.getByTestId('position-import').click()
  await page.locator('input[type=file]').setInputFiles('test-results/fixtures/position-bad-grade.csv')
  await page.getByTestId('import-upload-validate').click()
  await expect(page.getByText('职级不存在或已停用')).toBeVisible()
  await expect(page.getByTestId('import-commit')).toBeDisabled()
})
```

If `/hr/positions` has no import action yet, add the existing `ImportWizard` launcher to `PositionWorkspacePage.vue` exactly as the employee page does, with `default-type="positions"`.

- [ ] **Step 4: Run the new real test against the clean stack**

Run:
```bash
HRMS_DEMO_PASSWORD='synthetic-step8-password-2026' \
HRMS_FRONTEND_URL=http://127.0.0.1:5181 \
HRMS_BACKEND_URL=http://127.0.0.1:5181 \
RELEASE_EVIDENCE_DIR='D:/code/ai/factoryHR/evidence/v25/release-browser-final-clean' \
node scripts/run_v25_real_gate.mjs
```
Expected: FAIL until the stack is rebuilt at the new HEAD; record the failure, then continue.

- [ ] **Step 5: Commit**

```bash
git add frontend/tests/e2e/real/import-update.spec.ts \
  frontend/tests/e2e/real/employee-records.spec.ts \
  frontend/tests/e2e/real/recruitment-workspace.spec.ts \
  frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue
git commit -m "test(e2e): prove real import update and grade rejection"
```

---

### Task 9: Contracts, generated artifacts and E01–E28 evidence

**Files:**
- Modify: `docs/openapi/openapi.yaml`
- Modify: `docs/generated/action-input.json`, `docs/generated/page-actions.json`
- Modify: `frontend/src/generated/api.ts`, `frontend/src/generated/pageActions.ts`
- Modify: `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- Create: `docs/implementation/v25/e01-e28-acceptance.md`
- Modify: `docs/implementation/v25/21-final-acceptance.md`
- Modify: `docs/implementation/v25/evidence-index.md`
- Modify: `docs/superpowers/plans/2026-11-28-v2-5-remediation-implementation-plan.md`

**Interfaces:**
- Consumes: all prior tasks.
- Produces: the authoritative 28-row PASS/BLOCKED/FAIL table with concrete evidence per row, a GO/NO-GO decision, and current generated artifacts.

- [ ] **Step 1: Regenerate and check contracts**

```bash
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:generate
pnpm openapi:check
pnpm actions:generate
pnpm actions:check
node scripts/audit_action_manifest.mjs
```

Expected: all PASS with no drift.

- [ ] **Step 2: Write the E01–E28 evidence table**

For every row use exactly this shape, with the real command and evidence path:

```markdown
| ID | Scenario | Result | Evidence |
|---|---|---|---|
| E01 | 空库部署 | PASS | `backend/tests/Feature/Install/InstallCommandTest.php`; `docs/evidence/v25/step13/gate-all.log`; clean DB counts |
| E04 | 批量初始化部门/岗位 | PASS | `OrganizationImportHandlersTest`; `PositionGradeValidationTest`; `import-update.spec.ts` |
| E06 | 重复/更新导入 | PASS | `EmployeeUpdateImportTest` … `BenefitUpdateImportTest`; `ImportUpdateSafetyTest`; `import-update.spec.ts` |
```

Rows whose evidence does not exist must be `BLOCKED` with the exact missing item. Do not write PASS from a static scan.

- [ ] **Step 3: Run the full local matrix**

```bash
pnpm gate:all
```
Expected: PASS 22/22. If the unit suite hits the known cold-loader timeout, rerun only that file to distinguish flake from failure and record both outcomes.

- [ ] **Step 4: Rebuild both stacks at the new HEAD and run both real gates**

```bash
SHA=$(git rev-parse --short HEAD)
cd frontend && VITE_API_MODE=http VITE_BUILD_SHA=$SHA pnpm run build
# package nginx and php images exactly as documented in .review/v25/php-final-e2e.Dockerfile
docker compose --env-file .review/v25/clean-final.env -p factoryhr-v25-clean -f deploy/compose/docker-compose.yml up -d --no-build nginx php-app php-worker php-scheduler
docker compose --env-file .review/v25/upgrade.env -p factoryhr-v25-upgrade -f deploy/compose/docker-compose.yml up -d --no-build nginx php-app php-worker php-scheduler
curl -sS http://127.0.0.1:5181/v1/meta
curl -sS http://127.0.0.1:5182/v1/meta
```
Expected: both report the new commit and SPA build SHA.

```bash
HRMS_DEMO_PASSWORD='synthetic-step8-password-2026' HRMS_FRONTEND_URL=http://127.0.0.1:5181 HRMS_BACKEND_URL=http://127.0.0.1:5181 RELEASE_EVIDENCE_DIR='D:/code/ai/factoryHR/evidence/v25/release-browser-final-clean' node scripts/run_v25_real_gate.mjs
HRMS_DEMO_PASSWORD='synthetic-step8-password-2026' HRMS_FRONTEND_URL=http://127.0.0.1:5182 HRMS_BACKEND_URL=http://127.0.0.1:5182 HRMS_UPGRADE_EMPLOYEE_NO=E002 RELEASE_EVIDENCE_DIR='D:/code/ai/factoryHR/evidence/v25/release-browser-final-upgrade' node scripts/run_v25_real_gate.mjs
```
Expected: each gate PASS with 0 skipped. A new test raises the totals above 58; record the exact new total.

- [ ] **Step 5: Update final acceptance**

Set `21-final-acceptance.md` to GO only if:

- E01–E28 has no `BLOCKED` or `FAIL` row;
- both real gates pass with zero skips;
- `pnpm gate:all` passes;
- code review has no unresolved blocking finding.

Otherwise keep NO-GO and list the exact rows.

- [ ] **Step 6: Commit**

```bash
git add docs/openapi/openapi.yaml docs/generated frontend/src/generated \
  backend/app/Modules/IAM/Authorization/pageActions.generated.php \
  docs/implementation/v25 docs/superpowers/plans/2026-11-28-v2-5-remediation-implementation-plan.md
git commit -m "docs(v25): record E01-E28 evidence and final decision"
```

---

### Task 10: Code review, merge and push

**Files:**
- No source changes unless review finds a blocking defect.
- Modify: `docs/implementation/v25/21-final-acceptance.md` if the review changes the decision.

**Interfaces:**
- Consumes: all prior tasks and the green evidence.
- Produces: reviewed, merged `main` pushed to `origin/main`.

- [ ] **Step 1: Request code review**

Use `superpowers:requesting-code-review` on the full diff from `64ac264f` to HEAD. Review must check:

- no cross-module raw writes;
- no authorization weakening;
- no employee account creation;
- mode and clear semantics cannot be bypassed client-side;
- preview hash binds mode;
- migration is forward-only;
- no money float;
- no skipped tests reported as pass.

- [ ] **Step 2: Apply review findings with `superpowers:receiving-code-review`**

For each finding: verify it against the code, write a failing test, fix, rerun the focused suite, then the full matrix. Do not accept a finding solely on the reviewer's assertion.

- [ ] **Step 3: Verify the worktree is clean and every branch is merged**

```bash
git status --porcelain=v1 --untracked-files=all
git branch --merged main
git for-each-ref --format='%(refname:short)' refs/heads refs/remotes/origin
```
Expected: no untracked or modified files; every local branch is an ancestor of `main`.

- [ ] **Step 4: Merge to main**

```bash
git checkout main
git merge --ff-only <feature-branch>
```

If fast-forward is impossible, stop and report the divergence instead of creating a silent merge commit.

- [ ] **Step 5: Final verification on merged main**

```bash
pnpm gate:all
node scripts/verify_v25_real_gate_evidence.mjs
```
Expected: PASS.

- [ ] **Step 6: Push**

```bash
git push origin main
```
Expected: `main -> main` succeeds. If credentials or network fail, report `BLOCKED` and leave the local merge intact; do not fake success.

- [ ] **Step 7: Report**

Report the exact commit, gate totals, both real-gate totals, E01–E28 result, module sign-off count and branch merge status.
