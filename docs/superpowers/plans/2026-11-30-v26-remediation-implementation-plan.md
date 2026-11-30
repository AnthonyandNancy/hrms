# Implementation Plan

## V2.6 Remediation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 解决 V2.6 已确认的 14 类根因和主业务闭环：菜单归并但授权不扩张、公共搜索/表单/选择器/浮层契约、出差台账与详情、假勤工作台主体语义、员工异动快捷入口、绩效/招聘筛选、仪表盘真实投影与局部布局/动效整改。

**Architecture:** 保留 Vue 3 + TypeScript + Element Plus + Pinia 和现有模块边界；先修公共 UI 原语与契约，再迁移本计划明确列出的业务页面。权限仍由服务端 page_code/capability/data scope 决定，菜单只改变展示归属。出差新增最小只读详情 API；Payroll/Talent 通过各自 Contract 发布 Reporting 真实投影，Reporting 不直接跨域查表。

**Tech Stack:** Vue 3.5, TypeScript, Element Plus, Pinia, Vitest, Playwright, Vite, pnpm, Laravel/PHPUnit, OpenAPI 3.1.

**Approved scope:** 用户确认“围绕 V2.6，解决 V2.6 的问题；不需要全量门禁和测试，快速完成 V2.6 的所有内容”。本计划据此覆盖 V2.6 的根因和主闭环，不覆盖 198 个 Vue 文件的机械迁移、37 路由全量视觉黄金基线或全量 `gate:all`。

## Global Constraints

- 只修改本计划列出的范围；发现额外文件必须先暂停并提交 Plan Adjustment。
- 不扩大现有权限；菜单合并不改变任何 page_code、capability、data scope 或字段规则。
- 每个表只有一个写入 owner；Reporting 只能通过 Payroll/Talent Contracts 读取，不直接查对方表。
- 金额只用整数最小货币单位；Payroll 代码不得使用 float。
- OpenAPI 3.1 是 API 唯一事实来源；新增/变更路由必须同步 OpenAPI、生成物、capability 与测试。
- 使用 `--v25-*` token；不新增第二套 UI 库、不引入 CDN/远端字体。
- 不编辑已合并 migration；不修改生产数据；不删除用户、任职、审计或授权历史。
- UTC 存储，业务日期由公司时区/日历确定。
- 未执行检查标记 `NOT RUN`，不得写成 PASS；本次不运行全量 `gate:all`。
- 保持员工详情、异动详情原 URL 与 `page_code`。
- 不新增员工自助能力，不恢复 SELF 业务授权。

---

## 1. Goal

### 1.1 本次修改目标

1. **R01 员工档案归并**
   - 员工异动归入“员工档案”展示组；
   - 审批中心从 lifecycle override 移到系统/全局流程入口；
   - 保持员工、异动、审批各自 page_code/capability 独立。
2. **R02 搜索样板**
   - 绩效、招聘改为左 label、显式查询/重置、状态选择器不缩窄、不重复请求。
3. **R03/R04/R05 公共 UI 根因**
   - SearchPanel 支持 typed model、applied snapshot、显式 query/reset、竞态；
   - BusinessForm/BusinessField 使用真实 ElFormItem、prop/rules、左 label；
   - 五类 Picker 默认关闭、按需加载、跨页回显、日期/授权/父对象失效处理。
4. **R06/R07 出差闭环**
   - 合并 summary/requests；
   - 空员工查授权台账；
   - 筛选主体与登记主体分离；
   - 详情按 ID，不再搜前 100；
   - 修复报表 capability 名称。
5. **R08 假勤主体**
   - 考勤、请假、加班移除工作台顶部常驻个人主体；
   - 查询可空、写入必选；
   - 规则/统计/月结不被个人筛选阻断；
   - 去残留自助文案。
6. **R09 异动表单**
   - MovementFormDrawer 去嵌套 grid/顶部手写 label；
   - 标准 ElFormItem、rules、中文枚举；
   - 员工详情提供快捷异动并显式预填。
7. **R10/R11 布局与卡片**
   - MetricCard 改语义卡片 + 独立下钻按钮；
   - 清理旧 `.page`/`.filters`/绿色 hover；
   - 7 指标网格 4/3/2/1。
8. **R12 路由动效**
   - AppShell 接入 Transition；
   - query 变化不 remount、不重复 API；
   - 保留 Suspense/ErrorBoundary。
9. **R13 UI 审计**
   - main.css 纳入样式门禁；
   - 增加 form-item、常驻 picker、重复布局检查；
   - 扩展现有负例测试。
10. **R14 仪表盘真实投影**
    - 新增真实 PayrollCostDirectory / RecruitmentFunnelDirectory；
    - 替换 provider 默认 unavailable 绑定；
    - 0/未配置/无权语义保持。

### 1.2 不包含内容

- 198 个 Vue 文件、37 路由逐页迁移到 SearchPanel/BusinessField。
- 464 处手写 label 全量清零。
- 41 处 Picker 调用全部迁移；只迁移本计划业务闭环必需调用方。
- 全量 `pnpm gate:all`。
- 全部 37 路由 × 全角色真实浏览器矩阵。
- 全量像素级截图黄金基线。
- 菜单缓存版本、默认菜单种子（当前代码不存在）。
- 员工“状态”筛选：当前 `employees/api.ts` 与页面均无此参数；本次不新增，等产品确认后单独立项。
- 薪酬公式编辑器、福利、培训、组织岗位、合同全页重写。
- 多主题、国际化、租户/多公司能力。

### 1.3 成功标准

1. 超管、仅员工档案、仅异动、均无权限四类角色的菜单和访问符合权限边界。
2. 绩效/招聘筛选只在点击查询/重置时各发一次请求；状态选择不自动请求。
3. SearchPanel/BusinessForm/FormDrawer/FormDialog 的公共契约有单测通过。
4. 五类 Picker 默认关闭，首次展开才加载；跨页多选、慢请求、403、历史失效项有测试。
5. 出差未选员工时可查授权台账；登记必须选员工；>100 条详情按 ID 可打开；旧 query 兼容。
6. 无员工绑定的管理账号可读考勤明细/打卡、请假台账、加班台账/规则；新增/补卡/排班/结算仍要求主体。
7. 员工详情可发起转正/调岗/调薪/离职，员工预填且无权限不显示。
8. 仪表盘 7 卡网格/等高/去重告警；真实投影能反映已发布工资和候选人阶段。
9. 相关单测、Typecheck、Build、快速审计通过；未执行项明确 NOT RUN。
10. 不修改业务数据、不改变 V2.4 薪资历史、不扩大授权。

---

## 2. Current Understanding

### 2.1 当前实现

#### 导航与权限

- `frontend/src/router/registry.ts` 手维护 37 条页面元数据，其中 26 条有菜单。
- `frontend/src/router/navigation.ts`：
  - `GROUP_ORDER` 固定 17 个业务组；
  - `GROUP_BY_MENU['员工异动'] = 'lifecycle'`；
  - `GROUP_OVERRIDE_BY_PAGE.workflow = 'lifecycle'`；
  - `BADGE_BY_GROUP.lifecycle = 'approvals'`。
- `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`：
  - `hr-movements`/`hr-movements-by-id` 仍使用“员工异动”菜单组；
  - workflow 已是“系统管理”。
- `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`：
  - 角色模板按菜单组批量选择页面；
  - 合组若不改此处会扩大授权。
- 前端实际授权来自 `/v1/me/permissions` 的 `page_code/path`，菜单组只影响展示。

#### 公共 UI

- `SearchPanel.vue`：
  - `modelValue: Record<string, string>`；
  - 内部 draft 与父级可能脱节；
  - 原生 form + flex；
  - 所有字段 `trim()`；
  - 重置不发查询；
  - 模板调用数 0。
- `BusinessForm.vue`：
  - 默认 top、2 列；
  - 只有 grid，不产生 ElFormItem；
  - 业务 rules 基本未用。
- `FormDrawer.vue`：
  - body 首 padding 为 0；
  - 外层 `.el-drawer__body` padding 0；
  - dirty 关闭为自建 dialog。
- `FormDialog.vue`：
  - 错误区在滚动 body 外；
  - padding 与 header/footer 不统一。
- `PageShell.vue`：
  - `partial` 只渲染 banner，不渲染 body。
