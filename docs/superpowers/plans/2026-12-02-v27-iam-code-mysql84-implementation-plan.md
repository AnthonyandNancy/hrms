# V2.7 IAM 剩余代码修复与 MySQL 8.4 验收 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `v27-iam-remediation` 当前 HEAD 上完成已确认的 V2.7 IAM 代码修复，并在隔离、可丢弃的 Docker MySQL 8.4 环境验证日期 shadow 预检、日期边界及角色绑定/引用删除并发协议；不执行生产迁移或生产切换。

**Architecture:** 保留单一 IAM、单一 capability catalog、单一 permission evaluator 和现有 Laravel 模块边界。IAM 授权日期统一遵循 ADR-0043 的服务器 UTC 日历日；People/Engagement 自身业务日期和技术 TTL 保持各自契约。新增日期影子列只向前、nullable、未完成逐行审定之前不回填真实数据、不切换 runtime；所有可变角色引用 writer 与 IAM 删除方共享数据库 Role 行锁协议。前端只消费现有服务端目录、投影和菜单树，不引入客户端授权判断。

**Tech Stack:** PHP 8.4 / Laravel / PHPUnit / Docker Compose / MySQL 8.4 InnoDB / Vue 3 + TypeScript + Element Plus / Vitest / OpenAPI 3.1 / pnpm。

## Global Constraints

- 基线分支为 `v27-iam-remediation`，计划创建时 HEAD 为 `7509cf9769b2b430d69934a56f5819aeccc07ead`；不合并 `main`，不更换分支，不清理当前未跟踪的 `nul`。
- 只在本计划列出的范围内修改；新增路由、schema 或越界需求必须先做 Plan Adjustment 并获批准。
- 任何测试数据库必须由本计划创建为全新、唯一命名的 Docker Compose 项目；只允许销毁该测试项目自己创建的容器、网络和卷。不得连接、清空、迁移或删除 PHPStudy MySQL、既有 Compose 项目/卷、共享库或其他本地持久数据库。
- 禁止 `docker_up.sh --reset` 用于本计划测试；禁止对现有 `factoryhr_mysql-data` 或 `DB_DATABASE=factoryhr` 做 DROP、`migrate:fresh` 或 shadow 回填。
- Docker 测试实例必须记录 `SELECT VERSION()`、`@@session.time_zone`、`@@transaction_isolation`、数据库名和运行 ID；只有 MySQL 8.4 实际输出才能记作 MySQL 8.4 证据。
- ADR-0043 为授权日期权威契约：IAM binding 与临时 role expiry 均为严格 UTC 日期 `YYYY-MM-DD`、半开 `[valid_from, valid_to)`；null 表示无界；role expiry 日期为首个无效日。session/MFA/token 等技术 TTL 仍按精确 UTC instant。
- People/Organization/Payroll/Workflow/Engagement 的非 IAM 业务日期算法、显式报告 `as_of`、工资算法、审批状态机及员工 self-service 范围不变。
- 一个表只有一个 owner writer；不得从 IAM 直接写 Workflow、Engagement 或 Lifecycle 表。Owner 模块通过自己的 service/contract 写本模块数据，并遵循共享 Role 行锁协议。
- 不编辑已合并 migration；schema 变更必须新增匿名、forward-only migration。OpenAPI 3.1、routes、action manifest、生成客户端和负向测试同批一致。
- 每个代码包执行 TDD：先新增/调整失败测试并验证 RED，再实现最小变更，再验证 PASS。不得为通过测试削弱断言或修改 gap 计数伪造完成。
- 不运行 `pnpm gate:all`、E01–E32、21 模块真实数据矩阵、全量 Playwright 或生产 `iam:migrate-v27 --apply`。所有未执行项标记 `NOT RUN`；条件不具备项标记 `BLOCKED`。
- 本计划完成只表示代码层和专用 MySQL 8.4 合成数据验收完成，不构成生产迁移批准、真实源数据映射签字或生产 GO。

---

## 1. Goal

### 1.1 本次修改目标

1. **部署准入安全**：`deploy/scripts/docker_up.sh` 仅对经过识别的全新空数据库执行首次 `migrate` 与安装。发现已存在应用 schema/数据时，默认在任何迁移和安装写入之前拒绝自动升级，并输出受控升级指引。`--reset` 保持显式破坏性操作，不纳入本计划执行。
2. **IAM UTC 日期一致性**：按照 `docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md`，修复当前 employee linkage、Notice IAM audience/权限判定、role expiry、绑定删除/保护/预览等受影响调用链。逐项区分 IAM `utcToday` 与业务域 `businessDate`；不可全局替换 `CompanyBusinessDate`。
3. **安全 DATE shadow 路径**：新增 nullable DATE shadow 列和逐行只读预检/差异报告；在 MySQL 8.4 的合成源行上用同一映射及回填服务验证映射、shadow 写入、行数/日期集/唯一键碰撞对账。未有真实数据 owner 映射前不得对持久环境回填、收紧 NOT NULL 或切换 runtime。
4. **数据库并发协议**：修复 CLI 绑定绕过 Role 锁、Workflow template 和 Engagement notice 可变 role reference 创建绕过 Role 锁的问题；保留 HTTP assignment 已有锁协议并验证与 delete 的竞争结果。delete 成功时不应并发留下孤儿引用或绑定；未知/失效 Role 应使写方拒绝。
5. **前端 server-truth 消费**：动作矩阵使用服务端已加载目录并保留 `risk`；role authorization UI 支持已由后端验证的 `BINDING` mode/key；权限预览展示服务端逐 grant 来源；菜单 UI 保留服务端目录树名称/层级/顺序。不得改变服务端授权判定。
6. **定向验收与证据**：受影响后端、前端、OpenAPI/生成、lint/typecheck/build 检查真实运行；通过隔离 MySQL 8.4 对关键事务和日期边界运行独立连接验收，更新实施结果与证据状态。

### 1.2 不包含内容

- 不对 PHPStudy MySQL 8.0、任何已有本地/共享/生产数据库执行清理、DDL、DML、回填或测试；PHPStudy 8.0 不作为 MySQL 8.4 验收替代。
- 不执行真实历史数据 DATE shadow 回填、DATE NOT NULL 收紧、runtime 切换或数据恢复；只在全新 Docker 测试库上验证合成数据路径。
- 不解锁/实现可应用到生产的 `iam:migrate-v27 --apply`，不批准 `migration-map.csv` 中候选项，不映射真实 role/capability/reference/history。
- 不擅自改变公告快照收件人撤权/转岗后的访问策略；不将历史归档快照伪造成可信证据。角色停用对各类引用的行为只在已确认 disposition 范围内处理。
- 不增加租户/SaaS 控制面、员工自助、MFA 强制、第二套授权 evaluator、第二角色写路径或第二权限目录。
- 不重构不相关 IAM 或业务模块，不修改工资算法、审批/Workflow 状态机、People 自身业务日期计算、session/MFA/token TTL。
- 不以 SQLite、模拟锁、查询顺序、cache lease 或已有历史 PASS 声称 MySQL RR/行锁验收通过。
- 不跑 full `gate:all`、全量 E01–E32、21 模块真实数据矩阵、全量 Playwright 或生产 migration apply。

### 1.3 成功标准

- 全新 Docker MySQL 测试实例实际报告 MySQL `8.4.x`，数据库名带专用测试 run id，容器/卷与既有 Compose 项目完全隔离。
- 启动脚本测试证明：空新库可首次安装；已有应用表/迁移状态不完整时，在运行任何 `migrate --force` 或 `hrms:install` 前 fail-closed；正常首次安装仍可用。
- 对各 IAM 日期消费者，UTC 日 D 的 `valid_from` 起始日有效、`valid_to` 首日无效、同日起止拒绝、role expiry 首个无效日拒绝；公司本地业务日与 UTC 日相差一天时 IAM employment linkage 和 role audience 使用 UTC 日，而 People/Engagement 自身业务日期逻辑保持原样。
- API/OpenAPI 对 role expiry、binding dates 使用 `format: date` 和严格 date-only 输入输出，不接受含时刻/offset 字符串；session/MFA/token instant 字段仍为 `date-time`。
- 新 migration 仅新增 nullable DATE shadow 列；真实来源未知、null provenance 未证实、2038 sentinel 未审、日期 active-set 不一致或 normalized key collision 均阻断实际 backfill/切换；合成数据逐行 map/backfill/reconcile 有 MySQL 8.4 证据。
- CLI 与可变引用写方和 role delete 使用共同的数据库行锁/固定锁序，写入前在锁内确认角色状态；MySQL 8.4 双连接交错测试只允许：writer 先提交则 delete 见引用/绑定而拒绝；delete 先提交则 writer 重新读到角色不存在/不可引用而拒绝。不得产生孤儿引用或授权快照。
- UI 正确显示服务器动作/risk、scope BINDING 参数、逐 grant 来源和自定义菜单树；页面/menu 只影响显示，实际授权仍由后端独立判定。
- 受影响 PHPUnit/Vitest、OpenAPI/action/generated check、TypeScript、lint、build 结果附真实命令和输出；未运行/外部待批项目仍 `NOT RUN`/`BLOCKED`，生产决策仍 NO-GO。

### 1.4 并行性判断

可以有限并行，但只在隔离 worktree、无共享文件所有权时进行：

- **可并行包 A**：Docker MySQL 8.4 测试基础设施与 `docker_up.sh` 准入测试。
- **可并行包 B**：前端 action matrix、scope editor、permission preview、server menu tree 及对应 Vitest；后端已经输出 `risk`、`grants.source_role/source_binding_key` 与递归 server menu tree，前端只需消费现有契约。
- **需串行包 C**：日期运行时调用链与 DATE shadow 预检/迁移，和 role lock/reference writer 修复。两者均会改 `RoleAdminService`、`NoticeService`、`UserRoleBindingService` 等相交文件；必须先完成日期调用链，再处理竞争写路径，或明确每个文件的唯一 owner 后才可拆分。
- 集成/生成物/最终 MySQL 验收必须在可并行分支合并、Review 和完整工作树稳定后顺序执行。不得在同一工作树中多代理并发编辑 shared IAM/OpenAPI 文件。

---

## 2. Current Understanding

### 2.1 基线和证据边界

- Worktree：`.worktrees/v27-iam-remediation`；branch：`v27-iam-remediation`；HEAD：`7509cf9769b2b430d69934a56f5819aeccc07ead`。
- 进入需求拆解时工作树显示 `?? nul`；该文件不属于本工作，不清理。无其他源码变更。
- V2.7 管理界面、能力合同、用户/角色生命周期及既有 HTTP 绑定路径已落地；本计划针对后续复核出的剩余缺口，不重新实现旧 Step1–8。
- `docs/implementation/v27/implementation-result.md` 中的历史 Step scoped PASS 是历史证据；MySQL 8.4 并发、DATE shadow、真实源数据 reconciliation、生产 apply 和生产 GO 仍为 BLOCKED/NOT RUN。

### 2.2 当前数据流 / 调用链

