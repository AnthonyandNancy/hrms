# Implementation Plan

**Feature:** 054cf234 管理后台审计缺陷最小范围整改

> **For agentic workers:** Step 1–32 的非条件范围已按原批准执行。Q01–Q10 的 PA-008 候选政策于 2026-12-13 获用户明确逐项范围批准，正在按本文逐步验收；每个独立行为采用 TDD，未列入 PA-008 的扩展仍须另行调整。Q12 未获运行环境写入或部署授权。

**Goal:** 在现有模块、单一 IAM、单一授权求值及 owning writer 内修复已确认的接口、状态、导航、投影和消费者断点，不用扩大权限或改写历史消除 FAIL。

**Architecture:** 保留现有 Laravel/Vue 模块边界；在数据源、请求边界或实际消费者处补齐信息。路由、OpenAPI、action/resource manifest、生成物及真实负例同步；产品政策、业务算法和存量补偿另设批准门禁。

**Tech Stack:** PHP 8.4 / Laravel 13；Vue 3.5 / TypeScript 5.9 / Pinia 3 / Element Plus 2.14；PHPUnit、Vitest、Playwright；OpenAPI 3.1；测试 SQLite 与隔离 MySQL 8.4。

**Date:** 2026-12-11（Asia/Singapore）

**Baseline:** `054cf2349b5389ff2cc7aeed424cb4e00367f41a`

**Status:** `PARTIAL — STEPS 1–32 COMPLETE FOR LOCKED NONREAL SCOPE; Q01/Q02/Q03/Q04/Q05/Q06/Q07/Q08/Q09/Q10 PA-008 TARGETS PASS ON SCOPED NONREAL EVIDENCE; Q12 NOT RUN/BLOCKED`。Q01–Q10 的最终 PA-008 状态、精确 RED/GREEN、静态门禁和独立 source review 见下方 2026-12-14 PA-008 final closure checkpoint。Q02-A 保留真实 MySQL/Travel prelock 限制；Q07-A 保留真实并发限制；Q08/Q09/Q10 的 focused suites、契约和静态门禁已通过，但 SQLite/queue fakes 不代表真实 worker、MySQL 或 Redis 闭环。Q12 remains read-only preflight only: the local long-lived Compose stack is not current-source isolated, required fixture/authority/session/download inputs are absent, and no build, startup, seed, migration, authentication write, worker, download or business endpoint was run. 用户禁止暂存、提交、推送、部署和生产数据库写入。全局 `git diff --check` 仍受既有/条件前端 CRLF 与 trailing-whitespace 差异影响；对应目标使用 scoped 或 `core.whitespace=cr-at-eol` 检查。Step1 历史指标和其他未恢复命令/RED 缺口继续按§7保留，不能以当前检查冒充历史证据。

## Global Constraints

- 遵守 `AGENTS.md`、`backend/AGENTS.md`、现有 Accepted ADR；修改共享 UI/员工导航前重新阅读 ADR-0041、`docs/05-ui-guidelines.md` 和 V2.6 remediation plan。
- 保持一个 IAM、一个授权求值路径、一个角色写入路径和代码编译的 capability/page/action/UI permission 白名单。
- 页面访问、菜单显示、UI 操作、后端执行、对象范围、字段上限独立；不得用 COMPANY、业务 SELF、通配或管理员快捷路径消除失败。
- actor 仅来自服务器认证会话；employee subject 显式选定或来自领域对象。员工创建、导入、清单完成均不得自动创建 IAM 账号。
- 保持 one writer per table；跨域只用 Contracts/投影；不新增跨域 raw `DB::table` 写入。
- 不改工资算法、工资发布状态机、审批状态机、金额处理、已发布快照或历史事实；必要业务调整必须单独批准。
- 不编辑已合并迁移。条件步骤如需新迁移，先提交具体 Plan Adjustment；本轮核心步骤不执行数据修复、demo reset 或 seed。
- 不新增依赖、UI 库、授权服务、通用框架或未来能力；不做无关重构。
- 只修改 Step Target 和生成物白名单中的文件；额外文件、范围扩大或原计划不准确，必须暂停并按 §6 提交调整。
- 不提交、暂存、推送、部署或重置用户工作树；不覆盖已有报告、TSV、证据、临时调查文件。
- 未执行的检查记 `NOT RUN`；实际失败记 `FAIL`；环境/决策阻塞记 `BLOCKED`。不得把 mock/focused PASS 当作真实闭环 PASS。
- 本计划审批阶段只允许新增本文。PA-008 后续明确批准仅解锁其列出的 Q01–Q10 保守政策；不包含 Q12 环境写入/部署、生产数据操作或历史补偿。

## 1. Goal

### 1.1 本次目标

1. 把上一轮 Current Understanding、Impact Map、Mini Plan 固化为可追踪、可逐步验收的执行边界。
2. 第一执行批次为 Step 1–32：解决已核实、无需更改产品政策的边界问题，并执行受影响验证。
3. Step 33–42 保留全部条件修改族，明确决策和文件候选；在具体决策及 Plan Adjustment 获批之前不 Coding。
4. 每个独立修改先有能在当前生产调用链失败的测试，再做最小实现；逐文件更新 Changed Files Tracking，逐 Step 更新 Execution Log。
5. 保持已有正向实现和正确拒绝：scope 404、CSRF 419、SoD、字段 ceiling、freeze、配额、版本/幂等冲突等不能为“全绿”而放宽。

### 1.2 不包含内容

- 不承诺自动关闭索引中的全部 115 条 FAIL；重复复验、证据前提错误、产品决策和交付文档缺陷必须单独 disposition。
- 不把旧 f75f088e 索引或历史 BUG 表全部变成当前任务。
- 不修改当前权威 TSV、审计报告和既有证据；若后续要求更新验收证据，先批准明确文件范围。
- 不直接修复 `LIVE-PAY-054-FIELD-001` 或 BUG-0115 的所谓跨主体泄露：现有证据分别遗漏动态 P3 grant、包含 COMPANY grant，先核验前提。
- 不统一替换所有 `workflow.noop`，不更改 generic/notice/未实证模板。
- 不回写旧案例快照、不直接改变已 APPLIED effect、不重放旧 noop、不修改既存导入任务的 normalized 数据。
- 不引入租户/SaaS 控制面、员工自助、强制 MFA、第二 IAM 或第二字段求值器。
- 不强制完整 `gate:all`、全部 E01–E32、全模块真实数据或全视觉矩阵；保留受影响门禁和最小真实闭环要求。

### 1.3 成功标准

- Step 1–32 的每个独立行为有红绿测试记录，所有文件在白名单内；发现新范围时实际暂停。
- query/as_of、对象 ID、完整版本、下载元数据、响应字段和历史 job 能通过原生调用链完整传递。
- capability、UI permission、对象 scope、SoD、字段 ceiling、MFA、CSRF、幂等和历史不可变性不退化。
- 受影响 Test / Build / Lint / Typecheck / OpenAPI / manifest / capability / architecture 有真实输出；未运行项如实保留。
- 最小真实闭环在用户批准的隔离测试环境验证，不能由 mock 成功替代。
- Step 33–42 的状态仍可为 `BLOCKED — DECISION REQUIRED`；第一批次完成报告必须列出这些未修改内容，不能宣布全体审计缺陷已关闭。

## 2. Current Understanding

### 2.1 基线、证据与工作树

| Item | Established Value |
| --- | --- |
| HEAD | `054cf2349b5389ff2cc7aeed424cb4e00367f41a` |
| 当前状态来源 | `docs/testing/evidence/2026-12-09-054cf234-redeploy/live-case-index-054cf234.tsv` |
| 数据行 | 379：248 PASS / 115 FAIL / 1 UNVERIFIED / 15 BLOCKED |
| TSV SHA-256 | `ab8c194c44ba50a8cd45e0644c0254a80913f028453612b2c59940abfff6b255` |
| 报告 SHA-256 | `135b41c9f2bfa61028fde377fdb3bc58dfb344d91786ecd67b67a7e75d6c3312` |
| 报告 | `docs/testing/后台管理系统全量测试与缺陷审计报告.md`；header/final section 的 377/378 是旧快照 |
| 进入阶段时状态 | 用户已有报告、旧 TSV、未跟踪证据及调查文件；业务源码 diff 为空 |
| 已有计划目录 | 正式执行计划集中于 `docs/superpowers/plans/`；`docs/plans/` 仅有 v25 基线资源，因此沿用前者 |
| 项目路径规则 | `.ai/rules` 不存在；docs/frontend/scripts 下未发现更具体 AGENTS |

本文不覆盖旧计划，也不继承旧计划的 demo reset、数据重建或“已通过”声明。

### 2.2 当前调用链与状态所有权

| Chain | Producer / Owner | Consumer / Confirmed Break |
| --- | --- | --- |
| 筛选 | SearchPanel → 页面 refs → API adapter → list controller | 空默认值被 normalise 成 `{}`；Users 把缺 key 当不变，page watcher 与手工 load 可重复请求 |
| 导航日期 | list applied as_of → router/tabs → detail adapter | tab 只保留 path/name；员工详情丢 as_of，未来对象以 today 查询正确返回404 |
| 字段 | IAM CapabilityAuthorizer / FieldPolicyService → FieldSet | People detail 硬编码嵌套 person/terms，未完整消费同一字段决策；flat schema 不能直接 mask 整包 |
| 执行授权 | route permits/allows → controller scope → domain writer | UI permission独立；payslip ID错当run ID；ROLE sole-requester和指定CASE白名单缺项 |
| Workflow | DecisionService → case frozen snapshot → EffectExecutor → owner handler | 差旅/加班/更正 noop APPLIED 无业务应用；viewer投影用requester；失败 details丢失 |
| Organization / People | owning Position/OrgUnit/DepartmentMembership service | 创建内存status空；要求提交partial却存完整版本；closure重复；有效期首日截断撞CHECK |
| Import | Platform template/parser/preview/hash/commit/retry → domain handler | CSV说明进入数据、sparse XLSX丢列；diff没消费、历史job未恢复；legacy批次为孤儿 |
| Recruitment | service写需求/case → controller response → frontend normaliser | GET applications未登记；创建201少title/org；状态标签和报表query错位 |
| Reporting | ReportService / ExportService / ExportJobRunner → API/UI | run返回items缺rows/subtitle；Blob错误reason丢失；次数/历史未回读 |
| Payroll reads | run membership + AssignedRunAuthority → fields/membership → payslip projection | UI排除PAID/CLOSED；period-only与run锚点不符；静态绑定不能代表有效权限全集 |
| Domain UI gaps | Contracts / Training / Benefits / Notice / Lifecycle owning services | 模板引用、checkout、plan选择、清单、排期等存在能力或语义断点；部分需先确认政策 |

### 2.3 已确认的影响与不修改面

- 直接修改源头/边界/消费者，不以前端默认值填补错误响应，不创建第二 writer。
- 共享修改重点检查 `resourceGetBlob`、tabs、EmployeePicker、ImportWizard、WorkflowCaseGateway、CapabilityAuthorizer 的全部实际调用者。
- 修改 route/input/output 时同一步同步 OpenAPI、生成类型、registry、action/resource和负例；不等到最后才发现 contract drift。
- 保留已修复的历史根因：旧 Leave scope/余额/主管输入、export authVersion、projection identity、CSRF路由组、工资动作/封账导出等不自动再改。
- BUG-0027 仅当前角色/数据未复现；裸 Employment constrain 的 ORG_UNIT/ORG_SUBTREE 风险为关联回归，不得宣称全 scope 修复。
- BUG-0038是字段消费缺口，不据P1 email存在宣称敏感泄露。
- `LIVE-PAY-054-FIELD-001`：静态 authority_bindings遗漏 AssignedRunAuthority；官方建批次产生 PREPARER、角色声明可展开动态 P3。先差分验证，当前无直接投影修改授权。
- BUG-0115：证据中有 COMPANY benefit.read，不证明越权；窄 grant 列表 constrain 风险另需真实样本。
- BUG-0099：APPROVED与FAILED分离、savepoint、五次升级是现有Accepted设计，不能按普通缺陷删除。
- R173加班补救请求路径缺 `/time`，该404不是正确专用入口失败的证据。

### 2.4 决策门禁

| Gate | Decision Required | Blocked Steps |
| --- | --- | --- |
| Q01 | 未编译 People terms 字段的精确 key/grade，以及正常空值/隐藏的展示约定 | 33 |
| Q02 | Time新模板发布、专用/通用共同application、存量补偿边界 | 34 |
| Q03 | 合同模板可选性、有效版本、正文/引用关系 | 35 |
| Q04 | 招聘owner持久化；关闭opening与迟到审批/父子状态策略 | 36 |
| Q05 | course不可变字段的明确拒绝；checkout使用POST补录还是PATCH；plan读取职责 | 37 |
| Q06 | 福利操作→UI operation映射、日期可选版本、picker读取授权边界 | 38 |
| Q07 | 入职草稿终态释放、旧key重放、终态lane、清单承载页及责任人 | 39 |
| Q08 | notice ACK的UI read语义、history对象投影、显式计划/实际时间、approved-only scheduler | 40 |
| Q09 | 绩效评分/零分/结案/重评分/奖金，以及compensation后继有效期 | 41 |
| Q10 | HR UI职责、招聘COMPANY组织写scope、配置prepare职责、feature flag语义、access-review是否原生UI | 42 |
| Q11 | legacy imports端点保留deprecated投影还是退役；不新建旧批次writer | 23（仅端点部分） |
| Q12 | 隔离真实测试环境、合成数据写权限、worker/队列/下载的执行授权 | 32的真实闭环部分 |

未明确选择的gate不得由实施者猜测。用户仅批准本文时，执行范围是Step 1–32中非条件部分；到条件边界暂停，列出具体待确认项。

## 3. Implementation Steps

### 3.1 执行方法、顺序及文件白名单

- Step 1–32按顺序执行；同一Step含多个独立行为时，各自完成红→绿，不把几个假设一次打包实现。
- 每次改文件后立即更新§4；Step完成立即记录§7。测试/生成文件也是修改文件，不豁免。
- 每个行为的微步骤：`[ ]` 写失败测试 → `[ ]` 确认失败原因 → `[ ]` 最小实现 → `[ ]` 运行该测试及关联负例 → `[ ]` 更新文件表和日志。
- 功能纯文案/布局是否补测试按项目规则判断；交互、状态、权限和数据逻辑必须有有意义的回归。
- 同一生成文件可被多个Step修改，但每次生成仅允许所属operation/registry引起的diff；无关大量变更则暂停。
- 计划中的code block是关键接口或行为约束，不授权绕过类型检查、生产调用链和现有业务校验。

#### G：伴随契约/目录变化允许的生成物

以下不是允许批量重写的通用范围；仅对应Step实际源变更时，通过现有生成器更新：

- `frontend/src/generated/api.ts`
- `frontend/src/generated/pageActions.ts`
- `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- `docs/generated/page-actions.json`
- `docs/generated/registered-resources.json`
- `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`
- `docs/implementation/v27/resource-contract.json`
- `docs/implementation/v27/action-disposition.csv`
- 如确实改编译UI catalog：`frontend/src/generated/uiBusinessPermissions.ts`、`backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php`、`docs/generated/ui-business-permissions.json`、`backend/database/seeders/sql/iam_ui_permissions.sql`。这些文件不等于执行SQL或发布现库角色权限。

生产修改白名单是每个Step的Target＋对应G。未列的测试helpers、接口实现、middleware alias、迁移和报告文件需Plan Adjustment。

### Step 1: 执行入口、基线与隔离

#### Target

- 本计划的Status、Changed Files Tracking、Execution Log。
- 无业务源码修改；读 `AGENTS.md`、`backend/AGENTS.md`、V2.6导航计划及相关ADR。

#### Current Behavior

当前仅创建计划；用户工作树已有证据和文档改动。不能用clean/reset获取“干净”环境。

#### Change

- 用户批准后先启动executing-plans或subagent-driven-development，执行using-git-worktrees的安全检查。
- 验证HEAD、源diff、两个hash及当前index计数；若HEAD或已调查源码不同，暂停调整基线。
- 使用隔离工作树时不搬动、清理或提交用户证据；新增目录/分支位置按该skill检查，不改`.gitignore`绕过约束。
- 确认测试写入只针对测试库；真实测试由Q12另行批准。

#### Reason

后续编码必须建立在可复现基线，不能误把用户改动或新部署当作本文前提。

#### Risk

错误工作树/DB连接会污染证据或真实数据；发现源dirty、部署sha不一致即停。

#### Verification

- [ ] `git rev-parse HEAD`仍为本文基线；`git diff --name-only -- backend frontend scripts deploy package.json docs/openapi`无未知修改。
- [ ] hash及379计数与§2一致；不自动改报告的377/378。
- [ ] Execution Log记录执行模式、工作树、测试库身份，不写凭据。

### Step 2: UI permission manifest声明边界（C4 / BUG-0032）

#### Target

- Modify `scripts/generate_ui_business_permission_manifest.mjs::readCatalogSource`。
- Modify `scripts/tests/generate_ui_business_permission_manifest.test.mjs`。
- 仅在输出与源一致确有差异时更新G中的UI生成物；不改catalog权限内容。

#### Current Behavior

consumerBlock从等号读到EOF，吞入下一条`export`，纯读audit在HEAD抛`Unexpected token export`。

#### Change

限定三个目标声明各自完整initializer边界。优先复用已安装TypeScript parser；若现有script不能直接访问该依赖，采用仅针对这三个已知声明的有界提取，不新增依赖/泛化扫描器。测试真实catalog带尾随export、字符串/注释内括号、未知key、遗漏consumer及stale artifact。

#### Reason

先恢复既有权限编译审计，后续registry和生成物修改才能被有效检查。

#### Risk

截断过早会静默漏消费者；宽松解析会绕过whitelist。不得以捕获异常返回空目录使audit绿。

#### Verification

- [ ] `node --test scripts/tests/generate_ui_business_permission_manifest.test.mjs`：parser回归先红后绿。
- [ ] `node scripts/audit_ui_business_permission_manifest.mjs`：不存在SyntaxError，未知键/陈旧生成物仍失败。

### Step 3: 搜索重置与目录选择（A1 / BUG-0030、0037）

#### Target

- Modify `frontend/src/modules/platform/pages/SystemUsersPage.vue::applyUserFilters/resetUserFilters`。
- Modify `frontend/src/modules/platform/pages/SystemPagesPage.vue`所属目录SearchField。
- Modify `frontend/tests/unit/systemUsersPage.spec.ts`、`systemPagesPage.spec.ts`。

#### Current Behavior

Users空defaults变`{}`，reset委托apply导致keyword/status/role保留；page变化和手工load可双GET。目录是el-input，后端按id/code精确匹配，不接受中文名称模糊查找。

#### Change

Users显式清空三项并复用唯一第一页刷新路径，保留现分页watch；apply末尾也用该路径：

```ts
function reloadUsersAtFirstPage(): void {
  if (page.value === 1) void loadUsers()
  else page.value = 1
}
function resetUserFilters(): void {
  search.value = ''
  filters.status = ''
  filters.roleCode = ''
  reloadUsersAtFirstPage()
}
```

目录改为已有directories的中文label、page code value，复用PageEditDrawer选择模式；不改SearchPanel normalise及backend filter。

#### Reason

页面拥有应用状态；缺key语义不能通过全站改共享primitive纠正。

#### Risk

重复请求、草稿自动查询、同名目录误选；目录只是显示，不是授权selector。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/systemPagesPage.spec.ts`。
- [ ] p2+组合筛选reset：三项空、p1、一次users GET；输入不请求，query后请求。
- [ ] 中文label/code参数、同名目录、清空及目录刷新，不做模糊匹配。

### Step 4: 考勤二进制导出（A2 / BUG-0045）

#### Target

- Modify `frontend/src/modules/time/attendance/api.ts::exportAttendanceRecords/rawGet`。
- Modify `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts`、`AttendanceWorkspace.spec.ts`。
- `resourceClient.ts::resourceGetBlob`在Step29只补错误处理；本Step不改变全局URL语义。

#### Current Behavior

`slice(3)`得到仍以`/`开头的`/time/...`，`new URL`覆盖base中的`/v1`；HTML200被text重包成CSV，UI假成功。

#### Change

用正确API base/path构造完整`/v1/time/attendance/records/export`，复用已有binary GET方式；保留BOM和原始字节；HTML或非预期文本不能提示导出成功。已有import下载方法作为working reference；不改后端export query/scope/audit。

#### Reason

问题是URL和transport，不是后端CSV数据生成。

#### Risk

重复`/v1`、root-relative覆盖、absolute base、丢BOM、错误HTML误下载。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/attendanceWorkspaceTabs.spec.ts tests/unit/AttendanceWorkspace.spec.ts`。
- [ ] 断言完整path而非export子串；相对/绝对base、带无尾斜杠均一致。
- [ ] CSV原字节/BOM一致，HTML200拒绝且无成功提示。

### Step 5: 空上下文清状态与加班subject（A2 / BUG-0046、0091）

#### Target

- Modify `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue::resetFilters/loadRecords/loadPunches`。
- Modify `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`选择员工的查询参数。
- Modify `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts`、`attendancePunchesTab.spec.ts`、`OvertimeWorkspaceTabs.spec.ts`。

#### Current Behavior

reset只清filter，缺month早return后table仍读旧projection。加班明确员工仍发`view:self`，服务端只接受team，422升级为整页错误。

#### Change

清records/punches/items/total/page/errors并使旧响应失效；复用本页空context处理及Leave/Travel sequence。加班查询显式employment_id，移除不支持的self参数；不新增server SELF。

#### Reason

清筛选必须同时失效旧结果；管理主体不等于登录者本人。

#### Risk

晚到响应回填、分页未清、team正常请求被旁路错误拖垮。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/attendanceWorkspaceTabs.spec.ts tests/unit/attendancePunchesTab.spec.ts tests/unit/OvertimeWorkspaceTabs.spec.ts`。
- [ ] 非空p2→reset→p1/total0/空态，旧请求resolve后不回填。
- [ ] 选employee请求不含self；范围外仍404，未选subject不发隐式本人业务请求。

### Step 6: 详情日期与页签恢复（A3 / BUG-0089、0092）

#### Target

- Modify `frontend/src/stores/tabs.ts::openTab`、`frontend/src/layouts/AppShell.vue`激活页签。
- Modify `frontend/src/modules/people/employees/pages/EmployeeListPage.vue::view`、`EmployeeDetailPage.vue::load`、`detailApi.ts::getEmployee`。
- Modify `frontend/tests/unit/keepAliveShell.spec.ts`、`EmployeeListPage.spec.ts`、`EmployeeDetailPage.spec.ts`、`employeeTabsContract.spec.ts`。

#### Current Behavior

tab保存route.path而非fullPath，恢复name/params丢query。列表带as_of，详情调用只有id，未来对象以today404。

#### Change

- 保持现tab identity按name/params，path保存最近合法`route.fullPath`，激活经过router guard；不按所有query创建重复标签。
- list.view携带当前applied as_of；detail严格解析query并传API，监听id/date；缺省仍today，非法日期显示错误而不静默回退。
- `getEmployee(id: number, asOf?: string)`有值时发送params.as_of。

```ts
// NavigationTab.path保存最近一次合法完整地址；同一tab不因query增殖。
existing.path = route.fullPath
// 激活时使用保存的完整地址，不由routeName重建丢失query。
void router.push(tab.path)
```

#### Reason

未来/历史读上下文是业务数据，不能在导航边界丢弃。

#### Risk

query含多值、非法日期、keepalive陈旧数据、无参页错误；不得将无参合同详情fallback为actor employee。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/keepAliveShell.spec.ts tests/unit/EmployeeListPage.spec.ts tests/unit/EmployeeDetailPage.spec.ts tests/unit/employeeTabsContract.spec.ts`。
- [ ] 合同employment_id和员工as_of切tab、刷新后保留；同identity更新最近query。
- [ ] today默认404/未来明确日200；起止T−1/T/T+1、非法日、无权404及迟响应。

### Step 7: 业务日期与picker选中项恢复（A4 / BUG-0076；关联0093）

#### Target

- Modify `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue::pickerDate`。
- Modify `frontend/src/shared/ui/pickers/EmployeePicker.vue`及`lookups.ts`的单项查询适配。
- Modify `frontend/tests/unit/ContractWorkspace.spec.ts`、`objectPickers.spec.ts`。

#### Current Behavior

默认用UTC ISO日期；picker asOf变更清selectedRows后只显示未知ID，没有按新context恢复已选项。

#### Change

默认日复用`todayBusinessDate()`，显式draft.startDate优先。lookup复用现带as_of员工GET；选中ID在新日期/权限下有限hydration，保留sequence、cache invalidation与403/404诚实未知态；不永存旧授权姓名。

#### Reason

日期由公司clock负责；选中label必须属于当前查询context。

#### Risk

共享picker消费者、p2外选中ID、撤权后显示旧姓名、hydration与list竞态。若lookup需新backend契约，暂停调整。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/objectPickers.spec.ts`。
- [ ] 冻结`2026-12-10T16:30:00Z`、公司Asia/Shanghai默认为12-11；显式开始日优先。
- [ ] 日期变化/页外ID/空值/403404/迟响应；0093源码机制与真实浏览器复现分开记录。

### Step 8: 正确review ID与键盘显隐（A5 / BUG-0096、0088）

#### Target

- Modify `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue::confirmAppeal`。
- Modify `frontend/src/views/LoginView.vue`密码suffix。
- Modify `frontend/tests/unit/PerformanceSnapshotWorkspace.spec.ts`、`PerformanceWorkspace.spec.ts`、`LoginView.spec.ts`。

#### Current Behavior

结果主键被当review主键。ElementPlus show-password图标无键盘role/tabstop；鼠标能用不代表键盘可用。

#### Change

用normaliser已返回的reviewId，不fallback结果id；依已批准PA-001，缺失/null review_id保留严格结果normalizer，显示投影契约错误并不发POST，不增加API文件或放宽类型。密码suffix用ElementPlus真实button，type=button、中文aria-label、aria-pressed、Enter/Space；切换不改值、不POST、不丢焦点。

#### Reason

领域引用必须正确；交互控件必须有可操作的键盘语义。

#### Risk

错误对象申诉、自动submit、MFA/登录焦点退化；不修改密码政策或node_modules。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/PerformanceSnapshotWorkspace.spec.ts tests/unit/PerformanceWorkspace.spec.ts tests/unit/LoginView.spec.ts`。
- [ ] result.id≠reviewId的请求；依PA-001，通过真实transport输入缺失/null review_id，投影契约错误可见且不发POST。
- [ ] Tab→toggle→Enter/Space保留值/焦点、零POST，正常登录/MFA不回归。

### Step 9: 合同版本显示（A6 / BUG-0077、0107；契约0039）

#### Target

- Modify `frontend/src/modules/people/contracts/api.ts::listContractVersions/CHANGE_TYPE_LABELS`。
- Modify `frontend/src/modules/people/contracts/components/ContractVersionList.vue`。
- Modify `frontend/tests/unit/ContractWorkspace.spec.ts`。
- Modify `docs/openapi/openapi.yaml`的EmploymentContractVersion enum及G的api类型。

#### Current Behavior

版本snapshot为{before,after}但status/signers/日期等读顶层；ACTIVATION缺标签；enum只描述部分真实类型。

#### Change

normaliser统一displaySnapshot=`snapshot.after`（为record时）否则原snapshot；component快照展示字段读displaySnapshot，版本元数据仍读version row，raw snapshot保留。依已批准PA-002，标签和OpenAPI按实际`backend/app/Modules/Lifecycle/Models/EmploymentContractVersion.php`五类对齐，只读该模型并保留Lifecycle ownership；仅在版本显示中将PENDING_EFFECTIVE映射为既有文案“待生效”，不改合同列表算法、writer、状态机或历史结构。

#### Reason

写侧快照正确，消费者读错层级；不可通过重写历史JSON修展示。

#### Risk

creation顶层兼容、null/0/empty误判；不能只修status而漏component日期/签署人。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts`。
- [ ] CREATION顶层、ACTIVATION/AMENDMENT嵌套、raw history不变；五类标签一致。
- [ ] OpenAPI生成/validate/check按§5执行，不手改generated/api.ts。

### Step 10: 文档安全下载元数据（A6 / BUG-0051）

#### Target

- Modify `backend/app/Modules/People/Http/Controllers/EmployeeDocumentController.php::content`。
- Modify `backend/app/Modules/People/Services/DocumentService.php`提取现storage metadata的只读下载信息。
- Modify `backend/tests/Feature/People/EmployeeDocumentTest.php`。

#### Current Behavior

header固定document-id、octet-stream覆盖前端原名；DocumentService已有originalName/MIME元数据。

#### Change

复用metadata提供原名/MIME，使用Symfony安全Content-Disposition/UTF-8 filename*；文件名剥离路径/控制字符，bytes不变。缺文件metadata保持404，签名+session+capability+scope仍必需。

#### Reason

下载名与扩展由服务端header权威决定，不应在前端猜测。

#### Risk

中文、引号、CRLF、path、签名过期及跨员工下载；不得返回私有存储path。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/People/EmployeeDocumentTest.php)`。
- [ ] 原名/扩展/MIME/SHA一致；恶意文件名header安全；越界/缺cap/过期仍拒。

### Step 11: 已编译UI门禁消费（B2 / BUG-0068、0078）

#### Target

- Modify `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue::openCreate`及新建按钮。
- Modify `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`审批入口。
- Modify `frontend/tests/unit/ContractWorkspace.spec.ts`、`movementDetail.spec.ts`。

#### Current Behavior

create/approve部分入口只有capability或task context，未消费独立UI operation。

#### Change

合同新建要求capability且`session.uiCan('people.contract','create')`，按钮与openCreate同守卫。异动审批在既有canDecide/context之外加`people.movement/approve` gate；不虚构manifest action或补HR权限。

#### Reason

代码漏消费既有独立维度，与角色preset职责冲突是不同根因。

#### Risk

只隐藏按钮却程序入口仍开；权限未loaded与loaded-empty混用；对象context不能被UI grant替代。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/movementDetail.spec.ts`。
- [ ] cap+read-only无入口/不能open；明确operation+cap可用；仅UI无cap不可执行。
- [ ] 福利映射仍由Step38/Q06决定，不自动发grant。

### Step 12: 指定CASE与ROLE独立处理人（B3 / BUG-0094、0108）

#### Target

- Modify `backend/app/Modules/Workflow/Domain/AssignedApprovalNode.php::matches`。
- Modify `backend/app/Modules/Workflow/Services/CaseService.php`ROLE候选分支。
- Modify `backend/tests/Feature/Workflow/V27RoleAssigneeTest.php`、`DecisionAssignmentNegativesTest.php`。

#### Current Behavior

assignment_change/terms_change/offboard实证task已分配但动态CASE不展开；ROLE候选可只剩requester形成死结。

#### Change

仅增加这三个实证模板、保留严格node/type/role匹配。ROLE排除requester，无独立eligible候选抛既有unresolved且整体回滚；多HR使用现有候选规则，不创建新fallback。

#### Reason

复用已有动态CASE和SoD，修资格判断而非给管理员绕过。

#### Risk

白名单过宽、旧task仍授权、disabled候选、delegated代表requester。contract_renew额外白名单/备用角色需另批准。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Workflow/V27RoleAssigneeTest.php tests/Feature/Workflow/DecisionAssignmentNegativesTest.php)`。
- [ ] 指定非privileged HR可决定；非处理人/旧task/错模板拒；sole-requester零case/task写。
- [ ] direct/delegated/admin自批拒；R166先403不是已跑到SoD的证明。

### Step 13: 岗位创建状态与不可变更新（B4 / BUG-0028、0120）

#### Target

- Modify `backend/app/Modules/Organization/Services/PositionService.php::open/reviseLocked`。
- Modify `backend/app/Modules/Organization/Http/Controllers/PositionController.php::update`。
- Modify `backend/tests/Feature/Organization/PositionApiTest.php`。
- 如明确请求schema/错误变化，Modify `docs/openapi/openapi.yaml`的PositionUpdate及G。

#### Current Behavior

DB默认ACTIVE但内存创建对象未refresh，响应/audit空status。code被validate静默丢弃，空changes仍save/audit。

#### Change

create显式status ACTIVE；不可变code/unsupported-only/empty请求明确领域验证错误；真实允许字段没有business dirty时不产生updated审计，保持现UI code disabled。复用PositionImportHandler skipped规则，不改迁移默认。

#### Reason

响应/审计须反映真实首写；不支持字段不能200假成功。

#### Risk

把code变可写、无-op重复审计、允许字段clear误当无变化。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Organization/PositionApiTest.php)`。
- [ ] response/DB/audit同ACTIVE；code-only受控拒、允许title更新；replay无重复audit。

### Step 14: 岗位要求完整快照（B4 / BUG-0048）

#### Target

- Modify `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue::buildDraft/save`。
- Modify `frontend/src/modules/people/positions/api.ts`要求payload类型。
- Modify `frontend/tests/unit/positionRequirementsPanel.spec.ts`、`PositionWorkspace.spec.ts`。

#### Current Behavior

UI只发changedRows，backend按完整新version保存JSON，未编辑资格消失；GET不merge。

#### Change

以latest原始JSON叠加编辑提交完整snapshot；unknown JSON类型保留，显式clear不等于omit。保留既有version语义/历史，不在GET合并旧版本掩盖存储丢失。

#### Reason

frontend必须遵循已存在的全量版本输入，不把它假装成PATCH。

#### Risk

未知键丢失、clear/unchanged误解、mock人为补全掩盖真实响应。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/positionRequirementsPanel.spec.ts tests/unit/PositionWorkspace.spec.ts`。
- [ ] v1含qualification+skills，改skills后v2保留qualification；clear仅清明确目标；历史不变。

### Step 15: 闭包唯一构造与冲突前置拒绝（B5 / BUG-0114）

#### Target

- Modify `backend/app/Modules/Organization/Services/OrgUnitService.php::appendClosure/move`。
- Modify `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php`。
- Read reference `backend/app/Modules/Organization/Services/ClosureBuilder.php`，本Step不修改它。

#### Current Behavior

parent as_of closure可有重复ancestor，逐条构造相同PK后bulk insert撞1062。

#### Change

按ancestor ID构造唯一rows；相同ancestor一致depth可去重，不同depth/冲突区间受控拒绝，事务不改树。保留PK与历史，不用insertOrIgnore、rebuild或seed。

#### Reason

service需保证写前不变量；删除DB约束会掩盖错误数据。

#### Risk

子树、future/history、depth冲突和闭包存量问题；数据修复不属于本Step。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Organization/DepartmentMoveImpactTest.php)`。
- [ ] 重复一致ancestor成功无重复；depth冲突受控错误、零写；子树/历史tree/replay正确。

### Step 16: 部门成员半开有效期守卫（B5 / BUG-0126）

#### Target

- Modify `backend/app/Modules/People/Services/DepartmentMembershipService.php::moveMember/removeMember`。
- Modify `backend/tests/Feature/Organization/DepartmentApiTest.php`、`DepartmentWriteTest.php`。

#### Current Behavior

查中首日assignment后直接valid_to=effectiveFrom，等于valid_from违反CHECK产生500。

#### Change

锁后用BusinessDate验证`effective_from > current.valid_from`，否则ValidationException指向effective_from；normal dates维持现事务、audit和半开区间。复用PeopleEmploymentWriterService endAssignment守卫，不直接调用带不同superseded/audit语义的方法。

#### Reason

DB约束保留；保守受控拒绝优于改历史/推后一天。允许同日替换是另一个产品政策。

#### Risk

same-target、无primary、effective==valid_to、时点组织范围；R135无primary404不能改记500修复。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Organization/DepartmentApiTest.php tests/Feature/Organization/DepartmentWriteTest.php)`。
- [ ] `< / = / > valid_from`及`==valid_to`；失败零业务/audit写，正常move/remove历史不变。

### Step 17: 档案退役复用CSRF客户端（B6 / BUG-0095）

#### Target

- Modify `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue::retire/deleteWithBody`。
- Modify `frontend/tests/unit/employeeProfileRetire.spec.ts`。
- Modify `frontend/tests/unit/resourceClientPath.spec.ts`验证既有DELETE body+token链，不改client生产实现。

#### Current Behavior

局部axios.delete只有key没有CSRF；“resourceDelete不能带body”的注释过时。

#### Change

删除局部绕行/重复error译码，调用既有：

```ts
await resourceDelete(path, {
  body: { reason, effective_from: effectiveFrom },
  idempotencyKey,
})
```

保留reason/date/版本/审计语义，backend VerifyCsrfHeader不改。

#### Reason

正确共享实现已存在，不应新造DELETE helper或豁免CSRF。

#### Risk

测试mock裸axios造成假绿；教育/证照/联系人/经历同结构需覆盖，附件路径不退化。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/employeeProfileRetire.spec.ts tests/unit/resourceClientPath.spec.ts`。
- [ ] 四类退役调用共享client带body/key，真实session带token；缺token419仍保留；replay/history正确。

### Step 18: owning command首写审计（B6 / BUG-0101、0113）

#### Target

- Modify `backend/app/Modules/Workflow/Services/DelegationService.php::create/revoke`。
- Modify `backend/app/Modules/Reporting/Http/Controllers/ReportingController.php::createDefinition`。
- Modify `backend/tests/Feature/Workflow/DelegationTest.php`、`backend/tests/Feature/Reporting/ReportDefinitionTest.php`。