- `AppShell.vue`：
  - 使用 `:key="route.fullPath"`；
  - 未接入 motion Transition。

#### 五类 Picker

- 均在 `frontend/src/shared/ui/pickers/`；
- 常驻 `ul/listbox`；
- 员工/部门挂载即请求；
- 员工单选不收起；
- 部门前端只保留 ACTIVE；
- 合同调用 `/v1/employments/contracts`；
- 方案请求不带 `as_of`；
- `lookups.ts` 员工 `include_archived` 固定 0。

#### 出差

- `TravelWorkspacePage.vue` 默认 `summary`；
- summary/requests 复用同一面板并复制常驻 subject；
- `selectedEmploymentId` 同时承担筛选/登记；
- `TravelRequestsPanel.load()` 在 requests + 空 subject 时提前 return；
- 详情找当前页，否则请求 `page_size=100`；
- 后端 `GET /v1/travel/requests?view=team` 已支持空员工授权范围；
- 无 `GET /v1/travel/requests/{id}`；
- `TravelReportPanel` 检查不存在的 `time.travel.report.read`。

#### 假勤

- 考勤：
  - 顶部统一筛选；
  - 管理账号未选员工时 `loadPeriod()` 清空返回；
  - 单员工月投影必须主体；
  - records/punches 支持空主体授权范围；
  - 规则/班次/月结/设备独立。
- 请假：
  - 全局 `selectedEmploymentId` 驱动余额/台账/代申请；
  - 后端台账 `scope=all` 支持空员工；
  - 余额/ledger 仍需主体；
  - 仍有 `mine` 和“本人”文案。
- 加班：
  - 顶部常驻 subject；
  - `load()` 只在已选员工时请求团队台账；
  - 后端 `view=team` 支持空员工；
  - settlements/timeoff 仍按主体；
  - mine/requests 同义入口并存。

#### 员工异动

- `MovementFormDrawer.vue`：
  - BusinessForm 内再套 grid；
  - 手写 label/星号；
  - STANDARD 自由文本；
  - 无 `initialEmploymentId`；
  - `resetDraft()` 清空员工。
- `EmployeeDetailPage.vue`：
  - 只有 edit/archive/restore；
  - 无转正/调岗/调薪/离职快捷入口。
- `EmployeeFilter.vue`：
  - 250ms 自动查询；
  - 手写顶 label。

#### 仪表盘

- `MetricCard.vue` 整卡 ElButton；
- `.metric-grid` 只有 3/2/1；
- 不可用原因在页面 banner、卡片、section 重复；
- 7 指标定义和 0/未配置/无权语义已正确；
- `ProjectionBuilder` 只消费 Contracts；
- 生产默认绑定：
  - `UnavailablePayrollCostDirectory`
  - `UnavailableRecruitmentFunnelDirectory`
- 没有真实实现，只有测试 fake。

### 2.2 数据流/调用链

#### 菜单

`PermissionResourceCatalog` → `/v1/me/permissions.pages` → `session.pages` → `visibleNavigation(capabilities, pages)` → `buildNavigation` → `AppShell` sidebar。

#### 出差列表

`TravelWorkspacePage` → `TravelRequestsPanel.load()` → `getTravelRequests({view:'team',...})` → `TravelController::index` → `TimeRequestScope::actor` → `TravelService::requestProjection` → `requestQuery` 按 scope/employee/department/status/date 过滤 → `ProjectionResponder`。

#### 出差详情（目标）

`openDetailById(id)` → 新增 `GET /v1/travel/requests/{id}` → `TravelController::show` → 读取 BusinessTripRecord → `TimeRequestScope` 重校 → `TravelService::requestPayload` → 返回单条 TravelRequest。

#### 假勤

- 考勤月度：`getAttendanceDays` → `AttendanceController::month` → `subjectEmployment` 单员工。
- 考勤明细：`getAttendanceRecords` → `AttendanceRecordController::index` → `AttendanceRecordQuery` 按 actor scope 过滤，可空 employee。
- 请假台账：`getLeaveRequests({scope:'all'})` → `LeaveController::requests` → `scopedRequests` 按 MANAGED/COMPANY 范围。
- 加班台账：`getOvertimeRequests({view:'team'})` → `OvertimeRequestController::index` → `teamScope` 按 actor scope。

#### 仪表盘投影

`DashboardService/MetricQueryBuilder` → `ProjectionBuilder` → `PayrollCostDirectory`/`RecruitmentFunnelDirectory` → `ProjectionRow` → dashboard metrics/sections。

### 2.3 已确认的影响范围

- 直接业务闭环：导航/权限、公共 UI、五类 Picker、出差、考勤、请假、加班、员工异动、绩效、招聘、仪表盘。
- 关联但不改业务逻辑：通知、Workflow、Payroll 发布链、Time 考勤/薪资事实、Reporting Contracts。
- 必须同步：相关单测、OpenAPI/endpoint matrix、生成物、UI 审计测试。
- 不纳入：全量 37 页面迁移、全量门禁、全量视觉基线。

---

## 3. Implementation Steps

> 每一步先写/更新失败测试，再实现，再跑相关验证。提交只在用户批准 Coding 后按项目规则执行。

### Step 1: 菜单归并与授权边界

#### Target

- Modify: `frontend/src/router/navigation.ts`
- Modify: `frontend/src/router/registry.ts`
- Modify: `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
- Modify: `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`
- Test: `frontend/tests/unit/navigation.spec.ts`
- Test: `frontend/tests/unit/shellMenu.spec.ts`
- Test: `frontend/tests/unit/routeRegistry.spec.ts`
- Test: `backend/tests/Contract/PagePermissionCoverageTest.php`

#### Current Behavior

- 异动是独立 lifecycle 组；
- workflow 被 override 到 lifecycle；
- 角色模板按菜单组选择页面；
- 合组会连带授权。

#### Change

1. `navigation.ts`：
   - `GROUP_BY_MENU['员工异动'] = 'people'`；
   - `GROUP_LABEL.people = '员工档案'`；
   - `GROUP_ORDER` 删除 `'lifecycle'`；
   - `GROUP_OVERRIDE_BY_PAGE.workflow = 'system'`；
   - `BADGE_BY_GROUP` 删除 lifecycle，增加 `system: 'approvals'`；
   - `NavigationGroup` 删除 `'lifecycle'` 或保留为不可达兼容类型？**选择删除**，并修所有编译引用。
2. `registry.ts`：
   - `hr-movements.menu.group = '员工档案'`；
   - `menu.label` 保持“异动列表”；
   - 不修改 page_code/capability/requiredApis。
3. `PermissionResourceCatalog.php`：
   - `hr-movements`、`hr-movements-by-id` 的 `menu_group = '员工档案'`；
   - workflow 保持“系统管理”。
4. `RolePageAssignmentCatalog.php`：
   - 将 `select($pages, [...组名...], [...路径...])` 改为显式 page_code 集合；
   - 先记录变更前每角色 pages/actions；
   - HR_ADMIN、HR_SPECIALIST、LINE_MANAGER 等保持原页面集合；
   - 不得因合并新增异动页或员工页；
   - 不删除已有 page_code。
5. 测试：
   - 四类角色菜单：超管、仅员工档案、仅异动、均无；
   - workflow 唯一入口；
   - 旧 URL 可达；
   - before/after 角色页面集合差异为空（除明确批准项）。

#### Reason

菜单归属错误导致信息架构重复和审批入口错位；按组选择角色页面在合组时会扩大授权。

#### Risk

- `NavigationGroup` 类型删除会影响测试/其他 import；
- 角色模板改动可能改变默认角色页面；
- `/system` 组 badge 可能与通知 badge 冲突；
- registry 与后端 catalog 不一致会导致权限树/侧边栏分裂。

#### Verification

```bash
pnpm --dir frontend test:unit -- navigation.spec.ts shellMenu.spec.ts routeRegistry.spec.ts
cd backend && php artisan test --filter=PagePermissionCoverageTest
```

期望：全部 PASS；四类角色菜单符合预期；workflow 仅 system；角色页面集合与基线一致。

---

### Step 2: SearchPanel / SearchField 契约

#### Target

- Modify: `frontend/src/shared/ui/SearchPanel.vue`
- Add: `frontend/src/shared/ui/SearchField.vue`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`

#### Current Behavior

- 字符串 model、内部 draft、flex、reset 不查询、无 typed 语义。

#### Change