- **HTTP IAM 角色绑定**：route → `UserRoleBindingService::replaceBindings()` → 事务锁 role rows → catalog revision → user → current binding rows → 锁内重读/validate → 写 `user_roles`/anchors → materialize/cache/session/audit。成员更新也已有 Role 行锁及版本复核。
- **角色删除**：`RoleAdminService::delete()` 事务内锁 `roles` 行，再调用 `RoleReferenceService::counts()` 读取 Workflow/Lifecycle/Engagement 引用，再检查并锁 `user_roles`，最后删除角色授权及 role row。只读 reference count 不是写方 handshake，无法独自阻止并发新 JSON 引用。
- **独立 CLI writer**：`BindRoleCommand` 的 already-bound 检查在事务外，事务内只锁 User，再 `firstOrCreate` `user_roles` 与 `authority_bindings`；当前没有 Role lock/recheck。
- **Workflow 引用 writer**：`TemplateService::create()` 先在事务外验证 definition，再在事务内 `firstOrCreate(workflow_templates)`，没有锁引用的 IAM Role 或锁内验证；Workflow role reader 从 `definition_json` 读取 role assignee。
- **Engagement 引用 writer**：`NoticeService::create()` 先 resolve audience 并 `canManageAudience()`，再写 notice/audience JSON 与 recipient snapshot；调用事务由 Notice controller/CommandRunner 包裹，但没有与 IAM 删除共用 Role 行锁；role reference reader 从 `audience_json.role_codes` 读取。现有冻结收件人和 live-match policy 语义不在本计划变更范围。
- **IAM 日期**：`BindingValidity` 当前通过时间戳与 UTC 日窗口 overlap 判断 binding；多个消费者仍以精确 instant 或 `CompanyBusinessDate` 判断 role/binding。`PrincipalResolver` 用 CompanyBusinessDate 查 People employment linkage；Notice 受众组合了 People/Engagement 业务日和 IAM role 资格日，需分开传值，不能全局替换。
- **旧时间数据**：`LegacyBindingDateMapper` 已有逐行映射、active UTC-day set 比对和 REVIEW_REQUIRED 原因；`V27IamMigrationPlanner` 是 read-only 且 apply fail-closed。它不是 DATE shadow 表/回填执行器，也不证明完整 source data/freeze/backup/recovery。
- **前端**：`RoleAuthorizationDrawer.vue` 请求 capability rows 但映射时丢弃 `risk`，`RoleActionMatrix` 使用本地 `actionsForPage()`；`RoleScopeEditor.vue` 的 BINDING anchor mode/key 为只读；`UserPermissionPreview.vue` 当前 DTO 未消费已有 `grants.source_role/source_binding_key`；`navigation.ts` 再按前端静态 group 重分组 server menu，`AppShell.vue` 只递归/渲染一层。
- **部署**：`docker_up.sh` 先启动服务，再对任何已有卷执行 `migrate --force`，默认运行 `hrms:install`；README 明确重跑 install 不是升级修复程序，V2.7 存量 upgrade 不应成为自动 install side effect。

### 2.3 已确认的直接影响范围

- 部署：`deploy/scripts/docker_up.sh`、README 部署说明、脚本级隔离测试。
- 日期和 shadow：`docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md`、`docs/implementation/v27/utc-iam-consumer-inventory.md` 所列 IAM 日期读/写/序列化消费者；新增 nullable shadow migration 和安全的预检/回填服务；OpenAPI date schemas 与生成客户端。
- 并发：`BindRoleCommand`、`RoleAdminService` 删除/停用处置、Workflow `TemplateService` 及其 writer、Engagement `NoticeService` 及 role audience writer、reference reader 若 disposition 需要调整。
- 前端：`RoleAuthorizationDrawer.vue`、`RoleActionMatrix.vue`、`RoleScopeEditor.vue`、`UserPermissionPreview.vue`、`frontend/src/router/navigation.ts`、`frontend/src/layouts/AppShell.vue`。
- 测试证据：现有 `V27RoleAdminApiTest.php`、`V27UserRoleBindingApiTest.php`、`BindRoleCommandTest.php`、`V27IamMigrationTest.php`、`V27RoleAudienceTest.php`、`RoleAuthorizationConcurrencyTest.php`、前端相关 Vitest，以及新增 MySQL 8.4 integration harness。

### 2.4 本计划关键行为决策

- 部署探测遇到任一应用表、已存在 migration history、schema 不完整/不一致或无法判断库身份时一律当作存量/未知库，自动路径不得执行迁移或安装。初次迁移/安装仅用于空的新库；受控存量升级必须由独立审批流程完成。
- 日期 shadow migration 只添加 nullable 列。迁移 `up()` 不从不明源数据推断、不写任何 shadow 值。预检和映射回填逻辑单独提供可测试服务；合成 rehearsal 显式构造已批准 fixture mapping。生产 apply 仍不可用。
- 角色引用规则：所有新写入/更改可变引用的 owner service，先规范化并按字典序锁 Role rows，锁内检查角色存在/允许引用，然后提交领域表写入；delete 锁相同 Role 行后重读引用。不得在 IAM 中直接写 owner 表。停用策略按已确认类型保留现状；无明确 owner disposition 的历史/静态引用继续阻止 delete 或保持 `REVIEW_REQUIRED`，不得擅自重分类。
- 并行只用于不同 worktree 中的独立 Docker/部署和前端消费包；日期与并发后端包顺序实现，最后集成验证。

---

## 3. Implementation Steps

### Step 1 — 建立隔离 MySQL 8.4 验收底座

#### Target

- 新增 `deploy/compose/mysql84-test.compose.yml`：只含 MySQL 8.4 与 integration-test runner；唯一运行 ID 的 Compose project；测试库名称为专用 `v27_iam_mysql84_test_<run-id>`；禁止连接默认 `factoryhr`。
- 新增 `deploy/docker/php-test.Dockerfile`：PHP 8.4 CLI、Composer dev dependencies、`pdo_mysql`/`pdo_sqlite`/`pcntl` 等测试扩展，按 `backend/composer.lock` 安装。
- 新增 `backend/phpunit.mysql.xml`，为 MySQL runner 指定专用 DB connection；SQLite 默认 `phpunit.xml` 保持原样。
- 新增 `scripts/v27_mysql84_evidence.sh` 和 integration test bootstrap，启动前检查唯一 project/database，不复用未知容器/卷；记录 MySQL version/session time zone/isolation；结束时只清理由该 run-id 创建且经 Docker labels 验证的对象，证据输出留在 `evidence/v27-iam-mysql84/`。

#### Current Behavior

- Compose 生产/reference 栈已有 `mysql:8.4` 服务和持久 `mysql-data` named volume；复用该栈会碰到 `factoryhr` 数据库和持久卷，不符合本次隔离测试授权边界。
- PHPUnit 默认 `:memory:` SQLite。仓库中无专用 MySQL 8.4 runner 或双连接集成 suite。

#### Change

- 新建独立测试 Compose 文件，不 include `deploy/compose/docker-compose.yml`，不声明或挂载 `mysql-data`、`app-storage` 等业务卷。
- 每次运行使用不可预测 run id 形成 Compose project、test DB、证据目录；若目标 project/volume 已存在或无法确认归属，脚本 fail-closed，不复用、不自动删除。
- Runner 启动时先 `SELECT VERSION(), DATABASE(), @@session.time_zone, @@transaction_isolation`，版本必须为 8.4.x、DB 名必须带 run-id、time zone 固定 UTC、隔离级别必须记录；随后运行 migrations 和 integration suites。
- cleanup 仅在成功校验 Docker project labels 与资源名都包含本次 run-id 后执行 `compose down -v`；不能通过通用名称/计算出的不明 volume 名执行删除。

#### Reason

MySQL REPEATABLE READ、InnoDB 行锁和两个连接的竞争结果不能由 SQLite、query-order unit test 或共享 Compose 数据库证明。

#### Risk

- Composer/测试扩展与项目当前依赖不兼容；应先在 runner build 阶段显式失败。
- Docker Desktop Windows 挂载路径、网络和权限可能影响 runner；使用容器内部 source copy 或只挂载只读源代码与独立输出目录，避免污染主 worktree。
- cleanup 误删其他项目卷是高风险；没有 run-id/labels 完整匹配必须停止清理。

#### Verification

- `docker compose -p <run-id> -f deploy/compose/mysql84-test.compose.yml config --quiet` 成功；容器内输出实际 `8.4.x`、database 带 run-id、UTC session time_zone、REPEATABLE-READ。
- 故意提供已存在 project 名时脚本拒绝运行，且未 stop/remove 任何容器/卷。
- 用一个只读 schema smoke query 证明测试库初始为空；检查没有连接 `factoryhr`、PHPStudy 或其他 Compose project。
- 该底座准备在独立 worktree 与 Step 2/5 并行；合并后再跑全部 integration suite。

### Step 2 — 部署脚本阻止未批准的存量自动升级

#### Target

- Modify `deploy/scripts/docker_up.sh`：DB preflight、fresh install 分流、现存/未知库 fail-closed。
- Add `deploy/scripts/lib/database_gate.sh`（若既有 helper 没有同责实现）。
- Add `deploy/scripts/tests/docker_up_guard_test.sh`，以 fake `docker` executable 测 startup 命令序列。
- Modify `README.md:197–210` 部署与升级说明；更新 reference stack 操作要求。

#### Current Behavior

- `docker_up.sh:39–40` 先启动 stack；`:62–63` 对任何连接的 DB 无条件 `migrate --force`；随后默认调用 `hrms:install`。脚本没有识别空库、存量库、部分迁移库或未知状态。
- `--reset` 有 DROP DATABASE 行为；本计划不得执行它。

#### Change

1. 服务启动后、第一次 schema mutation 前调用只读 preflight。只有不存在任何应用表、无 migration history 且连接身份/数据库名符合明确的新库条件时，返回 `FRESH_EMPTY`。
2. 有应用表、migration 表、部分 schema、无法读取状态、数据库名为空/默认不符合安全规则、preflight 超时或结果未知时，输出明确原因并退出；在输出命令日志中不得出现 `migrate --force` 或 `hrms:install`。
3. 只对 `FRESH_EMPTY` 执行首次 `migrate --force` 和一次 install/seed。已有数据库改由单独批准流程处理；该脚本不声称支持 v2.7 upgrade。
4. `--reset` 仍需显式参数；本次测试与 smoke path 不调用它。README 写明其破坏性、库范围和不可用于存量 upgrade。
5. shell guard 使用无真实 Docker/DB 的 fake executable 验证执行顺序和调用参数；必要时调整 `docker_up.sh` 以支持 preflight helper 注入，不能增加隐藏绕过参数。

#### Reason

避免正常部署路径在 fail-closed 的 `iam:migrate-v27` 之外执行未批准的 capability bridge/retirement migration 或重复安装。

#### Risk

- 首装数据库若由 DBA 预建 migration 表但仍无业务数据，应保守拒绝；只能由明确 fresh-install 操作清晰地重新建专用新库，不应通过启发式识别为安全。
- compose startup/build 自身可启动服务，但拒绝路径不得执行 DB 写入。
- `--demo` 与正常 fresh-install 共用首次门槛，两个模式都必须覆盖。

#### Verification

- `bash deploy/scripts/tests/docker_up_guard_test.sh`：fresh empty 场景先 preflight 后 migrate/install；existing、partially migrated、query error/unknown 场景均 fail，记录中没有 migrate/install；`--reset` 未调用场景无 DROP。
- `bash -n deploy/scripts/docker_up.sh deploy/scripts/lib/database_gate.sh` 和 ShellCheck（若项目工具可用）。
- Docker 8.4 测试库只执行该 script 的 preflight-only 逻辑，证明空 schema 与 seeded/migrated schema 分流，不运行完整 install/业务 seed。

### Step 3 — 统一 IAM UTC date contract 和运行时消费者

#### Target

按 `docs/implementation/v27/utc-iam-consumer-inventory.md` 建立逐项覆盖表，优先修改：

