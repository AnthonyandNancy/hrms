# V2.7 IAM 授权边界、并发与中文界面整改实施计划

> 已批准执行。实现提交 `42039b87f0b753e0d6aef76e8c1b96a9e7daf5e0`。本专项的结果与验证见下方 Execution Log。

**目标** 关闭 2026-12-04 10:50 会话提出的授权期限、R07 与 R11 证据、12/01 Task 7 并发验收、文档状态和五个界面场景。交付结果可定位到最终源码、实际运行和验收项。

**基线** `main@daf0e711c4cb63d1e4432956814b0df85f36bb7d`。10:50 截图来自 `ee5924b0`。两者之间已合入公告整改，公告写方对照当前实现重跑。本机 DSH 与导出 ZIP 的 10:50:02 用户消息为同一条，序号 27247。V2.6 中文规则与 V2.7 架构、验收条款见整改包、[UI 规范](../../05-ui-guidelines.md)、[ADR-0042](../../adr/0042-v27-iam-resource-catalog-and-role-governance.md)、[ADR-0043](../../adr/0043-v27-iam-binding-validity-utc-calendar-dates.md)和 [12/01 Task 7](2026-12-01-v27-remaining-iam-remediation-plan.md)。

**架构** 授权实例按 UTC 半开区间验证，允许提交的角色结构仍走现有授权上限。写入在所属服务的事务里锁定并重读决定提交结果的记录。目录发布由 IAM 自有稳定行串行化，目录身份来自现有注册表，界面优先读取数据库发布名称。测试清单、浏览器证据和文档状态随最终源码一起复核。

**技术栈** Laravel 13、PHP 8.4、MySQL 8.4、Vue 3、TypeScript、Element Plus、OpenAPI 3.1、PHPUnit、Vitest、Playwright。

## 1. 根因与方案选择

| 问题 | 必须成立的条件 | 源码上的原因 | 选定方案 |
| --- | --- | --- | --- |
| 授权时间 | 同一条当前有效授权同时覆盖目标能力、范围、字段和整个期限 | `AdminProtectionGuard::holderCoversValidity()` 把无结束日与无起始日的语义混在一起，判断无结束日时跳过起始日 | 保持单一 guard，区分无日期的角色结构校验和具备起始日的授权实例校验 |
| 并发提交 | 用来决定能否提交的读与写在同一事务内观察已提交的竞争结果 | `CommandRunner` 的幂等查询可在 RR 下建立快照，角色到期 PATCH 在获锁后仍用普通 `exists()`。目录同步先锁 revision 再锁角色，角色绑定及角色授权保存相反。缓存租约可能在提交前到期 | 统一确有交集的数据库锁序，锁后用 current read 验证。目录发布用稳定行覆盖首发与租约交接 |
| 中文显示 | 同一业务对象在列表、树和选择器有一致名称，运营编辑有明确优先级 | 已入库的占位名称不随注册默认值更新，部分 UI 从路由注册表取内部代码，用户列表和角色列表缺字段 | IAM 发布名称及编译默认值经原有 API 投影，三条前向迁移比对旧占位，前端翻译有限的状态和动作词汇 |
| 交付证据 | 每次通过都能对应特定写入口、失败原因、终态和源码 | 通用失败断言吞掉锁超时等无关失败，部分断言只数行，旧运行与新源码混用，继承计划有多个状态 | 观察真实等待和事务终态，独立清单验证测试身份，所有证据指向最终实现提交 |

**跨领域取舍。** PKI 的委托有效期要求子授权区间包含在父授权区间内，适合这里已有的起止日期和最小权限约束。数据库账务用事务和稳定的行锁协调账本写入，这里只为目录发布增加锁定行，既有角色锁继续保护角色及其引用。把租约延长或续租可以降低竞争概率，进程暂停或网络分区后仍需要数据库保护。本公司单库写路径选事务行锁，避免引入分布式 fencing token、所有写入点令牌传播和恢复协议。编译器符号表将稳定符号与人类可读描述分开，适合复用现有编译资源和数据库显示元数据。逐个组件硬编码名称可以快速覆盖截图，后续自定义改名及新页面会再次产生分歧。来自最终提交的独立用例清单和运行记录可复用可复现构建的溯源方式。

**二阶与三阶影响。**

- 授权实例变严格会让管理员遇到正常的拒绝。已有历史有效期保留，新保存和权限预览使用同一语义。真实正负测同时检查不会出现「预览能用、提交失败」或「角色已绑定、授权快照为空」。对薪酬、审批等依赖粒度权限的模块，回归重点是授权范围、档位和会话状态。
- 稳定行会增加少量目录写等待，但把发布竞争集中在 IAM 边界。保持查询不加事务锁，锁内做必要工作，避免全局 `SERIALIZABLE` 给导入、业务审批和后台工作带来无关竞争。锁超时提示刷新目录后重试，重试保留幂等与版本校验，回滚必须释放锁。
- Workflow 与 Notice 通过已有 role-reference contract 协调，分别由其模块读写引用与历史。若读取确有 RR 陈旧快照，锁定读取放在域内适配器，范围仅限法定阻删引用。保留公告历史收件快照、审批历史与角色审计引用，避免治理变更改写业务历史。
- 中文名称用于页面辨识，稳定代码用于查找、授权和审计。名称相似的角色仍可区分，运营改名能被选择器和列表消费。新能力随代码登记补中文显示名，减少之后每个页面都补词表的维护成本。清空或占位值的管理员显示为中文提示，技术栏仍能定位代码。
- 实现源码和证据提交分开。如果最终源码因公告或共用合约合并而变，先确定受影响闭环再重跑，避免「docs 更新触发把 MySQL 全算重审」或「新实现套用旧证据」。

## 2. 范围与全包验收边界

- 执行阶段遵循 `AGENTS.md` 1–22。只用合成账号与独立数据库，所有新 migration 匿名、前向，并且只写本模块所有的表。管理 actor、业务 subject、审批/薪资状态机、金额和历史按现行契约处理。
- 加法式显示字段沿用现有读能力。写方冲突延续已有版本与重试契约。现行路由、权限、对象范围和字段档位按 ADR-0042。先读 V2.6 UI 规范和 ADR-0041，再动四个界面的既有组件。
- 并行的后台验收审计处置首装审批、异动、公告等需求。两个工作范围共同触及用户角色绑定读写与治理显示，集成时以当前合同和已通过用例为准，消除重复迁移和字段冲突，再跑共享闭环。 [后台验收审计整改计划](2026-12-04-v27-acceptance-audit-remediation-implementation-plan.md)
- 整包生产验收由[发布清单](../../implementation/v27/release-checklist.md)管理。T20 的 21 模块联动、T21 的批准映射、备份恢复、旧库对账、目录及会话切换，T22 的 E01–E32 与完整 E31 仍按清单各自处置。当前生产 `NO-GO / BLOCKED`。本轮只在隔离库验证代码级 Task 7、R07、R11 和定向浏览器场景。生产应等所有上线条件具备后走既有审批与演练。
- 10:50 要求的定向浏览器是本轮通过条件。发布级完整 E31、全量 Playwright、`gate:all` 依规则 22 单独记实际状态。
- 工作树从复核后的主分支拉出。记录 HEAD 和跟踪文件状态。用各自 worktree 的 PHP 依赖，避免 junction 导致 Laravel 加载另一棵树的 migration。现有未跟踪文件按用户所有处理。

