# R26 六项缺陷修复 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修复 R26 已确认的 BUG-0224 至 BUG-0229，恢复契约、表单、选择器、查询预算、PHPStan 和出差统计重置行为。

**Architecture:** 保持现有单一授权、模块所有权、OpenAPI 3.1 契约和 Vue/Element Plus 共享原语。契约修改只让文档追上现有运行时；UI 修改分别收口到共享字段、部门选择器和出差统计面板，不建立第二套参数、选择器或状态框架。

**Tech Stack:** Laravel/PHPUnit/PHPStan、OpenAPI 3.1、Vue 3、TypeScript、Element Plus、Vitest。

**Spec:** `docs/testing/后台管理系统全量测试与缺陷审计报告.md` 的 `R26 · 0`、`R26 · 23`，证据目录 `docs/testing/evidence/R26_20261225_feeb236f/real-audit-20261227/`。

**Status:** `IMPLEMENTATION COMPLETE — PNPM GATE:ALL PASSED`。真实浏览器闭环未执行，记录为 `NOT RUN`。

**Code baseline:** `bedf8507`。本计划创建时工作树干净。

## Global Constraints

- 只关闭 BUG-0224、BUG-0225、BUG-0226、BUG-0227、BUG-0228、BUG-0229。
- 不处理相邻发现 `GET /v1/time/attendance/records/export` 的查询参数和 CSV 响应契约漂移；该问题不在 R26 六项内，执行时不得擅自扩大范围。
- 采用 TDD：能先用测试表达的行为必须先观察正确原因的失败，再实现最小修复。
- 不新增授权路径、参数目录、选择器框架、全局状态框架、数据库迁移或业务数据修复。
- 不修改工资、请假、出差、角色授权或审计业务算法。
- 每个文件实际修改后更新 `Changed Files Tracking`；每个 Step 完成后更新 `Execution Log`。
- 若发现必须修改计划外文件或扩大范围，暂停并填写 `Plan Adjustment`，等待确认后继续。

---

## 1. Goal

### 1.1 本次修改目标

1. BUG-0224：让四个管理报表 GET 的 OpenAPI 参数与控制器运行时校验一致。
2. BUG-0225：让 `BusinessField` 对每条错误只保留一个显示和可访问性所有者。
3. BUG-0226：取消员工新建时的隐式首部门，并保证部门选择器在慢网、失败和历史值场景不显示裸外键。
4. BUG-0227：把角色列表查询测试的过期预算改为经评审的 18 次上界，并增加“角色数量不导致查询增长”的差分断言。
5. BUG-0228：消除 PHPStan 的 14 个确定性错误，不以 ignore、baseline 或类型断言掩盖。
6. BUG-0229：把出差统计的重置、筛选校验和加载错误拆成独立状态，使重置恢复中性空态。

### 1.2 不包含

- 不修复 attendance export 的 OpenAPI 查询参数或 `text/csv` 响应声明。
- 不重构其他对象选择器，不建立通用远程选择器框架。
- 不修改 `SearchPanel`、`SearchField` 或 Element Plus 的全局行为。
- 不修改报表控制器、角色列表生产查询、业务权限范围或数据库结构。
- 不新增查询缓存、HTTP 取消、全局错误中心或未来参数生成器。
- 不运行部署、提交、推送或共享环境数据操作。

### 1.3 成功标准

1. 四个已确认报表 operation 在 OpenAPI 中声明运行时实际支持的必填和可选参数；无参调用为 422，有效日期调用为 200。
2. 员工、职位、合同等任意 `BusinessField :error` 场景每个错误只渲染一个 `role=alert` 元素。
3. 新建员工首次渲染部门为空；已有部门 ID 在名称解析完成前不显示数字，解析后显示名称，失败和历史值有中性可读状态。
4. 角色列表在角色数从一增加到多时查询数不增加，响应中的成员、页面、授权和活跃成员计数保持正确。
5. 全量 PHPStan 为 0 error；相关账本测试语义不变。
6. 出差统计执行“查询 → 重置”后无请求、无错误卡、无旧元数据；“空日期查询 → 重置”后只有一个校验提示，再次查询和重置可恢复。
7. 定向验证、受影响构建/类型检查/lint、OpenAPI 门禁和 `pnpm gate:all` 全部通过。

---

## 2. Current Understanding

### 2.1 当前实现方式

