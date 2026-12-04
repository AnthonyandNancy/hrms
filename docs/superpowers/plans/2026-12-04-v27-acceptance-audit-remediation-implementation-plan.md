# Implementation Plan

## V2.7 后台验收审计整改

> 2026-12-04 · 已批准执行。工作树分支为 codex/v27-acceptance-remediation。

**基线** `main@daf0e711`。审计环境运行 `ee5924b0`，随后合入公告整改的 `f63afc42`。现有健康探针返回 `200`。调查阶段的 OpenAPI lint 报告 347 paths / 445 operations。登录后写入、审批和当前构建浏览器验证均为 **NOT RUN**。 [审计原文](../../../output/audit-report/acceptance-audit-2026-12-04.md) · [公告整改签核](../../implementation/v27/notice-lifecycle-signoff.md)

**技术栈** Laravel 13、PHP 8.4、MySQL、Redis、OpenAPI 3.1、Vue 3、TypeScript、Pinia、Element Plus、Vitest、Playwright。

## 1. Goal

### 修改目标

- 恢复从新安装到角色配置、业务提交、普通审批人审批和域数据生效的闭环。安装员能进入后台完成配置，业务提交者能收到明确的配置错误并重试。
- 修复异动入职的字段校验、草稿姓名和标题，以及旧 HTTP 适配器的三个错误默认值。
- 完成审计已列出的治理展示、公告工作台、招聘预算、会话列表和移动端整改，逐项记录验收证据。

### 范围边界

- 保留现有模块所有权、单一 IAM 评估器与角色写入口、已发布模板快照、Workflow 状态机、薪资算法与历史、公告快照、管理 actor 和员工 subject 的独立语义。员工生效流程继续由 Lifecycle effect 写业务事实，账号配置仍在 IAM。
- 员工自助、SaaS 控制面、新页面目录、通用本地化框架、共享 UI 重构、生产发布和全量验收矩阵属于本次范围之外。遵循 `AGENTS.md` 的 V2.7 验证与前向迁移规则。
- 本文件是评审交付件。源码、测试、契约及执行记录的变更从用户确认后开始。Step 3 的授权规则以评审接受的 ADR 为前置。涉及额外文件或范围变化时使用文末 Plan Adjustment。

### 成功标准

- 独立 MySQL/Redis 栈中，新装只有安装管理员和参考数据。未配置时，适用业务提交返回合同约定的 `409` 和中文恢复提示。使用现有 IAM 写入口显式配置后，普通审批人完成首位员工审批，并能核对待办、决策和生效证据。
- 授权快照历史保留，当前绑定可以继续编辑。异动草稿可保存，授权读者能看见姓名。金额缺失、零金额、合同未知、账号标志和角色各自表达真实状态。
- S2、S3、S4 各项均有代码变更或有据可查的处置。应用、契约和生成物一致，真实验证记录可追溯到构建及环境。

## 2. Current Understanding

- `hrms:install` 创建一个 `SUPER_ADMIN`。员工快捷入职经 `EmployeeController::onboard()` 转入 Lifecycle，异动入职调用 `LifecycleController::onboarding()`，招聘需求和公告各自通过 Workflow 契约开案例。几个入口会在同一命令中建案并提交。现有 `CaseService::resolveAssignees()` 查当前有效 `HR_ADMIN` 成员，真实通用审批路由还要求有效的具体 `CASE` 授权。预置角色按现存案例要求绑定参数，造成首装配置依赖环。CLI 可以写入成员关系，但空 `anchor_id` 无法成为有效 CASE 授权。
- `AuthorizationSnapshot::replay()` 复制角色绑定及锚点，变更 `auth_version` 并保留 `binding_key`。`UserRoleBindingService::list()` 返回当前与历史授权。抽屉把整个响应当成单一的绑定身份集合，快照重放后读失败。
- `CaseService::createTasksForNode()` 在首次提交和节点推进时运行。零 pending task 触发事务回滚和 `422 fields.assignee`。API 已有 `ConflictException`，前端传输层也保存 `data.reason` 和 `request_id`。页面消费代码各自处理，部分路径丢失上下文。
- `MovementFormDrawer` 将驼峰 model 映射到 API JSON。People 将入职草稿个人资料加密保存，Workflow 和 Lifecycle Intent 只保存草稿引用。异动列表尝试从 Intent JSON 取姓名，详情依赖任职记录，新人草稿尚无任职。Workflow 通用模板 `onboarding.request` 与管理入口 `lifecycle.onboarding` 均存在。
- 现有薪资、用户管理及合同模块使用各自的真实投影。S2-9–S2-11 来自旧适配器 `normalisePayrollLines`、`normaliseAdminUser` 和 `normaliseEmployeeDetail`，本次调用搜索未发现现行生产页面使用这三个旧方法。
- 公告合并版已修复服务端分页筛选、修订保护、保存后提交和部分状态投影，默认受众视图、重复摘要和独立申请/生效状态仍在审计范围。现行 404 源码含正文和返回入口，按 S3-9 先验证当前构建。IAM 有一个独立本地文案计划，合并范围以本次审计涉及的展示为准。 [IAM 本地计划](2026-12-04-v27-iam-authorization-ceiling-r07-evidence-localization-implementation-plan.md) · [业务规则](../../07-business-rules.md) · [ADR-0017](../../adr/0017-production-install-baseline-and-mfa-login.md) · [ADR-0042](../../adr/0042-v27-iam-resource-catalog-and-role-governance.md) · [ADR-0043](../../adr/0043-v27-iam-binding-validity-utc-calendar-dates.md)

## 3. Implementation Steps

### Step 1 · 恢复角色绑定读写入口（S2-6）

#### Target

- `backend/app/Modules/IAM/Services/UserRoleBindingService.php` 的 `list()`、`membersForRole()` 和 `bindingPayload()`。
- `docs/openapi/openapi.yaml`、`docs/openapi/iam.yaml` 的 `UserRoleBindingRow` 和共享成员响应。生成 `frontend/src/generated/api.ts`。
- `frontend/src/modules/platform/components/UserRoleDrawer.vue`、`RoleMembersDrawer.vue`。
- `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`、`frontend/tests/unit/v27UserRoleBindings.spec.ts`、`v27RoleMembersDrawer.spec.ts`。

#### Current Behavior

一个绑定的多个授权代次可以分布于 `current` 和 `history`，响应缺少可区分代次的字段。抽屉在合并后的数组上检查 `binding_id` 唯一。

#### Change

- [ ] 扩展现有测试，通过正式绑定写入口触发授权重放，断言同一 `binding_id` 有两个不同代次。前端从该响应载入，保留历史并能编辑当前行。
- [ ] 在只读 DTO 暴露整型 `auth_version`，校验当前集合的 `binding_id` 唯一并按 `[binding_id, auth_version]` 拒绝重复版本。历史渲染使用组合键。PUT 和角色成员写入继续传原有 `binding_id`、`expected_version` 和 `catalog_version`，沿用现有事务、权限上限和职责分离校验。
- [ ] 重新生成契约类型。前后端同构建发布，避免旧强校验器把新字段视为坏数据。

#### Reason

授权关系标识和历史快照标识服务于不同读写用途。按代次区分既能恢复编辑，也能保留审计来源。

#### Risk

历史或当前集合中真正重复的记录仍需拒绝编辑。错误的历史处理可能影响角色成员列表或把写操作指向旧快照。

