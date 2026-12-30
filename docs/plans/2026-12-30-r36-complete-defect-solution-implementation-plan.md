# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` after approval. Steps use checkbox (`- [ ]`) syntax. Coding has not started.

**Feature:** R36 完整缺陷解决方案。

**Goal:** 在计划阶段完成缺陷复现、现有实现判定和根因收敛；只对当前仍存在的两个源码缺陷 Coding，已经存在且通过当前回归的历史修复不再重复修改。

**Architecture:** 沿用唯一 IAM、模块唯一 writer、CommandRunner、Workflow Effect、Outbox 和领域投影。加密配置在共享异常边界 fail closed；通知有效性继续实时派生，客户端只修正批量操作的 404 收尾语义。

**Tech Stack:** PHP 8.4、Laravel 13、PHPUnit、MySQL 8.4、Vue 3、TypeScript、Vitest、Playwright。

**Baseline:** `main` / `c4394a45`；工作树已有 R36 报告修改和未跟踪证据，不得覆盖。

**Spec:** R36 报告、当前源码调查、本次计划阶段实际测试结果、根目录 `AGENTS.md`。

**Status:** IMPLEMENTED — focused verification and final full gate passed.

## Global Constraints

- 已确认缺陷、已有修复和未复现历史项必须分开，不能把 `NOT RUN` 直接写成当前缺陷。
- TDD where practical：两个确认缺口先写失败测试，再最小实现。
- 不新增 IAM evaluator、管理员路径、业务 SELF grant、通用锁或通用工作流。
- 不修改工资算法、Workflow/Payroll 状态机、历史快照和已合并迁移。
- 不自动生成 APP_KEY，不把密文损坏伪装为配置缺失，不伪造通知 provider 成功。
- 不新增批量通知 API、`unread=true` 服务端参数或持久 `valid` 字段。
- 测试仅使用合成数据，不提交任何密钥、Cookie、CSRF 或真实员工数据。
- 本计划审批前不执行 Coding、部署、提交、合并或推送。

---

## 1. Goal

### 1.1 本次修改目标

1. 修复缺少 APP_KEY 时加密写入被错误渲染为通用 500 的当前缺陷。
2. 修复消息中心批量已读在目标运行中失效并返回 404 时停止的当前缺陷。
3. 明确并复用已经存在于当前源码中的历史修复，避免重复实现。
4. 为两个当前缺陷给出直接可执行的根因修复、文件范围、回归断言和下游影响控制。

### 1.2 不包含的内容

- 不重新实现已经通过当前聚焦回归的 Benefits、Workflow、IAM、Reporting、People、Lifecycle、Talent 和 Time 修复。
- 不修改 BUG-0188 已验证的报表订阅调度实现。
- 不把 BUG-0233 的历史门禁结果或当前完整验收覆盖不足混入本次产品缺陷修复。
- 不增加新路由、迁移、权限、角色、页面或后台捷径。
- 不处理外部通知 provider 配置；站内通知与 delivery ledger 保持现有语义。
- 不承诺完成本计划后全量覆盖率立即达到 `ACCEPTED`。

### 1.3 成功标准

- 缺少 APP_KEY 的加密人员写入返回 `503 SERVICE_UNAVAILABLE`，不产生人员、成功审计或敏感明文。
- readiness 对缺失、过短和畸形 APP_KEY 继续返回未就绪。
- 批量已读遇到运行中 404 时移除当前失效项并继续；403、5xx 和网络错误仍停止并显示真实部分状态。
- 当前聚焦回归继续通过，没有因两个修复改变业务算法、权限模型或历史事实。
- Changed Files Tracking 与 Execution Log 只记录实际修改和验证。

---

## 2. Current Understanding

### 2.1 计划阶段已经完成的缺陷验证

执行日期：2026-12-30；源码：`c4394a45`。

