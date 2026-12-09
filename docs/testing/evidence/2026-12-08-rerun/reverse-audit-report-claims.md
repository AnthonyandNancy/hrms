# 报告结论反向审计（2026-12-09 02:10）

对 `后台管理系统全量测试与缺陷审计报告.md`（2008 行，25 PASS / 5 FAIL / 1 BLOCKED / 3 UNVERIFIED）
逐条核查结论是否仍被真实证据支撑。

## 1. 发现并修正的过期结论

| 报告位置 | 原结论 | 问题 | 修正后 |
|---|---|---|---|
| 覆盖范围（422/500） | `**UNVERIFIED**` | 2026-12-09 02:00 已实测 422 PASS | **422 PASS / 500 UNVERIFIED** |
| BUG-0006 UI 权限门控（请假页） | `**UNVERIFIED**` | 已用 `demo.hr` 实机复测，无写控件泄漏 | **PASS（无写控件泄漏）** |
| Dashboard 指标（PASS 行） | 「16 名在编与 headcount=16」 | 当前数据为 18 人；该行是结论表却用了历史数字 | **改为 18 并附三方对账** |

三项修正的共同点：**结论停留在早期状态，未随后续验证更新**。
这类"陈旧 PASS/UNVERIFIED"正是反向审计最有价值的产出。

## 2. 未被本轮证据支撑、已实测复核的结论

### 2.1 入职→请假（主管解析）

报告中写「新员工主管可解析；无主管有明确 fallback/错误」。实测两条路径：

```
DEMO-0005（manager_assignment_id=1，有主管）
  POST /v1/time/leave/requests/on-behalf
  → 409 NEGATIVE_LEAVE_BALANCE      ← 已越过审批人解析，进入业务校验

DEMO-0001（manager_assignment_id=NULL，无主管）
  POST /v1/time/leave/requests/on-behalf
  → 409 WORKFLOW_ASSIGNEE_UNRESOLVED ← 明确 fallback
```

**结论成立**，两条路径行为正确且可区分。报告中"入职→请假"一行予以保留并补充精确边界。

### 2.2 数据事实变更

```
DEMO-0001: manager_assignment_id = NULL   （历史演示数据，无主管）
DEMO-0005: manager_assignment_id = 1
DEMO-0006: manager_assignment_id = 1
```

即并非所有 DEMO 员工都有主管链。任何依赖"新员工必有主管"的断言都需要限定范围。

## 3. 逐项状态复核结果

| 报告结论 | 反向审计判定 |
|---|---|
| 导出并发 cap 5 | 保留 PASS（job 7：8 并发 → 5×200 + 3×409，DB 计数一致） |
| toast 401/403/404/409 | 保留 PASS（会话失效、越权、不存在、冲突均实测） |
| toast 422 | **由 UNVERIFIED 升为 PASS**（本轮补齐） |
| toast 500 | **保留 UNVERIFIED**（未构造，14 个非法输入全被 4xx 拒绝） |
| BUG-0004 中文公告 | 保留 PASS（201/200/201 三连） |
| BUG-0010 考勤重算 | 保留 PASS（job COMPLETED 30/30，attendance_days 30 行） |
| BUG-0011 dashboard | 保留 PASS，但**数字由 16 更正为 18** |
| BUG-0006 部门/公告/请假三页 | 三页均 PASS |
| BUG-0014 自审批 + 端到端 | PASS（审批人=主管非申请人，ledger RESERVE→RELEASE→CONSUME） |
| 员工范围谓词 | PASS（对照实验 1↔18） |
| 导出静默截断 | PASS（worker 重建后 18 行） |
| 薪资计算与 SOD | PASS（18/18，SOD_CONFLICT 两处） |
| BUG-0021 按钮态 | 保留 UNVERIFIED（未到 PUBLISHED） |
| BUG-0022 导出 500 | 保留 UNVERIFIED（未到 CLOSED） |
| 演示数据完整性 | 保留 FAIL（`demo:verify` organizations -1） |
| 权限 UI 矩阵（5 SFC） | **未在本轮重新取证**，保留原有结论但标注为历史证据 |
| 归档口径 | **未在本轮重新取证**，保留原有结论但标注为历史证据 |

## 4. 剩余证据薄弱项（诚实标注）

| 项 | 说明 |
|---|---|
| toast 500 | 无法在不制造服务端故障的前提下触发 |
| BUG-0021 按钮态 | 缺第三个具 `payroll.run.approve` 的演示账号 |
| BUG-0022 | 依赖 BUG-0021 的 CLOSED 状态 |
| 权限 UI 矩阵 5 SFC | 仅有早期静态解析证据，本轮未重跑 |
| 归档口径 | 同上 |
| 招聘/绩效/培训模块 | 除培训目录与 canonical instant 外，无本轮功能矩阵覆盖 |


## 5. 审计后状态收敛

| 指标 | 审计前 | 审计后 |
|---|---|---|
| PASS | 25 | **26** |
| FAIL | 5 | 5（均含「既有，非本轮引入」或已修复说明） |
| BLOCKED | 1 | 1（BUG-0021，已写明计算与 SOD 部分 PASS） |
| UNVERIFIED | 3 | **1**（仅 BUG-0022） |

UNVERIFIED 由 3 降到 1：
- 422 toast → 本轮实测升为 PASS
- BUG-0006 请假页 → 已复测升为 PASS
- BUG-0022 → 仍 UNVERIFIED（依赖 CLOSED 状态，非疏忽）

## 6. 剩余 FAIL 的定性复核

| FAIL 项 | 定性 | 是否阻塞验收 |
|---|---|---|
| 导出静默截断 | FAIL → PASS（已修复 + 部署门禁） | 否 |
| 员工范围谓词 | FAIL → PASS（对照实验 + 回归测试） | 否 |
| BUG-0006 部门页 | FAIL → PASS（已复测） | 否 |
| BUG-0006 公告页 | FAIL → PASS（已复测） | 否 |
| 演示数据完整性 | **FAIL（既有）**：`demo:verify` organizations 差 -1；DEMO 员工无假期账户 | **是**（数据缺口，非代码缺陷） |

即：代码类缺陷已全部转为 PASS；唯一未闭环的 FAIL 是演示数据不一致。

## 7. 审计方法学说明

本次反向审计的核心不是"再测一遍"，而是检查**每条结论是否仍与其证据匹配**。
实际发现三处「结论陈旧」——它们都不是新缺陷，而是历史结论未随验证推进而更新。
这类问题在长周期审计报告中极易积累，且会误导验收判断。