#### Current Behavior

delegate首写/撤销无audit；report definition声明auditAction但runner不消费。其他owner已有audit。

#### Change

注入现AuditRecorder；delegation在首次ledger operation和revoke事务内记录server WorkflowPrincipal actor、安全before/after及aggregate ID；重复撤销不重复录。definition在该command operation创建之后记录真实principal、新ID及安全summary，与write同事务。

#### Reason

局部owner负责exactly-once审计；全局自动消费100个auditAction会与既有owner重复。

#### Risk

重放审计、事务外失败残留、actor错误、原payload/PII进日志。不得改CommandRunner全局逻辑。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Workflow/DelegationTest.php tests/Feature/Reporting/ReportDefinitionTest.php)`。
- [ ] 首写一条、replay零新增、失败零新增；request_id/actor/action/aggregate一致。

### Step 19: 通知variables scalar验证（B6 / BUG-0102）

#### Target

- Modify `backend/app/Modules/Platform/Http/Controllers/NotificationAdminController.php::dispatch`。
- Modify `backend/tests/Feature/Platform/NotificationAuditWorkspaceTest.php`。
- 如契约具体化，Modify `docs/openapi/openapi.yaml`该operation及G。

#### Current Behavior

Laravel不存在scalar validator，非空variables子项触发500，早于CommandRunner。

#### Change

该controller使用明确闭包/Rule接受string/int/float/bool/null的JSON scalar，拒array/object；不全局扩validator，不删除验证。保留idempotency和render/send状态链。

#### Reason

输入类型验证错误不等于provider不可用；NO_PROVIDER_CONFIGURED属环境结果。

#### Risk

将对象字符串化、绕过模板输入限制、错误归因整个通知outbox宕机。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Platform/NotificationAuditWorkspaceTest.php)`。
- [ ] scalar正常，object/array422非500；无variables对照正常；provider失败与验证失败分开。

### Step 20: 导入模板与稀疏坐标（C1 / BUG-0050、0074）

#### Target

- Modify `backend/app/Modules/Platform/Imports/Support/ImportTemplateWriter.php::csv`。
- Modify `backend/app/Modules/Platform/Imports/Support/ImportFileParser.php::xlsxRows`。
- Modify `backend/tests/Feature/Imports/ImportPlatformSecurityTest.php`、`CandidateUpdateImportTest.php`、`ImportPlatformTest.php`。

#### Current Behavior

CSV在业务header后插说明行，被当作数据；sparse XLSX按count(indexed)展开而非最大坐标，B/E值错位或丢失。

#### Change

CSV只保留业务header/有效示例，说明留已有UI metadata或XLSX说明sheet。XLSX按实际最大列索引＋表头宽度补洞，保留坐标：

```php
$width = $indexed === [] ? 0 : max(array_keys($indexed)) + 1;
$row = [];
for ($column = 0; $column < $width; $column++) {
    $row[] = $indexed[$column] ?? '';
}
```

与现header宽度校验组合，不array_values压格，不按说明文字猜测跳行。

#### Reason

修文件边界，而不是放松positions/candidates领域验证。

#### Risk

9type共享、shared/inline string、尾空列/中间洞；ZIP/公式/10MB限制保留。既存normalized job不自动修复。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Imports/ImportPlatformSecurityTest.php tests/Feature/Imports/CandidateUpdateImportTest.php tests/Feature/Imports/ImportPlatformTest.php)`。
- [ ] template roundtrip、A/E与B/E真实坐标、尾空列、九type不错列；preview零业务写。

### Step 21: 向导footer与逐字段diff（C2 / BUG-0049、0080）

#### Target

- Modify `frontend/src/shared/ui/ImportWizard.vue`FormDrawer、preview rows。
- Modify `frontend/tests/unit/importWizard.spec.ts`。

#### Current Behavior

inline commit和guard已正确，但footer没传confirmDisabled；old/new已解析却不展示。

#### Change

footer按preview的!canCommit/busy、result可重试状态绑定底座现prop。用selectedDefinition.columns的label渲染old/new操作意图（unchanged/clear/set），安全渲染unknown，不假装new是完整未来对象。

#### Reason

复用已有底座与preview数据，不改hash/clear/commit语义。

#### Risk

ready footer误禁、invalid可点无反馈、敏感字段或对象直接JSON泄漏；保持服务器preview的安全数据边界。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/importWizard.spec.ts`。
- [ ] invalid footer禁用零commit；READY可提交；clear/unchanged/set逐字段可辨，确认仍受hash约束。

### Step 22: 历史job恢复与显式重试（C2 / BUG-0081、0125）

#### Target

- Modify `frontend/src/shared/ui/ImportWizard.vue`受控已有job ID、open/recover。
- Modify `frontend/src/modules/platform/pages/SystemAuditPage.vue`消费`?import=id`。
- Modify `frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue`链接同恢复入口。
- Modify `frontend/src/router/registry.ts`真实detail/retry消费者声明及G。
- Modify `frontend/tests/unit/importWizard.spec.ts`、`V25ImportHistoryAndExport.spec.ts`。
- Add `frontend/tests/unit/systemAuditImportResume.spec.ts`。

#### Current Behavior

链接只改query，冷刷新仅list；Wizard每次回template。已有detailGET、canRetry、retryFailed、MFA/hash/idempotency链。

#### Change

合法正整数job ID→refreshImportJob→受控preview/result；query变化和cold reload都处理，loading/error/404不伪空成功。历史入口复用同一Wizard。仅用户点击才调用既有retry，不自动validate/commit/retry，不新API/state machine。

#### Reason

缺可达恢复点，不是retry后端缺能力。

#### Risk

query竞态、nonowner、expired/hash、成功行被重跑。R214的持续POSITION_CODE_EXISTS不等于成功行，应诚实显示。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/importWizard.spec.ts tests/unit/V25ImportHistoryAndExport.spec.ts tests/unit/systemAuditImportResume.spec.ts`。
- [ ] 打开只GET；cold/变化恢复详情；0081详情断言与0125POST重试断言分开。
- [ ] nonowner/缺cap/expired/revoked拒；持续冲突、replay、成功行不重跑。

### Step 23: 无caller旧员工导入客户端处置（C3 / BUG-0106）

#### Target

- Modify `frontend/src/modules/people/peopleService.ts`仅无人调用的employee-imports分支及同文件私有残留。
- Modify `frontend/tests/unit/V25ImportHistoryAndExport.spec.ts`，保持活跃jobs链。
- `backend/app/Modules/People/Http/Controllers/EmployeeController.php::imports`及旧端点/类型是Q11条件范围，当前不修改。

#### Current Behavior

无caller客户端请求不存在的`/employees/{id}/imports`；legacy EmployeeImportBatch生产无writer，原生历史已用通用jobs。

#### Change

先移除实际无caller死分支。保留backend孤儿端点作为明确未完成处置；用户选择退役或deprecated Platform读投影后另提交精确routes/spec/types adjustment。

#### Reason

不能把孤儿接口补成第二导入writer，也不能误描述活跃UI全部404。

#### Risk

外部兼容者未知；若rg找到真实caller或类型在其他文件共用，暂停扩大白名单。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/V25ImportHistoryAndExport.spec.ts`、前端typecheck。
- [ ] 删除分支生产caller为0，活跃EmployeeImportDrawer继续jobs链；旧DB历史不删。

### Step 24: 登记现有applications GET（D1 / BUG-0075）

#### Target

- Modify `backend/routes/api.php`候选人applications GET。
- Modify `docs/openapi/openapi.yaml`GET/schema/errors。
- Modify `frontend/src/router/registry.ts`requiredApis及G。
- Modify `backend/tests/Feature/Talent/CandidateApplicationTest.php`、`backend/tests/Authorization/endpoint_matrix.php`。
- Modify `frontend/tests/unit/recruitmentApplications.spec.ts`、`recruitmentCandidateDetailTabs.spec.ts`。

#### Current Behavior

controller/service存在、生产仅POST；三个panel Promise.all依赖GET而整体405。测试setUp临时注册GET且AllowAll掩盖生产缺口。

#### Change

登记既有applications handler+candidate.read guard，复用assertCandidateVisible和visibleRequisitionIds。删除测试临时路由；生产route+真实authorizer负例。契约/manifest同Step更新，不吞405代替修复。

#### Reason

遗漏接线阻断三个消费者，不需要新service/虚构应用。

#### Risk

跨candidate/需求应用范围、empty200、test helper绕过guard；仅Promise.allSettled不能修漏接口。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Talent/CandidateApplicationTest.php tests/Contract/OpenApiSchemaContractTest.php)`。
- [ ] `pnpm --dir frontend exec vitest run tests/unit/recruitmentApplications.spec.ts tests/unit/recruitmentCandidateDetailTabs.spec.ts`。
- [ ] 真route正负、越界404、空/非空、三个panel恢复；capability/arch/actions检查。

### Step 25: 招聘canonical响应与准确入口（D2 / BUG-0082、0084、0086）

#### Target

- Modify `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php::storeRequisition`。
- Modify `frontend/src/modules/talent/recruiting/api.ts`状态label。
- Modify `frontend/src/modules/talent/recruiting/components/RequisitionReportsPanel.vue`。
- Modify `docs/openapi/openapi.yaml`201 requisition response及G。
- Modify `frontend/tests/unit/RecruitmentWorkspace.spec.ts`。
- Add `backend/tests/Feature/Talent/RequisitionCreateResponseTest.php`。

#### Current Behavior

service已写需求/case但201缺title/org，normaliser抛错。PENDING_APPROVAL/APPROVED同标招聘中；report链接type参数无人消费。

#### Change

幂等operation内从已保存ID返回现`requisitionData` canonical view；不以输入拼行或默认title/org0。状态label区分审批中/已批准；报表链接用`report=RECRUITMENT_FUNNEL`，不自动POST run。

#### Reason

HTTP/领域成功应能被真实response消费者识别；展示不改变DB状态。

#### Risk

幂等首写/重放response不同、假失败促重复提交（风险非已证重复）、跨org scope不在此Step放宽。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Talent/RequisitionCreateResponseTest.php)`。
- [ ] `pnpm --dir frontend exec vitest run tests/unit/RecruitmentWorkspace.spec.ts`。
- [ ] 真实201 shape+GET一致、samekey同响应、一次case/audit；label及deeplink刷新正确。

### Step 26: 差旅事实投影、变更队列与反馈（D3 / BUG-0055–0058）

#### Target

- Modify `backend/app/Modules/Time/Services/TravelService.php::requestProjection/requestQuery`。
- Modify `frontend/src/modules/time/travel/components/TravelRequestsPanel.vue`、`TravelApprovalPanel.vue`、`TravelRequestDrawer.vue`。
- Modify `frontend/tests/unit/TravelWorkspace.spec.ts`、`OvertimeTravelWorkspace.spec.ts`。
- Add `backend/tests/Feature/Time/TravelProjectionQueueTest.php`。

#### Current Behavior

detail有change/link而list默认null；行详情直接row。pending change的trip仍APPROVED，被审批队列两次筛掉；创建提示固定变更，label原样表达式。

#### Change

list批量使用同事实投影，行详情复用getTravelRequest；授权query纳入pending change并提供正确change case，不删scope或变全量。feedback按mode/response区分，Drawer用动态`:label`。

#### Reason

DB link没丢；消费者和队列条件漏了独立变更状态。

#### Risk

N+1、wrong case应用、队列范围扩大；不能调用默认original case的applyPendingChange做变更补救。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Time/TravelProjectionQueueTest.php)`。
- [ ] `pnpm --dir frontend exec vitest run tests/unit/TravelWorkspace.spec.ts tests/unit/OvertimeTravelWorkspace.spec.ts`。
- [ ] list/detail同link、行GET、APPROVED+pending-change队列且非处理人拒；新建/变更文案/label准确。

### Step 27: Workflow viewer投影（D4 / BUG-0067）

#### Target

- Modify `backend/app/Modules/Workflow/Contracts/WorkflowCaseGateway.php::projection`。
- Modify `backend/app/Modules/Workflow/Services/WorkflowCaseGatewayService.php::projection`。
- Modify `backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php`、`LifecycleCaseListService.php`。
- Modify `backend/tests/Feature/Lifecycle/LifecycleCaseListTest.php`、`backend/tests/Feature/Workflow/CaseProjectionNamesTest.php`。
- Add `backend/tests/Feature/Workflow/WorkflowCaseGatewayViewerTest.php`。

#### Current Behavior

gateway构造requester的synthetic Principal投影，真实viewer的is_mine/awaiting/context错误；局部前端只覆盖status。

#### Change

`projection(int $caseId, ?Principal $viewer = null): ?array`为此Step接口候选：Lifecycle读调用传真实viewer，内部委托同CaseQueryService。执行前审计所有实际projection caller；若无viewer callers在生产读场景依赖旧synthetic权限，不能保留绕过，需暂停提交精确caller调整。不新授权求值器，不只改is_mine。

#### Reason

对象身份必须来自实际viewer，申请人不是阅读者。

#### Risk

共享契约caller和test double；列出的Target不是对未知caller自动修改的授权。无法安全保留三者语义即Plan Adjustment。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Lifecycle/LifecycleCaseListTest.php tests/Feature/Workflow/CaseProjectionNamesTest.php tests/Feature/Workflow/WorkflowCaseGatewayViewerTest.php)`。
- [ ] requester/受派非requester/非处理人/admin四象限、list/detail一致；无权限无写。

### Step 28: 失败原因白名单保留（D4 / BUG-0116）

#### Target

- Modify `backend/app/Modules/Workflow/Services/EffectExecutor.php::recordFailure`。
- Modify `backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php`、`EffectIdempotencyTest.php`、`ScheduledEffectTest.php`。
- 不新增response字段；若必须改结构，QueryService/OpenAPI/前端需先Plan Adjustment。

#### Current Behavior

仅Throwable.message，DomainException details的reason/fields丢；QueryService无法从generic string恢复。

#### Change

提取现DomainException/ValidationException白名单reason和有限field文案，脱敏/截断存现failure_reason，使既有failure_summary可用；不把完整details、值、PII、自由payload放event/outbox。

#### Reason

合理验证失败应可区分；不需要改批准/生效分离或首次升级政策。

#### Risk

PII进日志、原字符串兼容、retry5上限；空fields/unknown exception仍安全fallback。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Workflow/ApprovedNotEffectiveTest.php tests/Feature/Workflow/EffectIdempotencyTest.php tests/Feature/Workflow/ScheduledEffectTest.php)`。
- [ ] 同日≤hire与>180文案不同，合法日APPLIED；savepoint零业务写、单effect幂等、五次上限不变。

### Step 29: 导出状态、Blob错误与report shape（D5 / BUG-0063–0066、0087）

#### Target

- Modify `frontend/src/api/resourceClient.ts::resourceGetBlob`仅binary error envelope解码。
- Modify `frontend/src/modules/reporting/components/ExportPanel.vue`、`frontend/src/modules/reporting/api.ts`。
- Modify `backend/app/Modules/Reporting/Services/ReportService.php::run`。
- Modify `docs/openapi/openapi.yaml`download errors/ReportRunResult及G。
- Modify `frontend/tests/unit/ReportingWorkspace.spec.ts`、`reportWorkspace.spec.ts`、`resourceClientPath.spec.ts`。
- Modify `backend/tests/Feature/Reporting/ExportScopeTest.php`、`ReportDefinitionTest.php`、`ReportFieldProjectionTest.php`。

#### Current Behavior

下载后count未回读，COMPLETED停poll；reload清job不恢复owner history。Blob reason丢落“任务未创建”。run返回items但契约要rows/subtitle。

#### Change

- Binary catch仅在Blob JSON错误体可安全解析时交给现translateHttpError；解析失败保留原错误，不改变正常bytes或全局URL语义。
- 下载成功或quota denial后用owner history按job ID回读服务器count，不本地++。初始化/报表切换恢复history，sequence隔离，下载fallback准确。
- run在boundary提供rows=subsequent projected items、subtitle=真实catalog description，保留items兼容及现元数据，不改query/算法。
- download按当前真实409分别描述quota/expiry；live仅cap实测，不写expiry已验证410。

#### Reason

状态权威在server；normaliser容错不能替代契约符合。

#### Risk

binary其他caller、错误body大小/类型、owner隔离、history竞态、rows alias不一致；不改quota/queue/field算法。

#### Verification

- [ ] `pnpm --dir frontend exec vitest run tests/unit/ReportingWorkspace.spec.ts tests/unit/reportWorkspace.spec.ts tests/unit/resourceClientPath.spec.ts`。
- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Reporting/ExportScopeTest.php tests/Feature/Reporting/ReportDefinitionTest.php tests/Feature/Reporting/ReportFieldProjectionTest.php)`。
- [ ] count回读、reload/history/nonowner、JSON Blob reason与非JSONfallback；五次+第六次拒；空/非空rows==items且schema完整。

### Step 30: 管理工资单读候选与真实父级锚点（D6 / BUG-0071、0072、0073、0100）

#### Target

- Modify `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue`及必要`frontend/src/modules/payroll/api.ts`读取filter。
- Add `backend/app/Modules/Payroll/Http/Middleware/ResolveManagementPayslipRun.php`（Payroll owner-local适配）。
- Modify `backend/app/Modules/Payroll/Services/ManagementPayslipService.php`增加只读parent resolver。
- Modify `backend/routes/api.php`management detail middleware顺序/锚点。
- Modify `docs/openapi/openapi.yaml`管理list的required run_id/读取errors及G。
- Modify `backend/tests/Feature/Payroll/ManagementPayslipTest.php`、`backend/tests/Authorization/endpoint_matrix.php`。
- Modify `frontend/tests/unit/managementPayslips.spec.ts`、`PayrollWorkspaceTabs.spec.ts`。

#### Current Behavior

UI只读PUBLISHED、允许period-only；route要求run。detail route把payslip{id}当PAYROLL_RUN id，owner service正确parent判断之前误拒。

#### Change

- 候选只扩读取为PUBLISHED/PAID/CLOSED，必须run_id，period/employee是进一步filter；不改发布状态机。
- owner resolver只从DB payslip取run_id，构造server-owned resolved anchor，位于原capability gate之前；仍保留capability、membership、field checks。
- 中间解析值不能从client接收或fallback；解析未知payslip保持404。若现capability audit要求共享anchor resolver协议或bootstrap alias，暂停，不擅改IAM/alias。
- 优先以class middleware注册避免新全局alias；同步真实生产route负例。

#### Reason

对象引用层级错误；不能去掉guard或改成COMPANY让请求通过。

#### Risk

middleware param映射、额外route参数影响controller、越界信息、profile差分；必须由真实production route和audit验证方案。

#### Verification

- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Payroll/ManagementPayslipTest.php)`。
- [ ] `pnpm --dir frontend exec vitest run tests/unit/managementPayslips.spec.ts tests/unit/PayrollWorkspaceTabs.spec.ts`。
- [ ] payslip ID≠run ID成员成功、非成员/缺cap拒、client伪run无效；CLOSED可读但封账不变；period-only不误发。

### Step 31: 当前契约语义与生成一致性

#### Target

- Modify `docs/openapi/openapi.yaml`仅下列已核operation/schema；`docs/openapi/iam.yaml`只有与实际目录输入需要同步时可改。
- Modify `backend/tests/Contract/OpenApiSchemaContractTest.php`、`V27RegisteredResourceContractTest.php`。
- 相关已有feature：`backend/tests/Feature/People/EmploymentContractApiTest.php`、`backend/tests/Feature/Talent/TrainingLifecycleTest.php`、`backend/tests/Feature/Time/Http/TimeEndpointsTest.php`。
- G各生成物仅按实际operation/registry源变更更新。

#### Current Behavior

结构lint检查refs/存在不验证真实业务shape；部分request/response被遗漏。前面Steps必须已伴随更新，这一步是逐项收口而非补救漏契约。

#### Change

锁定：合同五类change_type（Step9）；create contract reason（0040）；performance cycle requestBody（0041）；on-behalf首写201+replay200（0042）；leave revoke必填reason/min3/max500（0043）；ledger employment_id及管理subject描述（0047）；overtime policy `as_of/current/items/source/total`（0079）；download409与ReportRunResult（Step29）；新增applicationsGET与canonical requisition（24/25）；required payslip run_id（30）。

用真实feature request/response断言，生成类型不得直接手改。发现新contract gap只登记，不扩大本Step。

#### Reason

OpenAPI是source of truth；能生成不等于可调用或业务schema合规。

#### Risk

additionalProperties掩错、仅schema名称检查、旧stub method/path parity假绿、无关SDK diff。

#### Verification

- [ ] `node deploy/scripts/openapi-lint.mjs`、`pnpm openapi:validate`。
- [ ] `pnpm openapi:generate`、`pnpm openapi:check`；`pnpm actions:generate`、`pnpm actions:check`；`pnpm ui-permissions:check`。
- [ ] `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Contract/OpenApiSchemaContractTest.php tests/Contract/V27RegisteredResourceContractTest.php)`。
- [ ] 对输入必填/enum/首写重放和真实响应做语义断言；不变更authorizer/subjectguard。

### Step 32: 第一批次验证、范围复核与执行报告

#### Target

- 本计划§4/§5/§7和Status；无额外业务范围。
- Modify相关既有real tests：`frontend/tests/e2e/real/reporting.spec.ts`仅当所述读取契约回归需要。
- Add `frontend/tests/e2e/real/audit-remediation.spec.ts`，仅已批准Step正负闭环，使用既有auth setup，不创建新的权限求值或验证工具。

#### Current Behavior

上一阶段只跑结构lint与UI manifest audit；本阶段不能继承“测试PASS”。真实测试会写结果/合成数据，Q12尚未批准。

#### Change

完成§5命令与受影响真实闭环；逐项记录实际结果、request ID和下游assertion，不保存凭据。源码diff对照白名单；条件Steps保持BLOCKED。若Q12未批准或环境不可用，真实验证NOT RUN/BLOCKED，不宣称最终业务验收完成。

#### Reason

focused/mock、HTTP200和真实领域生效是不同成功判据。

#### Risk

生产DB误写、测试假green、广泛baseline失败掩盖当前变更、把条件问题声称已关闭。

#### Verification

- [x] §5每项有command、exit/result和执行环境；Q12/真实闭环明确标NOT RUN/BLOCKED。
- [x] 文件白名单、字段/权限/历史不变量和静态/受影响验证记录完整；真实 RED/GREEN 未被伪造。
- [x] 已输出第一批次结果与 Remaining Risks；未自动开始 Step33。

### 3.2 条件步骤：不由一般计划批准解锁

以下各Step有候选Target和明确验证要求，但不是当前可修改白名单。必须把选择落实为§6中具体补丁、接口、测试/迁移文件和业务判据，并取得批准后执行。

### Step 33: People字段决策消费（B1 / BUG-0038；Q01）

#### Target

条件候选：`backend/app/Shared/Authorization/ResourceRef.php`、`backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`、`Services/FieldPolicyService.php`、`backend/app/Modules/People/Http/Controllers/EmployeeController.php`、`Queries/AsOfEmployeeQuery.php`；新`backend/app/Modules/People/Queries/EmployeeFieldProjection.php`；新`backend/tests/Feature/People/EmployeeFieldProjectionAuthorizationTest.php`及现FieldPrivacy/FieldPolicyEscalation测试。

#### Current Behavior

fields以today求值、flat employee schema；detail原样nested person/terms；policy仅管理overlay，直接mask整包会丢正常metadata。

#### Change

拟保持Authorizer三参，ResourceRef末尾`?string $businessDate = null`，IAM fields用`row.businessDate ?? today`；IAM读取已编译key的tightening overlay，一request一次。People adapter显式flatten→同一fields/mask→rebuild，不建另一grant计算。未编译terms先精确定key/grade，不将salary_scheme_code当salary；正常metadata/空值与隐藏区别明确。employee敏感audit只对应实际返回字段，但不能破坏其他row空的现payroll audit。

#### Reason

使用同一权限决策，字段源和as_of必须一致。

#### Risk

未知字段等级、nested遗漏、未知正常字段被mask丢失、其他fields caller audit退化。scope裸Employment关联风险需真实ORG_UNIT测试，不能顺手弱化scope。

#### Verification

- [ ] Q01及具体新增接口/tests获批后执行。
- [ ] real IAM P0–P3、同对象多scope/混合grant、historical as_of、tightening/widening拒、仅实际字段名audit；不量化未测泄露。
- [ ] capability/arch及相关People详情消费者回归；无第二字段求值器。

### Step 34: Time真实effect接线（E1 / BUG-0054、0090、0110–0112；Q02）

#### Target

条件候选：`backend/app/Modules/Workflow/Console/SeedWorkflowTemplatesCommand.php`、`backend/app/Modules/Time/Providers/TimeServiceProvider.php`、`Services/TravelService.php`、`OvertimeRequestService.php`、`AttendanceCorrectionService.php`；新Time/EffectHandlers下`TravelApprovalEffectHandler.php`、`OvertimeApprovalEffectHandler.php`、`AttendanceCorrectionEffectHandler.php`；`backend/tests/Feature/Time/LeaveWorkflowEffectTest.php`模式的新`TimeApprovalEffectTest.php`。

#### Current Behavior

三类snapshot noop APPLIED零业务写；专用approve自己decide再apply，已批准case补救409。Correction已有applyEffect未挂接。

#### Change

获批后抽出已批准case的单一幂等domain application，专用/通用共用，handler不调用再次decide的approve；Correction复用applyEffect。Time注册三handler，通过既有DomainEffectHandlerAdapter接线，发布新immutable模板version。加班confirm仍负责造record。

#### Reason

审批成功必须接到业务owner；不是统一删除noop。

#### Risk

重复decision/link/ledger、change case错误、freeze/未来effect、存量case不受seed修复。已APPLIED noop补偿另批准owner command，不写旧snapshot/effect。

#### Verification

- [ ] Q02具体模板版本、首写/重放/专用语义获批。
- [ ] 真template+Decision→domain状态/link/correction，单decision，retry/并发；加班approve→confirm→settle；Leave不退化。
- [ ] 存量方案单列，不将新案成功称旧案已修。

### Step 35: 合同创建模板引用（E2 / BUG-0122；Q03）

#### Target

条件候选：`frontend/src/modules/people/contracts/components/ContractFormDrawer.vue`、`api.ts`、`pages/ContractWorkspacePage.vue`；`backend/app/Modules/People/Http/Controllers/EmploymentContractController.php`、`Services/EmploymentContractService.php`、`Contracts/EmploymentContractView.php`；OpenAPI/G；`EmploymentContractApiTest.php`和`ContractWorkspace.spec.ts`。

#### Current Behavior

Drawer/types/body/store/open/CREATION snapshot均不传template；amend能持久化引用，读view部分支持。

#### Change

批准后optional picker复用listContractTemplates；input/body/validation/open/persist/initial snapshot/read typed field贯穿；复用amend的有效性规则，不强制必选、不回填旧versions。

#### Reason

仅补controller仍会在service白名单丢字段，需完整最小链。

#### Risk

模板版本/状态/时点、正文渲染未定、引用被误当权限、旧合同历史。

#### Verification

- [ ] Q03确认引用规则、nullable/clear/版本后执行。
- [ ] 原生create→201→DB→冷刷新→CREATION snapshot一致；无效模板受控拒，amend正向不退化，历史不改。

### Step 36: 招聘owner与关闭子项（E3 / BUG-0083、0085；Q04）

#### Target

条件候选：`frontend/src/modules/talent/recruiting/components/RequisitionFormDrawer.vue`、`api.ts`；`backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php`、`Services/RecruitmentService.php`、`RequisitionOpeningService.php`、`Models/Requisition.php`；新forward-only owner迁移（文件名经Adjustment确认）；OpenAPI/G及新requisition owner/close tests。

#### Current Behavior

owner picker是死字段，model/schema没有owner列；关闭只parent，child opening仍OPEN。已有closed父级阻断application，不证明仍能应聘。

#### Change

若保留owner：nullable存储、PeopleDirectory scope验证、view/冷刷新完整，不当actor/approver。close在原事务调用Opening owner service，按open一致锁顺序关闭OPEN+closed_at，不删历史或顺手关application/offer。

#### Reason

字段持久化和父子状态是领域不变量，不靠前端假label。

#### Risk

open/close竞态、late approval effect、历史opening计数；workflow取消/回退须单独策略。

#### Verification

- [ ] Q04及迁移/锁顺序明确获批。
- [ ] owner保存/清空/归档/越界/无账户；close/open并发、replay、closed父级不接受application，历史/报表count诚实。

### Step 37: 培训plan与签退语义（E4 / BUG-0118、0119、0123；Q05）

#### Target

条件候选：`frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue`、`TrainingCoursesPanel.vue`、`TrainingCheckinPanel.vue`、`pages/TrainingWorkspacePage.vue`、`api.ts`；`backend/app/Modules/Talent/Http/Controllers/TrainingController.php`、`Services/TrainingLifecycleService.php`、`TrainingService.php`；OpenAPI/G；`TrainingLifecycleWritesTest.php`、`TrainingLifecycleTest.php`、`TrainingWorkspaceTabs.spec.ts`。

#### Current Behavior

session后端支持plan但UI缺picker；course code/plan/delivery/money intentionally immutable却静默drop；existing checkin早return使checkout丢，派生分钟为0，契约目前描述unchanged replay。

#### Change

plan复用父plans/compact picker不授manage。不可变政策若保持则rawkey/prohibited稳定422和精确schema。checkout必须先选POST补null或新PATCH：锁existing、原checkin不可重写、同value replay、不同value409、逆序422；同步audit/records/study minutes，UI提供明确补签退入口，无migration。

#### Reason

不支持字段应诚实拒；签退是领域更新语义，不能只改显示返回值。

#### Risk

同key换payload、重复enrollment、时间source、course/plan一致、读计划职责、report下游。

#### Verification

- [ ] Q05及选定operation获批；新增route时完整actions/schema/negative同变。
- [ ] UI新建/edit plan→GET/DB/audit，mismatch422；null→checkout、同值重放/冲突/逆序/并发、minutes/record/report一致。

### Step 38: 福利门禁、日期与版本选择（B2/E4 / BUG-0059–0062；Q06）

#### Target

条件候选：`frontend/src/modules/platform/pages/BenefitsPage.vue`、`frontend/src/modules/platform/api/settings.ts`、`frontend/src/router/registry.ts`；`backend/app/Modules/Payroll/Http/Controllers/BenefitReferenceController.php`；OpenAPI/G；`BenefitsWorkspace.spec.ts`、`backend/tests/Feature/Payroll/BenefitReferencePickerTest.php`。

#### Current Behavior

部分write只有benefit.manage；status常量有效；API settings丢as_of；plan reference没有date筛；payroll_run_id raw input。后端是否需plan-date写不变量是额外政策。

#### Change

批准精确operation映射后cap+UI交集；消费server公司as_of按半开日期派生未来/有效/终止；选定effectiveDate传reference、清无效旧选/sequence；换现PayrollRunPicker number|null，不附带授payroll.run.read。后端写不变量若要覆盖import，需另列文件Adjustment。

#### Reason

显示状态/候选不能误代表业务有效；picker不是权限或freeze替代。

#### Risk

浏览器localtoday、失效V1可选、picker能力不足、冻结/未知run、工资输入历史净额；不改payroll算法。

#### Verification

- [ ] Q06获批后cap/operation四象限、公司as_of未来/有效/边界、emp/date竞态、pickerhydration/invalid/frozen。
- [ ] benefit payroll net input及既有snapshot金额不变；不把未发V1请求当backend接纳实证。

### Step 39: 入职终态、重办与清单（E5 / BUG-0069、0070、0117；Q07）

#### Target

条件候选：`backend/app/Modules/People/Contracts/OnboardingDraftStore.php`、`Services/OnboardingDraftService.php`、`Models/OnboardingDraft.php`；`backend/app/Modules/Lifecycle/Services/LifecycleCaseListService.php`与一个批准的终态协调点；`frontend/src/modules/people/lifecycle/api.ts`、`pages/MovementDetailPage.vue`、`pages/MovementWorkspacePage.vue`；必要Checklist component/OpenAPI/G；OnboardingDedup/CaseCommand/LifecycleCaseList及movement tests。

#### Current Behavior

withdraw未释放PENDING工号，重办attach mismatch；WITHDRAWN/NONE落default pending lane。GET/PATCH checklist、policy/audit、前端parse已存在但无消费者。

#### Change

批准释放终态/旧key策略后People owner释放opaque reservation，不删除历史/假CONSUMED。lane明确终态策略而非default pending。选定承载页接现GET/PATCH和责任人/summary，ACCOUNT_PROVISION不自动开户。

#### Reason

这些是领域终态和原生流程要求，不由UI作者猜测。

#### Risk

旧key重放、并发reserve、PII、import复用、required清单、WAIVEDreason、声明action不等实现。

#### Verification

- [ ] Q07及协调点/具体新component文件获批。
- [ ] withdraw→重办、terminal/replay/concurrency、history不删；lane一致；Checklist DONE/WAIVED/权限/audit/冷刷新，无IAM写。

### Step 40: 公告确认、历史与显式排期（E5 / BUG-0052、0053、0124；Q08）

#### Target

条件候选：`frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`、`NoticeComposer.vue`、`pages/NoticesPage.vue`、`api.ts`；`backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`、`NoticeService.php`和批准的owner排期command；`backend/routes/console.php`；必要forward-only planned字段迁移、OpenAPI/G及NoticePermission/Approval/NoticeLifecycle tests。

#### Current Behavior

recipient ACK被manage UI门槛挡；body可读却默认拉manage history404。submit/publish覆盖publish_at=now；scheduler基础设施已有但无owner任务。

#### Change

ACK若确认read UI语义，明确read+ack capability+recipient交集，不授manage/SELF；history用server对象allowed projection控制，不仅session.can。排期先区分显式计划与actual、approved-only版本/取消/回收，再保留planned贯穿create/update/submit，owner scheduler调用现publish事务、锁/idempotency/outbox，不能扫所有普通approved notice自动发。

#### Reason

排期不是datebox问题；必须有明确意图和审批/执行主体。

#### Risk

越审批发布、隐式admin/MFA、多人worker重复receipt、版本变动、UTC/DST、计划被改稿丢失。

#### Verification

- [ ] Q08、迁移/command/投影和执行身份获批。
- [ ] read-only recipient可ACK但不管理；history无权不拖垮正文。
- [ ] 未批准due不发、未到期不发、到期一次、cancel/archive/version/多worker/replay、通知receipt一次。

### Step 41: 绩效结案与薪酬后继区间（E6 / BUG-0127、0128、0109；Q09）

#### Target

条件候选：`backend/app/Modules/Talent/Services/PerformanceService.php`、`PerformanceCycleService.php`、`Providers/TalentServiceProvider.php`及新Talent-owned appeal effect；`backend/app/Modules/Payroll/Services/CompensationService.php`、`EloquentCompensationVersionDirectory.php`和批准的import边界；OpenAPI/G；PerformanceAppeal/Compensation/PayrollSnapshot及performance UI tests。

#### Current Behavior

评分全空可固化0，奖金为人工amount不能推自动归零；appeal唯一noop完成case但OPEN未结案。compensation新ACTIVE设置supersedes_id但旧open-ended ACTIVE仍重叠，SnapshotService正确blocker。

#### Change

先决定0是否合法、发布前字段、approve/reject结案/重评分/新snapshot/奖金；仅owner effect及前向新template闭环，不改published snapshot。compensation批准后继逻辑有效期或前向终止事实，保留旧日期resolver；不得简单置旧SUPERSEDED或删除overlap保护。

#### Reason

业务算法/历史规则的改变需独立批准，不属于门禁补丁。

#### Risk

奖金/工资历史、late effect、旧case、snapshot可变、历史区间丢失；当前后果为blocked，不是已证双付。

#### Verification

- [ ] Q09与准确文件/状态/接口批准后执行。
- [ ] 评分边界、结案/重放/新旧snapshot与奖金事实；新旧compensation日期解析、import、锁定snapshot、历史工资不变。

### Step 42: 授权职责、feature flag和治理UI（Q10；BUG-0044、0103–0105、0121、0097）

#### Target

条件候选：`backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`、既有RoleAuthorizationService/RolePageService发布路径；`backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php`scope helper；`backend/routes/api.php`、`backend/app/Modules/Platform/Features/EnsureFeatureEnabled.php`、`FeatureFlagService.php`、`backend/app/Modules/Reporting/Services/ExportJobRunner.php`；`frontend/src/modules/platform/labels.ts`及批准的既有治理页；OpenAPI/registry/G与真实权限测试。

#### Current Behavior

HR UI read与backend write独立；seed跳过已有角色；招聘controller ORG_UNIT严格二检；公司配置prepare误用run职责。ADR0012明确flag未接真实域，默认false，UI却声称控制。Access-review后端有能力但无实际页面消费者。

#### Change

分别确认精确职责，不以“应该一致”授权。角色新安装preset与现库单writer发布分开。招聘若COMPANY涵盖组织写，复用现COMPANY/ORG_UNIT/SUBTREE helper而不全局authorizer。配置prepare独立定归属。flag若reference-only修披露；若kill-switch精确批准入口、cap/CSRF之后/idempotency缓存之前，异步执行/保存和download策略一起。access-review若原生UI要求在既有页接真实投影，不复活legacy聚合器/第二控制面。

#### Reason

需求与Accepted边界存在冲突；不能在Coding时默默选政策。

#### Risk

默认false绑路由停live业务、角色reset、新grant扩大scope、权限cache不失效、静态表忽略动态grant。

#### Verification

- [ ] Q10逐项选择与具体Plan Adjustment获批，不以一个总批准覆盖。
- [ ] scope矩阵含非通配COMPANY/ORG/SUBTREE、目标org及失效grant；new install/现库version/audit/auth失效。
- [ ] flag已入队/缓存replay/多worker/download关闭策略；reference-only诚实披露；无SELF/强制MFA。

## 4. Changed Files Tracking

**说明：** 本表记录已完成 Step32 后的实际冻结范围，经 `git diff --name-only` 与 `git ls-files --others --exclude-standard` 逐路径核对批准 Target/G/PA。Step31/PA-007 前的净业务差异为 **124 个 tracked modifications + 5 个 new files = 129 个路径**，另列本计划；Step32 新增 `frontend/tests/e2e/real/audit-remediation.spec.ts` 后，业务/测试净差异为 **124 个 tracked modifications + 6 个 new files = 130 个路径**，另列本计划。Step30/PA-006 关闭时为119 M＋5 A＝124路径；Step31 七文件及 Step32 real-spec 的新增路径均已逐项记录。旧 pre-PA-006 TSV 的遗漏及纠正保留在§7历史，不再把自报行数当完整盘点。Step31 七文件内容、最终 gates 和独立 review 已按锁定范围完成；独立复审登记了一个不在本步范围内的候选申请分页 P2，未扩大修复范围。PA-007/Step15 已完成且未新增路径；Step32 已新增唯一批准 real-spec 文件并完成静态/受影响验证，Q12真实闭环仍 NOT RUN/BLOCKED。原报告、TSV、evidence、调查材料及无关 `.superpowers/sdd/progress.md` 排除并保留；index 未暂存。

| File | Action | Step(s) | Actual change / evidence note |
| --- | --- | --- | --- |
| `docs/superpowers/plans/2026-12-11-054cf234-audit-remediation-implementation-plan.md` | Add | Step 1 / Step 32 record | Approved plan adjustments, status, actual scope and evidence log; no business acceptance inferred |
| `backend/app/Modules/IAM/Authorization/registeredResources.generated.php` | Modify | Step 24 / G | Official registered-resource output for applications GET |
| `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php` | Modify | Step 12 / PA-003 | ROLE candidate intersection and enabled-account filtering adapter |
| `backend/app/Modules/Lifecycle/Services/LifecycleCaseListService.php` | Modify | Step 27 | Forward the actual viewer principal into case projection |
| `backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php` | Modify | Step 27 | Use viewer-aware case projection for Lifecycle list/detail |
| `backend/app/Modules/Organization/Http/Controllers/PositionController.php` | Modify | Step 13 | Position update validation and explicit mutable-field handling |
| `backend/app/Modules/Organization/Services/OrgUnitService.php` | Modify | Step 15 | Closure append/move duplicate and conflict guards |
| `backend/app/Modules/Organization/Services/PositionService.php` | Modify | Step 13 | Position open/revise status and no-op invariants |
| `backend/app/Modules/Payroll/Http/Middleware/ResolveManagementPayslipRun.php` | Add | Step 30 | Server-owned persisted published-payslip parent resolver before existing capability gate |
| `backend/app/Modules/Payroll/Services/ManagementPayslipService.php` | Modify | Step 30 / PA-006 | Read-only parent lookup; approved PA-006 same-FieldSet management line omission completed |
| `backend/app/Modules/People/Http/Controllers/EmployeeDocumentController.php` | Modify | Step 10 | Document download metadata and safe filename response |
| `backend/app/Modules/People/Services/DepartmentMembershipService.php` | Modify | Step 16 | Effective-date move/remove boundary guard |
| `backend/app/Modules/People/Services/DocumentService.php` | Modify | Step 10 | Storage metadata read for signed document download |
| `backend/app/Modules/Platform/Http/Controllers/NotificationAdminController.php` | Modify | Step 19 | Scalar variables validation at notification dispatch boundary |
| `backend/app/Modules/Platform/Imports/Support/ImportFileParser.php` | Modify | Step 20 | Sparse XLSX row reconstruction |
| `backend/app/Modules/Platform/Imports/Support/ImportTemplateWriter.php` | Modify | Step 20 | CSV template emits data rows without instruction text |
| `backend/app/Modules/Reporting/Http/Controllers/ReportingController.php` | Modify | Step 18 | Owning audit write and rollback for report definitions |
| `backend/app/Modules/Reporting/Services/ReportService.php` | Modify | Step 29 | Projected rows alias and report schema/metadata; retain aggregate total semantics |
| `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php` | Modify | Step 25 | Canonical requisition response implementation |
| `backend/app/Modules/Time/Services/TravelService.php` | Modify | Step 26 | Travel projection and approval queue inclusion logic |
| `backend/app/Modules/Workflow/Contracts/WorkflowCaseGateway.php` | Modify | Step 27 | Viewer-aware workflow projection contract |
| `backend/app/Modules/Workflow/Domain/AssignedApprovalNode.php` | Modify | Step 12 / PA-003 | Exact lifecycle assignment node matcher |
| `backend/app/Modules/Workflow/Services/CaseService.php` | Modify | Step 12 / PA-003 | ROLE assignee candidate filtering and requester exclusion |
| `backend/app/Modules/Workflow/Services/DelegationService.php` | Modify | Step 18 | Delegation owning audit writes and rollback/idempotency behavior |
| `backend/app/Modules/Workflow/Services/EffectExecutor.php` | Modify | Step 28 | Finite safe reason whitelist and approved failure-feedback normalization |
| `backend/app/Modules/Workflow/Services/WorkflowCaseGatewayService.php` | Modify | Step 27 | Resolve viewer authority and delegate to common case query |
| `backend/routes/api.php` | Modify | Step 24 / Step 30 | Candidate applications GET plus persisted-parent management payslip detail guard |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | Step 24 / Step 30 | Candidate applications GET; required-run/detail scope and forgery negatives |
| `backend/tests/Feature/Imports/ImportPlatformSecurityTest.php` | Modify | Step 20 / PA-005 | CSV instruction and sparse XLSX regression tests |
| `backend/tests/Feature/Imports/ImportPlatformTest.php` | Modify | Step 20 / PA-005 | Approved positive ROLE fixture uses independent synthetic candidate 20 |
| `backend/tests/Feature/Lifecycle/LifecycleCaseListTest.php` | Modify | Step 27 | Verify Lifecycle case-list context uses the actual viewer |
| `backend/tests/Feature/Organization/DepartmentApiTest.php` | Modify | Step 16 | Effective-date department move regression tests |
| `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` | Modify | Step 15 | Closure/move idempotency and conflict regression tests |
| `backend/tests/Feature/Organization/DepartmentWriteTest.php` | Modify | Step 16 | Effective-date department removal regression tests |
| `backend/tests/Feature/Organization/PositionApiTest.php` | Modify | Step 13 | Position status/update validation regression tests |
| `backend/tests/Contract/OpenApiSchemaContractTest.php` | Modify | Step 31 | Six genuine canonical RED→GREEN checks and five already-aligned semantic locks; final post-Pint full combination passed 64/5413 |
| `backend/tests/Contract/V27RegisteredResourceContractTest.php` | Modify | Step 31 | Exact candidate-detail required API/capability parity lock; no registry input change |
| `backend/tests/Feature/People/EmploymentContractApiTest.php` | Modify | Step 31 | Existing HTTP contract reason bounds/null/omission and persisted Lifecycle reason baselines |
| `backend/tests/Feature/Talent/TrainingLifecycleTest.php` | Modify | Step 31 | Existing performance cycle request validation and persisted state baselines |
| `backend/tests/Feature/Time/Http/TimeEndpointsTest.php` | Modify | Step 31 | Registered-route on-behalf/revoke/ledger/overtime semantics; fixture authorizer is not real IAM evidence |
| `backend/tests/Feature/Payroll/ManagementPayslipTest.php` | Modify | Step 30 / PA-006 | Production-route parent/auth/membership/field regressions; nonempty P2/P3 and read immutability under PA-006 |
| `backend/tests/Feature/People/EmployeeDocumentTest.php` | Modify | Step 10 | Document metadata, filename, and byte-preservation tests |
| `backend/tests/Feature/Platform/NotificationAuditWorkspaceTest.php` | Modify | Step 19 | Scalar/array/object variables and audit regression tests |
| `backend/tests/Feature/Reporting/ExportScopeTest.php` | Modify | Step 29 | Owner history count, quota and binary error contract regressions |
| `backend/tests/Feature/Reporting/ReportDefinitionTest.php` | Modify | Step 18 / Step 29 | Report-definition audit, idempotency, and rollback tests |
| `backend/tests/Feature/Reporting/ReportFieldProjectionTest.php` | Modify | Step 29 | Final projected rows/items parity and non-leaking metadata assertions |
| `backend/tests/Feature/Talent/CandidateApplicationTest.php` | Modify | Step 24 | Applications GET positive/negative route tests |
| `backend/tests/Feature/Talent/RecruitmentWorkspaceTest.php` | Modify | PA-005 | Approved positive ROLE fixture uses independent synthetic candidate 20 |
| `backend/tests/Feature/Talent/RequisitionCreateResponseTest.php` | Add | Step 25 | New canonical requisition response test |
| `backend/tests/Feature/Time/TravelProjectionQueueTest.php` | Add | Step 26 | Travel projection/approval queue RED fixture and regression tests |
| `backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php` | Modify | Step 28 | Safe reason persistence, legacy compatibility and unknown-reason non-disclosure |
| `backend/tests/Feature/Workflow/CaseProjectionNamesTest.php` | Modify | Step 27 | Assert viewer-aware projection case names and flags |
| `backend/tests/Feature/Workflow/DecisionAssignmentNegativesTest.php` | Modify | Step 12 / PA-003 | ROLE requester/disabled/SOD negative tests |
| `backend/tests/Feature/Workflow/DelegationTest.php` | Modify | Step 18 | Delegation audit rollback/idempotency tests |
| `backend/tests/Feature/Workflow/V27RoleAssigneeTest.php` | Modify | Step 12 / PA-003 | Exact ROLE candidate and lifecycle template tests |
| `backend/tests/Feature/Workflow/WorkflowCaseGatewayViewerTest.php` | Add | Step 27 | Verify delegated, null, missing, and assigned viewer projections |
| `docs/generated/registered-resources.json` | Modify | Step 24 / G | Generated registered-resource applications GET output |
| `docs/implementation/v27/resource-contract.json` | Modify | Step 24 / G | Generated resource contract applications GET output |
| `docs/openapi/openapi.yaml` | Modify | Step 9 / Step 24 / Step 25 / Step 29 / Step 30 / PA-006 / Step 31 | Prior approved canonical changes plus six Step31 semantic gaps; final locked-scope gates/review passed |
| `frontend/src/api/resourceClient.ts` | Modify | Step 29 | Blob/JSON error decoding at existing binary transport boundary |
| `frontend/src/generated/api.ts` | Modify | Step 9 / Step 24 / Step 25 / Step 29 / Step 30 / G / PA-006 / Step 31 | Official OpenAPI output for actual canonical changes; Step31 final hash/check matched, no manual generation edits |
| `frontend/src/layouts/AppShell.vue` | Modify | Step 6 | Tab activation preserves route query state |
| `frontend/src/modules/payroll/api.ts` | Modify | Step 30 / PA-006 | PA-006 management-only optional line money, strict validation when present; SELF unchanged |
| `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue` | Modify | Step 30 / PA-006 | Published/paid/closed read candidates, required run guard; PA-006 nonempty hidden-money wording |
| `frontend/src/modules/people/contracts/api.ts` | Modify | Step 9 / PA-002 | Contract-version snapshot normalization and labels |
| `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue` | Modify | Step 7 | Business-date picker value restoration |
| `frontend/src/modules/people/contracts/components/ContractVersionList.vue` | Modify | Step 9 / PA-002 | Contract snapshot display and change labels |
| `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue` | Modify | Step 11 | Contract create UI capability and UI-operation gate |
| `frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue` | Modify | Step 22 | History entry links to shared import recovery |
| `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue` | Modify | Step 17 | Retire uses shared resourceDelete with CSRF/idempotency |
| `frontend/src/modules/people/employees/detailApi.ts` | Modify | Step 6 | Employee detail date/as_of query propagation |
| `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue` | Modify | Step 6 | Employee detail query and tab restoration |
| `frontend/src/modules/people/employees/pages/EmployeeListPage.vue` | Modify | Step 6 | Employee list to detail query propagation |
| `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue` | Modify | Step 11 / PA-004 behavior | Movement approval UI-operation and direct-decision gate |
| `frontend/src/modules/people/peopleService.ts` | Modify | Step 23 | Remove dead employee-imports client branch |
| `frontend/src/modules/people/positions/api.ts` | Modify | Step 14 | Complete position-requirements payload typing |
| `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue` | Modify | Step 14 | Requirement snapshot draft/save behavior |
| `frontend/src/modules/platform/pages/SystemAuditPage.vue` | Modify | Step 22 | Import query deep-link recovery consumer |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | Step 3 | Directory label selection and exact code query |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | Step 3 | Filter/reset state clearing and single-page reload |
| `frontend/src/modules/reporting/api.ts` | Modify | Step 29 | Typed export history/status/count and projected report response normalization |
| `frontend/src/modules/reporting/components/ExportPanel.vue` | Modify | Step 29 | Server-owned status/history/count restoration and byte download/error handling |
| `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue` | Modify | Step 8 / PA-001 acceptance | Appeal uses review_id and keyboard-safe controls |
| `frontend/src/modules/talent/recruiting/api.ts` | Modify | Step 25 | Requisition status normalization and labels |
| `frontend/src/modules/talent/recruiting/components/RequisitionReportsPanel.vue` | Modify | Step 25 | Recruitment funnel report link implementation |
| `frontend/src/modules/time/attendance/api.ts` | Modify | Step 4 | Attendance export binary response handling |
| `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` | Modify | Step 5 | Empty-context reset and capability-driven reload |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | Step 5 | Explicit overtime employee subject query |
| `frontend/src/modules/time/travel/components/TravelApprovalPanel.vue` | Modify | Step 26 | Authorized travel approval feedback projection |
| `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue` | Modify | Step 26 | Travel request/feedback dynamic labels |
| `frontend/src/modules/time/travel/components/TravelRequestsPanel.vue` | Modify | Step 26 | Travel list/detail projection consumer |
| `frontend/src/router/registry.ts` | Modify | Step 24 (Step 22 target had no net delta) | Applications GET required API declaration; no net Step22 delta |
| `frontend/src/shared/ui/ImportWizard.vue` | Modify | Step 21 / Step 22 | Preview diff/footer behavior and historical job recovery |
| `frontend/src/shared/ui/pickers/EmployeePicker.vue` | Modify | Step 7 | Date/context hydration and stale selection handling |
| `frontend/src/shared/ui/pickers/lookups.ts` | Modify | Step 7 | Employee picker lookup normalization and hydration |
| `frontend/src/stores/tabs.ts` | Modify | Step 6 | Tab query state retention |
| `frontend/src/views/LoginView.vue` | Modify | Step 8 | Password visibility keyboard behavior |
| `frontend/tests/unit/attendancePunchesTab.spec.ts` | Modify | Step 5 | Punches empty-context regression tests |
| `frontend/tests/unit/AttendanceWorkspace.spec.ts` | Modify | Step 4 / Step 5 | Empty employment/context regression tests |
| `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts` | Modify | Step 4 / Step 5 | Attendance export and context reset/reload regressions |
| `frontend/tests/unit/ContractWorkspace.spec.ts` | Modify | Step 7 / Step 9 / Step 11 / PA-002 | Picker, contract snapshot, and UI gate regressions |
| `frontend/tests/unit/EmployeeDetailPage.spec.ts` | Modify | Step 6 | Employee detail as_of/tab regression tests |
| `frontend/tests/unit/EmployeeListPage.spec.ts` | Modify | Step 6 | Employee list/detail query regression tests |
| `frontend/tests/unit/employeeProfileRetire.spec.ts` | Modify | Step 17 | Shared delete/CSRF regression tests; later typing correction stayed in this target |
| `frontend/tests/unit/employeeTabsContract.spec.ts` | Modify | Step 6 | Employee tab contract/query regression tests |
| `frontend/tests/unit/importWizard.spec.ts` | Modify | Step 21 / Step 22 | Import preview/footer and recovery/retry regressions |
| `frontend/tests/unit/keepAliveShell.spec.ts` | Modify | Step 6 | Keep-alive tab query restoration regressions |
| `frontend/tests/unit/LoginView.spec.ts` | Modify | Step 8 | Password control keyboard/accessibility regressions |
| `frontend/tests/unit/managementPayslips.spec.ts` | Modify | Step 30 / PA-006 | Required run/candidate and actual management normalizer tests; PA-006 omission/malformed/P3 line regressions |
| `frontend/tests/unit/movementDetail.spec.ts` | Modify | Step 11 / PA-004 behavior | Movement UI gate/direct-decision negative regressions |
| `frontend/tests/unit/MovementWorkspace.spec.ts` | Modify | Step 11 / PA-004 | Existing positive approval fixture receives exact UI grant |
| `frontend/tests/unit/objectPickers.spec.ts` | Modify | Step 7 | Employee picker date/context/hydration regressions |
| `frontend/tests/unit/OvertimeTravelWorkspace.spec.ts` | Modify | Step 26 | Travel/overtime projection and feedback regression tests |
| `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts` | Modify | Step 5 | Overtime subject and tab state regressions |
| `frontend/tests/unit/PerformanceSnapshotWorkspace.spec.ts` | Modify | Step 8 / PA-001 | Strict missing review_id contract error regressions |
| `frontend/tests/unit/PerformanceWorkspace.spec.ts` | Modify | Step 8 / PA-001 | Appeal target review_id regression tests |
| `frontend/tests/unit/positionRequirementsPanel.spec.ts` | Modify | Step 14 | Requirement snapshot payload regressions |
| `frontend/tests/unit/PositionWorkspace.spec.ts` | Modify | Step 14 | Position requirements workspace regressions |
| `frontend/tests/unit/recruitmentApplications.spec.ts` | Modify | Step 24 | Applications GET consumer regression tests |
| `frontend/tests/unit/recruitmentCandidateDetailTabs.spec.ts` | Modify | Step 24 | Candidate detail applications tab regression tests |
| `frontend/tests/unit/RecruitmentWorkspace.spec.ts` | Modify | Step 25 | Requisition canonical response/UI tests |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | Step 29 | Approved target delta; see corresponding Step execution evidence |
| `frontend/tests/unit/resourceClientPath.spec.ts` | Modify | Step 17 / Step 29 | Shared DELETE/CSRF and Step29 binary error decoding regressions |
| `frontend/tests/unit/systemAuditImportResume.spec.ts` | Add | Step 22 | New system-audit import recovery test; later typing correction stayed in this target |
| `frontend/tests/unit/systemPagesPage.spec.ts` | Modify | Step 3 | Directory label/code query regression tests |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | Step 3 | Filter reset and single-request regression tests |
| `frontend/tests/unit/TravelWorkspace.spec.ts` | Modify | Step 26 | Travel list/detail/feedback regression tests |
| `frontend/tests/unit/V25ImportHistoryAndExport.spec.ts` | Modify | Step 22 / Step 23 | Import history recovery and active jobs-chain regressions |
| `frontend/tests/e2e/real/audit-remediation.spec.ts` | Add | Step 32 | Exactly three guarded real-stack acceptance tests; static/affected gates completed, Q12 real closure NOT RUN/BLOCKED |
| `scripts/generate_ui_business_permission_manifest.mjs` | Modify | Step 2 | Bounded catalog initializer extraction |
| `scripts/tests/generate_ui_business_permission_manifest.test.mjs` | Modify | Step 2 | Parser trailing-export/string/comment regression tests |

**No-net / exercised-only Target（不伪列为代码变更）：** `backend/AGENTS.md` 只读；`backend/tests/Feature/Imports/CandidateUpdateImportTest.php`、`backend/tests/Feature/Workflow/EffectIdempotencyTest.php`、`ScheduledEffectTest.php`、`frontend/tests/unit/reportWorkspace.spec.ts`、`frontend/tests/unit/PayrollWorkspaceTabs.spec.ts` 仅验证/无净差异，其中 reportWorkspace 的 worktree status-only M 不代表 blob 差异。PA-006 consumer 已列入上表；Step31 的五个 contract/feature Target 已核实有净差异并列入本表，内容冻结并已完成锁定范围验证与独立 review；`docs/openapi/iam.yaml` 无同步需要，保持未修改。Step32 的 `audit-remediation.spec.ts` 是唯一新增 real-spec 文件，已完成静态/受影响验证；其 Q12真实闭环未运行。其他 G 候选生成物无净差异，不以运行 generator 虚构修改。

## 5. Verification Checklist

### 5.1 每Step Test约束

- [ ] 修改前写真实可失败回归，记录红的具体原因；不能由缺mock/import等无关原因替代目标失败。
- [ ] 修改后同测试绿，并跑该Step列出的关联负例。
- [ ] 不在测试中添加缺失production route，不用AllowAllAuthorizer证明scope，不用虚构完整response证明契约。
- [ ] new sparse fixture包含真实cell坐标缺洞，不只dense template。
- [ ] Workflow挂接用真实template/decision/effect，不fake批准后直调domain apply证明production接线。
- [ ] 字段差分核对有效授权全集（静态＋动态）、principal/auth version、run membership和同对象，不只SQL静态表。
- [ ] 纯文案/布局按backend/项目测试规则；涉及keyboard/状态/权限仍须测试。

### 5.2 主流程

- [ ] Users query/reset及目录中文label/code；输入不请求，reset一次GET。
- [ ] attendance完整URL/真实binary导出，reset空态和overtime显式subject。
- [ ] list→detail→tab→refresh保留query/as_of；future/default/非法日期诚实。
- [ ] 合同creation/amend显示真实snapshot、下载安全文件名及bytes。
- [ ] 岗位response/DB/audit、完整要求version、组织move/member有效期。
- [ ] 导入template→preview→commit→result→history GET→明确retry，逐字段diff可见。
- [ ] 招聘create→冷刷新→applications/interviews/offers，canonical response和report链接。
- [ ] Travel list/detail/change queue、Workflow真实viewer、失败reason可辨。
- [ ] Report rows/schema、export history/count/五次第六次拒；工资单parent run读取与CLOSED候选。

### 5.3 关联流程与安全

- [ ] cap/UI operation/context/scope/field ceiling各自正负；缺cap、缺UI grant、非处理人、旧task、撤权拒。
- [ ] direct/delegated/admin SoD；不扩HR通配/业务SELF/永久管理员。
- [ ] CSRF body/token/key、缺token419；同key replay/不同payload conflict；audit首写一次且actor/request_id正确。
- [ ] EmployeePicker跨日期/page外ID、403404、迟响应；tabs/router guard/keepalive不泄漏旧状态。
- [ ] shared binary其他caller、nonJSON error、安全fallback、原bytes/BOM。
- [ ] import九type、成功行不重试、hash/expiry/MFA/nonowner/领域cap不可代换、preview零业务写。
- [ ] queue/async变更仅条件批准部分测试，未批准记BLOCKED；不重写旧snapshot/job。

### 5.4 边界

- [ ] 空filter/空rows/null/0/clear/unknown正常metadata分别处理。
- [ ] 日期T−1/T/T+1、valid_from等于/前/后、valid_to半开、UTC午夜与公司timezone。
- [ ] 相同ancestor/depth去重、矛盾depth受控错误、子树和history。
- [ ] payslip ID≠run ID、跨run/member、client伪anchor、真正P2和动态P3对照。
- [ ] stale/loaded-empty permission、错误catalog key、尾随export、generated drift。

### 5.5 Build / Lint / Typecheck / Contract / Architecture

从repository root执行，backend命令在子shell内；不要用会OOM的默认artisan test代替PHPUnit 1G：

```bash
# 各Step列出的focused tests先执行；汇总不替代红绿记录。
pnpm typecheck
pnpm lint
pnpm --dir frontend run build

node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:check
pnpm actions:check
pnpm ui-permissions:check
pnpm page-components:check
pnpm page-model:check
pnpm ui-primitives:check
pnpm copy:check
pnpm modules:check

