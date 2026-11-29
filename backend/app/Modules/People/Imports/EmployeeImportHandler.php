<?php

declare(strict_types=1);

namespace App\Modules\People\Imports;

use App\Modules\Lifecycle\Contracts\OnboardingCaseCommand;
use App\Modules\Organization\Contracts\OrganizationDirectory;
use App\Modules\People\Contracts\EmploymentLifecycleDirectory;
use App\Modules\People\Contracts\OnboardingDraftStore;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Models\Person;
use App\Modules\People\Services\PersonService;
use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\Concerns\ValidatesImportRows;
use App\Modules\Platform\Contracts\ImportContext;
use App\Modules\Platform\Contracts\ImportDomainHandler;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;

/**
 * Employee master-data import. Create mode submits the canonical Lifecycle
 * onboarding case; update mode revises only employee profile fields through
 * PersonService. It never creates an IAM user, password, role or session.
 */
final class EmployeeImportHandler implements ImportDomainHandler
{
    use ResolvesImportUpdates;
    use ValidatesImportRows;

    public const TYPE = 'employees';

    /**
     * Fields accepted by the create template but not changeable through the
     * update file. Blank cells mean "no change"; a supplied value is a hard
     * row error rather than a silently ignored value.
     */
    private const CREATE_ONLY_FIELDS = [
        'org_unit_code',
        'position_code',
        'hire_date',
        'employment_type',
        'work_location',
        'salary_minor',
        'currency',
    ];

    public function __construct(
        private readonly PeopleDirectory $people,
        private readonly EmploymentLifecycleDirectory $employments,
        private readonly OrganizationDirectory $organization,
        private readonly OnboardingDraftStore $drafts,
        private readonly OnboardingCaseCommand $onboarding,
        private readonly PersonService $peopleWriter,
    ) {}

    public function type(): string
    {
        return self::TYPE;
    }

    public function label(): string
    {
        return '员工主数据';
    }

    public function capability(): string
    {
        return 'people.employee.import';
    }

    public function schemaVersion(): string
    {
        return 'v1';
    }

    public function columns(): array
    {
        return [
            ['key' => 'employee_no', 'header' => '员工编号', 'required' => true, 'type' => 'string', 'description' => '公司内唯一；导入后不可复用。'],
            ['key' => 'legal_name', 'header' => '姓名', 'required' => true, 'type' => 'string', 'description' => '员工法定姓名。'],
            ['key' => 'org_unit_code', 'header' => '部门编码', 'required' => true, 'type' => 'string', 'description' => '必须是当前有效的组织单元编码。'],
            ['key' => 'position_code', 'header' => '岗位编码', 'required' => false, 'type' => 'string', 'description' => '必须是当前有效的岗位编码。'],
            ['key' => 'hire_date', 'header' => '入职日期', 'required' => true, 'type' => 'date', 'description' => '格式 YYYY-MM-DD。'],
            ['key' => 'employment_type', 'header' => '雇佣类型', 'required' => true, 'type' => 'enum', 'description' => '员工雇佣类型。', 'dictionary' => ['FULL_TIME', 'PART_TIME', 'FIXED_TERM', 'INTERN', 'CONTRACTOR']],
            ['key' => 'work_location', 'header' => '工作地点', 'required' => false, 'type' => 'string', 'description' => '默认 HQ。'],
            ['key' => 'salary_minor', 'header' => '基本工资(分)', 'required' => false, 'type' => 'integer', 'description' => '可选；整数最小货币单位。留空表示薪酬待补，入职后必须补齐才能计算工资。'],
            ['key' => 'currency', 'header' => '币种', 'required' => false, 'type' => 'string', 'description' => '可选；与基本工资同时填写，三位 ISO 币种代码，例如 CNY。'],
            ['key' => 'email', 'header' => '邮箱', 'required' => false, 'type' => 'string', 'description' => '可选；不会用于创建登录账号。'],
            ['key' => 'mobile', 'header' => '手机号', 'required' => false, 'type' => 'string', 'description' => '可选；仅作为员工业务对象资料。'],
        ];
    }

