# V2.7 剩余整改需求拆解与复审结果

日期：2026-12-01 Asia/Singapore
基线：专属隔离 worktree `v27-iam-remediation`，HEAD `46dccb38318a237b8d810830d7fc874b69496f40`。
当前集成分支有未提交 Step15 代码、预先存在的计划修改和 Implementation Result；Step10/9B 各自 worktree 有未提交代码；Step12 backend follow-up 在隔离 worktree 已有 reviewed commit `739f6226`；Step14前端reviewed commits在其隔离 worktree，均未集成到当前分支。

## 一、用户明确的业务语义

1. `Clock::now()`来自部署服务器经NTP同步的系统时钟；用UTC表达绝对当前时刻，不采用公司profile timezone。
2. IAM用户角色绑定与普通角色有效期是日期，不需要权限精确到时分秒。采用 UTC日历日期：API为严格`YYYY-MM-DD`；日期范围半开`[valid_from, valid_to)`，`valid_from`当天包含、`valid_to`当天不包含（它是第一天无效）；相等端点为空范围并拒绝；null表示无截止。数据库临时timestamp及目标DATE shadow columns均须表达同一UTC半开日范围。
3. 员工身份：IAM角色授予以用户账号 `user_id` 为主体；账号关联任职记录用 `employment_user_links.employment_id`；员工编号仅用于查找/展示，不是授权主键。
4. 独立精确时长仍按服务器UTC instant：session idle/absolute、MFA challenge、token、审计记录等。
5. People/Organization/Payroll/Workflow等已定义的业务DATE列及People状态机保持自身DATE存储和端点算法，不通用迁改。明确的窄例外：当People employment/contract DATE被IAM用来判断当前账号员工关联、可否进入IAM role audience/assignee时，IAM资格查询的`as-of today`只从服务器Clock取UTC日期，不用CompanyBusinessDate或浏览器时区；这只决定传给People查询的as-of，不改变People算法。必须增加公司profile日与UTC日不同的跨午夜测试，同时验证People原生业务规则不变。显式报表`as_of`仍遵守其已有契约。
6. 不擅自实现future-valid_from时间触发器；原V2.7计划没有scheduler/materializer触发契约。保存未来日期不表示到生效日自动授权，除非另有批准设计及运维验证。

## 二、审计范围/发现

### A. IAM授权有效期一致性（P1，Step10新PUT必须保持未注册）

- 当前`BindingValidity`接受string timestamp和UTC日期，通过`valid_from < nextDayStart(day)`、`valid_to > dayStart(day)`按timestamp与日期窗口重叠；同一值若有时分秒、若由不同date来源调用，含义不同。
- Step10 dirty代码的list/current-writable曾使用`CompanyBusinessDate`，planner、`RequireCapability`、`CapabilityAuthorizer`、AdminProtectionGuard及其他调用者用服务器UTC date；会导致列表与实际权限、空PUT/replay不一致。
- 集中消费者至少包括`BindingValidity`自身与所有调用点；`RoleAuthorityPlanner`、`AuthorizationSnapshot`、`AuthorizationMaterializer`、`EloquentAuthorityBindingRepository`、`EloquentPrincipalAuthorityReader`、`PermissionProjection`、`CapabilityAuthorizer`、`RequireCapability`、`AdminProtectionGuard`、`AnchorCoverageService`、`MfaPolicy`、`AuthorizationPreviewController`、`UserAdminController`、`AuthorizationAdminController`、`AccessReviewController/Command`、`SyncCatalogCommand`、`BindRoleCommand`、`VerifySuperadminCommand`、`EloquentUserAudienceDirectory`、`IamAssigneeDirectory`、`PagePermissionService`、`PermissionAdminService`、角色服务及OpenAPI/前端date picker。
- IAM `user_roles.valid_from/to`、`authority_bindings.valid_from/to`、`roles.expires_at` 当前为MySQL TIMESTAMP。`user_roles.valid_to`现可空；`authority_bindings.valid_to`为NOT NULL。旧down迁移曾把UserRole NULL写成`2038-01-19 03:14:06`，但未记录逐行来源；planner也把开端映射为有限哨兵，AuthorityBinding、BindingGrant/cache/replay旧模型假定end非null。日期shadow列用nullable DATE解决新存储，不可把旧哨兵自动当NULL。
- 旧数据无法由当前迁移行推断原来意图是瞬时有效期还是现行日重叠语义。不得整表DATE截取、valid_to盲目加一天、将所有2038值置NULL；这可能扩大权限、缩短/丢失授权或造成唯一键冲突。新日期API规范只在forward-only迁移和逐行预检批准后接入。任何仍未映射/来源不明的行都阻止DATE NOT NULL、runtime cutover及新写route；本方案未设计隔离表，不能标记后跳过。
- `roles.expires_at`是role有效性上限，不可遗漏；按UTC half-open日期边界，`expires_at`对应日期为首个无效日，而非instant检查。缓存的AuthorityBinding运行时读取不能只等重建期间过滤role expiry。
- Step10原生用户bindings route当前未注册；任何时间逻辑半成品不得开放新PUT。

### B. Role生命周期、SoD、角色写入并发、合同（Step9B/10/13/14，P1/P2）