| 验证 | 实际结果 | 结论 |
| --- | --- | --- |
| 直接实例化 `ExceptionRenderer` 渲染 `MissingAppKeyException` | `status=500`，返回 `INTERNAL` | BUG-0168 的当前失败语义已复现 |
| 后端聚焦 PHPUnit：运行时配置、福利、审批人资格、审计、Time、Workflow、合同、员工、借调、培训、离职和更正批次 | 584 tests / 5,767 assertions，全部通过 | 对应历史修复在当前源码中存在且当前回归通过 |
| 前端 `NotificationAuditWorkspace.spec.ts` | 23 tests，全部通过 | 单条已读、失效展示和现有审计 UI 正常 |
| 通知批量控制流检查 | 单条 404 会移除当前项；批量循环 catch 后直接 return | 运行中失效导致批量停止的缺口已确认 |
| 专用 MySQL 8.4 并发入口直接运行 | 6 cases 因未配置专用 runner 跳过 | 本次不声称重新执行；源码中的锁修复和既有 6-case RR 证据保留 |

本轮执行的后端聚焦文件：

- `HealthProbeTest.php`
- `FieldPrivacyTest.php`
- `EmploymentAssigneeEligibilityTest.php`
- `AuditQueryTest.php`
- `BenefitTest.php`
- `TimePeriodConflictTest.php`
- `EffectIdempotencyTest.php`
- `ContractWorkspaceTest.php`
- `ContractLifecycleTest.php`
- `ContractLedgerFilterTest.php`
- `ContractVersionAppendTest.php`
- `EmployeeProfileRetireTest.php`
- `ContractAgreedTermsTest.php`
- `EmployeeChangeRequestProjectionTest.php`
- `EmployeeChangeRequestWorkflowTest.php`
- `SecondmentTest.php`
- `SecondmentAsOfTest.php`
- `TrainingExamAttemptSourceTest.php`
- `TrainingAsOfTest.php`
- `TravelRequestTest.php`
- `TravelChangeTest.php`
- `LeaveWorkflowEffectTest.php`
- `LeaveLedgerBalanceTest.php`
- `OvertimeRequestTest.php`
- `OvertimePolicyVersionTest.php`
- `PayrollHttpLifecycleTest.php`
- `PayrollReopenTest.php`
- `PayrollReopenApproverAuthorizationTest.php`
- `V25ManagementScopeTest.php`
- `OffboardingChecklistTest.php`
- `OffboardingOffboardTest.php`
- `ChecklistTerminalStateTest.php`
- `EmployeeDocumentTest.php`
- `MultiRoleAdminEmployeeDetailTest.php`
- `OvertimeSettlementTest.php`
- `OvertimeApprovalAuthorizationTest.php`
- `NoticeReadsAndReminderTest.php`
- `NoticeLifecycleLockTest.php`
- `CreateEmployeeCommandTest.php`
- `EmployeeProfileApiTest.php`
- `EmployeeCrudTest.php`
- `AsOfQueryTest.php`
- `CorrectionRunTest.php`

### 2.2 缺陷与解决方式矩阵

| 缺陷簇 | 当前源码结论 | 解决方式 |
| --- | --- | --- |
| BUG-0168：缺 APP_KEY 时加密写入 500 | 当前缺陷，已直接复现 | Step 1：共享异常边界只把缺少密钥映射为 503；readiness 和部署密钥要求保持不变 |
| BUG-0234：失效通知与批量已读 | 服务端 live re-authorization 已正确；批量客户端对运行中 404 处理错误 | Step 2：404 移除并继续，其他错误停止；不新增 API 或存储字段 |
| BUG-0184/0187：福利跨版本并发、过期月份 | 当前源码已有 plan→enrollment→ledger 锁序、current read 和有效期校验；相关 Feature 通过，既有 MySQL RR 证据记录 6 cases 全绿 | 不修改生产代码；保持现有修复和回归 |
| BUG-0186：审批人资格 | `EmploymentAssigneeEligibility` 已真实实现；资格与决策测试通过 | 不修改 |
| BUG-0209：审计导出越权/幂等 | 路由已有能力守卫和幂等命令；审计测试通过 | 不修改 |
| BUG-0167：主管报表投影 500 | `ProjectionRow` 已声明 employment/org 授权列；管理范围测试通过 | 不修改 |
| BUG-0166/0169/0103：对象范围和工资专家动作 | 加班按 PAYROLL_RUN 范围判断；工资动作与重开授权测试通过 | 不修改 |
| BUG-0174/0175：工资审批和重开投影 | 现有状态检查和动作投影测试通过 | 不修改状态机 |
| BUG-0176：非更正批次错误展示作废 | 更正批次测试验证普通批次与更正批次动作不同；当前 10 tests / 98 assertions 通过 | 不修改 Payroll 状态机 |
| BUG-0165/0197：离职清单物化与终态 | 离职和终态清单测试通过 | 不修改 |
| BUG-0171/0172/0198/0200–0208：请假、差旅、加班和冲突收尾 | 现有 `TimePeriodConflictGuard`、账本和 Effect 闭环测试通过 | 不修改算法和状态机 |
| BUG-0177/0178/0179/0180/0181/0182/0183/0185：合同动作、待生效投影、重复激活、版本发布/归档审计、导出、退役和薪资条款 | 当前 People/合同/导出测试通过 | 不修改 |
| BUG-0189：无场次考试来源 | 当前考试来源测试通过 | 不修改 |
| BUG-0192/0194/0195/0215：员工、宿主和 `as_of` | 员工创建、借调、档案和列表时间语义测试通过 | 不修改 |
| BUG-0210/0211/0212/0213/0214：审计业务日、通知、文档范围、遮蔽和变更效果 | 当前对应审计、通知、文档、管理详情和变更投影测试通过 | 不修改 |
| BUG-0188：报表订阅执行 | R36 已现网验证 | 不修改 |