| 10:50 验收关切 | 任务与证据 |
| --- | --- |
| 开放结束授权起点、真实授权 null | Task 1 · API 响应、数据库行、审计与 GET 权限预览 |
| R07 精确失败与引用收敛 | Task 2 · 三类业务入口、CLI 两侧目标、角色实际锁等待 |
| 早期计划的 RR、到期、末位管理员、Fiber 与租约 | Tasks 3–4 · 真 MySQL 双连接、既有写入口保护及目录终态 |
| 五张界面截图的中文字段 | Tasks 5–6 · 权限合同、旧库占位修复、真实浏览器 |
| 证据来源与计划状态 | Task 7 · 最终实现提交、run ID、严格身份及文档链接 |
| V2.7 整包上线条件 | 发布清单 · 按资源与环境准备情况执行生产演练和签核 |

## 3. 实施任务

### Task 1 · 授权期限与 R11

**文件** `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`，`backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php`，`backend/tests/Feature/Authorization/V27AdminProtectionTest.php`，`backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`，`backend/tests/Integration/IAM/MySql84AuthorizationCeilingTest.php`（新增）。

- [ ] 看清所有 caller。检查角色结构新增、复制、授权保存，UTC 角色实例写入、角色分配预览、保留兼容写入口和已退役入口。结构的无日期检查仍限定在现行 role-grant 流程。实例的 `valid_from` 来自严格解析后的 `BindingDateRange`，同一边界用于预览和保存。
- [ ] 定向单测新增 start 早于、等于、晚于，target 有界／无界，holder 有界／无界，以及双 null 的结构语义。使用当前测试的时钟替身，使 holder 在测试日已经生效，同时由测试注入 UTC 时钟和有效日期。guard 层用真实无结束日 holder 做负测，检查 `REASON_ESCALATION` 和 403。用现有有界 wildcard 角色入口测试保护结构校验。
- [ ] 给 `holderCoversValidity()` 增加实际包含关系。已按 UTC 解析的起止时间直接比较，保持 `targetValidity()` 对非正区间的拒绝。

```php
if ($targetFrom === null && $targetTo === null) {
    // Structural role definition with no assignment window.
    return true;
}

return $targetFrom !== null
    && $targetFrom->greaterThanOrEqualTo($holder->valid_from)
    && ($holder->valid_to === null
        || ($targetTo !== null && $targetTo->lessThanOrEqualTo($holder->valid_to)));
```

- [ ] 复用 `test_role_binding_http_open_end_produces_live_null_grant()` 的真实登录、MFA、CSRF、PUT 和权限预览断言。两条 MySQL 测试分别执行提前起始日和相同起始日。提前日断言 403 与 `data.reason`，目标 `user_roles`、`authority_bindings`、`auth_version`、`row_version`、`audit_events` 及 `auth_events` 原值。审计按受影响 target、action 与 actor 定位，记录认证步骤已落下的基线。相同日要求 PUT 成功，当前角色绑定、当前版本投影及权限预览对应 grant 均为 SQL/JSON 的真实 null，检查 `source_role` 与 `source_binding_key`。其他 actor 或过往版本的行不可作为通过依据。
- [ ] 重跑三组定向套件与角色结构调用者覆盖。MySQL 回归放入 Task 7 清单，先验证修复前的起始日负测失败于原有放行。

### Task 2 · R07 真实入口观察与数据库终态

**文件** `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php`。复用 `backend/tests/Support/MySql84/service_writer_worker.php`、`RoleLockBarrier.php`、`RealEntrypointClient.php`。

- [ ] 保留六个 HTTP/Workflow/Notice 两种顺序及两个 CLI 并发身份。父进程确认 `data_lock_waits` 的 requester/blocker 映射，目标为 `roles.PRIMARY` 对应编码的 RECORD X-lock。观察到等待再释放，拒绝用 sleep 或任意异常代替。
- [ ] delete-first 要求 HTTP `ROLE_INACTIVE`，Workflow 和 Notice `ROLE_REFERENCE_INACTIVE`。在测试 fixture 的选定业务活动日期使用当前状态复核结果。deadlock、timeout、预认证失败或 schema 错误均 FAIL。
- [ ] 验证 owner 行及语义。HTTP 按目标用户、角色、当前版本和状态，Workflow 和 Notice 按唯一业务标记找到 owner 行，解析 `definition_json`、`audience_json` 检查确有目标角色。delete-first 要求不存在该业务行、引用和角色派生授权，并检查角色无复活。writer-first 要求角色仍存在，拒绝原因按现有规则为 `ROLE_IN_USE` 或 `ROLE_REFERENCED`，已提交的绑定和派生授权按稳定绑定键与当前授权版本关联，历史快照单独校验保留。
- [ ] CLI 两个测试按不同目标各自核对当前 `user_roles` 和对应当前 `ROLE` 授权，按命令回执断言成功或精确业务拒绝。两个有效目标各绑定一次，重复调用同一目标返回幂等成功且行数、快照、审计无新增。CLI 竞争测试使用现有目录角色和写法，删除测试仍使用可删除合成角色。该组合也覆盖「角色目录唯一行仍在但用户绑定漏写」。先确认 fixture 的 SYSTEM_ADMIN 角色在隔离库中的实测保护状态，以既有数据和命令回执为准，勿把它的测试设置当作生产角色治理规则。
- [ ] 若 HTTP 与公告当前源码给出不同终态，沿实际契约修正测试或最小写逻辑。所有真实入口继续使用拥有者的现有服务，测试中可做只读 owner 表断言。

### Task 3 · Task 7 角色写入与 RR 快照