#### Verification

- [ ] 跑上述后端和 Vitest 文件，覆盖同 ID 跨代次、同代次重复、真实坏 DTO、过期和计划中绑定、版本冲突及写入权限否决。
- [ ] 浏览器通过一次实际授权变更重新打开用户角色抽屉和角色成员抽屉。比对数据库绑定历史、活动代次和下一次写入结果。

### Step 2 · 统一审批冲突和前端反馈（S2-2–S2-5、S3-12、S3-13）

#### Target

- `backend/app/Modules/Workflow/Services/CaseService.php` 的 `createTasksForNode()`，复用 `backend/app/Shared/Exceptions/ConflictException.php`。更新 `docs/openapi/openapi.yaml` 中受影响的创建、提交和决定操作与生成类型。
- `frontend/src/api/errors.ts`、`http.ts`、`resourceClient.ts`。消费者为 `EmployeeCreateDrawer.vue`、`MovementFormDrawer.vue`、`MovementDetailPage.vue`、`RequisitionFormDrawer.vue`、`NoticesPage.vue` 和 `NoticeComposer.vue`。审批中心详情使用同一错误映射。
- 扩展 `backend/tests/Feature/Workflow/CommandsTest.php`、`backend/tests/Feature/Lifecycle/OnboardingCaseCommandTest.php`、`backend/tests/Feature/Talent/RecruitmentWorkspaceTest.php` 和 `backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` 的适用路径。

#### Current Behavior

没有可用待办时返回字段错误，业务表单无法将它映射到可编辑控件。通用错误缺失响应体时，两个 HTTP 适配器的状态回退不同。部分页面重复显示动作错误或转发英文后端文案。

#### Change

- [ ] 增加红测，断言缺审批人的提交与后续推进都返回以下契约。并行覆盖真实输入错误的 `422`、相同提交键的可重试性以及失败事务后无多余案例、待办或决策。
- [ ] 在原失败点抛 `ConflictException`，设置唯一 reason `WORKFLOW_ASSIGNEE_UNRESOLVED`。保留现有事务边界及其他错误。对 `/v1/employees/onboard`、`/v1/lifecycle/onboarding`、`/v1/cases`、`/v1/cases/{id}/submit`、`/v1/cases/{caseId}/decisions`、`/v1/recruitment/requisitions`、`/v1/engagement/notices/{notice}/submit` 及确认可达该分支的已登记操作逐项核对错误契约。
- [ ] `errors.ts` 优先映射稳定 reason，文案为“当前审批节点没有可用审批人。请联系管理员检查审批配置后重试。”动作区按 submit、withdraw、decide 各自展示错误。两个客户端采用一致的 HTTP 状态回退，读取响应体请求编号，若缺失且响应头可用则取 `X-Request-Id`。表单原字段错误仍可聚焦对应输入。

```json
{
  "code": "CONFLICT",
  "data": { "reason": "WORKFLOW_ASSIGNEE_UNRESOLVED" }
}
```

#### Reason

修改表单字段无法解决人员配置问题。稳定 reason 能让页面给出相同恢复动作，也能保留机器可读语义。

#### Risk

部分调用方先处理通用 `CONFLICT`，容易覆盖专用提示。对外掩蔽的越权对象仍按后端 404 语义展示。调整缺响应体的回退时需覆盖 500 和 503，避免错误分类扩大到无关路径。

#### Verification

- [ ] 后端验证 API 状态、reason、request_id、事务和幂等。浏览器验证四个审计入口在触发位置只显示一次提示，保留原表单输入。
- [ ] 复验经理审批、案例成员、委派、改派、Offer、绩效申诉、员工资料变更及薪资审批的现有路径。OpenAPI lint、validate、生成与检查都需运行。

### Step 3 · 首装后的普通审批人授权闭环（S2-1）

#### Target

- 拟新增 `docs/adr/0046-first-install-assigned-case-approval.md`，提交评审时以仓库下一个可用 ADR 编号为准。关联 ADR-0017、0038、0042、0043。
- IAM 的 `RoleTemplateCatalog.php`、`UserRoleBindingService.php`、`AdminProtectionGuard.php`、`UserAdminController.php`、`RoleAdminController.php`、`AuthorizationPreviewController.php` 和 `IamAssigneeDirectory.php`。用户/角色成员抽屉和 `SystemUsersPage.vue` 消费相同参数规则。
- IAM 的 `EloquentAuthorityBindingRepository.php`、`EloquentPrincipalAuthorityReader.php`、`PermissionProjection.php` 与拟新增的 `backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php`。该类集中生成现有三处消费者共用的 CASE 授权输入。
- Workflow 的 `AssigneeDirectory.php`、`EloquentCaseMembershipDirectory.php`、`CaseService.php` 与 `backend/app/Shared/Authorization/Contracts/CaseMembershipDirectory.php`，以及现有 provider 和该契约的测试替身。复用实际任务、当前节点和模板快照。业务域继续通过现有端口调用。
- `InstallCommand.php`、`ReadinessController.php`、`HealthService.php`、`docs/openapi/iam.yaml`、`docs/openapi/openapi.yaml` 和由契约生成的客户端。扩展 `InstallCommandTest.php`、`HealthProbeTest.php`、`V27RoleAssigneeTest.php`、`V27PermissionProjectionTest.php`、`WorkflowAuthSessionTest.php`。

#### Current Behavior

管理员无法在没有案例时为发布的预置 `HR_ADMIN` 绑定普通审批能力。创建案例并产生 pending task 也无法自行补足现有授权判断所需的 CASE grant。运行时、Workflow principal 和预览各自读取持久化授权，现有缓存键未包含任务变化。

#### Change

- [ ] 在 Accepted ADR 中记录安装基线、兼容和复审触发条件。评审候选是在现有 `CASE`、字段档位及绑定生命周期内增加显式的按待办配置选项，由管理员通过现有角色绑定入口配置。复用 IAM 所有的 `user_role_anchors` 记录显式选择，用现有逻辑参数 `case`、`anchor_type=CASE`、显式 `anchor_id=null` 加服务端生成的 `anchor_key=assigned_case` 区分这一选择。请求缺失 `anchor_id` 依旧是校验错误。普通固定 CASE 参数继续提供具体 ID。旧数据仅在管理员通过现行授权入口显式选择后获得此能力。ADR 明确角色停用、有效期和兼容策略后再写 IAM 代码。
- [ ] 先补真实会话负例和闭环测试。对代码目录中的 `HR_ADMIN + workflow.case.decide + CASE/P1_INTERNAL` 精确开放该选项。更新现有绑定校验、影响预览、权限上限判断和表单，使该模式有明确标签，调用者只能用覆盖该类委派范围的现有 IAM 授权配置。持久化来源保留真实角色绑定及授权代次。用例覆盖伪造 null、新增未注册模式、仅能管理单一案例的操作员、现有精确 CASE 绑定和旧 CLI 成员。
- [ ] Workflow 提供当前待办及新节点候选所需的最小只读事实。使用快照的模板编码、节点规则和实际 `case_id` 验证归属。覆盖已确认的 `lifecycle.onboarding`、`talent.requisition`、`notice.approval`、`talent.offer`、`talent.performance_appeal` 和 `employee.profile.change`；同一准入同时用于节点候选和审批授权。IAM 将显式有效角色与当前待办的交集投影成真实 ID 的 `CASE/P1_INTERNAL` grant，由现有 `CapabilityAuthorizer` 处理。运行时动作、Workflow principal、权限预览复用同一派生结果，避免任务结果进入仅按授权代次的缓存。授权读取按请求批量查询，Workflow 决策仍在现有事务内检查任务资格。原有精确 CASE grant、其他模板及对象权限继续走既有判断。
- [ ] 安装器完成后提示业务配置。readiness 响应增加独立业务诊断 `data.workflow_assignees`，按当前 UTC 授权日判断默认审批角色是否已有可用配置。流量探针仍由现有基础设施和安装检查判定。公开响应只含聚合状态。
- [ ] 验证契约及生成物。若历史数据需要迁移，先核对真实 MySQL 样本和来源，采用前向迁移。超出本 ADR 候选的数据改写或引入新权限架构时进入 Plan Adjustment。