- `backend/app/Shared/Authorization/BindingValidity.php`
- `backend/app/Shared/Authorization/RoleAuthorityPlanner.php`
- `backend/app/Shared/Authorization/AuthorizationSnapshot.php`
- `backend/app/Modules/IAM/Auth/PrincipalResolver.php`
- `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`（仅 as-of 来源，不改 anchor/permission algorithm）
- `backend/app/Modules/IAM/Authorization/PermissionProjection.php`
- `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php`
- `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`
- `backend/app/Modules/IAM/Services/AnchorCoverageService.php`
- `backend/app/Modules/IAM/Services/EloquentUserAudienceDirectory.php`
- `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php`
- `backend/app/Modules/IAM/Services/UserRoleBindingService.php`
- `backend/app/Modules/IAM/Services/RoleAdminService.php`
- `backend/app/Modules/IAM/Services/PagePermissionService.php`
- `backend/app/Modules/IAM/Services/PermissionAdminService.php`
- `backend/app/Modules/IAM/Services/ImportAuthorizationAdapter.php`（先确认显式 businessDate 的合同，再决定是否修改；不可盲目替换）
- `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php`
- `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php`
- `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`
- `backend/app/Modules/IAM/Http/Controllers/MeController.php`
- `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php`
- `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php`
- `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php`
- `backend/app/Modules/IAM/Console/Commands/VerifySuperadminCommand.php`
- `backend/app/Modules/Engagement/Services/NoticeAudienceService.php`
- `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`
- `backend/app/Modules/Engagement/Services/NoticeService.php`
- `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`（只区分 IAM date 与 Notice/People business date，避免改业务日行为）
- Affected tests: `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`, `V27RoleAdminApiTest.php`, `V27PermissionProjectionTest.php`, `V27PagePermissionApiTest.php`, `V27UserAdminApiTest.php`, `backend/tests/Feature/IAM/BindRoleCommandTest.php`, `backend/tests/Feature/Engagement/V27RoleAudienceTest.php`, `NoticeGovernanceTest.php`, `backend/tests/Unit/Authorization/RoleAuthorityPlannerTest.php`（若存在对应测试，先按实际目录核实）。

#### Current Behavior

- BindingValidity 使用 timestamp 与 UTC day window overlap；`RoleAuthorityPlanner` 的 binding 是 UTC 日判断，但 `roles.expires_at` 仍精确 `$now`。
- RoleAdmin expiry-change guard 使用 `CompanyBusinessDate`，删除 holder predicate 用精确 `$now`；其他 impact/list/preview/CLI raw readers 也有精确 timestamp 比较。
- PrincipalResolver 使用 CompanyBusinessDate 确定 principal employment ID；Notice audience 单一 `businessDate` 参数同时控制 People/Engagement 业务日、IAM role eligibility 与 IAM authorizer。
- IAM `expires_at` HTTP validator 仍用通用 `date`，角色序列化仍可能输出 ISO timestamp；部分旧 UserAdmin assignment path 直接 parse/clip role expiry as instant。
- AuthorizationSnapshot/RoleAuthorityPlanner 有有限 2038 sentinel 兼容逻辑；未审定真实来源前不得删除或把 sentinel 自动改 null。

#### Change

1. 为每个 inventory consumer 分类为 IAM 授权 UTC date、领域业务 date、或技术 instant；只把第一类统一到显式 `Clock::now()->utc()->toDateString()`。保持 session、MFA、break-glass expiry、token/audit TTL 精确 instant。
2. 统一 `BindingValidity` 日谓词的参数命名/边界语义，并复用单一 helper/共享 predicate；binding、temporary role expiry、last-admin/SoD、impact、list、CLI、projection/replay/materialize/preview 使用同一个 UTC date 语义。
3. `PrincipalResolver` 的 employment-link qualification 传 Clock UTC date。Notice 链路将 `businessDate` 与 `iamAuthorizationDate` 分开：Organization/People/Engagement 自身业务 DATE 仍用原 business date；role binding eligibility 与 IAM `Authorizer` 传 UTC date。不得在 Notice controller 对 `business_date` 改合同，除非 OpenAPI 证明它本来是 IAM 授权日期。
4. 角色 expiry、user binding、direct authorization binding 输入只接收 `YYYY-MM-DD`；reject RFC3339、时区 offset、非法日及同日空范围。旧时间戳 storage 仍写 canonical UTC midnight（expiry date 与 binding end 依 half-open 语义）。API serializer 输出 date-only；OpenAPI 相应字段改 `format: date`，TTL 字段保留 `date-time`。
5. Role expiry 判断全部按 `expires_at_date <= utcToday` 为 expired；夹断 binding end 到 role expiry 首个无效日。处理列表、candidate validation、future assignment、expiry-change guards 和 assignment preview 保持同语义。
6. 删除和引用/持有人检查的有效性 predicate 纳入 UTC 半开日期，且区分“现行或未来 assignment 阻止删除”的既有业务规则，不用精确 `$now` 代替 date window。
7. 遇到 ADR inventory 之外或无法判断日期含义的消费者时暂停，新增 Plan Adjustment；不为方便而全局替换 `CompanyBusinessDate`。

#### Reason

避免 login/principal、route authorizer、UI listing、role assignment、notice audience、planner、snapshot replay、last-superadmin guard 对同一用户和授权产生不同当日结果。

#### Risk

- 把业务日和 IAM 日混成一个参数会改变公告受众/People/Organization 业务语义；接口内部应清楚命名两类日期。
- `expires_at` 当前 timestamp 模型对非午夜 legacy rows 的日期解释受 ADR preflight 限制；runtime semantic 修复不能伪装成 shadow cutover 完成。
- 2038 sentinel 的未知 provenance 不可自动转换为无界 null；保留为 REVIEW_REQUIRED / cutover blocker。
- 调整 PHPDoc/DTO/API date formats 可能影响生成客户端和现有前端日期组件，必须同批更新。

#### Verification

先写固定 Clock 测试并验证 RED，再实现并跑：

```bash
.tools/php/php.exe -d memory_limit=1G backend/vendor/bin/phpunit -c backend/phpunit.xml \
  backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php \
  backend/tests/Feature/IAM/V27RoleAdminApiTest.php \
  backend/tests/Feature/IAM/V27PermissionProjectionTest.php \
  backend/tests/Feature/IAM/V27PagePermissionApiTest.php \
  backend/tests/Feature/IAM/V27UserAdminApiTest.php \
  backend/tests/Feature/IAM/BindRoleCommandTest.php \
  backend/tests/Feature/Engagement/V27RoleAudienceTest.php \
  backend/tests/Feature/Engagement/NoticeGovernanceTest.php
```

覆盖 UTC midnight D±、start-inclusive/end-exclusive、role expiry D 首个无效日、非法日期/带 offset/含时分秒/同日区间、未来有效 binding、列表/preview/runtime projection parity、last-superadmin 保护和 Notice role audience。固定 Clock 为 UTC D、CompanyBusinessDate 为 D-1 或 D+1，验证 IAM employment linkage / role audience 用 D，而 People/Engagement 的自身 DATE 算法仍用显式 business date。实际文件不存在或 test class 名变化须先核对，不得用 `--filter` 静默跳过目标。

### Step 4 — 添加 nullable DATE shadow 与可审计预检/合成回填

#### Target

- Add `backend/database/migrations/2026_12_02_000300_add_v27_iam_date_shadow_columns.php`（anonymous forward-only migration）。
- Add `backend/app/Shared/Authorization/IamDateShadowPreflight.php`、`IamDateShadowBackfill.php`、result/manifest DTO（按现有 Authorization 日期类型风格定名；必须职责单一）。
- Add `backend/app/Modules/IAM/Console/Commands/PreflightV27IamDatesCommand.php`，只读、输出逐表分类聚合和 blocker，不包含明文个人数据。
- Extend `backend/tests/Unit/Authorization/LegacyBindingDateMapperTest.php`、`BindingDateRangeTest.php`、`backend/tests/Feature/IAM/V27IamSchemaTest.php`、`V27IamMigrationTest.php`；新增 `backend/tests/Integration/IAM/MySql84DateShadowTest.php`。
- Modify `docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md` only if the approved design needs clarifying, with no semantic change; update `docs/implementation/v27/utc-iam-consumer-inventory.md`, `implementation-result.md`, `release-checklist.md` after actual evidence.

#### Current Behavior

- IAM source fields `user_roles.valid_from/valid_to`, `authority_bindings.valid_from/valid_to`, `roles.expires_at` 当前为 timestamps；没有 DATE shadow columns。
- `LegacyBindingDateMapper` 可以对独立 row 判断 candidate mapping，并比较 active UTC-day set；当前没有把它完整接入 shadow schema、source inventory、collision report/backfill lifecycle。
- `V27IamMigrationPlanner` 明确只读，`mutation_enabled=false`；真实 role/capability map 不存在且 `--apply` 故意拒绝。

#### Change

1. Migration 仅向 `user_roles` 添加 `valid_from_date DATE NULL`、`valid_to_date DATE NULL`；向 `authority_bindings` 添加同名 nullable DATE 列；向 `roles` 添加 `expires_at_date DATE NULL`。Down 不回滚已部署的 forward-only data contract（按仓库既有 irreversible migration 规范保留/空实现）；不编辑任何已合并 migration。
2. Migration 不回填、不改变旧列、不调整 timestamp nullability/index/unique、不将新写路径切换到 shadow columns，不设置 NOT NULL。新 migration 在任何正常部署自动运行前必须经 schema review，确保仅为 additive nullable DDL。
3. Preflight 以只读 transaction/一致性 snapshot 读取旧值；记录连接的 UTC session timezone、源/目标范围、schema/row counts、每类 mapping disposition。对 `valid_from`、finite/null `valid_to`、legacy equal instant、non-midnight、2038 sentinel、invalid/inverted/end-before-start、unique-key collision、active-day set mismatch 分项输出 `REVIEW_REQUIRED`，不得输出姓名、email、明文 user IDs 或 secrets。
4. Backfill service 只接受显式 fixture/approved manifest，逐行调用 mapper，要求每一行都已批准且 row/source key 与数据 hash 匹配；任何 unknown row 或 active-day mismatch 使整个 transaction 零写入。通过时仅写 shadow columns，原 timestamp 保持只读 source；对 normalized keys 做 collision precheck。
5. 真正生产 apply 仍 fail-closed：没有 owner-approved complete manifest、真实备份恢复、写冻结、R08/业务对账、rollback plan 时不得开放 CLI apply。MySQL rehearsal 使用全新测试库和明示的合成 fixture manifest，调用与生产相同的 mapper/preflight/backfill service，不复用也不重命名生产数据。
6. 不双读/双写 shadow 与 timestamp，不移除 2038 sentinel 逻辑，不切换 runtime；只有将来单独批准的 cutover plan 才能做这一变更。

#### Reason

为 ADR-0043 DATE cutover 建立真实 schema 和可验证算法，同时避免把“拥有本地数据库清空授权”误当成对真实历史行映射的业务授权。

#### Risk

- MySQL 8.4 DDL/索引/锁行为需实际验证；SQLite migration pass 不是 MySQL 证据。
- source timestamp 的 session timezone 会影响读取显示值；必须固定/记录 UTC。
- 迁移 migration 在部署运行时会执行 additive DDL；必须确保绝无 backfill 或 runtime switch 隐藏其中。
- Manifest 授权、数据内容指纹、映射判定必须 fail-closed；合成 fixture 不能证明生产 source rows 安全。

#### Verification

- RED/PASS unit cases 覆盖 mapper dispositions：midnight finite、non-midnight、equal timestamp、可信 NULL provenance、未证实 sentinel、invalid/inverted、range mismatch 和 active-day collision。
- Docker MySQL 8.4 integration：在专属空库 migrate 后确认 5 个 shadow 列均存在、nullable、旧列/旧值未变；插入 synthetic source rows，预检先确认 map；用 synthetic approval manifest 回填；再查 DATE values、原始 timestamp、source row count/active-day set/normalized unique key，输出 hash。
- 再以一个未批准 row、未证实 2038 sentinel、active set mismatch 和 duplicate normalized key 重跑，断言预检 `BLOCKED/REVIEW_REQUIRED` 且 shadow rows 零新增/零变化；确认运行时 evaluator 仍读旧列。
- `phpunit` 命令使用 Step 1 `phpunit.mysql.xml` 和具体 `MySql84DateShadowTest.php`；最终保留命令输出及 `VERSION()/time_zone/isolation` 证据。绝不对本机已有库运行 backfill。