**文件** `backend/app/Modules/IAM/Services/RoleAdminService.php`、`UserRoleBindingService.php`、`RoleAuthorizationService.php`、`AdminProtectionGuard.php`、`backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`、`RoleAdminController.php`。需要修复域读取时用 `backend/app/Modules/Workflow/Services/EloquentRoleReferenceReader.php`、`backend/app/Modules/Engagement/Services/EloquentRoleReferenceReader.php` 及各自 `Contracts/RoleReferenceReader.php`。测试新增 `backend/tests/Integration/IAM/MySql84IamMutationConcurrencyTest.php`，复用既有 worker 并允许其接收明确白名单的测试动作。

- [ ] 用 `backend/routes/api.php` 与 `docs/openapi/openapi.yaml` 对照现行写入表。测试 `GET /v1/roles/{id}` 的 200 与无权限拒绝，角色 sparse PATCH 的名称可省略，草稿经生命周期端点启用。对现行兼容入口调用一次确认复用同一服务或返回约定 410，尤其是 `/users/{id}/bindings` 和 `/bindings/{id}`。实际退役入口无需新增 handler。
- [ ] 用真实 RR 双连接。让 PATCH 事务走真实命令及幂等读取后停在角色锁前，同时另一连接持有角色锁并写入绑定。以 `performance_schema` 确认竞争，等待对方提交后让 PATCH 继续。预期 `ROLE_ASSIGNMENTS_BLOCK_EXPIRY_CHANGE`，角色到期日、版本与审计原值，绑定和授权依然有效。反序先提交到期日再发起起始日晚于到期点的绑定，预期 `ROLE_INACTIVE`，目标版本、审计和派生授权原值。
- [ ] `RoleAdminService::rename()` 的当前/计划中 holder 检查复用现有 UTC 条件，查询切换为锁定读取，类似 `orderBy('id')->lockForUpdate()->first(['id']) !== null`。检查 delete、disable 及 guard 里获锁后决定终态的读取，只有验证证明旧快照的谓词才作同类修正。域引用阻删如需 current read，以现有 role-reference contract 向 owner 请求并绑定同一事务，使用可确认精确记录的读取。全局 `CommandRunner`、`IdempotencyService` 和其他模块的事务隔离级别沿用现状。
- [ ] 形成并验证统一锁序。涉及当前 revision 的 IAM 写入先做 revision 持锁校验，再按角色码排序锁角色，再按用户 ID 排序锁用户、绑定及锚点。纯角色生命周期、CLI 和域引用写入从角色锁开始。同一事务开始写库之前，用请求、绑定索引和目标用户版本复核完整角色集合。若版本变化或发现未锁角色，回滚并返回既有冲突，严禁持有用户锁后补取角色锁。调整 `replace()`、`replaceMembers()` 和角色授权保存的 revision 获取位置。没有有效目录版本的旧入口延续自己的合约，不凭此启用已退役写法。
- [ ] 补两个实际替换与撤销顺序测试。通过 PUT /v1/users/{id}/role-bindings 和 POST /v1/roles/{id}/member-changes，使用同一版本预期对同一目标增删同一授权，先提交方得到完整新快照，后提交方冲突，重读后重试按意图提交且无重复审计或快照。现行角色成员更新和用户侧更新各代表一个入口。
- [ ] 补不同目标的最后管理员竞争。两位合成可恢复管理员，两个独立请求分别移除各自的当前超级管理员绑定。验证同一 `roles.SUPER_ADMIN` 串行化，只有一侧成功，另一侧返回 `REASON_LAST_SUPER_ADMIN` 对应契约，至少一人仍能实际登录和访问治理入口。另回归停用用户名义状态与有效授权同步，以及旧会话失效。
- [ ] 重跑 Task 2，两项验证同时覆盖。观察失败或请求提前结束均保留诊断和实际数据，无任意重试吞掉失败。

### Task 4 · 目录发布事务与租约

**文件** `backend/app/Modules/IAM/Services/CatalogPublicationLock.php`、`PageAdminService.php`、`PagePermissionService.php`、`PermissionAdminService.php`、`backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`、`backend/app/Shared/Architecture/ModuleBoundaryScanner.php`，新增 `backend/app/Modules/IAM/Models/IamCatalogPublicationGuard.php`、 `backend/database/migrations/2026_12_04_000500_create_iam_catalog_publication_guard.php`、`backend/tests/Integration/IAM/MySql84CatalogPublicationRaceTest.php` 和 `docs/adr/0045-iam-catalog-publication-transaction-lock.md`。增强 `backend/tests/Feature/IAM/V27CatalogSyncTest.php`，新增目录 worker `backend/tests/Support/MySql84/catalog_publication_worker.php`，角色并发仍由 Task 2/3 的 worker 执行。

- [ ] schema 仅创建 IAM 拥有的 `iam_catalog_publication_guard`，唯一行 `id=1` 在同一 migration 初始化。它不保存授权或目录内容。ADR 记录首次发布、锁序、回滚、缓存不可用、同执行嵌套与容量影响，计划确认后提交 Accepted 决策再实施。在 `ModuleBoundaryScanner` 的 IAM 表清单注册并通过 `arch:test`。模型明确 `$table` 和关闭 timestamps，只有迁移初始化记录，运行时只读取锁。
- [ ] 给 `CatalogPublicationLock` 添加 `lockRevisionWriter(): void`，必须在调用者已有的写事务内且同一 write PDO 上运行。该方法以 Eloquent 定位主键、`lockForUpdate()` 读取 guard，缺行或无事务报告目录写不可用。IAM 现有四个 revision 写入方在各自事务首个可变读取前调用。覆盖页面和关系编辑触及的所有 `appendRevision()` 分支及 CLI/Web 同步入口，dry run 保持无写。拿到 guard 再以 current read 校验当前目录版本并选取 revision。PagePermission 的页面锁也排在 guard 和 revision 后。读取历史最大 `version` 若可能已有 RR snapshot，改用同事务 `orderByDesc('version')->lockForUpdate()->value('version')`。同一事务内原子 supersede 与 insert，唯一 version 索引继续校验。
- [ ] 缓存租约仍用于快速冲突返回。保留同执行重入，验证异常或回滚清理 depth、旧 owner 释放不会释放新 owner 的 lease，不同 Fiber 不可复用重入资格。在 `run()` 进入新执行上下文前记录并检查当前 Laravel 写连接的活动执行者。若同进程另一 Fiber 仍占用同一个连接，返回既有 `CATALOG_PUBLICATION_BUSY`。租约场景在两个独立进程的应用启动后显式切换到同一个隔离 database cache store，复用现有 cache_locks，使用各自的自动提交缓存连接。runner 默认的 array cache 只用于无需跨进程共享租约的场景。先探测不同进程能看到同一 lease owner，再安排 guard 等待。同执行嵌套成功和异常后清理分别断言。目录写保证来自数据库事务，缓存到期后竞争请求也要等待 guard。沿用业务冲突响应，短超时后的用户操作是读新版本再重试。
- [ ] 四个 MySQL 场景。空目录以两步使用 `expected_catalog_version=0` 竞争首发，第一方产生唯一首版和一套页面，第二方拿到锁后因过期版本退出。已发布目录中第一出版者超过测试短租约仍持数据库锁，第二出版者获得 lease 后实际等待 guard，释放后按新 revision 判断。带旧版本的写入得到正确 409，刷新后重试一次成功。第一出版者回滚时第二出版者接手，revision、目录行和审计无残留。每场验证最多一个 `PUBLISHED`、最新版本符合实际成功提交、失败零副作用，在租约交接场景释放前加入一次依赖目录版本的角色写请求，验证其等待 revision 后按新目录冲突退出或有效提交，无锁序环。通过 barrier 和可查询的数据库等待判定，测试短租约只在隔离 runner 设置。
- [ ] 复跑目录同步、页面权限、角色授权和成员相关套件。目录冲突后检查界面沿用既有重载提示，权限范围、菜单显隐及动作状态按独立语义回归。

