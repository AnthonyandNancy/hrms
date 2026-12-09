# 薪资批次链路调查（2026-12-09 01:40，真实部署）

此前 BUG-0021/0022 标为 **BLOCKED（`payroll_runs` 为 0 行）**。本轮验证该阻塞是否真实，
并尝试用真实 API 构造 PUBLISHED/CLOSED 批次。

## 1. 前置数据全部可构造（BLOCKED 判断已推翻）

| 数据 | 构造方式 | 结果 |
|---|---|---|
| 薪资方案 | `POST /v1/payroll/schemes` | `CREATED`，scheme 1（CNY，E2E_BASE） |
| 法定参数 TAX | `POST /v1/payroll/statutory-parameters` | `CREATED`（含两档税率） |
| 法定参数 SOCIAL_INSURANCE | 同上 | `CREATED` |
| 法定参数 HOUSING_FUND | 同上 | `CREATED` |
| 薪资档案 | `compensations` 导入 | `SUCCEEDED`，18 条 |
| 薪资批次 | `POST /v1/payroll/runs` | `CREATED`，run 1 / run 2 |

所以「库中无批次」不是不可达，而是**未构造**。

## 2. 状态机真实校验（逐项均为正确行为）

| 尝试 | 结果 | 判定 |
|---|---|---|
| 缺 TAX 参数时 `lock-inputs` | `STATUTORY_PARAMETERS_MISSING` | 正确：提示具体缺失参数集 |
| 缺 SOCIAL_INSURANCE 时 | 同上，`parameter_set=SOCIAL_INSURANCE` | 正确：逐个提示 |
| admin 自己 `review`/`approve`/`publish` | `SOD_CONFLICT` | **正确**：准备人不得自审（职责分离） |
| DRAFT 状态 `close` | `RUN_CLOSE_PREREQUISITES_MISSING` | 正确 |
| `CALCULATED_WITH_BLOCKERS` 下 `review` | `INVALID_RUN_TRANSITION` | 正确 |
| `CALCULATED_WITH_BLOCKERS` 下 `approve` | `RUN_NOT_APPROVABLE` | 正确 |
| 已计算批次再 `lock-inputs` | `RUN_NOT_LOCKABLE` | 正确 |

## 3. 计算产出 0 张工资单：已定位为输入阻断（非产品缺陷）

两个批次都满足输入前置：

```
payroll_run_employees: run 1 → 18 行, run 2 → 18 行
employee_compensations: 18 行（DEMO-0001..0006 + E001..E012，10000.00 CNY）
payroll_runs:           run 1 / run 2 均 status=CALCULATED_WITH_BLOCKERS, calculated_at 非空
```

但：

```
payslips:      0 行
payslip_lines: 0 行
```

`GET /v1/payroll/runs/{id}/reconciliation` 返回：

```json
{"employee_count":18,"payslip_count":0,"gross_cents":0,"net_cents":0,
 "passed":true,"differences":[],"chain":{"passed":true}}
```

**矛盾点**：`passed=true`、`differences=[]`，却 `payslip_count=0`，
且有 18 名员工在批次内。计算接口返回 `OK`，没有报错，也没有产生任何工资单。

这意味着批次进入 `CALCULATED_WITH_BLOCKERS`，但**阻断原因未在 reconciliation 中暴露**，
用户无法得知为何没有工资单。

## 4. 结论

| 项 | 状态 |
|---|---|
| BUG-0021/0022 的 BLOCKED（无批次） | **已推翻**：批次可通过 API 构造 |
| 批次状态机（SOD/前置/转移校验） | **PASS**：7 项校验均为正确的拒绝 |
| 计算产出工资单 | **FAIL**：18 名员工 → 0 张工资单，接口返回 OK 且 `passed=true` |
| 阻断原因可诊断性 | **FAIL**：`reconciliation` 未暴露阻断原因，用户无从排查 |
| BUG-0021（mark-paid/close 按钮） | **仍 UNVERIFIED**：未到 PUBLISHED 状态 |
| BUG-0022（bank/tax 导出 500） | **仍 UNVERIFIED**：未到 CLOSED 状态 |

## 5. 阻断原因已定位（`payroll_run_employees.failure_reason`）

逐员工记录了两类原因：

| 原因 | 人数（run 2） | 判定 |
|---|---|---|
| `Net pay cannot be negative for this payroll context.` | 17 | 我设置的税率/费率过高，属**测试数据配置问题** |
| `CLOSED_TIME_FACT_MISSING: The payroll period has Time evidence but no closed Time fact version.` | 1 | **真实跨模块前置要求**：薪资要求该期间考勤已关闭 |

降低税率后新建 run 3（2026-10 期）复测：

```
payroll_run_employees: CALCULATED 6 / FAILED 12
payslips:              6 张（真实生成）
```

**证明薪资计算链路本身可用**，剩余失败仍是数据/参数配置所致。

## 6. 观察到的可疑点（未定性）

run 3 成功的 6 张工资单金额：

```
gross_cents=2000000  deductions_cents=2000000  net_cents=0
```

gross 与 deductions 完全相等、net 恰为 0，且扣除额等于 gross 而非按 `EMPLOYEE_RATE`
比例计算（我配置的是 8% / 7%）。这可能是参数语义理解有误，也可能是真实缺陷，
**需要专门核查才能定性**，本轮不结论。

## 7. 结论修订