### Step 5 — 统一 IAM Role 行锁协议并修复独立 writer

#### Target

- Modify `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php`、`backend/app/Modules/IAM/Services/RoleAdminService.php`。
- Modify owner-controlled `backend/app/Modules/Workflow/Services/TemplateService.php`，以及 Workflow controller/command entrypoint only if a service signature/transaction propagation requires it。
- Modify `backend/app/Modules/Engagement/Services/NoticeService.php`、`NoticeAudienceService.php` and/or `NoticeController.php` only to pass a role-lock protocol within the existing caller transaction; maintain one writer per table.
- Inspect and disposition `backend/app/Modules/Lifecycle/Services/LifecycleRoleReferenceReader.php` (code-owned static templates) and `MigrationRoleReferenceReaderService.php` (checklist/task/snapshot inventory); do not change these readers unless confirmed to be live mutable data and a new scope adjustment is approved.
- Add/modify `backend/tests/Feature/IAM/BindRoleCommandTest.php`, `V27RoleAdminApiTest.php`, `backend/tests/Feature/Workflow/WorkflowTemplateTest.php` (actual filename verify), `backend/tests/Feature/Engagement/V27RoleAudienceTest.php`; add `backend/tests/Integration/IAM/MySql84RoleReferenceDeleteConcurrencyTest.php` and CLI binding concurrency coverage.

#### Current Behavior

- `UserRoleBindingService` HTTP path and Role delete share a Role row lock; HTTP path locks role rows before catalog/user/bindings and revalidates while locked.
- CLI BindRoleCommand checks duplicate binding outside transaction and inside transaction locks only user; no Role state/catalog reread.
- Workflow TemplateService validates definitions outside the write transaction and inserts template JSON without locking referenced IAM Roles.
- Engagement NoticeService resolves role members then writes notice/audience snapshot without locking/rechecking referenced IAM Roles; notice create may be nested in CommandRunner/idempotency outer transaction.
- Delete Role locks Role and then read-counts role references. Owner reference writes do not lock that same row. Existing delete-only query-order tests do not prove two-connection serialization.

#### Change

1. Define one shared lock convention: normalize role codes uppercase; sort bytewise/canonical role codes; transactionally lock each `roles` row in that order; validate the exact locked model state; then lock/write owner rows. Document order relative to catalog/user/idempotency locks and apply it consistently. Avoid introducing a second role write path.
2. CLI: move already-bound check into transaction after Role lock; lock Role then User consistent with HTTP mutation order; read status/kind/expiry/template grant catalog while role is locked; recheck target user existence/version and active duplicate binding; only then write UserRole/AuthorityBinding and replay snapshot. Never use pre-transaction `RoleTemplateCatalog` snapshot as authority for active Role state; retain its code-owned grants only after locked Role matches template code.
3. Workflow TemplateService: recursively collect unique ROLE `role_code` references from validated definition; validate canonical syntax; inside same transaction lock referenced Role rows in sorted order and require the existing accepted/active reference disposition before `firstOrCreate`. If `firstOrCreate` finds an existing immutable `(code,version)` record, verify returned definition still matches and do not treat absent update support as mutable edit. Keep Workflow table writes in Workflow.
4. Engagement NoticeService: for ROLE audience, normalize role codes; acquire all Role locks in sorted order before resolving effective user memberships and inserting notice/snapshot; under those locks revalidate each role's allowed status/expiry at the IAM UTC date. Preserve CompanyBusinessDate use for notice/People/org data separately. Pass a transaction callback/token only if required; do not rely on cache lease or pre-lock preview results. Existing live membership `filterActive` behavior remains unless product approves otherwise.
5. Role delete retains lock-first + reader recheck; after owner paths honor lock, a concurrent writer is serialized. Keep disable/reference behavior unchanged unless an already documented exact disposition demands correction; history-only snapshots are not automatically active delete blockers without owner decision.
6. If transaction boundaries make it impossible for the owner writer to keep lock through row insert (e.g. controller-owned CommandRunner outer transaction), adjust service signature/entry boundary within the same owner module so lock and insert share the outer transaction. Do not change Workflow/Engagement state machines.

#### Reason

Role row lock only serializes operations if every writer that can create a checked reference or binding locks the same row in a consistent order and verifies it before commit.

#### Risk

- Lock inversion between Role, User, catalog, CommandRunner/idempotency row, notice/template rows can deadlock; define and test one global lock order before code changes.
- Notice audience resolution may lock many roles; sorted order is mandatory. Existing preview must remain read-only.
- Workflow immutable version/idempotency semantics and notice publication snapshot timing must not change.
- Lifecycle literal templates and historical snapshots have different ownership and mutability than database JSON references; do not broaden behavior without evidence.

#### Verification

- Unit/feature RED proves a Role lock is acquired and active-role revalidation occurs before each corresponding owner write; wrong/missing/deleted/disabled role rejects with stable domain error and zero owner writes.
- SQLite tests verify normal service behavior but count as no concurrency evidence.
- MySQL integration uses two independent PHP processes/connections and barriers. For each pair, assert both legal serial outcomes: (a) writer obtains Role lock and commits first, delete waits then sees reference/binding and returns `ROLE_REFERENCED`/`ROLE_IN_USE`; (b) delete locks/deletes first, writer waits then sees missing/deleted role and rolls back with no JSON/binding/authority row. Cover CLI-vs-delete, Workflow template-vs-delete, Notice role audience-vs-delete, and HTTP assignment-vs-delete.
- Assert no orphan JSON refs, no orphan `user_roles`/`authority_bindings`, consistent auth_version/snapshot, no partial owner writes; record MySQL version, RR, timeout/deadlock outcome, and independent connection IDs.
- Run affected feature suites and new MySQL integration suite only; do not claim full concurrency security beyond tested paths.

### Step 6 — 修复前端服务端目录/投影消费

#### Target

- Modify `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue`
- Modify `frontend/src/modules/platform/components/RoleActionMatrix.vue`
- Modify `frontend/src/modules/platform/components/RoleScopeEditor.vue`
- Modify `frontend/src/modules/platform/components/UserPermissionPreview.vue`
- Modify `frontend/src/router/navigation.ts`
- Modify `frontend/src/layouts/AppShell.vue`
- Tests: `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts`, `systemRolesPage.spec.ts`, `navigation.spec.ts`, `shellMenu.spec.ts`; add focused `frontend/tests/unit/roleScopeEditor.spec.ts` or extend existing role authorization drawer spec; add focused `userPermissionPreview.spec.ts` if no current component coverage.

#### Current Behavior

- Drawer fetches published page action/capability catalogs, then maps capability rows without `risk`; matrix derives static `actionsForPage()` from frontend registry.
- RoleScopeEditor can show and edit FIXED anchor but BINDING mode/key are not editable in role grant authoring flow; backend validates BINDING with key and no fixed `anchor_id`.
- PermissionProjection already returns grant details including `source_role`, `source_binding_key`, anchor, validity and field profile; UserPermissionPreview types/view omit per-grant provenance and can collapse distinct grants into ambiguous summary.
- Server permission projection returns recursive menu tree with catalog names/order; navigation regrouping maps static labels/groups and AppShell displays direct group children, not arbitrary directory nesting. Menu grouping remains presentation-only.

#### Change

1. Retain capability `risk` and published per-page `actions` metadata from server; pass current page action keys and action capability metadata into RoleActionMatrix. Do not synthesize new action permissions from local registry; local registry remains route/icon adapter only. High/critical/P0/P1 items are clearly labelled and are excluded from bulk-select; single assignment follows current explicit confirmation flow.
2. Add BINDING/FIXED mode editor for capabilities whose server definition supports parameter binding. BINDING mode requires nonempty exact `anchor_key`, no `anchor_id`; FIXED requires valid selected anchor. Continue to use existing shared anchor pickers; do not add raw foreign-key text entry or alternate backend validation.
3. Render effective projection grant source/role/binding key with validity, scope and field ceiling without confusing it with `UserRoleDrawer` historical assignment list. Multiple same capability rows with different scope/profile/source remain distinct in detail; do not change authorization calculations.
4. Consume `PermissionMenuDirectory` recursively, preserving server label, path, icon, `order`, children; use registry only to map route names/icons for known pages. Render nested nodes recursively in AppShell. Preserve hidden-menu vs page disabled/deep-link distinction and never treat groups as authorization selectors.
5. Page removal in RoleAuthorizationDrawer must only remove capability grants if no remaining selected page/service requires them; where current contract cannot determine sharing safely, preserve grants and let backend validate rather than silently stripping shared authority.
6. Preserve role draft/version conflict handling and existing Element Plus/shared design primitives; no API contract changes expected because server fields already exist. If type discrepancies require OpenAPI contract changes, stop and add Plan Adjustment before changing generated contracts.

#### Reason

Server catalog, authorization projection and menu tree are source of truth; client static metadata must not hide/high-risk misrepresent or discard valid server structure.

#### Risk

