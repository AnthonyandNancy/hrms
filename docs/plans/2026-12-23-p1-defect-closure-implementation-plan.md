# Implementation Plan — FactoryHR P1 缺陷闭环（BUG-0168 / 0186 / 0184 / 0209）

> **Status:** `CODING — IN PROGRESS`
>
> **Execution rule:** 本文件是实施边界。获批前不修改任何业务代码、迁移、生成物、证据或部署文件。Step 顺序即执行顺序，每完成一步回填第 4 节与 Execution Log。
>
> **Note:** `/superpowers` 在本会话无法加载（skill 加载器只提供 `vibe:*`：`vibe:vibe`、`vibe:skill-creator`、`vibe:create-plugin`、`vibe:import`、`vibe:worktree`），故未套用其 `writing-plans` 外壳，直接按 Phase 1 给定的章节结构成文。

**Date:** 2026-12-23（Asia/Singapore）

**Requirement source:** `docs/testing/后台管理系统全量测试与缺陷审计报告.md` §A.2（P1×4）、§G.2（验收条件）、§37.56–§37.59（四项 P1 的现网复查）。

**Code baseline:** 工作区 HEAD `606d0905`；审计在部署 `e17f5a24` 上执行。

---

## 1. Goal

### 1.1 本次修改目标

1. **BUG-0168** — 运行配置缺失不再静默：compose 对 `APP_KEY` 做 fail-fast，readiness 暴露 `app_key` 检查项，使「容器缺密钥 → 含手机号/证件号的人员创建 500」在启动与探针层即可发现。
2. **BUG-0186** — 把恒真的审批人资格守卫替换为真实实现：账号不存在、账号停用、任职全部结束、唯一在职任职处于已批准休假时，决策返回 409 `ASSIGNEE_INELIGIBLE`，而不是照常批准。
3. **BUG-0184** — 福利成本台账的业务唯一键从「参保版本行」修正为「人 × 方案 × 月份」：写侧跨版本拦截同月重复记账，读侧按该期间的有效版本去重（不是把两个版本金额相加）。
4. **BUG-0209** — 审计导出从 `iam.audit.read` 中拆出，独立走受保护的 `iam.audit.export`（并补上 `IdempotentCommand`），使只读审计员（AUDITOR）无法导出明细。
5. 保持路由、OpenAPI、能力定义、页面动作/注册资源生成物、负测矩阵与测试同步变更（AGENTS 规则 16）。

### 1.2 不包含内容

- 其余 48 项 P2/P3 缺陷（另立批次）。§G.2 第 2 条要求的 36 项 P2 + 12 项 P3 逐项复验不在本计划内。
- 不修改薪资算法、审批状态机、资金处理；唯一被授权的业务语义修正是 BUG-0184 的去重维度（§G.2 明确列出「不得对同一月份重复计费，或在计薪侧按最新有效版本去重」）。
- **不修 BUG-0187**（参保有效期间未校验，过期月份仍进工资）。本计划不引入「月份是否落在参保有效期内」的判定，避免顺手改变 P2 行为并列证据口径。
- 不新增第二套授权器、第二套页面目录、隐藏管理员旁路或客户端可信能力标记。
- 不为 `workflow:reassign` 增加调度（`bootstrap/app.php` 无 `withSchedule`）；改为在证据与运维说明中显式记录手工执行步骤。
- 不新增数据库唯一索引约束（理由见 Step 3 Risk）。
- 不新增 `mfa.step-up` 到审计导出路由（§G.2 只要求能力校验 + 幂等；加 step-up 属行为扩张，另议）。
- 不手工编辑 generator 的**产出物**（`*.generated.php`、`frontend/src/generated/*`、`docs/generated/page-actions.json`、`docs/generated/registered-resources.json`、`docs/implementation/v27/resource-contract.json`、`docs/implementation/v27/action-disposition.csv`），一律由 `pnpm actions:generate` 产出。
- **例外（必读）**：`docs/generated/action-input.json` 虽位于该目录，但它是 generator 的**手写输入源**（`scripts/generate_action_manifest.mjs:2220` 读取它），不是产出物。Step 4 必须手工改它，否则生成器一致性校验直接失败。
- 不修改 `docs/implementation/v27/permission-matrix.csv` / `.md`：这是 V27 复审期的历史记录。`.md` 仅在 `V27IamGovernanceTest:164` 被断言「README 里提到了这个路径」，`.csv` 无任何引用，两者内容都不进任何 gate；改它只会造出「已覆盖」的错觉，不是修复。
- 不修改已冻结的审计报告正文、既有证据目录、他人未提交文件。
- 不做顺手重构、不为未来功能提前抽象、不改无关代码。

### 1.3 成功标准

- 缺失 `APP_KEY` 时 `docker compose config` 直接失败；密钥有效时 `GET /v1/health/ready` 返回 200 且 `checks.app_key = true`；缺失/空值时返回 503 且 `checks.app_key = false`。
- 真实角色 + 真实数据下：`isEligible()` 对不存在的 user 返回 **false**（审计 §37.59 用 user 999999 取证）；处于已批准长假的审批人对下属 Case 决策返回 409 `ASSIGNEE_INELIGIBLE`；管理员 override（reason ≥ 10 字符）路径仍可用。
- 同一员工同一方案对同一月份只能产生一次有效计费；审计 §37.58 的版本对（base 5,000,000 / 8,000,000）在 `2027-03` 上的正确结果是 **个人 160,000、单位 640,000**，而不是两版相加的 260,000 / 1,040,000。
- 仅持有 `iam.audit.read` 的角色调用 `POST /v1/audit/events/export` 返回 403；`SYSTEM_ADMIN` 正常导出；缺 `Idempotency-Key` 返回 422 `IDEMPOTENCY_KEY_REQUIRED`。证据为 **API 级真实会话**（UI 导出按钮按现有 UI 预设对 SYSTEM_ADMIN / AUDITOR 都不渲染，见 §6 A-7）。
- `pnpm gate:all` 全绿；四类缺陷均有真实闭环证据，未执行项写 `NOT RUN`，失败项写 `FAIL`。

### 1.4 与 §G.2 验收条件的对应关系

| §G.2 条件 | 本计划覆盖 | 证据归属 |
| --- | --- | --- |
| 1. 闭环全部 P1（4 项，含真实角色 + 真实数据 E2E） | Step 1–4 代码修复 + Step 6 真实闭环 | Step 6 |
| 2. 逐项复验 36 P2 + 12 P3 | **不覆盖**（另立批次） | — |
| 3. 补齐 NOT RUN 项（含 BUG-0186 恢复在办任务后 E2E 重放） | Step 6 明确包含 BUG-0186 的**新建夹具**重放（审计原夹具已拆：账号 15/16/17 DISABLED、投影 #2 REVOKED、`PENDING` 任务为 0） | Step 6 |
| 4. 消除部署与工作树漂移 | Step 6：验收基线判定 = 工作区 HEAD `606d0905`，重新构建同一 worktree 后复验 | Step 6 |
| 5. 统一契约与实现 | Step 4（`x-capability`）、Step 5（生成物）、Step 4 附带的负测矩阵同步 | Step 4–5 |

---

## 2. Current Understanding

### 2.1 当前实现与调用链

**BUG-0168（运行配置）**

- `deploy/compose/docker-compose.yml:13-16` 只用 `env_file: ../../backend/.env (required: false)`，`environment:` 块（16 行起）没有 `APP_KEY`；`.env` 缺席时容器静默无密钥启动（审计 §37.56：容器内读到的是 `NO_ENV`，即变量根本不存在）。
- `backend/app/Modules/People/Models/Person.php:49-50` 对 `id_number_ciphertext` / `mobile_ciphertext` 用 Eloquent `encrypted` cast，写入抛 `MissingAppKeyException`（500）。
- `backend/app/Modules/Platform/Services/HealthService.php`（119 行）有 6 项检查 + `workflowAssigneesConfigured()` + `version()`，无密钥检查。
- `backend/app/Modules/Platform/Http/Controllers/ReadinessController.php:22-30` 由 `$checks` 数组决定 503；`workflow_assignees` 是提示项。
- 已有 fail-fast 先例：`deploy/compose/mysql84-test.compose.yml:68` 使用 `${V27_MYSQL84_APP_KEY:?...}`。
- 解密面已收敛（§37.56 B 节）：唯一解密入口是 `PeopleDirectoryService::mobile()`，仅被 `EmployeeImportHandler` 调用；读取 API 不解密。库内仍有 6 行 `mobile_ciphertext`、18 行 `id_number_ciphertext` 是早期密钥在时写入的。

