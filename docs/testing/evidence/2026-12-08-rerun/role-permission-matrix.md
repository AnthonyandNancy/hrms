# 跨角色权限矩阵（2026-12-09，真实部署）

方法：5 个演示账号真实登录（合成口令），逐个请求 8 个代表端点，记录 HTTP 状态。
所有请求均为真实后端响应，非 mock。

| 账号 | login | /v1/me | employees | departments | users | roles | payroll/runs | notices | reporting/exports |
|---|---|---|---|---|---|---|---|---|---|
| demo.admin | 200 | 200 | 200 | 200 | 200 | 200 | 200 | 200 | 200 |
| demo.hr | 200 | 200 | 200 | 200 | **200** | **403** | **403** | 200 | 200 |
| demo.manager | 200 | 200 | 200 | 403 | 403 | 403 | 403 | 200 | **403** |
| demo.employee | 200 | 200 | 403 | 403 | 403 | 403 | 403 | 403 | 403 |
| demo.payroll | 200 | 200 | 200 | 200 | 403 | 403 | **200** | 403 | 403 |

## 逐项核查

### demo.hr 读 `/v1/users` = 200，是否越权？

合规。`demo.hr` 实际角色为 `HR_ADMIN` + `AUDITOR`，其中
`AUDITOR` 角色预设本身含 `iam.user.read`：

```
AUDITOR: iam.audit.read, iam.permission.read, iam.session.manage, iam.user.read,
         notification.read, org.tree.read, reporting.dashboard.read, reporting.report.read
```

因此可读用户列表属角色设计，**不是越权**。但它同时说明：`HR_ADMIN` 与 `AUDITOR`
在演示数据中被同一账号叠加，使该账号能力大于纯 HR 岗位预期——属演示数据组合现象，
单独记录，不作为产品缺陷。

### demo.employee 几乎全 403，是否缺陷？

不是缺陷。核查：

```
user_roles where user_id=4  → 空
roles 表 → 不存在 EMPLOYEE 角色
```

按 AGENTS.md 规则 12/13「管理后台不设员工自助」，`demo.employee` 无角色、
无页面、无能力是**有意设计**。历史 BUG-0017 描述的现象仍存在，但定性应从
「角色绑定到不存在的角色」理解为「该账号被刻意不授予任何管理角色」。

### demo.manager 读 `/v1/reporting/exports` = 403

MANAGED 角色无 `reporting.export`，符合最小权限；且其可正常访问 notices 与
employees（仅限其数据范围 2 人，见既有证据）。

### demo.payroll 可读 payroll/runs = 200，其余 IAM 端点 403

`PAYROLL_SPECIALIST` + `HR_SPECIALIST` 组合，符合职责隔离。

## 结论

| 检查点 | 结论 |
|---|---|
| 无越权放大 | **PASS**：无任何低权账号获得高权端点访问 |
| 最小权限 | **PASS**：IAM 端点仅 admin/hr(AUDITOR)/—— |
| 职责隔离 | **PASS**：薪资账号不能管理 IAM，HR 账号不能操作薪资批次 |
| demo.employee 设计 | **有意无角色**（非缺陷） |
| demo.hr 权限叠加 | 演示数据组合，能力大于纯 HR 岗位，单独记录 |

边界：本矩阵只验证了 8 个端点的**可访问性**，未覆盖对象范围（scope）、
字段上限（field profile）与动作级（page action）的全部组合。
