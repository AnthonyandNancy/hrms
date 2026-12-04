# FactoryHR 全量后台验收审计记录（2026-12-04）

- 审计方式：Playwright MCP 真实浏览器 + 真实 Laravel/MySQL/Redis 栈
- 环境：`http://127.0.0.1:5180`，构建 `ee5924b0`（镜像 `factoryhr/*:v27-main-ee5924b0-20261204100721`）
- 账号：`v25.admin`（安装器创建，`SUPER_ADMIN`）
- 数据库：MySQL `factoryhr`，全新重建后基线
- 范围：27 个注册路由（桌面 1440×1000 + 移动 360×800）、主要写操作入口、错误语义、空状态、治理页文案、响应式
- 结论：**存在 1 个 Sev2 核心流程阻断族、多个 Sev3 语义/样式缺陷、多处文档与证据不一致**。未修改任何源码；审计产生的测试数据按用户要求保留。

---

## 0. 数据库基线（审计开始前）

| 项 | 数量 |
|---|---|
| users | 1 (`v25.admin`) |
| user_roles | 1 (`SUPER_ADMIN`, auth_version 1) |
| roles | 13 |
| persons / employments / assignments | 0 / 0 / 0 |
| cases / workflow_tasks | 0 / 0 |
| notices | 0 |
| payroll_runs / payslips | 0 / 0 |
| workflow_templates | 17（10 Workflow + 7 Lifecycle） |
| leave_types / calendars / shift_templates | 3 / 1 / 1 |

审计后新增（保留，未清理）：1 个异动案例 `CASE-20261204-000001`、3 条公告草稿、2 条 `user_roles` 测试记录。

---

## 1. 用户报告错误的完整根因链

```
全新安装（hrms:install）
  ├─ 仅创建 1 个 SUPER_ADMIN 用户
  ├─ 0 员工 / 0 任职 / 0 manager assignment
  └─ 0 个 HR_ADMIN 角色成员
        ↓
入职模板 lifecycle.onboarding 节点 hr_review:
  assignee_rule = { type: ROLE, role_code: HR_ADMIN }
        ↓
CaseService::resolveAssignees()
  → IamAssigneeDirectory::userIdsWithRole('HR_ADMIN')
  → EloquentUserAudienceDirectory 精确匹配 user_roles.role_code='HR_ADMIN'
  → []（SUPER_ADMIN 的通配符不会成为 HR_ADMIN 成员）
        ↓
createTasksForNode() 无 PENDING task
        ↓
throw ValidationException(
  ['assignee' => ['Approval node has no eligible assignee.']],
  'Approval node has no eligible assignee.'
)
        ↓
HTTP 422 / code=VALIDATION_FAILED / data.fields.assignee
（无稳定 reason、无中文、无修复指引）
        ↓
前端：
  - EmployeeCreateDrawer：白名单无 assignee → 只显示“提交内容未通过校验，请检查输入。”
  - MovementDetailPage：直接显示 reason.message → 英文原文 ×3 处
  - RequisitionFormDrawer：字段摘要列出英文
  - NoticesPage：`提交审批未完成：Approval node has no eligible assignee.`
```

### 关键代码证据

| 位置 | 内容 |
|---|---|
| `backend/app/Modules/IAM/Console/Commands/InstallCommand.php:127-142` | 安装器只创建管理员并 `iam:bind-role --role=SUPER_ADMIN` |
| `backend/app/Modules/Lifecycle/Domain/CaseTemplateCatalog.php:29-36` | `lifecycle.onboarding` 节点 `hr_review`，`ROLE=HR_ADMIN` |
| `backend/app/Modules/Engagement/Adapters/NoticeApprovalWorkflowAdapter.php:29-38` | 公告审批同样 `ROLE=HR_ADMIN` |
| `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php:46-53` | ROLE 规则查 `user_roles` 成员 |
| `backend/app/Modules/IAM/Services/EloquentUserAudienceDirectory.php:40-47` | 精确 `whereIn('user_roles.role_code', $roleCodes)` |
| `backend/app/Modules/Workflow/Services/CaseService.php:315-320` | 抛 422 + `fields.assignee` |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php:68-70` | `SUPER_ADMIN` 仅 `*` 通配，不是 HR_ADMIN |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php:171` | HR_ADMIN 的 `workflow.case.decide` 为 `CASE` 锚点，CLI 无法直接绑 |
| `docs/07-business-rules.md:449-451` | 文档已声明“production seeds must create an HR_ADMIN assignee”，但安装器未实现 |
| `docs/adr/0017-production-install-baseline-and-mfa-login.md:22-30` | 安装基线要求 1 管理员 + 0 员工，但未要求创建审批人 |