**BUG-0186（审批人资格）**

- 契约：`backend/app/Modules/Workflow/Contracts/AssigneeEligibility.php`（终止/调转/长期休假不适任时，待办任务必须改派，绝不静默通过）。
- 实现：`backend/app/Modules/Workflow/Services/DefaultAssigneeEligibility.php` 恒返回 `true`（审计 §37.59 用容器反射确认它就是生产实际生效的实现，且对不存在的 user 999999 也返回 true）。
- 绑定：`backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php:87` 用 `bindIf`，允许被覆盖，但仓库内无人覆盖。
- 消费：`DecisionService::assertActorEligible()`（313-323）在决策前调用，不通过抛 409 `ASSIGNEE_INELIGIBLE`；`ReassignmentService`（:47 现负责人、:70 候选）用同一契约过滤。
- 可用真实数据源：
  - `App\Shared\Authorization\Contracts\AccessSubjectStateDirectory`（`isEnabled`、`currentAuthVersion`；后者对未知用户返回 **0**，而 `users.auth_version` 默认 1 ⇒ 可用 0 判定「账号不存在」）。
  - `App\Shared\Authorization\Contracts\PersonEmploymentDirectory`（`employmentIdsForUser` 只按 `EmploymentUserLink` 身份有效期过滤，**不看过职结束**；`findEmployment` 返回 `EmploymentRef.validTo`）。
  - `App\Modules\Time\Contracts\LeaveRequestReader`（`forEmployment(int $employmentId, ?string $asOf)`；`asOf` 参数在当前实现里**未参与过滤**，返回行含 `fromDate/toDate/state`，需调用方自行按日期判断）。已由 `TimeServiceProvider:91` 绑定。
- 跨模块 Contracts 导入有先例：`Workflow\Services\WorkflowCaseGatewayService` 直接 import `App\Modules\IAM\Contracts\Principal`；`ModuleBoundaryScanner` 明确允许「另一模块只能经其 Contracts 命名空间引用」。
- 测试夹具现状：`Tests\Support\FakeAssigneeEligibility`（可按 userId / userId+date 设定 true/false，默认 true）已由 `WorkflowTestHelpers:82`、`LifecycleTestCase:181`、`EmployeeChangeWorkflowAdapterTest:184`、`ImportPlatformTest:389`、`ImportPlatformSecurityTest:375`、`FakeAssigneeEligibility` 直用的 Workflow 测试（`WorkflowCenterTest`、`ReassignTest`）注入；`TalentTestCase extends LifecycleTestCase` 因而继承该夹具。

**BUG-0184（福利重复记账）**

- 写侧：`BenefitService::createTransaction`（388-468）只按 `enrollment_id + period + entry_type=RECORD` 判断重复（:423-432）。
- 版本模型：`BenefitService::reviseEnrollment`→`reviseEnrollmentIfChanged`（:301-357）以 `(employment_id, plan_id, effective_from)` 定位最新版本，新建 `version+1` 行并**沿用旧的 `effective_from` / `effective_to`**，从不关闭旧行 ⇒ 新旧版本覆盖同一区间，两者都「有效」。
- 约束：迁移 `2026_11_28_001440_add_benefit_multi_plan_and_reversals.php:14-21` 把唯一键改为 `(enrollment_id, period, entry_type)` —— 版本维度而非业务维度。
- 读侧：`BenefitPayrollInputService::frozenForPeriod`（20-82）按 `enrollment_id` 分组，`source_id = enrollment:<id>|tx:…`；两个版本 → 两个 `source_id` → `CalculationService:657` 的草稿去重键含 `source_id` → 两行都落盘 → 同月双计（审计 §37.58 实测 260,000 / 1,040,000，正确值 160,000 / 640,000）。
- 下游：`SnapshotService:419` 冻结该输入；`BenefitImportHandler` 只读交易，不写账本。

**BUG-0209（审计导出越权）**

- 路由：`backend/routes/api.php:297-299` `POST /v1/audit/events/export` 仅 `[mfa.enrolled, capability:iam.audit.read,COMPANY]`，**没有** `IdempotentCommand`。
- 能力：`CapabilityCatalog.php:79` 把 `iam.audit.read` 的 actions 定义为 `['read', 'export']`；独立能力 `iam.audit.export`（:113，protected + high）形同虚设（全仓运行期无人强制它）。
- 角色/UI：`RoleTemplateCatalog.php:99` SYSTEM_ADMIN 持有 `iam.audit.export`；`:479-486` AUDITOR 只有 `iam.audit.read`；`RolePageAssignmentCatalog.php:170-175` AUDITOR 的 `platform.audit` 只有 `read`；`SystemAuditPage.vue:282` 用 `uiCan('platform.audit','export')` 隐藏按钮 ⇒ **前端无需改动**，缺口纯在 API。
- 控制器：`AuditQueryController.php:44-77` 读字段白名单后写敏感访问审计（当前记 `iam.audit.read`）与 `iam.audit.exported` 事件。
- 生成物/矩阵：`pageActions.generated.php:2400-2413`、`registeredResources.generated.php:1632,1666-1668` 把 `system.audit.export` 映射到 `iam.audit.read`；`docs/openapi/openapi.yaml:9740-9778` 声明 `x-capability: iam.audit.read` + `IdempotencyKeyRequired`；`backend/tests/Authorization/endpoint_matrix.php:178-183` 记录该端点的能力为 `iam.audit.read`。

### 2.2 涉及模块

Platform（HealthService/Readiness）、People（加密 cast，只读）、Workflow（契约与决策/改派）、Time（休假读端口，只读）、Payroll（福利台账与计薪输入）、IAM（能力目录、路由守卫、审计导出）、deploy（compose）、tests/Authorization（负测矩阵）。

### 2.3 已确认的影响范围（含自检修正项）

1. **生成器强校验**：`scripts/generate_action_manifest.mjs` 在 1576-1578、578-580、686 处校验「路由能力 = OpenAPI `x-capability` = 页面动作能力」，因此 Step 4 的路由/OpenAPI/能力定义必须与 Step 5 的生成物同批落地。
2. **`iam:sync-catalog` 的 security reduction 不拦本改动**：判定只看字段档位、锚点类型、固定锚点 id（`SyncCatalogCommand.php:1922-1973`），**不看 actions** ⇒ BUG-0209 的 actions 收窄不需要 `--accept-security-reduction`。
3. **`iam:seed-role-presets` 对已存在普通预设整条跳过**（`SeedRolePresetsCommand.php:26-35`）⇒ 模板新增授权不会回流线上角色，部署后必须实测 `SYSTEM_ADMIN` 是否持有 `iam.audit.export`。
4. **负测矩阵不是 gate 强制项，但仍要同步**：`CapabilityAuditCommand` 只校验「每个受保护路由在矩阵里有条目」（缺失仅 warning），`GapCompletionCapabilityMatrixTest` 校验「矩阵引用的能力在目录中存在 / 拒绝用例数 / 通用拒绝项 / 高风险 MFA」，二者都**不校验矩阵能力码与路由一致**。故矩阵改成 `iam.audit.export` 属正确性维护（两个能力码都在目录里，不改也不会红），但留着会记录错误的守卫语义。
5. **`Step42GovernanceServiceBoundaryTest:62` 断的是 `access-review.show`** 的 `capability:iam.audit.read,COMPANY`，该路由本次不动 ⇒ 无需修改（已确认，非遗漏）。
6. **BUG-0186 的夹具面已量化**：见 §2.1 夹具现状。凡以「不存在于 `users` 的合成 principal id」发起决策的套件，在「账号不存在 ⇒ 不适任」规则下会从 200 变 409，需在执行中逐个判定并注入 `FakeAssigneeEligibility`（Step 2 内显式执行，不靠猜测）。
7. **`auth_version` 默认 1**（`0001_01_01_000000_create_users_table.php:20`）⇒ `currentAuthVersion() === 0` 可判定「账号不存在」。

### 2.4 需求与代码的不一致（如实记录，不自行改变需求）

