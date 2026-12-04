# 正式首装中文预置与业务就绪 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**目标**　正式空库安装后，管理员能用中文确认公司和部门、为各岗位开通真实账号，并从工作台看出每条启用业务能否办理及下一步。普通账号能完成入职、转正和首个薪资批次。

**架构**　安装器继续调用各模块的预置入口。菜单、页面、动作和能力继续由编译目录发布。Workflow 和 Payroll 各自提供业务事实，IAM 按现有授权路径判断能力，Platform 汇总业务就绪状态，工作台复用现有设置和用户管理入口。

**技术栈**　Laravel、PHPUnit、MySQL 8.4、Redis、OpenAPI 3.1、Vue 3、TypeScript、Pinia、Element Plus、Vitest、Playwright、Docker Compose。

**基线**　2026 年 12 月 4 日核实本地 `main` 与远端 `refs/heads/main` 均为 `96912dfd`。原稿编写时的 `8d51855b` 是该提交的直接父提交，其中 `18dc2dfb` 已为首装发布中文 IAM 目录、14 个角色和五条中文业务审批模板。`96912dfd` 合并「页面与权限」导航入口，更新用户角色绑定抽屉、授权预览及页面动作归属迁移。正式安装入口和首装预置、Workflow、People、Lifecycle、Payroll 的相关模块在两个基线之间无变更。

## 主分支核查记录

| 核查项 | `96912dfd` 上的结果 |
| --- | --- |
| 首装 PHPUnit，内存 SQLite | `FAIL`。14 项中通过 13 项，共 2669 条断言。普通 `HR_ADMIN` 已在「我的审批」查到转正案例，但调用 `POST /v1/cases/{caseId}/decisions` 批准时收到 HTTP `403`，`InstallCommandTest.php:214` 预期 `200`、`effect_status=APPLIED`，随后应校验任职变为 `ACTIVE`。原核查会话记录的错误码为 `CAPABILITY_DENIED`。 |
| IAM 目录与页面权限定向 PHPUnit，内存 SQLite | `PASS`。`V27CatalogSyncTest` 和 `V27PagePermissionApiTest` 中 5 项、147 条断言通过，覆盖首发、重复同步、增量页面、动作归属迁移和授权预览。 |
| 合约与编译产物 | `pnpm actions:check` 和 `pnpm openapi:check` 均退出 `0`。 |
| 本计划实施、正式 Compose 首装、交付镜像导入后的首装和原库升级、真实浏览器闭环 | `NOT RUN`。 |

## 全局约束

- 执行仓库 `AGENTS.md`。业务表由所属模块写入。跨模块经现有 Contracts 或所属模块的新只读契约取数。
- 使用唯一 IAM、现有授权评估器与角色写入服务。页面访问、菜单可见、动作、数据范围和字段档位分别验证。所有新操作与 OpenAPI、路由、页面与动作清单、生成产物和反向测试一起交付。
- 首装仅创建一位安装管理员。人员档案与用户账号分开，账号由管理员显式开通并绑定岗位。测试和文档示例使用合成数据。
- 业务时间走共享时钟和公司时区。账号与角色有效期沿用 IAM UTC 半开区间。保持审批与薪资状态机、金额算法、已有凭证、已发布薪资、历史任务与快照的语义。
- 展示名、说明、菜单组、中文错误、字典值和导入说明用中文。代码、枚举、前后端合约键保留稳定标识。部门范本仅作可选参考。企业年假标准、计薪方案、薪资参数、考勤规则按已有配置入口由企业确认。
- 按影响范围执行 V2.7 门禁与真实闭环。执行时依照仓库提交前规则。测试结果以本次执行记录为准。
- 正式版本由交付方构建并导出生产镜像，部署方导入镜像后安装或升级。默认目录、角色、字典、模板和 Artisan 命令随 PHP 运行镜像交付，工作台随同版本前端镜像交付。部署方使用导入的应用镜像和对应版本的部署配置，现场无需源码构建或另行导入种子 SQL。

## 首装验收清单

| 部署员看到的业务 | 正式预置及真实负责人 | 可以办理的判据 |
| --- | --- | --- |
| 公司与组织 | 安装管理员，现有公司设置、组织架构树与岗位设置 | 已安装有效公司资料，存在实际可选的启用部门。岗位按办理表单实际必填条件检查 |
| 员工入职 | 入职经办人、人事审批人 | 有可用经办与独立审批账号。普通经办创建并提交，普通审批人批准，档案列表显示已生效员工 |
| 员工档案与异动 | 人事专员、人力资源管理员、人事审批人 | 预置人事专员可选部门开通。人事管理员可发起转正等现有公司级异动，审批人按待办办理 |
| 员工资料变更、公告、招聘需求、录用、绩效申诉 | 按现有业务入口授权的普通经办、人事审批人 | 已发布中文模板，经办入口可达，按实际有效节点选择候选。招聘开关关闭时显示「暂未启用」 |
| 考勤、请假、加班、出差 | 考勤专员、按实际任职链配置的直属主管 | 按真实流程分别验证经办、主管账号和考勤或假勤制度。依赖主体的主管检查按部门或明确的员工范围表达 |
| 薪资 | 薪资专员、薪资审批人岗位中的不同复核、审批、发布账号 | 有可用方案及规则、四个实际可分配的不同账号。普通经办创建、锁定和计算，三个普通账号分别复核、审批、发布 |
| 培训、福利、审计与报表 | 培训管理员、福利管理员、审计员、报表查看员 | 按职责授予所需页面、动作、数据范围与字段档位。启用模块的真实入口至少有一项正例和一项越权反例 |