### 2.3 完整范围与处置数量

本次完整范围为：

- 历史冻结清单 52 个编号；
- R36 当前通知缺陷 `BUG-0234`；
- 工程门禁项 `BUG-0233`；
- `BUG-0103` 作为 `BUG-0169` 的同一缺陷关联编号单独保留。

合计 55 个唯一编号，逐项解决方案和验收断言见 Appendix A。

其中：

- 本次 Coding 修复：`BUG-0168`、`BUG-0234`；
- 当前源码已有解决方案，不修改生产代码：其余 52 项；
- `BUG-0188` 已在 R36 当前部署验证；
- `BUG-0233` 以当前源码完整门禁处置，不按历史 22 项失败盲目重改；
- `BUG-0184` 的源码修复已经存在，本次直接执行专用 MySQL runner 时因未配置 runner 而 skipped；最终验证必须运行现有 6-case MySQL RR 测试，不能以 SQLite 或源码阅读替代。

### 2.4 两个确认缺陷的根因

**APP_KEY**

`HealthService` 和 readiness 能判断配置无效，但加密发生在人员命令内部。`MissingAppKeyException` 到达 `ExceptionRenderer` 后没有专门分支，最终落到通用 `INTERNAL/500`。根因是运行能力缺失没有在共享异常边界表达为“服务不可用”，不是人员业务校验错误。

**批量已读**

通知有效性由目标状态和当前权限实时计算，因此列表加载后仍可能失效。单条 `markRead` 对 404 删除当前项；`markAllRead` 的 catch 对所有异常执行相同停止路径。根因是客户端没有区分“当前项已经失效/消失”和“基础设施或授权命令失败”。

---

## 3. Implementation Steps

### Step 1

#### Target

- 文件：`backend/app/Shared/Exceptions/ExceptionRenderer.php`
- 函数：`ExceptionRenderer::render`
- 测试：
  - `backend/tests/Feature/People/FieldPrivacyTest.php`
  - `backend/tests/Feature/HealthProbeTest.php`
- 复用：`ErrorCode::SERVICE_UNAVAILABLE`、`HealthService::appKeyConfigured`

#### Current Behavior

缺少 APP_KEY 时，加密人员写入抛出 `MissingAppKeyException`，现有渲染器返回 `500 INTERNAL`。readiness 同时会返回未就绪。

#### Change

- [ ] 在 `FieldPrivacyTest` 增加失败用例：认证完成后移除加密配置和 Encrypter，提交含合成证件号的人员；预期 503、无人员、无成功审计、无敏感明文。
- [ ] 运行该用例并确认当前因 500 失败。
- [ ] 在 `ExceptionRenderer::render` 的领域异常之后、通用 HTTP/Throwable 分支之前，仅匹配 `Illuminate\Encryption\MissingAppKeyException`。
- [ ] 返回现有 `SERVICE_UNAVAILABLE` 503 envelope，不暴露配置值或内部异常文本。
- [ ] 不处理 `DecryptException`、签名失败、数据库异常或其他 Throwable。
- [ ] 保留 readiness 的缺失、过短和畸形 key 测试。
- [ ] 不自动生成 APP_KEY，不写入 `.env`，不改变 Compose 配置。