1. **基线漂移**：审计针对部署 `e17f5a24`，工作区为 `606d0905`；BUG-0165/0166/0167 在工作区已修，报告中仍记未修状态。本计划的验收基线判定为**工作区 HEAD**，须在同一 worktree 重新构建部署后再复验（§G.2 第 4 条）。
2. **0209 根因表述不全**：报告写「路由取了旧能力码」。实际有四处真源同时写着 read —— 路由 `routes/api.php:298`、OpenAPI `docs/openapi/openapi.yaml:9776` 的 `x-capability`、手写输入 `docs/generated/action-input.json` 的 `system.audit.export` 条目，加能力定义 `CapabilityCatalog.php:79` 把 `export` 并进 `iam.audit.read` 的 actions。**生成器只强制「路由 ↔ OpenAPI ↔ action-input」三者相等**（`generate_action_manifest.mjs:1482`），**不比对能力 `actions`**；`CapabilityCatalogTest` 只断言能力码存在与总数 206，也不校验 actions 内容。故收窄 actions 属**元数据修正**（会显示在能力管理控制台 `PermissionAdminService::row():1071` 并发布进 DB 的 `actions_json`，`SyncCatalogCommand:1145`），不是 gate 硬要求 —— 但不改就等于让「能看即能搬」的语义继续留在权威定义里。
3. **「补齐 APP_KEY」的代码可及范围**：密钥本身是部署动作；代码只能做到 fail-fast + readiness 暴露。成功标准按此口径表述。

---

## 3. Implementation Steps

### Step 1 — BUG-0168：运行配置 fail-fast 与 readiness 暴露

#### Target

- `deploy/compose/docker-compose.yml`（`x-app-common.environment` 块）
- `backend/app/Modules/Platform/Services/HealthService.php`
- `backend/app/Modules/Platform/Http/Controllers/ReadinessController.php`
- `backend/tests/Feature/HealthProbeTest.php`

#### Current Behavior

compose 缺 `APP_KEY` 时容器静默启动；`/v1/health/ready` 六项检查与密钥无关，探针在「所有加密字段写入必失败」的环境下依然报 ready。

#### Change

1. 在 `x-app-common.environment` 增加 `APP_KEY: ${APP_KEY:?APP_KEY is required to encrypt person mobile and id_number}`；`env_file` 保留（本地便利），但 fail-fast 保证它不再是唯一来源。注意：compose 的变量插值取自 compose 项目 env / 宿主环境，**不是** `backend/.env`。
2. `HealthService` 增加 `public function appKeyConfigured(): bool`，**用框架自带的判定而不是自算长度**：
   ```php
   $key = (string) config('app.key');
   if ($key === '') { return false; }
   if (str_starts_with($key, 'base64:')) {
       $key = base64_decode(substr($key, 7), true);
       if ($key === false || $key === '') { return false; }
   }
   return Encrypter::supported($key, (string) config('app.cipher', 'AES-256-CBC'));
   ```
   `Encrypter::supported()`（`Illuminate/Encryption/Encrypter.php:75`）要求**解码后**密钥长度与该 cipher 的精确定长相等（AES-256-CBC 为 32 字节），并自带未知 cipher 判 false。整体包 `try { … } catch (Throwable) { return false; }`，与既有 6 个检查同风格。
3. `ReadinessController` 在 `$checks` 增加 `'app_key' => $health->appKeyConfigured()`，沿用既有 `in_array(false, …)` 判 503。
4. `HealthProbeTest` 现有 7 个 mock 用例补 `appKeyConfigured` 期望（Mockery 严格模式，缺期望会报错）；新增两例：缺失/空值 → 503 且 `data.checks.app_key = false`；有效 → 200 且 `data.checks.app_key = true`。
5. `/v1/health`（degraded 仍 200）与 `/up` 不改，避免两套判定语义。

#### Reason

缺陷本质不是「某字段写不进」，而是配置缺失在启动与探针两层都不可见。fail-fast 让部署期暴露，readiness 让运行期暴露，均复用现有机制，无需新组件。

#### Risk

- **密钥必须沿用历史密钥，不能新生成**：库内已有 6 行 `mobile_ciphertext`、18 行 `id_number_ciphertext` 由早期密钥写入；换新键会让这些行永久不可解密（员工导入 UPDATE 路径即会踩到）。部署时须从既有安全存储取回原 `APP_KEY`，不得用 `php artisan key:generate` 覆盖。此条写入证据与运维说明。
- 未设密钥的环境 readiness 会由 200 变 503，语义正确但改变部署顺序（先生成/取回密钥，再切流量）。
- `:?` 语法对未导出变量直接报错，会让既有 bring-up 脚本在未设置时失败，属预期行为，须在证据中记录演练结果。
- 本次不改任何既有密钥、不改密文，既有加密列读写行为不变。

#### Verification

- `vendor/bin/phpunit --filter HealthProbeTest` 通过。
- `GET /v1/health/ready` 返回 `checks.app_key = true`（测试环境，`phpunit.xml:33` 已有 `APP_KEY`）。
- 本地在未导出 `APP_KEY` 时执行 `docker compose config`：命令非零退出并给出提示（不改产品代码即可复现 fail-fast）。

### Step 2 — BUG-0186：真实审批人资格

#### Target

- 新增 `backend/app/Modules/Workflow/Services/EmploymentAssigneeEligibility.php`
- `backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php:87`
- 删除 `backend/app/Modules/Workflow/Services/DefaultAssigneeEligibility.php`
- 新增 `backend/tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php`
- 新增 `backend/tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php`
- 按 Step 2.4 的发现注入 `FakeAssigneeEligibility` 的既有测试夹具（逐个记录到第 4 节）

#### Current Behavior

`DefaultAssigneeEligibility::isEligible()` 无条件返回 true，`DecisionService` 与 `ReassignmentService` 的资格判定永远通过；审计复现为「获批长年假的主管仍能批准下属」，且对不存在的 user 999999 也返回 true。

#### Change

1. 新增实现，构造注入 `AccessSubjectStateDirectory`、`PersonEmploymentDirectory`、`App\Modules\Time\Contracts\LeaveRequestReader`。判定顺序（**有正面证据才拒绝**，避免把「数据缺失」误判成「不适任」）：
   1. 账号不存在（`currentAuthVersion(userId) === 0`，即无该 `users` 行）→ **不适任**（对齐 §G.2「不存在审批人」与 §37.59 的 user 999999 取证）。
   2. 账号存在但停用（`isEnabled === false`）→ **不适任**。
   3. `employmentIdsForUser(userId, businessDate)` 为空 → **合格**（纯管理账号、历史账号不受影响）。
   4. 逐个 `findEmployment(id)` 判「该任职在业务日期是否有效」，**必须沿用 `AsOfQuery::whereValidOn` 的半开区间约定**（`app/Shared/Time/AsOfQuery.php:20-27`，全库一致：`valid_from <= date AND valid_to > date`）：有效 ⇔ `validFrom <= businessDate` 且（`validTo` 为 `null`/`''` 或 `businessDate < validTo`）。
      - **`validTo` 的空值陷阱**：`EloquentPersonEmploymentDirectory::findEmployment` 用 `(string) $employment->valid_to` 构造 `EmploymentRef`（:124），可空列因此变成**空字符串**而非 `null`（`EmploymentController:172` 同款写法）。而 `'' <= '2027-03-01'` 在 PHP 字符串比较里为 **true**，所以绝不能写 `$validTo <= $businessDate` —— 那会把所有长期任职判成「已结束」，让全部管理账号失效。必须先判 `null`/`''` 再比较。
      - **`validTo` 恰为业务日期 ⇒ 已离岗**（半开区间），不是「当天仍在岗」。
   5. 存在至少一个「在业务日期有效」的任职，且该任职**不**处于已批准休假覆盖区间 → **合格**。
   6. 没有有效任职时按证据强度区分，避免把「还没到生效日」误判成「不适任」：
      - 全部任职都已结束（`validTo` 非空且 `validTo <= businessDate`）且无未开始任职 → **不适任**。
      - 只因全部任职 `validFrom > businessDate`（尚未生效）而无有效任职 → **合格**（无证据，保持现状）。
      - 存在有效任职但全部落在已批准休假覆盖区间内 → **不适任**。
   7. 休假只认 `state ∈ {APPROVED, CONSUMED}` 且 `fromDate <= businessDate <= toDate`；`SUBMITTED` 不构成不适任证据。**自行按日期过滤**（`LeaveRequestReader::forEmployment` 的 `asOf` 参数当前不参与过滤，不能依赖）。