### Task 5 · 中文源数据、契约与四个入口

**后端文件** `RoleTemplateCatalog.php`、`CapabilityCatalog.php`、`RegisteredResourceCatalog.php`（均在 `backend/app/Modules/IAM/Authorization/`），`SyncCatalogCommand.php`、`PageAdminService.php`、`PermissionAdminService.php`、`RoleAdminService.php`、`UserAdminController.php`（上文路径），`backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php`，`docs/openapi/openapi.yaml`、相关字段在 `docs/openapi/iam.yaml` 已定义时一并同步，`frontend/src/generated/api.ts` 通过命令再生。

- [ ] 补全部现有 14 个角色模板的名称和用途，确认初始化实际发布的角色集合。使用稳定模板 code，不改默认授权。新 migration `backend/database/migrations/2026_12_04_000200_localize_v27_role_presets.php` 冻结当前英文名称、用途与中文配对。仅当两字段均逐字等于原默认才更新这对字段，逐字段比较用 PHP 严格字符串，并在短事务锁定目标记录后复核，避免 MySQL 非二进制排序规则误判改名。迁移保留原业务 `updated_at`，由列表投影补齐已有值。
- [ ] `RegisteredResourceCatalog::displayNameFor(string $pageCode): ?string` 提供编译默认。菜单页直接用中文 label。系统页为 登录、工作台、无权访问、页面不存在。详情页核对实际七个页面及父级，采用 员工档案详情、异动审批详情、合同台账详情、薪资批次详情、绩效周期详情、候选人详情、审批事项详情。以同一方法服务同步和新建。新增 `backend/database/migrations/2026_12_04_000300_localize_v27_detail_page_names.php`，固定这批旧 title-case 英文／代码占位和中文配对，保留所有运营编辑及页面状态、父级、详情依赖。
- [ ] 按已登记能力逐个审查短中文名与模块。保持常用业务名称明确，如 导入福利数据、读取公告、发布或撤回公告。优先使用定义已有的好文案，确有重复才抽取有限的模块、资源、动作字典。清单从 `CapabilityCatalog::all()` 枚举并检查真实定义覆盖，不硬编码当前能力数量作为通过条件。技术身份、API、风险、范围和档位不参与翻译。前向 migration `backend/database/migrations/2026_12_04_000400_localize_v27_capability_metadata.php` 使用经评审的静态代码与显示值快照，只处理已知默认占位。运营名称保留，模块中文默认只在名称占位且模块空缺时填入，已有运营模块保留。未声明中文业务描述时界面显示「暂无说明」，代码英文技术描述放现有技术区，使用中文提示避免描述看似已翻译。
- [ ] 迁移采用固定快照，普通部署的同步只补新资源默认。加 `RolePresetLocalizationTest.php`、`V27CapabilityMetadataLocalizationTest.php`（`backend/tests/Feature/IAM/`），加强 `V27CatalogSyncTest.php`、`V27PageAdminApiTest.php`、`V27PermissionAdminApiTest.php`、`V27RoleAdminApiTest.php`、`UserRoleAssignmentApiTest.php`、`backend/tests/Unit/Authorization/RoleTemplateCoverageTest.php`、`V27CapabilityCatalogTest.php`。用安装形状的数据分别跑空库和有旧英文占位的升级形状。断言 id、权限关系、状态、版本、业务时间、审计及历史完整，改过任一角色字段、改过页面名或能力名／模块的记录保留。MySQL 复核 Unicode、比较规则、重复运行与空值兼容，避免 SQLite 测试设定与真实列 nullability 相冲突。
- [ ] `GET /v1/roles` 复用列表投影返回 `updated_at`，UTC ISO 8601 或 null。 `GET /v1/users` 在当前授权版本的 `roles[]` 中返回 `role_name`，批量加载当前页角色而不逐用户查。补 OpenAPI 的 `UserSummary.roles` 等真实现行字段以及 `RoleDefinition.updated_at`。旧名缺失或历史角色已删时保留 code。日期 UI 按现有公司时区工具格式化，真实缺失显示「—」。
- [ ] 权限详情既有 `GET /v1/system/permissions/{code}` 接受可选 `include=page_options`，此时返回 `page_options: [{page_code, name_zh}]`，通过 IAM 中的已注册页面与已发布名称合并。只投影该旧选择器已能枚举的页面，沿用 `iam.permission.read` 并保留前端编译 route key 校验。已发布用 `IamPage.name_zh`，未发布用注册默认且保持不可执行时原有的禁用/跳转判定。页面管理的 `/v1/system/registered-resources` 仍由原读权限保护，同样可读中文字段。负测限定没有读权限返回拒绝，只有权限读的合法管理员能继续选择。页面管理若要扩充该响应，同步 OpenAPI 与生成类型。把名称映射复用至现有 `relatedPagesByCapability()` 与授权树实际读取处，避免 PHP/TS 各留一份详情页命名。

**前端文件** `frontend/src/modules/platform/pages/SystemUsersPage.vue`、`SystemRolesPage.vue`、`SystemPagesPage.vue`、`SystemPermissionsPage.vue`、`frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`、`RolePageTree.vue`、`UserRoleDrawer.vue`。测试补到 `frontend/tests/unit/systemUsersPage.spec.ts`、`systemRolesPage.spec.ts`、`systemPagesPage.spec.ts`、`systemPermissionsPage.spec.ts`、`v27RoleAuthorizationDrawer.spec.ts`。

