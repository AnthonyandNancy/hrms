# V2.7 剩余任务需求拆解（服务器 UTC 语义）

状态：第一步需求拆解；只读审计结果，不是批准后的执行计划，也没有改代码。

## 1. 用户与时钟需求

- 管理对象是 IAM 登录账号与员工任职记录：角色/权限绑定目标键使用 `user_id`；账号关联员工通过 `employment_user_links.employment_id`，员工编号仅用于查找/展示，不是 IAM 绑定主键。
- 服务器通过同步时钟/NTP 提供当前绝对时刻。持久化 timestamp 继续规范为 UTC。
- 用户明确不采用公司本地时区，不要求权限在日内按小时/分钟切换。日期型IAM角色和用户绑定按服务器UTC日历日解释：严格`YYYY-MM-DD`，范围半开`[valid_from,valid_to)`，开始日含、`valid_to`日期不含（首个无效日），相等端点空且拒绝，null无界。不得用`date-time` offset暗示日内精度。此版本替代本文件先前对valid_to含端点的临时记录。
- 独立精确时间期限保留服务器 UTC instant：session idle/absolute expiry、MFA challenge expiry、审计 `recorded_at` 等不可混入日期型 IAM 绑定规则。
- `Role.expires_at`新接口按严格UTC `YYYY-MM-DD`右开边界表达，并由`roles.expires_at_date` shadow DATE列存储；到期日期是首个无效日。旧非午夜timestamp只有经逐人权限日期集合差异分析并获IAM owner/Product/Security批准才可映射，否则全局DATE cutover保持BLOCKED。

## 2. 当前有效期根因与调用面

- `BindingValidity` 当前输入参数名为 `businessDate`，实现 `valid_from < nextDayStart(date)` 和 `valid_to > dayStart(date)`，以UTC午夜按“时间戳相交自然日”的方式判定；offset request parse 后存成 UTC timestamps，但同一UTC日期的非午夜值仍会导致边界语义不直观。
- IAM候选消费者：`RoleAuthorityPlanner`、`AuthorizationSnapshot::copyEffectiveRoles/copyScheduledRoles/copyDirectBindings`、`AuthorizationMaterializer`、`CapabilityAuthorizer`、`RequireCapability`、`EloquentAuthorityBindingRepository`、`EloquentPrincipalAuthorityReader`、`PermissionProjection`、`AdminProtectionGuard`（包括最后超管查询）、`AnchorCoverageService`、`MfaPolicy`、`IamAssigneeDirectory`、`EloquentUserAudienceDirectory`、`UserAdminController`、`AuthorizationAdminController`、`AuthorizationPreviewController`、`AccessReviewController/Command`、`SyncCatalogCommand`、`BindRoleCommand`、`VerifySuperadminCommand`、CLI/demo writers。
- `valid_from/to` 还大量用于 Employee/Org/Payroll/Workflow/Engagement 表。这些 DATE/业务日期列不属于 IAM角色授权timestamp改造；只能更改依赖 IAM `BindingValidity`/user_roles/authority_bindings 的消费，不得把 People/Organization业务日历无差别改成UTC timestamp。
- 当前 Step10 service list/current-writable曾直接用UTC timestamp `now`，其短暂 company-date修复对当前用户需求不适用，且单独喂 UTC date 到相交 helper仍未定义日期区间合同。后续按UTC纯日期规范化后，应将 GET、PUT、planner、runtime、guard、snapshot等全部切到同一个日期级predicate。
- UI `UserRoleDrawer.vue` 当前显示“UTC instant”、使用`datetime-local`与sub-minute原样保留；必须转成date input/date-only格式，前端重叠规则按闭合API日期或对应exclusive UTC-bound一致判断；不依赖浏览器/服务器本地timezone。
- OpenAPI `iam.yaml`/`openapi.yaml` 和生成 `frontend/src/generated/api.ts` 目前没有Step10 routes；未来role-binding schema必须从 date-time 改为 date；字段含义须在Schema description明确为`[valid_from, valid_to)`：起始日有效、`valid_to`首日无效，空范围拒绝，NULL为无界。

## 3. 并发/写路径/SoD与合同风险