1. `SearchPanel` 改为泛型：

```ts
type SearchModel = Record<string, unknown>

const props = withDefaults(defineProps<{
  modelValue: SearchModel
  defaults: SearchModel
  whitelist?: string[]
  loading?: boolean
}>(), {
  whitelist: () => [],
  loading: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: SearchModel]
  query: [value: SearchModel]
  reset: [value: SearchModel]
}>()
```

2. `normalise()`：
   - 只保留 whitelist；
   - `undefined`/`''`/`null` 删除；
   - `0`、`false` 保留；
   - 不调用 `trim()`；
   - 生成新对象。
3. `query()`：emit `update:modelValue` + `query` 各一次。
4. `reset()`：
   - 用 `structuredClone(defaults)` 恢复；
   - emit `update:modelValue` + `reset` 各一次；
   - 页面只发一次列表请求。
5. `SearchField.vue`：

```vue
<template>
  <el-form-item :label="label" :prop="prop" :label-width="labelWidth" class="search-field">
    <slot />
  </el-form-item>
</template>
```

6. `SearchPanel` 模板：

```vue
<el-form :model="modelValue" label-position="left" class="search-panel" @submit.prevent="query">
  <div class="search-panel__grid"><slot /></div>
  <div class="search-panel__actions">
    <el-button type="primary" native-type="submit" :loading="loading">查询</el-button>
    <el-button :disabled="loading" @click="reset">重置</el-button>
  </div>
</el-form>
```

7. CSS：
   - `display:grid`；
   - `grid-template-columns: repeat(3, minmax(0,1fr))`；
   - `@media (max-width:1199px)` 2 列；
   - `@media (max-width:839px)` 1 列；
   - `:deep(.el-form-item__label)` 80px；
   - `:deep(.el-form-item__content)` `min-width:0; width:100%`。
8. 测试：
   - 0/false 保留；
   - 日期 tuple 不 trim；
   - reset 一次 query；
   - whitelist 外字段不提交；
   - 空对象不残留。

#### Reason

现有 SearchPanel 不能安全推广；必须先成为唯一搜索契约。

#### Risk

- 现有调用 0，但 `sharedUiPrimitives.spec.ts` 断言旧序列化；
- 泛型在 Vue SFC 中可能退化为 `Record<string, unknown>`；
- 若页面使用 ref 对象，structuredClone 可能丢失 Date；日期必须保持字符串/tuple。

#### Verification

```bash
pnpm --dir frontend test:unit -- sharedUiPrimitives.spec.ts
pnpm typecheck
```

期望：PASS；SearchPanel 不再对 `0/false` 误删。

---

### Step 3: BusinessForm / BusinessField / BusinessDatePicker

#### Target

- Modify: `frontend/src/shared/ui/BusinessForm.vue`
- Add: `frontend/src/shared/ui/BusinessField.vue`
- Modify: `frontend/src/shared/ui/BusinessDatePicker.vue`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`

#### Current Behavior

- 默认顶 label、双列、无 ElFormItem、rules 未用。

#### Change

1. `BusinessForm` 默认：

```ts
labelPosition: 'left'
labelWidth: '112px'
columns: 1
```

2. `BusinessForm` 保留 `model`、`rules`、`submitError`、`fieldErrors`，并透传给 `el-form`。
3. 模板 grid 只负责列；每列内 slot 由 BusinessField 提供 ElFormItem。
4. `BusinessField.vue`：

```vue
<script setup lang="ts">
type Span = 1 | 2
withDefaults(defineProps<{
  label: string
  prop?: string
  rules?: FormItemRule[]
  span?: Span
  help?: string
}>(), { prop: '', rules: () => [], span: 1, help: '' })
</script>

<template>
  <el-form-item :label="label" :prop="prop" :rules="rules" :class="`business-field--span-${span}`">
    <slot />
    <p v-if="help" class="business-field__help">{{ help }}</p>
  </el-form-item>
</template>
```

5. 宽度不足 880px 时双列降单列；备注/附件/明细用 span2。
6. `BusinessDatePicker` 增加 `prop`/`error` 透传，继续 `value-format="YYYY-MM-DD"`。
7. 测试：
   - 左 label；
   - prop/rules 真实渲染；
   - 0/false 值不被序列化影响；
   - 首错聚焦；
   - 窄屏单列。

#### Reason

71 处 BusinessForm 中大量手写 label；默认 top/2 列是根因。

#### Risk

- 现有 60 个 BusinessForm 调用默认 top/2 列，改默认会立即改变布局；
- 现有页面可能依赖无 prop 的自由 slot；
- 规则/错误映射与服务端字段名不一致会误报。

#### Verification

```bash
pnpm --dir frontend test:unit -- sharedUiPrimitives.spec.ts MovementWorkspace.spec.ts
pnpm typecheck
```

期望：PASS；BusinessField 至少在一个真实表单测试中使用。

---

### Step 4: FormDrawer / FormDialog 统一契约

#### Target

- Modify: `frontend/src/shared/ui/FormDrawer.vue`
- Modify: `frontend/src/shared/ui/FormDialog.vue`
- Test: `frontend/tests/unit/sharedUiPrimitives.spec.ts`

#### Current Behavior

- Drawer body 首 padding 0；
- Dialog 错误区在滚动区外；
- 关闭路径不统一；
- 焦点不归还。

#### Change

1. `FormDrawer`：
   - body padding `24px`，`@media (max-width:640px) 16px`；
   - header/footer 固定，body 唯一滚动区；
   - 去掉外层 `.el-drawer__body { padding:0 }` 的双重所有权，只保留组件内部一层；
   - `before-close` 接收 done，`requestClose(done)` 统一 X/Esc/遮罩/取消；
   - dirty 确认后调用 done；
   - loading 时不可关闭；
   - 打开时记录 `document.activeElement`，关闭后 focus 回去。
2. `FormDialog`：
   - 同一 padding/close/focus 契约；
   - 错误区放入统一 body 内，随内容滚动；
   - footer 固定。
3. 保留现有 `confirm`、`close-request`、`field-error-focus` 事件兼容。
4. 测试：
   - dirty 不立即关闭；
   - loading 不可关闭；
   - Esc/X/取消同路径；
   - body 只有一个滚动容器；
   - 关闭后焦点归还。

#### Reason

R06 的抽屉布局异常和 R04 的表单问题都叠加在浮层 padding/scroll 上。

#### Risk

- `@closed` 与 `before-close` 可能重复触发；
- 嵌套 dialog（dirty 确认）层级/焦点；
- 业务调用方可能依赖 body 内部自补 padding，改后会双 padding。

#### Verification

```bash
pnpm --dir frontend test:unit -- sharedUiPrimitives.spec.ts TravelWorkspace.spec.ts
```

期望：PASS；Drawer body 单层滚动。

---

### Step 5: 五类 Picker 重写

#### Target

- Modify: `frontend/src/shared/ui/pickers/EmployeePicker.vue`
- Modify: `frontend/src/shared/ui/pickers/DepartmentPicker.vue`
- Modify: `frontend/src/shared/ui/pickers/PositionPicker.vue`
- Modify: `frontend/src/shared/ui/pickers/ContractPicker.vue`
- Modify: `frontend/src/shared/ui/pickers/SalarySchemePicker.vue`
- Modify: `frontend/src/shared/ui/pickers/lookups.ts`
- Test: `frontend/tests/unit/objectPickers.spec.ts`
- Test: `frontend/tests/unit/payrollReferencePickers.spec.ts`

#### Current Behavior

- 常驻列表、挂载即查、单选不收起、历史/跨页不可靠。

#### Change

1. 员工：

```vue
<el-select
  :model-value="modelValue"
  remote
  filterable
  clearable
  :remote-method="search"
  :loading="loading"
  @visible-change="onVisibleChange"
  @update:model-value="emitValue"
>
  <el-option v-for="row in options" :key="row.employmentId" :value="row.employmentId" :label="label(row)">
    <span>{{ label(row) }}</span>
    <small>{{ row.departmentName }} · {{ row.positionName }} · {{ statusLabel(row.status) }}</small>
  </el-option>
</el-select>
```

2. 首次 visible 才 load；300ms debounce；`sequence` 丢弃旧响应。
3. `selectedRows` Map 缓存已选对象，跨页/搜索后仍显示标签。
4. 未知 ID 显示 `未知选项 #id`，不显示伪造姓名。
5. 部门：
   - `el-tree-select`；
   - `asOf` 变化重新加载；
   - `excludeSubtreeOf` 排除自身+子树；
   - `ACTIVE` 可展开，历史值只读展示。
