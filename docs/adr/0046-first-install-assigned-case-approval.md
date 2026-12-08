# ADR-0046 · 首装后的按待办审批授权

- **Status** Accepted · 2026-12-04
- **基线** V2.7 验收整改，关联 ADR-0017、0038、0042、0043。

## Context

全新安装只创建安装管理员和参考数据。默认审批节点按 HR_ADMIN 角色分派，普通审批接口需要具体 CASE 授权。首个案例创建前没有可选 CASE，提交与分派通常又在同一事务完成。空锚点的历史成员关系只能表达角色成员身份。

## Decision

1. 安装管理员使用现有 IAM 绑定入口为普通账号显式选择「按当前待办授权」。配置仅适用于预置 HR_ADMIN 中 `workflow.case.decide` 的 `CASE/P1_INTERNAL`、`BINDING case` 授权。接受显式 `anchor_id: null`，持久化时由服务端写入 `assigned_case` 标记。现有单案例绑定继续使用具体 ID。配置者必须覆盖当前角色及按待办委派的授权上限。
2. 适用范围为 `lifecycle.onboarding`、`lifecycle.probation_confirm`、`talent.requisition`、`notice.approval`、`talent.offer`、`talent.performance_appeal` 和 `employee.profile.change` 快照中的 HR_ADMIN ROLE 审批节点。分派与 IAM 使用相同的模板及节点准入条件。 2026-12-08 按已批准的24缺陷计划 PA-014 复审后，在同一准入类中追加现有登记经理模板 `leave.request`、`attendance.correction`、`travel.request`、`overtime.request`、`transfer.request`、`contract.renewal`、`onboarding.request`、`offboarding.request` 的 `approval` APPROVAL / MANAGER_OF_SUBJECT 节点。此分支将 People 有效经理候选与 IAM 当前显式 dynamic CASE 声明求交，仅唯一候选可派发；未登记模板、generic/payroll 模板与错误节点不准入。既有 ROLE 分支保持不变，动态声明仍由现有角色/绑定入口显式配置，不因经理身份自动赋权。
3. IAM 将启用账号的当前授权代次、有效角色绑定和当前待办求交，交集中的案例按真实 ID 交给现有 CASE 评估器。仍由 Workflow 决策事务校验任务，撤回、结案、改派和权限撤销可收回相应权限。审计可追溯角色绑定和代次。UTC 半开有效期沿用 ADR-0043。
4. 历史空锚点无标记，保留原授权语义。按待办权限实时投影，保持授权代次与任务状态各自的生命周期。公开 readiness 仅展示审批配置聚合状态，流量门禁继续依据既有基础设施和安装检查。

## Alternatives

- 首装自动创建普通审批账号或扩展安装管理员。会提前假定审批人，削弱显式账号和授权管理。
- 提交后手工追加具体 CASE 绑定。可继续用于临时精确委派，频繁业务提交会依赖额外管理员操作。
- 每次任务变化写入持久 IAM 授权。会扩大跨模块写边界，引入快照重放、锁竞争与撤回补偿。

## Consequences

配置责任留在 IAM。待办读取会增加一个按请求的查询，始终以当前工作项为准。既有模板和赋权记录继续保留，审批记录继续由原事务和审计机制持有。角色停用、到期、账号停用和撤销后，下次权限读取按当前事实判定。

## Validation and review triggers

验证空库安装、四个提交入口缺配置响应、普通审批人及真实生效记录、跨案例限制、错模板、撤回、改派及 UTC 到期。在新增默认审批模板、审批节点允许外部委派、CASE 接口语义改变或运行时出现显著权限投影开销时复审。

## 2026-12-08 review — manager task resolution

实现计划 PA-004 识别提交前无 task 与最终 CASE membership 的循环；PA-014 以登记经理节点复用现 resolver 的候选发现及待办展开。候选发现不等于对象授权；创建真实当前 PENDING task 后，决定接口仍经同一 Authorizer，撤权、代次变化、结案、改派即时收回。Workflow 局部对象 guard 额外禁止 actual actor 或 represented principal 批准自己的申请，管理员和代理同样受限。验收涵盖 pre-task 无对象授权、唯一派发后可授权、零/多候选拒绝、未知模板与撤权负例。不可用扩大模板白名单替代精确负例。