- Server action object shapes can differ from local `PageSpec`; adapt types from existing generated contracts and fail closed on unknown action/risk values.
- Showing source-role metadata can reveal sensitive structure to an unauthorized user; component is only in existing capability-protected user preview flow and service authorization remains unchanged.
- Recursive menu nesting can introduce sidebar overflow/state bugs; keep keyboard navigation, current active path, collapse/mobile interactions intact.
- Shared capability grants used by multiple pages must not be removed just because one page checkbox is cleared.

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/v27RoleAuthorizationDrawer.spec.ts tests/unit/systemRolesPage.spec.ts tests/unit/navigation.spec.ts tests/unit/shellMenu.spec.ts
```

Additional assertions cover: server catalog action added/removed; high-risk bulk select excluded and single confirmation retained; BINDING positive/negative data shape; two roles yielding same capability but distinct scope/profile/source are separately shown; server directory rename/reparent/order/depth renders recursively; hidden menu is absent while an authorized deep link remains governed by route/page authorization; shared grant remains when another selected page uses it. `pnpm typecheck`/`pnpm lint` after UI merge.

### Step 7 — OpenAPI/generated contracts and focused full-slice regression

#### Target

- Modify source fragments `docs/openapi/iam.yaml` and any owning module fragment required for role expiry/binding formats.
- Regenerate `docs/openapi/openapi.yaml`, `frontend/src/api/contracts.ts` and other repository-declared generated API artifacts using canonical scripts; never hand-edit generated output.
- Update `frontend/src/modules/platform` API DTO types only when generated contracts change.
- Modify tests: `backend/tests/Contract/OpenApiSchemaTest.php`/`ActionManifestParityTest.php` as actual route/date contract tests require; `docs/implementation/v27/action-disposition.csv` only if existing actions are affected (not expected for these UI-only changes).

#### Current Behavior

- IAM expiry may be specified as generic date and serializer may emit ISO datetime; contract currently does not consistently promise `format: date`.
- Existing action/page/menu endpoints and projection already expose server data; the intended UI work should not add new API operations.

#### Change

- Change only `roles.expires_at`, `user_roles.valid_from/valid_to`, direct IAM binding validity fields to nullable/non-null `format: date` according to current API null contract; keep session/MFA/break-glass and Notice `publishAt/expiresAt` `format: date-time`.
- Regenerate contracts with repository canonical generators; compare diff to expected API changes. Do not create routes solely to satisfy frontend work.
- Run route/OpenAPI/action parity and negative authorization contract checks for every actually changed endpoint.

#### Reason

OpenAPI is the contract source of truth; strict calendar date semantics must not be contradicted by an RFC3339/type:string date-time schema.

#### Risk

- Generated artifacts may have unrelated drift; isolate and document unrelated baseline, do not bulk-regenerate without review.
- Existing clients may rely on date-time expiry strings; update only V2.7 IAM role/binding fields, not all fields named `expires_at`.

#### Verification

- `php artisan openapi:generate`/repository canonical OpenAPI generator, `php artisan openapi:validate`, `php artisan openapi:check`, `php artisan actions:check` and `node deploy/scripts/openapi-lint.mjs` as applicable (run from documented directories).
- Assert strict `format: date` for IAM role/binding dates and retained `format: date-time` for session, MFA, token and notice instants in contract tests.
- `git diff --check`; manually review generated artifacts and registered resource parity.

### Step 8 — 独立 MySQL 8.4 日期、部署和并发验收

#### Target

- `backend/tests/Integration/IAM/MySql84DateShadowTest.php`
- `backend/tests/Integration/IAM/MySql84RoleReferenceDeleteConcurrencyTest.php`
- Any test worker under `backend/tests/Support/MySql84/` needed for independently running process/connection barriers.
- `deploy/scripts/v27_mysql84_evidence.sh`, `deploy/compose/mysql84-test.compose.yml`, and `backend/phpunit.mysql.xml` from Step 1 only as required by observed test findings.
- Evidence: `evidence/v27-iam-mysql84/<run-id>/` with sanitized command output and hashes; no production/user PII.

#### Current Behavior

- No MySQL 8.4 evidence is available at this HEAD. SQLite feature tests and unit locks do not reproduce real InnoDB snapshot/current read behavior.

#### Change

- Run tests against disposable unique test project; use test process connections `mysql_a`/`mysql_b` with both session isolation/timezone recorded. Use synchronization barriers, not arbitrary sleeps, to coordinate the two sides.
- Run migration from empty database; validate shadow DDL only. Run synthetic preflight/backfill scenarios; run concurrency matrix from Step 5. Run focused existing date/role/notice feature tests through MySQL runner only where suite can execute under MySQL without weakening assertions.
- Capture failures as FAIL, environment inability as BLOCKED, omitted tests as NOT RUN. No log may include DB passwords or personal data.
- Destroy only exact run-id project after evidence files have been flushed outside the Docker volume and resource labels verified.

#### Reason

A plan cannot claim MySQL concurrency or DDL behavior without genuine independent MySQL sessions and reproducible output.

#### Risk

- Two-process tests can flake if coordination uses timing; use DB barrier rows or IPC synchronization, bounded timeout, deterministic cleanup.
- Docker daemon availability, disk, or MySQL image pull failure can block verification; report BLOCKED rather than substituting MySQL 8.0/SQLite.
- MySQL migration tests may uncover collation/index differences requiring a Plan Adjustment or schema change.

#### Verification

- Assert actual MySQL `VERSION()` starts with `8.4`, transaction isolation equals configured REPEATABLE-READ, and sessions use UTC.
- Required outcomes: DDL additive/nullable; synthetic date map success and unknown rows/collisions fail without writes; role delete/writer races serialize to one legal outcome; HTTP binding/delete race remains serialized; no orphan ref/authority rows.
- Runner exits non-zero on any missing test, skipped expected scenario, version mismatch, isolation mismatch, date/hash mismatch, deadlock not explained by expected retry policy, or leftover mismatched resource.
- Preserve test output and SHA-256 manifest. The result proves only this synthetic local scope, not real source or production readiness.

### Step 9 — 更新验收文件并汇总结果

#### Target

- Modify `docs/implementation/v27/implementation-result.md`
- Modify `docs/implementation/v27/release-checklist.md`
- Update `docs/implementation/v27/utc-iam-consumer-inventory.md`
- Add/update evidence references under `evidence/v27-iam-mysql84/` only after successful actual run.

#### Current Behavior

- Documentation has historical Step scoped PASS and current production NO-GO; date and MySQL evidence are explicitly BLOCKED/NOT RUN.

#### Change

- Record exact new HEAD, changed files, test commands and actual outputs; distinguish this execution's PASS from historical results.
- Mark local Docker MySQL 8.4 synthetic tests PASS only if actual version/isolation/dual connection outputs exist. Keep source restore, source manifest/owner mappings, production date backfill/cutover, R08, E01–E32, 21 module evidence, full Playwright and production migration/apply as BLOCKED or NOT RUN.
- Keep overall production decision **NO-GO / BLOCKED** unless separate authorized evidence process completes; this plan does not change that gate.

#### Reason

Evidence status is part of the behavior; historical PASS must not be mistaken for newly executed verification or production approval.

#### Risk

- Broad update of implementation result can accidentally overwrite historical evidence or contradict release checklist; only append a dated section, preserve previous rows and clearly supersede stale status if necessary.

#### Verification

- Cross-check every PASS against saved command output and HEAD; grep all new status lines for unsupported PASS; run `git diff --check`; review release checklist and implementation result side-by-side.
- Final report lists changed files, completed steps, actual verifications, failures/NOT RUN/BLOCKED and remaining production risks. No commit/merge/push is part of plan approval.

---

## 4. Changed Files Tracking

The original implementation rows below are a **scoped historical subset recorded at 2026-12-02 completion**, followed by explicitly dated follow-up evidence rows; this is **not a complete current-worktree inventory**. The canonical complete follow-up file table is [follow-up plan §4](2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md#4-changed-files-tracking), reconciled against `git diff --name-only` plus `git ls-files --others --exclude-standard`. It includes the follow-up modifications to `LegacyBindingDateMapper.php`, `PermissionPreviewApiTest.php`, `V27PagePermissionApiTest.php`, `V27IamMigrationTest.php`, `LegacyBindingDateMapperTest.php`, `MySql84DateShadowTest.php`, `deploy/compose/docker-compose.yml`, `SystemUsersPage.vue` and `systemUsersPage.spec.ts`, as well as added helpers and approved Boost files. `nul` was pre-existing and untouched. Tracked `.superpowers/sdd/progress.md` is process bookkeeping, not a product change; ignored `.superpowers/sdd/iam-follow-up/` handoff files are **not tracked deliverables**. Run directories contain non-deliverable raw artifacts as well as selected text evidence; a directory row does not make every contained file deliverable.

| File | Action | Change |
| ---- | ------ | ------ |
| `README.md` | Modify | Document fresh-install DB preflight, fail-closed existing DB behavior and destructive `--reset` scope. |
| `backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php` | Modify | Use UTC IAM date for authorizer/role target checks while preserving business dates. |
| `backend/app/Modules/Engagement/Services/NoticeAudienceService.php` | Modify | Separate IAM UTC role audience date from company/domain business date and add role lock handshake. |
| `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php` | Modify | Acquire role locks before Notice governance writes and recipient resolution. |
| `backend/app/Modules/Engagement/Services/NoticeService.php` | Modify | Resolve ROLE audience and validate policy inside the role-locked transaction. |
| `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Auth/PrincipalResolver.php` | Modify | Resolve IAM employment linkage with the server UTC date. |
| `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Authorization/PermissionProjection.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Console/Commands/AccessReviewCommand.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Console/Commands/BindRoleCommand.php` | Modify | Lock role then user, revalidate active role and recheck idempotency inside the transaction. |
| `backend/app/Modules/IAM/Console/Commands/PreflightV27IamDatesCommand.php` | Add | Add read-only `iam:preflight-v27-dates` command. |
| `backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Console/Commands/VerifySuperadminCommand.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Contracts/RoleReferenceLock.php` | Add | Add shared cross-module role row-lock/active-role validation contract. |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php` | Modify | Strict direct-binding date inputs/outputs and UTC active predicate. |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` | Modify | Use UTC date role/preview qualification and strict assignment date parsing. |
| `backend/app/Modules/IAM/Http/Controllers/MeController.php` | Modify | Filter current roles by UTC date and role expiry, returning date-only data. |
| `backend/app/Modules/IAM/Http/Controllers/RoleAdminController.php` | Modify | Reject non-date/whitespace role expiry input and apply strict date validation. |
| `backend/app/Modules/IAM/Http/Controllers/UserAdminController.php` | Modify | Strict role/binding date validation, UTC list/current predicates and date-only output. |
| `backend/app/Modules/IAM/Http/Middleware/RequireCapability.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Providers/IamServiceProvider.php` | Modify | Register the date preflight command and shared role reference lock implementation. |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/AnchorCoverageService.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/EloquentRoleReferenceLock.php` | Add | Implement sorted Role locks and revalidation of status/expiry. |
| `backend/app/Modules/IAM/Services/EloquentUserAudienceDirectory.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/EmploymentSessionRevoker.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/IamAssigneeDirectory.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/MfaPolicy.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/PagePermissionService.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/PageAdminService.php` | Modify | Expose compiled `service_actions` ownership in the registered-resources projection for conservative frontend grant removal. |
| `backend/app/Modules/IAM/Services/PermissionAdminService.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/RoleAdminService.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/IAM/Services/UserRoleBindingService.php` | Modify | Apply scoped UTC date, role-expiry or Role-lock semantics to the IAM consumer. |
| `backend/app/Modules/Workflow/Services/TemplateService.php` | Modify | Validate canonical ROLE codes, lock active roles and preserve immutable template versions. |
| `backend/app/Shared/Authorization/AuthorizationSnapshot.php` | Modify | Apply scoped UTC date/snapshot/shadow invariant changes. |
| `backend/app/Shared/Authorization/BindingValidity.php` | Modify | Unify half-open UTC date and role-expiry predicates. |
| `backend/app/Shared/Authorization/IamDateShadowBackfill.php` | Add | Add explicit-manifest atomic shadow backfill with source hash and unknown-row fail-closed checks. |
| `backend/app/Shared/Authorization/IamDateShadowBackfillResult.php` | Add | Add backfill status/written counts/source hashes/blocker DTO. |
| `backend/app/Shared/Authorization/IamDateShadowManifest.php` | Add | Add complete explicit shadow mapping manifest with duplicate-entry rejection. |
| `backend/app/Shared/Authorization/IamDateShadowManifestEntry.php` | Add | Add approved row target values and source hash identity. |
| `backend/app/Shared/Authorization/IamDateShadowPreflight.php` | Add | Add read-only aggregate preflight for mappings, collisions, sentinels and source hashes. |
| `backend/app/Shared/Authorization/IamDateShadowPreflightResult.php` | Add | Add preflight status/rows/report/blockers DTO. |
| `backend/app/Shared/Authorization/RoleAuthorityPlanner.php` | Modify | Apply scoped UTC date/snapshot/shadow invariant changes. |
| `backend/database/migrations/2026_12_02_000300_add_v27_iam_date_shadow_columns.php` | Add | Add only nullable forward-only DATE shadow columns; no backfill or runtime switch. |
| `backend/phpunit.mysql.xml` | Add | Add dedicated MySQL runner config with MySql84, V27IamIntegration and Integration suites; keep SQLite default unchanged. |
| `backend/tests/Contract/OpenApiSchemaContractTest.php` | Modify | Assert IAM role/binding date formats and retained instant formats. |
| `backend/tests/Feature/Engagement/V27RoleAudienceTest.php` | Modify | Cover UTC role-audience date separation, role-lock rejection and Notice authorization date. |
| `backend/tests/Feature/IAM/BindRoleCommandTest.php` | Modify | Cover CLI role lock/active-role validation and transaction idempotency. |
| `backend/tests/Feature/IAM/V27IamMigrationTest.php` | Modify | Cover preflight/backfill atomicity, blockers, hashes and read-only command behavior. |
| `backend/tests/Feature/IAM/V27IamSchemaTest.php` | Modify | Assert five additive nullable DATE shadow columns without touching legacy timestamps. |
| `backend/tests/Feature/IAM/V27PageAdminApiTest.php` | Modify | Assert registered-resources returns all 50 service-action ownership rows. |
| `backend/tests/Feature/IAM/V27RoleAdminApiTest.php` | Modify | Cover strict role expiry dates, UTC holder guards and date-only output. |
| `backend/tests/Feature/IAM/V27UserAdminApiTest.php` | Modify | Cover UTC principal employment linkage. |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | Modify | Cover role-expiry date semantics and planner/projection parity. |
| `backend/tests/Feature/Workflow/TemplateVersionTest.php` | Modify | Cover active-role requirement and canonical ROLE references for template writes. |
| `backend/tests/Integration/IAM/MySql84DateShadowTest.php` | Add | Add real MySQL 8.4 shadow DDL, preflight, manifest backfill, changed-source and zero-write tests. |
| `backend/tests/Integration/IAM/MySql84RoleReferenceDeleteConcurrencyTest.php` | Add | Add raw MySQL writer-first/delete-first lock protocol tests for all owner reference shapes. |
| `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php` | Add | Add real service-level MySQL 8.4 writer-vs-RoleAdminService-delete contention tests for CLI, HTTP assignment, Workflow and Notice references. |
| `backend/tests/Support/MySql84/bootstrap.php` | Add | Validate the run-scoped MySQL environment before migrations and PHPUnit. |
| `backend/tests/Support/MySql84/MySql84Environment.php` | Add | Add fail-closed MySQL 8.4 environment, UTC, isolation and connection checks. |
| `backend/tests/Support/MySql84/MySql84ConnectionTest.php` | Add | Add real MySQL 8.4 server/UTC/RR/two-session infrastructure tests. |
| `backend/tests/Support/MySql84/concurrency_worker.php` | Add | Add independent PDO worker for raw writer/delete lock serialization tests. |
| `backend/tests/Support/MySql84/service_writer_worker.php` | Add | Add Laravel-bootstrapped worker that invokes real CLI/HTTP/Workflow/Notice writers for two-process concurrency tests. |
| `deploy/compose/mysql84-test.compose.yml` | Add | Add isolated run-scoped MySQL 8.4 + integration runner Compose stack. |
| `deploy/docker/php-test.Dockerfile` | Add | Add PHP 8.4 CLI test runner with Composer dev dependencies and required extensions. |
| `deploy/scripts/docker_up.sh` | Modify | Run read-only database preflight after startup and before any migrate/install schema mutation. |
| `deploy/scripts/lib/database_gate.sh` | Add | Add fail-closed fresh/legacy/unknown database gate with timeout and identity checks. |
| `deploy/scripts/tests/docker_up_guard_test.sh` | Add | Add fake-Docker tests for fresh, demo, existing, partial and unknown database startup paths. |
| `docs/implementation/v27/implementation-result.md` | Modify | Append actual scoped implementation, commands, MySQL 8.4 evidence and remaining blockers. |
| `docs/implementation/v27/release-checklist.md` | Modify | Append scoped synthetic PASS entries while keeping production NO-GO/BLOCKED. |
| `docs/implementation/v27/utc-iam-consumer-inventory.md` | Modify | Record actual UTC consumer/runtime and shadow-path implementation status. |
| `docs/openapi/iam.yaml` | Modify | Change IAM binding/projection validity formats to date while retaining instant TTLs. |
| `docs/openapi/openapi.yaml` | Modify | Change IAM role/binding validity formats to date and make direct binding end nullable. |
| `docs/superpowers/plans/2026-12-02-v27-iam-code-mysql84-implementation-plan.md` | Add | Update Changed Files Tracking and execution status with actual results. |
| `evidence/v27-iam-mysql84/` | Add | Generated sanitized self-test, collision-guard and isolated MySQL 8.4 run evidence under unique run IDs. |
| `frontend/src/generated/api.ts` | Modify | Regenerate API types from the updated canonical OpenAPI. |
| `frontend/src/layouts/AppShell.vue` | Modify | Render recursive server menu tree while preserving active/expanded/mobile behavior. |
| `frontend/src/modules/platform/components/RoleActionMatrix.vue` | Modify | Render server-published action metadata/risk and exclude risky items from bulk select. |
| `frontend/src/modules/platform/components/RoleAuthorizationDrawer.vue` | Modify | Consume server actions/risk, support per-grant BINDING and per-high-risk confirmation, preserve shared grants. |
| `frontend/src/modules/platform/components/RoleScopeEditor.vue` | Modify | Add FIXED/BINDING mode and exact parameter-key editing with existing pickers. |
| `frontend/src/modules/platform/components/UserPermissionPreview.vue` | Modify | Show per-grant source role/binding, validity, scope and field ceiling. |
| `frontend/src/router/navigation.ts` | Modify | Preserve recursive server menu directory names/hierarchy/order with registry-only route/icon adaptation. |
| `frontend/src/stores/session.ts` | Modify | Use the canonical server menu tree for the authenticated landing path when projected menus are present. |
| `frontend/tests/unit/navigation.spec.ts` | Modify | Cover recursive server menu rename/reparent/order/depth and hidden deep links. |
| `frontend/tests/unit/roleScopeEditor.spec.ts` | Add | Add focused FIXED/BINDING editor tests. |
| `frontend/tests/unit/shellMenu.spec.ts` | Modify | Cover recursive shell rendering, expansion and display-only menu groups. |
| `frontend/tests/unit/userPermissionPreview.spec.ts` | Add | Add focused per-grant source/scope/profile preview test. |
| `frontend/tests/unit/v27RoleAuthorizationDrawer.spec.ts` | Modify | Cover server action/risk, BINDING and per-high-risk confirmation flows. |
| `scripts/v27_mysql84_evidence.sh` | Add | Add fail-closed run-id resource orchestration, collision guard, evidence capture and label-verified cleanup. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/summary.txt` | Add | 2026-12-03 pre-correction historical suite/count/session/cleanup evidence; superseded by run `9d371f2bb89ba6d9bc492eca` for final-source verification. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/source-hashes.txt` | Add | Preserved pre-correction repo-relative source hashes and runner image identity; not current-source proof after the verifier PHPStan correction. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/test-results.txt` | Add | Pre-correction historical exact 24-case identity/result verification, 24 tests / 285 assertions, no faults/skips/incomplete. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/acceptance-evidence.txt` | Add | Historical pre-correction acceptance record; Git attribution unproven, superseded for final-source verification by run `9d371f2bb89ba6d9bc492eca`. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/static-analysis-results.txt` | Add | Pre-correction historical static report: PHPStan FAIL 33 errors (7 in 2 corrected paths; 26 outside selection, no baseline attribution); Pint PASS 13 explicit paths before correction, source hashes unchanged. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/summary.txt` | Add | Earlier post-correction isolated MySQL 8.4.13 UTC/RR checkpoint, harness 16/0/0 and cleanup PASS; not the latest run. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt` | Add | Latest final-source isolated MySQL 8.4.13 UTC/RR result: 24/24 exact identities, 24 tests / 285 assertions, zero failures/errors/skips/incomplete, harness 16/0/0 and cleanup PASS. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/source-hashes.txt` | Add | Latest run source hashes and image identity; run-start provenance separately records a dirty tree. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/test-results.txt` | Add | Latest exact identity/count/result verification. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/git-provenance.txt` | Add | Run-start Git HEAD/branch, staged/unstaged/untracked counts and sanitized path/content hashes; DIRTY_NOT_A_CLEAN_COMMIT. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/mysql-preflight.txt` | Add | Exact run-scoped MySQL 8.4.13, UTC and REPEATABLE-READ identity. |
| `summary.txt` 的 CLEANUP 字段 | Add | Run-owned container/network/volume/image absence verification. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/summary.txt` | Add | R07 observer-denial run result: phpunit_nonzero, harness 12/1, cleanup PASS; not a suite PASS. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt` | Add | Sanitized app-account P_S denial (SQLSTATE 42000 / native 1142), exact scope and non-PASS interpretation. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/mysql-preflight.txt` | Add | Oracle-qualified MySQL 8.4.13, UTC, RR, empty isolated schema and app visibility boundary for the denial run. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/source-hashes.txt` | Add | Final-run repo-relative source hashes and runner image identity; no automatic runtime Git HEAD or staged/dirty-state capture. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/test-results.txt` | Add | Exact 24 identities, 24 tests / 285 assertions and zero failures/errors/skips/incomplete after correction. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/acceptance-evidence.txt` | Add | Sanitized final-source acceptance, post-correction MySQL counts and explicit remaining blockers; raw logs/docker-info are not deliverables. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt` | Add | Fresh post-correction final verification: 216/2584 regression, verifier self-test, Pint 13 current paths, targeted PHPStan 0, full PHPStan 26 diagnostics, source hashes preserved. |