- [ ] 用户列表、分配角色抽屉与权限预览优先消费角色名，代码在次级区分。角色列表翻译 kind/status，替换截图中的 `action policy` 和抽屉中的 `Step 9`，显示实际更新时间。未知状态用明确的中文状态，仍保留诊断。
- [ ] 页面列表用已发布目录名显示所属目录，权限树用相同显示名称和原父子依赖。权限列表、详情、模块筛选和动作显示使用有限词汇，至少断言 导入、审批、撤回。技术 code 保留于技术列，中文名缺失提供可识别的中文提示。
- [ ] 打开关联页面时按选定权限懒读已有详情，将页面投影与现有编译白名单求交。以状态加载避免连续选不同权限时旧响应覆盖新窗口。失败时给中文提示与重试，保持已关联排序和 capability 编码。选项以中文为主，稳定编码供搜索和辨识。验证已发布运营改名、未发布详情页与工作台的名称。
- [ ] `pnpm openapi:generate` 后跑合约校验与生成物检查。浏览器实跑之前先过受影响的 Vitest、typecheck、lint、HTTP build。生成资源身份与鉴权目录摘要如无必要不进入写路径更改。

### Task 6 · 隔离浏览器闭环

**文件** 新增 `frontend/tests/e2e/real/v27-iam-localization.spec.ts` 和仅测试使用的合成 fixture `backend/tests/Support/MySql84/iam_browser_fixture.php`，复用 `frontend/playwright.real.config.ts` 与 `frontend/tests/e2e/real/support/sessionApi.ts`。fixture 及其凭据按隔离运行边界生成，不收录会话文件或秘密。

- [ ] 在独立合成库验证已发布旧值升级。使用现有 migration 与发布命令。测试先用同一个应用版本构造旧英文占位、由管理员改名的角色、页面和能力，再执行三条显示迁移。fixture 走既有安装、用户和角色配置接口或测试 factory，测试管理员有真实授权与已注册 MFA，真实会话按配置登录，必要时按既有 MFA 协议完成挑战。本 spec 使用独立 BrowserContext 并显式使用空 storageState，执行真实 `/v1/auth/login`、MFA challenge 与 CSRF。每个账号登录一次并复用实测会话。凭据与 TOTP 种子在隔离进程环境传入，验收输出只保留脱敏证据。持久库和现有 dev server 均不得用作该测试目标，运行前确认 `HRMS_BACKEND_URL`、`HRMS_FRONTEND_URL`、端口和健康响应属于新进程。
- [ ] 以实际 HTTP 请求和渲染断言覆盖 10:50 的五张图。用户列表能找到超级管理员中文角色，角色列表的 kind、status、用途与更新时间真实，页面列表及目录名中文，权限列表显示福利与公告中文名、模块和动作，关联页弹窗显示 工作台、绩效周期详情、候选人详情并保留技术搜索。查看运行请求对应页面和数据库的名称，确认运营改名仍以新名展示。至少一个无治理读权限帐号访问实际 API 得拒绝。补角色授权树和界面重读再保存的烟测。
- [ ] 定向 browser spec 在 1440×900、1920×1080、1280×720 和 1024 宽跑真实 Playwright，覆盖五个截图场景、长名、弹窗无裁切、表格可以内部滚动且文档无横向溢出。记录主区域度量、截图、测试结果和后端身份，截图按实际 viewport 保存。只有这些定向场景结果列入本轮证据，完整 E31 的其余分支可能仍为 `NOT RUN`。
- [ ] 从 `frontend/` 运行 `pnpm exec playwright test -c playwright.real.config.ts --project=real-chromium --no-deps tests/e2e/real/v27-iam-localization.spec.ts`。要求真实后端请求、断言通过且无 skip。保存清理后的报告、截图和 API 证据到独立运行的证据目录。

### Task 7 · 最终源码验证与状态同步

**文件** `backend/tests/Support/MySql84/v27-iam-expected-tests.json`、`verify_junit.php`、`scripts/v27_mysql84_evidence.sh` 与相关 `scripts/tests/v27_mysql84_provenance_test.sh`。结果登记到 `docs/implementation/v27/implementation-result.md`、`release-checklist.md`、[12/02 follow-up](2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md)、[12/04 R07/R11 完成计划](2026-12-04-v27-r07-r11-completion-implementation-plan.md)、[12/01 Task 7](2026-12-01-v27-remaining-iam-remediation-plan.md)及本计划。

- [ ] 明确清单增量为 **24 个原有身份 + 11 个新增 = 35**。原身份名称与 dataset 全留。新增如下，三个类各用独立的显式方法名，测试 verifier 以独立清单比对完整身份。并发 worker 支持的入口保留显式有限集合。审核更新所有固定计数，自测继续拒绝等数替换、重名、遗漏、多余、跳过、失败、未知 suite 与不匹配的来源。首装和历史回归各保留在适用 runner 范围。

| 类 | 新增测试方法 |
| --- | --- |
| `MySql84AuthorizationCeilingTest` | `test_early_open_end_is_denied_without_writes`、`test_equal_start_materializes_null_in_live_preview` |
| `MySql84IamMutationConcurrencyTest` | `test_assignment_commit_after_patch_snapshot_blocks_expiry_update`、`test_expiry_commit_blocks_late_assignment`、`test_replace_then_stale_member_revoke_conflicts`、`test_member_revoke_then_stale_replace_conflicts`、`test_concurrent_removal_preserves_a_recoverable_super_admin` |
| `MySql84CatalogPublicationRaceTest` | `test_concurrent_first_publication`、`test_expired_lease_still_waits_on_publication_transaction`、`test_stale_publication_conflicts_and_fresh_retry_succeeds`、`test_rollback_releases_publication_guard` |

- [ ] 所有实现、测试和生成物完成后，在单一实现提交上跑 `bash scripts/v27_mysql84_evidence.sh --self-test` 和 `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`。要有 UTC/RR、实际 writer PDO、严格 35/35、无错误/跳过、角色等待与目录锁等待记录、最小 observer SELECT、清理 PASS、最终源码输入哈希及 run ID。跑同一实现提交的浏览器 spec，记录 API build、浏览器 build 和迁移版本及源码哈希。历史 run 附历史标签，新 run 证明当前源代码。
- [ ] 重跑受影响单元、功能、契约、PHP lint/静态检查、前端校验与真实闭环。分别记录实际退出码。目录发布从回滚后的新进程开始，浏览器和 MySQL 各用独立运行环境。PHPStan、UI 审计若有已有失败，记录主分支对照及新增诊断，仓级仍以实际 FAIL 状态登记。
- [ ] 在 12/02 follow-up 追加 PA-5/PA-6 和最终 R07/R11 结果，12/04 R07/R11 逐项回填 checklist，12/01 Task 7 按具体用例回填。实施结果与发布清单共用证据链接，说明专项 R07/R11 与生产 R01–R09 的不同编号口径。实现后的证据提交只附需要的已清洗工件和业务对账处置，生产状态继续 `NO-GO / BLOCKED`。若实现合并后出现影响测试范围的源码差异，补对应运行后才更新当前版本结论。