现有 `SUPER_ADMIN`、`SYSTEM_ADMIN`、`HR_ADMIN`、`ONBOARDING_CLERK`、`HR_SPECIALIST`、`RECRUITER`、`PAYROLL_SPECIALIST`、`PAYROLL_APPROVER`、`ATTENDANCE_SPECIALIST`、`LINE_MANAGER`、`AUDITOR`、`TRAINING_ADMIN`、`BENEFITS_ADMIN`、`REPORT_VIEWER` 为首装角色基线。新增 `HR_APPROVER`「人事审批人」。`EMPLOYEE` 继续按账号安全角色的现有产品约束处理。

## 文件和任务依赖

下列文件路径以仓库根为起点。Task 1 先验证基线。Task 5 可与 Task 2 并行。Task 2–4 各自评审，串行合入共同修改的 IAM 目录、路由和合约。Task 6 消费 Task 2–4 的只读事实。Task 7 汇总更新路径，Task 8 执行端到端验收。开始实施时按 Superpowers 执行技能分配任务和评审，实施提交按任务独立记录。

进入 Windows 后端测试目录时使用以下命令。后文 `--filter` 在该命令末尾追加。测试连接沿用仓库测试配置，先确认测试数据库与安装演练数据库各自独立。

~~~powershell
Push-Location backend
try {
    ..\.tools\php\php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/Install
    if ($LASTEXITCODE -ne 0) { throw "PHPUnit failed ($LASTEXITCODE)" }
} finally {
    Pop-Location
}
~~~

## Task 1 · 固化首装基线与全量目录对账

**文件**

- 测试 `backend/tests/Feature/Install/InstallCatalogDisplayMetadataTest.php`、`InstallWorkflowTemplatesTest.php`、`InstallCommandTest.php`，后二者同目录。
- 对照 `docs/generated/registered-resources.json`、`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`、`RolePageAssignmentCatalog.php`，后二者同目录。
- 生成源 `frontend/src/router/registry.ts`、`docs/openapi/openapi.yaml`、`scripts/generate_action_manifest.mjs`。

- [ ] 运行首装测试目录，单跑 `--filter test_install_presets_allow_ordinary_accounts_to_complete_the_first_hire`。保留首个失败的路由、HTTP 状态、错误码、角色参数和预期终态。预期需重现转正授权断点。若实际不同，按 `systematic-debugging` 追踪当前版本的分派、角色绑定与决策路径，按真实失败调整用例。
- [ ] 在现有首装目录测试中按编译目录逐键比对所有允许发布的菜单、页面、动作和 API 能力，核对活动状态、名称、说明、菜单归属和注册摘要。对菜单标签、能力说明、角色用途和每个启用模板的标题与节点名做中文验收，显示字段含中文字符只是第一层断言，再逐字段比对编译源中的中文内容。对不同类别应用各自字段，隐藏页面与只读 API 保持其现有映射语义。
- [ ] 单独校验 `PermissionProjection::buildMenus()` 的展示结果。两页均可见时默认从 `system-pages` 进入「页面与权限」，仅 `system-permissions` 可见时使用该入口，自定义菜单名沿用所选页面的发布值。两个编译页面码及各自页面访问和动作仍分别断言。

~~~php
$this->assertEqualsCanonicalizing($compiledCodes, $publishedCodes);
$this->assertSame($compiledNameZh, $publishedName, $code);
$this->assertMatchesRegularExpression('/\p{Han}/u', $publishedName, $code);
~~~

- [ ] 为上表每个岗位从空库验证可选的绑定参数、显式页面和动作。若是依赖业务对象的临时委派，覆盖创建后再授权的路径。对预置角色因不存在的业务对象而无法首次开通的情形记录接口错误，由 Task 2–4 修复相应默认路径。
- [ ] 运行 `pnpm actions:check`、`pnpm openapi:check` 和首装定向测试。基线记录中逐项保留真实状态，验收时更新为最终提交的结果。

## Task 2 · 人事审批人和默认审批模板

**文件**

- Workflow 的 `Domain/AssignedApprovalNode.php`、`Authorization/EloquentCaseMembershipDirectory.php`、`Services/CaseService.php`、`Services/ReassignmentService.php`、`Contracts/AssigneeDirectory.php` 均在 `backend/app/Modules/Workflow`。
- IAM 的 `Authorization/AssignedCaseAuthority.php`、`Authorization/PermissionProjection.php`、`Authorization/RoleTemplateCatalog.php`、`Authorization/RolePageAssignmentCatalog.php`、`Services/IamAssigneeDirectory.php`、`Services/UserRoleBindingService.php` 均在 `backend/app/Modules/IAM`。
- 默认模板来源 `backend/app/Modules/Lifecycle/Domain/CaseTemplateCatalog.php`、`backend/app/Modules/People/Services/EmployeeChangeWorkflowService.php`、`backend/app/Modules/Engagement/Adapters/NoticeApprovalWorkflowAdapter.php`、`backend/app/Modules/Talent/Services/RecruitmentService.php` 和 `backend/app/Modules/Talent/Services/PerformanceService.php`。
- 前端 `frontend/src/modules/platform/components/UserRoleDrawer.vue`、`RoleMembersDrawer.vue`。测试扩展 Task 1 的两个首装用例。新增 `docs/adr/0047-production-preset-scoped-authority.md`，记录对 ADR-0046 的增量、替代方案、边界、验证与复审条件。

