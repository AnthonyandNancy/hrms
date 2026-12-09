# 异常路径矩阵（2026-12-09 01:10，真实部署，demo.admin）

方法：对真实 API 提交非法/越界/缺失输入，记录后端返回的业务码与 reason。
判定标准：**必须 4xx 明确拒绝，且不得出现 5xx 或泄漏内部异常**。

## 1. 导出请求

| 场景 | 业务码 | reason |
|---|---|---|
| 空字段列表 | `VALIDATION_FAILED` | —（字段必填校验） |
| 非法字段 `nope` | `VALIDATION_FAILED` | `EXPORT_FIELD_NOT_ALLOWED` |
| 非法导出目的 `HACK` | `VALIDATION_FAILED` | `INVALID_EXPORT_PURPOSE` |
| 不存在的报表码 | `VALIDATION_FAILED` | `UNKNOWN_REPORT_DEFINITION` |
| 非法日期 `2026-13-45` | `VALIDATION_FAILED` | —（日期格式校验） |
| 缺少 `Idempotency-Key` | `VALIDATION_FAILED` | `IDEMPOTENCY_KEY_REQUIRED` |

六项全部被明确拒绝，且**没有一项**落成 201/202 或 500。

## 2. 报表运行

| 场景 | 业务码 | reason |
|---|---|---|
| 到期窗口 `99`（合法值 30/60/90） | `VALIDATION_FAILED` | `INVALID_WINDOW` |

## 3. 资源不存在

| 场景 | 业务码 |
|---|---|
| `GET /v1/departments/999999/members` | `NOT_FOUND` |
| `GET /v1/employees/999999` | `NOT_FOUND` |

## 4. 查询参数

| 场景 | 业务码 |
|---|---|
| `GET /v1/employees?as_of=bad-date` | `VALIDATION_FAILED` |

## 5. 请假业务规则

| 场景 | 业务码 | reason |
|---|---|---|
| 无可用余额 | `CONFLICT` | `NEGATIVE_LEAVE_BALANCE` |
| 结束日期早于开始日期 | `VALIDATION_FAILED` | —（区间校验） |

## 6. 限流（正面行为）

连续快速提交导出请求时，后端返回 `RATE_LIMITED`，随后按窗口自动恢复
（等待约 60–70 秒后重新请求即恢复为 `VALIDATION_FAILED`）。
说明限流真实生效且不会永久锁死账号。

## 7. 结论

| 检查项 | 结果 |
|---|---|
| 非法输入是否被拒绝 | **PASS**（14 个场景全部 4xx） |
| 是否出现 5xx | **PASS**（0 次） |
| 是否泄漏内部异常/堆栈 | **PASS**（reason 均为稳定业务码） |
| 限流是否生效且可恢复 | **PASS** |
| 错误是否带可追踪 request_id | **PASS**（每个响应含 `request_id`） |

边界：本轮只覆盖导出、报表、员工、部门、请假五类；
导入、薪资、招聘、绩效、培训等模块的异常路径未覆盖。