```text
显式有效角色 + 代码声明的默认 ROLE 节点 + 该节点的当前待办
  -> 当前 case_id 的 CASE/P1_INTERNAL grant
  -> 现有 CapabilityAuthorizer + Workflow 决策事务
```

#### Reason

先配置值班人员，再按真实工作项确定对象范围，可以解除首装依赖环。分派与授权复用同一条件，可以在提交时避免产生有人名却无人能处理的待办。

#### Risk

临时角色到期、任务改派或撤回、授权并发变更均可能使权限失效。逐任务重放授权代次会引发会话中断与锁竞争。历史角色参数和模板快照可能由组织自定义，迁移不得据角色名称推断授权意图。readiness 的 503 被部署和监控直接消费。

#### Verification

- [ ] 空库安装后探针正常，诊断提示缺配置，管理员可以登录。通过真实角色配置 UI 建立有效普通审批账号，同一请求键重试，普通审批人走正式路由审批首位员工，核对 DB、审计和生效记录。
- [ ] 独立检查已配置但无任务、非待办成员、其他案例、错误模板或节点、任务改派/撤回、停用账号、撤销角色、UTC 有效期边界、旧 CLI 成员和原精确 CASE 绑定。预览、按钮和端点判定一致。
- [ ] 复验公告决策、MFA step-up、Workflow 后续节点和并发提交。与部署 smoke 的既有 `200/503` 预期对照。

### Step 4 · 异动表单和加密草稿的授权投影（S2-7、S2-8）

#### Target

- `frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue`、`frontend/src/modules/people/lifecycle/api.ts`、`MovementDetailPage.vue`、`MovementWorkspacePage.vue`。
- `backend/app/Modules/People/Contracts/OnboardingDraftStore.php`、`backend/app/Modules/People/Services/OnboardingDraftService.php`、`backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php`、`LifecycleCaseListService.php`、`LifecycleProjectionService.php`、`LifecycleService.php`，以及 Lifecycle OpenAPI 读响应。
- `MovementWorkspaceTest.php`、`LifecycleCaseListTest.php`、`frontend/tests/unit/MovementWorkspace.spec.ts` 和 `frontend/tests/e2e/real/movement-workspace.spec.ts`。

#### Current Behavior

校验 prop 使用 API 字段名，表单 model 使用驼峰。案例不含解密姓名，列表与详情的取值依赖未填充的 payload 或尚未创建的任职。新案例标题写入英文。

#### Change

- [ ] 先用真实 `BusinessForm` 填写入职所需项，确认当前通道拦截。修正所有受影响分支的 model prop，例 `personLegalName`、`employeeNo`、`orgUnitId`、`effectiveDate`、`workLocation`。按异动类型保留正确服务端错误路径，如 `person.legal_name`、`hire_date`、`terms.work_location`。
- [ ] People 通过现有草稿契约提供按已授权的 `case_id -> onboarding_draft_id` 批量读取显示名的入口，验证草稿和案例关联，只返回必要的姓名。Lifecycle 先执行与列表、详情一致的对象及字段检查，再批量读取本页显示名。已生效任职优先使用现有员工投影，缺失、取消或无法解码的草稿按既有空态和可追踪错误处理。详情可增加受控 `employee_name`，保持通用 Workflow payload 的草稿引用语义。
- [ ] 新入职标题用“入职办理 · {工号}”。对已有默认英文标题在 Lifecycle 显示层做限定转换，保留自定义标题、历史快照和案例编号。复用公共表单、列表、错误组件。

#### Reason

应从现存的加密数据所有者读取最少的所需字段。修正显示后，用户可以区分同一列表中的草稿，也能按原工号入口查找。

#### Risk

在列表分页前解密会增加查询成本并影响数据边界。对象权限丢失、跨案例草稿引用、空标题和已生效记录会影响详情。执行前阅读 UI 规范、ADR-0041 和 V2.6 计划。

#### Verification

- [ ] 输入校验与服务端字段错误映射分别覆盖入职、调动、转正、调薪、借调、离职。验证草稿保存、列表、详情、重新打开和提交。
- [ ] 后端断言允许/拒绝的姓名投影、分页与工号搜索、旧草稿、已生效任职以及案例 JSON 和审计的个人资料泄露负例。

### Step 5 · 纠正旧 HTTP 适配器的默认事实（S2-9–S2-11）

#### Target

- `frontend/src/api/normalise.ts`、`http.ts`、`contracts.ts`、`frontend/src/mocks/adapter.ts` 和 `frontend/tests/unit/payrollDetail.spec.ts`、`adminSnapshot.spec.ts`。合同缺失分支添加到旧 HTTP 适配器的聚焦测试。

#### Current Behavior

缺失金额变零，`is_privileged` 被当成 `SYSTEM_ADMIN`，员工 terms 被转换成固定 ACTIVE 合同。

#### Change

- [ ] 扩展现有 fixture，覆盖服务端省略字段和显式 0、角色和账号标志不一致、员工无合同投影。
- [ ] 金额字段缺失保留 `undefined`，服务端整数 0 保持 0。角色从合法的服务端 `roles[].role_code` 读取，独立透出账号标志。员工缺合同投影返回 `contract: null`。同步旧类型和 mock，并检查该适配层的调用者。

#### Reason

这些值会被显示、比较或写入测试夹具，伪默认值掩盖权限和真实业务状态。

#### Risk

旧 DTO 的测试或兼容消费者可能依赖字段总有值。签核要验证真实零、非零、缺失字段三种情况。

#### Verification

- [ ] 跑旧适配器单测和 frontend typecheck，复验现行薪资模块的字段权限用例、系统用户列表及合同详情。

### Step 6 · 治理页面与交互整改（S3-1–S3-16）

#### Target

- 治理目录与标题涉及 `SystemPagesPage.vue`、`SystemRolesPage.vue`、`SystemPermissionsPage.vue`、`UserPermissionPreview.vue`、`frontend/src/router/registry.ts`、`router/index.ts`、`layouts/AppShell.vue`、IAM 的 `SyncCatalogCommand.php`、`RoleTemplateCatalog.php`、`CapabilityCatalog.php` 及现有 catalog 生成脚本和产物。
- 公告涉及 `NoticesPage.vue`、`NoticeComposer.vue`、`NoticeDetailDrawer.vue`、`noticeApi.ts`、`NoticeService.php`、`NoticeApprovalPort.php`、`NoticeApprovalWorkflowAdapter.php`、Workflow 的 `CaseCommandPort.php` 和 `CaseCommandService.php` 的只读状态查询，及公共 OpenAPI 公告响应。
- 其余交互涉及 `RequisitionFormDrawer.vue`、`SessionList.vue`、`AccountSecurityPage.vue`、`TrainingWorkspacePage.vue`、`TravelWorkspacePage.vue`、`BenefitsPage.vue`。404 先检查 `NotFoundView.vue` 和现有路由证据。