### 实测响应

```json
{
  "code": "VALIDATION_FAILED",
  "message": "Approval node has no eligible assignee.",
  "data": { "fields": { "assignee": ["Approval node has no eligible assignee."] } },
  "request_id": "01M8ZFYGF62JFR2R5JTJGAB223"
}
```

---

## 2. 已复现缺陷清单

### Sev2（核心流程不可用 / 语义错误）

| ID | 缺陷 | 复现路径 | 证据 |
|---|---|---|---|
| S2-1 | 全新安装首位员工必然失败 | 员工列表 → 新建员工 → 填必填项 → 保存 | 422；抽屉只显示“提交内容未通过校验，请检查输入。” |
| S2-2 | 审批人缺失被归为 422 字段校验 | 任意提交审批入口 | `data.fields.assignee`，无 `reason` |
| S2-3 | 异动详情英文原文 ×3 处 | `/hr/movements/11` → 提交审批 | 页面级、提交区、撤回区同时显示 `Approval node has no eligible assignee.` |
| S2-4 | 招聘需求保存英文错误 | 招聘需求 → 新建 → 选组织 → 保存 | `请修正以下字段` + `Approval node has no eligible assignee.` |
| S2-5 | 公告提交审批英文错误 | 公告管理视图 → 提交审批 | `提交审批未完成：Approval node has no eligible assignee.` |
| S2-6 | 角色分配功能完全不可用 | 用户管理 → 分配角色 → 刷新授权 | 接口 200，但前端提示“授权数据无法验证”，所有按钮禁用；根因 `current/history` 同一 `binding_id` |
| S2-7 | 异动入职表单已填仍报必填 | 异动 → 发起异动 → 入职办理 | 姓名/工号/组织/工作地点显示红色“请输入/请选择”，提交被拦截；`prop` 与 model 键不一致 |
| S2-8 | 异动草稿丢失员工姓名 | 异动入职 → 保存草稿 → 列表/详情 | 员工列 `—`，标题 `Onboard TST-0002`（英文） |
| S2-9 | 无字段权限时工资金额伪装为 0 | 代码级 | `normalise.ts` 注释明写 “map to 0” |
| S2-10 | `is_privileged` 硬编码为 `SYSTEM_ADMIN` | 代码级 | `http.ts:178-189` |
| S2-11 | 合同状态硬编码 `ACTIVE` | 代码级 | `http.ts:143-164` |

### Sev3（治理页、文案、可用性）

| ID | 缺陷 | 证据 |
|---|---|---|
| S3-1 | 页面管理显示 `menu-group-*` 内部标识 | 截图；`SystemPagesPage.vue:643-645` |
| S3-2 | 页面管理详情页名称为 `Employee Detail` 等英文 | API `name_zh` 即英文 |
| S3-3 | 角色页角色名/用途全英文，混用 `PROTECTED/NORMAL` | 截图；`SystemRolesPage.vue:193` |
| S3-4 | 权限页名称列混编码与中文，动作类型英文 | 截图；`SystemPermissionsPage.vue` |
| S3-5 | 权限预览同一能力重复两遍（“未声明”+SUPER_ADMIN） | `/v1/users/1/permissions-preview` |
| S3-6 | 公告保存后默认视图看不到，需切“管理视图”并手动查询 | 接口 `all=0 / managed=2` |
| S3-7 | 公告表单错误重复两遍、摘要块重复两次 | 现场 |
| S3-8 | 详情页标题/浏览器标签暴露路由名 | `employee-detail`、`hr-movements-by-id`、`payroll-run-detail`、`workflow-case-detail` |
| S3-9 | `/not-found` 无正文、无返回入口 | body 42 字符 |
| S3-10 | 移动端权限页整页横向溢出 | 360px 视口 `scrollW=460` |
| S3-11 | 账户页 16 个会话无分页/折叠 | 现场 |
| S3-12 | 403/404 合并、500/503 无 request_id、错误在浮层外或仅 Toast | 前端审计；`errors.ts:76-85` |
| S3-13 | 后端无 zh-CN 错误层，英文系统性外泄 | `config/app.php:91`；`ValidationException.php:19` |
| S3-14 | 公告列表无“申请状态/生效状态”双线 | 仅单一“状态”列 |
| S3-15 | 招聘预算字段标“预算（分）”，业务人员易误填 | 现场 |
| S3-16 | 培训/出差/福利移动端 tabs 横向溢出 | 360px 实测 |