2. `WorkflowServiceProvider:87` 由 `bindIf` 改为 `bind(AssigneeEligibility::class, EmploymentAssigneeEligibility::class)`；删除恒真 stub（已确认仅 provider 引用它，删除后 `grep` 复核）。
3. 单测覆盖 1–7 全部分支（含边界：休假起止当日、两个任职只一个在休假、`SUBMITTED` 不算、`validTo` 恰为业务日期）。
4. feature 测试：休假中主管决策 → 409 `ASSIGNEE_INELIGIBLE`；管理员 override（reason ≥ 10 字符）仍可决策；恢复后正常决策。
5. **夹具收口（显式执行，不靠猜）**：实现后跑 `--filter Workflow`、`--filter Lifecycle`、`--filter Engagement`、`--filter Talent`、`--filter Install`、`--filter Time` 与全量套件，对每个新失败逐个判定：
   - 若失败原因是「合成 principal id 不在 `users` 表」⇒ 在该套件夹具注入 `Tests\Support\FakeAssigneeEligibility`（测试专用，不放宽生产实现），并记录文件。
   - 若失败暴露的是实现过严 ⇒ 修实现，**不得**为让测试变绿而放宽规则。
6. 运维说明（不写代码）：`workflow:reassign` 已注册但 `bootstrap/app.php` 无 `withSchedule`，调度器不排期；上线后不适任任务只能由管理员 override 或手工 `php artisan workflow:reassign` 处理。写入最终报告 Remaining Risks。

#### Reason

契约早已存在、消费点早已接线，缺的是「谁都没绑真实实现」。用既有 Shared 授权端口 + Time 休假读端口组合，不新建查表逻辑、不跨模块读表，符合 one-writer 与 Contracts-only 边界（已有 Workflow→IAM Contracts 先例）。

#### Risk

- **行为面变化最大的一步**：此前任何「账号不存在 / 任职全部结束 / 唯一在职任职在已批准休假」的决策都会从 200 变 409。生产上「任职已结束但仍持有管理账号」的管理员会因此失去审批权，任务转为待改派 —— 这是契约要求的正确行为，但必须作为上线影响项写清，并在 Step 6 部署前做只读统计（有多少活跃账号的全部任职已结束），让运维先知道会受影响。
- 每次决策多出若干只读查询：`currentAuthVersion` + `isEnabled`（各 1 次）、`employmentIdsForUser`（1 次）、每个任职 `findEmployment`（1 次）与 `LeaveRequestReader::forEmployment`（每个任职 1 次）。这些都位于决策事务内，实现中一律不加 `lockForUpdate`，避免引入锁等待；若实测过慢，不在本计划内优化，记为后续项。
- 跨模块依赖：Workflow 新增 import Time 的 Contracts，需 `arch:test` 通过。若扫描器报错，改为在 Shared 增窄端口并记 Plan Adjustment，不得改为直连 Time 表。
- 若把「无任职关联」也判为不适任，会立即打穿大量管理与历史账号；本计划明确选择合格，并在实现注释中写明理由。

#### Verification

- 新增单测 + feature 测试通过；`grep -r DefaultAssigneeEligibility backend` 无残留。
- `vendor/bin/phpunit --filter EmploymentAssigneeEligibility`、`--filter AssigneeEligibilityDecision` 通过。
- `php artisan arch:test`、`php artisan capability:audit` 通过。
- 全量 phpunit 通过；每个被注入 `FakeAssigneeEligibility` 的夹具都有「为什么」记录（合成 principal）。

### Step 3 — BUG-0184：福利成本按「人 × 方案 × 月份」去重

#### Target

- `backend/app/Modules/Payroll/Services/BenefitService.php:388-468`（`createTransaction`）
- `backend/app/Modules/Payroll/Services/BenefitPayrollInputService.php:20-82`（`frozenForPeriod`）
- `backend/tests/Feature/Payroll/BenefitPayrollInputTest.php`

#### Current Behavior

写侧重复判定落在参保版本行（`enrollment_id`），基础工资调整产生新版本后可对同一月份再记一次；读侧按 `enrollment_id` 分组输出两行不同 `source_id`，计薪草稿去重键含 `source_id`，两行都保留 ⇒ 同月双计（260,000 / 1,040,000，正确值 160,000 / 640,000）。

#### Change

1. **写侧（防新污染）**：重复判定从「同 `enrollment_id`」扩大为「同 `employment_id` + 同 `plan_id` 的**全部版本**」——先取该 employee+plan 下所有 `BenefitEnrollment.id`，再查是否存在 `period = 目标月份 && entry_type = RECORD` 的交易；命中即抛既有 `ConflictException` / `BENEFIT_PERIOD_DUPLICATE`（复用现有 reason 与 409 语义，不新增 reason）。
2. **读侧（让历史重复行不再双计）**：`frozenForPeriod` 分组键从 `enrollment_id` 改为 `(employment_id, plan_id)`；组内**不做金额相加**，而是选出「该期间的有效版本」——取组内 `BenefitEnrollment` 中 `id` 最大（最新修订）的那一个，**只计入该版本自身交易的净额**（RECORD 加、REVERSAL 减），其余版本的交易忽略。
3. `item_code` 仍为 `BENEFIT_<PLAN CODE>`；`source_id` 改为 `employment:<id>|plan:<id>`（跨版本稳定，保证下游草稿去重键一致）；`sort_order` 取组内最小 enrollment id。净额为 0 仍跳过（`max(0, …)` 截断保留）。
4. **不引入**「月份是否落在该版本 `effective_from/effective_to` 内」的判定 —— 那是 BUG-0187 的语义，本计划不动。
5. 不新增数据库唯一索引约束。

#### Reason

唯一性与分组都选错了维度：单据的业务身份是「谁的哪个方案在哪个月」，而不是「第几个参保版本行」。`reviseEnrollment` 明确保留旧版本区间（两版同时「有效」），所以同 plan 同月的多个版本是**修订关系而非并列关系**，只能取最新修订，不能相加 —— 相加恰好复现了审计实测的错误金额。同类做法见保险理赔（保单版本按服务日期取有效版本）与会计（每账户每期间一张凭证，其余以冲销分录抵减）。

#### Risk

- **不能加 DB 唯一索引**：`benefit_transactions` 已存在审计 §F 记录的重复行（#21–#24），MySQL 无部分索引，forward-only 迁移无法在不改历史的前提下加约束；因此只能写侧守卫 + 读侧按业务键取有效版本。历史重复行不清理、不改写，只在输入侧不再双计 —— 证据必须写清这一点。
- 「最新修订胜出」是本次明确的判据：若最新版本的交易已被全部冲销（净额 0），该月即不出福利行，不回落旧版本。这是有意的选择（冲销表达「本月不应计费」），须用测试固定，避免后续误改。
- `source_id` 格式变更对 `CalculationService:657` 的草稿去重与已冻结快照可见；执行前 `grep` 确认无测试断言旧格式，若有则按新语义更新断言（**不回退格式**）。已冻结快照是存量 JSON，不重算。
- 冲销与重记的既有语义（`reversal_of_id`、净额、`max(0,…)`）不变，只改分组与版本选择。
- **存量 DRAFT 计薪批次**：`source_id` 变更后，旧 DRAFT 行与新生成行不再命中去重键 ⇒ 同一批次可能出现两条福利行。部署前需统计「状态为 DRAFT 且含福利行的 run」，必要时作废重算（运维动作，不改代码、不碰已冻结快照）；Step 6 记录统计结果。

#### Verification

- 新增用例：
  - 同版本同月再记 → `BENEFIT_PERIOD_DUPLICATE`（既有行为保持）。
  - **跨版本**同月再记 → `BENEFIT_PERIOD_DUPLICATE`（新增守卫）。
  - 预置 v1(5,000,000) + v2(8,000,000) 对 `2027-03` 各一条 RECORD → `frozenForPeriod` 只出一行，个人 **160,000**、单位 **640,000**（对齐审计期望值）。
  - v2 交易被冲销 → 该月不出行。
  - 不同 plan 同月 → 仍各出一行（既有 `test_multiple_benefit_plans…` 保持绿）。