#### Current Behavior

治理列表直接显示部分内部标识和英文枚举。预览以授权来源为粒度展示。公告保存后重载 `all` 视图，摘要在两层表单显示，主列表状态混合 Workflow 与公告生命周期。预算编辑要求输入分。会话全展开。审计记录 360px 页面有整体溢出。

#### Change

- [ ] **治理文案和预览（S3-1–S3-5、S3-8）。** 页面管理从已加载目录解析父级标签，正式页面名使用编译目录的中文展示元数据，供 IAM 初始同步、页面标题和浏览器标签复用。对预置元数据沿用现有发布流程，更新历史默认英文时只匹配旧预置值，保留管理员编辑。角色类型和权限动作完整映射已出现的枚举。预览按 capability 显示一条汇总并展开来源，按范围、字段档位、有效期和来源保留真正不同的 grant。页面 code、能力 code 和实际授权保持原值。
- [ ] **公告（S3-6、S3-7、S3-14）。** 保存后更新 `searchDraft`、`appliedSearch` 和分页，切到有权限的 `managed` 视图并打开保存记录，读者 `all` 视图保留受众语义。让 `FormDrawer` 成为唯一摘要来源，`BusinessField` 保留字段级反馈。列表与详情各显示实际申请和生效状态。申请状态从已关联 Workflow 批量获取，未建立案例留空。生效状态从当前公告发布时间、撤回、到期及可见生命周期读取。保持 `status/storedStatus` 和原筛选语义，新增 `application_status`、`effect_status` 时同步 schema 和生成物，沿用现有公告范围及历史完整性。
- [ ] **表单和会话（S3-11、S3-15）。** 账户安全将当前会话直接展示，其余会话默认可展开，沿用现有撤销、全部撤销和空态。招聘预算编辑以所选币种的主单位输入，复用 `parseYuanToCents` 的整数解析和 `formatMoney`。已有整数分精确回显，空值提交 `null`，零提交 `0`。拦截负数、超过两位小数和不安全整数。
- [ ] **响应式和 404（S3-9、S3-10、S3-16）。** 在当前构建记录 360px 的 `scrollWidth` 与实际溢出节点，修对应页面局部容器的缩宽或组件内滚动。复用 `DataTable`、`WorkspaceTabs` 现有能力。404 从直达和未知 URL 分别验证正文与首页按钮。若确认当前构建仍缺内容并且根因涉及计划外文件，记录 Plan Adjustment 后再改。
- [ ] **错误语义（S3-12、S3-13）。** 使用 Step 2 的状态和中文映射核对本组修改的入口，包含浮层内的失败反馈和请求编号。

#### Reason

页面与 API 已有端到端数据来源，按源头修正显示可以减少各界面猜测状态。公告申请与生效可独立变化，受众范围也与运营工作台不同。

#### Risk

前端去重不能合并不同授权来源。公告列表需避免逐条查 Workflow。可见性、MFA、审计证据和不可变修订仍由各自原路径负责。移动端改动应局限于确认的实际溢出容器。

#### Verification

- [ ] 复用 `systemPermissionsPage.spec.ts`、`userPermissionPreview.spec.ts`、`NoticeLifecycle.spec.ts`、`NoticeDetailTabs.spec.ts`、`AccountSecurityPage.spec.ts`、招聘和 `registry-audit.spec.ts`。管理端与受众端分别验证。公告真实测试展示从草稿、待审批、审批通过到发布后的两个状态。
- [ ] 复核角色自定义名称、通配和具体来源、ISO 日期、预算精度、16 个会话的展开和撤销。桌面 1440×1000 与移动端 360×800 检查四页局部滚动、治理详情标题、404 及可键盘操作性。
- [ ] 涉及目录元数据时跑 action manifest、page model、page components 和路由覆盖门禁。涉及公告 DTO 时跑后端投影、OpenAPI 和生成物检查。

### Step 7 · 对齐运行文档和签核（S4-1–S4-7）

#### Target

- `README.md`、`docs/02-permissions.md`、`docs/06-workflows.md`、`docs/07-business-rules.md`、`docs/09-test-acceptance.md`、`docs/11-joint-audit-history.md`、`docs/12-plan-completion-inventory.md`。
- 公告缺陷整改计划 `2026-12-04-notice-lifecycle-defect-remediation-implementation-plan.md`、公告签核 `docs/implementation/v27/notice-lifecycle-signoff.md`、本次模块证据记录和执行日志。

#### Current Behavior

README 示例参数与现行安装命令不符。盘点保留了已禁用重建命令及旧计数，部分历史签核未把旧版和当前构建区分开。公告计划勾选状态与签核范围不一致。

#### Change

- [ ] 从安装器签名核对 README 参数并更新现行 Talent/前端状态。盘点示例使用现有安全的安装流程。权限和业务规则文档补齐审批配置、UTC 授权日期以及 Workflow 与 Lifecycle 两套入口/编码。涉及 ADR 历史事实时以引用新决议和生效时间方式记录。
- [ ] 对公告计划逐项核对实际证据。有新构建证据的项才标通过。旧 SQLite 旅程和本次 MySQL/Redis 最小闭环分别标注版本、命令、数据环境和结论。旧计数保留为历史，当前计数据同一构建的命令输出。
- [ ] 所有审计 ID 挂到证据或明确处置。无当前验证记 `NOT RUN`，失败记 `FAIL`。记录当前未关闭的阻断和基线诊断。若新增分模块证据文件，先按 Plan Adjustment 登记实际路径。

#### Reason

上线判断需要能够追溯到当前代码、真实链路和适用范围。历史签核仍对当时的构建有效。

#### Risk

沿用历史 PASS 或只凭路由可用会掩盖首装业务阻断。文档示例不能重新引入会破坏数据的操作。

#### Verification

- [ ] 逐条校对安装命令、模板映射、文档链接及证据状态。对照真实命令输出和当前构建。所有 S2-1–S2-11、S3-1–S3-16、S4-1–S4-7 有唯一可追溯的处置。

## 4. Changed Files Tracking

编码和验证完成后按实际 Git diff 一次性更新本表。Action 仅使用 `Add`、`Modify` 或 `Delete`。