6. 岗位：
   - `departmentId + asOf`；
   - 部门变化清空岗位并提示。
7. 合同：
   - `employmentId + asOf`；
   - 调 `/v1/employments/{employmentId}/contract-versions`；
   - 不允许跨员工。
8. 方案：
   - `asOf` 传给后端；
   - 选项显示 name/version/effective date；
   - 不把当前版本覆盖历史工资。
9. `lookups.ts`：
   - 参数 `purpose: 'filter'|'write'|'historical'`；
   - 员工 `include_archived` 由 purpose/asOf 决定，不硬编码 0；
   - 选项缓存键包含用户/授权版本/asOf/范围/关键词/分页/对象类型；
   - 403/empty/error 分开。
10. 调用方只改接口不兼容处：
    - `PayrollConfigPanel.vue`；
    - `MovementFormDrawer.vue`。
11. 测试：
    - 默认关闭；
    - 首开请求一次；
    - A→B 慢返回不覆盖；
    - 跨页多选；
    - 父对象变清空；
    - 历史失效部门可见不可选；
    - 403 不泄名。

#### Reason

选择器常驻列表是出差、考勤、请假、加班、员工异动页面高大错位的共同根因。

#### Risk

- 单测/E2E 依赖 `employee-option` 常驻 DOM；
- 首开加载影响默认预选；
- 合同版本 ID/方案 asOf 后端字段可能不完整；
- 部门 TreeSelect 的过滤/排除易误删子树。

#### Verification

```bash
pnpm --dir frontend test:unit -- objectPickers.spec.ts payrollReferencePickers.spec.ts
pnpm typecheck
```

期望：PASS；所有 picker 默认关闭；首开才请求。

---

### Step 6: 出差工作区与台账

#### Target

- Modify: `frontend/src/modules/time/travel/pages/TravelWorkspacePage.vue`
- Modify: `frontend/src/modules/time/travel/components/TravelRequestsPanel.vue`
- Modify: `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue`
- Add: `frontend/src/shared/ui/WorkspaceTabs.vue`
- Modify: `frontend/src/modules/time/travel/api.ts`
- Modify: `frontend/src/modules/time/travel/components/TravelReportPanel.vue`
- Test: `frontend/tests/unit/TravelWorkspace.spec.ts`

#### Current Behavior

- 默认 summary，双 subject，空员工不请求，详情搜 100，登记依赖顶部主体。

#### Change

1. `TravelWorkspacePage`：
   - 默认 `requests`；
   - `summary`/`requests` 都映射到台账；
   - 用 `PageShell` + `WorkspaceTabs`；
   - 一个“登记出差”按钮；
   - 删除两个 subject slot；
   - 从 query 解析 `employee` 只作为筛选初始值。
2. `WorkspaceTabs.vue`：

```vue
<script setup lang="ts">
type Tab = { key: string; label: string; disabled?: boolean }
defineProps<{ tabs: Tab[]; modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
</script>

<template>
  <el-tabs :model-value="modelValue" @update:model-value="emit('update:modelValue', String($event))">
    <el-tab-pane v-for="tab in tabs" :key="tab.key" :name="tab.key" :label="tab.label" :disabled="tab.disabled" />
  </el-tabs>
</template>
```

3. `TravelRequestsPanel`：
   - 删除 lines 117-129 的提前 return；
   - 删除 lines 174-198 的 pageSize=100 查找；
   - 增加 `loadSequence`；
   - `employmentFilter` 只用于列表筛选；
   - `openRequestDrawer()` 不再拦截空顶部主体；
   - 取消改为标准 FormDialog。
4. `TravelRequestDrawer`：
   - 新增 `EmployeePicker`，`v-model="subjectEmploymentId"`；
   - 登记必选；
   - 变更锁定原单 employee；
   - 保留幂等 key。
5. `travel/api.ts`：增加 `getTravelRequest(id)`。
6. `TravelReportPanel`：
   - capability 改为 `time.travel.read`；
   - 不新增不存在能力。
7. 测试：
   - 空员工有数据能查；
   - 空员工无授权不泄数据；
   - 筛选员工 ≠ 登记员工；
   - `?tab=summary`、`?employee=`、`?travel_id=` 兼容。

#### Reason

R06/R07 的功能与布局根因；空员工实际后端已支持，前端提前 return 是错误阻断。

#### Risk

- `TravelRequestDrawer` 新增选择器会影响现有主体 prop；
- 报表能力改名可能与角色模板不一致；
- 取消 Dialog 改变现有行内交互及测试。

#### Verification

```bash
pnpm --dir frontend test:unit -- TravelWorkspace.spec.ts
```

期望：PASS；空员工列表请求一次，不再 pageSize=100。

---

### Step 7: 出差详情 API 与契约

#### Target

- Modify: `backend/routes/api.php`
- Modify: `backend/app/Modules/Time/Http/Controllers/TravelController.php`
- Modify: `docs/openapi/openapi.yaml`
- Modify: `backend/tests/Authorization/endpoint_matrix.php`
- Modify: `backend/tests/Feature/Time/TravelRequestTest.php`
- Modify: `backend/tests/Feature/Time/TravelRequestFilterTest.php`
- Modify: `frontend/src/router/registry.ts` 的 travel requiredApis
- Generated: `frontend/src/generated/api.ts`（如生成器要求）

#### Current Behavior

- 无 detail endpoint；
- 前端用列表前 100 查找。

#### Change

1. 路由：

```php
Route::get('/requests/{id}', [TravelController::class, 'show'])
    ->whereNumber('id')
    ->middleware('capability:time.travel.read')
    ->name('time.travel.requests.show');
```

2. Controller：

```php
public function show(Request $request, int $id): JsonResponse
{
    $actor = $this->scope->actor($request);
    $record = BusinessTripRecord::query()->whereKey($id)->first();

    if ($record === null) {
        throw new NotFoundOrForbiddenException;
    }

    $this->scope->employment(
        $actor,
        (int) $record->employment_id,
        $record->from_date->format('Y-m-d'),
    );

    return $this->projections->ok(
        $this->travel->requestPayload(
            $record,
            $record->case_id !== null ? $this->workflow->case((int) $record->case_id) : null,
        ),
    );
}
```

3. 若 `$this->workflow` 不在 Controller 构造函数，注入 `WorkflowCasePort` 或复用 Service 方法；不复制 case projection 逻辑。
4. OpenAPI：
   - 新增 `/v1/travel/requests/{id}` GET；
   - operationId `getTravelRequest`；
   - `x-capability: time.travel.read`；
   - 200/401/403/404/500。
5. endpoint_matrix 增加 `GET /v1/travel/requests/{id}`。
6. registry travel `requiredApis` 增加 `GET /v1/travel/requests/{id}`。
7. 后端测试：
   - 本人/授权范围可读；
   - 他人/越权 404；
   - 无 capability 403；
   - 不存在的 id 404。

#### Reason

详情不能依赖列表分页；需求明确要求按 ID 读取。

#### Risk

- 新 API 会影响 action manifest/route coverage/openapi gates；
- 跨 scope 必须 404 不泄露；
- workflow case 读取失败时是否 500/partial 需明确。

#### Verification

```bash
cd backend && php artisan test --filter='TravelRequestTest|TravelRequestFilterTest'
```

期望：PASS；新 endpoint 的越权测试 404/403 正确。

---

### Step 8: 假勤工作台主体语义

#### Target

- Modify: `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue`
- Modify: `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
- Modify: `frontend/src/modules/time/leave/components/LeaveBalancePanel.vue`
- Modify: `frontend/src/modules/time/leave/components/LeaveRequestList.vue`
- Modify: `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`
- Modify: `frontend/src/modules/time/overtime/api.ts`（如结算/调休参数）
- Test: `frontend/tests/unit/AttendanceWorkspace.spec.ts`
- Test: `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/LeaveWorkspace.spec.ts`
- Test: `frontend/tests/unit/leaveWorkspaceTabs.spec.ts`
- Test: `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
- Test: `frontend/tests/e2e/real/time-managed-subjects.spec.ts`

#### Current Behavior

