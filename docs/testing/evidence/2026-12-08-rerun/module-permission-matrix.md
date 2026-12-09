# 招聘 / 绩效 / 培训 / 差旅 越权矩阵（2026-12-09 03:40，真实部署）

补测报告中「四模块只读角色写按钮泄漏检查」这一覆盖缺口。
方法：4 个真实账号分别对 4 个模块做读与写请求，记录 HTTP 状态。

## 1. 读取矩阵（GET 列表）

| 账号 | 招聘 | 绩效 | 培训 | 差旅 |
|---|---|---|---|---|
| demo.admin (SUPER_ADMIN/SYSTEM_ADMIN) | **200** | **200** | **200** | **200** |
| demo.hr (HR_ADMIN + AUDITOR) | **200** | **200** | **200** | **200** |
| demo.manager (LINE_MANAGER) | **403** | **200** | **403** | **200** |
| demo.payroll (PAYROLL_SPECIALIST + HR_SPECIALIST) | **403** | **403** | **403** | **200** |

## 2. 写入矩阵（POST 创建）

| 账号 | 招聘 | 绩效 | 培训 | 差旅 |
|---|---|---|---|---|
| demo.admin | **201** | 201 | 201 | **201** |
| demo.hr | **403** | 201 | 201 | **201** |
| demo.manager | **403** | **403** | **403** | **409**（见下） |
| demo.payroll | **403** | **403** | **403** | **201** |

### 2.1 demo.hr 能读招聘但不能创建（403）

符合最小权限：`HR_ADMIN` 持有招聘读能力，但创建招聘需要更高的岗位授权。
**不是缺陷**——读与写是两个独立决策（AGENTS.md 规则 20）。

### 2.2 demo.manager 与 demo.payroll 读差旅 = 200

两者都需要为其下属/员工发起差旅，读列表属必要能力。

## 3. 差旅 409 的真实原因（不是权限问题）

`demo.manager` 创建差旅返回 409，响应体：

```json
{"code":"CONFLICT",
 "message":"Approval node has no eligible assignee.",
 "data":{"reason":"WORKFLOW_ASSIGNEE_UNRESOLVED"}}
```

原因：请求主体是员工 2，其主管正是 `demo.manager` 本人；
系统按「申请人不得审批自己的申请」排除后无可用审批人。

**这是正确的自我审批防护**，与请假路径行为一致。

## 4. 跨模块业务规则：差旅/请假时间冲突

首次用 `2026-12-28` 创建差旅时，四个账号全部返回 409：

```json
{"code":"CONFLICT",
 "message":"Travel overlaps a leave request; resolve the conflict before applying.",
 "data":{"reason":"TRAVEL_TIME_CONFLICT","conflict_type":"LEAVE"}}
```

因为该日已存在员工 2 的请假（case 9，2026-12-28 ANNUAL 480 分钟）。
改用不冲突日期（2027-03-10 等）后全部成功。

**这是一条真实生效的跨模块约束**：差旅与请假同一员工同日冲突会被拒绝。
此前报告未记录该规则。

## 5. 结论

| 检查项 | 结果 |
|---|---|
| 未授权写入被拒绝 | **PASS**（招聘 3/3 拒绝、绩效 2/3 拒绝、培训 2/3 拒绝） |
| 读权限与写权限独立 | **PASS**（`demo.hr` 读招聘 200、写招聘 403） |
| 自我审批防护（差旅） | **PASS**（`WORKFLOW_ASSIGNEE_UNRESOLVED`） |
| 差旅/请假时间冲突 | **PASS（真实生效，`TRAVEL_TIME_CONFLICT`）** |
| 无越权放大 | **PASS**：无任何低权账号获得未授权写入 |

## 6. 边界

- 只验证了 4 个账号 × 4 个模块的**创建**动作；未测更新、删除、审批、关闭等动作。
- 未在浏览器 UI 层核对按钮可见性（本矩阵是 API 层；UI 层已在此前
  BUG-0006 三页复测中覆盖部门/公告/请假，不包含这四模块）。
- 差旅的 `demo.manager` 409 只验证了「无审批人」路径，未验证有审批人时的成功路径。

## 7. 状态机推进（本轮补测）

### 7.1 招聘：PENDING_APPROVAL → APPROVED（完整闭环）

```
POST /v1/cases/12/decisions  {"action":"APPROVE"}  （demo.hr）
→ OK

recruitment_requisitions:
  id=1  REQ-E2E-001  PENDING_APPROVAL → APPROVED   ← 由审批结果自动推进
cases:
  id=12  SUBMITTED → APPROVED
```

**这是一条真实的跨模块状态联动**：通用审批案例通过后，招聘需求状态被自动推进，
无需额外调用招聘接口。

### 7.2 绩效：发布守卫正确拒绝

```
POST /v1/performance/cycles/1/publish
→ 409 CONFLICT
{"message":"A performance cycle requires at least one submitted review before publishing.",
 "data":{"reason":"REVIEWS_NOT_SUBMITTED"}}
```

状态机守卫正常：没有已提交的绩效评审时不允许发布。
要完成发布需先构造评审数据，本轮未做。

## 8. 状态机覆盖汇总

| 模块 | 已验证 | 未验证 |
|---|---|---|
| 招聘 | 创建 → PENDING_APPROVAL → **APPROVED**（审批驱动） | 关闭/归档、转员工 |
| 绩效 | 创建 → ACTIVE；发布守卫 `REVIEWS_NOT_SUBMITTED` | 目标设定、评审提交、正式发布 |
| 培训 | 创建成功（session 2） | 报名、签到、完成 |
| 差旅 | 创建 → PENDING_APPROVAL；时间冲突拒绝；无审批人拒绝 | 审批通过、报销、连考勤 |