(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress)
(cd backend && ../.tools/php/php.exe artisan capability:audit)
(cd backend && ../.tools/php/php.exe artisan arch:test)
```

- [ ] 修改PHP后按`backend/AGENTS.md`执行Pint dirty格式化；使用installed版本确认支持的参数，记录实际命令。不自动格式化计划外文件。
- [ ] 仅实际源变化时运行generate；不手补generated。UI parser修复后的审计不能关闭unknown/stale检查。
- [ ] 若focused绿但全局已有失败，列出原基线/当前差异，不能无关修复或声称全绿。
- [ ] `git diff --check`及逐文件白名单复核。
- [ ] V2.7不强制完整gate:all；若用户另要求全量，则记录执行/首失败，不吞exit。

### 5.6 最小真实闭环（Q12）

- [ ] 执行前确认隔离环境、合成数据、真实session、backend/frontend SHA和worker，禁止生产库或demo reset。
- [ ] 使用现`frontend/playwright.real.config.ts`与auth setup；不得用mock suite当real suite。
- [ ] 命令：`pnpm --dir frontend exec playwright test --config=playwright.real.config.ts tests/e2e/real/audit-remediation.spec.ts`；有report contract变更时加现`tests/e2e/real/reporting.spec.ts`的受影响测试。
- [ ] 记录UI/API/request ID/DB/audit/下游，保留缺cap/scope/CSRF/SoD负例，不记录token/凭据/真实PII。
- [ ] 需新增证据文件范围或正式报告修改时先Plan Adjustment；本文不自动授权覆盖权威index。
- [ ] Q12未获批、环境不具备时记NOT RUN/BLOCKED，并在最终Remaining Risks保留。

### 5.7 本文创建时验证状态

| Check | Result | Limit |
| --- | --- | --- |
| HEAD/源diff/计划目录/规则/hash | 已只读核对 | 当前仅新增本文；不代表Coding验收 |
| 前轮OpenAPI结构lint | PASS：350 paths /449 operations | 历史只读结果，不继承为本阶段最终PASS |
| 前轮UI permission audit | FAIL：Unexpected token export | Step2目标；不是权限执行已失效的证明 |
| Test / Build / Lint / Typecheck / generate / real API/DB | NOT RUN | 等待计划批准及必要环境批准 |

## 6. Plan Adjustment

### 6.1 必须暂停的条件

- HEAD/实际源码/部署与本计划不同。
- 需要修改额外文件、接口实现、test helper、alias、新schema或迁移。
- 实际root cause不符、共享caller需要扩大、无法保持既有权限/历史不变量。
- 条件Gate需选择；新scope/grant/field grade/业务状态/算法/存量补偿。
- test需要写未批准DB、真实数据、后台队列/部署或reset。
- generator产生无法由本Step解释的diff；baseline gate失败需要无关修改。

### 6.2 每次调整的记录结构

新增编号`PA-N`，完整记录：

1. **Original Plan:** 原Step、目标文件、行为与验收。
2. **New Finding:** 当前源码/测试/请求证据与原假设差异。
3. **Why Adjustment Is Needed:** 不调整为什么无法正确实现，不能只写“顺手优化”。
4. **Additional Scope:** 精确Add/Modify/Delete文件、接口、operation、生成物、迁移和数据范围。
5. **Invariants:** actor/subject、scope/fields/SoD、历史/金额/状态机不变量。
6. **Verification:** 新增红测试、关联负例、真实闭环和预期结果。
7. **Approval:** 用户明确选择及批准原文/时间；未批准状态为WAITING，不执行。

**初始化：** Q01–Q12仍按§2.4状态；本文保留条件候选不等于新增范围获批。以下仅记录用户单独确认的调整。

### PA-001 — Step 8 缺少 review_id 保留严格投影校验（APPROVED）

1. **Original Plan:** Step 8 要求结果行缺少 reviewId 时禁用申诉并说明、不 fallback 到结果 id；Target 为原有两个页面和三份测试，不含 performance/api.ts。
2. **New Finding:** `frontend/src/modules/talent/performance/api.ts` 的结果 normalizer 使用 requiredInteger 解析 review_id；缺失/null 时在映射列表阶段抛出契约错误，该结果行不会进入页面。正常结果已有 reviewId，而结果 id 未保留，页面读取 target.id 会形成错误引用。
3. **Why Adjustment Is Needed:** 在不修改 normalizer 的批准范围内，无法对真实 transport 的缺字段行进行行级禁用；仅 mock 异常归一化行不构成真实调用链验证。
4. **Additional Scope:** 无新增文件、接口、字段或生成物。保持 Step 8 原五文件 Target，不修改 performance/api.ts；将缺 reviewId 的验收调整为真实结果投影契约错误显示且不发 POST，保留严格 normalizer。正常结果申诉使用 reviewId，真实 reviews 表申诉仍使用其 review 主键。
5. **Invariants:** 不放宽真实响应类型、授权、scope、申诉状态机或密码政策；不恢复业务 SELF；不以异常 mock 代替真实 normalizer 失败证据。
6. **Verification:** 在原 Step 8 测试中通过 resource transport 输入缺失/null review_id，断言投影错误可见且零申诉 POST；同时保留合法 reviewId 请求、真实 review 表申诉及 Login 键盘显隐回归。真实浏览器结果单独记录。
7. **Approval:** 用户在 Step 8 调整确认中明确选择“保留严格 normalizer（Recommended）”，接受“保持原五文件范围，将缺字段验收改为投影契约错误显示且不发 POST，不放宽真实响应类型”；确认时当前提供的时间样本为 2026-12-11T11:59:44+08:00。

### PA-002 — Step 9 写侧模型来源及待生效版本标签（APPROVED）

1. **Original Plan:** Step 9 以People/Models/EmploymentContractVersion.php作为实际五类变更来源，修正快照显示层级及标签，不修改历史结构。
2. **New Finding:** 唯一现有模型实际位于`backend/app/Modules/Lifecycle/Models/EmploymentContractVersion.php`，CHANGE_TYPES为CREATION/ACTIVATION/AMENDMENT/TERMINATION/RENEWAL；该表由Lifecycle拥有。People的ContractLifecycleService真实未来激活会在after快照写PENDING_EFFECTIVE，而前端版本显示当前落入UNKNOWN；后端已有“待生效”标签。
3. **Why Adjustment Is Needed:** 原只读来源路径不存在；只修snapshot.after仍会把真实未来生效版本显示为未知状态。不得通过新增People模型、重写历史或修改写侧状态来解决展示问题。
4. **Additional Scope:** 无新增文件。纠正Step 9的只读模型来源；在原已批准`frontend/src/modules/people/contracts/api.ts`版本normalizer/显示标签范围内将PENDING_EFFECTIVE显示为“待生效”，并在原ContractWorkspace.spec.ts验证。其他Target和G保持原范围；不修改全局合同列表算法、backend模型/writer、迁移、契约状态字段或历史数据。
5. **Invariants:** Lifecycle单writer/ownership、append-only快照、授权字段投影、状态机与金额不变；敏感缺字段不从before或顶层恢复，版本元数据仍来自version row。
6. **Verification:** 在原Step 9测试输入嵌套ACTIVATION after.status=PENDING_EFFECTIVE，断言“待生效”；保留ACTIVE、五类变更标签、CREATION兼容、raw history不变、字段不跨层恢复及生成一致性验证。
7. **Approval:** 用户明确选择“纠正来源并补版本标签（Recommended）”，接受只读Lifecycle模型、仅版本normalizer显示PENDING_EFFECTIVE为待生效，不改变写侧状态或历史；确认附近提供的时间样本为2026-12-11T12:41:40+08:00。

### PA-003 — Step 12 ROLE 候选交集 adapter（APPROVED）

1. **Original Plan:** Step 12 仅修改 Workflow 的 `AssignedApprovalNode.php`、`CaseService.php` 及两份 Workflow 测试；ROLE 分支需保持严格 role/type/node 匹配，排除 requester/disabled 候选并保留既有 SoD。
2. **New Finding:** `IamAssigneeDirectory::userIdsWithRole()` 的动态 CASE 分支直接返回 `AssignedCaseAuthority::candidateIds()`，该集合没有与请求的 role 成员取交集，且 fixed CASE 候选未按启用状态过滤。仅增加三个 Lifecycle 模板白名单并排除 requester 无法保持 ROLE 候选资格边界。
3. **Why Adjustment Is Needed:** 不增加 IAM adapter 修改时，其他动态角色成员或禁用 fixed 绑定可能进入 ROLE task，违反严格角色匹配和禁用账户拒绝不变量；不能通过 Workflow 侧 fallback 或放宽通用 CASE 求值器修复。
4. **Additional Scope:** 增加 `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php`；仅在原 `V27RoleAssigneeTest.php` 与 `DecisionAssignmentNegativesTest.php` 中补充候选交集、disabled、sole-requester 回滚和 SoD 回归。不得修改权限声明、通用 `AssignedCaseAuthority` 求值器、角色授予、审批状态机、迁移或生产数据。
5. **Invariants:** actor 仍来自服务器会话；ROLE 候选必须是请求 role 的有效成员且账号启用；requester/disabled/direct/delegated 自批仍拒；无候选继续使用既有 `WORKFLOW_ASSIGNEE_UNRESOLVED`，事务整体回滚；不新增 fallback 或权限 grant。
6. **Verification:** 先以其他动态角色成员和 disabled fixed 候选证明原实现 RED，再以独立有效 HR、sole-requester 零 case/task 写、旧/错 node/template 拒绝及既有 SoD 负例验证 GREEN；运行 Step 12 指定 PHPUnit 命令、Pint、相关授权/架构门禁。
7. **Approval:** 用户于 2026-12-11T15:34:41+08:00 选择“批准单文件扩展（Recommended）”，明确批准上述 IAM adapter 文件范围。

### PA-005 — Step 20 / Step 25 正向 ROLE 测试夹具扩展（APPROVED）

1. **Original Plan:** Step 20 的Target包含 `backend/tests/Feature/Imports/ImportPlatformSecurityTest.php`，但 `backend/tests/Feature/Imports/ImportPlatformTest.php` 不在其可修改文件范围；Step 25 的Target包含 `frontend/tests/unit/RecruitmentWorkspace.spec.ts`，但 `backend/tests/Feature/Talent/RecruitmentWorkspaceTest.php` 不在其可修改文件范围。两步需保留正向ROLE候选、无候选及sole-requester负例。
2. **New Finding:** Step 12/PA-003的ROLE requester排除使两个既有正向fixture把actor10同时作为唯一HR_ADMIN候选，当前测试出现 focus409 / committed_rows=0 类失败；该失败需要区分生产行为回归与测试夹具的sole-requester前提，不能放宽生产ROLE过滤或把负例改成正例。
3. **Why Adjustment Is Needed:** 不调整无法在保留Step12 requester排除和Step20/25既有正向行为验收的前提下完成对应测试；需要让正向路径使用独立合成候选，同时保留首无候选和sole-requester拒绝覆盖。
4. **Additional Scope:** 仅额外Modify `backend/tests/Feature/Talent/RecruitmentWorkspaceTest.php` 与 `backend/tests/Feature/Imports/ImportPlatformTest.php`。`backend/tests/Feature/Imports/ImportPlatformSecurityTest.php` 已在Step20原Target内，不新增范围。只将正向ROLE候选requester10替换为独立合成用户20；不修改生产源码、权限声明、角色授予、状态机、迁移、数据修复或其他测试文件。
5. **Invariants:** actor仍来自服务器认证会话；employee subject与管理actor分离；ROLE候选仍排除requester/disabled并保持scope、SoD、事务回滚和既有状态机；无生产权限扩张、无成功行重试、无跨域writer变化。
6. **Verification:** 以现有focus409 / committed_rows=0测试-only RED作为已记录起点；PA-005 fixer最终仅改三处一行正向fixture替换（actor/requester10保留，独立候选改为20）。精确组合命令 `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Talent/RecruitmentWorkspaceTest.php tests/Feature/Imports/ImportPlatformSecurityTest.php tests/Feature/Imports/CandidateUpdateImportTest.php tests/Feature/Imports/ImportPlatformTest.php)` → exit0，55 tests/477 assertions；其中原Step20 43/363、Step12负例32/174均PASS。Scoped Pint/PHPStan/diff PASS，LF无变化。`pa005-reviewer` actual-source APPROVED：确认首无候选409、SoD、同key重放和sole-requester负例未弱化，user20为HEAD已有nonprivileged fixture。旧四失败不再作为当前结果；完整RED→GREEN保留。
7. **Approval:** 用户于约 `2026-12-12T16:15+08:00` 选择“批准测试夹具扩展（Recommended）”。时间仅精确到分钟，未补造秒级时间；批准范围限于上述两个额外测试文件和正向fixture替换。PA-005现已完成并关闭。

### PA-006 — Step 30 管理工资单非空明细的 P3 金额投影（APPROVED — COMPLETED）

1. **Original Plan:** Step 30 仅在 `ManagementPayslipService.php` 增加只读 parent resolver，修正 management detail 的 server-owned PAYROLL_RUN 锚点；前端 API 原许可限必要读取 filter，OpenAPI 原许可限 management list 的 required run_id/读取 errors。必须保留既有 capability、membership、per-run field ceiling 和历史不变性。
2. **New Finding:** `step30-reviewer` 对冻结实际源码独立审查返回 **NEEDS FIXES / P1**。修正锚点后，payslip ID≠run ID 的 P2-only 成员可进入 management detail；`ManagementPayslipService::detail()` 对 summary 使用 `FieldSet`，但无条件序列化非空 `lines[].rate_scaled` / `amount_cents`。Root 与 backend implementer 只读复核确认：既有唯一字段策略 `CapabilityAuthorizer::FIELD_SCHEMAS['payslip']` 的 gross/net/deductions 均为 P3；明细金额可重建这些总额，不能因顶层字段已隐藏而忽略。现有新增 P2 测试只断言 summary，前端 P2 fixture 为 `lines: []`。`getManagementPayslip()` 仍将两项设为 requiredInteger，panel 直接显示金额；management 与 legacy SELF envelope 共用要求这两项必填的 `PayslipDetail`。这是当时已核实的源码可达性缺口；**在提出本调整、尚未获批时，未为该新增发现运行 RED 或真实环境请求**。先前12/128、23/23 GREEN 不构成非空明细字段边界 PASS；获批后 genuine RED、修复与冻结复审的完整后续证据见§7。
3. **Why Adjustment Is Needed:** 只修 resolver 会使原误拒之后的金额投影缺口可达，不能在此状态批准 Step 30；仅隐藏 UI、清空真实明细、返回 0/null 或新增 IAM/第二字段求值器均不能正确保持既有隐藏语义。需在 owning serializer 复用同一 payslip 的既有 per-run P3 金额决定，同时让 management consumer/contract 接受合法省略，不能通过修改共享 SELF 契约规避兼容问题。
4. **Additional Scope (approved):** 不新增代码文件、迁移、依赖或 operation。精确扩展下列已列 Target 的行为范围：
   - Modify `backend/app/Modules/Payroll/Services/ManagementPayslipService.php`：仅 management detail 复用一次既有 `fieldsFor()` 的 per-payslip 决定；无 P3 金额可见性时省略每条明细的 `rate_scaled` / `amount_cents`，保留其他既有非金额元数据；有 P3 时保留原整数值。无新授权 evaluator/field grade/role/grant。
   - Modify `backend/tests/Feature/Payroll/ManagementPayslipTest.php`：增加真实 production route、非空 lines、ID≠run ID、P2-only 且无动态 P3 的回归；保留并加强另一 run 的静态 P3 不溢出、有效动态 P3 明细值和 PAID/CLOSED 快照不变断言；在同一已用 YAML seam 验证 management-only 明细省略契约和 SELF 原契约未改。
   - Modify `frontend/src/modules/payroll/api.ts`：仅 management detail 的两项金额解析允许合法省略，保留严格整数校验，缺字段不恢复为 0/null；SELF normalizer 不改。
   - Modify `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue` 与 `frontend/tests/unit/managementPayslips.spec.ts`：非空明细金额缺失显示既有“已按字段权限隐藏”，保留 metadata；用真实 management normalizer/transport 输入覆盖 P2 省略与 P3 正向值，不改变入口授权或读取候选策略。
   - Modify `docs/openapi/openapi.yaml`：仅为现有 management detail response 增加 management 专用具体 schema，将 `rate_scaled` / `amount_cents` 设为可省略而非 nullable，并明确同一 payslip per-run 字段决定；`ManagementPayslipDetailEnvelope` 引用该 schema。既有 `PayslipDetail` 与 `PayslipDetailEnvelope`（legacy SELF）保持不变。
   - Regenerate `frontend/src/generated/api.ts`，仅允许上述 canonical management response 输入可解释的生成差异；不手改生成物。此前 resolver、route、required run、tests/gates 继续保留。其他文件不扩展；若实际实现需要额外文件则再次暂停。
5. **Invariants:** actor 仍仅来自服务器认证会话；subject/run 仍取持久化 payslip，不能信任 query/body 锚点。capability、membership、per-run 静态/动态 authority、SELF、export/MFA、CSRF、SoD 不放宽；只有现有单一 authorizer 决定字段。金额继续整数/既有 scaled 表示，不改算法、发布/审批状态机、已发布 snapshot/line/history 或任何 writer；无迁移、seed/reset、部署、生产 DB 操作。P2 省略不是 0/null，P3 既有值必须保留。
6. **Verification (after explicit approval only):** 先在原测试 Target 证明非空明细 P2 金额泄露的 genuine RED，contract/consumer 省略语义各自先 RED，再做最小 owning projection/consumer/spec 修改并 GREEN。重跑 Step30 的 PHPUnit / Vitest 组合、两份 contract suites、scoped Pint/PHPStan/ESLint、typecheck、`VITE_API_MODE=http` build、OpenAPI lint/validate/generate/check、capability/architecture；记录准确执行结果及全部限制。完成后必须独立复审实际源码。Q12 真实浏览器/API/DB/worker 闭环仍 **NOT RUN / BLOCKED**，本调整不授权真实写入。
7. **Approval:** **APPROVED — 用户明确选择“批准 PA-006（Recommended）”。** 批准发生在收到的 `2026-12-13T04:32:10+08:00` 时间样本之后；未取得批准时刻的独立时间样本，不补造秒级批准时间。批准后仅在以上精确范围完成 TDD、受影响 gates 和独立实际源码复审；root 冻结 rerun29/5138与35/35及最终 source APPROVED 均已记录§7，因此现已关闭 Step30，并顺序启动 Step31，Step32仍待后续。此完成状态不是在批准时刻的状态；不补造完成时刻。条件 Step33–42 与 Q01–Q12 均未由此解锁。

### PA-007 — 重开 Step15：非叶组织前瞻迁移与精确区间冲突政策（APPROVED — COMPLETED）

1. **Original Plan:** Step15 仅修改 `backend/app/Modules/Organization/Services/OrgUnitService.php::appendClosure/move` 与 `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php`；按 ancestor 唯一构造，一致重复去重，depth/冲突区间受控拒绝、零写，验收包含子树/历史/replay，禁止 rebuild/seed/历史修复。
2. **New Finding:** `step15-source-backfill` 实际源码补审返回 **NEEDS FIXES**；`final-boundary-review` 独立裁定确认 **P1 inherited defect**。在 A→P→C 下把 P 于日期T移至B，现 move 结束涉及P的路径（含P→C）却只为P追加路径：T后缺P→C/B→C，A→C仍活跃；组织树和 ORG_SUBTREE scope 消费该闭包。HEAD原算法已有同样问题，不能说是本轮引入，但 Step15 现有6/33和只移动叶节点的测试不能完成子树验收。另473–476的区间分支比较都来自同一请求范围，永不能发现不同贡献区间；这是 **P2政策/验收缺口**，不把任意 raw valid_from 不同自动称为冲突。以上均为静态证据；未新增运行测试或 genuine RED。
3. **Why Adjustment Is Needed:** 即使同属原两文件，非叶节点前瞻闭包迁移和未来版本/区间的拒绝策略也不能由代理暗选。需要用户明确选择后先建立真实 RED。此前 supplied-diff APPROVED/6/33保留为历史，不能当作当前 actual-source APPROVED。
4. **Additional Scope / approved policy:** 只修改上述原两文件，无 Add/Delete、新接口/目录/生成物/迁移、ClosureBuilder修改或存量修复。建议仅修正此次命令生效日T之后的前瞻事实：同时处理P和T时有效后代，保留子树内部路径，截止旧外部祖先到整个子树的路径，并为新外部祖先追加对应路径；稳定 parent reference 只改变被移动根P。T之前历史不重写。若已排期 future path、缺损/冲突或有效区间使该命令不能无歧义保持既有历史/未来事实，整个命令以既有受控冲突错误 **fail-closed且零写**，不做 rebuild、union或猜测修复。对相同 ancestor/depth 先按请求有效范围裁剪来源贡献区间：Jan/Jun两个起点若裁剪后同为[T,OPEN_END)仍可一致去重；若裁剪后结束不同（如Dec15与OPEN_END）则按既有 `ORG_CLOSURE_CONFLICT` 拒绝，不静默合并。用户此次明确批准该有限 future 拒绝政策；不由此授权存量修复。
5. **Invariants:** 单一 IAM/authorizer/组织 owning writer、现 capability/scope/actor与父节点校验不变；无 scope/grant 扩张、SELF捷径或 admin bypass。保留PK、半开区间、T前历史、无变更/replay不变量；拒绝时 parent/closure/audit/outbox/idempotency持久结果零写。无数据库数据修复、seed/reset、生产写入、部署、暂存/提交/推送，也不修改审批/薪资状态机。
6. **Verification (only after approval):** 原测试文件先建立非叶 A→P→C 移至B的 genuine RED，检查T前/后组织树、directory/subtree与closure、内部路径保留、旧祖先移除/新祖先可见、深度及 replay 单写；建立裁剪贡献结束不一致的独立 RED和零写断言，保留既有Jan/Jun一致去重及depth冲突回归。另测 future/缺损事实受控拒绝且历史/audit/outbox不变。执行原 Step15 suite和已存在 OrgClosureTest/AsOfConsistencyTest，scoped Pint/PHPStan、架构、diff；独立实际源码复审通过后才恢复冻结 Step31 最终 gates/review，随后Step32。真实环境/Q12仍 NOT RUN/BLOCKED，此批准不授权真实DB/browser/worker。
7. **Approval:** **APPROVED — 用户明确选择“批准 PA-007（Recommended）”**，接受仅两文件前瞻子树修复及歧义未来版本/冲突区间保守拒绝政策。确认回答发生在收到的 `2026-12-13T06:59:22+08:00` 时间样本之前；没有独立秒级批准时间，不补造时间。批准后只执行以上范围的 TDD、关联验证和独立实际源码复审；不批准存量修复或真实DB/browser/worker。Step31七文件继续冻结，修复通过前不恢复其 gates/review；Step32和条件步骤不启动。

8. **Closure:** PA-007/Step15 is **COMPLETED** after V6. The final change remains limited to the two original files. V6 established the old-only external-path RED→GREEN boundary correction, current focused/related verification (19/180 and 25/223), fresh root related verification (25/223), scoped syntax/PHPStan/architecture/capability/diff checks, V6 hash integrity, and independent actual-source SPEC/QUALITY **APPROVED**. V1–V5 findings, failed intermediate runs, and conservative-policy history remain preserved in §7 and the external reports. No historical repair, IAM/scope change, schema/migration, live environment, production write, commit, staging, or deploy was performed. **At this PA-007 closure checkpoint**, Step31 was authorized to resume its frozen final gates/review and Step32 was still blocked behind Step31; the subsequent Step31 and locked nonreal Step32 completion records appear below. Q12/conditional steps remain **NOT RUN / BLOCKED**. No authoritative completion wall-clock time is claimed.

## 7. Execution Log

**Current execution record:** Steps 1–32 are now recorded for the locked nonreal scope below; Step32's Q12 real browser/API/DB/worker closure remains NOT RUN/BLOCKED. Historical entries below retain the status that was true at each earlier checkpoint and are not current-state assertions. Step15's earlier Completed/6/33 and supplied-diff APPROVED entry remains historical; the later actual-source reopening, six TDD correction rounds, V6 gates, root verification, and final independent actual-source APPROVED are preserved below. User's explicit PA-007 approval authorized only the original two files; no historical repair or live environment was authorized. Subsequent four genuine RED logs, V1 implementer GREEN/gates and independent root frozen19/165 are recorded below. V1's independent actual-source SPEC/QUALITY review then returned **NEEDS FIXES (P2)** for a company-wide ambiguity rejection outside the relevant move chain. Root dispatched the focused same-two-file V2 correction; genuine unrelated-conflict RED1/2→GREEN1/5, implementer14/127 and20/170 plus Pint2, and root independent frozen20/170 are now recorded below. V2 fixed the V1 P2 isolation defect, but its independent actual-source SPEC/QUALITY review returned **NEEDS FIXES (P1)**: excluding old external ancestor IDs breaks validation of a clean nested source chain. Root verified the finding and dispatched V3's original-two-file TDD correction. V3 nested-source genuine RED1/2 was followed by a still-failing post-fix1/14 row-order expectation, then corrected GREEN1/14; implementer15/141 and21/184 plus Pint2 and root independent frozen21/184 are now recorded below. Independent V3 actual-source SPEC/QUALITY remained **NEEDS FIXES (P1)**: the new OLD-source ancestor traversal can loop before the existing cycle guard. Root verified this statically and dispatched the same-two-file bounded-watchdog V4 correction. V4's real route/query target RED1/4 safely terminated on the ninth parent lookup; earlier fixture/setup failures and the post-fix exception-handler ERROR remain explicit, not renamed RED/GREEN. Final cycle GREEN1/13, implementer16/154 and22/197 plus Pint2, root fresh22/197, current V4 gate logs and root eleven-hash integrity checks are now recorded below. Independent V4 actual-source SPEC/QUALITY still returned **NEEDS FIXES (P2)** for unpreflighted equal-T descendant external paths; the precise first runtime failure is not yet established. Root verified and dispatched a focused V5 regression/minimum controlled preflight in the original two files. V5's shared-boundary genuine RED1/4 (expected409/got500 from SQLite invalid interval update) then GREEN1/10 with five-table zero-write evidence, implementer17/164 and23/207 plus Pint2, root fresh23/207 and current V5 gates are recorded below. Independent V5 actual-source SPEC/QUALITY still returned **NEEDS FIXES (P2)** for an old-only external ancestor path omitted from the boundary preflight; the shared-R case is fixed, and prior corrections remain. Root verified and dispatched V6's original-two-file genuine RED/minimum end-date query preflight. V6 then produced the old-only/null genuine RED→GREEN, focused19/180, related25/223, current root25/223, scoped gates, V6 hashes and independent actual-source SPEC/QUALITY APPROVED; the closure record is at the PA-007 V6 entry below. No result is inferred from the earlier dispatch. Step30/PA-006 remains complete with frozen root29/5138 and35/35 plus final actual-source APPROVED; its earlier P1 and resolution history remain intact. Step31 was dispatched after Step30, observed six independent canonical RED → runtime-already-GREEN baseline → paired GREEN sequences and aligned6/82, then was historically **PAUSED / FROZEN** at root's sequencing stop. After PA-007 closure it completed its locked-scope final verification: root fresh64/5413, related62/1001, all required scoped contract/type/generation checks green, seven hashes unchanged, and independent actual-source review APPROVED FOR LOCKED SCOPE WITH ONE OUT-OF-SCOPE P2. Step32 has not started. Product audits retain earlier pre-final provenance; Q12 real browser/API/DB/worker closed loops remain **NOT RUN / BLOCKED**. Historical gaps remain explicit. PA-007 closure changes only its approved two-file status; Step31 remains frozen pending its own final gates/review. No discovery, approval or completion timestamp is invented.

### Step 1 Completed

- **Modified:** `docs/superpowers/plans/2026-12-11-054cf234-audit-remediation-implementation-plan.md` (Add); no business source change attributable to Step 1.
- **Changes / Reason:** The user approved sequential Step 1–32 execution in the existing main worktree; status/tracking/log now reflect execution rather than the planning draft. No staging, commit, push, deploy, or production DB write is authorized.
- **Verification:** Root and recorder read-only confirmed `git rev-parse HEAD`=`054cf2349b5389ff2cc7aeed424cb4e00367f41a`, branch `main`. Original Step 2 delegation quotes approval to modify the current main worktree directly, without a new worktree or commit. Exact Step 1 historical hash/index-count output and test-DB identity were not recovered: **PENDING/UNCONFIRMED**, not inferred from plan values. Current approval timestamp is not invented.

### Step 2 Completed

- **Modified:** `scripts/generate_ui_business_permission_manifest.mjs`; `scripts/tests/generate_ui_business_permission_manifest.test.mjs`.
- **Changes / Reason:** Bounded three catalog initializer reads so trailing exports and string/comment delimiters cannot truncate or overrun the whitelist; UI catalog/generated artifacts unchanged.
- **Verification:** Exact RED/GREEN command: `PHP_BINARY='D:/code/ai/factoryHR/.tools/php/php.exe' node --test scripts/tests/generate_ui_business_permission_manifest.test.mjs`. RED exit 1: 13 pass / 2 fail, fixture + real-catalog `SyntaxError: Unexpected token 'export'`; GREEN exit 0: 15/15. `node scripts/audit_ui_business_permission_manifest.mjs` exit 0, `ui-permissions:check OK rows=124`; source hash `db247fbcff58f8a4313b4e1f6abf341cc2cf37e1c2075292731bc3cd93c05dab`, sql hash `340868bf33322bacb1ae741c686c05465b5ff1b7b0572426216ddbd731b484bf`. Scoped diff check exit 0. `step2-reviewer` independently executed GREEN/audit/diff, demonstrated old/new parser discrimination in memory, and APPROVED. No full gate or live closure claimed.

### Step 3 Completed — source review recovered; first-RED provenance gap retained

- **Modified:** `frontend/src/modules/platform/pages/SystemUsersPage.vue`; `frontend/src/modules/platform/pages/SystemPagesPage.vue`; `frontend/tests/unit/systemUsersPage.spec.ts`; `frontend/tests/unit/systemPagesPage.spec.ts`.
- **Changes / Reason:** Users clears all filters through one first-page reload path; directory selection submits the exact directory code instead of free text.
- **Baseline / aborted attempt:** Historical `step3-implementer` ran `pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/systemPagesPage.spec.ts` → baseline48/48 before the four-file implementation diff. `step3b-implementer` later attempted the same two-file command but received `Error: tool call aborted`, with no test output/exit/count; that attempt is not RED or GREEN.
- **Postimplementation regression discrimination, not first RED:** Historical recovery found `pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/systemPagesPage.spec.ts -t 'clears all filters|applies user filter drafts|selects a directory|same-named directories'` → exit1,4 failed/50 skipped/54 total. Existing two Vue files were saved, temporarily replaced with HEAD behavior, and restored byte-exact after the test. Two failures were missing directory selects; user reset retained filters and sent two GETs; applying filter drafts from page2 sent duplicate GETs. This is a postimplementation mutation/regression-discrimination result, **not genuine first-RED TDD evidence**. The original first RED and original implementation-author provenance remain **UNCONFIRMED**; no final full-suite GREEN by that recovery worker is claimed.
- **Independent actual-source review:** Reviewer confirmed APPROVED, no Critical/Important findings, after reading all four actual targets, SearchPanel, and the plan. Reviewer independently ran `pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/systemPagesPage.spec.ts -t 'clears all filters from page two|clears all user filters|applies user filter drafts|selects a directory by its Chinese|selects same-named directories'` → exit0,2 files/6 passed/48 skipped/54 total. Root's full54/54 GREEN is supplied, not a reviewer full-suite rerun; the exact historical root command/full output remains unrecovered. Reviewer did not run lint, typecheck, build, or live checks. Baseline48/48 and the later mutation are not promoted to original implementation acceptance.

### Step 4 Completed

- **Modified:** `frontend/src/modules/time/attendance/api.ts`; `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts`; `frontend/tests/unit/AttendanceWorkspace.spec.ts`.
- **Changes / Reason:** Attendance export preserves full `/v1/time` URLs and original binary bytes; no global resource client or backend scope change.
- **Verification:** Reviewer independently ran from frontend `pnpm exec vitest run tests/unit/attendanceWorkspaceTabs.spec.ts tests/unit/AttendanceWorkspace.spec.ts` → 2 files / 32 tests PASS (14+18), then same suite chained with scoped ESLint after the minimal regex correction → 32/32 and ESLint PASS. Implementer RED reportedly 10 fail and GREEN32/32; exact RED command/output not recovered yet: **PENDING**. `step4-reviewer` APPROVED actual three-file diff. Typecheck/build/backend/live browser were not executed by that reviewer; jsdom/Vue warnings were non-failing. Header guard is bounded, not a general CSV parser.

### Step 5 Completed

- **Modified:** `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue`; `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`; `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts`; `frontend/tests/unit/attendancePunchesTab.spec.ts`; `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`.
- **Changes / Reason:** Empty month/context clears stale state; capability loss triggers the affected reload; overtime query requires explicit subject.
- **Verification:** Exact follow-up RED: `pnpm --dir frontend exec vitest run tests/unit/attendanceWorkspaceTabs.spec.ts -t 'clears nonempty projections|ignores late punches|keeps records loading'` → after correcting an invalid test expectation, true RED3 fail/1 pass/22 skipped (26 total): empty-month duplicate requests and two revoked-punch stale-response cases. Existing stale-finally sequence guard already passed. Exact GREEN: `pnpm --dir frontend exec vitest run tests/unit/attendanceWorkspaceTabs.spec.ts tests/unit/attendancePunchesTab.spec.ts tests/unit/OvertimeWorkspaceTabs.spec.ts` →44/44 (26+4+14). Scoped ESLint and `pnpm --dir frontend typecheck` exit0 are supplied implementer/root evidence, not reviewer reruns. Original overtime/punch first-RED evidence remains **PENDING**. Non-failing jsdom navigation warning; no real browser/integration check.
- **Independent review / diff chronology:** `step5-reviewer2` confirmed actual-source APPROVED with no Critical/Important findings after reading all five targets/full changed context and plan lines293–321. Static review covered empty apply, revoke sequence, stale-finally loading, explicit overtime subject, and no SELF fallback; reviewer ran no Vitest/lint/typecheck/build. The original `git diff --check` emitted CR trailing warnings and was **not PASS**; the shell's last status did not prove that command passed. The subsequent exact `git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --check -- frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue frontend/tests/unit/attendanceWorkspaceTabs.spec.ts frontend/tests/unit/attendancePunchesTab.spec.ts frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts` returned empty output. The44/44, genuine follow-up RED, and lint/typecheck results remain supplied evidence, not independent reviewer gate execution.

### Step 6 Completed — historical RED/GREEN recovered; final static-gate timing limited

- **Modified:** `frontend/src/stores/tabs.ts`; `frontend/src/layouts/AppShell.vue`; `frontend/src/modules/people/employees/pages/EmployeeListPage.vue`; `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue`; `frontend/src/modules/people/employees/detailApi.ts`; `frontend/tests/unit/keepAliveShell.spec.ts`; `frontend/tests/unit/EmployeeListPage.spec.ts`; `frontend/tests/unit/EmployeeDetailPage.spec.ts`; `frontend/tests/unit/employeeTabsContract.spec.ts`.
- **Changes / Reason:** Preserve query/as_of through list→detail→tab→refresh and keepalive; date context must not silently fall back to today.
- **Early detail / combined RED:** Historical worker received an initial detail result17 tests/2 failures/15 passes as supplied evidence, not its own original run. A first patch with the wrong `/^d.../` date regex left1 failure/16 passes before correction to GREEN17/17. Worker then ran exact `pnpm --dir frontend exec vitest run tests/unit/keepAliveShell.spec.ts tests/unit/EmployeeListPage.spec.ts tests/unit/EmployeeDetailPage.spec.ts tests/unit/employeeTabsContract.spec.ts` →6 failed/44 passed/50 collected, plus a shell import error. The import error is a test/setup failure, not behavior RED; six behavior failures covered four detail late/date/loading cases and two missing list as_of cases. After fixing the import, the shell-only command `pnpm --dir frontend exec vitest run tests/unit/keepAliveShell.spec.ts` genuinely failed3/9 (6 pass) on lost path/query/hash.
- **Subsequent GREEN / final watcher RED:** The detail/list/adapter three-file combination reached GREEN52/52 (31+16+5); two new adapter cases had no independently observed RED. The exact four-file command above then produced1 failure/60 passes of61 for stale query-only fullPath; watching `route.fullPath` fixed it, and the same command finished GREEN61/61 (9+16+31+5). Non-failing route/Suspense warnings were retained.
- **Static-gate timing / limits:** Historical exact `pnpm --dir frontend exec eslint src/stores/tabs.ts src/layouts/AppShell.vue src/modules/people/employees/pages/EmployeeListPage.vue src/modules/people/employees/pages/EmployeeDetailPage.vue src/modules/people/employees/detailApi.ts tests/unit/keepAliveShell.spec.ts tests/unit/EmployeeListPage.spec.ts tests/unit/EmployeeDetailPage.spec.ts tests/unit/employeeTabsContract.spec.ts --max-warnings=0` exited0, and `pnpm --dir frontend typecheck` (vue-tsc -b) exited0, **both before the final one-line route.fullPath watcher change**. The worker did not rerun them after that last edit; later root global checks retain their later provenance and are not backdated. A separately recovered independent reviewer read all nine final actual targets including the AppShell watcher and APPROVED. That reviewer reran the exact four-file Vitest command above →61/61, the same nine-target ESLint command with `--max-warnings=0` →PASS, `pnpm --dir frontend exec vue-tsc --project tsconfig.app.json --noEmit --incremental false && pnpm --dir frontend exec vue-tsc --project tsconfig.node.json --noEmit --incremental false` →PASS, and a scoped nine-target `git diff --check` →PASS. This separate final-source reviewer execution resolves the last-watcher static-check gap without converting its noEmit checks into a historical worker vue-tsc -b rerun. Reviewer did not rerun RED, full/backend, or live checks; no recorder tests/gates/browser rerun.

### Step 7 Completed

- **Modified:** `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue`; `frontend/src/shared/ui/pickers/EmployeePicker.vue`; `frontend/src/shared/ui/pickers/lookups.ts`; `frontend/tests/unit/ContractWorkspace.spec.ts`; `frontend/tests/unit/objectPickers.spec.ts`.
- **Changes / Reason:** Business-date default, context/selection hydration, stale/denied handling and fresh authorized-list precedence fix date and selected-label loss.
- **Verification:** Exact command throughout: `pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/objectPickers.spec.ts`. Baseline45/45; first RED45 pass/5 fail of50; expanded RED47 pass/12 fail of59 (date and missing hydration calls); initial GREEN59/59; follow-up RED59 pass/1 fail of60 (`UNKNOWN` cached label overriding a fresh authorized row); final GREEN60/60. Scoped ESLint, `pnpm --dir frontend typecheck`, CR-aware diff exit0. `step7-reviewer` independently ran60/60 plus `pnpm typecheck && pnpm lint` and APPROVED. Existing String/Number Vue stub warnings; no BUG0093 live browser or backend acceptance.

### Step 8 Completed

- **Modified:** `frontend/src/modules/talent/performance/pages/PerformanceCycleDetailPage.vue`; `frontend/src/views/LoginView.vue`; `frontend/tests/unit/PerformanceSnapshotWorkspace.spec.ts`; `frontend/tests/unit/PerformanceWorkspace.spec.ts`; `frontend/tests/unit/LoginView.spec.ts`.
- **Changes / Reason:** Results use reviewId, reviews retain row.id; Login uses real explicit password visibility buttons with focus/value/keyboard protection; PA-001 strict normalizer retained.
- **Verification:** Exact command `pnpm --dir frontend exec vitest run tests/unit/PerformanceSnapshotWorkspace.spec.ts tests/unit/PerformanceWorkspace.spec.ts tests/unit/LoginView.spec.ts`: RED43 pass/3 fail of46 (two password-button failures and appeal `/reviews/undefined` instead of `/reviews/31`); final GREEN46/46 (7+25+14). Missing/null review_id cases already produced contract errors/no table/zero POST during RED and stayed green; no API normalizer edit. Scoped ESLint and `pnpm --dir frontend exec vue-tsc -b` exit0. `step8-reviewer2` independently ran46/46, ESLint and root typecheck, confirmed performance/api.ts no diff, APPROVED. Not live browser/backend closure.

### Step 9 Completed

- **Modified:** `frontend/src/modules/people/contracts/api.ts`; `frontend/src/modules/people/contracts/components/ContractVersionList.vue`; `frontend/tests/unit/ContractWorkspace.spec.ts`; `docs/openapi/openapi.yaml`; `frontend/src/generated/api.ts`.
- **Changes / Reason:** Display snapshot chooses valid nested after else flat raw snapshot without per-field recovery or history writes; five Lifecycle change labels and PA-002 pending-effective display are preserved.
- **Verification:** Exact `pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts`: RED11 fail/16 pass of27 (displaySnapshot/labels/pending-effective gaps) → GREEN27/27. Combined ContractWorkspace+objectPickers75/75. `pnpm typecheck && pnpm lint`, `node deploy/scripts/openapi-lint.mjs && pnpm openapi:validate`, `pnpm openapi:check`, pinned `pnpm openapi:generate` exit0. Lint350 paths/449 operations; Redocly17 warnings exit0. Generated diff only enum union. `step9-reviewer` independently ran27/27 and typecheck/lint/OpenAPI/CR-aware diff, APPROVED. No real browser/backend/full gate closure.

### Step 10 Completed

- **Modified:** `backend/app/Modules/People/Http/Controllers/EmployeeDocumentController.php`; `backend/app/Modules/People/Services/DocumentService.php`; `backend/tests/Feature/People/EmployeeDocumentTest.php`.
- **Changes / Reason:** Stored metadata supplies MIME/original filename; safe disposition filtering and original bytes retain existing authorization/signature scope.
- **Verification:** Supplied evidence: baseline21 tests/124 assertions; tests-first RED24 tests/2 intended failures (metadata MIME and missing metadata404); GREEN24/146; Pint/diff and root syntax/diff reported PASS. Exact executed command strings were not in recovered review record: **PENDING**. `step10-reviewer` independently inspected the actual three-file diff/metadata contracts/byte assertions and APPROVED, but explicitly did not rerun gates. No real HTTP/browser/full gate certified.

### Step 11 Completed

- **Modified:** `frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`; `frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue`; `frontend/tests/unit/ContractWorkspace.spec.ts`; `frontend/tests/unit/movementDetail.spec.ts`; `frontend/tests/unit/MovementWorkspace.spec.ts`.
- **Changes / Reason:** Contract create and movement approve require capability plus exact compiled UI operation; PA-004 keeps read gate in negatives, tests direct zero-POST/context denial, and grants exact approve in existing positive fixture.
- **Verification:** Exact focused `pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts tests/unit/movementDetail.spec.ts`: corrected RED1 fail/31 pass of32 → GREEN32/32; earlier2 fail/30 pass had invalid contract setup, not valid contract RED. PA-004 expanded command appending `tests/unit/MovementWorkspace.spec.ts`: RED1 fail/53 pass of54 (existing positive fixture lacked approve UI grant) → GREEN54/54. Scoped ESLint, `pnpm --dir frontend run typecheck`, CR-aware diff exit0; original endings retained. `step11-reviewer` independently reviewed final actual five-file scope and APPROVED; execution results were implementer/root records, not reviewer reruns.

### Step 12 Completed

- **Modified:** `backend/app/Modules/Workflow/Domain/AssignedApprovalNode.php`; `backend/app/Modules/Workflow/Services/CaseService.php`; `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php`; `backend/tests/Feature/Workflow/V27RoleAssigneeTest.php`; `backend/tests/Feature/Workflow/DecisionAssignmentNegativesTest.php`.
- **Changes / Reason:** PA-003 exact role/template/node intersection, enabled candidates, and requester exclusion prevent unrelated/disabled/sole-requester candidates without changing SoD/evaluator/grants.
- **Verification:** Exact `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Workflow/V27RoleAssigneeTest.php tests/Feature/Workflow/DecisionAssignmentNegativesTest.php)`: RED32 tests/162 assertions/3 failures (missing lifecycle match; expected[1,2] got[1,2,3,4]; sole-requester submit succeeded) → GREEN32/174, post-Pint32/174. Scoped PHPStan/diff passed; Pint fixed target test only; arch scanned913 files/7 nonblocking warnings/Module boundaries OK. `capability:audit` and full backend/gate/contract/live closure not run in implementer record. Historical final reviewer confirmed independent actual-source APPROVED, no findings: read `/tmp/factoryhr-step12-final.diff`, complete AssignedApprovalNode/IamAssigneeDirectory/CaseService lines1–430, both test diffs with80-line context, and traced `EloquentUserAudienceDirectory::activeRoleBindings`, `AssignedCaseAuthority::candidateIds`, and DecisionService direct/delegation/admin SoD. Review confirmed the exact three Lifecycle ROLE HR_ADMIN matches excluding renewal, current-UTC role intersection, requester filtering, and rollback boundaries. Reviewer ran no tests, Pint/PHPStan/arch/diff gates, edits, or commits; the32/162/3-fail RED,32/174 GREEN, and gate results above remain supplied execution evidence, not independent reviewer reruns.

### Step 13 Completed

- **Modified:** `backend/app/Modules/Organization/Services/PositionService.php`; `backend/app/Modules/Organization/Http/Controllers/PositionController.php`; `backend/tests/Feature/Organization/PositionApiTest.php`.
- **Changes / Reason:** Explicit ACTIVE open; reject immutable code/unknown-only/empty payloads; preserve four mutable fields and avoid unnecessary no-op save/audit.
- **Verification:** Exact `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Organization/PositionApiTest.php)`: RED12 tests/45 assertions/8 failures (empty status, six invalid payloads accepted200, no-op saving events) → intermediate12/53/6 fail → GREEN12/89; post-Pint12/89. Pint/PHPStan PASS. The historical backend-workdir diff-check used root-prefixed paths and is not treated as valid scoped proof; root later executed the valid-path root command `git -c core.whitespace=cr-at-eol diff --check -- backend/app/Modules/Organization/Services/PositionService.php backend/app/Modules/Organization/Http/Controllers/PositionController.php backend/tests/Feature/Organization/PositionApiTest.php` → exit0, empty output. Git’s CRLF-to-LF warning for the controller was non-failing. `step13-reviewer` independently reviewed actual three-file diff and APPROVED; no gate reruns. No Step13 OpenAPI change was needed.

### Step 14 Completed — independent review backfill

- **Modified:** `frontend/src/modules/people/positions/components/PositionRequirementsPanel.vue`; `frontend/src/modules/people/positions/api.ts`; `frontend/tests/unit/positionRequirementsPanel.spec.ts`; `frontend/tests/unit/PositionWorkspace.spec.ts`.
- **Changes / Reason:** Save starts from latest raw snapshot (or empty), overwrites only changed trimmed fields and preserves untouched/unknown object/array/boolean values and explicit clears in append-only versions.
- **Recovered RED/GREEN:** Exact historical `pnpm --dir frontend exec vitest run tests/unit/positionRequirementsPanel.spec.ts tests/unit/PositionWorkspace.spec.ts` →exit1,2 failed/15 passed/17 total (panel2 failed/3 passed; workspace12 passed). `submits a complete latest snapshot while keeping untouched raw values and history` expected a full snapshot including unknown metadata/tags/boolean but received only `{skills: TypeScript}`; `keeps an explicitly cleared row as an empty-string key in the complete snapshot` expected unchanged keys plus cleared qualifications but received only `{qualifications: ''}`. The same command then passed17/17, and again17/17 after EOL cleanup.
- **Gates / diff correction:** Historical `pnpm --dir frontend exec eslint src/modules/people/positions/components/PositionRequirementsPanel.vue src/modules/people/positions/api.ts tests/unit/positionRequirementsPanel.spec.ts tests/unit/PositionWorkspace.spec.ts --max-warnings=0 && pnpm --dir frontend exec vue-tsc -b` →exit0, quiet output. The original `git diff --check` **FAILED** on CR trailing warnings after whole-file churn was corrected; the previous blanket CR-diff PASS claim was inaccurate. Later root CR-aware results, where recorded, retain their later provenance and do not turn this original command into PASS. No additional gate execution is supplied by this historical recovery.
- **Review provenance:** Old `step14-reviewer2` APPROVED was supplied-description-only, not source/gate execution. The later actual-source backfill remains APPROVED (subtitle copy nonblocking); no reviewer gate execution is inferred from that source approval.

### Step 15 Completed — historical RED/GREEN recovered; supplied-diff approval only

- **Modified:** `backend/app/Modules/Organization/Services/OrgUnitService.php`; `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php`.
- **Changes / Reason:** Closure unique construction and pre-write conflict checks protect move/subtree/history invariants; ClosureBuilder reference not modified.
- **Recovered RED/GREEN:** Exact `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Organization/DepartmentMoveImpactTest.php)` →exit1,6 tests/27 assertions/2 failures. Consistent duplicate ancestor insertion hit an uncontrolled composite-PK UniqueConstraint instead of200; conflicting depth likewise threw uncontrolled UniqueConstraint rather than409 `ORG_CLOSURE_CONFLICT`. The same command after the fix/Pint →exit0,GREEN6/33.
- **Recovered gates / limits:** From backend, `../.tools/php/php.exe vendor/bin/pint --dirty --format agent app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` passed; an earlier unbundled attempt exited127 because environment php was missing, not a behavior RED. `../.tools/php/php.exe vendor/bin/phpstan analyse --memory-limit=1G app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0,OK. Root-workdir `git -c core.whitespace=cr-at-eol diff --check -- backend/app/Modules/Organization/Services/OrgUnitService.php backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0,empty. These are recovered historical results, not fresh recorder validation. Separate interval-conflict/subtree-history acceptance is not established by these runs. Historical `step15-reviewer2` APPROVED the supplied diff covering move-candidate preflight, shared-builder dedup/depth/range conflict, and tests, but did not independently read actual source paths or execute commands. Its gate/count discussion was supplied evidence, matching the implementer commands recovered above; this is **supplied-diff review only**, not an independent actual-source approval. At that historical checkpoint no separate actual-source backfill was known; the subsequent actual-source reopening and final-boundary adjudication below supersede any inference of current approval without rewriting the earlier supplied-diff record.

#### Step15 REOPENED — actual-source NEEDS FIXES; PA-007 WAITING

- **Independent actual-source backfill:** `step15-source-backfill` read the two Step15 source/test targets and related existing OrgClosure/AsOfConsistency coverage, then returned **NEEDS FIXES**. Static tracing of nonleaf A→P→C moved under B at T shows move closes paths involving P (including P→C) but appends only P's new ancestry: after T, P→C/B→C are missing while stale A→C remains active. The earlier shorthand “ends P→C” means closes it, not preserves it. Org tree and ORG_SUBTREE consumers rely on this closure. Existing tests move leaves and do not establish the required subtree/history acceptance.
- **Independent final-boundary adjudication:** `final-boundary-review` independently confirmed a **P1 inherited defect**: the HEAD algorithm already has this nonleaf behavior, so it is not attributed as newly introduced by the Step15 diff. It nevertheless prevents current Step15 subtree acceptance. Lines473–476 compare both generated intervals from the same requested output range and cannot detect different source contribution intervals; this is a **P2 policy/acceptance gap**, not a demonstrated runtime failure. Different January/June raw starts alone are not a conflict when clipping produces the same effective interval; Dec15 versus OPEN_END after clipping is the policy gap requiring a user decision.
- **Proposed policy / approval boundary at reopening:** Root's complete §6 PA-007 was **WAITING — NOT APPROVED** at this checkpoint; the subsequent explicit approval/controlled resume appears below. It proposes the original two files only, prospective nonleaf root/descendant closure handling after T, preserved internal paths/T-before history, controlled zero-write refusal for ambiguous future/missing/conflicting facts, and explicit refusal for different clipped contribution ends rather than union/rebuild/guessing. This is a proposal, not adopted behavior or permission for this recorder to implement it. No IAM/scope/grant expansion, data repair, migration, ClosureBuilder change or live write is authorized by the log entry.
- **Evidence / sequencing limits:** Historical6/27/2-fail →6/33 and supplied-diff APPROVED remain unchanged above; neither is a current actual-source approval. The new P1/P2 findings and adjudication are static only: **no fresh runtime RED, new tests, fix or PA-007 gates have been run or claimed**. Root froze Step31 at an atomic safe point and will wait for explicit user policy approval before coding; Step32 and conditional work have not started. Q12 real browser/API/DB/worker validation remains **NOT RUN / BLOCKED**. No exact finding/approval time is invented.

### Step 16 Follow-up Completed — prior approval superseded

- **Modified:** `backend/app/Modules/People/Services/DepartmentMembershipService.php`; `backend/tests/Feature/Organization/DepartmentApiTest.php`; `backend/tests/Feature/Organization/DepartmentWriteTest.php`.
- **Changes / Reason:** Original at/before-start guard prevents SQLite CHECK writes; new actual-source backfill found deleted valid_from filtering plus newest-row ordering may select a future interval and falsely422 a valid current-interval command. Root dispatched an in-scope three-file TDD follow-up; no plan expansion.
- **Verification:** Original exact backend command `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Organization/DepartmentApiTest.php tests/Feature/Organization/DepartmentWriteTest.php`: RED14 tests/49 assertions/2 CHECK failures → intermediate assertion/lookup failures → GREEN14/63, post-Pint14/63. Pint/PHPStan/valid-path diff/LF checks PASS. Old reviewer APPROVED was supplied-description-only, not independent. Later actual-source verdict **NOT APPROVED**, so Step16 was reopened. Follow-up restored `valid_from <= effective_from` plus current-null earliest handling; the same original two-suite command then reported GREEN16 tests/108 assertions, and after the final valid_to/gap strengthening plus Pint it reported GREEN16 tests/118 assertions, exit0 (9.448s). Scoped implementer Pint, PHPStan debug/no-cache, arch (913 files; 7 known nonblocking warnings), and CRLF-aware diff all reported PASS. Independent `step16-reviewer2` then executed the final two-file suite independently: 16 tests/118 assertions PASS; source review APPROVED half-open intervals, before-earliest-only422 fallback, equal-valid_to/gap404, no future mutation, bounded move, and audit/replay zero rejected writes. Exact three-file diff had 274 additions/0 deletions, CRLF0, clean diff. Step16 follow-up is complete; reviewer did not rerun Pint/PHPStan/arch.

### Step 17 Completed

- **Modified:** `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue`; `frontend/tests/unit/employeeProfileRetire.spec.ts`; `frontend/tests/unit/resourceClientPath.spec.ts`.
- **Changes / Reason:** Retire uses original shared resourceDelete with reason/effective_from body and idempotency/CSRF handling; removes local axios helper; preserves PROFILE_ALREADY_RETIRED detail/reload behavior and shared client production code unchanged.
- **Verification:** Original supplied RED6 fail/13 pass → GREEN19/19 (7+12), scoped ESLint/vue-tsc/diff PASS; exact historical command strings **PENDING**. `step17-reviewer` APPROVED actual three-file diff/interceptor/CSRF assertions but did not execute gates. Later root formal typecheck correction is recorded separately below; historical noEmit/typecheck claims are not proof of project-build type safety.

### Step 18 Completed

- **Modified:** `backend/app/Modules/Workflow/Services/DelegationService.php`; `backend/app/Modules/Reporting/Http/Controllers/ReportingController.php`; `backend/tests/Feature/Workflow/DelegationTest.php`; `backend/tests/Feature/Reporting/ReportDefinitionTest.php`.
- **Changes / Reason:** Owning commands write minimal first-write audits atomically, preserving replay/no-op and rollback on recorder failure.
- **Verification:** Exact `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Workflow/DelegationTest.php tests/Feature/Reporting/ReportDefinitionTest.php)`: initial RED13 tests/142 assertions/3 fail; reinforced RED15/147/5 fail, production diff still empty. Intermediate15/186/2 fail was stale test recorder binding, corrected to switch fail flag; final GREEN15/196. Four-target Pint/PHPStan/CR-aware diff PASS; arch913 files/7 nonblocking warnings/Module boundaries OK. Historical independent reviewer confirmed actual-worktree-source/diff APPROVED, no findings, after reading the four targets plus CommandRunner, IdempotencyService, AuditRecorderAdapter, AuditService, RequestContext/RequestId, DelegationController, ReportDefinitionCatalog/models/principal, and plan lines696–724. Review traced replay bypass, nested rollback, request-id DI, revoke locking/first-revoke behavior, IDs, and safe summaries; reviewer ran no tests/Pint/PHPStan/arch/diff gates, only read-only git/search. All execution results above retain supplied implementer provenance. The task-modified ReportDefinitionTest.php224 PHPStan issue was a genuine task blocker at that earlier checkpoint, not an unrelated baseline or literal assertSame1,1 claim; it is no longer an open current blocker after root's later whole-project PHPStan OK recorded under the Step25 type-refinement follow-up and subsequent Step29 scoped verification. Those later results are not backdated to this Step18 review.

### Step 19 Completed

- **Modified:** `backend/app/Modules/Platform/Http/Controllers/NotificationAdminController.php`; `backend/tests/Feature/Platform/NotificationAuditWorkspaceTest.php`.
- **Changes / Reason:** Replace nonexistent scalar validator rule with local validation closure; valid scalar/null accepted, array/object rejected422 before provider/outbox/delivery; idempotency unchanged.
- **Verification:** Exact `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Platform/NotificationAuditWorkspaceTest.php)`: RED7 tests/49 assertions/2 failures, missing validateScalar caused500; final GREEN7/57 and formatted rerun7/57. Scoped PHPStan/diff/arch PASS; arch7 nonblocking warnings. Pint dirty had also formatted other already-dirty task Reporting/Workflow files, not newly attributed files. `step19-reviewer2` APPROVED pasted hunk/invariants, no command execution. No Step19 OpenAPI change; existing Step9 enum retained.

### Step 20 Completed

- **Modified:** `backend/app/Modules/Platform/Imports/Support/ImportTemplateWriter.php`; `backend/app/Modules/Platform/Imports/Support/ImportFileParser.php`; `backend/tests/Feature/Imports/ImportPlatformSecurityTest.php`.
- **Changes / Reason:** CSV dataRows excludes instructions; sparse XLSX reconstructs row-local indexed width and fills holes; current XLSX instruction-sheet behavior unchanged.
- **Verification:** Exact pre-fixture backend command `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Imports/ImportPlatformSecurityTest.php tests/Feature/Imports/CandidateUpdateImportTest.php tests/Feature/Imports/ImportPlatformTest.php`: tests-only RED43 tests/336 assertions/6 fail while both production helper diffs were empty; post-production-patch43/338/4 fail. Those four fixture failures were resolved under approved PA-005: final combined fixture/Step12/Step20 command reported55 tests/477 assertions PASS, as recorded in §6 PA-005; final review approved the three one-line fixture substitutions. Do not characterize the earlier four as pre-existing; no clean baseline run occurred. Root’s focused pre-adjustment reproduction of `test_employee_import_without_compensation_creates_a_pending_case_and_no_account` was 1 test/9 assertions/1 failure (`committed_rows` expected1, got0), with backend `phpunit.xml` setting `APP_ENV=testing`, SQLite `:memory:`; this does not establish Step1 historical DB identity. Scoped Pint5/PHPStan/arch/CR-aware diff PASS; arch7 nonblocking warnings. Actual-source review approved implementation invariants; final fixture combo and PA-005 review are recorded in §6.

### Step 21 Completed — normal-flow source backfill approved

- **Modified:** `frontend/src/shared/ui/ImportWizard.vue`; `frontend/tests/unit/importWizard.spec.ts`.
- **Changes / Reason:** Footer respects invalid preview/submitting/retry state; preview renders labeled field operation intents with safe object/array fallback, preserving hash/clear/commit semantics.
- **Verification:** Exact `pnpm --dir frontend exec vitest run tests/unit/importWizard.spec.ts`: RED19 pass/3 fail of22 (invalid-preview footer, retry footer, absent diff renderer), production diff empty; final GREEN22/22 after scalar cleanup. Scoped ESLint, `pnpm --dir frontend exec vue-tsc --noEmit`, scoped diff exit0. Original reviewer APPROVED was supplied-description-only and explicitly corrected overstatement; root independently reported22/22. Later actual-source backfill APPROVED normal flow; its raw-scalar finding was **RETRACTED** after exact Step21 operation-intent requirement check. Cold recovered READY missing type labels is a separate Step22 follow-up below, not a Step21 policy violation.

### Step 22 Completed — cold READY metadata and stale-action guards

- **Modified:** `frontend/src/shared/ui/ImportWizard.vue`; `frontend/src/modules/platform/pages/SystemAuditPage.vue`; `frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue`; `frontend/tests/unit/importWizard.spec.ts`; `frontend/tests/unit/V25ImportHistoryAndExport.spec.ts`; `frontend/tests/unit/systemAuditImportResume.spec.ts` (Add). `frontend/src/router/registry.ts` was a plan Target but has no net Step22 delta; its current actual diff belongs to Step24.
- **Changes / Reason:** Query/cold/history recovery uses existing job GET and explicit retry; both platform.import.job.manage and people.employee.import required for employee recovery; no automatic commit/successful-row retry or stale retained state. New actual-source backfill found recovered READY can lack type definitions, hiding preview diff; root dispatched ImportWizard.vue+spec in-scope follow-up without sensitive scalar expansion or Plan Adjustment.
- **Verification:** Original final `step22-reviewer3` APPROVED. Root-confirmed query-cleanup RED3 pass/1 fail → isolated4/4, exact33/33; lint/noEmit/diff passed. Exact original commands not yet recovered: **PENDING**. Cold READY initial RED remains authoritative: 30 total / 26 pass / 4 fail (missing type metadata, hidden 403/ordinary metadata errors, incorrect contact-presence flag). A follow-up combined command `pnpm --dir frontend exec vitest run tests/unit/importWizard.spec.ts tests/unit/V25ImportHistoryAndExport.spec.ts tests/unit/systemAuditImportResume.spec.ts` later reported 39/39 with ESLint, formal vue-tsc-b and CR-aware diff PASS after a controlled presence-flags-only test tightening; a temporary mapping check was restored and its 1 fail/29 skipped mutation result is regression-protection evidence, not the original RED. Independent review then found a P2 stale late-result race: old retry job41 can overwrite recovered job42, with analogous commit321/commit-failure353 cases. New in-scope TDD RED in `importWizard.spec.ts` is additional to that original recovery RED: 35 total / 30 pass / 5 fail covering retry stale success/failure, commit stale success/failure, and stale upload validation. The first guard pass reached 34/35 because the retry fixture itself overwrote status/id/display; the retry fixture was subsequently corrected to recovered job42 READY with rows=[]. A further source review found a second stale-action regression: `startOver` during cold READY metadata-deferred recovery increments the sequence but does not reattach `loadTypes`; the old `loadTypes` result is then discarded and `typeState` can remain `loading` forever. This is an additional RED finding in the same two-file scope, not a replacement for the original 30/26/4 recovery RED or the 35/30/5 stale-action RED. Root dispatched the same in-scope ImportWizard/test TDD follow-up without backend semantic expansion. The latest focused RED added `reloads type metadata for the new context after start over invalidates recovery`: the exact Vitest filter failed 1/1 with 35 skipped; deferred `listTypes` plus READY recovery plus `startOver` plus resolved metadata still left import-next-upload and template loading. This remained additional to the authoritative 30/26/4 recovery RED and the 35/30/5 stale-action RED. The minimal `startOver` `loadTypes(newSequence)` fix then produced targeted GREEN1/1. Supplied final focused evidence reports `pnpm --dir frontend exec vitest run tests/unit/importWizard.spec.ts tests/unit/V25ImportHistoryAndExport.spec.ts tests/unit/systemAuditImportResume.spec.ts` → 45/45 (36+5+4), with ESLint, formal vue-tsc-b/typecheck and CR-aware diff PASS. `step22-followup-reviewer` independently APPROVED: retry/commit sequence+job/hash guards cover success/error/finally/recover; upload stale-validate, close/watch/unmount invalidation, and startOver reattachment when types are empty are covered; existingSummary remains flags-only and UI mappings allowlisted. Backend semantics were unchanged. Preserve the original 30/26/4 RED, race 35/30/5 RED, and startOver 1/35-skipped RED as provenance; Step22 is complete. Later root formal three-test typecheck correction remains recorded below.

### Step 23 Completed

- **Modified:** `frontend/src/modules/people/peopleService.ts`; `frontend/tests/unit/V25ImportHistoryAndExport.spec.ts`.
- **Changes / Reason:** Removed importsForEmployees and employee-imports switch; old shared union gets emptyState fallback; shared types/backend unchanged, legacy endpoint fate still Q11-blocked.
- **Verification:** Root-confirmed final `step23-reviewer2` APPROVED; structural RED1 fail/4 pass → GREEN5/5; ESLint/diff PASS. Exact historical command strings **PENDING**. Actual project `vue-tsc -b` exposed TS2366, removed with fallback; it then remained failed at employeeProfileRetire.spec.ts163, resourceClientPath.spec.ts61, systemAuditImportResume.spec.ts83,85. These are task-created test errors, not assumed baseline; later formal correction recorded below.

### Steps 17 / 22 typing correction — root verified

- **Modified:** `frontend/tests/unit/employeeProfileRetire.spec.ts`; `frontend/tests/unit/resourceClientPath.spec.ts`; `frontend/tests/unit/systemAuditImportResume.spec.ts` only, already approved Step17/22 targets.
- **Changes / Reason:** Replace indexed test setter assignment with Object.assign(this,{[name]:value}); use find(...).exists() rather than get(...).exists(), without weakening CSRF/negative assertions.
- **Verification:** Root actual formal RED TS2322×2 + TS2339×2; GREEN `pnpm --dir frontend run typecheck` (`vue-tsc -b`) exit0. Root focused employeeProfileRetire7 + resourceClientPath12 + systemAuditImportResume4 =23/23, scoped ESLint maxwarnings0 and CRLF-aware diff PASS. Exact focused command string not supplied: **PENDING**. `step22-reviewer3` independently read actual three tests and APPROVED unchanged assertion strength, explicitly no gate execution.

### Step 24 Completed

- **Modified:** `backend/routes/api.php`; `docs/openapi/openapi.yaml`; `frontend/src/router/registry.ts`; `backend/tests/Feature/Talent/CandidateApplicationTest.php`; `backend/tests/Authorization/endpoint_matrix.php`; `frontend/tests/unit/recruitmentApplications.spec.ts`; `frontend/tests/unit/recruitmentCandidateDetailTabs.spec.ts`; `frontend/src/generated/api.ts`; `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`; `docs/generated/registered-resources.json`; `docs/implementation/v27/resource-contract.json`.
- **Changes / Reason:** Register existing applications GET with candidate.read/visibility checks; remove test-only route/authorizer disguise; generate exact required API ownership and OpenAPI types so three candidate panels can load.
- **Verification:** Exact backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Talent/CandidateApplicationTest.php`: RED7 tests/32 assertions/4 fail, all GET405 → GREEN7/40. Exact frontend `pnpm --dir frontend exec vitest run tests/unit/recruitmentApplications.spec.ts tests/unit/recruitmentCandidateDetailTabs.spec.ts`: registryRED1 fail/12 pass → final14/14. Root focused backend22 tests/4836 assertions and implementer combined CandidateApplication+OpenApiSchemaContract+V27RegisteredResourceContract+PagePermissionCoverage35/6301 passed. PAGE_OWNER_UNKNOWN required official `node scripts/generate_action_manifest.mjs`; no middleware alias remains. Resource JSON/PHP/contract only applications GET+digest; official `pnpm --dir frontend openapi:generate` adds GET/listCandidateApplications plus Step9 CREATION/ACTIVATION enum propagation. Official OpenAPI check/lint/actions/capability/arch PASS, arch7 nonblocking warnings, Redocly17 warnings exit0, Pint/scoped frontend ESLint/noEmit/diff PASS. `step24-reviewer` final APPROVED; initial duplicate-parameter finding explicitly **RETRACTED** after OAS inheritance check, no source correction required. ReportDefinitionTest.php224 was a task-modification PHPStan blocker at that checkpoint, not an unrelated baseline. It is no longer an open current blocker after the later root whole-project PHPStan OK recorded in the Step25 type-refinement follow-up and subsequent Step29 scoped verification; those later results are not presented as Step24 execution.