---

## 5. Verification Checklist

### 2026-12-03 reconciliation — 证据索引与勾选规则（Asia/Singapore）

本节按已批准 follow-up Step 8 逐项核对原清单。`[x]` 仅代表该条注明范围已有证据；含未验证子条件的原条目保留 `[ ]` 并标 `PARTIAL / NOT RUN` 或 `BLOCKED`，不把局部 PASS 扩为整条 PASS。下方 2026-12-02 Execution Log 和原 Changed Files Tracking 保留为历史记录，**不是本轮重跑或放行证明**。本次文档 reconciliation 只修改本文档，不运行源码、DB、Docker 或 Git 写操作；lead 随后完成的 final-source gates 另列于 E7 及其静态报告，不扩大其实际范围。

- **E1 — 最新最终源码隔离 MySQL 证据：** [`summary.txt`](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt)、[`source-hashes.txt`](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/source-hashes.txt)、[`test-results.txt`](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/test-results.txt)、[`git-provenance.txt`](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/git-provenance.txt)、[`mysql-preflight.txt`](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/mysql-preflight.txt)。命令 `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`；2026-12-04 Asia/Singapore；latest run `7edd9dabf9f9ca645f640bbd`，MySQL **8.4.13 / +00:00 / REPEATABLE-READ**，精确 **24/24 identities，24 tests / 285 assertions，0 failures / errors / skipped / incomplete**，harness **16 PASS / 0 FAIL / 0 BLOCKED**，cleanup PASS。日期 8、raw 两连接 8、旧 service-writer 8 的身份全部列出；身份核验不能补足 service-writer 的真实锁等待证明。本文核对时 manifest 中所列仓库相对路径的 SHA-256 全部匹配（`sha256sum --check --status` exit 0）。latest run 的 run-start provenance 记录 `DIRTY_NOT_A_CLEAN_COMMIT`，0 staged / 39 unstaged tracked / 233 untracked nonignored；**不能称 clean commit**。较早 9d 是 post-PHPStan checkpoint；`6a4cfee0c95b4585479d4cbf` 是**修正前历史证据**。`acceptance-evidence.txt` 只作为该 run 的脱敏摘要，不替代原始结果；源码归属以实际 hashes 和 provenance 为准。
- **E2 — 日期及 RED/GREEN：** [follow-up 计划](2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md) 的 Steps 1–2、Execution Log 记录 POST 二次 UTC 授权 RED/GREEN、mapper current-runtime mismatch RED/GREEN、会话/外层事务拒绝及零写入。其 42 tests / 568 assertions 是该阶段结果；本轮定向回归见 E4，不冒充所有原始行为都有 RED。
- **E3 — 部署 gate：** follow-up `Step 3 final execution log` 记录 `bash deploy/scripts/tests/docker_up_guard_test.sh` 最终 exit 0 / 320 秒（fake Docker，无真实资源），包含 fresh/demo、existing/partial/unknown/timeout/identity mismatch、配置覆盖、reset 拒绝、顺序及信号/并发用例；shell syntax PASS。E1 的 fresh/existing SQL gate 与 Laravel write-PDO 身份核对是真实隔离 integration-test image 证据；**不是普通 reference Compose、staging 或 full-stack install 证据**。
- **E4 — final-source lead backend regression:** [`static-analysis-results.txt`](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt) records the combined targeted regression: **216 tests / 2584 assertions PASS**, PHP 8.4.28. This is a focused default SQLite regression, not the full backend suite; it does not separately rerun `V27IamSchemaTest`, `NoticeGovernanceTest` or the Workflow template writer feature suite.
- **E5 — GET DTO/消费者：** `vendor/bin/phpunit --filter 'OpenApiSchemaContractTest|PermissionPreviewApiTest'` **13 tests / 145 assertions PASS**；`pnpm --dir frontend exec vitest run tests/unit/userPermissionPreview.spec.ts tests/unit/systemUsersPage.spec.ts` **25 tests PASS**。真实 API 覆盖 grant 九字段、direct/role 来源、finite grant date、`roles[].valid_to=null`、`actions === grants` 和 `action_codes`；**`grants[].valid_to=null` 因 `authority_bindings.valid_to NOT NULL` BLOCKED**，mock/null DTO 不算 live API 证据。见 E1 acceptance record 及 follow-up Step 7。
- **E6 — 契约/UI/架构 gates：** 本轮 lead 报告及 E1 acceptance record：`pnpm openapi:generate`、`pnpm openapi:check`、`pnpm openapi:validate`、`node deploy/scripts/openapi-lint.mjs` PASS（**345 paths / 440 operations，16 warnings**，非 warning-free）；`pnpm actions:check`、`capability:audit`（**440 operations / 0 violations**）、`arch:test` PASS；前端 typecheck、lint、`VITE_API_MODE=http pnpm --dir frontend build` PASS（**chunk >1200 kB warning** 单列保留）；`bash scripts/v27_mysql84_evidence.sh --self-test` PASS。原 action matrix/BINDING/menu 完整 Vitest 文件组本轮未重跑。
- **E7 — fresh final-source verification:** [`static-analysis-results.txt`](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt), verified 2026-12-03 21:39:53 +08:00 (run source reference `9d371f2bb89ba6d9bc492eca`), records the current **216 tests / 2584 assertions PASS** combined regression (PHP 8.4.28), verifier self-test PASS (exact 24 identities, XML rejection, 13 strict transport cases), Pint `--test --cache-file=NUL` **exit 0 / 13 current changed/new PHP paths**, targeted PHPStan on both corrected paths **exit 0 / 0 diagnostics**, full PHPStan **exit 1 / 26 diagnostics**, and source hash preservation PASS. No independent baseline comparison was performed; **do not attribute the 26 findings as pre-existing or newly introduced**. [`6a4cfee0c95b4585479d4cbf/static-analysis-results.txt`](../../../evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/static-analysis-results.txt) and its **33 errors / 12 paths** (7 in the two paths later corrected; 26 outside that selection) are pre-correction historical evidence only. No repository-wide Pint/PHPStan PASS is claimed.