**接口**　`AssignedApprovalNode::roleFor(mixed $templateCode, array $node): ?string`。返回代码所有的默认节点所用角色，供分派与授权共用。`AssignedCaseAuthority::candidateIds(string $roleCode, ?int $caseId, string $utcDate): array`。有案例时可包含有效的精确案例绑定，无案例时只计算当前可为新任务接单的显式「按当前待办授权」账号。

- [ ] 扩展原入职/转正测试，安装后经 `PUT /v1/users/{id}/role-bindings` 开通 `HR_APPROVER`，参数传 `{"key":"case","anchor_type":"CASE","anchor_id":null}`。普通人事管理员按公开业务路由提交转正，审批账号从 `GET /v1/tasks/my` 取得任务，在 `POST /v1/cases/{caseId}/decisions` 作出批准，检查审批审计和 People 生效记录。加入缺人时 `WORKFLOW_ASSIGNEE_UNRESOLVED`，以及同角色未接单、不同节点、无标记空锚点、撤销、改派、过期、停用和业务自定义模板的反例。
- [ ] 单跑 `--filter 'InstallCommandTest|InstallWorkflowTemplatesTest'`，确认新角色和默认节点断言在旧实现上失败。模板测试逐项覆盖下列稳定模板码并读取已发布定义。

~~~php
[
    'lifecycle.onboarding', 'lifecycle.probation_confirm',
    'lifecycle.assignment_change', 'lifecycle.terms_change',
    'lifecycle.offboard', 'lifecycle.contract_renew', 'lifecycle.rehire',
    'employee.profile.change', 'notice.approval', 'talent.requisition',
    'talent.offer', 'talent.performance_appeal',
]
~~~

- [ ] 为清单建立精确的 `code / node_key / APPROVAL / ROLE / role_code` 对照，节点键从各所属模块预置定义读取后写入用例。兼容上述历史预置节点的 `HR_ADMIN` 条件。已有节点保持快照指定的角色，角色间授权互不替代。改派与分派使用同一候选规则，未知模板继续走当前模板明确配置的普通规则。角色申请和投影使用数据库已发布模板授权元数据，动态决定仅生成当前节点、待办、账号、授权代次及角色均有效的真实 CASE 锚点，`purpose_code` 与 `source_role` 取实际角色。
- [ ] 预置 `HR_APPROVER` 的流程列表及详情页面和批准动作。用固定 `workflow.case.read,COMPANY,P1_INTERNAL` 作入口准入，沿用 `CaseQueryService::visibleQuery()` 的参与者限制和 `TaskController::my()` 的当前账号限制。审批动作使用按待办求交的具体 CASE 授权。待办为空时显示空态。补测无关案例、未指派待办、流程管理和 IAM 写入口拒绝。两处绑定抽屉均按服务端 `assigned_case_parameter` 显示「按当前待办授权」。
- [ ] 更新 `UserRoleDrawer.vue` 的 `isBindingRow()` 和 `RoleMembersDrawer.vue` 中现有的 `HR_ADMIN` 专用回显判断。用当前和历史绑定响应验证 `HR_APPROVER` 可读、可修改、保存后可重新打开。提交仍沿用 `binding_id`、`expected_version`、`catalog_version` 和个别绑定的 UTC 有效期，`assigned_case` 由服务端校验后生成。
- [ ] 让新发布的默认模板使用 `HR_APPROVER`，保持节点键、顺序、SLA、法定业务规则和 effects。空库实体和存量版本的产生方式见 Task 7。新建案例用新发布版本，已有案例继续依据原快照。现有审批事务负责二次校验任务、幂等和生效提交。
- [ ] 复跑红灯用例及 Workflow、Lifecycle 受影响测试，加入真实普通用户的入职和转正测试。完成条件为发起、分派、批准、生效、审计可追溯，其他人尝试审批时产生拒绝且业务事实无变化。

## Task 3 · 部门人事与其他经办角色的首次绑定

**文件**　`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`、`RolePageAssignmentCatalog.php`，后二者中的目录同 Task 2。People 的 `Http/Controllers/EmployeeController.php`、`Queries/AsOfEmployeeQuery.php` 均在 `backend/app/Modules/People`。同步检查 `backend/routes/api.php`、`frontend/src/router/registry.ts` 和 `frontend/tests/unit/v27UserRoleBindings.spec.ts`。新增 `backend/tests/Feature/Install/InstallOperationalRolesTest.php`。