- 考勤 summary 空主体直接空；
- 请假全局 subject 阻断余额/台账；
- 加班顶部 subject 阻断团队台账；
- 残留“本人/我的”。

#### Change

1. **考勤**
   - 顶部改 SearchPanel；
   - `month/employee/orgUnit` 同一 draft/applied；
   - 月份 picker `asOf` 用月末；
   - `loadPeriod()` 对 summary/records/punches 区分：
     - records/punches 空主体走授权范围；
     - month/calendar/correction 仍要求主体；
   - 规则/班次/月结/设备不依赖 subject；
   - 删“本人打卡”文案；
   - 修正 rules/closures 的 `as_of` 为 `YYYY-MM-DD` 月末。
2. **请假**
   - 删顶层 `selectedEmploymentId`；
   - 台账 `scope:'all'` + 空 employee；
   - balances 总览用授权范围 summary；
   - 代申请抽屉内部选人；
   - 删 `mine` 自助入口和“我的请假申请”标题；
   - 台账发送 `as_of`；
   - 修复 `LeaveRequestDrawer` 的 balances 来源。
3. **加班**
   - 删顶部 subject；
   - 规则始终读；
   - 管理台账 `view:'team'` + 空 employee；
   - 个人台账只 SELF 或选人；
   - 合并 mine/requests；
   - 新增加班抽屉必选；
   - 确认/结算按记录 ID；
   - settlements 若要空主体，扩后端为授权范围；否则在 UI 明确“选择员工后查看结算”，不伪装已支持。
4. tests：
   - 无员工绑定管理账号可读台账/规则；
   - 新增仍 422；
   - 规则/月结不被空主体阻断；
   - 旧 SELF 兼容。

#### Reason

R08：统一个人主体正在阻断本不需要个人的管理视图。

#### Risk

- 考勤 month endpoint 不能空主体，不能强行用它做全公司月历；
- 请假 balances 需要主体，需用 summary 替代；
- 加班 settlements/timeoff 后端仍按主体；
- E2E 目前断言空主体 422，需按新语义改。

#### Verification

```bash
pnpm --dir frontend test:unit -- AttendanceWorkspace.spec.ts attendanceWorkspaceTabs.spec.ts LeaveWorkspace.spec.ts leaveWorkspaceTabs.spec.ts OvertimeWorkspaceTabs.spec.ts
cd backend && php artisan test --filter='AttendanceRecordFilterTest|AttendanceOperationsTest|LeavePolicyAndOnBehalfTest|OvertimePolicyVersionTest|OvertimeRequestTest'
```

期望：PASS；空主体只放开读台账/规则，不放开写。

---

### Step 9: 员工异动表单与员工详情快捷入口

#### Target

- Modify: `frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue`
- Modify: `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue`
- Modify: `frontend/src/modules/people/employees/components/EmployeeSummary.vue`
- Modify: `frontend/src/modules/people/employees/components/EmployeeFilter.vue`
- Modify: `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue`
- Modify: `frontend/src/modules/people/employees/pages/EmployeeListPage.vue`
- Test: `frontend/tests/unit/MovementWorkspace.spec.ts`
- Test: `frontend/tests/unit/EmployeeListPage.spec.ts`
- Test: `frontend/tests/unit/EmployeeFilter.spec.ts`
- Test: `frontend/tests/unit/EmployeeProfileSection.spec.ts`

#### Current Behavior

- Movement drawer 嵌套 grid/手写 label/STANDARD 文本；
- 无 initial employment；
- 员工详情无快捷异动；
- EmployeeFilter 自动查询。

#### Change

1. `MovementFormDrawer`：
   - 增加 `initialEmploymentId?: number | null`；
   - `resetDraft()` 设置 `employmentId = initialEmploymentId ? String(...) : ''`；
   - 所有字段改 BusinessField；
   - 删除 `.movement-form__grid`；
   - `workSchedule` 改 `el-select` 中文选项；
   - `prop` 与后端字段一致；
   - 保留现有 payload/幂等/审批。
2. `EmployeeDetailPage`：
   - 引入 `MovementFormDrawer`；
   - 增加转正/调岗/调薪/离职按钮；
   - 按 `allowedMovementKinds(session.capabilities)` 和员工状态显示；
   - 打开时传 `initialEmploymentId=employee.employment_id`；
   - 提交后刷新详情/异动记录。
3. `EmployeeSummary`：
   - 增加 `movementKinds`/`canMove`事件或按钮 slot；
   - 不复制表单。
4. `EmployeeFilter`：
   - 改 SearchPanel/SearchField；
   - 显式查询；
   - 保留 q/org/date/archive；
   - 不新增 status（当前 API 无）。
5. `EmployeeProfileSection`：
   - 动态字段补 `ElFormItem prop`；
   - 手写星号改 rules。
6. `EmployeeListPage`：
   - 适配显式 filter 事件；
   - 不再 250ms 自动请求；
   - 分页使用 applied。
7. 测试：
   - 详情快捷入口预填；
   - 无权限不显示；
   - 提交一次；
   - 表单 prop/左 label；
   - 旧 URL 可达。

#### Reason

R09 + P08/B02；当前快捷异动完全缺失。

#### Risk

- `initialEmploymentId` 可能被误用为“默认当前账号”；必须只来自详情记录；
- 员工状态决定按钮可见性，需与后端状态机一致；
- EmployeeFilter 自动转显式查询会改现有 E2E 时序；
- 员工状态筛选不在本次范围。

#### Verification

```bash
pnpm --dir frontend test:unit -- MovementWorkspace.spec.ts EmployeeListPage.spec.ts EmployeeFilter.spec.ts EmployeeProfileSection.spec.ts
```

期望：PASS；详情预填员工；无权限不显示；查询只发一次。

---

### Step 10: 绩效/招聘搜索样板

#### Target

- Modify: `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue`
- Modify: `frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue`
- Test: `frontend/tests/unit/PerformanceWorkspace.spec.ts`
- Test: `frontend/tests/unit/RecruitmentWorkspace.spec.ts`

#### Current Behavior

- 手写 filters；
- 状态 change 自动请求；
- 招聘只查询无重置、select 无宽度；
- 查询并发组织目录。

#### Change

1. 两页用 SearchPanel + SearchField。
2. 状态 select 只改 draft，不 `@change` 请求。
3. 查询一次、重置一次；page=1。
4. 招聘状态 select `min-width: 180px`，grid 不挤压。
5. 组织目录只初始化一次；筛选不重复加载。
6. 保留权限、空/错/partial、分页。
7. 测试：
   - 选择状态不发请求；
   - 点击查询发一次；
   - 重置发一次且恢复默认；
   - 招聘查询不再并发 org lookup。

#### Reason

R02 视觉与重复请求根因。

#### Risk

- 现有测试按 `@change` 立即请求；
- 招聘页目前可能依赖 org lookup 错误提示；
- 状态过滤器宽度改变会影响快照。

#### Verification

```bash
pnpm --dir frontend test:unit -- PerformanceWorkspace.spec.ts RecruitmentWorkspace.spec.ts
```

期望：PASS；请求次数断言为 1。

---

### Step 11: 仪表盘卡片与真实投影

#### Target

- Modify: `frontend/src/modules/reporting/components/MetricCard.vue`
- Modify: `frontend/src/modules/reporting/pages/DashboardPage.vue`
- Modify: `frontend/src/modules/reporting/components/DashboardSections.vue`
- Modify: `frontend/src/styles/main.css`
- Add: `backend/app/Modules/Payroll/Services/EloquentPayrollCostDirectory.php`
- Add: `backend/app/Modules/Talent/Services/EloquentRecruitmentFunnelDirectory.php`
- Modify: `backend/app/Modules/Payroll/Providers/PayrollServiceProvider.php`
- Modify: `backend/app/Modules/Talent/Providers/TalentServiceProvider.php`
- Test: `frontend/tests/unit/dashboardSections.spec.ts`
- Test: `frontend/tests/unit/ReportingWorkspace.spec.ts`
- Test: `backend/tests/Feature/Reporting/PayrollRecruitmentMetricTest.php`
- Test: `backend/tests/Feature/Reporting/DashboardContractTest.php`

#### Current Behavior

- 整卡 ElButton；
- 3/2/1 网格；
- 三处不可用告警；
- 真实 Payroll/Talent 目录缺失，provider 默认 unavailable。