## 4. 验证清单

- [x] **授权期限与 R11** 提前日真实 403 且业务零写，同日起始日保留 null，结构校验、预览与实际入口一致。
- [x] **R07** 真实角色锁等待、三类写入口准确失败、owner 终态、CLI 两个用户及幂等、角色授权无孤儿。
- [x] **原 Task 7** 两种到期竞争，两种撤销竞争，最后管理员存活，首发、租约交接、回滚、冲突重试、Fiber 与现行兼容入口。
- [x] **中文元数据** 新装及升级形状，运营编辑保留，四入口五场景的真实浏览器，最小读取授权和编译白名单保留。
- [x] **当前源码证据** 实现提交、35 个身份、MySQL run ID、浏览器报告和状态文档一致。
- [x] **发布边界** 完整 E31、全量矩阵、旧库演练与生产切换的实际状态已登记。

从仓库根目录执行 `pnpm openapi:generate`、`pnpm openapi:check`、`pnpm actions:check`、`node deploy/scripts/openapi-lint.mjs`、`pnpm openapi:validate`、`pnpm typecheck`、`pnpm lint`、`pnpm copy:check`、`git diff --check`。前端 build 在 `frontend/` 以 `VITE_API_MODE=http pnpm build` 执行。后端命令在 `backend/` 下使用仓库 PHP，JUnit 路径为本计划每个任务列出的测试。

```bash
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml \
  tests/Unit/Authorization/AdminProtectionCoverageTest.php \
  tests/Feature/Authorization/V27AdminProtectionTest.php \
  tests/Feature/IAM
../.tools/php/php.exe vendor/bin/pint --test
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test
```

从 `frontend/` 执行 `pnpm run test:unit tests/unit/systemUsersPage.spec.ts tests/unit/systemRolesPage.spec.ts tests/unit/systemPagesPage.spec.ts tests/unit/systemPermissionsPage.spec.ts tests/unit/v27RoleAuthorizationDrawer.spec.ts`。MySQL 和浏览器运行命令见 Tasks 6–7。

## 5. Changed Files Tracking

按 `main@daf0e711` 至交付树的实际 Git diff 登记，共 99 个文件。