- [ ] 编写空库预置角色 HTTP 用例。为部门甲的人事专员只传该角色发布的部门参数，期望绑定成功且无需现成审批案。分别断言甲部门员工可读可维护、乙部门详情或修改拒绝、列表和导出合计不含乙部门。为招聘专员用现存招聘页面发起需求和录用，断言新账号可在首个案例出现前开通。对其他岗位逐一使用 Task 1 的角色清单和真实必需参数。
- [ ] 运行 `--filter InstallOperationalRolesTest`。预期部门专员现有绑定先失败于 `BINDING_PARAMETER_REQUIRED`。记录招聘专员 CASE 参数依赖和其他空对象角色的真实断点。
- [ ] 移除新库 `HR_SPECIALIST` 预置中的必填 CASE 决策授权。现有精确 CASE 委派继续由合格角色管理。员工目录使用通用的能力准入并沿用 `AsOfEmployeeQuery` 中的 `Authorizer::constrain`，在总数、分页和导出前应用真实部门范围。个体读写保留对象授权和字段档位。公司级入职由 `ONBOARDING_CLERK` 承接，公司级异动由当前有明确管理能力的普通人事管理员承接。相应的前端入口按真实动作能力显示。
- [ ] 将新库 `RECRUITER` 的 `workflow.case.read` 从必填 CASE 参数改为已有部门范围。Workflow 读取仍使用 `CaseQueryService::visibleQuery()` 的参与者约束。保留招聘业务的部门边界。为其他依赖主体的角色选择现有部门、团队或对象选择器。岗位测试覆盖真实入口与其下游事实。

~~~php
$this->getJson('/v1/employees')->assertOk()
    ->assertJsonPath('data.total', 1)
    ->assertJsonPath('data.items.0.employee_no', 'FIXTURE-HR-A');
$this->getJson('/v1/employees/'.$outsideEmploymentId)->assertNotFound();
~~~

- [ ] 复跑角色绑定、员工列表/导出、招聘和部门范围测试。比较有效授权和角色页签，检查岗位目的与实际权限一致。存量角色的授权调整通过 Task 7 的定制保留规则处理。

## Task 4 · 首期薪资创建、成员分工与对象授权

**文件**

- Payroll 的 `Services/PayrollRunService.php`、`Authorization/EloquentPayrollRunMembershipDirectory.php`、`Http/Controllers/PayrollRunController.php`、`Http/Controllers/PayrollCatalogController.php` 均在 `backend/app/Modules/Payroll`。共享契约 `backend/app/Shared/Authorization/Contracts/PayrollRunMembershipDirectory.php`。
- IAM 的 `Authorization/CapabilityCatalog.php`、`RoleTemplateCatalog.php`、`RolePageAssignmentCatalog.php`、`EloquentAuthorityBindingRepository.php`、`EloquentPrincipalAuthorityReader.php`、`PermissionProjection.php` 及 `Services/UserRoleBindingService.php` 均在 `backend/app/Modules/IAM`。新增 `backend/app/Modules/IAM/Authorization/AssignedPayrollRunAuthority.php`。
- `backend/routes/api.php`、`docs/openapi/openapi.yaml`、`frontend/src/router/registry.ts`、`frontend/src/modules/payroll/components/PayrollBatchesPanel.vue`、`frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue`。新增 `backend/tests/Feature/Install/InstallPayrollRolesTest.php`。

**接口**　新增 `POST /v1/payroll/run-drafts`，以 `payroll.run.create,COMPANY` 专用能力和现有 CSRF／幂等要求进入同一个 `PayrollRunController::store()`。新增 `GET /v1/payroll/references/run-schemes`，同一开批能力，只返回可选启用方案的 `id`、`code`、`name`。原有批次创建入口及调用方继续采用既有契约。新批次成员仍经 `POST /v1/payroll/runs/{id}/members` 写入。的批次参数依赖与首个创建断点。附加反例覆盖没有创建权、指定他人作为经办、同一个人担任多个关键岗位、跨批次、撤销成员或角色、停用账号与重试。
- [ ] 在新库薪资专员角色发布专用创建能力。专用创建能力的

- [ ] 新增空库测试。经 IAM 绑定薪资专员及三个薪资审批人账号。普通经办选择已启用方案，用专用创建动作返回 `201 DRAFT`，同事务写入本人 `PREPARER`。断言专员只查经授权的批次，未分配的审批账号执行审批被拒绝。分配后按四个不同账号验证计算、复核、审批、发布，包含审核轨迹与发布工资条事实。测试使用企业确认规则的合成输入。
- [ ] 跑 `--filter InstallPayrollRolesTest`，确认旧实现路由白名单限于开批和最小方案引用。新建对话框使用该能力与页面动作投影，经办通过现有 Payroll 服务创建批次和经办成员。工作台和空列表准入沿用已编译的读能力，预置加固定 `COMPANY/P1_INTERNAL` 的 `payroll.run.read` 供批次集合准入与目录读取；审查该能力覆盖的全部公司级 GET 返回及字段档位。批次列表在计数与分页前应用可读成员范围，批次详情和命令仍要求具体 `PAYROLL_RUN`。创建响应沿用现有字段过滤。
- [ ] 为预置 `PAYROLL_SPECIALIST` 与 `PAYROLL_APPROVER` 增加服务端声明的 `assigned_run_parameter: payroll_run`，在现有用户和角色绑定抽屉显示「按已分配批次授权」。显式传入 `{"key":"payroll_run","anchor_type":"PAYROLL_RUN","anchor_id":null}` 后由 IAM 保存 `assigned_run` 标记。校验、用户绑定、成员变更和授权预览统一走现有角色写入服务。无服务端标记的空锚点拒绝，历史精确批次绑定保持原语义。标记仅投影下面白名单能力，其他敏感操作仍走已有精确锚点委派。
- [ ] 扩展现有抽屉的绑定读取和回显，使版本化响应能识别 `PAYROLL_RUN` 的服务端标记。测试开通后刷新、历史显示、原精确批次绑定保留及重新保存，复用 Task 2 校验的版本化写入。