#### Change

1. `MetricCard`：
   - `<article class="metric-card">`；
   - 独立 `<el-button link @click="emit('drill', metric)">`；
   - 卡片本身不点击；
   - footer `margin-top:auto`；
   - 最小高度 136；
   - 不可用原因只显示一次。
2. `metric-grid`：
   - `repeat(4, minmax(0,1fr))`；
   - `@media (max-width:1319px)` 3；
   - `@media (max-width:919px)` 2；
   - `@media (max-width:599px)` 1；
   - gap 16。
3. `DashboardPage`/`DashboardSections`：
   - 页面只显示一个不可用汇总；
   - section 只显示业务空态，不重复技术原因。
4. Payroll 实现：

```php
final class EloquentPayrollCostDirectory implements PayrollCostDirectory
{
    public function available(): bool { return true; }

    public function unavailableReason(): ?string { return null; }

    public function costByEntity(string $asOf): array
    {
        return PayrollRun::query()
            ->whereIn('status', ['PUBLISHED', 'PAID'])
            ->whereDate('published_at', '<=', $asOf)
            ->get()
            ->map(fn (PayrollRun $run): PayrollCostRow => new PayrollCostRow(
                (int) $run->gross_cents,
                (int) $run->net_cents,
                (int) $run->employer_cost_cents,
                'CNY',
            ))
            ->all();
    }
}
```

5. Talent 实现：

```php
final class EloquentRecruitmentFunnelDirectory implements RecruitmentFunnelDirectory
{
    public function available(): bool { return true; }

    public function unavailableReason(): string { return ''; }

    public function funnel(string $asOf): array
    {
        return CandidateApplication::query()
            ->join('recruitment_requisitions', 'recruitment_requisitions.id', '=', 'candidate_applications.requisition_id')
            ->where('candidate_applications.status', 'ACTIVE')
            ->selectRaw('candidate_applications.stage, recruitment_requisitions.org_unit_id, COUNT(DISTINCT candidate_applications.candidate_id) as aggregate')
            ->groupBy('candidate_applications.stage', 'recruitment_requisitions.org_unit_id')
            ->get()
            ->map(fn ($row): RecruitmentFunnelRow => new RecruitmentFunnelRow(
                (string) $row->stage,
                (int) $row->aggregate,
                $row->org_unit_id !== null ? (int) $row->org_unit_id : null,
            ))
            ->all();
    }
}
```

6. Provider 默认绑定改为真实实现；保留 `bindIf` 供测试覆盖。
7. 测试：
   - 已发布 payroll 聚合；
   - 未发布不计；
   - 候选人阶段变化更新；
   - 0/未配置/无权；
   - 7 卡 4/3/2/1 与等高。

#### Reason

R14 不是前端语义问题，缺的是生产默认真实投影。

#### Risk

- 工资 `published_at` 可能为 null；需按 status + period 明确口径；
- 招聘去重是 candidate_id 还是 application_id 需与指标口径一致；
- 组织 scope 授权要由 Reporting 的现有 scope 过滤，不在目录里绕；
- Provider 替换会影响所有报表，不只 dashboard。

#### Verification

```bash
cd backend && php artisan test --filter='PayrollRecruitmentMetricTest|DashboardContractTest'
pnpm --dir frontend test:unit -- dashboardSections.spec.ts ReportingWorkspace.spec.ts
```

期望：PASS；真实目录有已发布/候选人测试。

---

### Step 12: 布局、动效、PageShell、UI 审计

#### Target

- Modify: `frontend/src/styles/main.css`
- Modify: `frontend/src/layouts/AppShell.vue`
- Modify: `frontend/src/shared/ui/PageShell.vue`
- Modify: `scripts/audit_ui_primitives.mjs`
- Modify: `scripts/tests/audit_ui_primitives.test.mjs`
- Test: `frontend/tests/unit/errorBoundary.spec.ts`
- Test: `scripts/tests/audit_ui_primitives.test.mjs`

#### Current Behavior

- `.page` 1480/auto margin；
- `.filters` 顶部 label；
- primary hover 绿色；
- 无 RouterView Transition；
- fullPath key remount；
- partial 不渲染 body；
- audit 不含 main.css/ElFormItem/picker 常驻。

#### Change

1. `main.css`：
   - `.main-content` 保留唯一 padding；
   - `.page` 删除 max-width/margin；
   - 删除 `.filters` 通用布局或限定废弃；
   - `.metric-grid` 改 4/3/2/1；
   - `.el-button--primary` hover/active 用 `--v25-primary-hover` / 新增 `--v25-primary-active`；
   - 不加 `!important`。
2. `AppShell`：

```vue
<RouterView v-else v-slot="{ Component, route: currentRoute }">
  <Transition name="v25-rise" mode="out-in">
    <PageErrorBoundary :key="String(currentRoute.name ?? currentRoute.path)">
      <Suspense>
        <component :is="Component" v-if="Component" />
        <template #fallback><div class="route-loading" role="status">正在加载页面…</div></template>
      </Suspense>
    </PageErrorBoundary>
  </Transition>
</RouterView>
```

3. query 变化不 remount：key 不包含 query；详情页用 record id。
4. `PageShell` partial：banner + `<slot />` 同时渲染。
5. audit：
   - `GLOBAL_STYLE_PATHS` 加 `frontend/src/styles/main.css`；
   - 检查 BusinessForm 内手写 label/嵌套 grid；
   - 检查 ElFormItem prop；
   - 检查常驻 `ul/listbox`；
   - 检查 `.page`/`.filters`/绿色 hover；
   - 例外必须有 owner/expiry。
6. 测试：
   - 坏控件注入子组件 fail；
   - main.css 坏样式 fail；
   - 顶 label/常驻 picker fail；
   - partial body 可见；
   - query 变化不 remount。

#### Reason

R10/R11/R12/R13 的全局根因。

#### Risk

- 删除 `.page` 会影响未迁移旧页；
- Transition 可能破坏 Suspense/错误边界；
- key 改动可能影响详情页参数刷新；
- audit 新规则会让大量未迁移页面失败，需例外/基线控制。

