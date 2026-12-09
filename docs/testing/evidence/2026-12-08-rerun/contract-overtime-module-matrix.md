# 合同与加班模块矩阵（2026-12-09 04:20，真实部署）

报告中「合同、加班模块未测」是最后的完全空白项。本轮补齐。

## 1. 端点可达性

| 端点 | 状态 |
|---|---|
| `GET /v1/employments/contracts` | **200**（初始 0 条） |
| `POST /v1/employments/{id}/contracts` | 契约见下 |
| `POST /v1/employment-contracts/{id}/amendments` | 契约见下 |
| `POST /v1/employment-contracts/{id}/terminate` | 契约见下 |
| `POST /v1/time/overtime/requests` | **422**（空载荷，字段级提示） |

注意：加班前缀是 `/v1/time/overtime/requests`，不是 `/v1/overtime/*`。

## 2. 合同模块：完整状态机

### 2.1 创建

```
POST /v1/employments/2/contracts
{contract_no:"CT-E2E-001", contract_type:"FIXED_TERM",
 start_date:"2026-01-01", end_date:"2027-12-31",
 work_location:"E2E 办公点", signed_on:"2025-12-20",
 status:"ACTIVE", terms_summary:"端到端合同验证",
 agreed_salary_cents:1000000, agreed_currency:"CNY",
 reason:"e2e contract create"}
→ CREATED  id=1
```

数据库：`employment_contracts` id=1 `CT-E2E-001` FIXED_TERM **ACTIVE**。

### 2.2 修订（版本化，带审计快照）

```
POST /v1/employment-contracts/1/amendments
{effective_date:"2026-12-10", reason:"e2e amendment reason",
 changes:{end_date:"2028-12-31", terms_summary:"修订后端到端验证"}}
→ CREATED
```

数据库：
```
employment_contracts.end_date: 2027-12-31 → 2028-12-31
```

**版本链**（`employment_contract_versions`）：

| id | version | effective | end_date | change_kind | reason | hash |
|---|---|---|---|---|---|---|
| 1 | v1 | 2026-01-01 | 2027-12-31 | `CREATION` | e2e contract create | `de42fed2…` |
| 2 | v2 | 2026-12-10 | 2028-12-31 | `AMENDMENT` | e2e amendment reason | `d2747913…` |

v2 的 `payload_json` 同时保存 `before` 与 `after` 完整快照及 `changes`，
内容哈希独立，构成可追溯的不可变审计链。

### 2.3 终止

```
POST /v1/employment-contracts/1/terminate
{effective_date:"2026-12-15", reason:"e2e terminate reason"}
→ OK
```

数据库：`status=TERMINATED`、`terminated_on=2026-12-15`。

### 2.4 合同状态机覆盖

| 状态转换 | 结果 |
|---|---|
| （无）→ ACTIVE（创建） | **PASS** |
| ACTIVE → ACTIVE + 版本追加（修订） | **PASS**，含 before/after 快照 |
| ACTIVE → TERMINATED（终止） | **PASS**，记录终止日期 |

## 3. 加班模块

### 3.1 主体必须显式（规则 11 的真实体现）

首次提交只带 `business_date/declared_minutes/reason`：

```json
{"code":"VALIDATION_FAILED",
 "data":{"fields":{"employment_id":["An explicit employee subject is required for management operations."]},
 "reason":"SUBJECT_REQUIRED"}}
```

系统拒绝把「管理操作」默认到操作者自己的雇佣关系，**与 AGENTS.md 规则 11 完全一致**。

### 3.2 创建成功

```
POST /v1/time/overtime/requests
{employment_id:2, business_date:"2027-01-15", declared_minutes:120, reason:"e2e overtime"}
→ CREATED  id=1  status=SUBMITTED  case_id=21
```

数据库：`overtime_requests` id=1 employment 2 SUBMITTED case 21 declared 120 分钟。

### 3.3 跨模块审批派发

```
workflow_tasks: case 21 → approval → assignee_user_id=3 (demo.manager)  PENDING
```

派发给**主管**而非申请人——与请假、差旅路径一致，职责分离正确。

## 4. 结论

| 检查项 | 结果 |
|---|---|
| 合同创建 | **PASS** |
| 合同修订（版本化 + before/after 审计） | **PASS** |
| 合同终止 | **PASS** |
| 加班空载荷校验 | **PASS**（4 类字段级中文提示） |
| 加班主体显式要求（规则 11） | **PASS**（`SUBJECT_REQUIRED`） |
| 加班创建 | **PASS** |
| 加班审批派发给主管 | **PASS**（非申请人） |

## 5. 边界

- 合同未测：模板创建/发布、续签（renewal）、批量导入、导出。
- 加班未测：政策创建、审批通过后的 `confirmed_minutes`、结算（`overtime_settlements`）、与考勤/薪资的联动。
- 未在浏览器 UI 层核对这两个模块的按钮显隐。

## 6. 浏览器 UI 层按钮显隐（Playwright，真实页面）

补测此前「未在 UI 层核对按钮显隐」的缺口。

### 6.1 demo.admin（有合同管理权限）

页面 `/hr/contracts`，可见写控件：

```
contract-create
contract-save
contract-renew-undefined
contract-terminate-undefined
contract-form-drawer
```

### 6.2 demo.payroll（无合同权限）

同一页面，`data-testid` 总数仅 **5**，写控件为**空数组**：

```
writeControls: []
```

即当 `people.contract.*` 能力缺失时，创建/修订/续签/终止按钮全部不渲染，
只剩导航与只读台账控件。

### 6.3 结论

| 检查项 | 结果 |
|---|---|
| 有权限时写按钮可见 | **PASS**（admin 五个写控件） |
| 无权限时写按钮隐藏 | **PASS**（payroll 零写控件） |
| 权限差异是否真实生效 | **PASS**（同一 URL、同一组件、两种角色对比） |

## 7. 边界补充

- 只对比了 2 个角色 × 合同页 1 个页面；加班页、招聘/绩效/培训/差旅页的 UI 按钮
  显隐**仍未逐一复核**（任务指出这是剩余缺口之一，本轮只消除了合同页这一项）。