| File | Action | Change |
| ---- | ------ | ------ |
| README.md | Modify | 校正首装命令、说明审批人配置和 Vue 工作区现状 |
| backend/app/Modules/Engagement/Adapters/NoticeApprovalWorkflowAdapter.php | Modify | 按公告关联案例批量读取 Workflow 申请状态 |
| backend/app/Modules/Engagement/Contracts/NoticeApprovalPort.php | Modify | 定义公告审批状态的批量读取 |
| backend/app/Modules/Engagement/Services/NoticeService.php | Modify | 批量计算公告申请状态并单独投影生效状态 |
| backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php | Modify | 加入异动姓名字段档位，校验审批案例范围并保留直属经理授权衔接 |
| backend/app/Modules/IAM/Auth/WorkflowPrincipalBridge.php | Modify | 按 UTC 授权日装载 Workflow 主体授权 |
| backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php | Add | 根据显式角色参数和当前待办投影具体案例审批权限 |
| backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php | Modify | 在缓存授权之外按实时待办装载案例授权 |
| backend/app/Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php | Modify | 向 Workflow 主体传入具体 CASE 授权 |
| backend/app/Modules/IAM/Authorization/PermissionProjection.php | Modify | 在权限预览中展示实时待办的案例授权及绑定来源 |
| backend/app/Modules/IAM/Authorization/registeredResources.generated.php | Modify | 再生 PHP 注册资源和中文页面名称 |
| backend/app/Modules/IAM/Console/Commands/InstallCommand.php | Modify | 补充首装后的审批配置操作提示 |
| backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php | Modify | 同步默认目录中文名并保护用户自定义名称 |
| backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php | Modify | 复用角色参数校验并预检委派上限 |
| backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php | Modify | 保留明确空案例范围的角色成员写入参数 |
| backend/app/Modules/IAM/Http/Controllers/UserAdminController.php | Modify | 区分显式空案例范围与空白输入 |
| backend/app/Modules/IAM/Providers/IamServiceProvider.php | Modify | 绑定应用探针读取用的审批配置提供者 |
| backend/app/Modules/IAM/Services/AdminProtectionGuard.php | Modify | 在角色委派时校验按待办授权的范围上限 |
| backend/app/Modules/IAM/Services/EloquentUserAudienceDirectory.php | Modify | 复用当前有效角色绑定查找 |
| backend/app/Modules/IAM/Services/IamAssigneeDirectory.php | Modify | 从显式配置或既有具体案例授权中选择候选人 |
| backend/app/Modules/IAM/Services/RoleAdminService.php | Modify | 提供角色按待办参数和预置角色中文信息 |
| backend/app/Modules/IAM/Services/UserRoleBindingService.php | Modify | 按代次返回绑定，解析并保存按待办授权标记 |
| backend/app/Modules/Lifecycle/Domain/LifecycleMovementKind.php | Modify | 本地化旧异动入职默认标题 |
| backend/app/Modules/Lifecycle/Http/Controllers/LifecycleController.php | Modify | 将读取者主体传给异动授权投影 |
| backend/app/Modules/Lifecycle/Services/LifecycleCaseListService.php | Modify | 对当前页草稿批量授权后填充姓名 |
| backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php | Modify | 复用案例范围和字段档位授权后读取草稿姓名 |
| backend/app/Modules/Lifecycle/Services/LifecycleService.php | Modify | 使用中文入职标题并传递读取者主体 |
| backend/app/Modules/People/Contracts/OnboardingDraftStore.php | Modify | 定义按案例关联批量读取草稿显示姓名 |
| backend/app/Modules/People/Services/OnboardingDraftService.php | Modify | 核对草稿、案例关系，限额批量解密姓名 |
| backend/app/Modules/Platform/Http/Controllers/ReadinessController.php | Modify | 公布审批配置聚合状态并沿用安装就绪判定 |
| backend/app/Modules/Platform/Services/HealthService.php | Modify | 将审批配置状态加入就绪检查结果 |
| backend/app/Modules/Workflow/Authorization/EloquentCaseMembershipDirectory.php | Modify | 查询运行实例当前节点的有效待办案例 |
| backend/app/Modules/Workflow/Contracts/AssigneeDirectory.php | Modify | 为适用审批人查询传递具体案例 ID |
| backend/app/Modules/Workflow/Contracts/CaseCommandPort.php | Modify | 提供业务模块批量读取指定主题案例状态的契约 |
| backend/app/Modules/Workflow/Domain/AssignedApprovalNode.php | Add | 限定按待办授权适用的编译模板和 HR_ADMIN 审批节点 |
| backend/app/Modules/Workflow/Http/Controllers/CaseController.php | Modify | 在案例详情中返回当前案例审批权限 |
| backend/app/Modules/Workflow/Services/CaseCommandService.php | Modify | 按主题与案例 ID 批量读取案例状态 |
| backend/app/Modules/Workflow/Services/CaseDecisionService.php | Modify | 公告审批端口按具体案例复核当前 IAM 权限 |
| backend/app/Modules/Workflow/Services/CaseService.php | Modify | 按模板选择审批人及发送稳定的 409 配置冲突 |
| backend/app/Modules/Workflow/Services/DefaultAssigneeDirectory.php | Modify | 同步默认审批人实现的案例参数签名 |
| backend/app/Shared/Authorization/BindingGrant.php | Modify | 记录授权来源是否为当前待办 |
| backend/app/Shared/Authorization/Contracts/CaseMembershipDirectory.php | Modify | 定义当前审批待办案例查询 |
| backend/app/Shared/Health/WorkflowAssigneeConfiguration.php | Add | 定义探针使用的审批配置读取契约 |
| backend/routes/api.php | Modify | 将通用审批决定路由锚定实际 CASE ID |
| backend/tests/Contract/V27RegisteredResourceContractTest.php | Modify | 验证新增中文名称纳入编译页面契约 |
| backend/tests/Fakes/FakeCaseMembershipDirectory.php | Modify | 同步待办案例查询测试替身 |
| backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/NoticeAudienceTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/NoticeGovernanceTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/NoticeReadsAndReminderTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/NoticeRevisionIntegrityTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/NoticeTrashLifecycleTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/Engagement/V27RoleAudienceTest.php | Modify | 扩展公告投影回归或让合成审批夹具显式配置待办范围 |
| backend/tests/Feature/HealthProbeTest.php | Modify | 验证首装 readiness 对缺审批配置的提示 |
| backend/tests/Feature/IAM/PageCatalogApiTest.php | Modify | 验证角色代次、写入授权上限或中文目录同步 |
| backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php | Modify | 验证角色代次、写入授权上限或中文目录同步 |
| backend/tests/Feature/Imports/EmployeeUpdateImportTest.php | Modify | 同步导入夹具使用的审批或 People 草稿测试契约 |
| backend/tests/Feature/Imports/ImportPlatformSecurityTest.php | Modify | 同步导入夹具使用的审批或 People 草稿测试契约 |
| backend/tests/Feature/Imports/ImportPlatformTest.php | Modify | 同步导入夹具使用的审批或 People 草稿测试契约 |
| backend/tests/Feature/Lifecycle/IamAssigneeDirectoryTest.php | Modify | 验证异动草稿、字段可见性或调整审批配置夹具 |
| backend/tests/Feature/Lifecycle/LifecycleCaseListTest.php | Modify | 验证异动草稿、字段可见性或调整审批配置夹具 |
| backend/tests/Feature/Lifecycle/OnboardingCaseCommandTest.php | Modify | 验证异动草稿、字段可见性或调整审批配置夹具 |
| backend/tests/Feature/People/EmployeeChangeRequestWorkflowTest.php | Modify | 更新员工审批场景的合成角色或 Workflow 测试替身 |
| backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php | Modify | 更新员工审批场景的合成角色或 Workflow 测试替身 |
| backend/tests/Feature/People/EmployeeProfileApiTest.php | Modify | 更新员工审批场景的合成角色或 Workflow 测试替身 |
| backend/tests/Feature/Talent/RecruitmentWorkspaceTest.php | Modify | 验证招聘审批人冲突、回滚和配置场景 |
| backend/tests/Feature/Workflow/CommandsTest.php | Modify | 验证审批冲突回滚、幂等和待办范围 |
| backend/tests/Feature/Workflow/V27RoleAssigneeTest.php | Modify | 验证审批冲突回滚、幂等和待办范围 |
| backend/tests/Support/AllowAllAuthorizer.php | Modify | 允许测试配置字段档位拒绝 |
| backend/tests/Support/EngagementAuthorizer.php | Modify | 为合成公告管理测试声明具体案例审批权限 |
| backend/tests/Support/FakeAssigneeDirectory.php | Modify | 支持按模板传入案例的审批人测试替身 |
| backend/tests/Support/LifecycleTestCase.php | Modify | 补齐 Lifecycle 测试的合成审批角色与工作流契约 |
| backend/tests/Support/PeopleTestCase.php | Modify | 补齐共享合成按待办审批授权夹具 |
| docs/02-permissions.md | Modify | 记录显式按待办配置和 UTC 绑定有效期 |
| docs/06-workflows.md | Modify | 区分管理入职和通用流程模板并说明恢复方法 |
| docs/07-business-rules.md | Modify | 说明首装审批配置和业务主体约束 |
| docs/09-test-acceptance.md | Modify | 标记历史测试数量和此次签核入口 |
| docs/11-joint-audit-history.md | Modify | 标记历史联合验收的构建范围 |
| docs/12-plan-completion-inventory.md | Modify | 更正首装路径并标注历史测试计数 |
| docs/adr/0046-first-install-assigned-case-approval.md | Add | 记录角色分派、对象授权边界和复审条件 |
| docs/generated/registered-resources.json | Modify | 再生注册资源中文名称与页面元数据 |
| docs/implementation/v27/acceptance-audit-remediation-signoff.md | Add | 记录 34 项审计处置和当前验收证据 |
| docs/implementation/v27/notice-lifecycle-signoff.md | Modify | 补录隔离真实公告的审批发布证据 |
| docs/implementation/v27/resource-contract.json | Modify | 再生页面契约中文名称与编译目录对应 |
| docs/openapi/iam.yaml | Modify | 同步角色绑定代次、成员读取和按待办角色及预览参数 |
| docs/openapi/openapi.yaml | Modify | 同步审批冲突、角色绑定、readiness、公告及异动投影 |
| docs/superpowers/plans/2026-12-04-notice-lifecycle-defect-remediation-implementation-plan.md | Modify | 核对历史公告验证清单与签核范围 |
| docs/superpowers/plans/2026-12-04-v27-acceptance-audit-remediation-implementation-plan.md | Add | 记录执行步骤、计划调整、实际文件、门禁结果和证据 |
| frontend/src/api/contracts.ts | Modify | 在旧客户端模型保留未知金额和合同状态 |
| frontend/src/api/errors.ts | Modify | 统一工作流配置冲突和 HTTP 错误中文反馈 |
| frontend/src/api/http.ts | Modify | 复用 HTTP 错误映射并保留服务端角色、金额和合同语义 |
| frontend/src/api/normalise.ts | Modify | 在旧薪资转换中区分真实零和缺失投影 |
| frontend/src/api/resourceClient.ts | Modify | 复用共享状态回退并保留请求编号 |
| frontend/src/generated/api.ts | Modify | 从 OpenAPI 重新生成接口及 DTO 类型 |
| frontend/src/mocks/adapter.ts | Modify | 更新假数据适配器的绑定代次和投影契约 |
| frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue | Modify | 在新建员工抽屉显示审批冲突与请求编号 |
| frontend/src/modules/people/lifecycle/api.ts | Modify | 读取异动详情姓名和工作流的实时审批权限 |
| frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue | Modify | 对齐表单字段并在原位置显示嵌套错误 |
| frontend/src/modules/people/lifecycle/pages/MovementDetailPage.vue | Modify | 展示草稿姓名和动作错误，按实时案例权限显示审批入口 |
| frontend/src/modules/platform/components/RoleMembersDrawer.vue | Modify | 按代次读取当前与历史成员并维护按待办绑定 |
| frontend/src/modules/platform/components/SessionList.vue | Modify | 当前设备直接显示，其他会话默认收起 |
| frontend/src/modules/platform/components/UserPermissionPreview.vue | Modify | 按能力汇总并可展开独立授权来源 |
| frontend/src/modules/platform/components/UserRoleDrawer.vue | Modify | 保留同绑定历史版本并允许配置当前待办范围 |
| frontend/src/modules/platform/pages/SystemPagesPage.vue | Modify | 用目录中文名展示父级页面 |
| frontend/src/modules/platform/pages/SystemPermissionsPage.vue | Modify | 本地化权限动作和分类并让分页区在窄屏换行 |
| frontend/src/modules/platform/pages/SystemUsersPage.vue | Modify | 从角色目录读取按待办参数 |
| frontend/src/modules/platform/workflow/api.ts | Modify | 解析案例详情的实时审批权限 |
| frontend/src/modules/platform/workflow/pages/WorkflowCaseDetailPage.vue | Modify | 统一错误反馈，并用实时案例权限显示审批动作 |
| frontend/src/modules/reporting/components/NoticeComposer.vue | Modify | 复用表单摘要并保留字段内反馈 |
| frontend/src/modules/reporting/components/NoticeDetailDrawer.vue | Modify | 显示正式申请和生效投影 |
| frontend/src/modules/reporting/components/noticeApi.ts | Modify | 读取公告的申请与生效状态字段 |
| frontend/src/modules/reporting/pages/NoticesPage.vue | Modify | 保存后切换管理视图并显示双状态，审批入口识别实时案例权限 |
| frontend/src/modules/talent/recruiting/components/RequisitionFormDrawer.vue | Modify | 使用币种主单位录入预算并显示审批错误 |
| frontend/src/router/index.ts | Modify | 从编译页面模型读取浏览器标题 |
| frontend/src/router/registry.ts | Modify | 记录中文治理和业务详情页面名 |
| frontend/src/shared/navigation/pageModel.ts | Modify | 扩展编译页面中文标题元数据 |
| frontend/tests/e2e/real/movement-workspace.spec.ts | Modify | 验证真实界面异动表单校验和草稿姓名 |
| frontend/tests/e2e/real/recruitment-workspace.spec.ts | Modify | 适配主单位预算及招聘验证 |
| frontend/tests/unit/AccountSecurityPage.spec.ts | Modify | 验证账户页会话分组和撤销 |
| frontend/tests/unit/MovementWorkspace.spec.ts | Modify | 验证真实界面异动表单校验和草稿姓名 |
| frontend/tests/unit/RecruitmentWorkspace.spec.ts | Modify | 适配主单位预算及招聘验证 |
| frontend/tests/unit/WorkflowCenter.spec.ts | Modify | 验证实时审批权限可授予和撤回页面上的审批动作 |
| frontend/tests/unit/adminSnapshot.spec.ts | Modify | 验证旧适配器缺失、零值、合同与特权字段语义 |
| frontend/tests/unit/apiErrorFeedback.spec.ts | Add | 验证状态回退、稳定 reason 和请求编号 |
| frontend/tests/unit/payrollDetail.spec.ts | Modify | 验证旧适配器缺失、零值、合同与特权字段语义 |
| frontend/tests/unit/systemUsersPage.spec.ts | Modify | 验证角色抽屉读写、历史代次和显式待办配置 |
| frontend/tests/unit/userPermissionPreview.spec.ts | Modify | 验证能力去重及各授权来源的展示 |
| frontend/tests/unit/v27RoleMembersDrawer.spec.ts | Modify | 验证角色抽屉读写、历史代次和显式待办配置 |
| frontend/tests/unit/v27UserRoleBindings.spec.ts | Modify | 验证角色抽屉读写、历史代次和显式待办配置 |
| scripts/generate_action_manifest.mjs | Modify | 从现有页面注册表生成治理页面中文名称 |
| scripts/tests/generate_action_manifest.test.mjs | Modify | 验证编译注册资源中文名称和稳定的生成结果 |