#### Verification

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
pnpm --dir frontend test:unit -- errorBoundary.spec.ts
pnpm typecheck
```

期望：相关测试 PASS；当前仓库审计不因本计划新增错误（例外显式）。

---

### Step 13: 文档同步与最终验证

#### Target

- Modify: `docs/05-ui-guidelines.md`
- Modify: `docs/02-permissions.md`
- Modify: `AGENTS.md`
- Add: `docs/adr/0041-v26-design-system-and-employee-navigation.md`
- Modify: `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`

#### Current Behavior

- UI 文档仍写旧 248/76/72px、1480、旧色；
- 旧规范未标 superseded；
- 没有 V2.6 ADR。

#### Change

1. 在 `docs/05-ui-guidelines.md`：
   - 标记顶部 label/常驻选择器/旧 `.page` 为 superseded；
   - 写入 V2.6 左 label、SearchPanel/BusinessField、紧凑 picker、唯一布局所有者。
2. 在 `docs/02-permissions.md`：
   - 记录员工异动展示归入员工档案但 page_code/capability 不变；
   - 记录 workflow 归 system/全局入口；
   - 记录菜单合并不授予权限。
3. `AGENTS.md`：
   - 要求读取 V2.6 计划；
   - 不新增全量门禁要求。
4. ADR-0041：
   - 菜单展示归并与授权独立；
   - 公共布局所有权；
   - 选择器/表单契约；
   - 文档与代码不一致清单。
5. 回填 Changed Files 和 Execution Log。

#### Reason

避免旧规范与新实现冲突；记录架构决定。

#### Risk

- 文档改动不应包含未实现承诺；
- ADR 日期/编号与现有 ADR 冲突需检查；
- 不把 V2.6 包中未实现项写成已完成。

#### Verification

- 人工 grep 旧 1480/248/76/72/#176375 是否仍作为有效规范；
- 文档链接有效；
- 计划中 Changed Files 与实际一致。

---

## 4. Changed Files Tracking

> Final record from `git diff --name-status` plus new files. Pre-existing user artifact `FactoryHR_V2.5_源码_2026-11-30_028d6e23.zip.sha256` is not included.

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md` | Add | Formal V2.6 execution plan; final tracking and execution log. |
| `frontend/src/router/navigation.ts` | Modify | Movement under 员工档案; workflow under 系统管理; approval badge moved. |
| `frontend/src/router/registry.ts` | Modify | Movement menu group/icon and travel detail required API. |
| `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php` | Modify | Backend movement menu group/icon aligned with display. |
| `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php` | Modify | Explicit page-code role sets replacing menu-group selection. |
| `frontend/src/shared/ui/SearchPanel.vue` | Modify | Typed model, defaults snapshot, explicit query/reset, responsive grid. |
| `frontend/src/shared/ui/SearchField.vue` | Add | Left-label ElFormItem search field. |
| `frontend/src/shared/ui/BusinessForm.vue` | Modify | Left labels, 112px label width, single-column default. |
| `frontend/src/shared/ui/BusinessField.vue` | Add | ElFormItem wrapper with prop/rules/error/span/help. |
| `frontend/src/shared/ui/BusinessDatePicker.vue` | Modify | Inline error and disabled propagation. |
| `frontend/src/shared/ui/FormDrawer.vue` | Modify | Single body scroll/padding owner, unified close, focus restore. |
| `frontend/src/shared/ui/FormDialog.vue` | Modify | Same close/error/focus contract as drawer. |
| `frontend/src/shared/ui/PageShell.vue` | Modify | Partial state renders banner and body. |
| `frontend/src/shared/ui/WorkspaceTabs.vue` | Add | Shared workspace tab primitive. |
| `frontend/src/shared/ui/pickers/EmployeePicker.vue` | Modify | Lazy remote picker, stale-response guard, retained labels. |
| `frontend/src/shared/ui/pickers/DepartmentPicker.vue` | Modify | Lazy tree select, subtree exclusion, historical nodes. |
| `frontend/src/shared/ui/pickers/PositionPicker.vue` | Modify | Department/asOf cascade and dependent reset. |
| `frontend/src/shared/ui/pickers/ContractPicker.vue` | Modify | Employment-scoped contract-version endpoint. |
| `frontend/src/shared/ui/pickers/SalarySchemePicker.vue` | Modify | Lazy effective scheme selection. |
| `frontend/src/shared/ui/pickers/lookups.ts` | Modify | Purpose-based archive filter, contract versions, asOf scheme filter. |
| `frontend/src/modules/time/travel/pages/TravelWorkspacePage.vue` | Modify | One ledger tab, summary alias, PageShell, removed permanent subject. |
| `frontend/src/modules/time/travel/components/TravelRequestsPanel.vue` | Modify | Empty-subject ledger reads, request sequencing, ID detail, FormDialog cancellation. |
| `frontend/src/modules/time/travel/components/TravelRequestDrawer.vue` | Modify | Explicit in-drawer employee selection. |
| `frontend/src/modules/time/travel/api.ts` | Modify | Travel detail client. |
| `frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` | Modify | SearchPanel filters; range reads without subject; day asOf for rules. |
| `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` | Modify | Ledger-only tab, scoped requests, subject-gated balances/ledger. |
| `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` | Modify | Merged ledger tab, scoped team reads, explicit write subject. |
| `frontend/src/modules/time/overtime/components/OvertimeRequestDrawer.vue` | Modify | In-drawer employee picker and explicit subject validation. |
| `frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue` | Modify | BusinessField form, Chinese schedule enum, initialEmploymentId, inline errors. |
| `frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue` | Modify | Capability-gated movement quick actions and record-derived prefill. |
| `frontend/src/modules/people/employees/components/EmployeeSummary.vue` | Modify | Movement action list and events. |
| `frontend/src/modules/people/employees/components/EmployeeFilter.vue` | Modify | Explicit SearchPanel query/reset; removed debounce. |
| `frontend/src/modules/people/employees/components/EmployeeProfileSection.vue` | Modify | BusinessField with real prop/rules/error. |
| `frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` | Modify | SearchPanel; status no longer auto-queries. |
| `frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` | Modify | SearchPanel reset; org lookup loaded once. |
| `frontend/src/modules/reporting/components/MetricCard.vue` | Modify | Semantic article card with one separate drill button. |
| `frontend/src/modules/reporting/components/DashboardSections.vue` | Modify | Concise section availability instead of repeated technical reasons. |
| `frontend/src/styles/main.css` | Modify | Removed legacy page/filters layout, purple hover, 4/3/2/1 grid, route motion. |
| `frontend/src/layouts/AppShell.vue` | Modify | Route transition and stable route-identity key. |
| `frontend/src/shared/theme/tokens.css` | Modify | Added active primary token. |
| `backend/routes/api.php` | Modify | Travel detail route. |
| `backend/app/Modules/Time/Http/Controllers/TravelController.php` | Modify | Scoped travel detail handler. |
| `backend/app/Modules/Time/Services/TravelService.php` | Modify | Travel detail projection composition. |
| `backend/app/Modules/Payroll/Services/EloquentPayrollCostDirectory.php` | Add | Published-run payroll cost projection in integer minor units. |
| `backend/app/Modules/Talent/Services/EloquentRecruitmentFunnelDirectory.php` | Add | Distinct candidate stage funnel by org unit. |
| `backend/app/Modules/Payroll/Providers/PayrollServiceProvider.php` | Modify | Production payroll directory binding. |
| `backend/app/Modules/Talent/Providers/TalentServiceProvider.php` | Modify | Production recruitment directory binding. |
| `docs/openapi/openapi.yaml` | Modify | GET /v1/travel/requests/{id} contract. |
| `backend/tests/Authorization/endpoint_matrix.php` | Modify | Travel detail auth capability manifest. |
| `frontend/src/generated/api.ts` | Modify | Regenerated OpenAPI client. |
| `scripts/audit_ui_primitives.mjs` | Modify | main.css/legacy layout/permanent picker/form-item audit. |
| `scripts/tests/audit_ui_primitives.test.mjs` | Modify | Negative tests for new UI audit rules. |
| `frontend/tests/unit/sharedUiPrimitives.spec.ts` | Modify | Search/form/overlay/partial contract tests. |
| `frontend/tests/unit/objectPickers.spec.ts` | Modify | Picker lazy/race/retained/historical tests. |
| `frontend/tests/unit/payrollReferencePickers.spec.ts` | Modify | Picker integration with payroll reference dialog. |
| `frontend/tests/unit/TravelWorkspace.spec.ts` | Modify | Travel ledger/detail/subject separation tests. |
| `frontend/tests/unit/MovementWorkspace.spec.ts` | Modify | Movement form and tab expectations. |
| `frontend/tests/unit/EmployeeDetailPage.spec.ts` | Modify | Movement quick-action gating/prefill tests. |
| `frontend/tests/unit/EmployeeListPage.spec.ts` | Modify | Explicit query behavior. |
| `frontend/tests/unit/EmployeeFilter.spec.ts` | Modify | Explicit query/reset contract. |
| `frontend/tests/unit/EmployeeProfileSection.spec.ts` | Modify | Profile editor integration after BusinessField. |
| `frontend/tests/unit/AttendanceWorkspace.spec.ts` | Modify | Picker interaction after lazy loading. |
| `frontend/tests/unit/attendanceWorkspaceTabs.spec.ts` | Modify | Attendance tab/query expectations. |
| `frontend/tests/unit/LeaveWorkspace.spec.ts` | Modify | Scoped ledger/SELF balance behavior. |
| `frontend/tests/unit/leaveWorkspaceTabs.spec.ts` | Modify | Leave ledger tab semantics. |
| `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts` | Modify | Merged overtime ledger tab semantics. |
| `frontend/tests/unit/PerformanceWorkspace.spec.ts` | Modify | Explicit performance query. |
| `frontend/tests/unit/RecruitmentWorkspace.spec.ts` | Modify | Explicit query/reset and single org lookup. |
| `frontend/tests/unit/dashboardSections.spec.ts` | Modify | Semantic card, drilling and deduplicated warnings. |
| `frontend/tests/unit/ReportingWorkspace.spec.ts` | Modify | Dashboard drill selector integration. |
| `frontend/tests/unit/navigation.spec.ts` | Modify | 16-group merge and role boundary tests. |
| `frontend/tests/unit/shellMenu.spec.ts` | Modify | Shell group count after merge. |
| `frontend/tests/unit/routeRegistry.spec.ts` | Modify | Registry group count after merge. |
| `frontend/tests/unit/errorBoundary.spec.ts` | Modify | Query-only navigation does not remount. |
| `frontend/tests/unit/ContractWorkspace.spec.ts` | Modify | Lazy picker in contract tests. |
| `frontend/tests/unit/DepartmentWorkspace.spec.ts` | Modify | Tree-select component interaction. |
| `frontend/tests/unit/PositionWorkspace.spec.ts` | Modify | Department tree picker interaction. |
| `backend/tests/Contract/PagePermissionCoverageTest.php` | Modify | 16 groups and role-page non-expansion tests. |
| `backend/tests/Feature/Time/TravelRequestTest.php` | Modify | Travel detail positive/negative tests. |
| `backend/tests/Feature/Reporting/PayrollRecruitmentDirectoryTest.php` | Add | Real directory filtering/counting tests. |
| `backend/tests/Feature/Reporting/DashboardContractTest.php` | Modify | Configured-zero reporting semantics. |
| `docs/05-ui-guidelines.md` | Modify | V2.6 design/search/form/picker/overlay/layout rules. |
| `docs/02-permissions.md` | Modify | V2.6 menu display merge and explicit role-page sets. |
| `AGENTS.md` | Modify | Added V2.6 design/navigation rule. |
| `docs/adr/0041-v26-design-system-and-employee-navigation.md` | Add | Accepted V2.6 architecture decision record. |

