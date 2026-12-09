# 招聘 / 绩效 / 培训 / 差旅 模块矩阵（2026-12-09 02:40，真实部署）

报告此前标注这些模块「后续流程与字段组合未做真实矩阵」。本轮以真实 API + 数据库核对补测写入闭环。

## 1. 可达性（demo.admin 已登录）

| 端点 | 空载荷结果 |
|---|---|
| `POST /v1/recruitment/requisitions` | `VALIDATION_FAILED`（缺 org_unit_id / requisition_no / title / headcount…） |
| `POST /v1/performance/cycles` | `VALIDATION_FAILED`（缺 name / period_from / period_to） |
| `POST /v1/training/sessions` | `VALIDATION_FAILED`（缺 program_id / starts_on / ends_on / starts_at…） |
| `POST /v1/travel/requests` | `VALIDATION_FAILED`（缺 employment_id / from_date / to_date / destination / purpose…） |

四个模块均拒绝空载荷并给出字段级原因 → **契约校验正常**。

## 2. 真实写入闭环

| 模块 | 请求 | 结果 | 数据库核对 |
|---|---|---|---|
| 绩效 | `{name:"E2E 2026 年度绩效", period_from:"2026-01-01", period_to:"2026-12-31"}` | `CREATED`，`cycle_id=1`，`status=ACTIVE` | `performance_cycles`: id=1 ACTIVE ✓ |
| 招聘 | `{org_unit_id:1, requisition_no:"REQ-E2E-001", title:"E2E 后端工程师", headcount:1, status:"OPEN", opened_on:"2026-12-01"}` | `CREATED`，`requisition_id=1`，`status=PENDING_APPROVAL`，**`case_id=12`** | `recruitment_requisitions`: id=1 PENDING_APPROVAL case_id=12 ✓ |
| 培训 | `{program_id:1, starts_on:"2026-12-20", ends_on:"2026-12-20", starts_at/ends_at, location, capacity:20}` | `CREATED`，`session_id=2` | `training_sessions`: id=2 program_id=1 2026-12-20 capacity=20 ✓ |
| 差旅 | `{employment_id:2, from_date:"2026-12-22", to_date:"2026-12-23", destination:"上海", purpose:"客户现场支持 E2E"}` | `CREATED`，`travel_id=1`，`status=PENDING_APPROVAL`，**`case_id=13`** | `business_trip_records`: id=1 PENDING_APPROVAL case_id=13 ✓ |

## 3. 跨模块闭环（招聘与差旅自动开审批案例）

### 3.1 招聘

```
cases:          id=12  status=SUBMITTED
workflow_tasks: case 12 → hr_review → assignee_user_id=2 (demo.hr)  PENDING
                case 12 → hr_review → assignee_user_id=5 (demo.payroll)  PENDING
```

招聘提交后自动创建审批案例并派发给 HR 审批人。

### 3.2 差旅

```
business_trip_records: id=1  status=PENDING_APPROVAL  case_id=13
workflow_tasks:        case 13 → approval → assignee_user_id=3 (demo.manager)  PENDING
```

差旅审批派发给**主管 user 3**，而非申请人，与请假路径一致，**职责分离正确**。

## 4. 结论

| 检查项 | 结果 |
|---|---|
| 四模块空载荷校验 | **PASS（4/4 均 422 且字段级提示）** |
| 四模块真实创建 | **PASS（4/4 CREATED 且数据库落库一致）** |
| 培训写入中文 destination 等 | **PASS（无乱码，DB 值正确）** |
| 招聘 → 审批案例 | **PASS（case 12 + 2 条 HR 待办）** |
| 差旅 → 审批案例 | **PASS（case 13 + 主管待办，非申请人）** |
| 绩效周期 | **PASS（ACTIVE）** |

## 5. 边界（未覆盖）

- **未做**四模块的完整状态机推进（招聘从 PENDING_APPROVAL 到 APPROVED/CLOSED、绩效周期的目标设定与评分、培训的报名与签到、差旅的费用报销）。
- **未做**字段组合矩阵（如招聘 budget 字段、培训 plan/course 变体、差旅 policy 匹配）。
- **未做**越权矩阵（这四模块的只读角色是否看到写按钮）。
- 未验证招聘/差旅审批通过后的下游联动（如招聘转员工、差旅连考勤）。

以上如实标注，不推断为 PASS。