~~~php
[
    'PREPARER' => ['payroll.run.read', 'payroll.run.prepare'],
    'REVIEWER' => ['payroll.run.read', 'payroll.run.review'],
    'APPROVER' => ['payroll.run.read', 'payroll.run.approve'],
    'PUBLISHER' => ['payroll.run.read', 'payroll.run.publish'],
]
~~~

- [ ] 由 Payroll 提供 `activeMemberRolesForUser(int $userId, string $utcDate): array`，返回 `array<int, list<string>>`，键为真实 `run_id`。仅取生效成员行。IAM 将当前账号、授权代次、有效角色绑定及已发布能力与此契约求交，复用现有授权评估器。按批次的投影标记为任务范围，每次计算对象权限时更新。薪资专员仅投影经办成员能力，薪资审批人仅投影当前复核、审批或发布成员对应的能力。列表、详情、对象动作、授权预览和直接 API 验证一致。既有历史成员兼容由 Payroll 现有适配器负责。
- [ ] 在现有批次分配抽屉使用紧凑选择器和受保护的合格候选接口。若现有目录缺最小候选投影，增加 `GET /v1/payroll/runs/{id}/member-candidates?member_role=REVIEWER|APPROVER|PUBLISHER`，复用 `payroll.run.prepare,PAYROLL_RUN`，仅返回可担任该角色的有效账号标识和显示名。写入时重验候选、同批次人员冲突和授权，记录现有审计事件。保留 `ApprovalService::assertSod()` 作为执行时的独立检查。
- [ ] 跑定向 PHPUnit、合约与对应 Vitest，检查原创建入口、固定批次授权和历史工资回归。发布由实际发布岗做出，薪资审批沿用 Payroll 已接线的 Workflow 审批流程。

## Task 5 · 中文参考字典和可下载导入示例

**文件**

- 新增 `backend/app/Modules/Platform/Console/SeedReferenceDictionariesCommand.php`，使用 Platform 自有 `Models/DictionaryEntry.php` 与 `Services/DatabaseDictionaryReader.php`。在 `backend/bootstrap/app.php` 按现有方式注册命令，在 `backend/app/Modules/IAM/Console/Commands/InstallCommand.php` 增加 `platform:seed-reference-dictionaries` 步骤。
- `backend/app/Modules/Platform/Imports/Support/ImportTemplateDefinition.php`、`ImportTemplateWriter.php`、`backend/app/Modules/Platform/Imports/Contracts/ImportHandlerRegistry.php`、`backend/app/Modules/Platform/Imports/Services/ImportJobService.php`。
- 所属域模板使用 `backend/app/Modules/People/Imports/EmployeeImportHandler.php`、同目录 `ContractImportHandler.php`，以及 Organization、Time、Talent、Payroll 中现有 `Imports/*ImportHandler.php`。测试扩展 `backend/tests/Feature/Platform/DictionaryAdminTest.php`、`backend/tests/Feature/Imports/ImportPlatformTest.php`。

- [ ] 测试空库有缺省中文标签，重复安装后的自定义标签、排序和停用状态仍可读。基础字典从现有字段的合法枚举取值。优先落雇佣类型、合同类型和岗位类型，并核对现用表单与域校验使用的实际键。工资金额、休假天数与考勤计算规则继续由相应业务域配置。

~~~php
$this->assertDatabaseHas('sys_dictionaries', [
    'type' => 'EMPLOYMENT_TYPE',
    'code' => 'FULL_TIME',
    'label' => '全职',
    'active' => true,
]);
~~~

- [ ] 字典命令以 `type + code` 的已有唯一键只插入缺项。雇佣类型包含 `FULL_TIME 全职`、`PART_TIME 兼职`、`FIXED_TERM 固定期限`、`INTERN 实习`、`CONTRACTOR 承包人员`。在实际使用该字典的下拉显示中文标签，提交原枚举。读取未预置的历史合法值继续使用现有回显。
- [ ] 为 `ImportTemplateDefinition` 增加可选的 `array<string, string> example`，键为本域列的稳定 key。由现有模板生成器随创建或更新模式传入，更新示例只取该模式的合法列。XLSX 在「填写说明」新增「示例值」列，说明示例值为演示并需替换组织与岗位编码。「填写数据」页维持仅表头。CSV 使用现有说明区，示例与接受值对应，验证旧格式仍可预览。中文标签可以与机器接受的稳定代码同列，如「全职（FULL_TIME）」。
- [ ] 先运行 `--filter 'DictionaryAdminTest|ImportPlatformTest'` 得到红灯，然后补实现并复跑。遍历已注册模板的创建及支持的更新模式，检查必填列说明、字典可选值和中文示例。用 `FIXTURE-EMP-001`、`样例员工甲`、`DEMO-DEPT-001` 等合成数据做真实下载和预览，断言预览零业务写入。提交由所属域校验，员工导入不产生 IAM 账号。