    public function normalize(array $row, ImportContext $context): array
    {
        $employeeNo = $this->requiredString($row, 'employee_no', '员工编号', 64);

        if ($context->mode === 'update') {
            return $this->normalizeUpdate($row, $employeeNo, $context);
        }

        $legalName = $this->requiredString($row, 'legal_name', '姓名', 120);
        $orgCode = $this->requiredString($row, 'org_unit_code', '部门编码', 64);
        $positionCode = $this->optionalString($row, 'position_code', '岗位编码', 64);
        $hireDate = $this->requiredDate($row, 'hire_date', '入职日期');
        $employmentType = $this->requiredEnum($row, 'employment_type', '雇佣类型', ['FULL_TIME', 'PART_TIME', 'FIXED_TERM', 'INTERN', 'CONTRACTOR']);
        $salaryMinor = $this->optionalInteger($row, 'salary_minor', '基本工资(分)', 1);
        $currency = strtoupper($this->optionalString($row, 'currency', '币种', 3) ?? '');

        if (($salaryMinor === null) !== ($currency === '')) {
            throw new ImportRowException('COMPENSATION_PAIR_REQUIRED', 'salary_minor', '基本工资与币种必须同时填写，或同时留空表示薪酬待补。');
        }

        if ($currency !== '' && ! preg_match('/^[A-Z]{3}$/', $currency)) {
            throw new ImportRowException('INVALID_CURRENCY', 'currency', '币种必须是三位 ISO 代码。');
        }

        $tree = $this->organization->tree($context->businessDate);
        $orgId = null;
        foreach ($tree as $unit) {
            if ((string) $unit['code'] === $orgCode) {
                $orgId = (int) $unit['id'];
                break;
            }
        }

        if ($orgId === null) {
            throw new ImportRowException('ORG_UNIT_NOT_FOUND', 'org_unit_code', '部门编码不存在或在该业务日期无效。');
        }

        return [
            'employee_no' => $employeeNo,
            'legal_name' => $legalName,
            'org_unit_id' => $orgId,
            'org_unit_code' => $orgCode,
            'position_code' => $positionCode,
            'hire_date' => $hireDate,
            'employment_type' => $employmentType,
            'work_location' => $this->optionalString($row, 'work_location', '工作地点', 120) ?? 'HQ',
            'salary_minor' => $salaryMinor,
            'currency' => $currency,
            'position_id' => $this->positionId($context->businessDate, $orgId, $positionCode),
            'email' => $this->optionalString($row, 'email', '邮箱', 254),
            'mobile' => $this->optionalString($row, 'mobile', '手机号', 32),
        ];
    }

    public function externalKey(array $row): ?string
    {
        $value = trim((string) ($row['employee_no'] ?? ''));

        return $value === '' ? null : $value;
    }

    public function classify(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            $old = $this->people->personForEmployment((int) $normalized['employment_id']);

            if ($old === null) {
                throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '更新模式下员工编号必须存在。');
            }