- `vendor/bin/phpunit --filter BenefitPayrollInputTest`、`--filter Benefit` 通过；冻结快照不可变的既有断言保持绿。

### Step 4 — BUG-0209：审计导出独立能力 + 强制幂等

#### Target

- `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php:79`
- `backend/routes/api.php:297-299`
- `docs/openapi/openapi.yaml:9776`（`/v1/audit/events/export` 的 `x-capability`）
- `docs/generated/action-input.json`（`system-audit / system.audit.export` 条目，**手写输入源**）
- `backend/app/Modules/IAM/Http/Controllers/AuditQueryController.php:59-70`
- `backend/tests/Authorization/endpoint_matrix.php:178-183`
- `backend/tests/Feature/Platform/AuditQueryTest.php`

#### Current Behavior

导出路由由 `iam.audit.read` 守门，而 `iam.audit.read` 的 actions 里就含 `export`，于是只有 read 的只读审计员可通过 API 导出全部明细（审计实测 149 行）；该路由也没有 `IdempotentCommand`，与 OpenAPI 声明的幂等要求不一致（缺键 200、同键不重放、`idempotency_keys` 为 0）。

#### Change

1. **四处真源同步改（必须同一提交）**：
   1. `routes/api.php:298`：中间件改为 `['mfa.enrolled', 'capability:iam.audit.export,COMPANY', IdempotentCommand::class]`（`IdempotentCommand` 与 `api.php:131` 等处同写法，无需注册别名）。
   2. `docs/openapi/openapi.yaml:9776`：`x-capability` 改为 `iam.audit.export`；`IdempotencyKeyRequired` 参数已声明，不改。
   3. `docs/generated/action-input.json`：`system.audit.export` 的 `"capability"` 改为 `iam.audit.export`（**手写输入源，必须手改**；否则生成器 1482 行「route capability 与 action capability 不等」直接失败）。
   4. `CapabilityCatalog.php:79`：`iam.audit.read` 的 actions 由 `['read', 'export']` 收窄为 `['read']`（必须保留 `read`，否则生成器 1433 行的页面 required-read 校验失败）；`iam.audit.export`（:113）保持 protected + high 不变。
2. `AuditQueryController::export`：敏感访问审计记录的能力码由 `'iam.audit.read'` 改为 `'iam.audit.export'`（记录本次实际行使的能力）；事件名 `iam.audit.exported` 不变。
3. `tests/Authorization/endpoint_matrix.php:178-183`：该端点 `capability` 改为 `iam.audit.export`，负测项补 `idempotency_key_missing`（该词已在矩阵词表中存在）。`iam_endpoint_matrix.php` 无导出端点，已确认无需改。
4. 测试：`AuditQueryTest::auditAdmin()` 能力列表补 `iam.audit.export`；新增三例 —— 只有 `iam.audit.read` 的调用者导出 **403** 且不产生 `iam.audit.exported`；缺 `Idempotency-Key` → **422** 且 `reason = IDEMPOTENCY_KEY_REQUIRED`（`IdempotentCommand:45-52`，envelope 断言按现有写法）；同键同体重放返回 `Idempotency-Replayed: true`（该头由 `IdempotentCommand:158` 设置）。
5. 角色模板不改：SYSTEM_ADMIN 已有 `iam.audit.export`（`RoleTemplateCatalog.php:99`），AUDITOR 有意不授予（:480）。
6. **前端不改，但必须如实记录一条既有不一致**：`SystemAuditPage.vue:282` 用 `uiCan('platform.audit','export')` 守卫导出按钮，而代码自有预设只给 SYSTEM_ADMIN 与 AUDITOR 授 `platform.audit => ['read']`（`RolePageAssignmentCatalog.php:98`、`:171`）⇒ 该按钮对这两个角色**都不渲染**（只有持有全部 UI 操作的 SUPER_ADMIN 才可能有）。因此 BUG-0209 的闭环证据**只能是 API 级**（真实角色 + 真实会话，同审计取证方式），不能写成「点击按钮成功」。补 UI 授权属页面权限变更，超出本计划范围，记入 §6。

#### Reason

现状把「能看审计」与「能搬走审计」压成一个能力，违反最小权限；`iam.audit.export` 这个能力本就存在，本步让它成为唯一入口。跨领域对应做法是把导出作为独立 scope（OAuth export scope），而不是 read 的隐含动作。

#### Risk

- 收窄 actions 会改变线上已发布能力行，`iam:sync-catalog` 会更新；**不触发** security reduction（判定不看 actions），无需 `--accept-security-reduction`。
- 线上 SYSTEM_ADMIN 是否真持有 `iam.audit.export` 取决于播种历史；缺失时须走现有带审计的角色授权接口（`iam.role.authorize`）显式补授，不改代码、不加旁路。
- 加 `IdempotentCommand` 后，未带 `Idempotency-Key` 的旧脚本开始收到 422；这是契约修正，须列入部署说明。
- 收紧守卫可能影响其它以 `iam.audit.read` 覆盖导出的用例；执行时跑全量 Platform/Authorization 相关套件确认。
- **UI 按钮不会因此出现**（见 Change 6）：若以「浏览器里能点导出」作为验收，本轮必然判失败。证据口径必须在报告里写清；把「按钮不渲染」误读成「未修复」是本节最主要的误判风险。

#### Verification

- `vendor/bin/phpunit --filter AuditQueryTest` 通过（正向 + 三个负向）。
- `php artisan capability:audit` 通过；`pnpm actions:check` 通过（路由/OpenAPI/action-input 三处能力一致）。
- `php artisan tinker --execute` 或部署后用真实会话实测（**API 级**）：只持 `iam.audit.read` 的 AUDITOR 导出 403；SYSTEM_ADMIN 导出 200 且写入 `iam.audit.exported`，敏感访问审计的能力码为 `iam.audit.export`。
- UI 点击路径记 `NOT RUN`（原因：按钮按现有预设不渲染，非本轮改动范围）。

### Step 5 — 生成物与契约同步（与 Step 1–4 同一变更）

#### Target

`pnpm actions:generate` 的 **7 个产出物**（`audit_action_manifest.mjs:500-530` 逐字节比对，缺一即红）：

- `docs/generated/page-actions.json`
- `frontend/src/generated/pageActions.ts`
- `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- `docs/generated/registered-resources.json`
- `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
- `docs/implementation/v27/resource-contract.json`
- `docs/implementation/v27/action-disposition.csv`

#### Current Behavior

上述产出物中 `system.audit.export` 关联能力是 `iam.audit.read`，与 Step 4 后的路由/action-input 不一致；`pnpm actions:check` 会判为 stale 并报 `is stale; run node scripts/generate_action_manifest.mjs`。

#### Change

1. 运行 `pnpm actions:generate`（真源：路由 + CapabilityCatalog + OpenAPI + 手写 `action-input.json`），禁止手工编辑上述 7 个产出物。
2. `docs/implementation/v27/action-disposition.csv` 的第 152 行会由 `iam.audit.read` 变为 `iam.audit.export`（`current_capability` 与 `new_capability` 都取 action 的能力码，`generate_action_manifest.mjs:1780-1781`）；`owner` 列不变（`moduleOwnerForCapability` 只看 `iam.` 前缀，:1060-1062）。
3. 不跑 `pnpm ui-permissions:generate`：UI 业务权限目录（`docs/generated/ui-business-permissions.json`）的真源未变，且该 generator 不在此次改动范围。注意 `ui-permissions:check` **不在** `gate:all` 的 22 个 gate 内，若改动它须手工验证。
4. 核对差异：只有 `system.audit.export` 相关行变化，无其它意外条目。

#### Reason

规则 16 要求契约、路由、动作、生成物与测试同批落地；手工改生成物会被 gate 覆盖并丢失。

#### Risk

若生成器除 `audit.export` 外还有漂移，说明工作区真源与上次生成不同步，须先确认来源再继续，不能连带提交无关差异。

#### Verification

- `pnpm actions:check` 通过，diff 只含预期条目。

### Step 6 — 部署、真实闭环与证据

#### Target

- `docs/superpowers/plans/2026-12-20-factoryhr-full-audit-closure-plan.md`（P1 状态行）
- 本轮证据记录（真实角色 + 真实数据的四类闭环）