| 缺陷 | 当前调用链与数据流 | 根因 |
| --- | --- | --- |
| BUG-0224 | 报表 GET → 控制器内联 `$request->validate()` → Time 领域服务 → 响应；OpenAPI 和生成客户端是独立契约 | 控制器和 OpenAPI 分别声明参数，现有门禁只检查路由是否存在，不比较必填 query |
| BUG-0225 | 表单把服务器/客户端错误写入 `BusinessField :error`；`el-form-item` 渲染一次，自定义 `<p>` 再渲染一次 | 共享组件同时拥有两个错误出口 |
| BUG-0226 | `EmployeeCreateDrawer.blankDraft()` 取 `orgUnits[0].id` → `DepartmentPicker.modelValue` → 未打开时 `treeData=[]` → `el-tree-select` 回退显示数字 | 隐式默认选择与懒加载选项缺少已选值解析 |
| BUG-0227 | `/v1/roles` → `RoleAdminService.list()` 批量读取角色、授权、成员、页面和活跃用户 → PHPUnit 记录查询数 | 测试用固定 17 次预算代替“不随角色数增长”的不变量 |
| BUG-0228 | PHPStan 读取 `TermsService` 和 Eloquent 模型的静态类型；测试依赖日期 cast 与集合 map 返回类型 | 多余空安全访问、模型属性声明与真实 cast 不一致、测试集合返回形状不明确 |
| BUG-0229 | `SearchPanel reset` → `TravelReportPanel.applySearch()` → `load()` → 空日期写 `errorMessage`；该 ref 同时驱动顶部提示和 `ErrorState` | 重置被当成查询，筛选校验与加载错误共用状态和展示所有者 |

### 2.2 已确认影响范围

- OpenAPI 只修改四个已确认 operation：考勤明细、原始打卡、请假汇总、出差汇总；生成客户端由脚本重建。
- `BusinessField` 是共享组件，修复会覆盖当前 115 个 `:error` 使用点，因此不在页面逐个打补丁。
- `DepartmentPicker` 被员工、调动、筛选、角色范围和招聘等页面复用；其 public props/emits 保持不变。
- 角色列表生产实现已经批量查询，只修改测试表达方式，不修改 `RoleAdminService`。
- PHPStan 修复涉及真实模型类型声明和测试快照；不得修改业务表、日期计算或账本内容。
- 出差统计修改局限在 `TravelReportPanel` 本地状态和 `SearchPanel` 调用绑定。

### 2.3 需求与代码的边界

- R26 只把四个报表 GET 列为 BUG-0224。当前源码同时证明 attendance export 缺失查询参数，且 200 仍声明 JSON 而运行时返回 CSV；这是独立既有漂移，不在本计划内。
- R26 要求把角色测试上界与当前实现对齐。本计划同时保留经评审的 18 次固定上界和“单角色与多角色查询数相同”的差分断言：前者防止固定查询失控，后者直接防止 N+1。
- 当前门禁无法从内联 `$request->validate()` 自动推导所有 OpenAPI 参数。本计划只给受影响 operation 增加契约和运行时回归，不建立第二套参数注册表。

### 2.4 需求与方案文档对照

| 来源 | 约束 | 本计划落点 |
| --- | --- | --- |
| R26 BUG-0224 | 四个报表 operation 声明必填 `from/to` 和实际可选参数，契约与运行时一致 | Step 2 |
| R26 BUG-0225 | 每个字段错误只出现一次，并保持可访问名称 | Step 3 |
| R26 BUG-0226 | 新建员工不得隐式选择首部门；部门对象不得显示裸外键 | Step 4 |
| R26 BUG-0227 | 查询预算与当前批量实现一致，并证明不随角色数增长 | Step 1 |
| R26 BUG-0228 | PHPStan 0 error，不使用 ignore/baseline/断言掩盖 | Step 1 |
| R26 BUG-0229 | 重置不请求、不进入错误态；空查询只显示一次明确校验 | Step 5 |
| ADR-0041 §3 | 对象选择器只在首次展开时加载目录，丢弃旧响应，并如实回显历史/未知值 | Step 4：不得因已有 ID 在挂载时读取目录 |
| `docs/05-ui-guidelines.md` §1、§6 | 业务表单使用真实 `ElFormItem`；错误靠近字段；加载、空、错误和校验语义分离 | Step 3、Step 5 |
| `docs/05-ui-guidelines.md` 搜索规则与 R26 BUG-0229 | 可查询默认快照的页面按 SearchPanel 规则恢复并查询；本页默认日期不可查询，R26 明确要求重置只恢复中性空态、不发请求 | Step 5 只调整调用方，不修改 SearchPanel 全局契约 |
| AGENTS 规则 7、16 | OpenAPI 3.1 是源；operation、生成物和测试同步 | Step 2 |
| AGENTS 规则 1、9、22 | 先观察失败，再最小实现；最终执行适用门禁，未执行项不得写 PASS | 各 Step Verification、第 5 节 |

**自检结论：** BUG-0224 至 BUG-0229 均有独立 Step、失败先行测试和完成验证。方案保留单一授权、现有模块所有权、OpenAPI 单源和 ADR-0041 的首开懒加载契约；不新增选择器框架、参数目录、数据库迁移或业务算法。attendance export 漂移已明确列为范围外问题，不混入本次修复。

---

## 3. Implementation Steps

### Step 1

#### Target