| File | Action | Change |
| --- | --- | --- |
| `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` | Modify | 补齐编译能力的中文名称与模块显示元数据。 |
| `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php` | Modify | 授权树使用已发布名称和编译默认名称。 |
| `backend/app/Modules/IAM/Authorization/RegisteredResourceCatalog.php` | Modify | 统一菜单、系统和详情页的编译默认名称。 |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php` | Modify | 提供 14 个角色模板的中文名和用途。 |
| `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` | Modify | 按固定行和 revision 顺序发布，使用共享的编译默认名称。 |
| `backend/app/Modules/IAM/Http/Controllers/PermissionAdminController.php` | Modify | 按需返回权限详情的关联页面选项。 |
| `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php` | Modify | HTTP 删除在命令快照建立前锁定角色。 |
| `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php` | Modify | 用户列表批量读取当前角色名，保持治理写锁顺序。 |
| `backend/app/Modules/IAM/Models/IamCatalogPublicationGuard.php` | Add | 映射 IAM 发布事务的固定锁定行。 |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | Modify | 校验完整授权期限，末位管理员保护在锁内读取当前记录。 |
| `backend/app/Modules/IAM/Services/CatalogPublicationLock.php` | Modify | 实现目录事务锁及共享连接的 Fiber 隔离。 |
| `backend/app/Modules/IAM/Services/PageAdminService.php` | Modify | 目录编辑串行发布，列表投影补齐目录名称。 |
| `backend/app/Modules/IAM/Services/PagePermissionService.php` | Modify | 目录关系修改按 revision 和角色顺序加锁。 |
| `backend/app/Modules/IAM/Services/PermissionAdminService.php` | Modify | 能力目录修改串行发布，按需投影关联页中文选项。 |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | 在锁内读取当前及未来角色绑定，阻断冲突到期。 |
| `backend/app/Modules/IAM/Services/RoleAuthorizationService.php` | Modify | 角色授权保存先锁目录 revision。 |
| `backend/app/Modules/IAM/Services/UserRoleBindingService.php` | Modify | 统一用户与成员批量变更的预锁定及快照校验。 |
| `backend/app/Shared/Architecture/ModuleBoundaryScanner.php` | Modify | 声明发布锁定行归 IAM 所有。 |
| `backend/database/migrations/2026_12_04_000200_localize_v27_role_presets.php` | Add | 升级角色的旧默认显示值，保留运营自定义。 |
| `backend/database/migrations/2026_12_04_000300_localize_v27_detail_page_names.php` | Add | 升级详情及系统页旧占位名。 |
| `backend/database/migrations/2026_12_04_000400_localize_v27_capability_metadata.php` | Add | 回填能力中文元数据，保留运营自定义。 |
| `backend/database/migrations/2026_12_04_000500_create_iam_catalog_publication_guard.php` | Add | 新增 IAM 发布锁表并初始化唯一固定行。 |
| `backend/tests/Feature/Authorization/V27AdminProtectionTest.php` | Modify | 验证有界结构授权和开放期限的实例授权边界。 |
| `backend/tests/Feature/IAM/EmployeeSelfServiceRetirementMigrationTest.php` | Modify | 按迁移当期 SQLite schema 验证历史迁移。 |
| `backend/tests/Feature/IAM/RolePresetLocalizationTest.php` | Add | 验证角色模板旧占位升级和运营字段保留。 |
| `backend/tests/Feature/IAM/UserRoleAssignmentApiTest.php` | Modify | 覆盖用户列表输出的当前角色名称。 |
| `backend/tests/Feature/IAM/V27CapabilityMetadataLocalizationTest.php` | Add | 覆盖能力显示迁移的匹配与保留规则。 |
| `backend/tests/Feature/IAM/V27CatalogSyncTest.php` | Modify | 覆盖目录中文默认、Fiber 重入和异常后的清理。 |
| `backend/tests/Feature/IAM/V27PageAdminApiTest.php` | Modify | 覆盖中文默认名、注册资源清单及父目录被筛除时的目录名。 |
| `backend/tests/Feature/IAM/V27PermissionAdminApiTest.php` | Modify | 验证关联页投影、运营改名和最小读取权限。 |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | 覆盖角色更新时间及 HTTP 删除的锁序。 |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Modify | 补授权期限失败的业务断言。 |
| `backend/tests/Integration/IAM/MySql84AuthorizationCeilingTest.php` | Add | 真实授权期限拒绝零写和 MySQL/预览的开放结束 null。 |
| `backend/tests/Integration/IAM/MySql84CatalogPublicationRaceTest.php` | Add | 真实首发、租约交接、版本重试和回滚等待，清理合成授权。 |
| `backend/tests/Integration/IAM/MySql84IamMutationConcurrencyTest.php` | Add | 真实到期、撤销、替换及末位管理员竞争。 |
| `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php` | Modify | 强化八条 R07 的真实入口、等待、精确拒绝与终态。 |
| `backend/tests/Support/MySql84/RealEntrypointClient.php` | Modify | 测试客户端支持真实 PUT、PATCH、DELETE 及明确错误回执。 |
| `backend/tests/Support/MySql84/catalog_publication_worker.php` | Add | 独立目录发布、回滚和缓存进程屏障。 |
| `backend/tests/Support/MySql84/iam_browser_fixture.php` | Add | 在隔离 MySQL 构造合成首装、旧占位与升级数据。 |
| `backend/tests/Support/MySql84/service_writer_worker.php` | Modify | 支持角色真实入口并发场景及测试屏障。 |
| `backend/tests/Support/MySql84/v27-iam-expected-tests.json` | Modify | 保存 35 个独立测试身份。 |
| `backend/tests/Support/MySql84/verify_junit.php` | Modify | 严格核对完整用例身份，验证多余身份被拒绝。 |
| `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php` | Modify | 覆盖开放结束、有界结束及无日期角色结构。 |
| `backend/tests/Unit/Authorization/RoleTemplateCoverageTest.php` | Modify | 核对 14 个模板提供中文显示且覆盖原有授权。 |
| `backend/tests/Unit/Authorization/V27CapabilityCatalogTest.php` | Modify | 按编译清单验证能力显示字段。 |
| `docs/adr/0045-iam-catalog-publication-transaction-lock.md` | Add | 记录固定行、事务锁序和接手行为的 Accepted ADR。 |
| `docs/implementation/v27/implementation-result.md` | Modify | 记录当前实现提交和同提交的 MySQL、浏览器与门禁结果。 |
| `docs/implementation/v27/release-checklist.md` | Modify | 更新专项验收证据和生产放行状态。 |
| `docs/openapi/iam.yaml` | Modify | 描述新增 IAM 中文显示投影。 |
| `docs/openapi/openapi.yaml` | Modify | 同步 IAM 显示字段、关联页选项与列表父目录名。 |
| `docs/superpowers/plans/2026-12-01-v27-remaining-iam-remediation-plan.md` | Modify | 按原 Task 7 逐项填写锁序、接口和真实库验收。 |
| `docs/superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md` | Modify | 回填 PA-5、PA-6 与 R07、R11 当前证据。 |
| `docs/superpowers/plans/2026-12-04-v27-iam-authorization-ceiling-r07-evidence-localization-implementation-plan.md` | Add | 记录执行范围、调整、实际验证与完整变更清单。 |
| `docs/superpowers/plans/2026-12-04-v27-r07-r11-completion-implementation-plan.md` | Modify | 逐项记录最新验证并保留旧运行对照。 |
| `evidence/v27-iam-browser/497d094292be5b54/browser-result.txt` | Add | 记录真实浏览器命令、版本、运行结果和清理状态。 |
| `evidence/v27-iam-browser/497d094292be5b54/fixture.json` | Add | 记录合成 MySQL 升级数据与迁移编号。 |
| `evidence/v27-iam-browser/497d094292be5b54/measurements-and-http.json` | Add | 记录界面尺寸、滚动及实际 HTTP 状态。 |
| `evidence/v27-iam-browser/497d094292be5b54/pages-1024x768.png` | Add | 1024×768 的页面列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/pages-1280x720.png` | Add | 1280×720 的页面列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/pages-1440x900.png` | Add | 1440×900 的页面列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/pages-1920x1080.png` | Add | 1920×1080 的页面列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/permissions-1024x768.png` | Add | 1024×768 的权限列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/permissions-1280x720.png` | Add | 1280×720 的权限列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/permissions-1440x900.png` | Add | 1440×900 的权限列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/permissions-1920x1080.png` | Add | 1920×1080 的权限列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/provenance.json` | Add | 记录浏览器代码、PHP、Vite 构建摘要和清理结果。 |
| `evidence/v27-iam-browser/497d094292be5b54/related-page-picker-1024x768.png` | Add | 1024×768 的关联页面选择器实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/related-page-picker-1280x720.png` | Add | 1280×720 的关联页面选择器实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/related-page-picker-1440x900.png` | Add | 1440×900 的关联页面选择器实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/related-page-picker-1920x1080.png` | Add | 1920×1080 的关联页面选择器实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/roles-1024x768.png` | Add | 1024×768 的角色列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/roles-1280x720.png` | Add | 1280×720 的角色列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/roles-1440x900.png` | Add | 1440×900 的角色列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/roles-1920x1080.png` | Add | 1920×1080 的角色列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/users-1024x768.png` | Add | 1024×768 的用户列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/users-1280x720.png` | Add | 1280×720 的用户列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/users-1440x900.png` | Add | 1440×900 的用户列表实跑截图。 |
| `evidence/v27-iam-browser/497d094292be5b54/users-1920x1080.png` | Add | 1920×1080 的用户列表实跑截图。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/acceptance-evidence.txt` | Add | 归档白名单等待计数和写连接、隔离及清理结论。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/git-provenance.txt` | Add | 记录 MySQL 起跑提交和干净工作树状态。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/mysql-preflight.txt` | Add | 记录数据库版本、会话时区和隔离级别。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/observer-preflight.txt` | Add | 记录测试账号三张 Performance Schema 表的 SELECT 探针。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/source-hashes.txt` | Add | 记录 MySQL runner 输入和镜像摘要。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/summary.txt` | Add | 记录 MySQL 判定、环境、JUnit 计数和清理结果。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/test-results.txt` | Add | 记录 35 个完整测试身份及结果。 |
| `evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/verification-gates.txt` | Add | 记录本轮门禁实际结果和主分支对照。 |
| `frontend/src/generated/api.ts` | Modify | 由 OpenAPI 重新生成 TypeScript 客户端类型。 |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Modify | 移除步骤编号的用户界面标签。 |
| `frontend/src/modules/platform/components/RolePageTree.vue` | Modify | 展示发布名称和详情依赖。 |
| `frontend/src/modules/platform/components/UserPermissionPreview.vue` | Modify | 展示授权来源角色名称及技术编码。 |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | 展示绑定详情和历史中的角色名称。 |
| `frontend/src/modules/platform/pages/SystemPagesPage.vue` | Modify | 展示独立于筛选结果的中文目录名称。 |
| `frontend/src/modules/platform/pages/SystemPermissionsPage.vue` | Modify | 翻译权限动作和模块，懒加载关联页面中文名称。 |
| `frontend/src/modules/platform/pages/SystemRolesPage.vue` | Modify | 显示中文类别、状态、用途与更新时间。 |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | 显示当前角色名并保留技术编码。 |
| `frontend/tests/e2e/real/v27-iam-localization.spec.ts` | Add | 验证四种尺寸、五个页面场景、登录 MFA 和授权保存。 |
| `frontend/tests/unit/systemPermissionsPage.spec.ts` | Modify | 验证关联页读取、中文筛选与发布显示名。 |
| `frontend/tests/unit/systemRolesPage.spec.ts` | Modify | 验证中文状态和角色更新时间。 |
| `scripts/v27_mysql84_evidence.sh` | Modify | 验证 35 个身份并输出脱敏的真实等待计数。 |