#### Current Behavior

闭环计划把 4 个 P1 记为未修；§G.2 要求真实角色 + 真实数据的 E2E，且要求先消除部署/工作树漂移。

#### Change

1. **基线判定**：验收基线 = 工作区 HEAD（含已修的 0165/0166/0167），在同一 worktree 重新构建部署后再复验（不在旧部署上宣称修复）。
2. 部署前只读核查三项：`SYSTEM_ADMIN` 是否持有 `iam.audit.export`；有多少活跃账号的全部任职已结束（Step 2 影响面预告）；有多少 **DRAFT** 计薪批次含福利行（Step 3 `source_id` 变更后需作废重算，避免同批次出现两条福利行）。
3. 部署步骤：`php artisan iam:sync-catalog --reason=...`（发布 Step 4 的能力行），缺失授权时用 `iam.role.authorize` 补授。
4. 记录四组真实闭环：
   - 带手机号/证件号创建人员 → 201（此前 500），且 `/v1/health/ready` 的 `checks.app_key = true`。
   - 休假中主管对下属 Case 决策 → 409 `ASSIGNEE_INELIGIBLE`；管理员 override 仍可决策；恢复后正常（对应 §G.2 第 3 条的 BUG-0186 重放，需**新建**夹具：原夹具账号 15/16/17 已 DISABLED、投影 #2 REVOKED、`PENDING` 任务为 0）。
   - 跨版本同月重复记账被拒；审计 §37.58 的版本对在 `2027-03` 上只产生个人 160,000 / 单位 640,000。
   - AUDITOR 导出 403；SYSTEM_ADMIN 导出 200；缺键 422 —— 均为 **API 级真实会话**（与审计取证方式一致）。UI 导出按钮按现有 UI 预设对 SYSTEM_ADMIN / AUDITOR 都不渲染（§6 A-7），点击路径记 `NOT RUN` 并注明原因，**不得**因此判定 BUG-0209 未修复。
5. 上线后若存在因 Step 2 而变「不适任」的待办任务，由管理员 override 或手工执行 `php artisan workflow:reassign` 处理（调度器未启用，不会自动回收）；结果写入 Remaining Risks。
6. 只更新闭环计划的状态行；冻结的审计报告正文不改，历史缺陷编号不做状态改写。
7. 未执行的检查写 `NOT RUN`，失败的写 `FAIL`，不以快路径冒充 `PASS`。

#### Reason

V2.5/V2.7 证据驱动；部署漂移会让「已修」无法被证实。运维前置统计避免 Step 2 的行为变化在生产上变成事故。

#### Risk

若本轮无法重建部署，四项复验只能记 `NOT RUN`，本计划完成但闭环不成立，须在最终报告首行说明。

#### Verification

- 四条证据均可由他人按记录步骤复现；状态更新与证据一致。

---

## 4. Changed Files Tracking

| File | Action | Change |
| ---- | ------ | ------ |
| `deploy/compose/docker-compose.yml` | Modify | Step 1：`APP_KEY` fail-fast |
| `backend/app/Modules/Platform/Services/HealthService.php` | Modify | Step 1：`appKeyConfigured()` |
| `backend/app/Modules/Platform/Http/Controllers/ReadinessController.php` | Modify | Step 1：`checks.app_key` |
| `backend/tests/Feature/HealthProbeTest.php` | Modify | Step 1：期望补充 + 新增用例 |
| `backend/app/Modules/Workflow/Services/EmploymentAssigneeEligibility.php` | Add | Step 2：真实资格实现 |
| `backend/app/Modules/Workflow/Services/DefaultAssigneeEligibility.php` | Delete | Step 2：移除恒真 stub |
| `backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php` | Modify | Step 2：改用真实绑定 |
| `backend/tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php` | Add | Step 2：规则分支单测 |
| `backend/tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php` | Add | Step 2：决策拒绝 + override |
| `backend/tests/Support/PayrollTestCase.php` | Modify | Step 2：为未建 users 行的合成 principal 注入既有测试 fake，不放宽生产资格 |
| `backend/app/Modules/Payroll/Services/BenefitService.php` | Modify | Step 3：跨版本重复守卫 |
| `backend/app/Modules/Payroll/Services/BenefitPayrollInputService.php` | Modify | Step 3：按 employment × plan 取有效版本 |
| `backend/tests/Feature/Payroll/BenefitPayrollInputTest.php` | Modify | Step 3：跨版本用例 + 期望金额 |
| `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` | Modify | Step 4：read 收窄为 `['read']` |
| `backend/routes/api.php` | Modify | Step 4：导出改 `iam.audit.export` + 幂等 |
| `backend/app/Modules/IAM/Http/Controllers/AuditQueryController.php` | Modify | Step 4：敏感审计能力码 |
| `docs/openapi/openapi.yaml` | Modify | Step 1/4：readiness 的 app_key schema 与导出 x-capability |
| `docs/generated/action-input.json` | Modify | Step 4：`system.audit.export` 能力码；**非生成物，必须手改** |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | Step 4：矩阵能力码 + 幂等负测 |
| `backend/tests/Feature/Platform/AuditQueryTest.php` | Modify | Step 4：正向授权 + 三个负向 |
| `docs/generated/page-actions.json` | Modify | Step 5：`pnpm actions:generate` 输出 |
| `frontend/src/generated/pageActions.ts` | Modify | Step 5：`pnpm actions:generate` 输出 |
| `backend/app/Modules/IAM/Authorization/pageActions.generated.php` | Modify | Step 5：`pnpm actions:generate` 输出 |
| `docs/generated/registered-resources.json` | Modify | Step 5：`pnpm actions:generate` 输出 |
| `backend/app/Modules/IAM/Authorization/registeredResources.generated.php` | Modify | Step 5：`pnpm actions:generate` 输出 |
| `docs/implementation/v27/resource-contract.json` | Modify | Step 5：`pnpm actions:generate` 输出 |
| `docs/implementation/v27/action-disposition.csv` | Modify | Step 5：第 152 行导出动作能力码随生成器更新 |
| `frontend/src/generated/api.ts` | Modify | Step 5 / A-12：由 OpenAPI 生成 app_key 类型 |
| `docs/plans/2026-12-23-p1-defect-closure-implementation-plan.md` | Add | 本轮实施计划、真实变更清单、执行记录及验证边界 |
| `docs/superpowers/plans/2026-12-20-factoryhr-full-audit-closure-plan.md` | Modify | Step 6：P1 状态行 |

> 本表仅登记实际修改。冻结审计报告的预存修改不属于本轮成果，本轮未触碰；生成物仅由既有生成器更新。

---

## 5. Verification Checklist

### 5.1 主流程

- [ ] 带手机号/证件号创建人员返回 201（此前 500）。
- [ ] 休假中主管对下属 Case 决策返回 409 `ASSIGNEE_INELIGIBLE`；恢复后可正常决策。
- [ ] 跨版本同月重复记账被 `BENEFIT_PERIOD_DUPLICATE` 拒绝；计薪输入该员工该方案只出现一行且金额为最新版本。
- [ ] AUDITOR 导出 403；SYSTEM_ADMIN 导出 200；缺 `Idempotency-Key` 422（均为 API 级真实会话；UI 按钮不渲染，见 §6 A-7）。

### 5.2 关联流程

- [ ] 管理员 override（reason ≥ 10 字符）在不适任时仍能决策，并写审计。
- [ ] 改派路径（`ReassignmentService` 现负责人 / 候选过滤）在不适任时正确取消或跳过。
- [ ] 冲销（REVERSAL）与重记语义不变，净额截断行为不变。
- [ ] 已冻结薪资批次的快照不因读侧分组键变更而改变语义。
- [ ] `/v1/health` 仍 200 + degraded；`/up` 不受影响；`/v1/health/live` 不触碰任何依赖。
- [ ] 只读审计员仍可查询 `/v1/audit/events`（read 未被削弱）。

### 5.3 边界情况