- 模块：People Terms、Time Leave Ledger、IAM Role List 测试。
- 文件：
  - `backend/app/Modules/People/Services/TermsService.php`
  - `backend/app/Modules/Time/Models/LeaveLedgerEntry.php`
  - `backend/tests/Feature/Time/LeaveWorkflowEffectTest.php`
  - `backend/tests/Feature/IAM/V27RoleAdminApiTest.php`
- 方法 / 测试：
  - `TermsService::append()`
  - `LeaveLedgerEntry` 的属性声明
  - 请假撤销账本快照
  - `test_role_list_query_count_is_bounded_and_preserves_response_shape`

#### Current Behavior

- `TermsService` 使用 `$latest?->salary_currency ?? 'CNY'`，PHPStan 报告空安全访问多余。
- `LeaveLedgerEntry` 的 `business_date`、`effective_on` 在 PHPDoc 中是 `string`，实际 cast 为 `immutable_date`，测试调用 `format()` 时静态分析失败。
- 角色列表测试在创建五个角色后断言查询数不超过 17；当前实现稳定为 18。

#### Change

- [x] 先运行 RED 验证并保存失败原因：

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --filter=test_role_list_query_count_is_bounded_and_preserves_response_shape
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
```

预期：角色测试为 `18 > 17`；PHPStan 为 14 errors，且文件/行与 R26 evidence 一致。

- [x] 把 `TermsService` 改为由 `??` 处理 null，不改变默认币种：

```php
'salary_currency' => $latest->salary_currency ?? 'CNY',
```

- [x] 把 `LeaveLedgerEntry` 的日期属性声明为实际 cast 类型：

```php
 * @property \Carbon\CarbonImmutable $business_date
 * @property \Carbon\CarbonImmutable $effective_on
```

- [x] 在 `LeaveWorkflowEffectTest` 增加私有快照方法，并让两次 map 都调用它，避免宽泛闭包返回类型：

```php
/**
 * @return array{
 *     id: int,
 *     account: string,
 *     quantity_minutes: int,
 *     business_date: string,
 *     effective_on: string,
 *     source_type: string
 * }
 */
private function ledgerSnapshot(LeaveLedgerEntry $entry): array
{
    return [
        'id' => (int) $entry->id,
        'account' => (string) $entry->account,
        'quantity_minutes' => (int) $entry->quantity_minutes,
        'business_date' => $entry->business_date->format('Y-m-d'),
        'effective_on' => $entry->effective_on->format('Y-m-d'),
        'source_type' => (string) $entry->source_type,
    ];
}
```

原断言改为：

```php
$approvedRows = LeaveLedgerEntry::query()
    ->where('case_id', $caseId)
    ->orderBy('id')
    ->get()
    ->map(fn (LeaveLedgerEntry $entry): array => $this->ledgerSnapshot($entry))
    ->all();
```

撤销后的前三行使用同一方法，断言内容和数量不变。

- [x] 重写角色查询测试，使测试记录同一请求形态在单角色和多角色下的查询数。保留响应字段断言，并增加一个活跃成员以覆盖活跃用户批量查询：

```php
// 此时 fixture 中只有 LIST_BUDGET_A；先用一次请求预热认证/权限路径。
$this->getJson('/v1/roles', $headers)->assertOk();

$queries = 0;
$counting = false;
DB::listen(static function () use (&$queries, &$counting): void {
    if ($counting) {
        $queries++;
    }
});

$counting = true;
$queries = 0;
$this->getJson('/v1/roles', $headers)->assertOk();
$singleRoleQueries = $queries;
$counting = false;

foreach (['LIST_BUDGET_B', 'LIST_BUDGET_C', 'LIST_BUDGET_D', 'LIST_BUDGET_E'] as $code) {
    $role = $this->role($code, (int) $actor->id);
    RoleCapability::query()->create([
        'role_code' => $role->code,
        'capability_code' => 'people.employee.read',
        'anchor_type' => 'COMPANY',
        'anchor_mode' => 'FIXED',
        'anchor_key' => '0',
        'anchor_id' => null,
        'field_profile' => 'P1_INTERNAL',
    ]);
    RolePage::query()->create([
        'role_code' => $role->code,
        'page_code' => 'hr-employees',
        'created_at' => $this->clock->now(),
    ]);
}

$counting = true;
$queries = 0;
$response = $this->getJson('/v1/roles', $headers)->assertOk();
$counting = false;