## Task 6 · 工作台「首次使用设置」

**文件**

- 新增 `backend/app/Modules/Platform/Http/Controllers/FirstUseReadinessController.php`、`backend/app/Modules/Platform/Services/FirstUseReadinessService.php`、`backend/tests/Feature/Platform/FirstUseReadinessTest.php`。注册入口 `backend/app/Modules/Platform/Providers/PlatformServiceProvider.php` 与 `backend/routes/api.php`。
- `docs/openapi/openapi.yaml`、`frontend/src/router/registry.ts`、`frontend/src/views/WorkspaceView.vue`。新增 `frontend/src/modules/platform/workbench/FirstUseSetup.vue` 和 `frontend/tests/unit/FirstUseSetup.spec.ts`。
- 复用 `frontend/src/modules/platform/pages/SystemUsersPage.vue` 及角色绑定抽屉。采用 V2.6 实施计划、`docs/05-ui-guidelines.md` 与 ADR-0041 的布局与交互约定。

**接口**　`GET /v1/platform/first-use-readiness` 使用 `auth.session` 和 `system.settings.manage,COMPANY`，`operationId: getFirstUseReadiness`。返回 `data.items`，每项有 `code`、`label_zh`、`state` 和 `requirements`。缺项仅返回业务或岗位信息，动作目标用现有编译页面码。

~~~json
{
  "data": {
    "items": [{
      "code": "onboarding",
      "label_zh": "员工入职",
      "state": "NEEDS_SETUP",
      "requirements": [{
        "code": "APPROVER_MISSING",
        "label_zh": "请给人事审批人分配一个真实账号",
        "role_code": "HR_APPROVER",
        "target_page": "system-users"
      }]
    }]
  }
}
~~~