### 5.1 主流程验证

- [x] 全新空 Docker test DB 可通过独立 first-install gate；existing/unknown/partial DB 在 migrate/install 之前 fail-closed。**PASS（限定 gate，E1/E3）**：真实隔离 fresh/existing + Laravel 写目标一致；unknown/partial/identity 负例为 fake-Docker。普通/full-stack install 未运行，不能据此声称通过。
- [x] IAM 绑定 `valid_from` inclusive、`valid_to` exclusive、`null` unbounded、非法/offset/时间戳输入拒绝。**PASS（E4，限受测 binding/role 日期契约）**：`V27UserRoleBindingApiTest` 的 strict-date、half-open、null-end 与拒绝用例通过；不扩为真实 GET grant null-end 已覆盖（该子项 BLOCKED，E5）。
- [x] temporary role `expires_at` 是严格 UTC date，expiry date 为首个无效日；有效期校验、current role projection、preview、superadmin protections 一致。**PASS（E4）**：role-admin strict-date/UTC overlap、role-binding expiry/planner/projection 及 preview/last-superadmin 定向用例通过；不表示 shadow runtime cutover。
- [ ] Role HTTP PUT、CLI bind、Workflow role template create、Notice ROLE audience create 的 authority / owner records 原子一致。**PARTIAL / BLOCKED（E1/E4）**：HTTP/CLI/Notice 定向回滚与拒绝、已有 MySQL service-suite 终态断言通过；完整真实入口竞争及同一 Role 锁等待未观察，follow-up **Step 4 / R07 BLOCKED**，Workflow writer 完整 feature suite 本轮 NOT RUN。
- [ ] UI can render server actions/risk, BINDING scopes, grant attribution and arbitrary nested published menus without introducing new client auth. **PARTIAL / NOT RUN（E5/E6）**：本轮 grant/role preview 消费者 25 tests、typecheck/lint/build PASS；actions/risk、BINDING、任意深度菜单完整文件组仅历史记录，本轮未重跑，不勾整条。

### 5.2 关联流程验证

- [ ] CompanyBusinessDate ≠ UTC date 时，IAM employment linkage 与 role audience/authority 按 UTC date；People/Organization/Engagement 自己的 DATE query 仍按原契约。**PARTIAL / NOT RUN（E2/E4）**：`V27UserAdminApiTest::test_principal_employment_link_uses_the_server_utc_date`、`V27RoleAudienceTest` 的 UTC IAM/business-date 分离及 POST preview 镜像跨日用例 PASS；未独立重验 People/Organization/Engagement 所有原有业务 DATE query，不将这些定向跨日断言扩为整条 PASS。
- [ ] Notice published-recipient snapshot、live role/org matching、MFA/TTL、session revocation 和 audit 行为无意外变化。**PARTIAL / NOT RUN（E4）**：`V27RoleAudienceTest` frozen snapshot/live-role 与 `V27UserAdminApiTest` revocation、相关 audit 用例通过；完整 Notice governance/org、MFA/TTL suite 本轮未跑，不能声称全链路无变化。
- [ ] Role deletion 对 existing Workflow/Notice live references 与 Lifecycle static/history reference 的已确认 disposition 不变；unknown historical references 保持 fail-closed。**PARTIAL / NOT RUN（E4）**：`V27RoleAdminApiTest` live Workflow/Notice、seeded Lifecycle static、history-preserving delete 与锁内重读用例通过；所有 unknown historical-reference disposition 未独立重验，不能整条 PASS。
- [x] 每个发生 route/schema contract 改动的操作都有 OpenAPI 3.1、capability middleware、negative test、generated client 同步；若没有 API 改动，不产生虚构 route/contract。**PASS（E5/E6，限定本轮）**：只补既有 GET permissions-preview DTO；真实 capability-guarded 负例、schema/生成及 parity 通过，无新 route/capability；POST 与 `/v1/me/permissions.actions: string[]` 未改。grant-null live 覆盖单独 BLOCKED，不以 schema PASS 代替。
- [x] 数据 owner one-writer 边界保持，无 IAM 直接写 Workflow/Engagement/Lifecycle 表。**PASS（E6，architecture gate 范围）**：`arch:test`、`capability:audit` 通过，本轮未修改生产 writer；不是所有运行时竞争的证明。

### 5.3 边界情况验证

- [x] UTC midnight D-1/D/D+1、non-midnight legacy timestamps、same instant rows、null provenance、2038 sentinel、inverted range、MySQL collation normalized collision、active UTC date set mismatch。**PASS（E1/E2/E4，合成受测范围）**：mapper/unit/feature 对应边界通过；MySQL 日期 8 个 identities 包含 sentinel 与 active-day mismatch 独立零写入负例、collision/unknown-row/source-change 与 additive nullable DDL；历史 overlap 与 current-runtime 比较用途明确区分，不把非午夜向上取整当作安全扩权。
- [ ] BINDING mode 要求 key 且禁止 anchor_id；FIXED mode 继续使用选定 anchor；共享 capability 不因去掉单页而丢失其他使用方 grant。**PARTIAL / NOT RUN（E4）**：后端 page shared-grant/parameter 断言通过；`roleScopeEditor.spec.ts`、drawer 完整 BINDING/FIXED/UI 交互本轮未跑，只保留历史状态。
- [ ] 高风险/P0/P1 capability 不能从 bulk-select 授予；单项已有确认机制不退化。**NOT RUN（本轮）**：E5 两个 preview suites 不覆盖 action-matrix bulk-select/确认；2026-12-02 drawer 记录仅历史。
- [ ] Nested menu hidden vs disabled vs authorized deep link 区分准确；collapsed/mobile sidebar、focus/current page 状态保留。**PARTIAL / NOT RUN（E4/E6）**：后端 `V27PermissionProjectionTest` hidden/disabled/deep-link 断言通过；`navigation.spec.ts` / `shellMenu.spec.ts` 与真实浏览器 collapsed/mobile/focus 本轮未跑。
- [ ] 两连接竞争的先后两种合法终态均验证；deadlock/lock timeout 有明确非成功结果，不能产生半写/孤儿记录。**PARTIAL / BLOCKED（E1）**：raw 两连接 2×4 与现有 service 2×4 身份/终态通过；真实 service 同一 role-key 的等待未观察，不能从通过或定时窗口推断序列化，follow-up **Step 4 / R07 BLOCKED**。严格入口、等待及错误分类验收不能由 raw suite 代替。

### 5.4 Test

- [ ] RED：每项代码行为的目标 test 在实现前按计划失败。**PARTIAL / NOT RUN（E2/E3/E5）**：follow-up UTC、mapper/session、fake gate、GET schema/role-object UI 和 verifier 有记录的 RED/GREEN 各按原记录；真实 API payload 已有字段未伪造 RED；没有逐个原始行为的完整 RED 证据，不追认整条。
- [ ] Backend focused feature/unit suites：`V27UserRoleBindingApiTest`、`V27RoleAdminApiTest`、`V27PermissionProjectionTest`、`V27PagePermissionApiTest`、`V27UserAdminApiTest`、`BindRoleCommandTest`、`V27IamSchemaTest`、`V27IamMigrationTest`、`V27RoleAudienceTest`、`NoticeGovernanceTest` 和 Workflow template writer suite。**PARTIAL / NOT RUN（E4）**：实际 11-class filter 为 216 tests / 2584 assertions PASS；原清单 `V27IamSchemaTest`、`NoticeGovernanceTest`、Workflow writer suite 本轮 NOT RUN，不把 filter 当完整原矩阵。
- [x] `backend/tests/Integration/IAM/MySql84DateShadowTest.php` 与 `MySql84RoleReferenceDeleteConcurrencyTest.php` 在专用 8.4 runner PASS；核实 PHPUnit 没有 skip/only SQLite fallback。**PASS（E1，限定实际测试）**：日期 8 + raw 8（另有旧 service 8），24/24 精确身份与 0 skip/incomplete；真实 MySQL 8.4.13，不替代 R07 的缺失等待验收。
- [ ] 前端 Vitest：`v27RoleAuthorizationDrawer.spec.ts`、`systemRolesPage.spec.ts`、`navigation.spec.ts`、`shellMenu.spec.ts` 及新增 component tests PASS。**PARTIAL / NOT RUN（E5）**：当前仅 `userPermissionPreview.spec.ts` + `systemUsersPage.spec.ts` 25 tests PASS；原完整文件组未重跑，旧 6 files / 47 tests 只作历史。
- [x] OpenAPI/contract/action parity：`node deploy/scripts/openapi-lint.mjs`、`php artisan openapi:validate/check`、`php artisan actions:check` 与生成一致性检查 PASS。**PASS（E5/E6，使用仓库实际 canonical `pnpm openapi:*` / `pnpm actions:check`）**：generate/check/validate/lint 与 13/145 contract/API tests 通过；16 warnings 保留，不声称零 warning。
- [x] MySQL runner 输出真实测试数量、失败数、skip 数和 driver；任一 MySQL integration 测试被 skip 不得报告验收 PASS。**PASS（E1/E6）**：24 tests / 285 assertions，0 failures/errors/skipped/incomplete，MySQL 8.4.13；严格 verifier 拒绝缺失、替换/重复身份、空/skip/incomplete/fault，self-test PASS。此处 follow-up **R08 是用例身份门禁**，不是生产 R08 reconciliation。