$this->assertSame(
    $singleRoleQueries,
    $queries,
    'Adding roles must not add per-role queries.',
);
```

测试仍逐个断言五个角色的 `capability_count`、`counts.capabilities`、`page_count`、`member_count`、`active_member_count`、`actions`、`last_superadmin_safe`、`scope` 和 `capabilities`。同时保留经评审的固定查询上界：

```php
$this->assertLessThanOrEqual(
    18,
    $queries,
    'Role list constant queries are capped at 18, including the one batch active-user query.',
);
$this->assertSame($singleRoleQueries, $queries);
```

不得只把原 `17` 改成 `18`；固定上界必须与角色扩容差分断言同时存在。

#### Reason

- PHPStan 错误来自错误的静态契约，而不是运行时的日期错误。
- 固定查询数会在合法固定查询增减时反复失效；差分断言直接表达 N+1 防护目标。

#### Risk

- 修改模型 PHPDoc 会暴露其他真实日期调用错误，不能通过放宽方法类型规避。
- 查询监听必须排除 fixture 创建和预热请求，否则会得到不稳定计数。
- 活跃成员断言必须保留，不能为了减少查询删除 `active_member_count` 语义。

#### Verification

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --filter='V27RoleAdminApiTest|LeaveWorkflowEffectTest'
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
```

预期：角色测试、请假账本测试通过；PHPStan 0 errors。重复角色测试三次，查询数保持一致。

---

### Step 2

#### Target

- 模块：OpenAPI 契约、Time 报表运行时回归、生成客户端。
- 文件：
  - `docs/openapi/openapi.yaml`
  - `frontend/src/generated/api.ts`
  - `backend/tests/Contract/OpenApiContractTest.php`
  - `backend/tests/Feature/Time/AttendanceRecordFilterTest.php`
  - `backend/tests/Feature/Time/TravelReportTest.php`
  - `backend/tests/Feature/Time/Http/TimeEndpointsTest.php`
- Operation：
  - `listAttendanceRecords`
  - `listRawPunches`
  - `leaveReportSummary`
  - `travelReportSummary`

#### Current Behavior

四个控制器已经要求 `from/to`，但 OpenAPI 对应 operation 没有 `parameters`。生成客户端因此把无参请求视为合法。

#### Change

- [x] 先在 `OpenApiContractTest` 增加参数表断言并观察失败：

```php
$expected = [
    '/v1/time/attendance/records' => ['employment_id', 'from', 'to', 'page', 'page_size'],
    '/v1/time/punches' => ['employment_id', 'from', 'to', 'page', 'page_size'],
    '/v1/time/leave/reports/summary' => ['from', 'to', 'leave_type_id', 'employment_id', 'org_unit_id', 'as_of'],
    '/v1/travel/reports/summary' => ['from', 'to', 'employment_id', 'department_id'],
];
```

每个 operation 都必须声明 `from`、`to` 且 `required: true`；上述其余参数存在但不是必填。所有日期参数使用 `format: date`。

- [x] 在四个 operation 补参数。公共日期参数形状为：

```yaml
parameters:
  - name: from
    in: query
    required: true
    schema:
      type: string
      format: date
  - name: to
    in: query
    required: true
    schema:
      type: string
      format: date
```

- [x] 按控制器实际校验补可选参数：
  - 考勤明细、原始打卡：`employment_id`、`page`、`page_size`。
  - 请假汇总：`leave_type_id`、`employment_id`、`org_unit_id`、`as_of`。
  - 出差汇总：`employment_id`、`department_id`。
  - 不修改 attendance export operation。

- [x] 在三个现有 feature test 文件增加运行时回归：

```php
$this->getJson('/v1/time/attendance/records')
    ->assertUnprocessable()
    ->assertJsonValidationErrors(['from', 'to']);
```

对四个 URL 都执行相同无参断言；再用 `from=2026-12-01&to=2026-12-31` 断言 200。请假汇总使用拥有 `time.leave.read` 的现有 Time actor fixture；出差汇总使用 `time.travel.read`；考勤和打卡使用现有 attendance specialist fixture。

- [x] 运行生成器，不手工修改生成文件：

```powershell
pnpm openapi:generate
```

检查 `frontend/src/generated/api.ts` 只出现四个 operation 的参数类型变化；若出现其他生成差异，暂停并记录 Plan Adjustment。

#### Reason

运行时行为已经正确，缺陷是契约漂移。修改控制器反而会扩大范围。生成客户端必须随规范重建，才能让调用方获得正确的必填参数类型。

#### Risk

- 漏掉实际支持的可选参数会继续造成契约不完整。
- 把相邻 attendance export 一并修改会违反本次确认范围。
- 手工改生成文件会在下一次检查时漂移。

#### Verification

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --filter='OpenApiContractTest|AttendanceRecordFilterTest|TravelReportTest|TimeEndpointsTest'
cd ..
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:check
```

预期：四个 operation 的参数集合与控制器一致；无参 422 字段为 `from/to`；有效日期 200；生成检查通过。

---

### Step 3

#### Target

- 模块：共享表单字段。
- 文件：
  - `frontend/src/shared/ui/BusinessField.vue`
  - `frontend/tests/unit/sharedUiPrimitives.spec.ts`
- Component：`BusinessField`

#### Current Behavior

`el-form-item :error` 和 `.business-field__error` 同时渲染相同错误，导致两条文本重叠。

#### Change

- [x] 先在 `sharedUiPrimitives.spec.ts` 增加 RED 断言：

```ts
const wrapper = mountWithElement(BusinessField, {
  props: { label: '员工编号', prop: 'employee_no', error: '员工编号已存在' },
  slots: { default: '<input />' },
})