- [ ] 账号不存在 → 不适任；账号停用 → 不适任；无任职关联的在用账号 → 合格。
- [ ] 全部任职已结束 → 不适任；两个任职仅一个在休假 → 合格。
- [ ] `SUBMITTED` 休假不构成不适任证据；休假起止当日判定正确。
- [ ] 任职区间按半开区间判定：`validTo` 恰为业务日期 ⇒ **已离岗**（不适任）；`validTo` 为 `NULL`/`''` ⇒ 长期任职（在岗）；`validFrom` 晚于业务日期 ⇒ 不计为有效任职，也不因此判不适任。
- [ ] 同月跨版本的 RECORD + REVERSAL 混合 → 取最新版本的净额且只有一行；最新版本净额为 0 → 该月无福利行。
- [ ] 历史已存在的重复行：计薪输入不双计，账本不改写。
- [ ] `APP_KEY` 存在但为空串 / 非合法 base64 / 解码后长度与 `app.cipher` 所需不符（AES-256-CBC 需 32 字节）→ readiness 判 false；`phpunit.xml:33` 的 `base64:AAAA…=` 判定为 true。
- [ ] 导出能力码在路由、OpenAPI、`action-input.json` 三处完全一致且 `pnpm actions:check` 绿；`iam.audit.read` 的 `actions` 只余 `read`。

### 5.4 Test / Build / Lint / Typecheck

- [ ] 目标用例：`HealthProbeTest`、`EmploymentAssigneeEligibilityTest`、`AssigneeEligibilityDecisionTest`、`BenefitPayrollInputTest`、`AuditQueryTest`。
- [ ] 回归套件：`--filter Workflow`、`--filter Lifecycle`、`--filter Engagement`、`--filter Talent`、`--filter Install`、`--filter Benefit`、`--filter Platform`、`--filter Time`。
- [ ] 全量门禁：`pnpm gate:all`（22 个 gate，fail-fast：phpunit、pint、phpstan、`capability:audit`、`arch:test`、openapi lint/validate/check、`actions:check` + `action-manifest`、前端 typecheck/lint/unit/build、product 审计、`e2e:real-evidence`）。
- [ ] 注意：`pnpm ui-permissions:check` **不在** `gate:all` 的 22 个 gate 内；本计划不改 UI 业务权限目录（`docs/generated/ui-business-permissions.json`），若执行中触及须手工加跑。
- [ ] 后端单跑命令：`.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`（不用 `artisan test`，128MB 会 OOM）。
- [ ] PHP 改动后：`vendor/bin/pint --dirty --format agent`。

### 5.5 证据纪律

- 未执行的检查记 `NOT RUN`，失败记 `FAIL`，不得由 focused test、mock 或旧证据代替 `PASS`。
- 部署侧动作（`iam:sync-catalog`、`iam.role.authorize` 补授、重新构建部署、密钥取回）与代码改动分开记录。

---

## 6. Plan Adjustment

> 执行期若发现影响范围扩大、本计划不准确或需改动额外文件，暂停并在此记录：原计划 / 新发现 / 调整原因 / 新增修改范围，等待确认后继续。

**A-1（自检，2026-12-23，获批前）：Step 3 读侧语义修正。**
原计划：读侧按 `(employment, plan)` 分组后「跨版本净额」输出一行。新发现：`reviseEnrollment` 保留旧版本区间，两版本是**修订关系**，净额相加会把审计实测的错误金额（260,000 / 1,040,000）固化下来，与 §G.2「按最新有效版本去重」及审计期望值（160,000 / 640,000）相悖。调整为：取组内最新版本（最大 `id`）并只计入其自身交易净额。

**A-2（自检）：Step 2 增加「账号不存在 ⇒ 不适任」。**
原计划：无任职关联一律合格（含不存在用户）。新发现：§G.2 明确要求「不存在审批人」返回 `ASSIGNEE_INELIGIBLE`，且 §37.59 正是以 user 999999 返回 true 作为缺陷证据。调整为：`currentAuthVersion === 0` 判为不存在 ⇒ 不适任；并把由此产生的测试夹具收口写成 Step 2.5 的显式动作。

**A-3（自检）：Step 1 增加「密钥须沿用历史密钥」。**
原计划未提密钥来源。新发现：库内已有 6/18 行密文，换新键会让既有密文永久不可解密。调整为在 Risk 与 Step 6 部署动作中明确禁止 `key:generate` 覆盖。

**A-4（自检）：Step 4 增加负测矩阵文件，并澄清其 gate 权重。**
原计划漏了 `tests/Authorization/endpoint_matrix.php`。新发现：该矩阵被 `capability:audit` 与两个 contract 测试读取，但**不校验能力码与路由一致**（只校验条目存在、能力存在、拒绝用例完整）。调整为：同步改矩阵，并在文档里如实标注「不改不会红、但会记录错误守卫语义」。

**A-5（第二轮自检，2026-12-23，获批前）：Step 4 的改动点由「3 处」更正为「4 处 + 1 个手写输入源」。**
原计划：只列路由、OpenAPI、CapabilityCatalog 三处。新发现：`docs/generated/action-input.json` 是 generator 的**手写输入源**（`generate_action_manifest.mjs:2220` 读取），其 `system.audit.export` 条目写死 `iam.audit.read`；不改它则 `generate_action_manifest.mjs:1482` 报「route capability 与 action capability 不等」，`pnpm actions:check` 直接失败。调整：把它列入 Step 4 Target 与第 4 节，并在 §1.2 明确「不允许手改生成物」的例外口径。

**A-6（第二轮自检）：Step 5 的产出物清单具体化。**
原计划：写「`docs/generated/*`」。新发现：`audit_action_manifest.mjs:500-530` 逐字节比对的是 **7 个**文件，其中 `docs/implementation/v27/resource-contract.json` 与 `docs/implementation/v27/action-disposition.csv` **不在** `docs/generated/` 下，原表述会漏掉它们的变更登记。调整：在 Step 5 与第 4 节逐一列出这 7 个文件。

**A-7（第二轮自检）：BUG-0209 的证据口径改为 API 级，并登记一处既有 UI 不一致。**
原计划：写「前端按钮已隐藏（`SystemAuditPage.vue:282`）」，暗示只是「对 AUDITOR 隐藏」。新发现：`SystemAuditPage.vue:282` 用 `uiCan('platform.audit','export')` 守卫按钮，而代码自有预设对 SYSTEM_ADMIN（`RolePageAssignmentCatalog.php:98`）与 AUDITOR（:171）都只授 `platform.audit => ['read']` ⇒ 该按钮对两者都不渲染，只有持有全部 UI 操作的 SUPER_ADMIN 才可能看到。调整：Step 6 的 BUG-0209 证据固定为 **API 级真实会话**（与审计 §37.56 取证方式一致），UI 点击路径记 `NOT RUN` 并注明原因；**不**顺手给 SYSTEM_ADMIN 补 UI 导出操作（属页面权限变更，超出本计划范围，另议）。

**A-8（第二轮自检）：§2.4 第 2 条的归因修正。**
原计划：写「只改路由会被生成器的一致性校验判为不一致」。新发现：生成器只强制「路由 ↔ OpenAPI ↔ action-input」三者相等，**不比对能力 `actions`**；`CapabilityCatalogTest` 只断言能力码存在与总数 206。故收窄 `iam.audit.read` 的 actions 不是 gate 硬要求，而是权威定义的语义修正（会显示在能力管理控制台并发布进 `actions_json`）。调整：§2.4 与 Step 4 如实区分「gate 强制项」与「语义修正项」。

**A-9（第二轮自检）：Step 2 的任职有效性判定改为半开区间，并防 `validTo` 空串陷阱。**
原计划：写「`validTo` 非空且早于业务日期 → 已结束」，并在 §5.3 写「`validTo` 恰为业务日期时视为在岗」。新发现两点：(1) 全库遗留时间谓词统一为半开区间 `valid_from <= date AND valid_to > date`（`AsOfQuery::whereValidOn`），因此 `validTo == 业务日期` 应判**已离岗**，原写法与库内约定相反；(2) `findEmployment` 用 `(string) $employment->valid_to` 组装 `EmploymentRef`，可空列会变成**空字符串**，而 `'' <= '2027-03-01'` 为 true —— 若按原写法直接比较，所有长期任职都会被判成已结束，等于把全部管理账号判为不适任（比原缺陷更严重的误伤）。调整：Step 2 规则 4/6 改为 AsOfQuery 同构判定，显式要求先处理 `null`/`''`，并把「尚未生效」与「已结束」分开取证。