### 4.1 Execution Log

- **Step 1** — Menu merge and explicit role page sets; 27 frontend menu tests and 13 backend permission tests PASS.
- **Step 2** — SearchPanel/SearchField typed explicit query/reset; shared primitive tests PASS; typecheck PASS.
- **Step 3** — BusinessForm/BusinessField/date picker contracts; shared primitive tests PASS; typecheck PASS.
- **Step 4** — Drawer/dialog close, focus, body-scroll and error ownership; shared primitive tests PASS.
- **Step 5** — Five lazy object pickers and caller integration; 69 picker integration tests PASS.
- **Step 6** — Travel ledger, subject split, ID detail and report capability; travel suite PASS.
- **Step 7** — Travel detail API/route/OpenAPI/generated client; backend travel 10/10 PASS; OpenAPI lint OK.
- **Step 8** — Attendance/leave/overtime subject semantics; 48 frontend and 52 backend time tests PASS.
- **Step 9** — Movement form, employee quick actions, filters and profile fields; 78 tests PASS.
- **Step 10** — Performance/recruitment explicit search and org lookup deduplication; 36 tests PASS.
- **Step 11** — Dashboard card/grid/dedup and real Payroll/Talent projections; 9 backend and 43 frontend reporting tests PASS.
- **Step 12** — Layout/motion/PageShell/UI audit; 40 shell/primitive and 10 audit tests PASS; repository audit OK.
- **Step 13** — Docs/ADR/tracking and final targeted verification completed.

---

## 5. Verification Checklist

### 5.1 主流程

- [ ] 超管看到“员工档案”组下员工列表 + 异动列表；workflow 只在 system/全局入口。
- [ ] 仅员工档案权限看不到异动；仅异动权限看不到员工列表。
- [ ] 员工详情发起转正/调岗/调薪/离职，员工预填。
- [ ] 出差默认台账；未选员工可查授权范围；登记抽屉必须选员工。
- [ ] 出差 >100 条时按 ID 打开详情。
- [ ] 考勤/请假/加班管理账号无员工绑定时可读台账/规则。
- [ ] 仪表盘 7 卡 4/3/2/1 列、等高、下钻一次。
- [ ] 真实 Payroll 已发布成本与真实招聘阶段进入投影。

### 5.2 关联流程

- [ ] 通知、工作台 badge、审批中心、角色授权树随菜单归并仍正确。
- [ ] 员工/部门/岗位/合同/方案 Picker 迁移后，薪酬/合同/培训/报表调用方不回归。
- [ ] 出差变更/取消/审批/费用/考勤关联仍走原状态机。
- [ ] 请假 SELF 提交/取消、代申请、余额流水不变。
- [ ] 加班审批/确认/调休/结算状态机不变。
- [ ] Payroll publish/reopen/correction 与 Recruitment stage change 仍更新 Reporting。
- [ ] `PageShell` partial 仍展示已取得数据。

### 5.3 边界情况

- [ ] 空员工、空库、无授权范围。
- [ ] 1/20/>100 条记录。
- [ ] 历史失效部门/岗位/合同、归档员工。
- [ ] 跨月/月末/历史月 asOf。
- [ ] 0/false/空字符串/null 筛选。
- [ ] 慢返回 A→B、请求序号、切换 Tab。
- [ ] 保存双击、失败重试、dirty 关闭、Esc/遮罩/X。
- [ ] 越权对象 ID 404/403 不泄名。
- [ ] `prefers-reduced-motion`。
- [ ] query 变化不 remount、不重复 API。
- [ ] 表格横向滚动，无 document 横向滚动。

### 5.4 Test

```bash
pnpm --dir frontend test:unit -- \
  sharedUiPrimitives.spec.ts \
  objectPickers.spec.ts \
  payrollReferencePickers.spec.ts \
  TravelWorkspace.spec.ts \
  MovementWorkspace.spec.ts \
  EmployeeListPage.spec.ts \
  EmployeeFilter.spec.ts \
  EmployeeProfileSection.spec.ts \
  AttendanceWorkspace.spec.ts \
  attendanceWorkspaceTabs.spec.ts \
  LeaveWorkspace.spec.ts \
  leaveWorkspaceTabs.spec.ts \
  OvertimeWorkspaceTabs.spec.ts \
  PerformanceWorkspace.spec.ts \
  RecruitmentWorkspace.spec.ts \
  dashboardSections.spec.ts \
  ReportingWorkspace.spec.ts \
  navigation.spec.ts \
  shellMenu.spec.ts \
  routeRegistry.spec.ts \
  errorBoundary.spec.ts
```

```bash
cd backend
php artisan test --filter='Travel|AttendanceRecordFilter|AttendanceOperations|LeavePolicyAndOnBehalf|OvertimePolicyVersion|OvertimeRequest|PayrollRecruitmentMetric|DashboardContract|PagePermissionCoverage'
```

### 5.5 Build

```bash
pnpm --dir frontend build
```

### 5.6 Lint

```bash
pnpm lint
```

### 5.7 Typecheck

```bash
pnpm typecheck
```

### 5.8 快速审计/契约

```bash
node --test scripts/tests/audit_ui_primitives.test.mjs
node scripts/audit_ui_primitives.mjs
node scripts/audit_action_manifest.mjs
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
```

### 5.9 不执行项

- [ ] `pnpm gate:all` — NOT RUN（用户明确不做全量门禁）。
- [ ] 全量 37 路由 × 全角色浏览器矩阵 — NOT RUN。
- [ ] 全量视觉黄金基线 — NOT RUN。
- [ ] 198 文件/464 label/41 Picker 机械迁移 — 不在范围。
- [ ] 员工状态筛选 — 不在范围（当前 API 无）。

---

## Execution Handoff

本计划已按 Step 1–13 完成 Coding Execution。实际 Changed Files 与逐 Step Execution Log 见第 4 节；最终验证与未执行项见第 5 节。

---

## V2.6 全项目 UI 一致性扩展执行记录（2026-11-30）

- 范围扩展：在既有 V2.6 整改之上，按用户确认执行全项目后台搜索/表单左 label 与“发起异动”统一入口整改。详细步骤见 `docs/superpowers/plans/2026-11-30-v26-full-ui-conformance-implementation-plan.md`。
- 完成内容：`SearchPanel + SearchField` 覆盖全部后台筛选；业务字段迁移到 `BusinessForm + BusinessField`；员工详情统一单一“发起异动”入口；招聘 Offer 阶段与状态改为规范中文/产品术语。
- 防线：`audit_ui_primitives.mjs` 新增手写字段 label 规则，`audit_user_copy.mjs` 新增 lifecycle 枚举与说明性英文规则；两份审计当前均为 `ok: true`。
- 验证事实：前端单测 776/776 通过；`vue-tsc`、`eslint --max-warnings=0`、`VITE_API_MODE=http pnpm build` 通过。后端无改动。
- NOT RUN：`pnpm gate:all`、全量 37 路由 Playwright 矩阵、全量像素视觉基线、后端 PHPUnit/Pint/PHPStan（本次无后端改动）。