expect(wrapper.findAll('[role="alert"]')).toHaveLength(1)
expect(wrapper.findAll('.el-form-item__error')).toHaveLength(1)
expect(wrapper.findAll('.business-field__error')).toHaveLength(0)
```

当前预期失败：存在两个 `role=alert`，其中一个是 `.business-field__error`。

- [x] 删除模板中的自定义错误节点：

```vue
<p v-if="props.error" class="business-field__error" role="alert">{{ props.error }}</p>
```

- [x] 删除不再使用的 `.business-field__error` 样式，保留 `:error="props.error"`、帮助文本和宽度约束。
- [x] 增加一个 Element Plus 规则校验场景，确认规则错误和服务器错误都只出现一次，并保留 `role=alert`。

#### Reason

Element Plus 2.14.8 的 `el-form-item` 已用正式错误行渲染 `:error` 并提供 `role=alert`。保留它可以让所有 115 个调用点统一恢复，无需逐页修改。

#### Risk

- 错误行位置由 Element Plus 决定；必须验证它不会遮挡帮助文本或控件。
- 不能删除 `:error`，否则服务器字段错误和表单校验集成会丢失。

#### Verification

```powershell
cd frontend
pnpm exec vitest run tests/unit/sharedUiPrimitives.spec.ts
pnpm typecheck
```

预期：每个错误一个 alert；帮助文本和控件宽度测试不回归。

---

### Step 4

#### Target

- 模块：People 员工建档、共享部门选择器。
- 文件：
  - `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue`
  - `frontend/src/modules/people/employees/pages/EmployeeListPage.vue`
  - `frontend/src/shared/ui/pickers/DepartmentPicker.vue`
  - `frontend/tests/unit/EmployeeListPage.spec.ts`
  - `frontend/tests/unit/objectPickers.spec.ts`
- Component：`EmployeeCreateDrawer`、`DepartmentPicker`

#### Current Behavior

新建抽屉把父页 `orgUnits[0].id` 设为默认值。选择器在未打开时不加载目录，直接把该数字交给 `el-tree-select`，所以首次渲染显示裸 ID。

#### Change

- [x] 先在员工测试中把“打开抽屉后部门为空且没有隐式值”写成失败断言；在 `objectPickers.spec.ts` 增加“挂载不读目录、首次展开才加载”的慢网测试：

```ts
let resolveRows!: (rows: DepartmentPickerRow[]) => void
const pending = new Promise<DepartmentPickerRow[]>((resolve) => {
  resolveRows = resolve
})
lookup.departments.mockReturnValueOnce(pending.promise)

const wrapper = mountPicker(DepartmentPicker, {
  modelValue: 10,
  asOf: '2026-11-28',
})

expect(wrapper.text()).not.toContain('10')
expect(wrapper.text()).toContain('已选部门（展开确认）')
expect(lookup.departments).not.toHaveBeenCalled()

await openSelect(wrapper)
expect(wrapper.text()).not.toContain('10')
expect(wrapper.text()).toContain('正在加载部门')
expect(lookup.departments).toHaveBeenCalledTimes(1)