## 5. Verification Checklist

各项结果记录在文末 Execution Log 和 [V2.7 整改签核](../../implementation/v27/acceptance-audit-remediation-signoff.md)。勾选项已达到该条验收要求。

### 主流程验证

- [x] 从零员工安装，基础 readiness 返回 200，管理员进入现有 IAM 页面明确配置审批人。
- [x] 空配置时员工、异动、招聘、公告按真实路由返回 409。配置后普通审批人能审批，入职生效后人员、任职、合同草稿、决策和审计一致，IAM 用户数符合显式账号操作。
- [x] 采集失败前后 API、DB 和浏览器证据。用同一有效幂等键重试，核对待办、案例和 People 草稿状态。

### 关联流程验证

- [ ] 授权重放、角色管理、审批中心、后续节点、Offer、绩效申诉、员工资料变更、公告发布与恢复、经理审批和薪资审批。
- [ ] 首装与 staging/smoke 健康语义，权限预览和实际 CASE 动作一致，壳层标题、未知路由及桌面与移动端布局。
- [ ] 隔离种子栈的五个注册规格已执行，4 项基线失败。运行时设置 `HRMS_BACKEND_URL` 和 `HRMS_FRONTEND_URL`，并使用下方命令。空库闭环使用独立的 MySQL 数据库、安装员及显式配置的合成账号，验收在导入演示数据前执行。
- [x] 先登录且权限快照中无审批授权的普通审批人，在同一浏览器会话收到首个待办后可以操作。固定 CASE 授权与公告发布权各自无法替代目标案例审批权限。