- [ ] 先写 API 与组件测试。权限检查覆盖未登录 `401`、普通员工管理账号 `403`、公司设置管理员 `200`，以及接口仅返回职责和缺项。基线应缺岗位或实际部门。测试开关关闭、角色存在无人、无效权限、过期或停用、未发布模板、无适用组织主管、计薪规则不齐与薪资四岗冲突。有效绑定后从 `NEEDS_SETUP` 转 `READY`，关闭功能时为 `DISABLED`，撤销后状态复原。
- [ ] 在 Platform 按首装验收清单汇总。公司基本资料、组织、工作流、分派候选、账号状态、薪资配置各自通过已存在的查询契约取得。缺少的事实由对应域提供只读契约。启用业务逐项核对实际发布模板、入口能力、候选人数、业务配置和适用范围。默认审批节点沿用 Task 2 同一候选查询，主管类按实际任职链，薪资按 Task 4 同一候选条件计算四个不同账号。缺明确主体的业务标记对应范围「待设置」或给出已就绪范围。聚合探针继续表达基础设施状态。
- [ ] 工作台按「待设置」「可以办理」「暂未启用」展示，每项给出一个清晰的下一步，如「配置入职经办人」或「新建实际部门」。根据权限投影显示「前往用户管理」「前往公司设置」等现有页面链接。用户管理允许按已发布角色预选，在原创建账号和保存角色绑定表单中确认。返回工作台或点击「刷新设置状态」重新读取服务端。员工档案业务对象仍在员工页建立。
- [ ] 用户管理使用 `system-users`（`/system/users`）和当前 `SystemUsersPage` 的建号、分配角色入口。在组件测试中分别覆盖目标页可达且有对应动作、仅可读、无目标页访问三种情形。「页面与权限」的合并菜单项只用于导航展示。
- [ ] 增加 `workspace` 的读取依赖及生成元数据，按既有只读 API 模式编译。运行 `pnpm actions:generate`、`pnpm openapi:generate`。复核生成的 `docs/generated/registered-resources.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`frontend/src/generated/pageActions.ts` 和 `frontend/src/generated/api.ts`。先检查受保护端点和按钮测试红灯，再复跑 `--filter FirstUseReadinessTest` 与 `pnpm --dir frontend exec vitest run tests/unit/FirstUseSetup.spec.ts tests/unit/WorkspaceHome.spec.ts`，最后执行 Task 8 合约与页面检查。

## Task 7 · 生产镜像安装与存量升级

**文件**　`README.md`、`deploy/scripts/docker_up.sh`、`deploy/compose/.env.example`、`deploy/scripts/tests/docker_up_guard_test.sh`、`backend/app/Modules/IAM/Console/Commands/InstallCommand.php`、`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`、`backend/app/Modules/Workflow/Services/TemplateService.php`。新增 `backend/app/Modules/Workflow/Console/PublishInstallDefaultsCommand.php`、`backend/tests/Feature/Install/FirstInstallDefaultsUpgradeTest.php` 与 `docs/runbooks/production-first-use-zh.md`。

- [ ] 新增升级夹具。包含品牌中文公司资料、自定义菜单显示、有成员的普通角色、精确 CASE 绑定、正在流转的旧 `HR_ADMIN` 案例、企业自定义模板和已发布薪资。记录应用前的关键 ID、权限、快照摘要和工资金额汇总。Test 标记为升级用的合成数据。
- [ ] 核对交付方现用的镜像导出命令、部署文件和部署方现用的安装入口，在中文指引记录镜像名及同批次 `RELEASE_TAG`、导入和启动命令。仓库 `docker_up.sh` 当前会执行 `compose build`。部署方的预构建镜像入口须复用安装脚本的空库与连接身份检查、容器内 `migrate --force` → `hrms:install` 及安装成功后启动常驻服务的顺序。若现有入口走不到这条链路，为现有脚本补使用已导入镜像的入口，保留仓库构建模式。启动前验证应用镜像已导入且版本与配置匹配。
- [ ] 空库由安装器组合目录、岗位、字典和模板，读取真实公司配置和约定的安装参数。中文指引列出公司、时区、管理员、年假及依据等输入，以及安装完成后的页面操作和「可以办理」验收。演示组织以独立示例表格提供。
- [ ] 同代 IAM 实例升级时，导入同一发布版本的后端与前端镜像，沿用部署方原数据库和持久卷。按发布指引备份、停写，在新 PHP 运行镜像的一次性容器内执行该版本要求的前向迁移，并准备目录、角色和字典。用新版服务向管理员开放设置，完成账号开通和模板发布后再恢复业务写入。存量库使用升级入口，空库安装脚本继续拒绝存量和半装数据库。
- [ ] 为已运行同代 IAM 的库制定显式、可重复发布顺序。先执行 `iam:sync-catalog --dry-run`，核对目录增量后以明确 reason 发布；再用既有角色预置命令创建新增缺项和 Platform 字典命令补缺。对既有专员角色需要改变授权的，输出当前与目标 diff，通过现有角色编辑、版本检查、预览和审计路径逐项确认。保留自定义和历史精确绑定。角色创建后先开通真实人事审批人，才切换新模板。
- [ ] 在恢复副本核对实际发布的页面状态、动作归属与普通角色授权。当前目录同步在首次发布激活完整基线，后续新增页面以草稿进入且未授予角色，也会保留管理员移除的动作。增加一条已有自定义动作归属的夹具并验证两次同步后的结果。需要变更已发布动作归属时，走现有「页面与权限」预览及带版本的页面权限写入，通过有权账号确认，逐项比对受影响的页面与角色。
- [ ] Workflow 提供 `workflow:publish-install-defaults`，默认预览，带 `--apply --reason=...` 时调用现有 `TemplateService::create()` 发不可变新版本。各域经 Workflow 合同提供 Task 2 涉及的标准定义。对已有标准模板用已发布基线的模板名与完整定义摘要比较，仅当匹配时递增版本。锁内重验版本和摘要。已是目标定义则跳过，存在企业定制则列差异供流程管理员选择。每个模板报告 `CREATE`、`UPDATE`、`UNCHANGED` 或 `CUSTOMIZED`，应用时遇到仍需配人的标准节点直接报告缺岗。先证实旧任务及其原审批账号仍能办理，再发布新版本。写入审计包含版本与原因。

以下为同代 IAM 升级在新 PHP 运行镜像内执行的预置发布步骤。该镜像的当前工作目录为 `/var/www/html`。

~~~bash
php backend/artisan iam:sync-catalog --dry-run
php backend/artisan iam:sync-catalog --reason='发布正式首装资源目录'
php backend/artisan iam:seed-role-presets
php backend/artisan platform:seed-reference-dictionaries
# 在用户管理中为人事审批人配置真实账号后，核对预览并发布。
php backend/artisan workflow:publish-install-defaults
php backend/artisan workflow:publish-install-defaults --apply --reason='启用新版人事审批模板'
~~~
- [ ] 在恢复副本演练目录发布与模板切换。分别核对发布一次、重试后无重复、模板版本冲突回退、管理员离场后普通账号可用。按所属模块的授权、快照和薪资对账证据断言差异，旧库的 V2.7 生产回填与切换按现有放行记录执行。留意该仓库 `iam:migrate-v27 --apply` 当前禁用。
- [ ] 回归 `--filter 'FirstInstallDefaultsUpgradeTest|InstallCommandTest'`，运行 `bash deploy/scripts/tests/docker_up_guard_test.sh`。确认空库走正式安装路径，旧库由原脚本在迁移前拒绝，发布文档写明现有库的独立入口和经备份恢复的回退方式。

## Task 8 · 真实环境验收和交接

**文件**　新增 `frontend/playwright.first-install.config.ts`、`frontend/tests/e2e/real/production-first-install.spec.ts`、`docs/implementation/v27/production-first-install-evidence.md`。引用现有 `frontend/playwright.real.config.ts` 的 Chromium 参数、`deploy/scripts/docker_up.sh`、`deploy/scripts/mysql_backup_restore.sh` 和 `docs/implementation/v27/release-checklist.md`。

- [ ] 在独立 Compose project、端口、DB 名和私有环境变量下运行仓库正式安装命令。使用 MySQL 8.4、Redis、MinIO、队列、调度器及实际 HTTP 镜像。先确认专用库无表，设置真实等价的合成公司和管理员输入，通过非 demo 入口启动。首装命令与演练环境依赖均以 README 和 `deploy/compose/.env.example` 为基线。记录提交、镜像标识、安装退出码和就绪响应。数据库验证安装时仅一个账号，预置目录/岗位/模板齐全且中文，无演示员工。
- [ ] 用上述提交构建并按实际交付方式导出生产镜像。在与构建端隔离、无源码的部署环境中导入交付物，按 Task 7 记录的部署方入口完成空库安装。核对导入前后和实际运行的应用镜像标识，以及安装过程中是否触发应用镜像构建。浏览器首装验收连接这个实例。

~~~bash
export COMPOSE_PROJECT_NAME=factoryhr-first-install-acceptance
export DB_DATABASE=factoryhr_first_install_acceptance
export HTTP_PORT=5184
export RELEASE_TAG=first-install-acceptance
export GIT_SHA="$(git rev-parse HEAD)"
# 从本次隔离演练的环境注入 ADMIN_PASSWORD 等必需值。
bash deploy/scripts/docker_up.sh
~~~

- [ ] 新增首装专用 Playwright 配置，要求 `HRMS_FIRST_INSTALL_URL`、`HRMS_FIRST_INSTALL_ADMIN` 和 `HRMS_FIRST_INSTALL_PASSWORD` 均配置。浏览器请求指向已部署 Nginx，默认无 storageState，禁用依赖 demo 账号的 auth setup。测试由安装管理员经真实界面新建合成组织和岗位，开通普通账号并找到「按当前待办授权」。为不同角色启动独立浏览器会话。首次开通前后分别验证设置卡的状态。
- [ ] 普通入职经办提交、普通人事审批人批准、员工档案页看见已生效记录。在同一实际数据链验证转正。对正常路径保存页面、HTTP 和数据库证据，检查任务当前指派人、审批人、案例快照和任职状态。对外部门、非指派审批、撤销角色做真实拒绝及无写入断言。
- [ ] 启用薪资并通过真实设置入口配置所需制度。在真实前端走开批、分配三岗、锁定输入、计算、复核、批准、发布，核对四个真实且不同的 actor、业务批次状态、已发布工资条及整数分汇总。验证其他批次无需曝光、同人作两岗被拒绝、未配置时明确提示处理顺序。其余启用业务按首装清单运行实际 API 与数据库验证。

~~~powershell
pnpm --dir frontend exec playwright test --config playwright.first-install.config.ts --project=first-install-chromium
~~~

- [ ] 在隔离环境运行备份恢复演练。用旧版部署实例的恢复副本，导入同批次新版镜像并按 Task 7 升级，确认数据库与持久卷沿用且首装器未运行。保存镜像标识、恢复表摘要、升级前后稳定 ID、IAM 审计、历史案例与模板快照、旧工资条及金额摘要。经办和审批人各用普通账号完成升级后的真实操作。失败或未执行的项目分别记录 `FAIL` 或 `NOT RUN`。
- [ ] 运行下面的影响范围门禁。每条命令必须查看退出码。记录定向失败和成功、受影响模块的集成记录、来源命令及证据路径。仓库生成产物与当前 HEAD 一致才进入交接。

~~~powershell
$backendGates = @(
    ,@('-d', 'memory_limit=1G', 'vendor/bin/phpunit', 'tests/Feature/Install', 'tests/Feature/IAM', 'tests/Feature/Workflow', 'tests/Feature/Lifecycle', 'tests/Feature/People', 'tests/Feature/Payroll', 'tests/Feature/Imports', 'tests/Feature/Platform', 'tests/Feature/Talent', 'tests/Feature/Engagement', 'tests/Contract', 'tests/Unit')
    ,@('vendor/bin/pint', '--test')
    ,@('-d', 'memory_limit=1G', 'vendor/bin/phpstan', 'analyse', '--no-progress')
    ,@('artisan', 'capability:audit')
    ,@('artisan', 'arch:test')
)
Push-Location backend
try {
    foreach ($gate in $backendGates) {
        ..\.tools\php\php.exe @gate
        if ($LASTEXITCODE -ne 0) { throw "Backend gate failed: $gate" }
    }
} finally {
    Pop-Location
}
~~~

~~~powershell
foreach ($gate in 'openapi:lint', 'openapi:validate', 'openapi:check', 'actions:check', 'typecheck', 'lint', 'test:unit') {
    pnpm run $gate
    if ($LASTEXITCODE -ne 0) { throw "Frontend or contract gate failed: $gate" }
}
$env:VITE_API_MODE = 'http'
pnpm --dir frontend run build
if ($LASTEXITCODE -ne 0) { throw 'HTTP frontend build failed' }
foreach ($audit in 'audit_page_model', 'audit_ui_primitives', 'audit_user_copy', 'audit_route_coverage') {
    node "scripts/$audit.mjs"
    if ($LASTEXITCODE -ne 0) { throw "Product gate failed: $audit" }
}
~~~

- [ ] 按 Superpowers 评审核对八项任务并整理证据。单独记录安装脚本通过、启用业务可办、跨范围拒绝、恢复副本升级这四项结果。把仍缺的业务负责人和公司制度按中文页面列给部署人员。正式发布决策按现有发布清单及本次真实证据记录。