resolveRows([
  { id: 10, parentId: null, code: 'HQ', name: '总部', fullPath: '总部', status: 'ACTIVE' },
])
await flushPromises()
expect(wrapper.text()).toContain('总部')
```

- [x] 在 `EmployeeCreateDrawer.blankDraft()` 改为：

```ts
org_unit_id: null as number | null,
```

- [x] 从 `EmployeeCreateDrawer` 删除仅用于取首项的 `orgUnits` prop 和默认值，并从 `EmployeeListPage` 的抽屉绑定删除 `:org-units="orgUnits"`。父页自身的筛选和名称映射继续使用 `orgUnits`。
- [x] 在 `DepartmentPicker` 增加“未加载已选值”的安全显示：
  - `modelValue === null` 时仍不加载，保持空创建表单和浏览场景的懒加载。
  - `modelValue !== null` 且当前 `rows` 没有该 ID 时，挂载和关闭状态均不请求目录；传给 `el-tree-select` 的显示值保持 `null`，placeholder 为“已选部门（展开确认）”。不得把 ID 作为 fallback label。
  - 用户首次展开时才调用现有目录读取；加载期间仍保持 `null` 显示值和“正在加载部门”。
  - 成功找到后恢复真实 `modelValue` 并显示 `fullPath`；历史部门继续显示“仅用于回显”且不可选。
  - 加载失败时保留父级 modelValue、显示现有错误和重试，但不显示 ID。
  - 加载成功但没有该 ID 时显示“已选部门暂不可用”，不得静默清空父值。
  - 增加请求序号；`asOf` 变化时清除旧 rows 和已解析标签，但保留父级 modelValue，回到中性显示；只接受最新请求结果。
- [x] 不改变 `DepartmentPicker` 的 props/emits、筛选方法、排除子树逻辑或调用方接口。
- [x] 测试至少覆盖：默认空、初始非空但挂载不请求、首次展开慢网无数字、成功显示名称、加载失败无数字、历史部门、清空、`asOf` 变化时旧响应被忽略。

#### Reason

隐式首部门不是操作者的明确选择，应删除。ADR-0041 同时要求对象选择器首次展开才加载目录，因此不能为了回显已有 ID 在挂载时读取完整部门树。选择器先显示不泄露外键的中性状态，首次展开后再用现有目录行解析名称；这既关闭 BUG-0226，也保持已批准的懒加载契约。

#### Risk

- 编辑、筛选等已有 ID 的关闭态只能显示“已选部门（展开确认）”，首次展开后才显示实际名称；这是保持 ADR-0041 首开加载和避免新增详情 API 的最小权衡。BUG-0226 的员工新建场景因默认值为空，不出现该过渡态。
- 不能为了隐藏数字而把未解析值 emit 成 null，否则会静默清空业务数据。
- 其他选择器拥有不同的分页、详情和权限模型，不复制它们或抽象新框架。

#### Verification

```powershell
cd frontend
pnpm exec vitest run tests/unit/objectPickers.spec.ts tests/unit/EmployeeListPage.spec.ts
pnpm typecheck
```

预期：新建员工部门为空且不发起目录读取；已有值在挂载时不请求也不显示裸数字；首次展开后历史、失败、清空和慢网状态正确。

---

### Step 5

#### Target

- 模块：Time 出差统计。
- 文件：
  - `frontend/src/modules/time/travel/components/TravelReportPanel.vue`
  - `frontend/tests/unit/TravelWorkspace.spec.ts`
- Component：`TravelReportPanel`

#### Current Behavior

`SearchPanel @reset` 调用 `applySearch()`，后者调用 `load()`。`load()` 在空日期时写入 `errorMessage`，该状态同时显示顶部提示和 `ErrorState`。

#### Change

- [x] 先修改现有重置测试为 RED：

```ts
const requestCountBeforeReset = resource.get.mock.calls.length
await reset!.trigger('click')
await flushPromises()