### 边界情况验证

- [ ] 过期角色、撤销角色、无待办用户、跨案例、改派、撤回、重复请求、过时版本、同代次重复和 UTC 边界。
- [x] 受限姓名、跨案例草稿、历史或缺失投影、真实 0 和缺失金额、预算精度、旧合同字段、长会话列表及 360px 整页宽度。
- [x] 403、受保护的 404、422、409 配置冲突、500 与 503 的呈现和请求编号。

### Test

在 `backend` 使用仓库 PHP 依次运行红绿测试和受影响模块集合，例如

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/Workflow/V27RoleAssigneeTest.php tests/Feature/Lifecycle/MovementWorkspaceTest.php
& ../.tools/php/php.exe artisan capability:audit
& ../.tools/php/php.exe artisan arch:test
```

在仓库根目录运行各步骤列出的前端聚焦测试，最后运行现有前端测试命令。

```powershell
pnpm --dir frontend test:unit tests/unit/v27UserRoleBindings.spec.ts tests/unit/MovementWorkspace.spec.ts tests/unit/NoticeLifecycle.spec.ts
pnpm test:unit
pnpm --dir frontend test:e2e --config playwright.real.config.ts --project=real-chromium -- tests/e2e/real/movement-workspace.spec.ts tests/e2e/real/workflow-center.spec.ts tests/e2e/real/recruitment-workspace.spec.ts tests/e2e/real/notice-lifecycle.spec.ts tests/e2e/real/registry-audit.spec.ts
```

### Build

```powershell
$env:VITE_API_MODE = 'http'
pnpm --dir frontend build
```

### Lint

```powershell
pnpm lint
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:generate
pnpm openapi:check
pnpm actions:check
pnpm page-model:check
pnpm ui-primitives:check
node scripts/audit_page_components.mjs
node scripts/audit_route_coverage.mjs
```

在 `backend` 同时跑 `& ../.tools/php/php.exe vendor/bin/pint --test` 和 `& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress`。目录或 action manifest 发生变更时，先运行相应生成命令，再检查差异。

### Typecheck

```powershell
pnpm typecheck
```

## Plan Adjustment

执行中发现原方案与现状不符或需要额外文件时，按用户授权记录调整并继续。

| 原计划 | 新发现 | 为什么需要调整 | 新增修改范围 |
| ------ | ------ | -------------- | ------------ |
| Step 1 只更新抽屉测试 | 用户管理页也使用严格的绑定行解析 | 保证共享抽屉的真实调用契约 | frontend/tests/unit/systemUsersPage.spec.ts |
| Step 4 沿用案例对象和字段检查 | 现状只有粗粒度读取权限，字段目录缺少 lifecycle_case | 解密前核对具体案例和组织范围，按 P1_INTERNAL 投影姓名 | CapabilityAuthorizer.php、Lifecycle 读服务及字段和跨案例负例 |
| Step 3 按现有 CASE 门禁接入分派 | readiness 跨域引用触发模块边界检查，提交端和预览端均须按命令参数核对上限 | 将探针依赖放到 Shared Health，共用已登记能力和对象评估器，区分历史空值和显式配置 | Shared Health 合约、现有 IAM 授权目录与保护器、Workflow 待办目录、Decision 路由门禁、角色写入和 OpenAPI |
| Step 3 后续验证复用已有 fixture | 部分公告、员工资料和异动 fixture 仅创建旧成员关系，生成资源精确形状需接收新增页面名称 | 用合成按待办绑定复现正式配置，更新精确契约断言 | 已受影响的 Engagement、People、Lifecycle 和 V27RegisteredResourceContractTest 测试 |
| Step 3 和 Step 6 复用 Workflow 决策及展示 | 审查发现通用审批路由需要对应案例授权，公告审批端口也需要复核当前授权；早于待办登录的会话缺少审批按钮 | 沿用同一 IAM 评估器检查具体 CASE，详情提供实时判断供审批页、异动和公告消费 | Decision 路由及门禁、IAM 评估器、Workflow 案例详情和公告决策端口、OpenAPI 和生成物、对应页面及回归测试 |
| Step 6 种子浏览器验证使用项目参数和规格列表 | Playwright 将空格后的路径解析为项目名 | 用等号传项目名并显式结束参数列表，保持原规格范围 | 仅更新验证命令 |
| Step 4 名称仅读取 People 草稿 | 正常历史中曾存在没有草稿引用的内联输入 | 仅在案例和字段授权通过后兼容旧输入，保留原有加密草稿生命周期 | Lifecycle 读取/Workflow DTO、People 读取契约及已实现该契约的测试替身 |
| Step 6 窄屏按测量定位 | 权限表分页器单行宽度达到 460px，当前培训、出差、福利页整页宽度正常 | 权限页仅局部调整分页换行，保留既有页签实现 | SystemPermissionsPage.vue |
| Step 7 集中记录 | 旧文档的数字和结论属于不同构建 | 保留历史记录，并在同一签核追溯本次所有 34 个审计编号 | docs/implementation/v27/acceptance-audit-remediation-signoff.md |
| 从 daf0e711 快速前进合并 | 本地 main 已推进至 cafc843c，IAM 目录发布锁与治理中文化在六处重叠，ADR-0045 已占用 | 在隔离工作树保留目录锁和授权上限，合并按待办写入、绑定代次、目录中文名称及移动端换行，重生 API 类型后复验 | 六处现有 IAM 文件和本次 ADR 编号改为 0046 |

## Execution Log

### Step 1 Completed

- Modified：UserRoleBindingService、用户角色与角色成员抽屉、OpenAPI 和回归测试。
- Changes：同一 binding_id 的不同时期按 auth_version 识别，写入使用当前绑定。
- Reason：授权代次重放后仍可读历史并修改当前绑定。
- Verification：真实 Chromium 编辑 AUDITOR 并重开两个抽屉。MySQL 核对 1–5 代。

### Step 2 Completed

- Modified：Workflow CaseService、OpenAPI、两个 HTTP 客户端及相关业务界面和测试。
- Changes：无可用审批人时返回 409 与稳定 reason。界面保留请求编号，并把中文反馈放回触发动作。
- Reason：缺少运行配置可以恢复后重试。
- Verification：四个真实浏览器入口、事务边界、原键重试和下一节点回滚用例通过。

### Step 3 Completed

- Modified：IAM 现有角色绑定和 CASE 评估入口、Workflow 待办目录、readiness、ADR-0046、契约和回归测试。
- Changes：显式配置后，将当前待办映射到实际 case_id。无配置时 readiness 表示缺配置，安装完成仍返回 200。
- Reason：首个案例创建前没有可绑定的案例 ID，临时权限须跟随当前待办和当前授权代次。
- Verification：隔离首装 MySQL/Redis 中普通审批人通过浏览器完成首位员工审批。测试覆盖跨案例、撤回、改派、角色撤销、无待办和有效期。审查后，真实 Chromium 保持同一会话从零审批授权到收到案例 18，打开详情后成功提交决定，MySQL 核对操作者 6 及请求 01M8ZW3F4RYYCHYRRYX5YBZK4F。

### Step 4 Completed

- Modified：Lifecycle 表单、详情、名单投影和 People 草稿读取契约。
- Changes：字段校验对应表单模型。授权后批量读取关联草稿姓名，旧默认英文标题按模板展示中文。
- Reason：草稿姓名由 People 存储，Lifecycle 依据对象范围和字段档位查询。
- Verification：真实浏览器保存草稿 10 并查看列表和详情。后端验证字段授权和案例引用。

### Step 5 Completed

- Modified：旧 HTTP 适配器、标准化和类型、测试。
- Changes：独立处理缺失金额、零金额、角色、特权标志和合同状态。
- Reason：保持未知值与真实业务值的语义。
- Verification：两个旧适配器测试文件 12 项通过。

### Step 6 Completed

- Modified：治理页面和生成目录、公告管理和投影、招聘预算及会话列表。
- Changes：治理展示中文名称和授权来源。公告保存后打开管理记录，分别显示申请和生效状态。招聘以主单位输入预算，会话按当前和其他设备展示。权限分页可在窄屏换行。
- Reason：展示遵循正式授权和业务投影，按实际溢出点修布局。
- Verification：真实公告从草稿到发布，MySQL 关联普通审批人和审批案例。四个治理页通过 360px 和 1440px 宽度检查，培训、出差、福利页通过 360px 测量。两个 404 入口以键盘返回首页。

### Step 7 Completed

- Modified：README、运行及历史验收文档、公告计划与签核、本执行计划和 V2.7 签核。
- Changes：核对首装命令、旧记录的适用版本和已执行的公告检查。逐项处置 34 个审计编号，以最终 Git diff 写入文件清单。
- Reason：同一项验收有可重放的命令、结果和关联证据。
- Verification：见下表及 [V2.7 整改签核](../../implementation/v27/acceptance-audit-remediation-signoff.md)。

### 验证命令和结论

| 检查 | 结果 |
| --- | --- |
| PHPUnit 受影响模块和契约 | PASS，前期两轮分别为 186 项 / 17,216 断言和 76 项 / 5,274 断言。审查调整后，最终聚焦 Feature/Contract 152 项 / 5,846 断言。 |
| PHPUnit 全量 | FAIL。最终 2,420 项，2,290 通过、102 失败、28 错误。未改动 main 基线 2,410 项，2,225 通过、155 失败、30 错误。按完整用例名比对，最终失败和错误均在基线出现。 |
| pnpm test:unit | FAIL。最终复跑 920 通过、16 失败，未改动 main 基线 897 通过，同一 16 项失败。并行运行时一次组件加载超时，单独及限制 Vitest worker 后复跑均通过该用例。 |
| 前端聚焦单测 | PASS，12 文件 / 129 项。治理文案与预览另有聚焦验证。审批审查调整后，Workflow、异动和公告 5 文件 / 38 项通过。 |
| pnpm typecheck、pnpm lint、前端 HTTP build | PASS。构建报告既有 chunk 体积警告。 |
| OpenAPI lint、validate、generate、check | PASS，347 paths / 445 operations，Redocly 16 条警告。 |
| capability:audit、arch:test | PASS，有 47 条负测清单警告及 7 条扫描警告。 |
| Pint、PHPStan | 仓库全量 FAIL，基线复现 1 个格式文件和 5 条静态诊断。 |
| actions、page-model、page-components、route-coverage、copy、single-company | PASS。action 生成器 49 项通过。 |
| ui-primitives、modules | FAIL，基线分别复现 15 项和 2 项。 |
| 真实 Chromium + MySQL/Redis | PASS，真实首装、四条配置失败提示及原键重试、绑定历史、异动草稿、公告发布、移动端和 404。最终构建复验普通审批人登录后收到首个待办，并发布公告 5。 |
| 计划列出的 Playwright 真实规格 | FAIL，10 通过（含登录准备）、4 失败。干净基线在相同四个断言复现，涉及调动和招聘部门选择器打开顺序、demo.hr 创建公告返回 403、无已接受 Offer 时打开转化表单。 |
| 生产发布、`gate:all`、完整 MySQL 并发矩阵 | NOT RUN。 |

### 合入本地 main 前复验

本表上方的全量对比使用原基线 `daf0e711`。隔离工作树合入 `cafc843c` 后，按最新主线的中文页面名称统一编译目录，并保留旧默认值的精确匹配和自定义名称；已有迁移沿用主线版本。文件表以 `cafc843c` 为基线，包含本次交付的全部 132 个文件。

| 检查 | 结果 |
| --- | --- |
| PHPUnit 关联 Feature/Contract | PASS，200 项 / 7,580 断言，覆盖目录迁移、角色和成员写入、授权上限、按待办审批及公告。 |
| Vitest 治理和审批聚焦 | PASS，8 文件 / 96 项。 |
| 构建与契约门禁 | HTTP build、Typecheck、Lint、OpenAPI 检查和生成、Action 检查、Capability 和架构检查通过。 |
| 隔离 MySQL、Redis 和 Chromium | 主线的四个增量迁移通过。目录版本发布为 2，普通审批人 7 在同一会话收到首个待办并批准案例 19，最终公告 6 发布。MySQL 核对决定请求 01M8ZWXAKZC61YCEZ3N6P5VQ8C。 |
| 合入最新主线后的仓库全量 PHPUnit、Vitest 和全套 Playwright | NOT RUN。上文记录原基线上的仓库全量及注册规格结果。 |