**A-10（执行期，2026-12-23，用户已确认）：Step 2 延迟解析休假读端口。**
原计划：构造器直接注入 `LeaveRequestReader`。新发现：真实容器依赖为 `DecisionService → EmploymentAssigneeEligibility → LeaveRequestReaderService → LeaveRequestService → WorkflowCasePort → CaseCommandService → DecisionService`，只读探针已捕获循环。为什么需要调整：直接注入使审批服务无法构造，而假读端口单测不能证明生产绑定可用。调整：由 Provider 注入返回 `LeaveRequestReader` 的工厂闭包，在实际查询休假时才解析；保持资格规则、Contracts 边界与 Time 实现不变。新增修改范围：无新增文件，仍只涉及原 Step 2 的资格实现、Provider 和测试；feature 测试必须覆盖真实容器绑定。

**A-11（执行期，2026-12-23，用户已确认）：补齐 readiness 的 APP_KEY 契约。**
原计划：Step 1 只改运行配置、探针和测试。新发现：`HealthData.checks` 尚未定义新增的 `app_key`。为什么需要调整：遵守 OpenAPI 与实现同步规则。调整：在既有 `docs/openapi/openapi.yaml` 的 `HealthData.checks.properties` 补充 readiness 专用布尔字段，不改变旧 health 的 required 字段。新增修改范围：无新增文件，该文件原已列于 Step 4，增加 Step 1 的 schema 修改点。

---

## Plan Adjustment

### A-12（2026-12-23，用户授权按计划自主执行）：同步 API 类型

- 原计划：只列出 Step 5 的七个授权生成物。
- 新发现：A-11 增加 `HealthData.checks.app_key` 后，`pnpm openapi:check` 实际报 API 类型过期。
- 调整原因：保持 OpenAPI 与客户端类型同步，避免契约门禁失败。
- 新增范围：仅通过 `pnpm openapi:generate` 更新 `frontend/src/generated/api.ts`，不改前端业务或页面；执行顺序归入 Step 5。

## 7. Execution Log

> 每完成一个 Step 记录：Modified / Changes / Reason / Verification。

### Step 1 Completed

- Modified：`deploy/compose/docker-compose.yml`、`backend/app/Modules/Platform/Services/HealthService.php`、`backend/app/Modules/Platform/Http/Controllers/ReadinessController.php`、`backend/tests/Feature/HealthProbeTest.php`、`docs/openapi/openapi.yaml`。
- Changes：Compose 强制 APP_KEY；框架校验密钥；readiness 暴露 app_key；补齐健康 schema 与回归测试；恢复 Compose 原 LF 换行，避免整文件差异。
- Reason：BUG-0168；健康契约补齐按已批准 A-11 执行，历史密钥和既有密文未改。
- Verification：`HealthProbeTest|HealthTest` PASS（17 tests / 154 assertions）；`node deploy/scripts/openapi-lint.mjs` PASS（352 paths / 452 operations）；Compose 有效环境 rc=0，缺失/空 APP_KEY 均 rc=1。部署后的人员创建闭环待 Step 6，不据此宣称现网修复。

### Step 2 Completed

- Changed：新增真实资格实现、unit/feature 测试；Provider 延迟解析 Time 读端口；删除恒真 stub；PayrollTestCase 注入既有测试 fake。
- Summary：按 A-10 解决真实容器依赖循环，保持账号、半开任职区间、批准休假判定；无法读取的任职不作为终止证据。真实 reader feature 覆盖拒绝、override、恢复、改派及容器解析。
- Verification：早期 focused PASS（19 tests / 41 assertions）；后补 4 个边界用例已纳入完整 PHPUnit，修正 Payroll 合成 principal seam 后全量 PASS（3323 tests / 81819 assertions / 1 skipped）。此前联合回归的 11 errors / 2 failures 均由未建 users 行的合成 actor 导致，现已通过共享测试 seam 修复，未放宽生产规则。PHPStan 无错误；Pint 1787 files PASS；arch:test PASS（7 个既有非阻塞 warning），capability:audit PASS（49 个既有负测清单 warning）。

### Step 3 Completed

- Changed：BenefitService、BenefitPayrollInputService、BenefitPayrollInputTest。
- Summary：写侧按 employment × plan × month 的全部版本拒绝重复 RECORD；读侧只计最新 enrollment id 自身净额，source_id 跨版本稳定，保留 800 排序前缀与组内最小 id。最新版本净零不回落旧版；不改月份有效期、唯一索引、原始账本或冻结快照。
- Verification：观察到三项预期行为红测（跨版本可重记、历史双行、冲销后错误回落旧版），修复后 Benefit 套件 PASS（45 tests / 392 assertions），Pint PASS。既有同版本冲销及重记约束保持不变，未新增冲销后补记行为。

### Step 4 Completed

- Changed：路由、CapabilityCatalog、AuditQueryController、OpenAPI、action-input、endpoint_matrix、AuditQueryTest。
- Summary：导出独立校验 iam.audit.export，复用现有 IdempotentCommand；敏感审计记实际导出能力，不改角色/UI/MFA 策略。
- Verification：三个新增用例均先按预期失败；修复后 AuditQueryTest PASS（5 tests / 37 assertions），覆盖 readonly 查询允许/导出拒绝、缺键 422、同键重放仅一条导出和敏感访问审计。capability:audit PASS（保留既有 warning），Pint PASS。

### Step 5 Completed

- Changed：既有 generator 的七个授权产物及 A-12 的 api.ts。
- Summary：仅导出能力、关联 registry digest 和 readiness app_key 类型变化；CSV 是第 152 行更新，并非 152 条记录。未运行 ui-permissions:generate。
- Verification：actions:generate、openapi:generate、actions:check、openapi:check、Pint 均 PASS，已核对实际 diff。生成器有 Node DEP0190 既有弃用提示，不据此称为无 warning。

### Step 6 Completed（模块验收与同源部署；真实业务闭环未执行）

- Changed：本计划执行记录及全量闭环计划的 P1 状态行；未新增业务代码、数据库迁移或授权路径。
- Predeploy read-only：业务日 2026-12-23；SYSTEM_ADMIN 的 `iam.audit.export` 授权数 1；全部任职已结束的 ACTIVE 账号 0；含福利行的 DRAFT 薪资批次 0。
- Module acceptance PASS：受影响后端 43 tests / 212 assertions PASS（HealthProbe、EmploymentAssigneeEligibility、AssigneeEligibilityDecision、BenefitPayrollInput、AuditQuery）；`actions:check`、`openapi:check`、`audit_action_manifest`、`audit_page_model`、`audit_frontend_modules` PASS。全量 `pnpm gate:all` 不作为本轮阻塞项；既有运行记录在 `frontend:unit` FAIL，未修改测试或放宽时限。
- Build and deployment PASS：当前工作树构建 `factoryhr/php-app:p1-606d0905-20261223` 与 `factoryhr/frontend:p1-606d0905-20261223`；现有 5180 stack 的 php-app、php-worker、php-scheduler、nginx 已切换到 P1 镜像且均 healthy。临时注入已验证的历史 backend `APP_KEY`，未生成、旋转、打印或覆盖密钥；readiness 返回 200，`checks.app_key=true`、`migrations=true`、`workflow_assignees=configured`。部署证据：`output/release-evidence/p1-runtime/deploy-switch.log`、`deploy-verification.json`。
- Catalog publication BLOCKED：官方 `iam:sync-catalog --reason=...` dry-run 显示 registry digest `3884f1508d638f5a882688162a7e486a98361f1de0e8daebed47dc66b09f7642`，但因会收窄历史 `demo.hr`（user 2）的一条 authority binding，未擅自使用 `--accept-security-reduction`；正式发布记录为 BLOCKED，未写入 catalog。
- Real closed loops：BUG-0168 / 0186 / 0184 / 0209 均 NOT RUN。本轮按用户要求不创建真实业务夹具、不继续 API/session 闭环；UI 导出点击按既有预设不渲染，NOT RUN（计划外不补权限）。
- Historical evidence：历史福利 employment 1006 / plan 1 / enrollments 1–2 的 2027-03 RECORD 均已 REVERSAL，保持净额 0，未改写历史账本。
- Remaining risks：真实 API/session 闭环、目录正式发布及 UI 点击验证仍待运维/验收方执行；`workflow:reassign` 无自动调度，需合格管理员 override 或人工命令。未 commit/push；冻结审计报告未由本轮修改。