expect(resource.get.mock.calls.length).toBe(requestCountBeforeReset)
expect(wrapper.find('[data-testid="travel-report-load-error"]').exists()).toBe(false)
expect(wrapper.find('[data-testid="travel-report-error"]').exists()).toBe(false)
expect(wrapper.find('[data-testid="travel-report-as-of"]').exists()).toBe(false)
expect(wrapper.text()).toContain('0 行')
```

- [x] 将状态拆分为：
  - `filterValidationMessage`：只表达本地必填/范围校验，只在筛选区附近显示一次。
  - `loadError`：只表达真实请求失败，只由 `ErrorState` 消费。
  - `loading`、`rows/total/asOf/sourceHash`：只表达报表查询生命周期。
- [x] `resetFilters()` 只做本地状态恢复：清空 `searchDraft`、已应用日期、rows、total、asOf、sourceHash、`filterValidationMessage` 和 `loadError`，不发请求。
- [x] 查询动作先校验草稿/查询值：
  - 空日期或非法范围：清空旧报表数据和元数据，只设置一条 `filterValidationMessage`，不进入 `ErrorState`。
  - 合法日期：清除校验信息并调用请求。
- [x] 删除顶部与 `ErrorState` 重复消费同一请求错误的通用 `<p>`。请求失败只显示 `ErrorState`；本地校验只显示筛选提示。
- [x] `@reset` 改绑 `resetFilters`；重试只重放已应用的合法请求。
- [x] 增加测试覆盖“查询成功 → 重置 → 空查询 → 重置 → 再查询”，并断言请求数、唯一提示、无旧元数据和可恢复性。
- [x] 不修改 `SearchPanel`；其他页面的重置后自动查询行为保持不变。

#### Reason

重置是筛选输入和本地结果的恢复命令，不是查询命令。筛选校验也不是报表加载失败，必须使用独立状态和单一展示所有者。

#### Risk

- 请求失败时不能残留旧 rows、asOf 或 sourceHash。
- 本地校验错误不能被 `ErrorState` 捕获，否则重新出现“错误卡 + 重试按钮”。
- 不引入请求取消；本次只保证重置不启动请求并清除本地状态。

#### Verification

```powershell
cd frontend
pnpm exec vitest run tests/unit/TravelWorkspace.spec.ts
pnpm typecheck
pnpm lint
```

预期：重置后无请求、无错误、无旧元数据；空查询只有一个校验提示；合法查询和重试保持正常。

---

## 4. Changed Files Tracking

| File | Action | Change |
| --- | --- | --- |
| `docs/plans/2026-12-27-r26-six-defect-remediation-implementation-plan.md` | Add | 记录执行范围、验证、实际改动与剩余边界 |
| `backend/app/Modules/People/Services/TermsService.php` | Modify | 删除多余空安全访问 |
| `backend/app/Modules/Time/Models/LeaveLedgerEntry.php` | Modify | 修正账本日期属性的静态类型 |
| `backend/tests/Feature/Time/LeaveWorkflowEffectTest.php` | Modify | 使用明确形状的账本快照类型 |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | 保留 18 次上界并验证角色扩容不增加查询 |
| `backend/tests/Contract/OpenApiContractTest.php` | Modify | 锁定四个报表 operation 的 required/optional 参数 |
| `backend/tests/Feature/Time/AttendanceRecordFilterTest.php` | Modify | 验证考勤/打卡无参 422 和有效日期 200 |
| `backend/tests/Feature/Time/Http/TimeEndpointsTest.php` | Modify | 验证请假汇总日期契约 |
| `backend/tests/Feature/Time/TravelReportTest.php` | Modify | 验证出差汇总日期契约 |
| `docs/openapi/openapi.yaml` | Modify | 补四个已确认报表查询参数 |
| `frontend/src/generated/api.ts` | Modify | 由 OpenAPI 生成器重建客户端类型 |
| `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue` | Modify | 取消隐式首部门默认值与旧 prop |
| `frontend/src/modules/people/employees/pages/EmployeeListPage.vue` | Modify | 删除抽屉的 `orgUnits` 传参 |
| `frontend/src/modules/time/travel/components/TravelReportPanel.vue` | Modify | 分离筛选校验、加载错误和本地重置 |
| `frontend/src/shared/ui/BusinessField.vue` | Modify | 删除自定义重复错误渲染 |
| `frontend/src/shared/ui/pickers/DepartmentPicker.vue` | Modify | 首开加载、未解析值中性显示、丢弃旧响应 |
| `frontend/tests/unit/ContractWorkspace.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/DepartmentWorkspace.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/EmployeeListPage.spec.ts` | Modify | 覆盖空默认部门并适配异步字段错误 |
| `frontend/tests/unit/EmployeeProfileSection.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/MovementWorkspace.spec.ts` | Modify | 稳定 `asOf` 后再打开部门选择器并等待字段错误 |
| `frontend/tests/unit/PayrollWorkspace.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/PositionWorkspace.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/TravelWorkspace.spec.ts` | Modify | 覆盖中性重置、一次校验和恢复查询 |
| `frontend/tests/unit/employeeOnboardingManager.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/objectPickers.spec.ts` | Modify | 覆盖首开加载、慢网、失败、历史值和竞态 |
| `frontend/tests/unit/positionGradesPanel.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | 验证每个字段错误只有一个 `role=alert` |
| `frontend/tests/unit/systemPageUiPermissionsView.spec.ts` | Modify | 等待 Element Plus 异步字段错误后再断言 |

执行过程中若实际 diff 与本表不一致，必须先更新本表并说明原因。

---

## Plan Adjustment

- **原计划：** 只修改 `sharedUiPrimitives.spec.ts` 和 `objectPickers.spec.ts` 等计划内共享/业务测试。
- **新发现：** 删除 `BusinessField` 自定义错误后，Element Plus 错误经去抖异步渲染，9 个既有调用方测试在 `flushPromises()` 后立即同步断言而失败；`MovementWorkspace.spec.ts` 还在 `asOf` 日期状态稳定前立即打开部门选择器，旧请求被新的竞态保护正确丢弃。
- **为什么需要调整：** 这些是共享错误所有权和部门选择器竞态保护的真实回归适配，只修改测试等待方式与交互顺序，不放宽断言，也不扩大生产代码范围。
- **新增修改范围：** `ContractWorkspace.spec.ts`、`DepartmentWorkspace.spec.ts`、`employeeOnboardingManager.spec.ts`、`EmployeeProfileSection.spec.ts`、`MovementWorkspace.spec.ts`、`PayrollWorkspace.spec.ts`、`positionGradesPanel.spec.ts`、`PositionWorkspace.spec.ts`、`systemPageUiPermissionsView.spec.ts`。
- **状态：** 已由用户“合并到主分支，并推送到远程”的继续指令确认；全量前端单测 152 files / 1611 tests 通过，随后 `pnpm gate:all` 22 gates 通过。

---

## Execution Log

### Step 1 Completed

Modified: `TermsService.php`、`LeaveLedgerEntry.php`、`LeaveWorkflowEffectTest.php`、`V27RoleAdminApiTest.php`

Changes: 修正 PHPStan 类型根因；角色列表保留 18 次固定上界并增加单角色/多角色差分断言。