### Step 25 Completed

- **Modified:** `backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php`; `frontend/src/modules/talent/recruiting/api.ts`; `frontend/src/modules/talent/recruiting/components/RequisitionReportsPanel.vue`; `frontend/tests/unit/RecruitmentWorkspace.spec.ts`; `backend/tests/Feature/Talent/RequisitionCreateResponseTest.php` (Add).
- **Changes / Reason:** Canonical requisition response, approval-status labels, recruitment-funnel report link, and focused response/UI tests are implemented within the Step 25 target. No production permission, scope, or state-machine expansion was reported.
- **Verification:** Independent Step25 source review APPROVED with no finding. Frontend workdir `pnpm exec vitest run tests/unit/RecruitmentWorkspace.spec.ts` first had RED19 pass/1 fail (the missing approved-status filter label), then the minimal fix yielded GREEN20/20; CRLF-aware scoped diff passed with no EOL churn. Focused backend result reported 1 test/33 assertions PASS; exact command string is **PENDING**. OpenAPI validate/check (17 warnings), syntax and CRLF-aware diff were reported PASS. The wider 22-test run was 21/22 with 1 failure in the sole-requester ROLE fixture before PA-005; after the approved fixture change it is reported GREEN. Final combo from backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --do-not-cache-result tests/Feature/Talent/RequisitionCreateResponseTest.php tests/Feature/Talent/RecruitmentWorkspaceTest.php tests/Contract/OpenApiSchemaContractTest.php` → exit0, 22 tests/241 assertions; OpenApiSchemaContractTest reports zero success/error/capability violations across450 operations. PA-005’s final fixture combo also reported 55 tests/477 assertions PASS with scoped Pint/PHPStan/diff; `pa005-reviewer` actual-source review APPROVED the three one-line substitutions and preserved requester, no-candidate409, SoD, and replay negatives. Step25 is recorded complete; subsequent Step27 progress is recorded in its own execution entry.

#### Step 25 test type refinement — verified

- Root first observed whole-project PHPStan FAIL with 2 template-inference errors (`TKey` / `TValue`) at `collect(mixed)` in the task-created `backend/tests/Feature/Talent/RequisitionCreateResponseTest.php` line59. In that already-approved test file only, root added `assertIsArray($listed)` to establish the list structure before collection; canonical-response consistency assertions were not weakened. This is a test type refinement, not new production behavior or a new business TDD RED.
- After the structural assertion, root reran `RequisitionCreateResponseTest` → GREEN1 test/34 assertions; scoped Pint on that one file PASS. From backend, whole-project `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress --error-format=table` → exit0, OK. This records the supplied diagnostic FAIL→fix→PASS chronology; it does not imply a full test-suite rerun.

### Step 26 Completed — follow-up independently approved

- **Modified:** `backend/app/Modules/Time/Services/TravelService.php`; `backend/tests/Feature/Time/TravelProjectionQueueTest.php` (Add); `frontend/src/modules/time/travel/components/TravelRequestsPanel.vue`; `frontend/src/modules/time/travel/components/TravelApprovalPanel.vue`; `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue`; `frontend/tests/unit/TravelWorkspace.spec.ts`; `frontend/tests/unit/OvertimeTravelWorkspace.spec.ts`.
- **Changes / Reason:** Travel list/detail consumers use the shared fact projection/link; the approval queue includes APPROVED requests with pending changes without widening scope; approval feedback and drawer labels use the actual mode/response; active-link selection is bounded to the active AttendanceLink rather than an unfiltered `first()`.
- **Verification:** Initial genuine backend RED after correcting the invalid table assertion was 1 failure/0 errors: queue size 0 versus expected 1 while non-handler denial and authorized handler apply passed. Initial frontend RED was 7 failures/23 passes; the corrected first-pass frontend suite was 30/30. The final follow-up supplied frontend focused suite is 31/31 PASS and backend `TravelProjectionQueueTest` is 2 tests/27 assertions PASS. Scoped PHPStan, ESLint, formal `vue-tsc -b`, `arch:test` boundaries, Pint, focused reruns, all seven CR-aware diff checks, and EOL restoration reported PASS; arch retains 7 known dynamic-table warnings. `step26-reviewer` first returned NOT APPROVED (P2) for the hard-coded request/change feedback, then the independent follow-up re-review APPROVED with no findings: Drawer emits `TravelRequest` for request mode and `{changeId,...}` for change mode; panel branches on `'changeId' in result`, then closes, clears, and reloads. Reviewer verified queue grouping for PENDING or APPROVED+pending, managed/scope/explicit filters, batched facts preserving top-level case, real workflow coverage, detail stale failure, and dynamic labels. No full `gate:all` or real browser closure was run; Step 26 is complete. Subsequent Step27 completion and its verification provenance are recorded in its own entry below.

### Step 27 Completed — source and null-viewer micro re-review APPROVED

- **Modified:** `backend/app/Modules/Workflow/Contracts/WorkflowCaseGateway.php`; `backend/app/Modules/Workflow/Services/WorkflowCaseGatewayService.php`; `backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php`; `backend/app/Modules/Lifecycle/Services/LifecycleCaseListService.php`; `backend/tests/Feature/Lifecycle/LifecycleCaseListTest.php`; `backend/tests/Feature/Workflow/CaseProjectionNamesTest.php`; `backend/tests/Feature/Workflow/WorkflowCaseGatewayViewerTest.php` (Add).
- **Changes / Reason:** Gateway resolution accepts the IAM `Principal` and delegates to the common `CaseQueryService::caseData`; Lifecycle list/detail forwards the real viewer. The initial `PrincipalAuthorityReader` authority lookup used the case `business_date`; the independently approved P2 fix below instead uses Clock/current UTC, consistent with existing Workflow authorization. `null` viewer or missing authority returns `null`, and requester/admin synthetic principals are no longer used. Existing Workflow `Domain/CaseService/DelegationService` diffs belong to Steps 12/18 and were not changed or attributed to Step 27.
- **Verification:** Initial valid RED: `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Workflow/WorkflowCaseGatewayViewerTest.php)` on the prior implementation → 2 tests/21 assertions/1 failure (`assigned is_mine` true). A backslash-path attempt exited 127; an early combined contract run failed with PHP signature fatal exit 2; neither counts as RED. After adding the test-local admin authority grant for user99, the Step27 focused suite (LifecycleCaseListTest, CaseProjectionNamesTest, WorkflowCaseGatewayViewerTest with `--colors=never`) passed 13 tests/137 assertions.

#### Step 27 Clock/current-UTC date follow-up — completed

- The implementer had already added Clock injection/service logic and `test_projection_reads_viewer_authority_as_of_the_current_utc_date`, but had not run it RED. Their declared initial GREEN1/4 is **invalid TDD provenance**.
- Root temporarily restored only the service helper to old `case.business_date` behavior and ran `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Workflow/WorkflowCaseGatewayViewerTest.php --filter test_projection_reads_viewer_authority_as_of_the_current_utc_date` from backend → genuine RED1 test/4 assertions: expected current UTC `2026-12-12`, actual case date `2026-11-23`. Root restored the Clock/current-UTC implementation; same focused test → GREEN1/4.
- Then Step27 suite → GREEN14/141; `AuthorizationTest.php` + `DecisionAssignmentNegativesTest.php` → GREEN20/160. Scoped Pint on seven PHP targets, scoped PHPStan on seven targets (`[OK] no errors`), `arch:test` (913 files; module boundaries OK; 7 existing nonblocking dynamic-table warnings), and scoped `git diff --check` all PASS. No full `gate:all` or browser/Q12 closure is claimed.
- Independent reviewer final verdict for the Clock/current-UTC P2 fix is **APPROVED**. A low/P3 test gap was addressed by adding an explicit null-viewer assertion; the focused Step27 suite was rerun → GREEN14/145, and scoped Pint/PHPStan/diff are clean. Authorization + DecisionAssignment negative suites remain verified at the earlier GREEN20/160 (before the null assertion; their files are unaffected), and the prior arch:test boundary OK result with 7 existing nonblocking warnings is retained; the full earlier gate suite is not claimed as rerun.
- Independent final reviewer source-behavior verdict is **APPROVED**, and the focused micro re-review of the added P3 null-viewer assertion is also **APPROVED**. Latest focused suite14/145 and scoped Pint/PHPStan/diff are GREEN as recorded above; authorization negatives20/160 and architecture boundary OK with7 existing nonblocking warnings are earlier verified results, not a newly rerun full gate suite. Exact seven-file scope is unchanged. Step27 is complete; subsequent Step28 completion is recorded in its own entry below. No full gate:all, real-browser, or Q12 closure is claimed.

### Step 28 Completed — finite whitelist P2 fix independently APPROVED

- **Modified (actual net diff):** `backend/app/Modules/Workflow/Services/EffectExecutor.php`; `backend/tests/Feature/Workflow/ApprovedNotEffectiveTest.php`. This §7 correction does not change §4 inventory or expand the approved target scope.
- **Exercised-only (no net diff):** `backend/tests/Feature/Workflow/EffectIdempotencyTest.php`; `backend/tests/Feature/Workflow/ScheduledEffectTest.php`. These two tests were exercised by the target suite, not modified in the current net diff.
- **Changes / Reason:** Failure normalization retains only three explicit reasons (`EMPLOYMENT_NOT_IN_PROBATION`, `MANAGER_NOT_ACTIVE`, `PROBATION_MAX_EXCEEDED`) and exact approved field-message pairs in the existing `failure_reason`; a syntax-only reason/field check was insufficient and was corrected in the P2 follow-up. Approved pairs are `effective_date` → `Probation confirmation must be after the hire date.` or `Probation confirmation exceeds the configured maximum.`, and `manager_assignment_id` → `The frozen manager assignment must remain a valid manager assignment on the assignment effective date.` Unknown values use the safe fallback; no full exception details, free payload, or new response fields are introduced.
- **RED / GREEN:** Against the prior syntax-only production implementation, syntactically valid but unapproved reason/field regressions genuinely failed: 2 tests/8 assertions. After the finite whitelist fix those tests passed. Root's final target-suite rerun was GREEN21 tests/182 assertions; `OnboardingEffectTest` was GREEN7/95. These are supplied execution results, not test reruns by this recorder; no unavailable exact command or additional failure count is invented.
- **Gates / Review:** Final independent re-review **APPROVED**, confirming the explicit three reasons and exact field-message whitelist pairs; the P2 finding is fixed. Root supplied `Pint --test` on four files PASS, scoped PHPStan OK, architecture module boundaries OK with7 existing nonblocking dynamic-table warnings, and scoped diff-check clean. Step28 implementation/review is complete; no full gate:all, browser, or Q12 closure is claimed.
- **Remaining real integration evidence:** Real Lifecycle probation same-date/≤hire-date rejection, >180-day rejection, and valid-date APPLIED scenarios are all **NOT RUN**. Focused tests and OnboardingEffectTest do not substitute for these real Lifecycle scenarios. Subsequent Step29 completion is recorded below and does not change these NOT RUN Lifecycle scenarios.

### Pre-final product audit snapshot — captured before Step29 closure

- Root reported six product audits PASS at this intermediate checkpoint: `node scripts/audit_ui_business_permission_manifest.mjs` → 124 rows; `page_components` → 38; `page_model` → PASS; `ui_primitives` → 219; `user_copy` → PASS; `frontend_modules` → 220. The latter five are retained as the supplied audit labels; unavailable exact commands or counts are not invented.
- These were captured while Step29 was incomplete: **not Step32 final gates** and not, by themselves, Step29 closure evidence. No full test suite, real-browser closed loop, or Q12 validation was run at this checkpoint; no such PASS is claimed. The recorder did not rerun these checks.

### Step 29 Completed — final actual-source approval after reopened download races

- **Modified (11 actual net-diff files):** `backend/app/Modules/Reporting/Services/ReportService.php`; `backend/tests/Feature/Reporting/ExportScopeTest.php`; `backend/tests/Feature/Reporting/ReportDefinitionTest.php`; `backend/tests/Feature/Reporting/ReportFieldProjectionTest.php`; `frontend/src/api/resourceClient.ts`; `frontend/src/modules/reporting/api.ts`; `frontend/src/modules/reporting/components/ExportPanel.vue`; `frontend/tests/unit/ReportingWorkspace.spec.ts`; `frontend/tests/unit/resourceClientPath.spec.ts`; canonical `docs/openapi/openapi.yaml`; generated `frontend/src/generated/api.ts`. Shared-file diffs also contain earlier-step work; only Step29 deltas are attributed here. The existing `ReportingController.php` diff belongs to Step18, not Step29. No §4 inventory edit is made by this entry.
- **Exercised-only:** `frontend/tests/unit/reportWorkspace.spec.ts` is unchanged/no net diff and was exercised for compatibility. `backend/tests/Contract/OpenApiSchemaContractTest.php` was included in the combined verification command, not modified for Step29.
- **Changes / Reason:** Export owner history is recovered under read/owner gates, with version/history guards; successful download and quota denial reread server-owned job state/count rather than locally incrementing quota. Binary JSON errors are bounded and use existing error translation with safe fallback; successful bytes and global URL semantics are preserved. Report run responses supply projected `rows` and real `subtitle`, preserving compatible `items`, metadata, query/field algorithms, and existing authorization. Canonical OpenAPI and generated types match report shape and actual download errors. The final implementation separates panel/context epochs from authority epochs so same-owner report switches preserve the completed file without stale UI mutation; owner/logout/auth/revocation/ABA/unmount changes still suppress bytes, and create/download operations are serialized.

#### Step29 initial RED/GREEN and first download-race review

- Supplied original component RED was recorded as `7/8`, then GREEN8/8; Blob handling had one genuine RED before GREEN18/18; backend RED had4 failures of19 tests before GREEN19 tests/422 assertions. Earlier transient failures and compatibility results remain part of the history; unavailable early exact filters or a more detailed component RED breakdown are not invented.
- Root first captured a one-test download race RED; an initial generation-based fix yielded GREEN. Independent review then found P2: submitting the same report during a pending download could discard successful bytes after server quota was consumed. A revised regression genuinely failed (1 test); the minimal button-disabled plus handler/function `downloading` guard fixed it, with focused GREEN1 and version/history guards retained. The initial generation-fix GREEN was not sufficient acceptance of this P2.
- Root frontend workdir `pnpm exec vitest run tests/unit/ReportingWorkspace.spec.ts tests/unit/reportWorkspace.spec.ts tests/unit/resourceClientPath.spec.ts` reached GREEN54/54 (32+4+18), supplied at `2026-12-13T03:47+08:00`; typecheck and scoped ESLint exited0. `step29-final-review` initially returned APPROVED after the same-report submit fix, but that approval was subsequently **WITHDRAWN** when the report-switch P2 below was found. Step29 was reopened rather than closed on that premature approval.

#### Step29 reopened — report-switch bytes, authority epoch, then unmount hole

- Review found that switching reports still caused `contextVersion` to discard successful CSV bytes after quota consumption. Root added same-owner report-switch byte preservation/new-job UI-isolation tests plus owner/auth suppression compatibility coverage. The focused5 tests produced genuine RED1 with4 existing compatibility passes. Separating authority and panel/context epochs yielded GREEN5; the exact three-file suite then reached GREEN59/59 (37+4 unchanged+18 Blob), supplied at `2026-12-13T03:55+08:00` and freshly at `03:57+08:00`. A transient typecheck error in the nullable test `authVersion` was fixed before fresh typecheck/ESLint/HTTP-build PASS; it is not characterized as a new business RED. Final review was still pending at that stage.
- Independent review then found a further authority hole: a component-owned watcher stops after unmount, so a later owner change could let pending bytes escape. New unmount-owner and ABA regressions produced genuine RED1 failure with the ABA compatibility test passing (2 tests), supplied at `2026-12-13T03:58+08:00`. The minimal `onBeforeUnmount` authority-version increment was added. Root's final focused unmount+ABA tests were GREEN2/2; no intermediate59/59 or approval is promoted to final closure before this fix.

#### Step29 final verification and independent approval

- **Frontend:** Root reran the exact frontend-workdir command `pnpm exec vitest run tests/unit/ReportingWorkspace.spec.ts tests/unit/reportWorkspace.spec.ts tests/unit/resourceClientPath.spec.ts` → GREEN61/61 (39+4+18), supplied at `2026-12-13T03:59+08:00`. Final typecheck, scoped ESLint, HTTP-mode build, and scoped `git diff --check` exited0/clean. These are root-supplied results; the recorder did not rerun them.
- **Backend / contract:** Earlier root backend-workdir `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Reporting/ExportScopeTest.php tests/Feature/Reporting/ReportDefinitionTest.php tests/Feature/Reporting/ReportFieldProjectionTest.php` → GREEN19/422. The same command with `tests/Contract/OpenApiSchemaContractTest.php` appended → GREEN28/516. These earlier results remain applicable to unchanged backend/contract work; no rerun after every frontend race fix is claimed.
- **Earlier scoped gates / OpenAPI:** Root supplied Pint `--test` on the four Step29 PHP files and scoped PHPStan exit0; OpenAPI generate/check/lint (350 paths/450 operations) and validation (17 warnings) exit0; `capability:audit` and `arch:test` exit0, module boundaries OK with7 existing nonblocking dynamic-table warnings. Root confirmed the earlier OpenAPI checks remain valid for current source; they are not reported as freshly rerun at the final frontend checkpoint.
- **Build chronology:** Bare `pnpm run build` failed because `VITE_API_MODE` was missing, correctly enforcing the configuration guard. `VITE_API_MODE=http pnpm run build` then exited0 at the supplied `2026-12-13T03:48+08:00` checkpoint, retaining the >1200 kB chunk-size warning. The HTTP-mode build was subsequently rerun after the race fixes and root reported final exit0 with the chunk warning retained. The initial missing-mode failure is preserved, not hidden or described as a successful product build.
- **Final review:** `step29-final-review` independently reviewed actual source and delivered its closing **APPROVED** verdict at the supplied `2026-12-13T04:00+08:00`, with no remaining findings. It confirmed separate authority/panel epochs, same-owner report-switch file preservation without stale job-state pollution, owner/logout/auth/revocation/ABA/unmount byte suppression, serialized submit/download, retained owner-history/read/version guards, bounded Blob handling/schema agreement, and unchanged exercised-only `reportWorkspace.spec.ts`. This final verdict supersedes the earlier withdrawn approval and reopened/pending states; Step29 implementation/focused verification/source review is complete.
- **Limits:** No full test suite, real/live API/DB/browser closed loop, or Q12 validation was run or claimed. Focused tests, static/build gates, and source approval are not Step32 final real-integration acceptance; real expiry/410 behavior was not validated.

### Step 30 Completed — PA-006 final actual-source APPROVED; P1 history retained

- **Actual changed-file attribution (Step30 including PA-006):** `backend/app/Modules/Payroll/Http/Middleware/ResolveManagementPayslipRun.php` (Add); `backend/app/Modules/Payroll/Services/ManagementPayslipService.php`; `backend/routes/api.php`; `backend/tests/Authorization/endpoint_matrix.php`; `backend/tests/Feature/Payroll/ManagementPayslipTest.php`; `frontend/src/modules/payroll/api.ts`; `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue`; `frontend/tests/unit/managementPayslips.spec.ts`; canonical `docs/openapi/openapi.yaml`; generated `frontend/src/generated/api.ts`. Shared route/contract/generated files also contain earlier-step work; this entry attributes only the Step30 deltas. PA-006's frozen seven-file subset is service/test, frontend api/panel/test, canonical/generated; no additional file was authorized by PA-006. `frontend/tests/unit/PayrollWorkspaceTabs.spec.ts` and the two contract suites were exercised, not modified for Step30.
- **Baseline / hold provenance:** Root supplied baseline backend GREEN5 tests/33 assertions and frontend GREEN15/15 across two files; the frontend agent independently observed the15-test GREEN baseline. Exact baseline commands were not supplied here and are not invented; baseline GREEN is not evidence of the Step30 fix. Step30 agents were held during the reopened Step29 review; root confirmed no prior Step30 production-source writes, then resumed implementation only after the final Step29 approval.
- **Backend genuine runtime RED:** From backend, `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/Payroll/ManagementPayslipTest.php` → exit1,11 tests/69 assertions,6 expected failures/5 passes. This runtime coverage uses production `RequireCapability`, `CapabilityAuthorizer`, `User`, `AuthorityBinding`, and Eloquent membership paths; it is not a test-only authorization substitute. Root subsequently reran, from backend, `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Payroll/ManagementPayslipTest.php` → GREEN12 tests/128 assertions, supplied at `2026-12-13T04:11+08:00`; the original genuine RED is preserved separately from this later GREEN.
- **Canonical contract RED → GREEN:** The focused filter `test_canonical_management_list_contract_requires_run_anchor_and_optional_refinements` genuinely failed (1 test/2 assertions) because the canonical required key was missing. Root corrected the canonical run anchor to required=true with minimum1, supplemented optional refinements/read errors, then reran the same filter → GREEN1 test/13 assertions, supplied at `2026-12-13T04:05+08:00`. A complete exact filter command was not supplied and is not reconstructed as executed. This contract-only GREEN does not establish the runtime parent-anchor fix.
- **Generated-contract checkpoint:** Root supplied `pnpm openapi:generate`, `pnpm openapi:check`, and `node deploy/scripts/openapi-lint.mjs` GREEN (350 paths/450 operations), at `2026-12-13T04:05+08:00`. These are supplied root results, not recorder reruns, and not Step32 final gates.
- **Frontend genuine RED/GREEN chronology:** After the independently observed15/15 baseline, the candidate regression was RED1 failure/15 passes (16 tests): PUBLISHED-only candidates omitted PAID/CLOSED; the fix reached GREEN16/16. Required-run coverage then produced RED3 failures/16 passes before GREEN19/19. The further root two-file run at `2026-12-13T04:11+08:00` genuinely failed on clearing ElSelect (1 failure/21 passes of22): undefined/empty values were not handled like null. The minimal positive-integer `hasRunSelection` guard now protects loads, empty-state behavior, export, and the run link; null/undefined/empty-string clear cases are covered. Final suite23/23 is recorded below, rather than suppressing any intermediate RED.
- **Frontend slice frozen / supplied verification:** Root confirmed frontend freeze at `2026-12-13T04:13+08:00`: actual modified files are only `frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue` and `frontend/tests/unit/managementPayslips.spec.ts`; payroll `api.ts` and `PayrollWorkspaceTabs.spec.ts` are unchanged for this slice. Root freshly reran the two-file suite at `04:14+08:00` → GREEN23/23 (12+11), with typecheck and scoped ESLint exit0. The observed exact frontend-workdir commands are `pnpm exec vitest run tests/unit/managementPayslips.spec.ts tests/unit/PayrollWorkspaceTabs.spec.ts` → GREEN23/23, then `pnpm run typecheck` → exit0, then `pnpm exec eslint src/modules/payroll/components/PayrollPayslipsPanel.vue tests/unit/managementPayslips.spec.ts tests/unit/PayrollWorkspaceTabs.spec.ts --max-warnings=0` → exit0. Root frontend-workdir `VITE_API_MODE=http pnpm run build` at `04:15+08:00` exited0 with the >1200 kB chunk warning retained. This frontend freeze/focused verification is not final approval of the whole Step30.
- **Interim capability / architecture audit:** Root supplied `capability:audit` and `arch:test` exit0 at `2026-12-13T04:13+08:00`:6 public routes and47 existing negative-manifest warnings; architecture scanned914 files, module boundaries OK with7 existing nonblocking dynamic-table warnings. These are interim supplied results, not Step32 final gates.
- **Later root checks / backend freeze (subset evidence):** Root observed backend-workdir `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Payroll/ManagementPayslipTest.php tests/Contract/OpenApiSchemaContractTest.php tests/Contract/V27RegisteredResourceContractTest.php` → GREEN27 tests/4924 assertions. Scoped PHPStan on five files was OK and Pint on five files PASS; their complete five-file gate command lists remain unavailable and are not invented. The exact root-workspace command `pnpm openapi:generate && pnpm openapi:check && node deploy/scripts/openapi-lint.mjs` exited0. Root confirmed backend freeze at `2026-12-13T04:22+08:00`, with the final focused backend suite still GREEN12 tests/128 assertions. Earlier frontend23/23, typecheck/ESLint/HTTP build, capability/architecture results and warnings retain their own checkpoint provenance. These are successful tested/static subsets, **not a PASS for the newly found salary line-field ceiling** or final Step30 approval.
- **Independent source review — NEEDS FIXES (P1):** The corrected parent gate makes detail reachable for a P2-only reader, but detail unconditionally serializes nonempty line `amount_cents` and `rate_scaled`. Root source verification reports `CapabilityAuthorizer` lines77–83 classifying all salary-summary fields as P3, while `ManagementPayslipService` detail lines104–120 still bypass the equivalent line-field ceiling; frontend `requiredInteger` / `directMoneyText` expectations also need to be accounted for in any proposed adjustment. This is a source-confirmed changed-reachability finding, not an independently demonstrated runtime exploit or a new behavior RED. **At that pre-approval checkpoint, no runtime RED for this P1 had been run or supplied.** The earlier GREEN parent-anchor/candidate/contract tests did not prove safe line projection. The historical review verdict was NEEDS FIXES, not APPROVED; the later approved PA-006 runtime/contract/consumer regressions below do not erase that source finding.
- **Historical approval blocker:** Root paused Step30 after the P1 finding, and PA-006 was then **WAITING — NOT APPROVED**; at that checkpoint there was no new P1 runtime RED or fix. This earlier stop/approval-wait state is retained as history, not the current PA-006 status. User subsequently explicitly approved PA-006 as recorded by root in §6; the current authorized work and observed evidence follow below. Neither that approval nor the earlier GREEN subset closes Step30.

#### PA-006 completed follow-up — genuine REDs; frozen root GREEN; final review APPROVED

- **Approval / scope chronology:** User explicitly selected “批准 PA-006（Recommended）”; root updated §6 to APPROVED — IN PROGRESS and dispatched fresh single writer `pa006-implementer` for the exact seven-file runtime/consumer/canonical TDD and affected gates. This was the transition out of approval wait; the final completion evidence follows below. Historical P1/NEEDS FIXES and the pre-approval pause remain recorded above. This §7-only entry does not change §6 approval text, Status, or the rebuilt §4 inventory; root will reconcile those separately after the log update.
- **Genuine preproduction runtime + canonical RED:** Fresh implementer, backend workdir, `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'test_production_p2_only_detail_keeps_nonempty_line_metadata_without_money|test_canonical_management_detail_allows_omitted_line_money_without_weakening_self' tests/Feature/Payroll/ManagementPayslipTest.php` →2 tests/20 assertions/2 failures before production changes. Failures demonstrated leaked rate money in nonempty P2-only detail and the incorrect shared-schema reference for management detail. The expanded full preproduction run had14 tests/212 assertions/4 failures covering P2-only, cross-run, PAID/CLOSED and YAML contract expectations. Supplied logs: `C:/temp/pa006-red-backend-contract.log` and `C:/temp/pa006-red-backend-full.log`. The final implementer report recovered the expanded exact command, from backend: `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Payroll/ManagementPayslipTest.php` →exit1,14/212/4 failures before production changes. Each failing rate assertion terminated its case before amount assertions; final GREEN executes both missing-key checks for every persisted line.
- **Genuine consumer RED:** Fresh implementer, frontend workdir, `pnpm exec vitest run tests/unit/managementPayslips.spec.ts tests/unit/PayrollWorkspaceTabs.spec.ts` →2 failures/31 passes/33 total before the consumer fix. Omitted monetary fields in nonempty P2 lines triggered a rate contract error and drawer error; eight malformed-present-value cases and P3 values already passed. Those existing compatibility passes are not described as new REDs. Supplied log: `C:/temp/pa006-red-frontend.log`. The final report further recovers the same command before normalizer changes →35 tests/31 passes/4 expected failures after adding separate missing-rate/missing-amount cases (`C:/temp/pa006-red-frontend-omissions.log`). After the minimum normalizer-only change with the panel unchanged, the same command still failed1/35 (34 passes): metadata loaded but the direct MoneyText branch lacked the hidden-field message (`C:/temp/pa006-red-frontend-panel.log`). The minimal conditional/hidden-label panel change then produced35/35; frozen post-EOL rerun also produced35/35. P3 integers/explicit zero and eight malformed-present-value cases were compatibility passes before and after, not invented new REDs.
- **Provisional implementer backend / contract GREEN:** Root read `C:/temp/pa006-green-backend-contract.log` and corrected the supplied count to **29 tests/5138 assertions**, an actually observed implementer three-file combination. The read-only contract check reported450 operations/zero violations. This is implementer execution observed in the log, **not an independent root rerun**; the fresh combination's exact command string was not supplied and is not reconstructed from the earlier27/4924 command. Implementation was not yet frozen at this checkpoint; this subset GREEN is not a final field-boundary sign-off or Step30 closure.
- **Frozen source / independent root reruns:** Root confirmed source freeze after restoring payroll `api.ts` to its HEAD LF-only EOL convention. From backend, root freshly ran `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Payroll/ManagementPayslipTest.php tests/Contract/OpenApiSchemaContractTest.php tests/Contract/V27RegisteredResourceContractTest.php` →exit0,29 tests/5138 assertions,450 operations/zero violations. From frontend, root freshly ran `pnpm exec vitest run tests/unit/managementPayslips.spec.ts tests/unit/PayrollWorkspaceTabs.spec.ts` →exit0,35/35 (24+11). These are later independent root executions on frozen source, distinct from the earlier implementer-only provisional29/5138 log; they are not a final static-review verdict, full suite, or live/Q12 acceptance.
- **Final report / evidence sources:** `C:/temp/pa006-report.md` supplies the final exact implementer commands, log paths, seven frozen hashes, source/contract invariants and limitations. Root separately verified all seven final hashes and supplied the independent frozen reruns above. The implementer report's verification is not itself source-review approval; `pa006-final-review` supplies the independent actual-source verdict recorded below.
- **Final implementation / invariants:** Management detail resolves the existing per-payslip `FieldSet` once and passes the SAME instance to summary and nonempty lines, using the existing unified gross/P3 money decision for both persisted `rate_scaled` and `amount_cents`. Hidden values are omitted, never replaced by0/null; every line/order/nonmoney metadata remains. Management normalizer uses the existing strict safe-integer guard when present and omits absent camel-case keys; panel shows the existing hidden-field message and preserves explicit zero/P3 values. The management-only schema makes those integers optional, not nullable/defaulted; generated output follows canonical input. Legacy SELF normalizer/schema/envelope remain unchanged. No new evaluator, IAM schema/grant, writer, migration, payroll algorithm or publication/approval state-machine change was introduced; parent/capability/membership/per-run authority and snapshot/line/history immutability remain enforced.
- **Root frozen static checks:** From repository root, `pnpm typecheck && pnpm --dir frontend exec eslint src/modules/payroll/api.ts src/modules/payroll/components/PayrollPayslipsPanel.vue tests/unit/managementPayslips.spec.ts --max-warnings=0` →exit0. From backend, `../.tools/php/php.exe vendor/bin/pint --test app/Modules/Payroll/Services/ManagementPayslipService.php app/Modules/Payroll/Http/Middleware/ResolveManagementPayslipRun.php tests/Feature/Payroll/ManagementPayslipTest.php && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress app/Modules/Payroll/Services/ManagementPayslipService.php app/Modules/Payroll/Http/Middleware/ResolveManagementPayslipRun.php tests/Feature/Payroll/ManagementPayslipTest.php` →exit0,Pint3 PASS/PHPStan3 OK. Root also supplied a CR-aware ten-path diff-check exit0; the exact ten-path command list was not supplied and is not invented. These are root executions after freeze, distinct from implementer's earlier pre-EOL static checks.
- **Root current OpenAPI check:** Repository-root `pnpm openapi:check && node deploy/scripts/openapi-lint.mjs` →exit0,350 paths/450 operations; existing Node DEP0190 warning retained. Root's current check is distinct from the earlier generator/check checkpoints.
- **Implementer final backend / audits:** The final report's post-Pint exact three-file backend command above →exit0,29/5138,450 operations/zero success-schema/error-set/capability violations (`C:/temp/pa006-final-backend-contract.log`). From backend, `../.tools/php/php.exe vendor/bin/pint --format agent app/Modules/Payroll/Services/ManagementPayslipService.php tests/Feature/Payroll/ManagementPayslipTest.php` →passed; `../.tools/php/php.exe -l app/Modules/Payroll/Services/ManagementPayslipService.php`, `../.tools/php/php.exe -l tests/Feature/Payroll/ManagementPayslipTest.php`, and `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress --error-format=table app/Modules/Payroll/Services/ManagementPayslipService.php tests/Feature/Payroll/ManagementPayslipTest.php` all exited0. `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G artisan capability:audit` and the same environment/runner with `artisan arch:test` exited0:6 existing public routes/47 existing negative-manifest warnings;914 module PHP files, module boundaries OK/7 existing nonblocking dynamic-table warnings. These are implementer final report executions, not tests rerun by the static reviewer or recorder.
- **Implementer final frontend / build:** The exact two-file command above →frozen35/35 (24+11). Frontend `pnpm exec eslint src/modules/payroll/api.ts src/modules/payroll/components/PayrollPayslipsPanel.vue tests/unit/managementPayslips.spec.ts --max-warnings=0` and `pnpm typecheck` exited0 before EOL-only normalization, with no semantic changes afterward; root's later frozen static checks are separately recorded. Frozen frontend `VITE_API_MODE=http pnpm run build` exited0,2356 modules/15.93s; index1273.01kB (gzip407.47kB), retaining the >1200kB chunk warning. See `C:/temp/pa006-final-frontend.log`, `C:/temp/pa006-frontend-eslint-typecheck.log`, and `C:/temp/pa006-http-build.log`.
- **Implementer final canonical / diff / SELF:** Repository-root `pnpm openapi:generate`, `pnpm openapi:check`, `node deploy/scripts/openapi-lint.mjs`, and `pnpm openapi:validate` all exited0;350 paths/450 operations/OpenAPI3.1.0,17 retained Redocly warnings, existing DEP0190 warning. Exact `git diff --check -- backend/app/Modules/Payroll/Services/ManagementPayslipService.php backend/tests/Feature/Payroll/ManagementPayslipTest.php frontend/src/modules/payroll/api.ts frontend/src/modules/payroll/components/PayrollPayslipsPanel.vue frontend/tests/unit/managementPayslips.spec.ts docs/openapi/openapi.yaml frontend/src/generated/api.ts` →exit0,no findings. Compared with preadjustment blocks, `PayslipDetail` SHA256 `bb4c8cfb69e7c5d86ed65bcc18759552d49d4757d055bea35c415ef8bac82ef1` and `PayslipDetailEnvelope` SHA256 `40d04f075c3d4c72baca1b613f246a301891f8014da7ccfea56341cb5067165a` remain byte-identical; management regression asserts SELF money remains required and SELF route/envelope unchanged. Seven frozen file hashes and semantic patch are retained in the report/`C:/temp/pa006-final-hashes.txt`/`C:/temp/pa006-reviewed-semantic.patch`.
- **Final independent source verdict / closure:** `pa006-final-review` delivered **APPROVED**, no findings, after independent actual-source review including the narrow gate/authority trace; root received its source paths/line evidence and verified the final frozen hashes. This was source/static review, **not an independent test/gate rerun by that reviewer**. Together with user-approved scope, genuine RED/GREEN, frozen root reruns and affected gate evidence, root authorized final Step30/PA-006 closure. Step30 is complete; the earlier P1, NEEDS FIXES, approval wait, subset GREEN, and later resolution all remain in chronological order. No independent wall-clock completion timestamp is invented.
- **Limits / next step:** PHP runtime evidence uses isolated SQLite in-memory tests with production routes/authorizers/membership; frontend uses mocked resource transport with the real normalizer/component. **Q12 real browser/API/DB/worker closed loop: NOT RUN / BLOCKED** by existing approval boundaries; no live write was authorized. No whole test suite, full gate:all, deployment, all-module real-data matrix or Step32 final real-integration acceptance is claimed. Existing warning counts remain nonblocking, not silently erased. Root dispatched Step31's fresh single writer in sequential order after closure; that dispatch was not itself an implementation result. The later Step31 canonical evidence and sequencing pause are recorded below. Recorder edited only §7 and ran no source/test changes, tests, gates or generators.

### Step31 Completed for locked scope — seven-file content frozen; out-of-scope P2 registered

- **Baseline / dispatch / stop history:** Root's earlier read-only baseline at `2026-12-13T04:07+08:00` was two contract plus three approved feature suites →42 tests/5023 assertions GREEN; its exact full command was not supplied and is not reconstructed. It is baseline, not implementation acceptance. Root paused Step31 during PA-006; after Step30 final actual-source approval/root gates, a fresh single writer was dispatched for seven exact files. Later root STOPPED work at the next atomic safe point for the Step15 nonleaf reopening/PA-007 policy decision. That historical checkpoint was **NEEDS_CONTEXT / sequencing pause**; no pending Step31 content/format/generation write remained. After PA-007 closure, root explicitly resumed verification-only and completed the locked-scope gates/review recorded below.
- **Actual frozen content / provenance:** At the original pause, `C:/temp/step31-paused-handoff.md` and `C:/temp/step31-paused-hashes.txt` described seven modified owned files: `docs/openapi/openapi.yaml`; `backend/tests/Contract/OpenApiSchemaContractTest.php`; `backend/tests/Contract/V27RegisteredResourceContractTest.php`; `backend/tests/Feature/People/EmploymentContractApiTest.php`; `backend/tests/Feature/Talent/TrainingLifecycleTest.php`; `backend/tests/Feature/Time/Http/TimeEndpointsTest.php`; official generated `frontend/src/generated/api.ts`. Initial owned contents matched `C:/temp/step31-before/{relativepath}` before edits. No controller/service/middleware/helper/IAM/catalog/tooling/runtime change was needed for the six locked contract gaps; unrelated dirty work was preserved. This records actual Step31 deltas, not exclusive ownership of shared canonical/generated files.
- **Exact command convention:** All six sequences below are implementer executions from backend with prefix `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never`, followed by the listed suffix. Each invocation used `2>&1 | tee /c/temp/step31-<gap>-<phase>.log; exit ${PIPESTATUS[0]}`; counts include setup assertions. Each gap's canonical RED preceded that gap's YAML change, then a pre-YAML real registered-route HTTP baseline was already GREEN, then minimal YAML-only correction and paired GREEN followed before the next gap. These are **canonical contract REDs, not runtime REDs**. Time route fixtures use `TimeTestAuthorizer`/fake domain ports, not real IAM integration or a mocked full HTTP response.

| Gap / observed missing canonical fact | RED suffix → observed result | Pre-YAML runtime baseline suffix → GREEN | Paired GREEN suffix → result |
|---|---|---|---|
| A create-contract optional reason; missing reason property | `tests/Contract/OpenApiSchemaContractTest.php --filter=test_create_contract_documents_optional_nullable_bounded_reason` →exit1,1 test/4 assertions/1 failure | `tests/Feature/People/EmploymentContractApiTest.php --filter='test_create_contract_'` →2/39 | `tests/Contract/OpenApiSchemaContractTest.php tests/Feature/People/EmploymentContractApiTest.php --filter='test_create_contract_'` →3/46 |
| B performance-cycle required JSON; missing requestBody | `tests/Contract/OpenApiSchemaContractTest.php --filter=test_performance_cycle_documents_required_json_name_and_strict_date_range` →exit1,1/2/1 failure | `tests/Feature/Talent/TrainingLifecycleTest.php --filter='test_performance_cycle_'` →2/50 | `tests/Contract/OpenApiSchemaContractTest.php tests/Feature/Talent/TrainingLifecycleTest.php --filter='test_performance_cycle_'` →3/62 |
| C on-behalf first201/replay200; missing201 | `tests/Contract/OpenApiSchemaContractTest.php --filter=test_on_behalf_documents_created_and_same_body_replay_with_typed_subject_and_actor` →exit1,1/2/1 failure | `tests/Feature/Time/Http/TimeEndpointsTest.php --filter=test_on_behalf_first_write_is_201_and_same_key_replays_the_exact_body_as_200` →1/30 | `tests/Contract/OpenApiSchemaContractTest.php tests/Feature/Time/Http/TimeEndpointsTest.php --filter='test_on_behalf_'` →2/56 |
| D leave-revoke required reason; required[] differs from[reason] | `tests/Contract/OpenApiSchemaContractTest.php --filter=test_leave_revoke_documents_required_bounded_string_reason` →exit1,1/4/1 failure | `tests/Feature/Time/Http/TimeEndpointsTest.php --filter=test_leave_revoke_validates_required_reason_before_looking_up_the_projection` →1/33 | `tests/Contract/OpenApiSchemaContractTest.php tests/Feature/Time/Http/TimeEndpointsTest.php --filter='test_leave_revoke_'` →2/40 |
| E ledger explicit management subject; missing employment_id query | `tests/Contract/OpenApiSchemaContractTest.php --filter=test_leave_ledger_documents_explicit_management_subject_without_requiring_it_for_self` →exit1,1/2/1 failure | `tests/Feature/Time/Http/TimeEndpointsTest.php --filter='test_leave_ledger_(requires\|self)'` →2/19 | `tests/Contract/OpenApiSchemaContractTest.php tests/Feature/Time/Http/TimeEndpointsTest.php --filter='test_leave_ledger_(documents\|requires\|self)'` →3/29 |
| F overtime company-policy list; missing as_of query | `tests/Contract/OpenApiSchemaContractTest.php --filter=test_overtime_policy_documents_nullable_as_of_and_typed_company_versions_without_defaults` →exit1,1/2/1 failure | `tests/Feature/Time/Http/TimeEndpointsTest.php --filter='test_overtime_policy_'` →2/39 | `tests/Contract/OpenApiSchemaContractTest.php tests/Feature/Time/Http/TimeEndpointsTest.php --filter='test_overtime_policy_'` →3/75 |

- **A–F observed boundaries:** A accepts omitted/null/3/500 reason and persists exact initial Lifecycle reason;2/501→422 without contract/version writes. B accepts120-char name/strict valid dates and persists ACTIVE cycle; missing/equal/reversed/impossible/invalid dates or121 chars→422/no invalid writes. C real registered route gives201 CREATED then200 with Idempotency-Replayed:true and byte-identical body including replayed:false; exact12 keys, actor10 vs subject2, single projection/reserve/no actor projection. D missing/null/nonstring/2/501→422 before lookup;3/500 reaches genuine409 LEAVE_REQUEST_NOT_FOUND for numeric nonexistent case/no writes—this is not proof of a successful real revoke. E managed actor10/employment1 reads explicit subject2 balance960, not own480; omitted→422 SUBJECT_REQUIRED, out-of-scope→404; SELF omitted retains480/explicit other→404. F omitted/empty-as-null date uses frozen company today; no policy means items[]/total0/currentnull, not a fabricated default; exact19-key persisted policy/decimal strings, inclusive validity boundaries/outside currentnull, invalid date422. Logs `C:/temp/step31-{A,B,C,D,E,F}-{red,baseline,green}.log` preserve each separate run; root independently read A RED log, but no root rerun of the six sequences is claimed.
- **Already-aligned locks:** Same backend prefix with `tests/Contract/OpenApiSchemaContractTest.php tests/Contract/V27RegisteredResourceContractTest.php --filter='test_aligned_|test_candidate_detail_retains_'` →6 tests/82 assertions GREEN (`C:/temp/step31-aligned-green.log`), with no canonical alteration for those locks: exact five Lifecycle change_types/nullable reason; requisition input and201 shape; candidate GET pagination/types/read capability; report CSV200/JSON409 and ReportRunResult rows/items/columns/chart/date/integer shape; management payslip required-run/refinements/error split/optional line money versus required SELF/distinct envelopes; V27 candidate-detail exact APIs and GET read versus POST manage index.
- **Scoped format / generation before STOP:** From backend, `../.tools/php/php.exe vendor/bin/pint --format agent tests/Contract/OpenApiSchemaContractTest.php tests/Contract/V27RegisteredResourceContractTest.php tests/Feature/People/EmploymentContractApiTest.php tests/Feature/Talent/TrainingLifecycleTest.php tests/Feature/Time/Http/TimeEndpointsTest.php` →passed, five owned targets only. Repository-root `pnpm openapi:generate` succeeded with official SDK-only generated content reviewed against frozen30; no manual generated edits. `pnpm actions:generate` succeeded:38 pages/208 page actions/49 service actions/49 explicit write gaps/0 owned capability gaps. Seven action artifacts' pre/post SHA256 were **byte-identical**: `docs/generated/page-actions.json`, `frontend/src/generated/pageActions.ts`, `backend/app/Modules/IAM/Authorization/pageActions.generated.php`, `docs/generated/registered-resources.json`, `backend/app/Modules/IAM/Authorization/registeredResources.generated.php`, `docs/implementation/v27/resource-contract.json`, `docs/implementation/v27/action-disposition.csv`. They were generated/exercised, not new Step31 net changes. Existing generator warnings skip system-menus/system-data-scopes/system-field-policies absent from PAGE_REGISTRY; no catalog input was edited. A scoped `git diff --ignore-cr-at-eol --check -- <seven owned files>` was reported clean before pause; complete path expansion was not supplied and is not invented. PHP diffs were additions, not EOL-wide replacement.
- **Tooling warning, not a gate:** Bundled-PHP Composer show for laravel/framework and phpunit failed on the existing composer.phar broken SHA512 signature; no dependency/tool repair was attempted and this failure was not called a product PASS. Reading `vendor/composer/installed.php` via bundled PHP confirmed Laravel13.43.0/PHPUnit12.5.45/Symfony YAML8.1.11, PHP8.4.28/Node24.19.0/pnpm10.34.5. No runtime API uncertainty or permission to broaden scope is inferred.
- **Historical frozen-manifest checkpoint:** The authoritative seven SHA256 entries are in `C:/temp/step31-paused-hashes.txt`; root's CRLF-safe Node check confirmed7/7 match at the pause. That was a byte-integrity observation, **not a test/gate/approval**. The later final gates, fresh root verification and independent approval are recorded in the immediately following Step31 final-verification entry; this pause-time observation is not presented as current outstanding work.
- **Final verification completed for locked scope:** After PA-007 closure, the exact five-file combo exited0 with 64 tests/5413 assertions; the bounded unchanged related eight-file combo exited0 with 62 tests/1001 assertions; five syntax checks and scoped PHPStan exited0; OpenAPI lint/validate/check, actions:check, ui-permissions:check and typecheck exited0. OpenAPI validate retained17 warnings, openapi:check retained DEP0190, and actions:check retained3 workbench skips. The seven frozen hashes matched before/after, the CR-aware diff check exited0, and root independently reran the exact five-file combo at 64/5413. Independent actual-source review approved the six locked A–F fixes and aligned locks for this Step. One inherited/out-of-scope P2 was registered: candidate applications can return `page_size >100` while the unchanged shared `Paginated` schema caps it at100 (`RecruitmentController::applications`, `CandidateApplicationService::listForCandidate`, `OpenApiSchemaContractTest::431`); it requires a future endpoint-specific contract or separately approved pagination change and was not expanded here. Existing `LeaveWorkflowEffectTest.php` was included in the bounded related run; nonexistent `MonthlyCloseTest.php` was not executed or claimed. Real IAM integration and real DB/browser/API/worker closed loops remain **NOT RUN / BLOCKED**. Full backend/FE suites and `gate:all` remain NOT RUN. **At this Step31 verification checkpoint, Step32 was not started; the later Step32 authoring and locked nonreal verification are recorded in the current Step32 entry below.** No new source/test/generator change occurred during resume.

### Step32 Completed for locked nonreal scope — one real spec authored; Q12 closure blocked

- **Scope / source:** Added only `frontend/tests/e2e/real/audit-remediation.spec.ts`; no existing real spec, auth setup, Playwright config, helper, business source, generated file, fixture, database, queue or evidence artifact was added or modified for Step32. The frozen file has exactly three static `test(...)` declarations, 572 lines, no BOM or trailing whitespace, and SHA256 `75959616d1f96ca6fc478b4481f5b2ab9d8dc1012e580ff589c75897faa4235c`. The only authoring correction was two type narrowings and the payroll drawer close locator, each separately dispatched within this file; independent actual-source review returned **SPEC COMPLIANCE: APPROVED / CODE QUALITY: APPROVED** for authoring/static scope.
- **Spec behavior:** Test 1 covers explicit Users query/reset request cardinality plus Employee dated-tab reload and invalid-date request gating. Test 2 covers a persisted CLOSED run, payslip ID distinct from run ID, server-owned parent/forged-anchor behavior, foreign scope404, missing-cap403, P3 integer summary/line projection and P2 nonempty metadata with monetary omission. Test 3 covers report rows/items/columns/chart projection, existing owner history at 4/5, one CSV Blob download, server-enforced 409 `EXPORT_DOWNLOAD_LIMIT_REACHED` with no second download, server history 5/5, and reload restoration. The spec requires explicit nonsecret `HRMS_STEP32_FIXTURES` and environment facts, validates them before dependent requests, and has no skip, mock, route interception, forged session, early-success return or generic-4xx fallback.
- **Static verification:** Root `pnpm typecheck` exit0; root `pnpm lint` exit0; `VITE_API_MODE=http pnpm --dir frontend run build` exit0 (2356 modules; existing >1200 kB chunk warning retained); focused ESLint on the new spec exit0; new-file CR-aware whitespace inspection found no whitespace diagnostics. The standalone no-index diff check returns exit1 only because `/dev/null` differs from a new file; a direct byte check confirmed no trailing whitespace/BOM.
- **Affected regressions:** Guarded backend command from `backend` using `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never` over the prepared 36-path list exited0: **358 tests / 9603 assertions** (`C:/temp/step32-root-affected-php.log`). Frontend Vitest over the prepared 33-path list with two workers exited0: **33 files / 551 tests** (`C:/temp/step32-root-affected-fe.log`). These are isolated/mock or test-stack regressions, not Q12 evidence.
- **Backend/static/product gates:** Whole PHPStan exit0 (`C:/temp/step32-root-phpstan.log`); scoped Pint `--test --format agent` exit0 over the 55 prepared changed PHP paths (`C:/temp/step32-root-pint.log`); syntax checks exit0 (`C:/temp/step32-root-syntax.log`); guarded capability audit and architecture audit exit0, with seven known nonblocking dynamic-table architecture warnings (`C:/temp/step32-root-capability-audit.log`, `C:/temp/step32-root-arch.log`). OpenAPI lint, validate (17 existing warnings), generated OpenAPI check, actions, UI permissions, page components, page model, UI primitives, copy, modules, and the parser test with explicit `PHP_BINARY=D:/code/ai/factoryHR/.tools/php/php.exe` all exited0 (`C:/temp/step32-root-product-gates-final.log`). The first parser invocation without `PHP_BINARY` failed because the test requires the bundled PHP executable; it was rerun with the prescribed absolute value and passed 15/15. Existing actions workbench skips and Node DEP0190 warning remain documented.
- **Runtime boundary:** Playwright collection, auth setup, browser, live API, real DB, worker/queue and download execution were not run. Q12 lacks approved isolated environment/SHA/storage/queue/session and fixture inputs, so the three real tests remain **NOT RUN / BLOCKED**. No runtime RED/GREEN, fixture acceptance, DB/audit proof, downstream proof, or final real-integration PASS is claimed. Steps 33–42 and Q01–Q12 remain blocked.
- **Historical Q12 recheck after the first continuation approval:** The shell then had `npx`, but no `HRMS_FRONTEND_URL`, `HRMS_BACKEND_URL`, `HRMS_STEP32_FIXTURES`, demo password, or demo account variables; no local auth states existed and the developer ports 5174/8000 returned `HTTP_000`. No Playwright collection, auth dependency, webServer startup, browser, API, DB, worker or download command was invoked in that check. This was a historical environment blocker, not a test failure or skipped pass.
- **Fresh Q12 preflight against the existing local Compose stack:** The existing `factoryhr` Compose services (`nginx`, `php-app`, `php-worker`, `php-scheduler`, MySQL, Redis and MinIO) are healthy; `http://127.0.0.1:5180/v1/health/live` and `/v1/health/ready` returned HTTP 200 with database/cache/storage/migrations/installation/administrator checks ready. The running image advertises `APP_COMMIT=054cf2349b5389ff2cc7aeed424cb4e00367f41a` and was built at `2026-12-09T06:52:00Z`, while the current worktree contains the uncommitted Step1–32 changes and cannot be deployed under the standing no-deploy constraint. All five synthetic demo logins returned HTTP 200 in a read/discovery pass; no passwords, cookies or tokens were recorded. The nonsecret discovery summary is `C:/temp/step32-q12-discovery.json`.
- **Fresh Q12 fixture result:** Discovery found admin/hr/payroll readable subsets, but no approved `HRMS_STEP32_FIXTURES` manifest or identity-authority mapping. The running image does not contain the current worktree's `backend/app/Modules/Payroll/Http/Middleware/ResolveManagementPayslipRun.php` or `frontend/tests/e2e/real/audit-remediation.spec.ts`; it is therefore not the locked Step32 source. The deployed database has only the dynamic `PAYROLL_SPECIALIST` P3 role grant for `payroll.payslip.read` and no P2 comparison grant/direct binding. A read-only check of `demo.payroll` against `run_id=10` showed the existing CLOSED run and 18 published payslip summaries, but the same old image returned 403 for the payslip detail route because the server-owned parent-resolution path is absent; this is evidence of image/source mismatch, not a Step32 RED/GREEN result. The report table has no unexpired job with `download_count=4` (and no job currently at count 4), while existing jobs are expired or already at 1/5 or 5/5. No fixture creation, grant change, seed/reset, migration, deployment, Playwright collection, auth setup, browser, worker or download command was run. Q12 therefore remains **NOT RUN / BLOCKED** pending a separately approved isolated environment built from the current source, exact nonsecret fixture/authority manifest, and secure credential injection.

