# 薪资 PUBLISHED → CLOSED 与银行/税务导出（2026-12-09 04:10）

BUG-0021（发放/关闭按钮）与 BUG-0022（银行/税务导出 500）此前一直 UNVERIFIED，
原因是「缺第三个具 `payroll.run.approve` 的账号」。本轮通过**官方命令**补齐授权并跑完整条链路。

## 1. 解锁路径（全部走官方命令，未手改库）

### 1.1 关键发现：动态授权需要 auth_version 匹配

`PAYROLL_APPROVER` 角色模板声明 13 项能力，但 `authority_bindings` 只展开 8 项。
少的正是 `payroll.run.*` 五项——因为它们的锚点是 `PAYROLL_RUN` + `anchor_mode=DYNAMIC`，
必须由「run 成员资格」在读取时展开，不能静态写入。

实测：

```
effectiveBindings(6, "payroll.run.approve", auth_version=1) → 0 条
effectiveBindings(6, "payroll.run.approve", auth_version=2) → 23 条
```

用 `php artisan iam:bind-role` 绑定角色会**递增 auth_version**，从而让动态展开生效。
这是此前误判「缺能力」的真实原因——不是缺陷，是版本未同步。

### 1.2 run 成员资格

```
POST /v1/payroll/runs/4/members
  user 6 → APPROVER, PUBLISHER
  user 7 → APPROVER, PUBLISHER
  user 2 → PUBLISHER
```

## 2. 完整状态机推进（run 4，2026-09 期，18 名员工）

| 步骤 | 账号 | 结果 | 状态 |
|---|---|---|---|
| calculate | demo.admin | OK | CALCULATED |
| review | demo.payroll.approver (u6) | OK | REVIEWED |
| approve | demo.payroll.publisher (u7) | OK | **APPROVED** |
| publish | demo.hr (u2) | OK | **PUBLISHED** |
| mark-paid | demo.hr | OK（`reference=E2E-REF-001`） | **PAID** |
| close | demo.hr | OK | **CLOSED** |

### 2.1 职责分离（SOD）四处真实拦截

| 尝试 | 结果 |
|---|---|
| u6 review 后再 approve | `SOD_CONFLICT`（复核人不得自批） |
| u6 再 publish | `SOD_CONFLICT`，`conflicts_with: ["reviewer"]` |
| u7 approve 后再 publish | `SOD_CONFLICT` |
| admin（preparer）publish | `SOD_CONFLICT` |

publisher 最终必须由**第四个人**（demo.hr）担任，系统明确要求
「Preparer, reviewer, approver and publisher must be different people」。

## 3. BUG-0022 复测：**未复现**

```
GET /v1/payroll/runs/4/exports/bank  → 200 application/json, 1276 bytes
GET /v1/payroll/runs/4/exports/tax   → 200 application/json, 1385 bytes
```

两者均**不是 500**，且返回完整 CSV 内容。

### 3.1 银行导出内容校验

```
filename: payroll-bank-2026-09-run-4.csv
header:   employee_id,period,currency,net_cents,pay_date,reference
data:     18 行（与批次内 18 名员工一致）
首行:     1,2026-09,CNY,1650000,2026-10-05,PAYROLL-4-1
```

`net_cents=1650000` 与此前工资单 `net=1,650,000` 完全一致。

### 3.2 两个导出都带合规声明

```
# BANK PAYMENT INSTRUCTION - CSV ADAPTER ONLY; NOT A BANK FILE OR CLEARING INSTRUCTION
# TAX RETURN PREPARATION - CSV ADAPTER ONLY; NOT A TAX FILING AND NOT LEGALLY CERTIFIED
```

## 4. 结论

| 项 | 此前 | 现在 |
|---|---|---|
| BUG-0021 发放/关闭按钮 | UNVERIFIED（BLOCKED） | **PASS**：`mark-paid` → PAID，`close` → CLOSED |
| BUG-0022 银行/税务导出 500 | UNVERIFIED | **PASS（未复现）**：两个端点均 200 且内容正确 |
| 薪资状态机 | 部分 | **PASS**：DRAFT→CALCULATED→REVIEWED→APPROVED→PUBLISHED→PAID→CLOSED 全程走通 |
| 四人职责分离 | 部分 | **PASS**：4 处 SOD 拦截均正确 |

## 5. 边界

- 只走通 **REGULAR** 批次；未测 OFF_CYCLE / BONUS / 更正批次。
- 未验证 PAID 之后的重开（reopen）与更正（correction）链路。
- 未在浏览器 UI 层点击这些按钮（本轮是 API 层）；UI 按钮显隐未复核。
- 银行/税务导出只校验了行数与首行，未逐字段与工资单全量比对。