Verification: 目标 PHPUnit 2 tests / 94 assertions 通过；PHPStan 0 errors。

### Step 2 Completed

Modified: `openapi.yaml`、生成客户端、OpenAPI 契约与三个 Time feature test。

Changes: 四个已确认 operation 补齐必填日期和实际可选筛选，并锁定 422/200 行为。

Verification: 目标 PHPUnit 4 tests / 122 assertions 通过；OpenAPI lint、validate、generated check 通过。

### Step 3 Completed

Modified: `BusinessField.vue`、`sharedUiPrimitives.spec.ts`。

Changes: 删除自定义重复错误节点，由 Element Plus 单一渲染错误。

Verification: RED 为每个字段 2 个 alert；修复后 `sharedUiPrimitives.spec.ts` 53 tests 通过。

### Step 4 Completed

Modified: `EmployeeCreateDrawer.vue`、`EmployeeListPage.vue`、`DepartmentPicker.vue`、员工与选择器测试。

Changes: 取消隐式默认部门；挂载不加载目录、不显示裸 ID；首次展开加载并丢弃旧日期响应。

Verification: `objectPickers.spec.ts` 和 `EmployeeListPage.spec.ts` 76 tests 通过。

### Step 5 Completed

Modified: `TravelReportPanel.vue`、`TravelWorkspace.spec.ts`。

Changes: 重置只恢复本地中性状态；筛选校验与请求错误分离并各只有一个展示所有者。

Verification: `TravelWorkspace.spec.ts` 26 tests 通过。

### Integration Verification Completed

Modified: 9 个既有调用方测试，仅适配 Element Plus 异步错误和 `asOf` 稳定顺序。

Verification:

- 全量 PHPUnit：3471 tests，3470 passed，1 skipped，82927 assertions。
- 全量前端单测：152 files / 1611 tests 通过。
- `pnpm gate:all`：22 gates 全部通过，1538.9s。
- 真实浏览器闭环：`NOT RUN`（未启动部署环境，仅运行仓库门禁与自动化测试）。

---

## 5. Verification Checklist

### 主流程

- [x] 四个报表 operation 无参返回 422 且字段为 `from/to`；有效日期返回 200。
- [x] `BusinessField` 客户端校验和服务器字段错误各只出现一条。
- [x] 新建员工部门初始为空；显式选择后可以提交并显示名称。
- [x] 角色列表在角色扩容时查询数不增长，响应计数正确。
- [x] 出差统计可以查询成功并显示元数据。
- [x] PHPStan 全量 0 error。

### 关联流程

- [x] 历史部门只读回显，不可重新选择；清空后不再读取旧值。
- [x] `DepartmentPicker` 在调动、筛选和角色范围中的现有 props/emits 行为不回归。
- [x] 出差统计请求失败只显示一个 `ErrorState`，重试成功后恢复元数据。
- [x] 请假撤销账本的当前、未来和净余额断言保持不变。
- [x] 角色列表的空成员、活跃成员、历史 `auth_version` 行和权限字段不回归。

### 边界情况

- [x] 部门慢网期间不显示裸数字；失败不显示裸数字；成功但 ID 不存在时显示不可用状态。
- [x] `asOf` 变化时旧请求不能覆盖新目录。
- [x] 出差统计“重置 → 空查询 → 重置 → 再查询”可恢复且无残留。
- [x] 查询监听不计入 fixture 创建和预热请求。
- [x] 四个 operation 的可选筛选仍被契约声明。

### Test

- [x] 先运行新增/修改的定向 RED 测试并记录正确失败原因。
- [x] 后端目标测试通过。
- [x] 前端目标 Vitest 通过。
- [x] 全量 PHPUnit 通过。
- [x] 全量前端单元测试通过。

### Build / Lint / Typecheck

- [x] `vendor/bin/pint --test`
- [x] `phpstan analyse --no-progress`
- [x] `php artisan capability:audit`
- [x] `php artisan arch:test`
- [x] `node deploy/scripts/openapi-lint.mjs`
- [x] `pnpm openapi:validate`
- [x] `pnpm openapi:check`
- [x] `pnpm typecheck`
- [x] `pnpm lint`
- [x] 前端生产构建
- [x] 仓库根目录 `pnpm gate:all`

### 真实闭环

- [ ] `NOT RUN` 浏览器新建员工：空提交每字段一条错误；初始部门为空。
- [ ] `NOT RUN` 浏览器已有部门：慢网、成功和历史值均不显示裸 ID。
- [ ] `NOT RUN` 浏览器出差统计：查询 → 重置保持中性；空查询只有一个校验提示；再次重置可恢复。
- [ ] `NOT RUN` 四个报表按 OpenAPI 声明调用，验证 422/200。

未执行的检查必须记录为 `NOT RUN`；失败记录为 `FAIL`；不得把未执行项写为 `PASS`。