### 证据记录规范

- Exact command strings and counts are copied only from recovered implementer/reviewer records; a plan-prescribed command is not presented as executed.
- A reviewer who only assessed supplied descriptions is labeled as such; that approval is not promoted to independent source/gate evidence.
- Focused unit tests, typecheck, lint, static review, and generated-contract checks are not real API/DB/browser closure. Unexecuted or unrecovered checks remain `NOT RUN`, `PENDING`, or `UNCONFIRMED`.
- No staging, commit, push, deploy, production database write, generator rerun, test rerun, or source/test edit was performed by this documentation recorder.

### PA-007 approval / controlled resume

- User explicitly selected “批准 PA-007（Recommended）” in the decision tool, approving the two-file prospective subtree fix and conservative future/conflicting-interval rejection policy in§6. Earlier WAITING/static NEEDS FIXES findings remain historical evidence, not erased. No independent second-level approval time is available.
- Root performed identity/integrity verification before dispatch: existing main HEAD054cf2349b5389ff2cc7aeed424cb4e00367f41a, index empty, all seven Step31 pause hashes matched and both original authoritative evidence hashes unchanged. Root saved two pre-PA007 snapshots at `C:/temp/pa007-before/{relativepath}`. These are read-only integrity checks, not behavior tests or gates.
- Fresh single writer was authorized only for the two original Step15 targets. At that historical dispatch checkpoint, genuine RED/GREEN, gates/freeze and independent approval were still PENDING; the subsequent V1 observations and review-correction chronology are appended below. Approval alone was not acceptance. Step31 remained frozen/not complete and Step32 had not started at that checkpoint; Q12 and conditional steps remain NOT RUN/BLOCKED.

### PA-007 V1 evidence — genuine REDs / frozen verification; source NEEDS FIXES, V2 pending

- **Scope / sources:** User-approved follow-up remains limited to `backend/app/Modules/Organization/Services/OrgUnitService.php` and `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php`; original Step15 supplied-diff approval/6/33 and later inherited-P1 reopening remain intact above. Root actually read the four RED logs and V1 freeze/test evidence; this recorder also read the supplied logs without executing tests, source changes or gates. V1 final implementer report had not been produced at that checkpoint, so these logs/supplied observations are not called a completed report or final acceptance.
- **Exact runtime command convention:** The four RED commands ran from backend with `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter=<test-name> tests/Feature/Organization/DepartmentMoveImpactTest.php`. Nonleaf log's printed DB_URL uses the escaped `\x27\x27` form; this denotes the supplied empty DB_URL, not another environment or a setup-error RED. Each log records PHPUNIT_EXIT=1 and TEE_EXIT=0; pipeline tee success is not misreported as test success.