### 5.5 Build

- [x] `pnpm --dir frontend build` PASS；已有 warning 单列记录。**PASS（E6）**：实际 `VITE_API_MODE=http pnpm --dir frontend build`；chunk >1200 kB warning 保留，非 warning-free。
- [x] Docker test runner image build PASS，镜像含 PHP 8.4、Composer dependencies、`pdo_mysql`、`pcntl`；MySQL version由服务端实际 query 验证。**PASS（E1，限定 integration-test image）**：run-scoped image build 与真实两进程 MySQL suite 成功；source manifest 绑定 Dockerfile/config，8.4.13 来自服务端。不是 production image/Compose 等价性证明。
- [ ] 不运行全量 Playwright；全量 e2e 标 `NOT RUN`。**NOT RUN（按批准范围）**：本轮无 Playwright / full e2e 执行，不将“遵守不执行”勾作测试 PASS。

### 5.6 Lint

- [x] 变更 PHP 文件 Pint scoped PASS。**PASS（E7，current selection）**：fresh `--test --cache-file=NUL` covered all 13 current changed/new PHP paths; exit 0 / 13 files. This is not a repository-wide Pint claim.
- [x] `pnpm --dir frontend lint` PASS。**PASS（E6）**：本轮实际 lint exit 0。
- [ ] Shell `bash -n`、fake-docker guard suite、可用时 ShellCheck PASS。**PARTIAL / NOT RUN（E3/E6）**：相关 shell syntax、最终 fake guard exit 0 / 320s、runner self-test PASS；本次文档核对 `command -v shellcheck` 无可用工具，ShellCheck NOT RUN，未声称其通过。
- [x] OpenAPI lint、`git diff --check` PASS。**PASS（E6 + 本文档核对）**：OpenAPI lint 345 paths / 440 operations；diff whitespace 检查 exit 0，CRLF 提示不当作测试错误或无 warning 声明。

### 5.7 Typecheck

- [x] `pnpm --dir frontend typecheck` PASS。**PASS（E6）**：本轮实际 typecheck exit 0。
- [ ] PHPStan 对受影响 PHP application files PASS；如有外部错误，保留原诊断并准确标记，不能报整仓通过。**FAIL（E7）**：fresh full PHPStan exit 1 / **26 diagnostics**; targeted PHPStan on both corrected test/helper paths exit 0 / **0 diagnostics**. The prior 33-diagnostic result is pre-correction history. No independent baseline was run, so the remaining diagnostics are not attributed as pre-existing; targeted success is not a full PHPStan PASS.
- [x] Generated API client/typecheck 与 OpenAPI schema一致。**PASS（E5/E6）**：canonical generate/check 与 typecheck 通过，GET 使用生成 `PermissionPreviewEnvelope` data / `PermissionGrant` / role object types；POST 和 `/me.actions` string list 不变。nullable DTO 不是 live grant-null 证据。
- [x] `phpunit.mysql.xml` 没有修改默认 SQLite 测试环境；默认 `phpunit.xml` targeted suite PASS。**PASS（E1/E4，限定定向执行）**：专用 MySQL config 与默认 SQLite config 分离；root 显式 `-c backend/phpunit.xml` 的 216/2584 PASS；不是默认全 suite PASS。

---

## Execution Log

- 2026-12-02: 执行完成 Step 1–9 的 scoped implementation。基线 HEAD `7509cf9769b2b430d69934a56f5819aeccc07ead`。
- 2026-12-02: 用户要求合入 V2.7 专用分支；已在 `v27-iam-remediation` 提交 `67821ecb`（未 push）。
- Step 1 隔离 MySQL 8.4 harness：最终真实运行 PASS（run `bf2dcadcd6219799dfb2f632`，MySQL 8.4.13，UTC，REPEATABLE-READ，20 tests / 193 assertions，cleanup PASS）。
- Step 2 fresh/legacy deployment gate：fake-Docker guard PASS；隔离 MySQL 8.4 中真实 gate 先返回 `FRESH_EMPTY`，迁移后拒绝 182-table 存量 schema；未执行 `--reset`，未操作现有 `factoryhr`/PHPStudy 数据库。
- Step 3 IAM UTC date runtime contract：focused backend matrix PASS。
- Step 4 nullable DATE shadow/preflight/backfill：schema、fail-closed unit/feature tests 与 synthetic MySQL 8.4 rehearsal PASS；runtime 未切换。
- Step 5 Role row lock/reference writers：feature tests 与 synthetic MySQL 8.4 writer-first/delete-first concurrency PASS。
- Step 6 frontend server truth：6 files / 47 Vitest PASS，typecheck/lint/build PASS。
- Step 7 OpenAPI/generated/action checks：OpenAPI lint/validate/check 与 action parity PASS；生成 API artifact 当前。
- Step 8 focused MySQL acceptance：只证明本计划 synthetic scope；真实 source mapping/backfill/cutover、R08、E01–E32、21-module、full Playwright、gate:all 均 NOT RUN。
- Step 9 implementation/release docs：已追加实际证据与 remaining NO-GO/BLOCKED 状态。
- 必要测试 wiring：新增 dedicated `V27IamIntegration` PHPUnit suite，避免把既有完整 `tests/Integration` suite 中缺少测试 APP_KEY 的无关失败误报为本计划结果；新增共享 `RoleReferenceLock` contract/service 以落实计划的单一 Role 行锁协议。未增加产品语义范围。

## Plan Adjustments

暂无。若确定 MySQL concurrency test 必须改变 owner transaction boundary、OpenAPI 发生意外的非兼容变化、date shadow source mapping 需要新增持久 quarantine、或角色停用/公告访问产品语义必须改变，暂停并在此记录新发现、原计划、必要变更及影响，等待用户审批。

## 2026-12-03 Follow-up Step 8 Reconciliation (Asia/Singapore)

This is an appended current-status record for approved follow-up Steps 1–8. It does not replace or retroactively amend the historical 2026-12-02 execution entries above. The original plan's §5 checklist now carries an individual status and evidence pointer for each original item; only the supported scope is checked. Follow-up status distinguishes follow-up **R08** (runner identity verifier) from production migration/reconciliation **R08**.

- **Baseline / worktree:** requested baseline `c6dd60e1ebdc49afc40e589c1b01c3163e75b852`; unchanged at reconciliation start. Existing worktree was already dirty with unrelated source/docs/evidence changes and generated evidence directories. No staging, commit, push, merge, source changes, DB/Docker operation, or edits to other files were made for this reconciliation. Historical acceptance prose claiming that run's baseline/unstaged attribution is not independently proven; do not use it as proof that the run started at that HEAD. The exact repo-relative source hashes listed for post-correction run `9d371f2bb89ba6d9bc492eca` were independently checked against the present tree and match (exit 0). Run `6a4cfee0c95b4585479d4cbf` is preserved pre-correction history, not current-source proof. The runner captures neither runtime Git HEAD nor staged/dirty state; post-run HEAD observation does not establish those runtime facts.
- **Follow-up Steps/R-items:** Steps 1–3 recorded complete in the approved follow-up plan; fresh isolated MySQL acceptance and image/run-scoped setup for Step 3 evidence are in E1/E3. **Step 4 / R07 BLOCKED (observer denial confirmed)**: run `a1ac812fdffca248f916cc95` used the existing app account and was denied the required `performance_schema` columns with SQLSTATE `42000` / native `1142`; it failed closed and cleaned up. Actual service-role lock waits were not observed; raw/order outcomes and the latest service-suite exit do not establish real lock waiting. Evidence: `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt`. **Step 5 / R08 PASS**: exact expected 24-case manifest, 24 PHPUnit tests / 285 assertions, 0 faults, skips or incomplete; harness 16/0/0; cleanup PASS (E1). **Step 6 / R09–R10 PASS**: final-source MySQL identities prove unproven sentinel and active-day mismatch independently block with zero shadow writes (E1). **Step 7 / R11 PARTIAL/BLOCKED**: real role `valid_to=null`, generated DTO/schema and consumer behavior tested; real grant `valid_to=null` is BLOCKED by the existing `authority_bindings.valid_to NOT NULL` storage contract. No mock is live API evidence and no schema/writer change was made. POST preview and `/v1/me/permissions.actions` strings are unchanged. **Step 8 / R12 PARTIAL**: this append-only reconciliation records findings and limitations; it does not imply each original checklist suite passed.
- **Remaining current checks:** The latest final MySQL suite PASSes as stated above, but R07 remains blocked by the runtime observer denial.  E4–E7 record the post-correction focused gates and their exact scope. Full frontend suite, ordinary full-stack install, real-database/source reconciliation, production backfill/cutover, full `gate:all`, E01–E32, 21-module matrix and Playwright were not run. Post-correction full PHPStan remains FAIL with **26 diagnostics**; targeted analysis of the two corrected paths has **0 diagnostics**. No baseline run or pre-existing attribution was performed. Pint PASS is scoped to the fresh check over 13 current changed/new PHP paths; it is not repository-wide. See E4–E7 for exact boundaries.
- **Overall decision:** isolated synthetic MySQL evidence is not production data-owner approval. Real source mapping, restoration/recovery, reconciliation, backfill, runtime cutover and production GO remain **NO-GO / NOT RUN or BLOCKED** as applicable. No reset was performed; no persistent database was accessed.

## Plan Adjustments (follow-up reconciliation)

### PA-FU-GET-DTO — GET permission-preview schema and generated consumer

- **Original plan:** Step 7 in the approved follow-up plan expressly adds exact GET `/v1/users/{id}/permissions-preview` `grants` and role-object DTO schemas, regenerates and consumes typed UI data. The original implementation plan anticipated no Step 6 API change and prohibited undocumented contract expansion.
- **Confirmed adjustment:** Record the already-approved follow-up Step 7 change as a **GET-only** contract adjustment: document the existing `PermissionGrant` rows and role objects in OpenAPI, generate and consume typed DTOs in the existing preview UI, and retain compatibility members (`actions` as grant-object alias and string `action_codes`) as live API/contract evidence supports. This is not a new route, permission path, or authorization decision.
- **Scope boundary:** Do not modify the POST `/v1/system/authorization/preview-change` request/response or its authorization semantics; do not change `/v1/me/permissions.actions`, which remains a string list. `roles[].valid_to=null` is live-supported; `grants[].valid_to=null` is **not** currently producible by the persisted `authority_bindings.valid_to NOT NULL` schema and remains blocked. Do not change schema, writers or runtime, nor invent a mocked/null grant as proof.
- **Status/evidence:** Implemented and verified in follow-up Step 7 (E5/E6, and E1 `acceptance-evidence.txt` lines 40–52); contract/API tests 13/145, preview UI tests 25, generated contract/check and typecheck pass. Grant-null live coverage stays BLOCKED, not waived as PASS.

## Self-Review

- 代码缺口映射：部署门槛（Step 2）、日期运行时（Step 3）、shadow migration/preflight（Step 4）、CLI 与 owner reference writer（Step 5）、前端 server truth（Step 6）。
- 证据映射：隔离 runner（Step 1）、每个行为 RED/PASS、真实 MySQL date/concurrency（Step 8）、状态记录（Step 9）。
- 非目标映射：生产 apply/source data/production cutover 在 Global Constraints、Goal 和 Steps 4/8/9 多处明确禁止；PHPStudy/现有库清理未授权且不需要。
- 并行检查：Docker/部署与前端可在独立 worktree 并行；日期与锁改动共享服务文件必须串行；集成、生成和 release evidence 最后顺序执行。
- 没有将 MySQL 8.0、SQLite、unit mock、历史 PASS、dry-run exit 0、空映射计数或测试 fixture 作为生产 PASS。