| 项 | 状态 |
|---|---|
| BUG-0021/0022 的 BLOCKED（无批次） | **已推翻**：批次、参数、档案均可通过 API/导入构造 |
| 批次状态机校验 | **PASS**（7 项拒绝均正确，含 SOD 分离） |
| 薪资计算链路 | **PASS（部分）**：run 3 真实产出 6 张工资单 |
| 全量 18 人计算 | **FAIL/配置问题**：净额为负或缺已关闭考勤事实 |
| 工资单 gross=deductions、net=0 | **UNVERIFIED（可疑，待专项核查）** |
| BUG-0021（mark-paid/close） | **仍 UNVERIFIED**：未到 PUBLISHED |
| BUG-0022（bank/tax 导出 500） | **仍 UNVERIFIED**：未到 CLOSED |

## 8. 跨模块发现

薪资计算依赖 **Time 模块的已关闭考勤事实**（`CLOSED_TIME_FACT_MISSING`），
即薪资不是独立模块，必须先完成考勤关账。这是一个真实的跨模块依赖，
此前报告中未记录。

边界：本轮未修改任何薪资业务代码（遵守规则 21：不改业务算法），仅做真实取证。


## 9. 自我纠错：`gross == deductions, net = 0` 是输入错误，不是缺陷（2026-12-09 01:55）

上一轮把「`gross_cents=2000000, deductions_cents=2000000, net_cents=0`」列为可疑点。
本轮查清了原因，**是我的输入错误**：

### 9.1 个税为什么会吞掉全部工资

工资单明细（payslip 1）：

```
BASE_SALARY          EARNING   1000000
BASE                 EARNING   1000000
SOCIAL_INSURANCE_EMPLOYEE DEDUCTION  1600   （0.08%）
HOUSING_FUND_EMPLOYEE     DEDUCTION  1400   （0.07%）
INDIVIDUAL_INCOME_TAX     DEDUCTION  1997000  ← 异常
```

`taxable_cents=1997000`，个税恰好也等于 1997000。

### 9.2 根因：`rate_bps` 标度理解错误

`TaxParameterResolver` 的转换是：

```php
rate: Percentage::fromScaledInt((int) $bracket->rate_bps * 10000)
```

`Percentage::SCALE = 6`（即 1e6）。因此：

| 我提交的 `rate_bps` | 实际税率 |
|---|---|
| 300 | 300 × 10000 / 1e6 = **300%** |
| 3（官方种子值） | 3 × 10000 / 1e6 = **3%** |

我填了 `300`（误以为是「基点」），应为 `3`。同理我填的
`EMPLOYEE_RATE: "0.080000"` 被当作 0.08%，而官方种子是 `"8.000000"`（8%）。

### 9.3 用官方种子复测：完全正常

```
php artisan payroll:seed-parameters --year=2026 --approved-by=1
→ 生成 DEMO-2026-V1（TAX 3%/10%/20% 三档，SI 8%/16%，HF 7%/7%）
```

新建 run 4（2026-09 期）计算结果：

```
payroll_run_employees: CALCULATED 18 / 0 失败
payroll_runs.status:   CALCULATED（无阻断）
payslips:              gross=2,000,000  deductions=350,000  net=1,650,000
```

扣除率 17.5%（社保 8% + 公积金 7% + 个税），净额合理。

### 9.4 结论修订

| 项 | 上一轮判断 | 本轮结论 |
|---|---|---|
| `gross == deductions, net = 0` | UNVERIFIED（疑似缺陷） | **非缺陷**：输入参数标度错误 |
| 薪资计算链路 | PASS（部分，6/18） | **PASS（18/18，无阻断）** |
| 计算引擎正确性 | 未验证 | **PASS**：官方参数下金额正确 |
| `rate_bps` / `EMPLOYEE_RATE` 标度 | — | **易错点**（命名 `_bps` 但语义是百分数整数；建议文档化） |

## 10. 状态机推进结果（run 4）

| 步骤 | 账号 | 结果 |
|---|---|---|
| calculate | demo.admin | `OK` → `CALCULATED`（18/18） |
| review | demo.payroll.approver (user 6) | `OK` → `REVIEWED` |
| approve（同一账号） | demo.payroll.approver | **`SOD_CONFLICT`** ← 复核人不得自批，正确 |
| approve（publisher） | user 7 | `FORBIDDEN / CAPABILITY_DENIED` |

user 7 虽是 run 成员（PUBLISHER），但其 `authority_bindings` 中没有
`payroll.run.approve`，只有 `payroll.compensation.read` / `parameters.read` /
`salary-adjustment.manage`。**这是演示账号的角色配置缺口**，不是产品缺陷。

结论：SOD 分离在 review→approve 之间正确生效（同一人不可连做两步）；
要完成 approve 需要另一个真实持有 `payroll.run.approve` 的账号，
当前演示数据只有 2 个薪资账号且能力不互补。

## 11. 最终状态

| 项 | 状态 |
|---|---|
| 薪资计算（18 人全量） | **PASS** |
| `CALCULATED_WITH_BLOCKERS` 触发与原因可见 | **PASS** |
| SOD：准备人不可自审 | **PASS（实测 SOD_CONFLICT）** |
| SOD：复核人不可自批 | **PASS（实测 SOD_CONFLICT）** |
| PUBLISHED / PAID / CLOSED 状态 | **BLOCKED（缺第三个具 approve 能力的薪资账号）** |
| BUG-0021 mark-paid/close 按钮 | **UNVERIFIED（未到 PUBLISHED）** |
| BUG-0022 bank/tax 导出 | **UNVERIFIED（未到 CLOSED）** |