| Independent regression / exact filter value | Root-read observed RED | Evidence |
|---|---|---|
| `test_move_preserves_the_entire_nonleaf_subtree_as_of_the_effective_date` | 1 test/8 assertions/1 failure: B's result had only B/P (IDs2,3), missing descendant C/D (IDs4,5) | `C:/temp/pa007-nonleaf-red.log` |
| `test_move_rejects_distinct_clipped_ancestor_windows_without_writes` | 1 test/2 assertions/1 failure: expected409, got200 | `C:/temp/pa007-interval-red.log` |
| `test_move_rejects_future_subtree_closure_versions_without_writes` | 1 test/2 assertions/1 failure: expected409, got200 | `C:/temp/pa007-future-red.log` |
| `test_move_rejects_missing_internal_closure_paths_without_writes` | 1 test/2 assertions/1 failure: expected409, got200 | `C:/temp/pa007-missing-red.log` |

- **TDD provenance:** The nonleaf failure was observed before its behavior fix. Implementer separately reported that the clipped-interval/future/missing regressions were each observed before their corresponding behavior fixes; root's direct log reads establish the failure outputs, not an independently reconstructed source-at-every-run chronology. No setup failure is labeled a behavior RED. These are new approved PA-007 runtime regressions, unlike the earlier static-only reopening checkpoint.
- **V1 implementer GREEN:** Exact backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0,13 tests/122 assertions (`C:/temp/pa007-focused-final.log`). The same command with `tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` appended →exit0,19/165 (`C:/temp/pa007-related-suite.log`). These supplied implementer runs precede the reviewer finding below and are not source approval or V2 validation.
- **V1 implementer static gates:** Backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/pint --dirty --format agent app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →passed/exit0; `../.tools/php/php.exe -l app/Modules/Organization/Services/OrgUnitService.php && ../.tools/php/php.exe -l tests/Feature/Organization/DepartmentMoveImpactTest.php` →no syntax errors/exit0; `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --memory-limit=1G app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →OK/exit0. Backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G artisan arch:test` →exit0,914 module PHP files/module boundaries OK, retaining7 existing nonblocking dynamic-table warnings. Repository-root `git -c core.whitespace=cr-at-eol diff --check -- backend/app/Modules/Organization/Services/OrgUnitService.php backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0. Logs: `pa007-scoped-pint.log`, `pa007-syntax.log`, `pa007-phpstan.log`, `pa007-arch.log`, `pa007-diff-check.log` under `C:/temp`. These are supplied V1 executions, not commands rerun by the static reviewer or recorder, and not final V2 gates.
- **V1 freeze / root independent verification:** `C:/temp/pa007-final-hashes.txt` records service SHA256 `119c8019f1248f552bfdf5bf254a756ae8319aacd4d1975af6e6feddbbb5ee78` and test SHA256 `fb788a2a9d66621c37a339e3b5eb68ff691a6b040d8ccdf25fac65fee3b6ac6a`. Root independently matched all nine hashes (two PA-007 plus seven frozen Step31 files) and verified an empty index; hash/index checks are integrity, not product gates. Root freshly ran the guarded exact backend combination `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` →exit0,19 tests/165 assertions (`C:/temp/pa007-root-frozen-verify.log`). This independently observed GREEN belongs to V1 only. Manifest's supplied `07:49:00` value is agent-authored, not an independently sampled root freeze/approval timestamp; no authoritative wall-clock time is inferred.
- **Independent V1 actual-source SPEC / QUALITY verdict:** `pa007-source-review` read both actual full targets, exact diffs against `C:/temp/pa007-before/{relativepath}`, and relevant unchanged callers; final **SPEC COMPLIANCE: NEEDS FIXES / CODE QUALITY: NEEDS FIXES**, one concrete **P2** finding. V1 service lines466–469 scan ALL active company paths and reject every descendant with two depth1 parents before limiting the check to the move's relevant subtree/target chain. Thus unrelated X→Z/Y→Z ambiguity blocks an otherwise clean A→P→C move to B, exceeding the approved relevant-tree/target conservative policy. No additional concrete finding was supplied. This is independent actual-source static review, not a reviewer test/gate execution; V1 GREEN does not invalidate the finding or close Step15/PA-007.
- **V1 correction dispatch / pending at that checkpoint:** Root validated that P2 and dispatched the original single writer to the same two files for a focused genuine TDD correction: defer ambiguity rejection until traversing the relevant move subtree/target ancestor chain, while retaining refusal for relevant ambiguity and all prior prospective/history/future/zero-write invariants. The V1 two-file freeze was released **only for this correction**; Step31's seven-file freeze remains. At that V1 correction-dispatch checkpoint, V2 RED/GREEN, hashes/freeze, affected gate reruns, final report and independent re-review had **not yet been supplied** and were PENDING. Subsequent V2 observations and another NEEDS FIXES verdict are recorded below, not backdated. No V2 success was inferred from dispatch; Step15/PA-007 is **not complete**. Step31 remains FROZEN / NOT COMPLETE; Step32 has not started; Q12 real browser/API/DB/worker closed loops and conditional steps remain **NOT RUN / BLOCKED**. Recorder changed only §7, with no source/test edits, test runs, gates or generators.

### PA-007 V2 evidence — isolation RED/GREEN / frozen verification; new P1 NEEDS FIXES, V3 dispatched

- **Original two-file scope / V1 history:** V2 used only `backend/app/Modules/Organization/Services/OrgUnitService.php` and `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` to address the V1 P2 company-wide ambiguity check. V1's four genuine regressions,13/122 and19/165, supplied static gates, root frozen19/165 and NEEDS FIXES remain historical evidence above. V2's source complexity and focused GREEN do not constitute approval. This is an evidence-log update only; the recorder ran no tests/gates and edited no source/test/extra file.
- **Genuine V2 TDD:** Before the corresponding V2 production change, implementer ran from backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter=test_move_ignores_unrelated_closure_conflicts_and_preserves_their_rows tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit1,1 test/2 assertions/1 failure. Root actually read `C:/temp/pa007-unrelated-red.log`: line14 expected200/got409; the stack points to V1's global ambiguity rejection at service468 (ConflictException, not a setup error). After the isolation correction, the same exact command →exit0,1 test/5 assertions (`C:/temp/pa007-unrelated-green.log`). The test establishes that unrelated X→Z/Y→Z depth1 ambiguity does not block the clean A→P→C move to B and unrelated rows are preserved. Thus V1's concrete P2 was corrected, not erased from review history.
- **V2 implementer tests / Pint:** Backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0,14 tests/127 assertions (`C:/temp/pa007-focused-v2.log`). The same command with `tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` appended →exit0,20 tests/170 assertions (`C:/temp/pa007-related-v2.log`). Backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/pint --dirty --format agent app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →passed/exit0 (`C:/temp/pa007-v2-pint.log`); focused/related outputs above were post-Pint. These are supplied implementer V2 executions, not reviewer or recorder runs, and do not cover the subsequently found nested-source scenario.
- **V2 freeze / independent root results:** Manifest `C:/temp/pa007-final-hashes-v2.txt` records service SHA256 `6200d350a44c50ab4a7b3dfdf62637e3078e3abce911b67e86c6da41ba6348d1` and test SHA256 `1663f6e8a47d00c701ac53151fecda35a4f2bc40c2291e8472e9c15f8878dc35`; V1 and pre-PA007 hashes remain in the manifest. Root verified all nine hashes (two V2 plus seven frozen Step31), existing main HEAD `054cf2349b5389ff2cc7aeed424cb4e00367f41a` and empty index. Those are integrity checks, not behavior gates. Root freshly ran the guarded exact backend combination `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` →exit0,20 tests/170 assertions (`C:/temp/pa007-root-frozen-v2.log`). This independently observed GREEN belongs only to V2; no exact wall-clock freeze/review time is inferred.
- **Independent V2 actual-source verdict / new P1:** Independent actual-source V2 **SPEC COMPLIANCE: NEEDS FIXES / CODE QUALITY: NEEDS FIXES** returned one concrete **P1**. Service V2 lines488–495 exclude OLD external ancestor IDs when building the relevant parent map, while `assertStableParentChain` lines691–742 walks the complete old chain. For clean G→A→P→C moved to B or null, P→A exists but A→G is absent from that map, so a valid nested-source move is rejected409. This is a new concrete V2 acceptance defect, distinct from V1's corrected unrelated-isolation P2. Root verified it; neither the V2 focused/root GREEN nor implementation size removes the finding. No new runtime RED for this nested-source P1 is claimed yet; the verdict is static actual-source review, not independent reviewer test execution.
- **Gate/report provenance caution:** The supplied external V2 report `C:/temp/pa007-v2-report.md` retains a tail statement about old V1 gates. Root required that phrasing to be corrected/verified; it is not promoted here into a current V2 or V3 syntax/PHPStan/architecture/capability/diff PASS. Only the exact V2 Pint and test executions above, and root's supplied integrity/fresh test evidence, are established by this batch. V1 gates stay V1; further current-gate claims require explicit version-matched evidence rather than an old report phrase or a log filename. No final approval is supplied by the report.
- **V3 explicit dispatch / pending at that checkpoint:** Root dispatched the original single writer, still only the original two files, to include complete OLD source ancestors in the relevant validation inputs; establish a genuine nested-source RED before the minimum fix, then rerun targeted checks without reintroducing company-wide rejection. The two PA-007 source/test freezes were released **only for this targeted correction**, not as wider write permission. At that V2 correction-dispatch checkpoint, V3 RED/GREEN, freeze/hashes, affected gate reruns, corrected final report and independent re-review were **ALL PENDING**; later V3 results and a further source NEEDS FIXES appear below, not backdated. No result was inferred from dispatch and no time is guessed. Step15/PA-007 remains **REOPENED / NEEDS FIXES / NOT COMPLETE**. Step31's seven files remain **FROZEN / NOT COMPLETE**; Step32 has not started; Q12 real browser/API/DB/worker closed loops and conditional steps remain **NOT RUN / BLOCKED**. This recorder changed only §7 and ran no source/test edits, tests, gates or generators.

### PA-007 V3 evidence — nested-chain RED / post-fix order failure / GREEN; cycle P1 NEEDS FIXES, V4 dispatched

- **Scope / provenance:** V3 remained within `backend/app/Modules/Organization/Services/OrgUnitService.php` and `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` for the V2 nested-source fix. V1's unrelated-isolation correction and V2's nested-source finding remain historical records, not erased. Root read the actual V3 nested logs and freshly reran the frozen related suite; the recorder read supplied evidence only, with no source/test edits, self-tests, gates, generators or extra file writes. No freeze/review/approval wall-clock time is invented.
- **Genuine V3 nested-source RED:** Before the corresponding production fix, implementer ran from backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter=test_move_supports_nested_source_and_target_chains tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit1,1 test/2 assertions/1 failure (`C:/temp/pa007-nested-red.log`). Root actually read expected200/got409 and the old-chain ConflictException stack through V2 `assertStableParentChainMatchesClosure`; this was the nested-source behavior failure, not setup failure.
- **First post-fix attempt still FAILED:** The same exact command after the source correction in `C:/temp/pa007-nested-green.log` returned **exit1,1 test/14 assertions/1 failure**, despite its “green” filename. The remaining assertion expected row order `[6,7,3,4,5]`, while actual was `[3,4,5,6,7]`. This was an ordering expectation failure after the behavior fix, **not GREEN** and not another newly claimed production defect. After correcting only the test's row-order expectation, the same command passed **exit0,1 test/14 assertions** (`C:/temp/pa007-nested-green-2.log`). The failed intermediate run is retained, not hidden under the final GREEN.
- **V3 implementer tests / Pint:** Backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0,15 tests/141 assertions (`C:/temp/pa007-focused-v3.log`). The same command with `tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` appended →exit0,21 tests/184 assertions (`C:/temp/pa007-related-v3.log`). Backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/pint --dirty --format agent app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →passed/exit0 (`C:/temp/pa007-v3-pint.log`); tests above were post-Pint. These are supplied V3 implementer runs, not reviewer or recorder executions and not evidence of controlled cyclic-parent handling.
- **V3 manifest / root independent test, integrity limit:** `C:/temp/pa007-final-hashes-v3.txt` records service SHA256 `10ad5c061fe6b97c0056081180a382ee962c871e2f7bda28667b0f37ef4741fd` and test SHA256 `1a6ba81c160e527ea8e94bccf4d6a324506780e94f6bbcc440bc23ce0bb9593c`; these match the independent reviewer's reviewed pair. Root freshly ran guarded exact backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` →exit0,21 tests/184 assertions (`C:/temp/pa007-root-frozen-v3.log`). This is independent root V3 runtime evidence. **Root did not perform a fresh V3 nine-hash check**; V1/V2 nine-hash/index observations are not promoted into new V3 integrity results. Manifest identity is not test/approval evidence, and no authoritative freeze time is claimed.
- **Independent V3 actual-source SPEC / QUALITY verdict:** Final **SPEC COMPLIANCE: NEEDS FIXES / CODE QUALITY: NEEDS FIXES**, a single concrete **P1**. V3 service lines456–459 introduce an OLD-source parent `while` traversal without a visited-ID guard before the existing guard at707–709 can run. With stable parent references P→A→B→A, while closure rows may still be acyclic, this preflight can issue SQL repeatedly and hold the root transaction/lock without reaching controlled conflict. Root verified the relevant source lines. This is a statically confirmed unbounded-loop risk, **not a claimed observed runtime hang** or a runtime RED; no unsafe unbounded hang test was run or inferred here. The V2 nested-source fix is present, V1 unrelated isolation is retained, and no other concrete finding was supplied. Prior focused/root GREEN does not establish cyclic-parent refusal or final approval.
- **Version-matched gate limitation:** Additional V3 read-only syntax/PHPStan/architecture/capability/diff gate results have not yet been verified by root as current-version evidence, so this batch does **not** record them as PASS. V1/V2 gates remain tied to their earlier versions; old report phrasing or newer-looking log filenames do not establish V3 gate freshness. Only supplied V3 Pint/tests, the identified reviewed manifest pair and root's actual fresh21/184 test run are recorded above. Final current gates/report/approval remain pending after the next correction.
- **V4 explicit dispatch / pending at that checkpoint:** Root verified the single P1 and explicitly dispatched the original writer to the same two files for a local visited-ID guard with controlled `ORG_CLOSURE_CONFLICT` and zero-write regression across the required five tables. The regression must use a **bounded test watchdog** so the genuine pre-fix RED terminates safely rather than entering a bare runtime hang; at that dispatch no watchdog RED outcome had yet been supplied. V4's subsequent bounded results are recorded below. The two-file PA-007 source/test freeze is released **only for this targeted correction**; Step31's seven-file freeze remains. At that V3 correction-dispatch checkpoint, V4 RED/GREEN, frozen hashes, affected gate reruns, corrected report and independent actual-source re-review were **ALL PENDING**; later V4 results and another NEEDS FIXES verdict appear below, not backdated. No result or time was inferred from dispatch. Step15/PA-007 is **REOPENED / NEEDS FIXES / NOT COMPLETE**; Step31 remains **FROZEN / NOT COMPLETE**; Step32 has not started; Q12 real browser/API/DB/worker closed loops and conditional steps remain **NOT RUN / BLOCKED**. Recorder changed only §7, with no source/test/gate/generator execution.

### PA-007 V4 evidence — bounded cycle RED / handler ERROR / GREEN; equal-T P2 NEEDS FIXES, V5 dispatched

- **Scope / provenance:** V4 remained limited to `backend/app/Modules/Organization/Services/OrgUnitService.php` and `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` to address V3's unguarded OLD-source parent traversal. Root supplied actual log reads, a fresh frozen related-suite rerun, current V4 gate verification and explicit V5 dispatch. The recorder read the supplied logs only, edited §7 only and ran no source/test edits, tests, gates or generators. Prior V1–V3 results and review failures remain intact. No wall-clock finding/freeze/approval time is invented.
- **Exact cycle command / preliminary attempts are NOT target RED:** Implementer ran from backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter=test_move_rejects_a_relevant_stable_parent_cycle_without_unbounded_queries tests/Feature/Organization/DepartmentMoveImpactTest.php`. `C:/temp/pa007-cycle-red.log` →exit2,1 test/1 assertion/1 ERROR: duplicate closure path insertion violated the unique key during arrange. `C:/temp/pa007-cycle-red-2.log` →exit1,1 test/2 assertions/1 failure, expected409/got200, but the intended fixture update had not taken effect (implementer chronology supplied by root); it did not establish the target stable cycle. `C:/temp/pa007-cycle-red-3.log` →exit1,1 test/2 assertions/1 failure in the raw `whereKey` fixture assertion (0 vs2). These setup/fixture failures are retained and **none is classified as the genuine target RED**.
- **Genuine bounded V4 RED:** The same exact command in `C:/temp/pa007-cycle-red-4.log` →exit1,1 test/4 assertions/1 failure named `target_unbounded_read: stable parent lookup exceeded cycle watchdog`. The ninth real parent lookup exceeded the test watchdog threshold of8; the stack reaches service458 through the real route and query pipeline, not a mocked production result. This genuine pre-fix target RED terminated in a bounded manner, establishing the repeated-read defect without waiting for a bare unbounded hang. It supersedes none of the earlier failed fixture attempts; those remain separately classified above.
- **First post-fix ERROR, then genuine GREEN:** After the local visited-ID correction, `C:/temp/pa007-cycle-green.log` using the same command →**exit2,1 test/4 assertions/1 ERROR**, with controlled `ConflictException` escaping because the test still used `withoutExceptionHandling`. Despite its filename this run is **NOT GREEN**. After restoring the normal exception handler, `C:/temp/pa007-cycle-green-2.log` →exit0,1 test/13 assertions GREEN, including409/`ORG_CLOSURE_CONFLICT` reason and zero writes across the required five tables. The intermediate handler error is preserved, not counted as passing production verification.
- **V4 implementer post-Pint verification:** Backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/pint --dirty --format agent app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →passed/exit0 (`C:/temp/pa007-v4-pint.log`). Backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0,16 tests/154 assertions (`C:/temp/pa007-focused-v4.log`); the same command with `tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` appended →exit0,22 tests/197 assertions (`C:/temp/pa007-related-v4.log`). These are V4 implementer tests, distinct from the independent root rerun and not proof of the later equal-T case.
- **V4 frozen identity / root independent runtime and integrity:** `C:/temp/pa007-final-hashes-v4.txt` records service SHA256 `d6b9cde32190aff08e9bb78ccd52415284471d4769e56687037ab780c9ae208d` and test SHA256 `b2acfc3b6dcbe5b0b6793e262eeb3e4159abad0f769cb48ea076d7c0918acf24`. Root freshly ran guarded exact backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Organization/DepartmentMoveImpactTest.php tests/Feature/People/OrgClosureTest.php tests/Integration/AsOfConsistencyTest.php` →exit0,22 tests/197 assertions (`C:/temp/pa007-root-frozen-v4.log`). Root also verified all eleven hashes: nine frozen content files (the PA-007 pair plus seven frozen Step31 files) and two protected TSV/report evidence files matched; main HEAD remained `054cf2349b5389ff2cc7aeed424cb4e00367f41a` with an empty index. This is supplied root V4 integrity evidence, not a recorder recheck or approval. Exact diff against the pre-PA007 copies was service +408/−10 and test +637/−0. No broader target expansion, staging or completion is inferred from those counts.

- **Fresh current V4 read-only gates — root read actual results:** Backend `../.tools/php/php.exe -l app/Modules/Organization/Services/OrgUnitService.php && ../.tools/php/php.exe -l tests/Feature/Organization/DepartmentMoveImpactTest.php` →both syntax exits0 (`C:/temp/pa007-v4-syntax.log`). Backend `../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --memory-limit=1G app/Modules/Organization/Services/OrgUnitService.php tests/Feature/Organization/DepartmentMoveImpactTest.php` →no errors/exit0 (`C:/temp/pa007-v4-phpstan.log`). Backend `APP_ENV=testing DB_CONNECTION=sqlite DB_DATABASE=:memory: DB_URL='' ../.tools/php/php.exe -d memory_limit=1G artisan arch:test` →914 module PHP files scanned, boundaries OK/exit0, with seven non-blocking dynamic-table warnings retained (`C:/temp/pa007-v4-arch.log`). Same environment/PHP prefix with `artisan capability:audit` →OK/exit0, retaining six explicit public routes and47 routes lacking negative-test manifest entries (`C:/temp/pa007-v4-capability-audit.log`), not real IAM negative coverage. Repo `git -c core.whitespace=cr-at-eol diff --check -- backend/app/Modules/Organization/Services/OrgUnitService.php backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` →exit0 (`C:/temp/pa007-v4-diff-check.log`). Root read each current V4 result; these are version-specific V4 evidence, not borrowed V1/V2/V3 gates, not recorder/reviewer executions, and not approval of the newly found case.
- **Independent V4 actual-source SPEC / QUALITY verdict:** **SPEC COMPLIANCE: NEEDS FIXES / CODE QUALITY: NEEDS FIXES**, one concrete **P2**: equal-T external paths for a descendant are not preflighted. Case: stable R→A→P→C and R→B, with consistent R→C versions starting in January and at effective date T; moving P to B at T leaves the descendant's equal-T version outside the existing `> T` future guard and the root/maximum checks limited to P endpoints. Closing a row that starts at T may attempt the invalid empty range `[T,T)` and fail first; otherwise rebuilding can hit the `(R,C,T)` closure primary-key collision. The actual first range/SQL failure has **not been runtime-confirmed**; this remains a source-verified preflight defect, not a fabricated observed SQL exception or new runtime RED. Root verified the finding and dispatched the exact case below. V3 cycle handling is fixed; nested-source support and unrelated-branch isolation remain present. No other concrete finding was supplied, and V4 focused/root GREEN plus static gates do not close this new P2.
- **V5 explicit dispatch / pending at that checkpoint:** Root explicitly dispatched the original writer within the same two files to establish a genuine RED for the exact equal-T descendant case, then add the minimum controlled preflight with409/`ORG_CLOSURE_CONFLICT` and zero writes across the required five tables. The PA-007 pair's freeze was released **only for that targeted correction**, with no permission to alter Step31 or expand files. At that V4 dispatch checkpoint, V5 RED/GREEN, frozen hashes, affected gate reruns, current report and independent actual-source re-review were **ALL PENDING**; later V5 results and another NEEDS FIXES verdict appear below, not backdated. No result was inferred from dispatch. Step15/PA-007 remains **REOPENED / NEEDS FIXES / NOT COMPLETE**. Step31's seven files remain **FROZEN / NOT COMPLETE**; Step32 has not started; Q12 real browser/API/DB/worker closed loops and conditional steps remain **NOT RUN / BLOCKED**. No wall-clock time was guessed. Recorder edited §7 only, ran no source/test/gate/generator execution, and stopped plan writes after that checkpoint.

### PA-007 V5 evidence — shared-boundary RED / GREEN; same P2 NEEDS FIXES, V6 dispatched