- Step9B branch `5fd31ba3`的DRAFT激活、稀疏PATCH、expiry mutation guard已在本地dirty修复，但独立review确认MySQL RR race仍P1/BLOCKED：`CommandRunner`外层事务先以普通SELECT读Idempotency，再获取Role lock，后续普通assignment exists可能读旧snapshot；MySQL双连接并发未执行。
- Step9B计划要求`GET /v1/roles/{code}`，当前route/spec/controller缺失；OpenAPI sparse PATCH仍要求name、activation摘要仅disabled、generated TS滞后。Step13 UI暂时仍读兼容`GET /roles/{code}/pages`且生命周期控件缺少端到端激活/空角色流程。
- Workflow/Engagement role-reference写入者不取IAM Role锁/FK；Role删除先查owner references后仍可能并发新增。高风险/HIGH/BLOCKED，需要owner写入协议或删除保留/墓碑设计及MySQL验证。
- Step10 dirty slice未注册新GET/PUT；SoD adapter和legacy写入现状必须复核。ADR-0016规定CUMULATIVE风险可以经`acknowledge_sod_risk:true`继续，但要求返回warnings并记`security.sod_risk_accepted`；全量替换不可漏掉此约束。旧`POST/DELETE /users/{id}/roles`、`GET/POST /users/{id}/bindings`、`DELETE /bindings/{id}`写端点目前仍存在/活动；新PUT与旧writer不得同发。
- `CatalogPublicationLock`当前HTTP wrappers覆盖的实际写路由有限；60s TTL无续租、Fiber-local reentrant lease、所有writer锁顺序、MySQL死锁尚未完全验证。不能宣称所有IAM写入安全。
- 重复parameter key必须得到422稳定错误且全事务无写，不应在数据库唯一约束处炸500。
- Step10需要角色members GET/member-changes、管理账号状态/会话/密码和preview等计划项审计；未完成保持BLOCKED，不可冒称route/view live。

### C. 公告快照、历史恢复、Step15并发（P2/历史BLOCKED）

- Step15 dirty slice按当前role/auth_version/role status/role expiry、binding state和有效日期筛IAM recipients；Notice普通内容读取仍需live target AND snapshot；workspace teasers是snapshot membership + 已有`ALL OR acknowledged`的有限元数据allowlist，不等于内容授权。
- publish/archive/restore目前在事务中锁notice row、重检状态、publish resolver在事务内；SQLite测试不能证明MySQL `FOR UPDATE`或RR新fresh audience snapshot。CommandRunner先普通读取Idempotency会在MySQL RR中建立snapshot，后续锁Notice虽然为当前读，RoleAudienceDirectory普通读可能仍读旧IAM成员。这是P2/BLOCKED，需要MySQL二连接和隔离级别测试。
- reads count对PUBLISHED/RETRACTED/all ARCHIVED用snapshot-only，未知legacy archived恢复后清除prior status至DRAFT的路径仍可回到live counts；用户访问仍fail closed，但历史manager统计可能变动。
- `2026_11_25`归档字段迁移早于`2026_11_27` snapshots迁移；snapshot迁移只回填迁移当时PUBLISHED，ROLE与ORG谓词边界、auth_version/role 状态过滤也不完整。历史归档/撤回的publication-time recipient不可从当前membership准确重建。禁止改已合并迁移和禁止live fallback；要安全恢复需可信历史数据或经批准的provenance/reconciliation，否则BLOCKED。
- retract/submit/decide/remind与archive/restore状态写路径需复查是否共用notice行锁/状态重检；不能只锁其中三条路径就宣称全生命周期MySQL安全。

### D. Step12/14/16当前状态

- Step12 backend follow-up commit `739f6226`位于`v27-step12-ui`隔离分支；已独立review通过，覆盖未编译RETIRED relation省略保留、严格unknown拒绝、SYSTEM_ADMIN addon repair及旧目录DRAFT安全发布顺序。精确vendor sibling+OS-temp harness测74/1884，目标源码/测试Reflection核验；Pint/PHPStan/PHP lint/capability/arch/diff通过。未合并。
- Step14 UI提交链`v27-step14-users-ui`最新`fa8633c0`已独立review通过：Strict DTO、version 0、FormDrawer cancel/submit locks、user unknown fields测试；4 suite64/64、shared UI52/52、typecheck/lint/build通过。HTTP/backend仍BLOCKED。未合并。
- Step16只有只读盘点，--apply硬禁用；225 mappings REVIEW_REQUIRED/0 approved；MySQL应用测试、源库副本、备份恢复、R08 reconciliation/R09 rollback、生产apply未做。

## 三步执行边界

1. 第一步需求拆解已在本文定义：服务器UTC同步时间；日期型IAM绑定和角色过期按UTC日历半开`[valid_from,valid_to)`解释，start含、valid_to首个无效日，同日为空并拒绝；UTC精确安全TTL保留instant；旧IAM值无证据不转换且阻止DATE NOT NULL/runtime cutover/新route（本设计没有quarantine store/第二evaluator）；所有consumers同一判定；目标为HR账号/任职ID而不是员工编号。
2. 第二步必须生成详细实施计划：先共享语义和无损/保守的迁移策略，再后端消费者及API/UI，最后shared route/OpenAPI/action/generated一次串行合并；分离MySQL锁/历史快照/未来自动激活等审批阻塞；每任务RED/GREEN与独立review。
3. 第三步按计划执行；只有计划签名、服务/存储/API/UI日期一致、SoD/last-admin和旧writer闭环、MySQL风险得到环境验证、历史数据无误判、route/OpenAPI/action/generated gates过后才开放新路由/合并main。无法安全迁移的旧行fail closed并保留人工审批状态，不得声称无损完成。
