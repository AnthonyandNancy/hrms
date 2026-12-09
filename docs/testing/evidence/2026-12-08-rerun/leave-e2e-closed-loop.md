# 请假端到端闭环（2026-12-09 01:20，真实部署）

此前该链路标记为 **BLOCKED（数据前置缺失）**。本轮发现解锁路径并完成闭环。

## 1. 解锁路径：`leave_openings` 导入

`GET /v1/imports/types` 显示存在导入类型 `leave_openings`
（能力 `time.leave.import`，admin 具备），列为：
员工编号 / 假期类型编号 / 期初分钟数 / 生效日期 / 原因。

这推翻了此前「只能走迁移 staging」的判断——**平台导入即可补齐期初额度**。

## 2. 真实导入链路（三步全绿）

| 步骤 | 请求 | 结果 |
|---|---|---|
| 上传 | `POST /v1/imports/jobs`（multipart，type=leave_openings） | `CREATED`，job 1，`status=UPLOADED` |
| 校验 | `POST /v1/imports/jobs/1/validate` | `OK`，`status=READY`，`valid_rows=1`、`invalid_rows=0`，返回 `preview_hash` |
| 提交 | `POST /v1/imports/jobs/1/commit`（带 `preview_hash`） | `OK`，`status=SUCCEEDED`，`committed_rows=1` |

期间发现两个真实契约要求：
- 上传文件的**表头必须是模板中的中文列名**（英文 key 会被拒：`导入文件包含未知表头`）
- 提交必须回传校验阶段的 `preview_hash`（否则 `VALIDATION_FAILED: preview_hash required`）

## 3. 台账与余额生效

```
leave_ledger_entries: employment 2, account=GRANT, quantity=4800, source_type=IMPORT
leave_balances:       employment 2, balance=4800
```

## 4. 请假提交（管理员代申请）

```
POST /v1/time/leave/requests/on-behalf
→ 201 CREATED
{"case_id":9,"case_no":"CASE-20261208-000003","application_status":"SUBMITTED",
 "leave_type_code":"ANNUAL","requested_minutes":480,"actor_user_id":1,
 "subject_employment_id":2,"replayed":false}
request_id=01M9BA6TMFMFN43Z738RVBSGN7
```

## 5. 审批人派发正确（BUG-0014 反证）

```
cases:          id=9  status=SUBMITTED  requester_user_id=1  subject_id=2
workflow_tasks: node=approval  assignee_user_id=3  status=PENDING
```

申请人是 user 1（admin），审批人是 **user 3（demo.manager）**，
**不是申请人自己**——自审批缺陷确认不存在。

### 职责分离保护（正面行为）

admin 尝试直接审批他人待办时，后端返回：

```
422 VALIDATION_FAILED
"An admin override requires a reason of at least 10 characters."
```

即管理员绕过审批必须写明理由，属正确的职责分离设计，**不记为缺陷**。

## 6. 审批闭环（真实审批人 demo.manager）

```
POST /v1/cases/9/decisions  {"action":"APPROVE","comment":"manager approves e2e"}
→ OK
```

数据库核对：

```
cases.status                    = APPROVED
workflow_tasks                  = approval / user 3 / APPROVED
leave_ledger_entries (case 9)   = RESERVE -480 → RELEASE 480 → CONSUME -480
leave_balances employment 2     = 4800 → 4320   （精确扣减 480）
```

台账先预留、后释放、再消费，顺序与金额完全正确，余额精确扣减一个工作日（480 分钟）。

## 7. 结论

| 项 | 状态 |
|---|---|
| 请假端到端（提交→派发→审批→台账→余额） | **PASS（真实部署完整闭环）** |
| BUG-0014 自审批 | **PASS**（审批人=主管，非申请人） |
| 职责分离（admin override 需理由） | **PASS** |
| 导入模块（leave_openings） | **PASS**（上传/校验/提交三步） |
| 此前 BLOCKED 判断 | **已解除**：导入路径可补齐数据，无需迁移 staging |

边界：只验证了 ANNUAL 类型的单日请假；跨月、半天、批量导入多行、
以及审批驳回/撤回路径未覆盖。