- **Scope / provenance:** V5 remained limited to `backend/app/Modules/Organization/Services/OrgUnitService.php` and `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php` for the V4 equal-T descendant boundary defect. Root read the exact V5 RED/GREEN logs, fresh related-suite result, V5 gates and the independent source review; the recorder read supplied evidence only and changed §7 only. No source/test edits, tests, gates or generators were run by the recorder. V1–V4 history and findings remain preserved, and no freeze/review/approval wall-clock time is invented.
- **Genuine V5 shared-boundary RED:** The exact backend command with `--filter=test_move_rejects_a_shared_ancestor_path_starting_at_the_move_date_without_writes` in `C:/temp/pa007-shared-boundary-red.log` returned **exit1,1 test/4 assertions/1 failure**: expected HTTP409 but received500. Root read the relevant lines: SQLite raised `valid_from must be before valid_to` while the closure end-date update (the stack reaches `OrgUnitService.php:320`; the log's exception and SQL are at lines19 and108). This is a real route/query behavior RED, not setup failure; the prior V4 review's uncertain “first PK collision” ordering is superseded for this shared-R case by the observed invalid-interval update.
- **V5 GREEN / zero-write contract:** The same filter after the correction returned **exit0,1 test/10 assertions** in `C:/temp/pa007-shared-boundary-green.log`, including controlled409 and zero writes across the five required tables. The shared-R boundary case is therefore fixed in V5 evidence, while the separate old-only external ancestor case below remains open.
- **V5 implementer verification:** Post-Pint focused backend command →exit0,17 tests/164 assertions (`C:/temp/pa007-focused-v5.log`); related `DepartmentMoveImpactTest.php` + `OrgClosureTest.php` + `AsOfConsistencyTest.php` →exit0,23 tests/207 assertions (`C:/temp/pa007-related-v5.log`); scoped Pint →passed/exit0 (`C:/temp/pa007-v5-pint.log`). These are supplied V5 implementer results, separate from root's fresh related-suite run and from the independent source review.
- **V5 root fresh runtime / frozen identity limits:** Root freshly ran the guarded exact related command →exit0,23 tests/207 assertions (`C:/temp/pa007-root-frozen-v5.log`). V5 manifest `C:/temp/pa007-final-hashes-v5.txt` records service SHA256 `ed71dc2c698c079a5f513cb1b6d8e66fa477bfac1475a65560e497c9c4906d51` and test SHA256 `d2294463e3cb11efe530fa450329593eedf501a9d178fcc05500d0f6b7edbe12`, independently matching the reviewer's pair. Root did **not** perform a new V5 eleven-hash check, so V4's eleven-hash result is not promoted into V5. The V5 report's pre-PA007 delta inherited from V4 is not a new V5 root verification. Manifest identity and root23/207 are integrity/runtime evidence only, not approval or closure.
- **Fresh V5 gates read by root:** Root read current V5 logs: both target syntax checks exit0 (`C:/temp/pa007-v5-syntax.log`); scoped PHPStan on the two paths exits0/no errors (`C:/temp/pa007-v5-phpstan.log`); `arch:test` exits0 after scanning914 module PHP files with seven existing non-blocking warnings (`C:/temp/pa007-v5-arch.log`); `capability:audit` exits0 (`C:/temp/pa007-v5-capability-audit.log`, retaining its listed negative-test manifest warnings); and repository `git -c core.whitespace=cr-at-eol diff --check` for the two targets exits0 (`C:/temp/pa007-v5-diff-check.log`). These are root-read V5-specific supplied logs, not recorder executions; no broader gate, real IAM or closed-loop acceptance is inferred.
- **Independent V5 actual-source SPEC / QUALITY verdict:** **SPEC COMPLIANCE: NEEDS FIXES / CODE QUALITY: NEEDS FIXES**, same concrete **P2**. V5 lines310–314 boundary-check only planned NEW ancestors, while lines322–333 update OLD-only external rows too. For A→P→C moved to unrelated B/null, an external A→C path beginning at T is not planned, so the update still attempts `[T,T)` and can raise the SQLite interval error. The shared-R case is fixed; this old-only case remains a source-verified policy/preflight gap. No separate old-only runtime RED is supplied in this batch; do not relabel the shared-R 500 as proof of its first failure. V3 cycle handling, V2 nested-source support and V1 unrelated-branch isolation remain present, with no additional concrete audit finding.
- **V6 explicit dispatch / ALL PENDING:** Root read the V5 source, verified the P2 and explicitly dispatched the original writer in the same two files: add an actual end-date database query to clone/inspect `valid_from=T` rows before the update, return controlled409/`ORG_CLOSURE_CONFLICT` and preserve the planned primary-key guard; add the old-only/null genuine RED and then the minimum zero-write fix across the required five tables. The PA-007 pair's freeze is released **only for this targeted correction**, with no Step31 or extra-file writes. V6 RED/GREEN, hashes/freeze, affected gate reruns, corrected report and independent actual-source re-review are **ALL PENDING**; no result or completion is inferred from dispatch. Step15/PA-007 remains **REOPENED / NEEDS FIXES / NOT COMPLETE**. Step31's seven files remain **FROZEN / NOT COMPLETE**; Step32 has not started; Q12 real browser/API/DB/worker closed loops and conditional steps remain **NOT RUN / BLOCKED**. No wall-clock time is guessed. Recorder changed only §7 and stopped plan writes after this batch.

### PA-007 V6 evidence — old-only boundary RED / GREEN; actual-source review and root closure complete

- **Scope / provenance:** V6 remained limited to the original two files, `backend/app/Modules/Organization/Services/OrgUnitService.php` and `backend/tests/Feature/Organization/DepartmentMoveImpactTest.php`; all V1–V5 evidence and history remain preserved above. The recorder appended this §7 evidence only, made no source/test changes and ran no tests or gates. No freeze, review or approval wall-clock time is claimed.
- **Genuine V6 old-only RED:** `C:/temp/pa007-v6-old-only-red.log` records the exact old-only filter with exit1, two tests/four assertions, and two failures: both old-only external-path cases (an unrelated new target and a null/root target) expected HTTP409 but received500. The actual SQLite failure was `valid_from must be before valid_to` during the shared enddating update for the empty `[T,T)` interval. This is the observed route/query failure; no primary-key collision is claimed for V6.
- **V6 GREEN / zero-write contract:** `C:/temp/pa007-v6-old-only-green.log` records exit0, two tests/16 assertions. Both cases return controlled409 with `ORG_CLOSURE_CONFLICT`, and all five snapshots remain unchanged. The combined boundary regression `C:/temp/pa007-v6-boundary-regressions.log` records exit0, three tests/26 assertions, covering both old-only cases and the earlier shared-boundary case.
- **V6 implementer verification:** After scoped Pint, `C:/temp/pa007-v6-focused.log` records exit0,19 tests/180 assertions and `C:/temp/pa007-v6-related.log` records exit0,25 tests/223 assertions. `C:/temp/pa007-v6-pint.log` records Pint exit0. These are supplied V6 runtime/style results; the recorder did not rerun them.
- **Root fresh V6 runtime:** Root independently executed the guarded exact related command recorded in `C:/temp/pa007-root-frozen-v6.log` →exit0,25 tests/223 assertions. This is fresh V6 runtime evidence; it does not by itself close PA-007.
- **Fresh V6 read-only checks:** Root read current V6 logs: both target syntax checks exit0 (`C:/temp/pa007-v6-syntax.log`); scoped PHPStan exit0/no errors (`C:/temp/pa007-v6-phpstan.log`); `arch:test` exit0 after scanning914 module PHP files with seven known nonblocking warnings (`C:/temp/pa007-v6-arch.log`); `capability:audit` exit0 (`C:/temp/pa007-v6-capability-audit.log`); and scoped repository diff-check exit0 (`C:/temp/pa007-v6-diff-check.log`). These are current V6 supplied/read-only checks, not a claim that full gate:all, real IAM or production closed-loop acceptance ran.
- **Independent V6 actual-source verdict:** Final **SPEC COMPLIANCE: APPROVED / CODE QUALITY: APPROVED**. The static review verified actual V6 lines327–343 clone and reuse the exact end-date predicate, while the planned-row guard at lines306–319 remains exact-pair-specific; internal paths are excluded. The review retained prior cycle, nested-source, unrelated-isolation, dedupe, history and replay behavior, and found no IAM, schema or table-writer changes. This is a static-only source-review approval; the supplied runtime counts above remain external/root evidence and are not reviewer test executions.
- **Root V6 integrity / identity:** Root freshly verified service SHA256 `8b867e2f96fdc867b25a74df6ea054d75e99331ca62bf1b66fecdfff4503e101` and test SHA256 `952725c814ee59b6eff1fd2c6db8b88896ea97102e1e753e3b9de5baabfdf497`. All eleven root-checked hashes matched: the V6 pair, seven frozen Step31 files and two protected TSV/report evidence files. Root also verified HEAD `054cf2349b5389ff2cc7aeed424cb4e00367f41a`, the main worktree and an empty index. The root current comparison reported pre-PA007 numstat service `434/13` and test `767/0`; this is root-supplied current comparison evidence, not a recorder diff run.
- **Current status / limits:** `C:/temp/pa007-report.md` now records PA-007/Step15 completion for the approved two-file scope; the V5 report remains preserved. This V6 evidence does not authorize historical repair, live environment writes, or release readiness. Step31's seven files are complete for locked scope, and Step32's locked nonreal authoring/affected verification is recorded in the current entry above; Q12 and conditional closed loops remain **NOT RUN / BLOCKED**. No time is guessed.

### PA-008 — 条件步骤政策（APPROVED — EXECUTING）

1. **Original Plan:** Step33–42 and Q01–Q12 are conditional. The original plan requires each Q decision and a concrete Plan Adjustment before coding; Q12 additionally requires an isolated run-scoped environment, synthetic fixture authority, real sessions, worker/queue/download authorization, and current-source SHA alignment.
2. **New Finding:** The user requested continued execution without repeated questions, but also explicitly required concrete Q01–Q10 policy choices and corresponding Plan Adjustments; general continuation approval cannot replace those choices. The earlier lead entry incorrectly inferred approval from continuation and dispatched conditional implementations. That inference was not user authorization. Existing read-only audits also identified a stale B39 test fixture and a healthy but long-lived Compose stack that is not run-scoped and does not contain the current Step32 source.
3. **Why Adjustment Is Needed:** The user has now explicitly approved the bounded policy choices below. This approval does not authorize deployment, production writes, permission bypass, destructive cleanup, or use of the old image as current-source evidence. Conditional implementation may resume only within these exact targets; any additional file or semantic expansion requires a new adjustment.
4. **Additional Scope / approved policy:**
   - **Q01 / Step33:** Project only the currently observed employee detail fields; keep `person.email` at P1, keep terms identifiers/metadata at P1, keep `salary_scheme_code` at P1 (not salary), and omit fields above the actor's effective ceiling. Preserve explicit null/empty/zero/false values for allowed keys; omit hidden keys without replacing them with null/zero. Use one `businessDate` from `as_of` (or company today) for both source and field authorization. Add only the minimum catalog entries required for these observed terms keys; no new capability, scope, SELF grant, or second evaluator.
   - **Q02 / Step34:** Add forward-only published template versions for travel, overtime, and attendance-correction approval effects using the existing DomainEffectHandlerAdapter; one idempotent owning application per case, no second decision, no old-case repair, no approval-state or payroll algorithm change. Overtime approval remains before confirm/settle; correction never rewrites raw punches. Existing noop history remains untouched.
   - **Q03 / Step35:** Make `template_id` an optional exact template-row reference on contract creation; omit/null means no reference, no implicit latest selection, no body copy. Accept only PUBLISHED template rows valid at the command business date; preserve old references after later publication. Reject invalid/unknown/DRAFT/ARCHIVED references with stable validation and zero write. Amend behavior remains unchanged unless the shared validator is required by the exact create path.
   - **Q04 / Step36:** Persist a nullable owner employment reference, validated through PeopleDirectory and never used as actor/approver/permission anchor. Closing a requisition closes only OPEN child openings in the same transaction with `closed_at`; applications/offers/history remain. Closed parents reject new applications; late effects fail closed. Owner clear is allowed; no automatic IAM provisioning or historical deletion.
   - **Q05 / Step37:** Treat course `code`, `plan_id`, `delivery_mode`, `cost_cents`, and `currency` as immutable and reject supplied changes with stable 422; keep current mutable fields. Reuse existing plan read route only where its server capability already permits the caller; do not grant manage or add a new capability in this step. Implement checkout as the existing POST check-in replay path: fill only a null checkout, same value is idempotent, different value 409, reverse time 422, lock the existing row, and preserve audit/minutes/records.
   - **Q06 / Step38:** Map each benefit write UI operation to its corresponding compiled operation and require capability/UI intersection; use company server `as_of` with half-open effective ranges; an employee/date change clears stale selections. Employee picker uses existing employee read scope; benefit references use existing benefit read boundary; payroll run picker remains read-only and does not grant payroll authority. Empty employee-scoped reference candidates remain empty; no fallback to all plans. Do not change payroll algorithms or import invariants in this step.
   - **Q07 / Step39:** Terminal onboarding drafts are released through People-owned storage while preserving history; old idempotency keys replay their original result and cannot attach a new payload. Rehire uses a new key. Terminal cases use an explicit terminal lane. Attach checklist consumption to the existing movement detail/workspace surface, preserve required/WAIVED reason/audit/CSRF, and never provision IAM accounts.
   - **Q08 / Step40:** Notice acknowledgement continues to use the existing `engagement.notice.read` capability and recipient intersection; no new ack capability. History is an object-scoped allowed projection and its absence must not block notice body. Planned and actual timestamps remain distinct; only explicitly scheduled approved revisions are published by an owner command with lock/idempotency/outbox and approved execution identity. Ordinary approved notices are not auto-published.
   - **Q09 / Step41:** Keep zero distinct from null and require explicit scoring fields before publication; approve/reject close the appeal according to the existing case state machine, with forward-only new effects and immutable old snapshots. Bonuses remain manual integer amounts. Compensation uses a forward termination/effective-to fact without rewriting old snapshots or removing overlap protection.
   - **Q10 / Step42:** Preserve separate HR UI read/write duties; do not widen grants. Recruitment COMPANY behavior reuses the existing local scope helper; payroll configuration prepare remains separate from run preparation; feature flags remain reference-only unless an existing live route has an exact approved kill-switch contract; access-review remains service-level unless an existing governance page is explicitly wired. No SELF, wildcard, forced MFA, second IAM, or second role writer.
   - **Q12:** No deployment or persistent fixture writes are authorized by this adjustment. Real closure may run only against a separately run-scoped environment whose current frontend/backend SHAs match the worktree, with explicit nonsecret manifest, secure credentials, session states, worker/queue/download permission, and protected evidence path. The existing long-lived Compose stack remains read-only evidence only.
5. **Invariants:** Preserve actor/session authority, object scope, field ceilings, SoD, CSRF, idempotency, immutable payroll/performance snapshots, UTC/business-date semantics, one writer per table, one IAM/evaluator/role writer, no production writes, no deploy, no reset/seed of the existing stack, and no generated-file hand edits.
6. **Verification:** After actual item-specific approval, each step requires a genuine regression RED, minimum implementation, affected tests/contracts/static gates and independent actual-source review. Already-run isolated tests are draft observations, not approval, completed-step evidence or real acceptance. Unresolved failures remain FAIL/BLOCKED. Q12 remains NOT RUN/BLOCKED until its explicitly authorized current-source run-scoped environment, fixture/authority manifest, sessions and worker/queue/download prerequisites exist.
7. **Approval:** **APPROVED — user explicitly selected “批准 PA-008 Q01–Q10 全部提案”.** Recorded from the user response at `2026-12-13T21:41:51+08:00` (Asia/Singapore) as shown by the session time sample. This unlocks the listed Q01–Q10 policies and exact target families only. It does not authorize Q12 writes/deployment, production data, or any unlisted expansion.

### Conditional-step draft checkpoint — not an implementation acceptance

The following observations are retained because agents had already written conditional-step drafts before the PA-008 approval error was corrected. They are historical draft observations, not completed steps, release evidence or Q12 evidence. The explicit approval recorded in PA-008 supersedes the stop for Q01–Q10, but each step must still pass its own RED/GREEN, contract, static and independent-review gates before it can be marked complete.

- **Q01 / Step33:** **APPROVED for the locked nonreal scope.** The genuine People/IAM REDs were closed with one controller-side `EmployeeFieldProjection::project()` call, compiled nullable parent/metadata handling and the same `as_of` business date for source and authorization. The exact frozen regression set is **46 tests / 569 assertions** (Q01 projection 14/129 plus AsOf/Assignment/AuthorizationScope/ManagementPayslip 32/440). Root also ran a nearby expanded selection at **46/549**; that count is not substituted for the exact frozen 46/569 evidence. Scoped Pint/PHPStan/syntax/diff checks passed; no alias, capability, scope or second evaluator was added.
- **Q02 / Step34:** **PARTIAL / BLOCKED on shared Workflow residuals.** Travel lock ordering and the targeted service behavior are green (focused lock-order 3/24, TravelChange 7/48); `TimeApprovalEffectTest` is **19/313 with one expected failure**: RETURN → resubmit → REJECT reuses the prior APPLIED effect in shared `EffectService::materializeOutcome`, leaving `SUBMITTED`. The dedicated two-case owner/case lock-order risk and MySQL true concurrency remain NOT RUN. The proposed outcome-cycle partition and atomic batch lock changes require a separate adjustment; shared Workflow was not changed.
- **Q03 / Step35:** **APPROVED for source/contract/quality in the locked nonreal scope.** Exact template-row reference behavior, publication-date validation and nullable request/required nullable response are aligned. The Q05 timestamp contract P2 was closed by a genuine **1 test / 4 assertion RED → 1/11 GREEN**: only the two `checked_in_at`/`checked_out_at` YAML patterns changed from double to single backslashes, with Z, `+08:00` and six fractional digits covered. Root’s final contract/API run is **41/515 PASS**; the full contract writer run is **27/370 PASS**. OpenAPI lint/validate/check and generate all exit 0; validate retains 17 existing warnings. Frozen hashes: OpenAPI `88F4ACAEEBF182319E9E507B0F0FD9175DB3DC244B5A1737EA9508B31AC1888A`, generated API `364F85DB4D6A8A4FC422BBC037A88A35858B7D263BF085300D01ED1199F7FA82`, contract test `DC38C7315F72324D905D6AF16F624862A2B2EB47A593A311D28291219B03E57D`.
- **Q04 / Step36:** **APPROVED for source/quality in the locked nonreal scope.** COMPANY, ORG_UNIT and ORG_SUBTREE owner validation remains intact; MANAGED validates real subordinates through `PeopleDirectory`, with null/nonmember rejection and no actor fallback. The frozen fresh set is **37/331** and the recruitment-related combination is **64/566**; a later root selection of four related files was **49/445 PASS**. Owner response is always present and nullable; no workflow/IAM widening or concurrent MySQL claim is made.
- **Q05 / Step37:** **APPROVED for source/quality in the locked nonreal scope.** Immutable course keys reject presence, checkout is idempotent at persisted whole-second precision, and stale checkout/ledger responses cannot overwrite a newly selected session. Backend lifecycle coverage is **41/610 PASS**; the focused frontend training coverage is **40/40 PASS**; root’s frozen frontend build exited 0 and the eight-suite frontend subset was **224/224 PASS**. The earlier root-cwd 401 was a configuration error, not a business RED; an ignored `backend/database/database.sqlite` had a pre-existing file whose mtime changed during the earlier ambiguity and was neither deleted nor restored.
- **Q06 / Step38:** **APPROVED for source/contract/quality in the locked nonreal scope.** Write operations map plan=create, enrollment/transaction=update and reversal=delete; post-prompt authorization, employee/date stale-state clearing, half-open ranges and employee-scoped empty references are guarded. Benefits/object-picker/settings frontend coverage is **120/120 PASS**; backend reference coverage is **6/50**, downstream benefits/payroll **8/64**; OpenAPI typed `AsOf` envelope alignment is included in the **27/370 contract** run. No payroll grant or fallback-to-company candidates were added.
- **Q07 / Step39:** **PARTIAL / BLOCKED by the missing approved terminal withdraw release caller.** People-owned key-first replay, employee mismatch guards, same-key plus `case_id = null` canonical person comparison, RELEASED/late-consume guards, terminal lane and checklist UI are frozen and independently approved. Root ran **51/556 with one failure**, only `test_withdrawn_onboarding_releases_its_draft_for_a_new_rehire_key_without_deleting_history`: the draft remains `PENDING` because no approved Workflow/route/middleware seam calls `releaseForCase()`. Excluding that known blocker, the root set is **50/551 PASS**; UI lifecycle coverage is **31/31 PASS**, scoped ESLint/typecheck/Pint/PHPStan/syntax and CR-aware diff checks pass. The simulated unique-key collision is not real parallel MySQL evidence. No Workflow caller was invented.
- **Q08 / Step40:** **PARTIAL / BLOCKED only for the scheduler branch; safe backend/UI branch APPROVED.** Notice body, recipient ACK, history `allowed` projection and planned/actual timestamps are green at **73/614 backend** and **91/91 frontend** across six suites; the new `NoticeReadSchedule` regression set is **30/30**, with 13 genuine RED cases covering selection/history/close/unmount, saved-plan replacement and exact ACK action gating. Scoped ESLint/typecheck/build and CR-aware diff checks pass. The scheduler still lacks the IAM-owned captured execution identity and after-commit/outbox `NotificationService` seam, so it remains NOT IMPLEMENTED/BLOCKED and no real notification loop ran.
- **Q09 / Step41:** **PARTIAL / BLOCKED on the shared published-template version seam.** Scoring is **4/57 PASS** and compensation is **25/128 PASS**; affected Payroll/Talent coverage is **41/216 PASS**. The combined Talent/Lifecycle/Payroll set is **80/577** with three appeal failures: approval leaves the appeal OPEN, rejection has effect `NONE`, and a new appeal case still uses `workflow.noop`. The existing `WorkflowCaseGatewayService::ensureTemplate()` cannot append a forward published version within the approved target; shared Workflow was not changed.
- **Q10 / Step42:** **PARTIAL / BLOCKED on payroll-configuration policy.** Reference-only flags are **7/7 PASS**, IAM/governance/scope coverage is **37/2322 PASS**, and the expanded Step42 set is **47/2353** with eight payroll-configuration failures. Seven configuration routes still use `payroll.run.prepare,COMPANY`, and COMPANY run preparation alone can create a salary item; no precise configuration capability/resources/operations/field ceiling/role policy has been approved. Recruitment COMPANY scope and service-level access review are approved; no grant, SELF, wildcard, second evaluator or native governance control plane was added.

The conditional drafts touched shared OpenAPI/generated files and unrelated dirty files through formatter side effects. Before the explicit PA-008 approval recorded above, they were unapproved drafts; after that approval they are being reconciled one Q at a time under the target and verification rules. No generated artifact is treated as authoritative until the relevant source change, serialized writer pass, and contract checks are complete. The original locked Step1–32 scope remains accepted, and Q12 remains **NOT RUN / BLOCKED**.

### 2026-12-13 stop checkpoint — conditional work frozen

- **Working tree:** branch `main`, HEAD `054cf2349b5389ff2cc7aeed424cb4e00367f41a`, index empty. The worktree currently has 170 tracked modified paths and 48 untracked paths when counted by `git status --porcelain`; this includes the pre-existing Step1–32 changes, conditional drafts, generated artifacts and evidence files. No reset, clean, staging, commit, push, deployment or persistent database write was performed.
- **B39 verification:** the focused fixture correction itself remains green at 1 test / 16 assertions. The current related lifecycle rerun is **FAIL** at 51 tests / 545 assertions: `OnboardingDraft::STATUS_RELEASED` is undefined in `test_withdrawn_onboarding_releases_its_draft_for_a_new_rehire_key_without_deleting_history`, and `test_terminal_cases_use_an_explicit_terminal_lane_instead_of_pending_approval` still returns `PENDING_APPROVAL`. These failures are recorded as conditional Q07 draft effects, not silently repaired or converted to baseline PASS.
- **Conditional status:** Q01–Q10 are now **APPROVED — EXECUTING** under the explicit user selection recorded in PA-008. Their source/tests/generated diffs remain subject to per-step RED/GREEN, contract/static and independent source-review gates; partial or blocked items above are not accepted as release evidence. Q12 remains separately unauthorized for writes/deployment and remains NOT RUN / BLOCKED.
- **Q12 status:** **NOT RUN / BLOCKED**. The existing long-lived Compose stack remains read-only evidence. No current-source image build, isolated stack startup, fixture/authority write, auth setup, Playwright collection/browser run, worker/queue execution or download was performed. The required current-source SHA pair, complete nonsecret manifest, five real session states, P2/no-cap/foreign-scope facts and report quota job are still absent.

### 2026-12-13 Q12 round-1 read-only recheck

- **Fresh runtime read:** At `2026-12-13T20:15:53.7264406+08:00`, `http://127.0.0.1:5180/v1/health/live` and `/v1/health/ready` returned HTTP 200. Ready reported database/cache/storage/migrations/installation/administrator checks ready and workflow assignees configured. No business endpoint, seed, migration, worker, queue or download was invoked.
- **Source/image identity:** The running project is the long-lived `factoryhr` Compose project on port 5180. The PHP image is `factoryhr/php-app:main-054cf234-20261209T065200Z-cn-deploy`, frontend image is `factoryhr/frontend:main-054cf234-20261209T065200Z-cn-deploy`, `APP_COMMIT` is the baseline SHA but `APP_BUILD_TIME` is `2026-12-09T06:52:00Z`; the worktree is dirty and contains the current uncommitted real spec and payroll parent middleware. Health and matching `APP_COMMIT` do not prove that the running image contains the current worktree.
- **Missing Q12 inputs:** The shell had no `HRMS_FRONTEND_URL`, `HRMS_BACKEND_URL`, `HRMS_STEP32_FIXTURES`, `HRMS_DEMO_PASSWORD` or `DEMO_SEED_PASSWORD`; `frontend/test-results/auth` was missing. No credentials or secret values were printed. The nonsecret snapshot is `C:\temp\q12-round1-discovery.json`.
- **Decision:** Q12 remains **NOT RUN / BLOCKED**. The required current-source isolated build/stack, complete synthetic manifest and authority mapping, five real session states, P2/no-cap/foreign-scope payroll facts, and valid report job with download quota were not available. The existing stack was not used as a substitute, and no attempt was made to create or repair those facts.
- **Final consistency note:** The plan file's own `git diff --check` is clean and the index remains empty. A repository-wide `git diff --check` still reports trailing-whitespace findings in pre-existing/conditional frontend dirty hunks (including `ContractWorkspacePage.vue` and `frontend/src/modules/platform/labels.ts`); this is recorded as a worktree cleanliness issue, not silently reported as a global clean gate. No formatter was run after the stop checkpoint because formatter scope had already crossed unrelated dirty files earlier.

### 2026-12-13 approved execution — fresh combined checkpoint

- **Backend current-source command:** From `backend` cwd, `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never` over TimeApprovalEffect, EmploymentContractApi, RequisitionOwnerClose, TrainingLifecycle, TrainingLifecycleWrites, BenefitReferencePicker, NoticeReadPublication, PerformanceResultSnapshot, Compensation and the four Step42 boundary files returned **184 tests / 3,832 assertions / 14 failures**, exit 1. The failures were one Time RETURN→resubmit→REJECT residual, three performance-appeal residuals, eight payroll configuration/run-preparation boundary failures, and two recruitment COMPANY helper failures. This is a combined FAIL, not a whole-worktree PASS.
- **Independent focused evidence:** Q03 EmploymentContractApi plus ContractWorkspace backend: 15 tests / 186 assertions PASS. Q05 TrainingLifecycle plus TrainingLifecycleWrites: 41 tests / 610 assertions PASS; frontend ContractWorkspace plus TrainingWorkspaceTabs: 69 tests PASS. Q06 BenefitReferencePicker: 6 tests / 50 assertions PASS; the frontend source was still failing `BenefitsPage.vue:525` TS2339 and stale-operation/selection tests at the review snapshot.
- **Later fresh source checkpoint:** Q01/FieldPolicy plus LifecycleCaseList/OnboardingCaseCommand from `backend` cwd is **32 tests / 278 assertions / one failure**, only the immediate withdrawal reservation-release assertion. Formal frontend `vue-tsc -b` returned exit 0 after the Q06 repair. Q06's final independent 120-test frontend run is green; Q05's base 40-test frontend run is green but its in-flight checkout P2 remains under repair. These later observations supersede the earlier Q06 type error, not the combined backend FAIL or blocked terminal/appeal/config branches.
- **Q12 fresh read-only result:** The current real spec SHA-256 is `75959616d1f96ca6fc478b4481f5b2ab9d8dc1012e580ff589c75897faa4235c`; the management-payslip parent middleware SHA-256 is `4aee8692b5a8fade6c6c96701f13a42648a93cd9ac050df6ce1f40b31daba55f`. Required frontend/backend/fixture/password environment inputs are absent, `frontend/test-results/auth` is missing, and the healthy long-lived images still carry build time `2026-12-09T06:52:00Z`. Current-source isolated database/storage/queue identities, five real actor sessions, complete nonsecret authority/fixture manifest, P2/no-cap/foreign-scope payroll facts, and a valid completed report job/download quota are unavailable. **Q12 NOT RUN / BLOCKED**; no build, startup, fixture write, worker or real download was performed.
- **Acceptance rule:** Independent reviews and the within-target fixes remain in progress. Shared Workflow effect/template, notice execution-identity/after-commit seams and any new payroll configuration capability require a separate exact adjustment; generic continuation has not authorized them. No staging, commit, push, destructive cleanup, deployment or production-data write was performed.

### 2026-12-14 PA-008 closure checkpoint — current-source nonreal verification

- **Q01 / Step33:** The frozen exact evidence remains **46 tests / 569 assertions** (Q01 projection 14/129 plus the four related groups 32/440). Root's current nearby selection, which used a different AsOf/assignment file mix, was **46/549 PASS**; it is recorded as a separate current check rather than substituted for the frozen count. The frozen projection/controller/authorizer hashes remain `95097CC5...C606A24`, `A87DF392...D470F19` and `4C9B636F...0EBE82`.
- **Q02 / Step34:** Root's current Time selection was **26 tests / 361 assertions / one failure**, the same shared `EffectService::materializeOutcome` RETURN → resubmit → REJECT residual (`SUBMITTED` instead of `REJECTED`). Travel lock-order and service regressions remain green at focused **3/24** and **7/48**. No shared Workflow fix or MySQL concurrency run was performed.
- **Q03 / Step35 and contract synchronization:** Root ran `OpenApiSchemaContractTest.php` plus `EmploymentContractApiTest.php` at **41/515 PASS**. The full contract writer run is **27/370 PASS** with zero success-schema, error-set and capability violations across 450 operations. `openapi:generate`, `openapi:lint` (350 paths/450 operations), `openapi:validate` (17 existing warnings) and `openapi:check` all exit 0. The Q05 timestamp P2 had genuine **1/4 RED → 1/11 GREEN** and only the two YAML patterns changed. Final hashes are OpenAPI `88F4ACAEEBF182319E9E507B0F0FD9175DB3DC244B5A1737EA9508B31AC1888A`, generated API `364F85DB4D6A8A4FC422BBC037A88A35858B7D263BF085300D01ED1199F7FA82`, and contract test `DC38C7315F72324D905D6AF16F624862A2B2EB47A593A311D28291219B03E57D`. The generated diff in `.scratch/q03-contract-reference/generated-final.diff` contains source-driven changes from other approved steps; those changes were preserved and not hand-edited or rolled back. The timestamp regex change is not represented in TypeScript, so the generated hash correctly remains unchanged.
- **Q04 / Step36:** Root's current four-file recruitment selection is **49/445 PASS**; the frozen acceptance evidence remains **37/331** and recruitment combination **64/566**. MANAGED subordinate validation, nullable owner response and no actor fallback remain source-review approved.
- **Q05 / Step37:** Backend lifecycle is **41/610 PASS**. The focused training frontend set is **40/40 PASS**; the frozen eight-suite frontend selection is **224/224 PASS**. Root's `vue-tsc -b && vite build` with `VITE_API_MODE=http` exits 0. The earlier root-cwd 401 remains a setup error, and the ignored `backend/database/database.sqlite` mtime ambiguity is disclosed; it was not deleted or restored.
- **Q06 / Step38:** Benefits/object-picker/settings frontend coverage remains **120/120 PASS**; backend reference **6/50** and downstream benefits/payroll **8/64** remain green. The typed `AsOf` reference contract is included in the current **27/370** contract evidence. No payroll grant or company-wide fallback was added.
- **Q07 / Step39:** Root reran the six-suite lifecycle/import/PII/workflow selection at **51/556**, with exactly one failure: withdrawal leaves the draft `PENDING` because no approved production caller invokes `releaseForCase()`. Excluding that known P1 blocker is **50/551 PASS**. Checklist/detail/workspace UI is **31/31 PASS**; root's lifecycle UI tests are **31/31**, scoped ESLint is 0, and the frozen People service/test hashes are `04BFBF3F...FE21E5` and `1704C95B...130B53`. The creating-hook race test is a unique-winner simulation, not real parallel MySQL evidence. No Workflow route, middleware or caller was added.
- **Q08 / Step40:** Root reran the Notice backend set at **73/614 PASS** and the six affected frontend suites at **91/91 PASS**. `NoticeReadSchedule` is **30/30**, including 13 genuine RED cases for selection/history invalidation, composer saved-plan replacement and exact ACK action gating. Root's scoped ESLint, typecheck/build and CR-aware diff checks pass. `NoticesPage.vue`, `NoticeReadSchedule.spec.ts` and the compatibility fixture hashes are `5F23A6A9...7B900BC`, `87E35726...5A9DA59C` and `D15A9D00...A29201`. The scheduler execution identity and after-commit/outbox seam remain unimplemented and blocked.
- **Q09 / Step41:** Scoring **4/57**, compensation **25/128**, and affected Payroll/Talent **41/216** remain green. Combined Talent/Lifecycle/Payroll is **80/577** with the three appeal failures; the shared forward published-template seam remains outside this adjustment.
- **Q10 / Step42:** Reference-only flags are **7/7**, IAM/governance/scope is **37/2322**, and the expanded boundary set is **47/2353** with eight payroll-configuration failures. The exact configuration capability/resources/operations/field ceiling/role policy is not approved; no substitute grant or evaluator was added.
- **Static and contract checks:** Root's explicit PHP syntax checks (38 paths), scoped Pint (38 paths) and PHPStan (34 production paths) exit 0. `capability:audit` and `arch:test` exit 0, retaining seven known nonblocking dynamic-table warnings. Frontend scoped ESLint and the production build exit 0. Global diff-check is not claimed clean because unrelated dirty frontend CRLF/trailing-whitespace differences remain; the affected Q07/Q08 and contract targets pass scoped/CR-aware diff checks. No full `gate:all`, full frontend unit matrix or real browser/API/worker/DB closure was run.
- **Q12:** Still **NOT RUN / BLOCKED**. The required `HRMS_FRONTEND_URL`, `HRMS_BACKEND_URL`, `HRMS_STEP32_FIXTURES`, `HRMS_DEMO_PASSWORD`, `DEMO_SEED_PASSWORD` and `frontend/test-results/auth` are absent. The long-lived stack evidence does not prove current-source parity, and no current-source build/up, fixture or authority write, authentication setup, migration, seed, worker, download or business endpoint was attempted.
- **Safety boundary:** No index entry, commit, push, deploy, reset, clean, seed, migration apply or persistent database write was performed. The only plan-file mutation in this checkpoint is this evidence/status record.

### 2026-12-14 blocker root-cause checkpoint — additional adjustment required

The following five residuals were traced against the current source and existing regression tests. This checkpoint is diagnostic only; no shared Workflow, IAM, scheduler, notification or payroll capability code was edited.

- **Q02 / shared outcome identity:** `EffectService::materializeOutcome()` currently reuses an existing non-reversal effect by `case_id + effect_type` (`backend/app/Modules/Workflow/Services/EffectService.php:199-224`) without distinguishing `decision_id`. A RETURN can therefore leave an APPLIED, business-no-op outcome that is reused by a later REJECT after resubmit; the owner is not called again and the case remains `SUBMITTED`. The minimum adjustment is a Workflow-owned outcome identity/idempotency partition using decision/cycle semantics, preserving old effects, decisions and snapshots. The separate Travel two-case deadlock window requires a Workflow-owned atomic multi-case prelock/batch command; the Time adapter cannot lock Workflow models directly. Creation/duplicate lock-order risks and real MySQL concurrency are a further separately bounded choice.

- **Q07 / terminal release caller:** `CaseService::withdraw()` (`backend/app/Modules/Workflow/Services/CaseService.php:168-210`) changes the case and calls `materializeOutcome()`, but the onboarding template has no `outcome_effect_type`, so `OnboardingDraftService::releaseForCase()` has no production caller. The same release is absent from the HTTP `WorkflowCommandService` path and the non-HTTP `CaseCommandService`/`WorkflowCaseAdapter` cancel path. The precise RED remains `OnboardingCaseCommandTest::test_withdrawn_onboarding_releases_its_draft_for_a_new_rehire_key_without_deleting_history`: `PENDING` remains reserved instead of `RELEASED`. Two alternatives require an explicit choice: (A) a narrowly gated Workflow-to-People contract call from the common withdraw seam, or (B) a Lifecycle-owned outcome effect and handler with an approved execution-actor rule. Either must cover both withdraw paths, preserve the case/task/instance transaction, draft row lock, release audit, idempotency replay, encrypted history and late-consume guard.

- **Q08 / scheduled publication:** There is no Notice schedule command/job/owner runner in `bootstrap/app.php`, `routes/console.php` or the Engagement jobs. `NoticeGovernanceService::publish()` is the only state transition, while `NotificationService::notify()` can attempt the external provider inside the caller's outer publication transaction (`backend/app/Modules/Engagement/Services/NotificationService.php:74-155`). There is no approved background Principal or automatic outbox consumer. A new adjustment must choose a narrowly bounded Engagement scheduler surface, a non-fabricated execution identity policy, and an after-commit/outbox delivery seam. It must keep publish's existing approval/current-revision/lock/snapshot/audit path, never invent MFA/session/privileged actors, and prove due-only, replay/multi-worker claim, rollback, provider-failure retry and receipt idempotency. No real worker or MySQL/Redis evidence is available in the current environment.

- **Q09 / appeal template and outcome:** `WorkflowCaseGatewayService::ensureTemplate()` returns any latest PUBLISHED template without comparing the requested definition (`:66-90`), and `createCase()` selects the latest published version (`:38`, `:134-142`). `PerformanceService::ensureAppealTemplate()` still declares `workflow.noop` (`:355-378`), and no appeal close handler is registered. This causes the three stable RED assertions in `PerformanceResultSnapshotTest.php:154,188,227`. The minimum adjustment is an explicit Talent opt-in forward-published-template port/version command; default `ensureTemplate()` and `latestTemplateId()` must retain their current reuse semantics. The new appeal definition must include a close type and outcome effect, preserve old template/case snapshots and old APPLIED noop effects, and handle concurrent version allocation under the existing immutable template/role-reference constraints.

- **Q10 / payroll configuration policy:** Seven catalog configuration routes (`backend/routes/api.php:1429-1473`) and `PayrollCatalogController::definition()` (`:351-361`) use `payroll.run.prepare` anchored at COMPANY. The compiled `CapabilityCatalog` contains run preparation and statutory parameter capabilities, but no precise salary configuration capability/resources/operations/field ceiling/role policy. The boundary test therefore correctly remains RED: COMPANY run preparation alone can create a salary item, and route middleware still advertises the substitute. A separate adjustment must explicitly choose the capability code, resource names, operations, anchor/scope, field profile, role grants and SoD relationship; no implementation may guess or replace it with `payroll.parameters.manage`.

- **Approval boundary:** Until the user selects the exact option for each item, Q02, Q07, Q08 scheduler, Q09 and Q10 remain `PARTIAL / BLOCKED`. Q12 remains `NOT RUN / BLOCKED` independently; none of these diagnostic findings authorizes build/up, worker, seed, migration, persistent database, browser or real endpoint execution.

### 2026-12-14 additional adjustment selections

- **Q02-A approved:** implement only the Workflow-owned outcome identity/idempotency partition for RETURN/REJECT cycles. Preserve old effects, decisions and snapshots; do not implement the separate Travel batch prelock or claim real MySQL concurrency.
- **Q07-A approved:** wire `OnboardingDraftStore::releaseForCase()` from the common `CaseService` withdraw seam under a narrow onboarding/draft condition, covering both HTTP and non-HTTP cancel callers without adding a route, capability, migration or generic Workflow effect.
- **Q08 scheduler approved policy:** use an IAM-owned non-human execution context with initiator/executor separation; do not create a login user, privileged permanent account, SELF business grant, synthetic MFA/session or client-trusted capability. Use a revision-keyed after-commit job: the publication transaction records the notice/revision intent, after commit dispatches a job carrying only the notice/revision key, and the job uses the existing notification ledger/provider idempotency. Keep `NoticeGovernanceService::publish()` as the single state transition and preserve approval/current-revision/recipient/lock/snapshot/audit guards. This selection authorizes only the minimum Engagement scheduler/runner, the narrow IAM execution-context contract/adapter and the after-commit job/ledger seam; it does not authorize a generic scheduler principal or other background business actions.
- **Q09 approved:** implement only a Talent/Performance opt-in forward published-template version seam. Default `ensureTemplate()` and `latestTemplateId()` reuse behavior remains unchanged; old noop templates/cases/effects remain immutable. The new appeal version uses a close effect and outcome effect, with concurrent version allocation guarded by existing immutable template and role-reference rules.
- **Q10 remains awaiting policy:** no capability code, resources, operations, anchors/scopes, field profile, role grants or SoD pair have been selected, so no payroll configuration authorization code may be changed.
- **Q08 schema decision approved:** add one Engagement-owned forward-only `notice_publication_intents` table to persist the human authorization evidence and scheduler lifecycle separately from notice revisions. The approved minimum is `notice_id`, `revision_no`, `initiator_user_id`, `initiator_auth_version`, `authorized_at`, `planned_publish_at`, lifecycle status, cancellation fields, execution timestamp, attempts, last error and timestamps, with a unique `(notice_id, revision_no)` key and a due-work `(status, planned_publish_at)` index. This does not add a capability, role, grant, user, SELF authority or generic background principal. Real worker/MySQL/Redis evidence remains blocked.

### 2026-12-14 Q10-A policy selection and implementation boundary

The user selected and confirmed the following exact payroll-configuration policy after the read-only route, catalog, role, lifecycle and field-ceiling review:

- Add two code-owned capabilities, both anchored only at fixed `COMPANY` and capped at `P2_SENSITIVE`:
  - `payroll.configuration.manage`: create payroll items, append item versions, retire items, create schemes, create rule drafts and retire rule versions.
  - `payroll.configuration.publish`: publish a validated payroll rule version.
- Use the existing `payroll_configuration` resource family for both capabilities; the operation lists above are the executable action split. The existing `payroll.run.prepare` capability remains the authority for payroll-run creation, input locking, calculation, cancellation and run-scoped work.
- Add `payroll.configuration.manage` to the existing `PAYROLL_SPECIALIST` role at `COMPANY`; add `payroll.configuration.publish` to the existing `PAYROLL_APPROVER` role at `COMPANY`. Do not add a new role, user, wildcard grant, SELF grant, dynamic COMPANY resolver or second IAM writer.
- Replace the seven catalog route gates and `PayrollCatalogController::definition()` capability metadata with the selected configuration capability per operation. Keep catalog reads and existing run/export grants unchanged in this adjustment. Do not infer a policy change for `payroll.export`, `payroll.payslip.read`, `POST /payroll/runs`, `anchor_mode` BINDING/DYNAMIC wording, or object-level creator/publisher SoD; those remain separate residual decisions.
- Keep field output and existing payroll projection behavior unchanged in Q10-A. The selected `P2_SENSITIVE` ceiling applies to the new capability metadata and grants; no new formula/AST/amount/base-salary field matrix, export behavior, or read projection is invented here.
- Required verification is TDD: first prove that run-preparation-only and statutory-parameter-only actors cannot write the catalog, then prove specialist manage operations and approver publish operation, reject specialist rule publication, cover route metadata/compiled capability/role parity, and run scoped capability, architecture, PHPStan, Pint and diff checks. SQLite tests are authorization and transaction evidence only; no real MySQL/worker/browser evidence is claimed.

This supersedes the earlier diagnostic line that Q10 had no selected policy; the older root-cause entries remain as chronology.

### 2026-12-14 PA-008 final closure checkpoint — post-fix scoped verification

- **Q02-A:** PASS on the approved Workflow outcome identity seam. Focused result: **42 tests / 535 assertions**. Same-decision replay and null-decision reuse remain idempotent; RETURN → resubmit → REJECT receives a distinct outcome effect. Real MySQL concurrency and the separate Travel multi-case prelock adjustment were **NOT RUN**.
- **Q07-A:** PASS on the approved terminal withdraw caller seam. Focused result: **46 tests / 459 assertions**. HTTP withdraw and non-HTTP adapter cancel share the strict positive onboarding draft release condition. Real concurrent release evidence was **NOT RUN**.
- **Q08 / Step40:** PASS on the approved scheduler/runner and notification after-commit seam. Scheduler result: **22 tests / 90 assertions**; broad Q08 selection: **70 tests / 2,525 assertions**. The final implementation includes the Engagement-owned intent table, IAM-owned non-human execution context, current-session/MFA/auth-version checks, explicit approved/current-revision/payload guards, CompanyBusinessDate authorization dates, earliest exclusive `valid_to`, delayed due dispatch with a key-only job, SCHEDULED/FAILED-only cancellation with RUNNING race protection, persisted evidence revalidation, provider after-commit dispatch and retryable ledger behavior. Contract subset: **34 tests / 5,103 assertions**; combined scheduler/contracts rerun: **56 tests / 5,193 assertions**. Real worker, MySQL and Redis execution were **NOT RUN**.
- **Q09 / Step41:** PASS on the forward-only appeal template version seam. Installer regression: **3 tests / 74 assertions**. Legacy template, case snapshot and APPLIED noop effect remain unchanged; the installer appends the close-effect version and new cases select it. Real PostgreSQL race evidence was **NOT RUN**.
- **Q10-A / Step42:** PASS on the approved payroll configuration authorization policy. Combined Q09/Q10 selection: **17 tests / 148 assertions**; the focused payroll boundary suite is **14 tests / 74 assertions**. `payroll.configuration.manage` and `payroll.configuration.publish` use the approved generic actions, fixed COMPANY anchor, P2 ceiling and existing PAYROLL_SPECIALIST/PAYROLL_APPROVER roles. Seven catalog write routes, controller command metadata, OpenAPI and generated artifacts are synchronized. Existing run/export/payslip/parameters behavior and field projections were not changed by Q10-A.
- **Shared static/contract gates:** Scoped PHPStan reports no errors for Q08/Q09/Q10 production paths; scoped Pint and affected `git diff --check` pass. `capability:audit` passes. `arch:test` passes with seven known nonblocking dynamic-table warnings. OpenAPI lint passes at **352 paths / 452 operations**; OpenAPI validation exits 0 with 17 pre-existing Redocly warnings; action generation reports **38 pages / 210 page actions / 49 service actions / 49 explicit write gaps / 0 owned capability gaps**. Workspace-wide diff-check remains unclaimed because unrelated dirty frontend CRLF/trailing-whitespace changes are preserved.
- **Q12:** **NOT RUN / BLOCKED.** No current-source build/up, migration, seed, persistent database write, authentication setup, real worker, Redis, browser, API or business endpoint was run. The long-lived Compose stack is not current-source isolated and does not provide the required fixture, authority, session/MFA/grant and download inputs.

## 8. Plan Review and Execution Handoff

- [x] 用户原批准 Step 1–32 的非条件范围，后于 `2026-12-13T21:41:51+08:00` 明确批准 PA-008 Q01–Q10 的列出政策；额外范围仍未批准。
- [x] 选择 subagent-driven-development 执行方式；共享 OpenAPI/registry/生成文件未由并行写入冲突扩大。
- [x] Q12 环境可达性已只读复核：长驻 Compose 服务 healthy、health endpoints 200；历史合成账号登录结果不替代当前五份 session states。运行镜像不是当前工作树源码，缺少完整 fixture/authority manifest、P2 对照和 quota job，未获当前源码隔离栈创建授权，因此 Q12 真实闭环保持 NOT RUN/BLOCKED。
- [x] 第一批次只按 Step 1–32 执行；之后用户明确批准 PA-008 Q01–Q10，逐项验收正在进行；Q12 真实闭环仍 NOT RUN/BLOCKED。
- [x] 已形成按用户结构的最终结果：Implementation Result / Changed Files / Completed Steps / Verification Result / Remaining Risks / Final Summary。

**Historical initialization handoff:** The original plan-creation handoff below is retained as chronology; its initial approval-wait state is superseded by the current Status and execution records above. Current handoff: locked nonreal Step 1–32 scope verified; Q01–Q10 approved and under per-step acceptance, with shared-scope residuals explicitly blocked; Q12 NOT RUN/BLOCKED. No staging, commit, push, deploy, or production-data write.

### PA-004 — Step 11 既有审批正向 fixture 的 UI grant（APPROVED）

1. **Original Plan:** Step 11 只修改 `ContractWorkspacePage.vue`、`MovementDetailPage.vue`、`ContractWorkspace.spec.ts`、`movementDetail.spec.ts`；合同新建与异动审批入口同时消费 capability 和已编译 UI operation。
2. **New Finding:** `MovementDetailPage` 新增 `people.movement/approve` 门禁后，既有正向审批回归位于 `frontend/tests/unit/MovementWorkspace.spec.ts`，其 `mountDetail()` 没有 UI grant，导致原本验证“待处理人可审批”的测试在新门禁下变成假失败。Step 11 review 另发现 ContractWorkspace 负例清空所有 UI grant 会被外层 read gate 掩盖，且 movement 负例只验证渲染没有验证 direct decide；这些测试不足以证明入口与执行双门禁。
3. **Why Adjustment Is Needed:** 不补既有正向 fixture 无法保持原审批行为；不修测试隔离则 capability-only/UI-only 负例可能因页面整体不可见而假绿，也不能证明 direct `decide()` 不发请求。
4. **Additional Scope:** 增加 `frontend/tests/unit/MovementWorkspace.spec.ts`，仅为既有正向审批 fixture 设置精确 `people.movement` `approve` grant；在原 Step 11 测试文件中保留并强化 capability-only、UI-only、both 以及 direct decision zero-POST / `workflow.canDecide=false` 负例。不得修改 production 以外的 manifest/action/registry/generated/backend/API/role 文件。
5. **Invariants:** UI grant 只控制入口可见性和客户端执行门禁，不替代 server capability、workflow task context、scope 或 SoD；不新增 grant、角色或权限目录内容；既有审批 API、状态机和 actor/subject 不变。
6. **Verification:** Step 11 focused suites plus affected `MovementWorkspace.spec.ts` must first show the missing-grant RED, then GREEN; scoped lint/typecheck and CR-aware diffcheck must pass. Review must confirm no production bypass and no masked read-gate negative.
7. **Approval:** 用户于 2026-12-11T16:52:10+08:00 选择“批准额外测试修正（Recommended）”，批准仅增加上述测试文件范围。