补充截图（角色授权抽屉，辅助核对页面目录与页面显示名）：

- [页面授权目录与页面显示名](../evidence/v27/2026-12-04-acceptance-audit/role-auth-pages-tab.png)
- [展开后详情页显示名](../evidence/v27/2026-12-04-acceptance-audit/role-auth-expanded.png)

### Sev4（文档/证据）

| ID | 问题 |
|---|---|
| S4-1 | README First run 使用不存在的 `--legal-entity-code/--legal-entity-name` |
| S4-2 | docs/12 仍指导已禁用的 `docker_up.sh --reset` |
| S4-3 | 公告整改计划 43 个 checkbox 全未勾选，signoff 已写 PASS |
| S4-4 | docs/09/11/12 宣称无未关闭 Sev1/Sev2，与复现矛盾 |
| S4-5 | 测试计数 722/818、125 paths/139 ops 与实际 347/445 不一致 |
| S4-6 | README 称 Talent 无前端页面、前端未 scaffold，实际已有页面 |
| S4-7 | docs/06 的 `onboarding.request` 与实际 `lifecycle.onboarding` 分裂 |

---

## 3. 正确的实现（避免误判）

- 审批人解析失败时拒绝提交并回滚事务，符合 `docs/06-workflows.md:75`。
- 空库下员工、异动、合同、薪资、绩效、培训、招聘、公告等列表空状态可用。
- 薪资页“尚无可用薪酬方案，请先在‘配置’中创建方案”+ 禁用创建，是正确范式。
- 审批中心空状态文案符合规范。
- 27 个页面加载无 5xx、无控制台报错。
- 移动端导航已切换汉堡菜单。

---

## 4. 建议修复顺序

1. 新增稳定 reason `APPROVER_NOT_CONFIGURED` / `WORKFLOW_ASSIGNEE_UNRESOLVED`，中文可操作文案，移除 `fields.assignee`。
2. `hrms:install` 增加 assignee readiness 检查（不自动造员工），`/v1/health/ready` 增加 `workflow_assignees`。
3. 修角色绑定 DTO 唯一性校验，让 UI 能分配角色。
4. 修 `BusinessField.prop` 与 model 键映射。
5. 建立后端 reason→zh-CN 字典，前端禁止直接渲染 `reason.message`。
6. 治理页去内部标识、字典化 `kind`/风险/动作类型、权限预览去重。
7. 修 README/docs/02/docs/12 与 signoff。

---

## 5. 复现命令

```bash
# 真实栈
curl http://127.0.0.1:5180/v1/health

# 审批人缺失（需登录会话 + CSRF）
POST /v1/employees/onboard
POST /v1/cases/{id}/submit
POST /v1/recruitment/requisitions
POST /v1/engagement/notices/{id}/submit

# 角色绑定缺陷
GET /v1/users/1/role-bindings   # current[0].binding_id == history[0].binding_id
```

---

## 6. 审计边界

- 只读审计，未修改任何受版本控制的源码。
- 未运行 `gate:all`；结论来自 Playwright 真实浏览器、真实 API 响应、数据库只读查询与源码对照。
- 审计产生的测试数据按用户要求保留。