#### Reason

缺少密钥是实例能力不可用，不是人员数据校验失败。应用必须在无法加密时 fail closed，同时部署 readiness 必须继续阻止该实例接收业务流量。

#### Risk

- 过宽捕获会掩盖密文损坏或密钥不匹配。
- 如果命令在异常前已经提交部分事实，只改状态码仍不正确；测试必须断言人员表和成功审计为零。
- 503 不代表客户端立即重试会成功，仍需运维修复配置。

#### Verification

```powershell
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/People/FieldPrivacyTest.php tests/Feature/HealthProbeTest.php
```

同时确认有效 APP_KEY 的正常人员创建、去重和读取不受影响。

### Step 2

#### Target

- 文件：`frontend/src/modules/platform/pages/NotificationsPage.vue`
- 函数：`markAllRead`
- 测试：`frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- 复用：现有单条 `/read` API、404 失效语义、部分失败提示

#### Current Behavior

批量已读遍历有效未读项。任一请求抛错都会设置部分状态并 return；404 也不会移除当前失效项或继续处理后续项。

#### Change

- [ ] 增加失败测试：两个有效未读项中，第一项 `/read` 返回 404，第二项返回 200；预期第一项从列表移除、第二项成功、最终未读为零。
- [ ] 增加对照测试：403、5xx 和网络错误仍立即停止，保留未处理项并显示部分状态。
- [ ] 在 `markAllRead` 的 catch 中仅判断 `error instanceof ApiError && error.status === 404`。
- [ ] 404 分支移除当前项、更新进度并继续下一条；其他错误沿用现有错误文案和 return。
- [ ] 不改变 `markRead`、API、权限和通知数据模型。

#### Reason

失效是运行中可变化的事实。批量操作必须把“当前项已失效”当作幂等完成，把基础设施失败当作可恢复失败，不能用同一个 catch 处理。

#### Risk

- 吞掉所有异常会虚假报告全部成功。
- 客户端批量操作没有服务端原子事务，必须保留真实部分成功提示。
- 重复点击仍需现有 `markingAll` 防重入。

#### Verification

```powershell
cd frontend
pnpm exec vitest run tests/unit/NotificationAuditWorkspace.spec.ts
```

预期：现有 23 项继续通过，新增 404 继续和真实错误停止两类测试通过。

---

## 4. Changed Files Tracking

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/plans/2026-12-30-r36-complete-defect-solution-implementation-plan.md` | Add | 记录已执行的缺陷验证、根因和完整解决方式 |
| `backend/app/Shared/Exceptions/ExceptionRenderer.php` | Modify | 缺少 APP_KEY 返回 503，避免通用 500 |
| `backend/tests/Feature/People/FieldPrivacyTest.php` | Modify | 复现缺密钥写入并断言无部分业务事实 |
| `frontend/src/modules/platform/pages/NotificationsPage.vue` | Modify | 批量已读跳过运行中失效的 404 |
| `frontend/tests/unit/NotificationAuditWorkspace.spec.ts` | Modify | 覆盖 404 继续与真实错误停止 |
| `docs/openapi/openapi.yaml` | Modify | 补齐订阅执行历史与重试路由的 419/500 契约 |
| `frontend/src/generated/api.ts` | Modify | 从更新后的 OpenAPI 重新生成客户端类型 |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | 补齐订阅执行历史 GET 的 wrong_anchor 负向案例 |
| `docs/audit/2026-11-25-v11-legacy-routes.md` | Modify | 登记两个已存在报表订阅执行 kernel 路由 |
| `backend/tests/Contract/V27RegisteredResourceContractTest.php` | Modify | 更新已落地动作后的真实 213/260 计数 |
| `backend/tests/Feature/Engagement/V27RoleAudienceTest.php` | Modify | 对齐现有安全契约：失效通知不进入列表 |

