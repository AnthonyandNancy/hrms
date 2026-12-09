# 跨模块口径一致性核验（2026-12-09 00:40，修复范围缺陷后）

背景：本轮修复「派生表范围谓词」P1 后，管理员终于能看到全公司 18 名员工。
此前所有以管理员身份得到的「数据只有 N 条」结论都可能被该缺陷污染，故重新核验。

## 1. 仪表盘 vs 员工列表 vs 数据库

| 指标 | 仪表盘 | 员工列表 API | 数据库 | 一致 |
|---|---|---|---|---|
| headcount | **18** | **18** | `employments WHERE superseded_at IS NULL` = 18 | ✓ |
| probation | **1** | — | `status = PROBATION` = 1 | ✓ |
| leave_liability | **52 800 分钟** | — | `SUM(leave_balances.balance)` = 52800 | ✓ |
| contract_expiring | **0** | — | 2026-12-08 ~ 2027-01-07 到期合同 = 0 | ✓ |

对比修复前：仪表盘与列表都只有 1–3 条，属范围缺陷造成的假象。

## 2. 浏览器 UI 端到端（Playwright，demo.admin）

```
URL:       /hr/employees
渲染行数:  18  ([data-testid^="employee-row-"])
页面文案:  「共 18」
```

UI 与 API、数据库三方一致，**范围修复在真实浏览器中生效**。

## 3. pending_approvals 口径澄清

| 观察 | 值 |
|---|---|
| 仪表盘 `pending_approvals` | 1 |
| `cases` 表 `SUBMITTED` | 1 |
| `workflow_tasks` `PENDING` | 2（同一 case 的两个指派） |

指标定义（`MetricDefinition`）明确写的是
**「当前用户有权办理的未完成审批」**，即按当前用户的可办范围与去重口径统计，
不是全库任务计数。因此「案例 1 个 / 任务 2 个 / 指标 1 项」不构成矛盾，
**不记为缺陷**。

## 4. 边界

- 已对账：headcount、probation、leave_liability、contract_expiring（4 项全部一致）。
- 未对账：`payroll_cost_by_entity`（库中无薪资批次）、`recruitment_funnel`（无招聘数据）。
- `pending_approvals` 的「按用户可办过滤」未用第二个账号交叉验证。