            return [
                'action' => 'update',
                'summary' => ['old' => $this->existingSummary($old), 'new' => $this->intentSummary($normalized)],
                'conflicts' => [],
            ];
        }

        $employeeNo = (string) $normalized['employee_no'];
        $existing = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($existing !== null) {
            return [
                'action' => 'skipped',
                'summary' => ['old' => ['employee_no' => $employeeNo], 'new' => null],
                'conflicts' => ['EMPLOYEE_NO_EXISTS'],
            ];
        }

        return [
            'action' => 'new',
            'summary' => ['old' => null, 'new' => [
                'employee_no' => $employeeNo,
                'legal_name' => (string) $normalized['legal_name'],
                'org_unit_code' => (string) $normalized['org_unit_code'],
                'hire_date' => (string) $normalized['hire_date'],
            ]],
            'conflicts' => [],
        ];
    }

    public function commit(array $normalized, ImportContext $context): array
    {
        if ($context->mode === 'update') {
            return $this->commitUpdate($normalized, $context);
        }

        $employeeNo = (string) $normalized['employee_no'];

        if ($this->people->employmentIdByEmployeeNo($employeeNo) !== null) {
            throw new ImportRowException('EMPLOYEE_NO_EXISTS', 'employee_no', '员工编号已存在，已跳过重复创建。');
        }

        $email = $normalized['email'] !== null ? (string) $normalized['email'] : null;

        if ($email !== null && $this->personEmailExists($email)) {
            throw new ImportRowException('PERSON_EMAIL_DUPLICATE', 'email', '邮箱已被其他员工业务对象使用。');
        }

        $draft = $this->drafts->reserve(
            $employeeNo,
            'import:'.$context->jobId.':'.$employeeNo,
            [
                'legal_name' => (string) $normalized['legal_name'],
                'email' => $email,
                'mobile' => $normalized['mobile'],
            ],
            $context->principal->userId(),
        );

        $result = $this->onboarding->submit(
            actorUserId: $context->principal->userId(),
            payload: [
                'onboarding_draft_id' => (int) $draft['draft_id'],
                'employee_no' => $employeeNo,
                'org_unit_id' => (int) $normalized['org_unit_id'],
                'position_id' => $normalized['position_id'],
                'hire_date' => (string) $normalized['hire_date'],
                'employment_type' => (string) $normalized['employment_type'],
                'initial_status' => 'ACTIVE',
                'assignment_valid_from' => (string) $normalized['hire_date'],
                'terms' => [
                    'work_location' => (string) $normalized['work_location'],
                    'work_schedule' => 'STANDARD',
                    ...($normalized['salary_minor'] !== null ? [
                        'base_salary_minor' => (int) $normalized['salary_minor'],
                        'salary_currency' => (string) $normalized['currency'],
                    ] : []),
                    'effective_from' => (string) $normalized['hire_date'],
                ],
                'submit' => true,
                'source' => 'IMPORT',
            ],
            idempotencyKey: 'import:'.$context->jobId.':'.$employeeNo,
            businessDate: $context->businessDate,
        );

        if ($draft['case_id'] === null) {
            $this->drafts->attachCase((int) $draft['draft_id'], (int) $result['case_id']);
        }

        return [
            'action' => 'new',
            'entity_type' => 'onboarding_case',
            'entity_id' => (int) $result['case_id'],
            'warnings' => ['员工导入只创建审批中的入职案件；审批生效后才会生成员工记录，不会创建 IAM 账号。'],
        ];
    }

    public function validateBatch(array $entries, ImportContext $context): array
    {
        $errors = [];
        $seen = [];

        foreach ($entries as $entry) {
            $normalized = $entry['normalized'];
            if (! is_array($normalized)) {
                continue;
            }

            $employeeNo = (string) $normalized['employee_no'];
            $sourceRow = (int) $entry['source_row'];

            if (isset($seen[$employeeNo])) {
                $message = '导入文件内员工编号重复（首次出现在第 '.$seen[$employeeNo].' 行）。';

                if ($context->mode === 'update') {
                    $message = '导入文件内业务键重复（第 '.$seen[$employeeNo].' 行与第 '.$sourceRow.' 行）。';
                    $errors[$seen[$employeeNo]] = [
                        'field' => 'employee_no',
                        'message' => $message,
                        'code' => 'IMPORT_DUPLICATE_KEY',
                    ];
                }

                $errors[$sourceRow] = [
                    'field' => 'employee_no',
                    'message' => $message,
                    ...($context->mode === 'update' ? ['code' => 'IMPORT_DUPLICATE_KEY'] : []),
                ];
            } else {
                $seen[$employeeNo] = (int) $entry['source_row'];
            }
        }

        return $errors;
    }

    public function orderForCommit(array $entries): array
    {
        usort($entries, static fn (array $left, array $right): int => (int) $left['source_row'] <=> (int) $right['source_row']);

        return $entries;
    }

    /**
     * @param  array<string, string>  $row
     * @return array<string, mixed>
     */
    private function normalizeUpdate(array $row, string $employeeNo, ImportContext $context): array
    {
        $employmentId = $this->people->employmentIdByEmployeeNo($employeeNo);

        if ($employmentId === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '更新模式下员工编号必须存在。');
        }

        $person = $this->people->personForEmployment($employmentId);

        if ($person === null) {
            throw new ImportRowException('EMPLOYEE_NOT_FOUND', 'employee_no', '更新模式下员工编号必须存在。');
        }

        $current = $this->currentCreateOnlyValues($employmentId, $context->businessDate);

        foreach (self::CREATE_ONLY_FIELDS as $field) {
            $supplied = trim((string) ($row[$field] ?? ''));

            if ($supplied === '') {
                continue;
            }

            // A generated update template may repeat the current immutable
            // facts. Only a real difference is rejected; blank still means
            // "leave unchanged".
            if (($current[$field] ?? null) !== null && $supplied === $current[$field]) {
                continue;
            }

            throw new ImportRowException(
                'IMPORT_FIELD_NOT_UPDATABLE',
                $field,
                '员工导入更新模式不能修改部门、岗位、入职日期、雇佣类型、工作地点、薪酬或币种。',
            );
        }

        $nameIntent = $this->importIntent($row, 'legal_name', false, $context->mode);

        if ($nameIntent->kind === 'clear') {
            throw new ImportRowException('IMPORT_CLEAR_NOT_ALLOWED', 'legal_name', '姓名不能清空。');
        }

        $emailIntent = $this->importIntent($row, 'email', false, $context->mode);

        if ($emailIntent->kind === 'value' && filter_var($emailIntent->value, FILTER_VALIDATE_EMAIL) === false) {
            throw new ImportRowException('INVALID_EMAIL', 'email', '邮箱格式不正确。');
        }

        return [
            'employee_no' => $employeeNo,
            'employment_id' => $employmentId,
            'person_id' => (int) $person['person_id'],
            'name_intent' => $nameIntent,
            'email_intent' => $emailIntent,
            'mobile_intent' => $this->importIntent($row, 'mobile', false, $context->mode),
        ];
    }

    /**
     * Current values for create-template columns that update files may repeat
     * but never change. Missing current values (for example an unassigned
     * employee) mean any supplied value is a real change and is rejected.
     *
     * @return array<string, string|null>
     */
    private function currentCreateOnlyValues(int $employmentId, string $businessDate): array
    {
        $snapshot = $this->people->employmentSnapshot($employmentId, $businessDate);
        $orgUnitCode = null;
        $positionCode = null;

        if ($snapshot !== null) {
            foreach ($this->organization->tree($businessDate) as $unit) {
                if ((int) $unit['id'] === $snapshot->orgUnitId) {
                    $orgUnitCode = (string) $unit['code'];
                    break;
                }
            }

            foreach ($this->organization->positions($businessDate) as $position) {
                if ($snapshot->positionId !== null && (int) $position['id'] === $snapshot->positionId) {
                    $positionCode = (string) $position['code'];
                    break;
                }
            }
        }

        $employment = $this->employments->employment($employmentId);

        return [
            'org_unit_code' => $orgUnitCode,
            'position_code' => $positionCode,
            'hire_date' => $employment?->hireDate,
            'employment_type' => $employment?->employmentType,
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function commitUpdate(array $normalized, ImportContext $context): array
    {
        $personId = (int) $normalized['person_id'];
        $old = $this->people->personForEmployment((int) $normalized['employment_id']);
        $changes = [];

        foreach (['name_intent' => 'legal_name', 'email_intent' => 'email', 'mobile_intent' => 'mobile'] as $intentKey => $column) {
            $intent = $this->intentFrom($normalized[$intentKey] ?? null);

            if ($intent->kind === 'value') {
                $changes[$column] = $intent->value;
            }

            if ($intent->kind === 'clear') {
                $changes[$column] = null;
            }
        }

        // A value equal to the stored value is not a change. Keeping this
        // decision here makes update-with-no-op rows skipped rather than
        // producing a misleading audit event.
        $changes = array_filter(
            $changes,
            static fn (mixed $value, string $column): bool => $old === null || $old[$column] !== $value,
            ARRAY_FILTER_USE_BOTH,
        );

        if ($changes === []) {
            return [
                'action' => 'skipped',
                'entity_type' => 'person',
                'entity_id' => $personId,
                'warnings' => ['没有需要更新的字段。'],
            ];
        }

        $person = $this->peopleWriter->revise($personId, $changes, $context->principal->userId());

        return [
            'action' => 'update',
            'entity_type' => 'person',
            'entity_id' => (int) $person->id,
        ];
    }

    /**
     * Preview summaries are persisted in import_rows/import_jobs and exposed
     * by the job API, so the current person side carries presence flags only;
     * contact values never appear here.
     *
     * @param  array{person_id:int, legal_name:string, email:?string, mobile:?string}  $person
     * @return array<string, mixed>
     */
    private function existingSummary(array $person): array
    {
        return [
            'person_id' => (int) $person['person_id'],
            'legal_name' => (string) $person['legal_name'],
            'has_email' => is_string($person['email'] ?? null) && $person['email'] !== '',
            'has_mobile' => is_string($person['mobile'] ?? null) && $person['mobile'] !== '',
        ];
    }

    /**
     * @param  array<string, mixed>  $normalized
     * @return array<string, mixed>
     */
    private function intentSummary(array $normalized): array
    {
        $summary = [];
        $nameIntent = $this->intentFrom($normalized['name_intent'] ?? null);

        if ($nameIntent->kind === 'value') {
            $summary['legal_name'] = $nameIntent->value;
        }

        $summary['email'] = $this->intentDescriptor($this->intentFrom($normalized['email_intent'] ?? null));
        $summary['mobile'] = $this->intentDescriptor($this->intentFrom($normalized['mobile_intent'] ?? null));

        return $summary;
    }

    private function intentDescriptor(ImportUpdateIntent $intent): string
    {
        return match ($intent->kind) {
            'value' => 'set',
            'clear' => 'clear',
            default => 'unchanged',
        };
    }

    private function intentFrom(mixed $intent): ImportUpdateIntent
    {
        if ($intent instanceof ImportUpdateIntent) {
            return $intent;
        }

        // Platform persists normalized rows as JSON and commit hydrates them
        // back as arrays. Resume the immutable value object from kind/value.
        if (is_array($intent)) {
            $kind = (string) ($intent['kind'] ?? 'absent');

            if ($kind === 'value') {
                return ImportUpdateIntent::value((string) ($intent['value'] ?? ''));
            }

            if ($kind === 'clear') {
                return ImportUpdateIntent::clear();
            }
        }

        return ImportUpdateIntent::absent();
    }

    private function positionId(string $businessDate, int $orgUnitId, ?string $positionCode): ?int
    {
        if ($positionCode === null) {
            return null;
        }

        $rows = $this->organization->positions($businessDate);

        foreach ($rows as $row) {
            if ((string) ($row['code'] ?? '') === $positionCode) {
                if ((int) ($row['org_unit_id'] ?? 0) !== $orgUnitId) {
                    throw new ImportRowException(
                        'POSITION_ORG_MISMATCH',
                        'position_code',
                        '岗位不属于导入行指定的部门。',
                    );
                }

                return (int) $row['id'];
            }
        }

        throw new ImportRowException('POSITION_NOT_FOUND', 'position_code', '岗位编码不存在或在该业务日期无效。');
    }

    private function personEmailExists(string $email): bool
    {
        return Person::query()
            ->whereRaw('LOWER(email) = ?', [mb_strtolower($email)])
            ->exists();
    }
}