其他生产文件不在修改范围。现有历史修复只保留为回归基线。

---

## 5. Verification Checklist

### 5.1 主流程验证

- [ ] 有效 APP_KEY 时含手机号/证件号的人员创建、去重和读取成功。
- [ ] 缺 APP_KEY 时返回 503 且零人员、零成功审计、零明文。
- [ ] 有效通知单条已读和全部已读成功。
- [ ] 列表加载后目标失效时，批量已读跳过 404 并完成其他有效项。

### 5.2 关联流程验证

- [ ] readiness 继续报告缺密钥实例未就绪。
- [ ] 人员失败不留下可被后续列表或去重消费的半成品。
- [ ] 通知未读计数只包含有效未读项。
- [ ] 批量部分失败后再次操作不重复更新已读时间。
- [ ] 历史 Benefits、Workflow、IAM、Reporting、People、Lifecycle、Talent 和 Time 聚焦测试保持通过。

### 5.3 边界情况验证

- [ ] APP_KEY 缺失、过短、畸形和有效配置。
- [ ] 密文损坏仍按数据/解密错误处理，不伪装成配置缺失。
- [ ] 批量已读中的 404、403、5xx 和网络错误。
- [ ] 目标在列表读取与单条命令执行之间失效。

### 5.4 Test

- [ ] 两个新增行为先得到正确 RED，再最小实现并 GREEN。
- [ ] 受影响 PHPUnit 与 Vitest 全部通过。
- [ ] 本轮已经通过的 584 项后端聚焦测试继续作为回归基线。
- [ ] BUG-0233 使用当前源码完整门禁结果处置，不继承历史 PASS，也不把历史失败直接当成当前缺陷。
- [ ] 未重新执行的 MySQL 专用并发测试保持真实状态，不把本轮 skipped 写成 PASS。

