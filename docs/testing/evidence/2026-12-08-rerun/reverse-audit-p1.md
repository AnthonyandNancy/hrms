# P1 缺陷反向审计（2026-12-08 23:40，真实部署）

审计原点：报告第 24 节列出的 8 项 P1 缺陷（BUG-0004/0006/0009/0010/0011/0014/0021/0022）。
方法：对每项在当前运行中的部署（Docker + MySQL）重新执行最小真实请求/查询，
只有复现失败才保留 FAIL；不可复测或证据不足保持 UNVERIFIED。

## BUG-0004 中文公告正文 500 → 已修复（PASS）

| 步骤 | 请求 | 结果 |
|---|---|---|
| 创建 | `POST /v1/engagement/notices`（中文正文 + 换行 + 全角标点） | **201**，`id=2`，`body` 数组完整保留中文 |
| 版本历史 | `GET /v1/engagement/notices/2/revisions` | **200**，返回 1 条，标题/摘要中文无乱码 |
| 提交审批 | `POST /v1/engagement/notices/2/submit` | **201** |

原缺陷描述「`preg_split('/\R/')` 无 `u` 标志按字节截断产生非法 UTF-8，revision/submit 500」在当前部署**不再复现**。

## BUG-0010 考勤重算 202 但无任务/数据 → 已修复（PASS）

| 证据 | 结果 |
|---|---|
| `POST /v1/time/attendance/recalculate` | 202，`id=2`，`totalUnits=30` |
| `attendance_recalculation_jobs` | `id=2  COMPLETED  processed_units=30  failed_units=0  total_units=30` |
| `attendance_days`（2026-11） | **30 行** |

原缺陷「202 后未投递任务、未写 attendance_days、jobs 仍为 0」**不再复现**。

## BUG-0011 仪表盘 headcount 漏计 → 当前一致（PASS）

| 指标 | 值 |
|---|---|
| `/v1/reporting/dashboard` `headcount` | **3**（AVAILABLE） |
| `/v1/reporting/dashboard` `probation` | 0（AVAILABLE） |
| `/v1/employees?page_size=50` `total` | **3** |

headcount 与员工总数一致，未出现「16 名只统计 15」类漏计。
注意：本次数据规模为 3 人，**不能证明唯一约束缺陷在大数据量下完全消失**；结论限定为“当前部署未复现”。

## 其余 P1：本轮未复测，保持原状态

| 缺陷 | 原因 |
|---|---|
| BUG-0006 UI 权限门控 | 需逐个页面 + 多角色 UI 检查，本轮未做 |
| BUG-0009 导出 auth_version | 已被 24.3 节撤回（正常导出链已通） |
| BUG-0014 请假审批人解析 | 需新建请假 → 审批全链路，跨角色 |
| BUG-0021 薪资发放/关闭按钮 | 需薪资批次走到 PUBLISHED/PAID |
| BUG-0022 银行/税务导出 500 | 需 CLOSED 批次 |

## 结论

| 项 | 状态变化 |
|---|---|
| BUG-0004 | FAIL → **PASS（当前部署未复现）** |
| BUG-0010 | FAIL → **PASS（当前部署未复现）** |
| BUG-0011 | FAIL → **PASS（当前部署未复现，限 3 人数据）** |
| BUG-0006/0014/0021/0022 | 保持 UNVERIFIED（本轮未复测） |