## 6. Execution Log

原评审基线为 `daf0e711`，定向 PHPUnit 58 项、371 个断言。以下结果对应实现提交 `42039b87`。

| Step | 结果 |
| --- | --- |
| 1 | 授权期限完整比较。R11 真实提前日拒绝并保持零写，同日起点 SQL 及 JSON 为 null。 |
| 2 | 八个 R07 实际角色锁等待，三类写入口两种顺序复核准确终态。CLI 两个用户和重复请求幂等通过。 |
| 3 | 到期、替换撤销及末位管理员五个真实竞争用例通过。复核现行角色详情、稀疏 PATCH、启用及已退役写入口。 |
| 4 | 首次发布、缓存租约后的数据库等待、冲突刷新重试和回滚共四项 MySQL 通过。SQLite 功能套件验证 Fiber 和同执行重入。 |
| 5 | IAM 角色、页面、权限和用户界面的中文显示及三条前向迁移通过，保留数据库运营改名。OpenAPI 与生成类型一致。 |
| 6 | 真实 Chromium 通过 1 项，四种尺寸与五个场景共 20 张截图。真实 MFA、无权请求 403、授权保存 200 后重读均通过。 |
| 7 | 35/35 个 MySQL 身份、557 个断言通过，零错误、失败和跳过。UTC/RR、实际写 PDO、8 次角色锁与 4 次目录锁等待、清理和干净起跑提交已登记。 |

- 受影响 PHPUnit 480 项、13,086 个断言，合同与预览另复验 13 项、145 个断言，Vitest 五组 68 项。OpenAPI、capability、architecture、前端 typecheck、lint 和 HTTP Build 通过。[门禁记录](../../../evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/verification-gates.txt)
- 仓级 Pint、PHPStan 和 UI primitives 为 FAIL。主分支对照分别复现 1 个格式文件、5 条静态检查诊断和 15 项 UI 诊断。
- [MySQL 运行 485d879a73be9604a60c0ebc](../../../evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/acceptance-evidence.txt) · [浏览器运行 497d094292be5b54](../../../evidence/v27-iam-browser/497d094292be5b54/browser-result.txt) · [实施结果](../../implementation/v27/implementation-result.md) · [发布清单](../../implementation/v27/release-checklist.md)
- 生产 **NO-GO / BLOCKED**。完整 E31、E01–E32、21 模块生产数据矩阵、全量 Playwright、`gate:all`、生产旧库演练与切换均 **NOT RUN**。

## 7. Plan Adjustment

- Task 7 补列 `backend/tests/Feature/IAM/EmployeeSelfServiceRetirementMigrationTest.php`。主分支对照复现三项失败。旧迁移测试先建立当前 schema，再调用 2026-11-29 的历史迁移，插入因后续新增的 `user_roles.binding_key` 非空列失败。让测试在隔离的 SQLite 历史 schema 执行原迁移，保留对角色、会话授权和历史的断言。

- Task 3 的 R07 删除侧改走真实 HTTP DELETE。MySQL 实跑复现了 Workflow 与 Notice 提交后，删除命令仍因幂等查询先建立快照而错误返回 200。删除入口先在同一外层事务锁住目标角色，再进入原命令和幂等流程，使已有域引用读取观察到竞争写入，避免锁定域表的扫描范围。8 个 R07 测试身份保留。

- Task 5 核实员工档案详情的注册码为 `employee-detail`。升级迁移使用注册表中的实际身份及旧值 `Employee Detail`。
- Task 5 补列 `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php` 与 `frontend/src/modules/platform/components/UserPermissionPreview.vue`。注册页面默认名称进入授权树既有投影，权限预览中每条授权的来源名称取自同一响应的角色列表。稳定编码继续显示。

- Task 5 补列 `UserRoleDrawer.vue`。绑定详情已经提供角色名称，抽屉使用该名称渲染现有与历史绑定。在已列出的系统用户页面测试中覆盖角色目录读取被拒绝时的展示。

- Task 4 增加测试专用 catalog_publication_worker.php。首发以 CLI 共享发布入口传入期望版本 0，已发布目录用真实 HTTP 验证冲突和刷新重试。目录预览核对目录、revision 和审计零写，保留 HTTP 按请求键记录预览响应的现行幂等行为。回滚场景使用真实页面服务写入目录、revision 和审计后回滚。角色写入口对旧目录版本沿用 STALE_CATALOG。

- Tasks 5–6 实跑发现过滤后的页面树没有父目录，页面列表退回显示目录编码。页面列表在筛选与分页前从既有目录投影取 `parent_name_zh`，同步 OpenAPI 和生成客户端。目录编码保留为提示，定向 API 回归覆盖父目录被筛选掉的场景。
- Task 7 合并 35 个 MySQL 用例后发现目录竞争留下两个测试授权，污染后续 DATE 清点和回填计数。目录测试在回收 worker 后删除本场景创建的合成授权，保留 DATE 的全表零写和精确计数断言。runner 仅输出固定锁等待标记的计数。

- 从此前的 `ee5924b0` 更新到 `daf0e711`，补回原 Task 7 要求和现行公告写入口复验。
- 采用 IAM 稳定锁定行、事务 current read 和统一锁序，增加前向 migration 与 ADR。
- 保留原 24 个身份并明确新增 11 个。R11、并发和浏览器证据随最终实现提交验收。
- 采用现有读接口的加法式字段为权限选择器提供中文名，保留原有可见性与授权前提。整包生产验收继续以发布清单为准。