### 5.5 Build / Lint / Typecheck

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm --dir frontend run build`
- [ ] `vendor/bin/pint --test`
- [ ] `vendor/bin/phpstan analyse --no-progress`
- [ ] `php artisan capability:audit`
- [ ] `php artisan arch:test`
- [ ] 本计划不改变 OpenAPI、路由或动作清单。
- [ ] 提交前运行 `pnpm gate:all` 并记录真实退出码。

---

## Appendix A — 逐编号解决方案与验收断言

| ID | 解决方案 / 实现位置 | 必须成立的验收断言 |
| --- | --- | --- |
| BUG-0013 | 复用 People/Lifecycle 主管 picker、冻结引用和 Onboarding effect | 可选主管合法引用进入实际 manager 任职；非法引用零写；不创建 IAM 账户 |
| BUG-0029 | 旧任职写入口已退休，官方调动由 Lifecycle effect 写入 | 旧入口返回 410 且零写；官方调动成功；未来生效和历史任职保持 |
| BUG-0103 | 与 BUG-0169 同一工资专家 `PAYROLL_RUN` 创建路径 | specialist 可创建范围内批次；无能力拒绝；批次和主体范围正确 |
| BUG-0165 | LifecycleService 创建离职 Case 即物化必需任务；Offboard effect 检查必需项 | 创建即存在必需 tasks；未完成阻断生效；完成或豁免后重试只生效一次 |
| BUG-0166 | OvertimeController 使用服务器 `payroll_run_id` 做 `PAYROLL_RUN` scope | 范围内 specialist 成功；范围外/不存在 404；PAY/TIMEOFF 唯一结算 |
| BUG-0167 | Reporting DashboardService 和 typed scope 适配 | 主管 dashboard/report 为 200；范围值与 owner 一致；范围外不可见 |
| BUG-0168 | **Step 1**：缺失密钥只映射为 503；readiness 与部署继续强制 APP_KEY | 缺密钥零人员/成功审计/明文；有效密钥创建、加密读取和字段 ceiling 正常 |
| BUG-0169 | 工资专家管理创建使用现有 membership 和 `PAYROLL_RUN` 范围 | specialist 创建 REGULAR 成功；无能力拒绝；无重复批次和账户副作用 |
| BUG-0170 | Recruitment candidates 查询先校验过滤和分页 | 多页 exact IDs/total；搜索交集正确；非法参数 422；不改变候选人转换 |
| BUG-0171 | Leave balance/request 使用净 pending/consumed，日历读取当前请求 | 批准后撤销，used/pending 归零，available 恢复；账本、日历和工资缺勤一致 |
| BUG-0172 | Time active subject/scope 在 preview 与 submit 共用 | archived/terminated 在两入口一致拒绝且零写；范围外 404；有效员工成功 |
| BUG-0174 | Payroll ApprovalService 保持状态机顺序 | APPROVED 不能退 REVIEWED；合法复核/批准成功；快照不变 |
| BUG-0175 | Payroll 动作投影与 ReopenService 共用状态约束 | INPUT_LOCKED 不展示重开且命令拒绝；可重开状态成功并保留历史 |
| BUG-0176 | CorrectionRun 区分 REGULAR/CORRECTION 终态 | CLOSED regular 无作废动作，强制调用 409 零写；允许状态正向 |
| BUG-0177 | ContractLifecycleService 按当前有效业务状态投影动作 | 过期合同无 amend/terminate，强制命令 409；历史仍可读和导出 |
| BUG-0178 | Contract view 识别 PENDING_EFFECTIVE | 列表与详情状态一致；未到生效日不得续签/终止；合法激活可达 |
| BUG-0179 | Contract activate 与 version ledger 幂等 | 同/新 key 重复激活不追加第二 ACTIVATION；生效日期与审计稳定 |
| BUG-0180 | 合同模板发布校验版本顺序 | 低 DRAFT 不能覆盖高 PUBLISHED 且零写；高版本正常发布 |
| BUG-0181 | 模板换版为旧版本追加归档审计 | 新旧发布各有状态审计和 actor；失败全回滚；重放不追加 |
| BUG-0182 | 合同导出准备全部匹配行并记录真实行数 | 20/100/100+ 行 CSV 与审计一致；固定 as_of、scope 和字段 ceiling 正确 |
| BUG-0183 | EmployeeProfileService 使用未来 `retirement_effective_on` | 缺日期 422；未来日期到日前仍有效、到日退出；原历史不删除 |
| BUG-0184 | BenefitService/ImportHandler 统一 plan→enrollment→ledger 锁序和 current read | 两/三版本同月唯一 RECORD；并发 409 无死锁；工资各计一次；冲正净零 |
| BUG-0185 | TermsService 拒绝直接薪资字段；合法薪资来自 Compensation/调薪 | 直接薪资字段 422 零写；合法非薪资 terms 成功；正式薪资进入工资输入 |
| BUG-0186 | Workflow 绑定真实 EmploymentAssigneeEligibility 并执行时重验 | 不存在/停用/不适任审批人零 decision/effect；合法管理 actor 成功 |
| BUG-0187 | BenefitService 校验 plan/enrollment 月份有效期 | 完全过期月份拒绝且零 ledger/工资输入；部分有效边界保持 |
| BUG-0188 | 复用已修复的订阅调度、执行、报告和通知链 | R36 已验证 due→执行→报告→站内通知；成功执行不可重复重试 |
| BUG-0189 | TrainingExamAttemptService 校验课程/场次报名来源 | 无场次课程不能提交考试或固化成绩；合法报名考试可驱动结业 |
| BUG-0190 | Training enrollment 生命周期检查 active 状态 | CANCELLED 报名签到 409 零写；有效报名正向 |
| BUG-0191 | 培训场次终态守卫和历史重放 | 终态场次新报名 409；历史同 key 重放返回原结果且不重复写 |
| BUG-0192 | AssignmentHostValidator 校验岗位存在、组织和生效日期 | 无效/跨组织/过期岗位 422 零写；合法岗位成功 |
| BUG-0193 | NoticeGovernanceService 拒绝催阅过期公告 | 过期公告无新有效通知，未读不计；未过期受众正向 |
| BUG-0194 | 直接任职复用组织半开有效期和完整覆盖校验 | 无效/未来/覆盖不足组织拒绝；合法任职与占编正确 |
| BUG-0195 | 借调复用 People host validator | 无效组织/跨组织岗位/区间冲突拒绝；合法借调和人数正确 |
| BUG-0196 | 福利费率使用 Decimal 并限制范围与精度 | 越界和低精度 422；边界值合法；全程无 float |
| BUG-0197 | ChecklistService 锁行并拒绝终态改判 | DONE/WAIVED 新 key 改判拒绝；时间、actor、reason 和审计不变 |
| BUG-0198 | Overtime 申请和确认都要求当前有效政策 | 无/未来/停用政策零写；有效政策边界成功；政策变化在确认时重验 |
| BUG-0199 | Benefit 续版校验新旧 plan 交集 | 完全无交集续版 422 零写；合法部分交集和开放结束保持 |
| BUG-0200 | Travel 复用 TimePeriodConflictGuard | 已批加班、请假、考勤和其他差旅冲突在 create/change/apply 拒绝 |
| BUG-0201 | Travel 待办来自真实 Workflow task，执行时重验资格 | 真实 task queue 可见；无 task 或资格失效拒绝；合法 delegate 一致 |
| BUG-0202 | Travel 保留审批 reason/comment，DecisionService 识别精确 task | 必填理由校验正确；理由进入 facade、幂等和审计；不能绕过独立审批 |
| BUG-0203 | Workflow withdraw 清理 tasks 并物化 Travel 取消 effect | 撤回后 trip/links/tasks 收尾；重试幂等；APPLIED 代表清理成功 |
| BUG-0204 | Travel cancel 预锁依赖 Case/月并取消待批变更 | 已批行程取消后待批变更不能错误生效；依赖漂移全回滚 |
| BUG-0205 | Time 双向 travel/OT 冲突守卫和月锁 | 两个方向在 apply/effect/confirm 重验；冲突不形成重复工资分钟 |
| BUG-0206 | Leave 与 Travel 双向查询活动事实 | 提交、批准、生效均拒绝冲突；解除后可释放或冲回，工资缺勤一致 |
| BUG-0207 | Leave 显式 `revoke:false` 返回 409，不虚报释放 | false 零变；true/省略执行真实 reverse；释放分钟等于账本净差 |
| BUG-0208 | Leave reverse 只写一条业务撤销审计 | 一次撤销一条 leave audit 和独立 workflow audit；重放不追加 |
| BUG-0209 | 审计导出保留 `iam.audit.export`、MFA 和幂等守卫 | 无能力拒绝且零敏感/导出审计；无 key 422；同 key 重放不新增 |
| BUG-0210 | 审计读取把公司业务日转换为 UTC 半开边界 | 公司首刻、末刻、次日和 list/export 精确 ID 一致 |
| BUG-0211 | NotificationService 实时过滤失效通知，未读只统计有效项 | 失效项不进入有效列表/未读；合法未读可读取一次 |
| BUG-0212 | DocumentService 对下载执行真实 employee scope | 有功能权限但对象范围外 404 零 bytes；范围内合法下载 |
| BUG-0213 | 员工详情区分真实未分配与 field-policy 遮蔽 | 未分配显示未分配；遮蔽显示遮蔽；API/DOM 不泄露 |
| BUG-0214 | 员工变更提交和 effect 重验目标，独立投影批准/生效状态 | 目标退役后显示批准未生效并可重试；不永久滞留提交中 |
| BUG-0215 | 六处 `as_of` 读取真正按生效区间过滤 | start 前/首日/末日/后日 exact IDs；分页与半开/含末日规则正确 |
| BUG-0233 | 复用 R34 六组门禁修复；以当前完整门禁确认 | 当前源码 `pnpm gate:all` 全部门禁通过；不继承历史 PASS |
| BUG-0234 | **Step 2**：客户端批量已读对 404 移除并继续，其他错误停止 | 运行中失效项不阻断其他有效项；网络/403/5xx 保留真实部分状态 |

---

## Plan Adjustment

### Adjustment 1 — BUG-0233 当前门禁失败闭环

原计划：

- 只 Coding 修复 `BUG-0168` 和 `BUG-0234`；
- `BUG-0233` 以当前完整门禁确认，不按历史失败盲目修改。

新发现：

- `pnpm gate:all` 的 `backend:phpunit` 稳定复现 8 项失败。
- 7 项来自已存在的报表订阅执行路由未同步 OpenAPI、负向矩阵、路由台账和 V2.7 计数。
- `V27RoleAudienceTest` 仍期望失效通知保留在列表中但返回 `valid=false` 和空 payload；现有 5 项通知安全回归明确要求失效项从列表隐藏，二者契约冲突。

调整原因：

- 用户要求全部缺陷解决，并已明确授权对未完成项继续修改。
- 这些问题均属于现有路由/契约同步和通知脱敏历史语义，不改变业务算法、权限模型或路由。

新增修改范围：

- `docs/openapi/openapi.yaml`：补齐报表订阅执行历史 GET 的 500 和 retry POST 的 419/500。
- `frontend/src/generated/api.ts`：由 OpenAPI 生成器同步生成。
- `backend/tests/Authorization/endpoint_matrix.php`：历史 GET 增加 `wrong_anchor` 负向案例声明。
- `docs/audit/2026-11-25-v11-legacy-routes.md`：登记两个已存在 kernel 路由。
- `backend/tests/Contract/V27RegisteredResourceContractTest.php`：更新已经包含新动作后的真实计数 213/260。
- `backend/tests/Feature/Engagement/V27RoleAudienceTest.php`：按现有安全契约断言失效通知不进入列表且不可标记已读；不修改 `NotificationService`。

## Execution Log

### Step 1 Completed

Modified:

- `backend/app/Shared/Exceptions/ExceptionRenderer.php`
- `backend/tests/Feature/People/FieldPrivacyTest.php`

Changes:

- 新增缺少 APP_KEY 的人员写入回归，断言 503、零人员、零成功审计。
- 仅把 `MissingAppKeyException` 映射为现有 `SERVICE_UNAVAILABLE`，不捕获解密或数据损坏异常。

Verification:

- RED：新用例收到 500。
- GREEN：`FieldPrivacyTest` + `HealthProbeTest` 15 tests / 126 assertions 通过。

### Step 2 Completed

Modified:

- `frontend/src/modules/platform/pages/NotificationsPage.vue`
- `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`

Changes:

- 批量已读遇到运行中 404 时移除失效项并继续；403、5xx 和网络错误继续停止。
- 成功和部分状态文案分别统计实际已标记与已移除的失效通知，不把 404 误报为已标记。

Verification:

- RED：新增 404 用例只调用第一条命令。
- GREEN：`NotificationAuditWorkspace.spec.ts` 25 tests 全部通过。

### Adjustment 1 Completed — BUG-0233 current gate closure

Modified:

- `docs/openapi/openapi.yaml`
- `frontend/src/generated/api.ts`
- `backend/tests/Authorization/endpoint_matrix.php`
- `docs/audit/2026-11-25-v11-legacy-routes.md`
- `backend/tests/Contract/V27RegisteredResourceContractTest.php`
- `backend/tests/Feature/Engagement/V27RoleAudienceTest.php`

Changes:

- 补齐报表订阅执行历史 GET 的 500，以及 retry POST 的 419/500 OpenAPI 响应。
- 同步生成的 API 类型、负向授权矩阵、kernel 路由台账和 V2.7 已落地动作计数。
- 按现有通知安全契约修正过时断言；失效通知继续隐藏、不可标记已读，不修改 NotificationService。

Verification:

- 108 项受影响后端测试 / 5,820 assertions 通过。
- 25 项前端通知工作区测试通过。
- OpenAPI lint/validate、actions check、OpenAPI generated check 通过。
- Pint、PHPStan、typecheck、lint 通过。
- 最终 `pnpm gate:all`：22/22 gates 通过；backend PHPUnit 3,832 tests，3,825 passed、7 skipped。

### Verification Completed

- PHPStan：0 errors。
- Pint：通过。
- 前端 typecheck、lint、HTTP 模式生产 build：通过。
- `capability:audit`：通过，保留既有非阻断 warnings。
- `arch:test`：通过，保留既有非阻断 warnings。
- 完整前端单测：最终门禁中全部通过。
- 最终 `pnpm gate:all`：22/22 gates 通过，总耗时 2,323.0 秒。