- 当前 `CatalogPublicationLock` 是共享cache lease，60s TTL无refresh；Fiber-local reentrancy不能证明跨Fiber上下文安全，MySQL锁并发尚未运行。
- 当前 `CommandRunner` 在幂等key查找前开启外层事务。MySQL默认REPEATABLE READ下，前置普通select可能固定snapshot；后续Role `FOR UPDATE`后的一般 assignment `exists()`仍可使用旧snapshot。Step9B expiry kind guard以及Step15 notice publish audience read都需要 MySQL current-read/isolation设计与两个connection证据。
- 角色写锁顺序需统一；当前用户assign writer User→UserRole→Role，role lifecycle guard Role→非锁UserRole。外部 mutex可以提供HTTP序列化，但CLI/内部writer及MySQL transaction snapshot仍需单独考虑。
- 旧route现状（Step10树）：POST/DELETE `/users/{id}/roles`仍活动；GET/POST `/users/{id}/bindings`仍活动；DELETE `/bindings/{id}`仍活动。批准计划要求旧 `/users/{id}/roles` 和直接 `/users/{id}/bindings` 写入口410；必须在role-bindings新route验证后同一批次退役并同步OpenAPI/action/generated。
- ADR-0016要求累积SoD风险在显式`acknowledge_sod_risk=true`后允许，并返回warnings、写`security.sod_risk_accepted`事件。Step10 service helper/测试只在dirty worktree，controller adapter和route/OpenAPI需一起核验。已看到一轮测试：直接 `/bindings/{id}` 删除仍200但测试期望410，且可导致role/user锁序冲突。
- Step9B独立存在：DRAFT激活、稀疏PATCH idempotency、角色expiry mutation保护已做部分review；仍有MySQL RR assignment查询race；跨Workflow/Engagement role reference writer与delete reader不共享role锁/FK；计划GET `/roles/{code}`缺失，OpenAPI sparse PATCH/activation summary和generated client仍陈旧。
- Step13仍用兼容GET `/roles/{code}/pages`；Step14调用`GET/PUT /users/{id}/role-bindings`但后端route未注册。Shared routes/OpenAPI/action manifests/generated TS要一位owner串行更新一次，绝不先部署孤立PUT。

## 4. 快照/迁移/Step12/Step16剩余风险

- 已合并`create_notice_audience_snapshots`迁移仅回填运行迁移当时status=PUBLISHED行，ROLE有效期过滤按`valid_from <= publish day 00:00`且`valid_to >= dayStart`，与后来半开日窗口/active user-role语义不一致。迁移前已ARCHIVED/RETRACTED rows可能没快照；准确发布时受众无法从当前成员回算。禁止编辑合并migration或回退live受众；继续标记historical snapshot/access accuracy **P2 / BLOCKED**，需可信历史来源或经批准的provenance/recovery流程。
- Step12 backend approved follow-up commit `739f6226`独立branch，已处理uncompiled RETIRED relation保留及existing SYSTEM_ADMIN additive page repair，不能假定已并入`v27-iam-remediation`。
- Step16是只读迁移盘点且--apply硬禁用；225 mappings REVIEW_REQUIRED/0 approved；真实备份源拷贝、R08 reconciliation、R09 restore、MySQL测试未跑。生产`iam:migrate-v27 --apply`明确不执行。
- 外围Broad suite当前有FAIL但无干净对照：DashboardPanels两个pending approvals数目，Reporting两个case，ManagementWorkspace四个403；相关单点公告/dashboard投影测试通过，不能称其pre-existing/unrelated。

## 5. 要求的验收边界

1. 用单一UTC日期规则表示输入/存储/输出/预置值；所有授权消费者在同一date matrix结果一致：开始日含、`valid_to`首个无效日期、相等端点拒绝、null无界。
2. Role/user binding/API/UI/OpenAPI都使用date-only；提供既有timestamp数据的确定迁移映射与不丢权限/不延权审核；有批准前不修改数据。
3. 空全量PUT不因current/history与planner/runtime不同口径造成早授/漏撤；SoD确认与最后超管保护在全量replace中保持。
4. 所有写path由owner端同一锁/事务与版本/idempotency策略保护；真实MySQL RR双连接验证读写先后和死锁/覆盖；缺MySQL环境标BLOCKED，不以SQLite代替。
5. Step9B/10/13/14 route/OpenAPI/action/generated移交与旧410同一批次，真实正负API证据完成后再开放。
6. Step15已发布/撤回/归档/恢复不重算snapshot；历史unknown数据fail-closed并披露可恢复性边界；MySQL audience read snapshot风险同样需验证。
7. Step12 follow-up `739f6226`需在shared integration中协调Review/Service同文件变更后合入；Step16 apply不做。
