# Implementation Plan

> **For agentic workers:** 审批通过后，使用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 按步骤执行。以 `- [ ]` 跟踪任务；用户的审批和停点优先于技能默认流程。

**Goal:** 按批准范围完成 V2.7 IAM follow-up，逐项记录 PASS / BLOCKED / NOT RUN，并留下可独立复核的证据。验收值不能覆盖实际技术边界；Step 4 / R07 与真实 grant `valid_to=null` 覆盖有明确 blocker。

**Architecture:** 复用现有 IAM 授权、日期 mapper、事务及部署 DB gate，不新增授权路径。通过测试专用的两进程事务屏障和隔离 MySQL runner 验证数据与并发语义；以 OpenAPI 为唯一契约来源同步生成类型和预览消费者。

**Tech Stack:** Laravel/PHP、PHPUnit 12、MySQL 8.4/InnoDB、Docker Compose、Bash、OpenAPI 3.1、Vue 3/TypeScript、Vitest、pnpm。

**文档状态：已批准，执行结果已记录。** 用户已批准按本计划执行，并于 2026-12-03 批准 PA-3 停用 reset、授权安全范围内自主决策。Steps 1–3 完成；Step 4 / R07 BLOCKED；Step 5 完成；Step 6 / R09–R10 在最终源码隔离 run 通过；Step 7 的 DTO/type/consumer gates 完成，但真实 grant `valid_to=null` 受 NOT NULL storage 限制，覆盖 BLOCKED；Step 8 文档与证据已追加。生产 backfill/cutover NO-GO。用户随后另行批准提交与合并净化快照；不接触持久 DB。

## Global Constraints

- 基线：`v27-iam-remediation`，HEAD `c6dd60e1ebdc49afc40e589c1b01c3163e75b852`，已有未跟踪 `nul` 不触碰。使用现有 linked worktree；批准后重新检查状态，不覆盖其他人的修改。
- 遵守 `AGENTS.md` 的 TDD、授权不可绕过、单表单 writer、forward-only migration、合成数据和如实取证规则。能做 RED/GREEN 的先验证 RED 失败原因，再最小实现；不能跑的记 `NOT RUN` 或 `BLOCKED`，不得推断 PASS。
- [ADR-0043](../../adr/0043-v27-iam-binding-validity-utc-calendar-dates.md) 的 IAM 授权日期取服务端 UTC，范围 `[valid_from, valid_to)`；公司业务日期、MFA/session/token TTL 与时间戳存储规则不变。
- 只修改下列步骤列出的文件。发现新增文件、范围扩大、方案不符或必须安装/更新依赖时，先记入 `Plan Adjustment`，暂停并等待批准。审批前不执行 Laravel Boost 或其他依赖安装；执行前依据 `backend/AGENTS.md` 核对 PHP/Composer 与既有 Boost 状态，若必须新增依赖或生成文件，按此规则停审。
- 除非用户另行批准，不提交、不推送、不合并。若后续获准提交，先按仓库规则运行该范围的 gates；不因本计划而声明完整 `gate:all`、E01–E32、21 模块或完整 Playwright 为必跑验收。

## 1. Goal

**范围：** 修复预览 UTC 复核、DATE shadow 活跃日与环境校验、首次部署 gate；补真实 MySQL 日期负例与并发验证、runner 执行完整性、用户权限预览契约及本轮证据。

**不包含：** 生产 backfill/cutover、DATE NOT NULL 或运行时切换、修改已合并 migration、清理真实数据库、改动 staging 部署入口、改写角色/Workflow/Notice writer 或业务状态机、新增 API/能力、扩展 demo 生产权限。前端仅适配实际预览载荷，不添加客户端授权判断或改页面布局。

**成功标准（12 项追踪键）：**

| ID | 验收条件 | Step | 当前执行结果 |
| --- | --- | --- | --- |
| R01 | POST 预览授权复核使用 UTC；本地与 UTC 跨日时正确允许及拒绝。 | 1 | **PASS (scoped)**：Step 1 RED/GREEN 记录与 §5。 |
| R02 | DATE 候选用现有 mapper 对照当前 TIMESTAMP 运行时有效日；不一致即不可回填。 | 2 | **PASS (scoped)**：active-day mismatch、preflight/backfill fail-closed 与零写入验证；生产 runtime 切换不在本范围。 |
| R03 | preflight 的实际 MySQL session 为 UTC / `REPEATABLE-READ` 才读取源行；未知或不匹配即阻断。 | 2 | **PASS (scoped)**：latest final-source isolated run 7edd UTC/RR 与 session negatives PASS。 |
| R04 | backfill 在自身事务连接重新验证 UTC / `REPEATABLE-READ`，失败时不锁源表、不写 shadow。 | 2 | **PASS (scoped)**：session negatives、write-PDO identity 与零写入断言 PASS。 |
| R05 | 首次部署在 gate 前不拉起 API、worker、scheduler、nginx，不执行 migrate/install/reset。 | 3 | **PASS (fake-Docker gate scope)**：guard suite verifies order/failure closure；ordinary/demo install 未运行。 |
| R06 | 空库检测与 Laravel migrate 针对同一有效写目标；配置/实例/库身份无法验证时拒绝，reset 不绕过身份校验。 | 3 | **PASS (isolated)**：latest run 7edd fresh/existing gates 与 Laravel write-PDO identity PASS；reset 在 Docker 前拒绝。 |
| R07 | CLI、HTTP role binding、Workflow、Notice 两种先后顺序都证明同一 role 锁的真实等待、正确终态和无孤儿。 | 4 | **BLOCKED（已证实拒绝）**：run `a1ac812fdffca248f916cc95` 的现有 app account 对 `performance_schema` 所需列返回 SQLSTATE `42000` / native `1142`；未扩权、未使用替代等待证据。`7edd…` 的 8 个旧 service-writer 身份只证明串行结果，不是真实等待。 |
| R08 | 专用 MySQL runner 拒绝空、skip、incomplete、遗漏及错误测试身份；留存可核查的执行计数。 | 5 | **PASS**：latest final-source run `7edd9dabf9f9ca645f640bbd` exact24; 24 tests / 285 assertions, zero failure/error/skip/incomplete. Earlier 9d remains historical. |
| R09 | 独立 MySQL 8.4 未证实 2038 sentinel 负例：预检阻断且 shadow 不变。 | 6 | **PASS (isolated synthetic)**：final identity, distinct blocker and zero-write assertions in latest run 7edd. |
| R10 | 独立 MySQL 8.4 active-day mismatch 负例：预检阻断且 shadow 不变。 | 6 | **PASS (isolated synthetic)**：final identity, distinct blocker and zero-write assertions in latest run 7edd. |
| R11 | GET 用户权限预览的 grants、roles、兼容字段与 OpenAPI、生成类型、前端消费者一致。 | 7 | **IMPLEMENTED; live null coverage BLOCKED**：schema/types/API/UI align; real role null covered; grant null blocked by `authority_bindings.valid_to NOT NULL`. |
| R12 | 原计划清单逐项对证据更新，新运行 ID、source hashes、计数和报告可复核；生产迁移维持 NO-GO。 | 8 | **PASS (scoped)**：latest run 7edd records run-start HEAD/branch, staged/unstaged/untracked Git state, source hashes, exact counts and cleanup; it explicitly records DIRTY_NOT_A_CLEAN_COMMIT. Production remains NO-GO. |

## 2. Current Understanding

| 模块 | 数据流、触发点、消费者 | 本次影响边界 |
| --- | --- | --- |
| IAM 变更预览 | POST `/v1/system/authorization/preview-change` → `RequireCapability` 用 `Clock` 的 UTC 日期 → `AuthorizationPreviewController::preview()` → `assertPreviewAuthorized()` 用 `CompanyBusinessDate::today()` 按预览类型二次授权 → delta/blocker response。 | 只修 controller 二次授权；路由、middleware、能力集合和差量响应不变。 |
| DATE shadow | `iam:preflight-v27-dates` → `IamDateShadowPreflight::run()`/`inspect()` → 在事务中扫描 `user_roles` / `authority_bindings` / `roles`、映射与冲突检测 → 状态、行、聚合报告与 blockers → `IamDateShadowBackfill::apply()` 检查 READY、锁源行、核对 manifest/source hashes 后写 shadow。 | 现有回填契约、行锁和事务复用；未证明的映射继续阻断。`BindingValidity` 是现行运行时谓词，不改。 |
| 部署 | `docker_up.sh` 当前先完整启动栈，再可选 reset，再调用 `database_gate_preflight()`；root 查询只证明自身连接。Compose 应用加载 `backend/.env`，Laravel `config/database.php` 支持 `DB_URL`/`DB_SOCKET`，缓存配置也可能覆写目标。 | 调整首次部署入口及 gate helper；保持真实 runner 的隔离调用，`deploy_staging.sh` 不在范围。 |
| Role delete/writer | `RoleAdminService::delete()` 先锁 Role，再检查 Workflow/Notice 引用及当前 holder。CLI、`UserRoleBindingService::replace()`、Workflow `TemplateService::create()`、Notice `NoticeService::create()` 也锁同一 Role；后两者使用现有 role reference lock。 | 不改生产 writer。服务并发用例现有 writer-first 依赖 `SLEEP(2)`，delete-first 无事务重叠；与已有 raw 两连接用例互补，不替换 raw suite。 |
| MySQL runner | 专用 run-scoped Compose → DB 身份及环境校验 → gate 空库 → migration → 默认 `V27IamIntegration` → gate 拒绝存量 → 清理；现有 20 个展开用例，runner 仅依据退出码。 | 加执行清单和结果核验；默认 SQLite 配置不变，`MySql84` 仍只是基础设施验收。 |
| 用户权限预览 | GET `/v1/users/{id}/permissions-preview` → `PermissionPreviewController` → `PermissionProjection` → `grants` / `actions=grants` / `action_codes` / role objects → `SystemUsersPage.vue` 的 `resourceGet()` 去 envelope → `UserPermissionPreview.vue`。 | OpenAPI 目前缺 `grants`，roles 错为 strings，actions 过宽；组件丢弃角色对象。不同于 POST 变更预览，也不同于 `/v1/me/permissions` 的字符串 `actions`。 |
| 文档与证据 | 旧计划 §§5.1–5.7 未勾选，日志称 Steps 1–9 完成。旧 run `bf2dcadcd6219799dfb2f632` 为历史 synthetic run；对应完整 `.log` 被忽略，不能给新代码背书。 | 保留历史事实，补实际可跟踪证据与当前状态，不挪用 Step 16 证据。 |

**日期差异（必须在 RED 复现）：** `LegacyBindingDateMapper::legacyInstantIsActiveOn()` 用 `valid_to > dayStart` 比较旧 overlap，因此将 `2026-12-02 09:15:00` 向上取整到 DATE `2026-12-03` 时，当前检查会允许包含 `2026-12-02`。基线运行时 `BindingValidity::whereActiveOn()` 用 `valid_to >= nextDayStart`，`isActiveOn()` 用 `utcDate < date(valid_to)`，两者均排除 `2026-12-02`。ADR 中的历史 overlap 映射示例只对已证明的历史语义成立；此次已确认的验收基线是当前运行时，不能为保留原成功 fixture 而放行扩权。若遇到其他历史来源语义无法证明，分类为 review，不替来源猜测，不改 ADR 或运行时。

**变更预定范围：** Steps 1–2 修改 IAM controller、现有 mapper/shadow 服务与对应单元/feature；Step 3 修改部署脚本、Compose、README 和 fake-Docker 测试；Steps 4–6 修改测试 worker、集成用例和 runner；Step 7 修改 GET 契约及其消费者；Step 8 更新原计划、结果、清单、inventory 和本轮脱敏证据。具体路径见各 Step；实际触碰记录见 §4。

## 3. Implementation Steps

执行命令默认从仓库根运行；PHPUnit/Pint/Artisan 指令以 `(cd backend && ../.tools/php/php.exe …)` 表示此 Windows worktree 的 Bash 调用。独立 MySQL 只能由 `scripts/v27_mysql84_evidence.sh` 启动，禁止把普通本地 `.env` 或运行中的 Docker 项目当作测试目标。每完成一个 Step 立即更新 §4、§5 及 `Execution Log`；下列复选项是批准后执行动作，不是当前结果。

### Step 1 — 预览二次授权统一 UTC（R01）

#### Target

- `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`：构造器、`assertPreviewAuthorized()`。
- `backend/tests/Feature/IAM/V27PagePermissionApiTest.php`：沿用 `FrozenClock`、会话和已发布 capability fixture。

#### Current Behavior

同一 POST 中，middleware 和 controller 使用不同日期；该 controller 只有二次授权使用 `CompanyBusinessDate`。

#### Change

- [x] RED：固定 `2026-12-01T16:30:00Z`，在 `Asia/Shanghai` 已是 `12-02`。为路由 gate 提供跨两日有效的能力，单独为预览类型提供 `[12-01,12-02)` 能力，期望 200；另一个 actor 仅有 `[12-02,12-03)` 的二次能力，期望 403、不是在路由 gate 被拦。保持请求形状有效且断言二次授权结果。补 UTC 已翻日而公司当地尚未翻日的镜像用例（`America/Los_Angeles`、`2026-12-02T00:30:00Z`），防止只修一侧。
- [x] GREEN：在 `assertPreviewAuthorized()` 以现有 Clock 提供日期，删除该 controller 的未用 import/注入，不改其他消费者。

```php
$utcDate = $this->clock->now()->utc()->toDateString();
```

#### Reason

复核的是 IAM capability，不是公司业务时间；与 middleware 同一日期才能履行 ADR。

#### Risk

如果测试把二次 capability 与路由 capability 混成同一 grant，403 可能出自错误层；必须用分开的合法 fixture。

#### Verification

`(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27PagePermissionApiTest.php)`。RED 观察跨日反转，GREEN 全文件通过；通过 req/session fixture 验证未改路由授权或 POST 载荷。

### Step 2 — 映射对照现行有效日、验证事务 session（R02–R04）

#### Target

- `backend/app/Shared/Authorization/LegacyBindingDateMapper.php`：`verifyCandidate()`，通过最小方式给 preflight 调用明确的运行时语义，不创建第二 mapper。
- `backend/app/Shared/Authorization/IamDateShadowPreflight.php`：`run()` / `inspect()` / `mapRange()` / `sessionDetails()`。
- `backend/app/Shared/Authorization/IamDateShadowBackfill.php`：`apply()` 的事务入口。允许新增 `backend/app/Shared/Authorization/IamDateShadowMySqlSession.php`，只共享事务连接元数据读取和 blocker 分类，避免重复规则。
- `backend/tests/Unit/Authorization/LegacyBindingDateMapperTest.php`、`backend/tests/Feature/IAM/V27IamMigrationTest.php`、`backend/tests/Integration/IAM/MySql84DateShadowTest.php`。

#### Current Behavior

候选 RANGE 与历史 overlap 比较，不与当前 TIMESTAMP 运行时比较。预检已记录 session 字段却不 gate；回填拿 READY 结果后不检查自己的事务连接。

#### Change

- [x] RED：在 mapper 和 preflight 测试中固定 `valid_from=2026-12-01 00:00:00` / `valid_to=2026-12-02 09:15:00`，在覆盖首尾及相邻日期的窗口中，`12-02` 的目标候选与 `BindingValidity::isActiveOn()` 不同，断言 `ACTIVE_DAY_SET_MISMATCH`、不 READY。保留午夜、真 NULL、边界及已存在的未知来源规则。
- [x] GREEN：在 `mapRange()` 所用的现有 mapper 验证路径用 `BindingValidity::isActiveOn($legacyValidFrom, $legacyEnd, $date)` 对比 `$candidate->includesUtcDate($date)`；对真实 NULL 传 `null`，不构造假结束时间。保留有独立用途的历史 overlap 测试和分类，不把未知 sentinel 当真 NULL，也不改 `BindingValidity` 或扩大检查窗口。两种已知比较用途如果需要参数区分，在现有 mapper 中使用显式语义参数，不增加第二授权 evaluator。

```php
if (BindingValidity::isActiveOn($legacyValidFrom, $legacyEnd, $date)
    !== $candidate->includesUtcDate($date)) {
    return $this->review(self::REASON_ACTIVE_DAYS_MISMATCH);
}
```

- [x] RED：验证 MySQL time zone 非 UTC、isolation 为 `READ-COMMITTED`、元数据失败/缺失时，预检不读源表；以正常连接先得到真实 READY/manifest，再改变回填连接的 session 设置，断言从未发出源表 `FOR UPDATE` 或 shadow UPDATE。用已有 `QueryExecuted` 观察 SQL；无法读取元数据的分支可在 feature 用注入的连接故障测试，不算真实 MySQL 证据。测试在 `finally` 恢复会话。
- [x] GREEN：在各自事务回调中以同一 Laravel 写连接获取下列两项，使用同一连接继续源查询和写操作。元数据查询失败或不完整 → `MYSQL_SESSION_UNREADABLE`；不接受不确定的 `SYSTEM`：仅 `+00:00` / `UTC` 被接受，其他 → `MYSQL_SESSION_NOT_UTC`；非 `REPEATABLE-READ` → `MYSQL_SESSION_NOT_REPEATABLE_READ`。预检返回 `BLOCKED`、空 rows 和脱敏报告；回填返回 `BLOCKED`、零 writtenCounts；不记录 SQL 异常全文。SQLite 保留 synthetic 路径，不冒充 MySQL 验证。

```sql
SELECT @@session.time_zone AS session_time_zone,
       @@session.transaction_isolation AS transaction_isolation;
```

- [x] 将原 MySQL 成功 fixture 的 `valid_to` 改为语义一致的午夜；保留原非午夜值作为 Step 6 独立负例。既有短窗口、source hash、碰撞、未知行、manifest 完整性及写入原子规则不改。

#### Reason

仅看候选和历史 overlap 会放行额外授权日；仅看 runner 或早先预检的元数据无法保证回填事务的实际隔离与 TIMESTAMP 读取条件。

#### Risk

不能为了 GREEN 只改预期值或削弱旧 blocker。事务连接不得意外走读副本；如果发现实际 Laravel 事务属性与 session 声明可背离且无法在已有边界内确认，暂停更新计划，不静默放行。

#### Verification

`(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'LegacyBindingDateMapperTest|V27IamMigrationTest')`；真 MySQL session 正/反例随 Steps 5–6 的隔离运行验证。记录检查到的精确 blocker 和未查询源表/未写入断言。

### Step 3 — gate 先行并核实 Laravel 写目标（R05–R06）

#### Target

- `deploy/scripts/docker_up.sh`：启动顺序、fresh/demo 分支、one-off bootstrap；`--reset` 仅做 Docker 操作前的明确拒绝（PA-3）。`deploy/scripts/lib/database_gate.sh`：SQL、身份及结果解析。
- `deploy/compose/docker-compose.yml`：共用 DB env、仅 CLI 的一次性 bootstrap；允许新增 `deploy/scripts/lib/laravel_database_probe.php`，在同一应用镜像中读 Laravel 有效写 PDO 元数据，不注册新路由、不增加 Artisan 公开命令。
- `deploy/scripts/tests/docker_up_guard_test.sh`：记录 compose 调用顺序及注入 probe 结果；`README.md`：first-install、demo 限制及 reset 停用原因。
- `scripts/v27_mysql84_evidence.sh` 的 `run_real_database_gate()`：验证共享 helper 接口兼容，并通过 run-scoped integration-test image 运行同一 Laravel PDO probe；输出受限 metadata、source hash 覆盖 adapter。

#### Current Behavior

`build → full up → wait → optional reset → root empty-check → migrate/install`。DB gate 只识别 root client schema；未绑定实际 Laravel driver/实例，也未阻止应用进程先启动。

#### Change

- [x] RED：在 fake-Docker 记录命令流。对 existing、partial、query error/timeout、schema/driver/server UUID mismatch、Laravel probe 失败断言只能启动 MySQL，不启动持久应用服务/不存在 `migrate`、`hrms:install`、`DROP DATABASE`；覆盖同名 schema 不同实例、env/缓存覆盖及无效参数。fresh 断言 gate 后才有 migrate/install，且直到安装成功才有完整启动；模拟安装失败时无 full `up`。
- [x] GREEN：校验配置、输入及已有项目状态后，`compose up -d --wait --no-deps --no-recreate mysql`（以当前支持的 Compose 选项验证有界等待）；检查 root 目标表计数、migration 表、`DATABASE()` 和 `@@server_uuid`。在相同应用镜像与连接环境下使用只读 CLI probe（无 FPM、端口、depends-on 启动或 restart），由 Laravel 解析最终 default connection，取写 PDO，读取 `DATABASE()` 与 `@@server_uuid`；与 root 结果和预期 MySQL/schema 对齐。两端数据未知、解析不完整、缓存/覆盖无法排除即失败关闭。

```sql
SELECT DATABASE() AS database_name, @@server_uuid AS server_uuid;
```

- [x] 用同一 bootstrap 镜像/config 和 one-off 路径运行 probe、migration 与 install；pin `DB_CONNECTION=mysql`、`DB_HOST=mysql`、`DB_PORT=3306`、统一非空 `DB_DATABASE`，不能让 `DB_URL`、`DB_SOCKET` 或 config cache 污染门禁结论。不输出或抓取完整的 resolved env/probe exception；机器结果仅含必要元数据。通过 gate 后才可启动 install 所需的 redis/minio 等依赖，若确实需要；仍不得启动 `php-app`/`php-worker`/`php-scheduler`/`nginx`，直到安装成功并进入正常健康检查。
- [x] `--reset` 按 PA-3 在任何 Docker 操作前明确拒绝并退出非零；不得执行 DROP、启动服务或把 reset 失败误报为部署成功。普通和 demo 路径不得有 DROP。README 记录停用原因与未来恢复所需的可证明独占 disposable 生命周期。
- [x] 更新 README：fresh/install 调用顺序、覆盖策略、reset 限制、demo 需要明确 non-production 环境。保留已有 demo 拒绝 production 行为。不得宣称 staging 或直接 `compose up` 已受脚本 gate 保护。

#### Reason

空库检查必须发生在启动可消费任务的进程之前，并与实际写入目标一致；同名 schema 不能证明同一实例。

#### Risk

注意 shell 与 Compose `.env` 插值差异、缓存配置、只读 probe 的依赖、安装同时运行导致的竞态与错误输出泄密。不自动重建现有 MySQL 或重试到其它目标；若需要超出此文件范围来证明安全，先停审。

#### Verification

`bash -n deploy/scripts/docker_up.sh && bash -n deploy/scripts/lib/database_gate.sh && bash deploy/scripts/tests/docker_up_guard_test.sh`。覆盖上述正/负顺序和退出码；在 run-scoped 环境验证真实 fresh/existing SQL gate 与 probe 目标读取，不对生产 Compose/存量项目或真实 reset 做演练。若隔离 runner 只证明 SQL gate，分开记录，不能称为整栈启动验证。

### Step 4 — 两进程验证真实 Role 行锁竞争（R07）

**状态：BLOCKED。** 只读设计核验记录于 `.superpowers/sdd/iam-follow-up/step4-analysis.md`：现有 app account 是否可读取 `performance_schema.data_lock_waits/data_locks/threads` 尚无证据。未查询 grants、未运行并发用例，也未改 worker。必须在未来 run-scoped MySQL 中用当前 app credentials 证明精确 roles 目标 key 的阻塞/请求两连接真实等待；若不可观察，按计划保持 BLOCKED。不添加 `PROCESS`、不用 `INNODB_TRX`、不加 observer 服务/权限，也不以 sleep/processlist SQL 执行时间替代。

#### Target

- `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php`：两种顺序的两个测试方法、`writerKinds()`、case fixture 和 cleanup。
- `backend/tests/Support/MySql84/service_writer_worker.php`：真实入口与 test-only acquire/release；必要的 IPC 逻辑可放 `backend/tests/Support/MySql84/RoleLockBarrier.php`（仅测试使用）。参考 `backend/tests/Support/MySql84/concurrency_worker.php` 的消息协议，不更改 raw suite 或生产服务。

#### Current Behavior

writer-first 以 MyISAM trigger + `SLEEP(2)` 造窗口，delete-first 先提交后启动 writer；断言宽泛，HTTP 标签不走 kernel，Notice 用 `AllowAllAuthorizer`，CLI 可能污染共享 `SYSTEM_ADMIN` fixture。

#### Change

- [ ] 先建立失败标准：第二连接未实际等待指定 role 锁就不得通过；把现有用例的广义失败改成逐入口结果并验证 RED。保留 dataset 名称，便于 Step 5 核验。worker 以 Laravel `QueryExecuted` 精确匹配本例 role 绑定、FOR UPDATE 和活跃事务，取得锁后报告 connection id 并等释放消息；不能在回调内重复查询导致递归，先缓存连接 ID。另一个 worker 进生产入口前也报告独立连接 ID。

```text
ready(connection_id) → first locked(connection_id, role_code) → start second
→ parent confirms actual InnoDB lock wait on roles/target key between the two connections
→ release first → first result → second result → scoped DB assertions
```

- [ ] 首选在隔离 MySQL 的只读观察连接用 `performance_schema.data_lock_waits` / `data_locks` / `threads` 核对阻塞方和请求方 ID、`roles` 的目标 key（worker 已校验目标）。若使用同账户 process list，需要看到匹配目标 role SQL 和明确的锁等待证据，而非仅见 SQL 正在运行；若无法证明，不扩大业务账户权限、不用固定 sleep 代替，失败或 BLOCKED。等待使用明确截止时间；`finally` 释放或终止子进程，再做 fixture 清理。
- [ ] CLI 用实际 Artisan `iam:bind-role`。`RoleTemplateCatalog::find()` 只接受代码拥有的角色；CLI 保留可删除 catalog role（如 `SYSTEM_ADMIN`），仅在专用测试库串行独占：插入前断言该 role 和既有关联没有冲突，若已有则阻断，不覆盖/删除它。其它案例用唯一 role code；所有案例用唯一 actor/target/marker 和精确归属的清理条件。冻结或根据同一 UTC Clock 生成有效 fixture，避免跨日漂移。冲突 `SYSTEM_ADMIN` 槽位时，仅在隔离测试数据库用 `GET_LOCK()` 持有角色级命名锁完成检查/测试/cleanup；锁不可用则拒绝运行 CLI 案例；不得把测试改为不等价的伪角色，也不得删除既有角色或关联。
- [ ] HTTP role replacement 经 Laravel kernel 的注册路由，复用合成 session、CSRF、真实 MFA/capability 和 idempotency 等要求。Workflow/Notice 经实际 HTTP/CommandRunner 入口（Notice 为有效 employment 和 `engagement.notice.manage` 授权），不得用 `AllowAllAuthorizer`，不得把直接 service 调用标为 HTTP。删除方执行真实 `RoleAdminService::delete()`。
- [ ] writer-first：writer 提交，role 保留；绑定类 delete 精确为 `ROLE_IN_USE`，Workflow/Notice delete 精确为 `ROLE_REFERENCED`。delete-first：delete 提交，role 不存在；HTTP role replacement 拒绝 `ROLE_INACTIVE`，Workflow/Notice 拒绝 `ROLE_REFERENCE_INACTIVE`，CLI 用非唯一、非 PII 的标准化诊断确认 Artisan 输出属于“role missing/inactive/expired” ValidationException，断言失败退出码（CLI 未输出稳定 reason code，不改生产输出）。两种顺序按入口断言确切 owner 记录、binding/authority/auth_version 状态、无孤儿引用和无无关清理；deadlock/timeout/鉴权失败不能冒充预期领域拒绝。

#### Reason

同步顺序与实际锁等待是两个不同的验收条件；只有确认同一角色上的真实等待与精确终态，才能证明生产事务路径符合要求。

#### Risk

不要用假 `SYSTEM_ADMIN` role code 导致 CLI 在进入事务前失败。测试账号权限、HTTP fixture 和 InnoDB 可观察性是前置条件；若必须调整隔离 Compose 或生产 API 才能验证，记录 `Plan Adjustment` 并停审。

#### Verification

批准后通过隔离 runner 执行专用 suite，核对两个方法 × 四 dataset 的等待/提交/拒绝证据；保留 raw 两连接 suite 的 8 个展开用例。Step 5 gate 完成之前，不把旧 runner 的退出码视作最终验收证据。

### Step 5 — MySQL suite 核对用例身份和结果（R08）

**当前状态：已完成（2026-12-04）。** 独立 24-case manifest、运行时 JUnit 保存/严格身份 verifier 及 transport 验收已实现；self-test 13 strict transport cases PASS。最新最终源码 run `7edd9dabf9f9ca645f640bbd` 对 exact 24 identities、24 tests / 285 assertions、零 fault/skip/incomplete 核验通过。较早 run `9d371f2bb89ba6d9bc492eca` 保留为历史 checkpoint。该结果属于 follow-up R08，不证明 R07 实际锁等待。

#### Target

- `backend/phpunit.mysql.xml`：仅专用 MySQL 配置。
- `scripts/v27_mysql84_evidence.sh`：suite 参数、自检、JUnit 持久化、报告判定/source hashes；新增 `backend/tests/Support/MySql84/verify_junit.php` 和 `backend/tests/Support/MySql84/v27-iam-expected-tests.json` 存放可审阅的结果校验与独立预期清单。

#### Current Behavior

（历史基线）runner 当时只把 PHPUnit 退出码作为 suite 成功；原套件展开 20 条，尚无必需身份清单或 JUnit 结果证据。现况见本节 Change 与最终 execution reconciliation。

#### Change

- [x] RED：给 `--self-test` 加合成 JUnit 样本（正常、空、无文件、损坏 XML、错 suite、缺一例、同数量替换身份、重复、skip、incomplete、failure、error）；除正常样本外，每一种样本都必须返回非零。校验器按 class + method + dataset 名称核对唯一且完整的身份，而非仅用 `tests` 总数；拒绝失败、错误、跳过和不完整后才输出白名单计数/身份。解析 XML 不加载外部资源。先确认 PHP 8.4 runner 的实际 XML 字段，再保存身份，不能从同次运行的 JUnit 反生成期望清单。
- [x] GREEN：在允许的 suite 参数校验后执行下列 PHPUnit 命令；保留真实进程退出码。用隔离 runner 的专用证据挂载或等效拷贝机制，在容器退出/清理前取回 JUnit；对可公开内容做脱敏，原始含环境信息的日志不纳入交付。`MySql84` 只出具 infra 结论；误选或宽泛 suite 不得出具 `V27IamIntegration` PASS。

```bash
vendor/bin/phpunit -c phpunit.mysql.xml --testsuite V27IamIntegration \
  --fail-on-empty-test-suite --fail-on-skipped --fail-on-incomplete \
  --log-junit /tmp/v27-iam-junit.xml
```

- [x] 验收清单保留 `MySql84RoleReferenceDeleteConcurrencyTest` 的 2×4 展开和 `MySql84RoleWriterServiceConcurrencyTest` 的 2×4 展开；日期 suite 保留原 4 个身份、加 Step 2 的一条 session 条件数据驱动用例 × 2（non-UTC、non-RR），及 Step 6 两条负例，最终期望 **24** 个展开用例（8 日期 + 8 raw + 8 writer）。不可为了结果匹配删减必需测试；若为实现需要改变用例粒度，同时更新清单、计数并记录原因。summary 分开列出 PHPUnit tests/assertions/failures/errors/skipped/incomplete 和 harness counts。

#### Reason

非空、不跳过、没有遗漏的真实套件，才是确定性的验收证据；基础设施或 SQLite 的通过不可替代。

#### Risk

`tee` 成功不代表 PHPUnit 成功；只比对数量不防替换/重复；`run --rm` 会丢容器内文件。任何证据传输不应新挂载业务目录或改变资源隔离/清理标签。

#### Verification

`bash -n scripts/v27_mysql84_evidence.sh && bash scripts/v27_mysql84_evidence.sh --self-test`；Step 6 执行真实验收，必须有精确完整身份和数值，任何缺失为非 PASS。

### Step 6 — MySQL 8.4 日期负例与真实合成运行（R09–R10）

#### Target

- `backend/tests/Integration/IAM/MySql84DateShadowTest.php`：复用 `fixture()` 和 manifest helper；在 Step 5 的独立清单加入两个测试身份。
- 本轮隔离证据目录 `evidence/v27-iam-mysql84/<new-run-id>/`；只交付 §8 所定义的脱敏文件。

#### Current Behavior

未证实 sentinel 有 SQLite 基线测试而无专用 MySQL 负例；旧 MySQL 成功路径曾把非午夜结束推进一天，没有独立证明运行时 mismatch 失败。

#### Change

- [x] 新增 `test_sentinel_without_provenance_blocks_backfill_without_shadow_writes`：插入 `valid_to=2038-01-19 03:14:06`、真实非 NULL、无 provenance。断言 preflight 非 READY，blocker 为 `SENTINEL_WITHOUT_NULL_PROVENANCE`，调用 `apply()` 得到 BLOCKED 和零写；验证 `user_roles`、`authority_bindings`、`roles` shadow 列与调用前一致。
- [x] 新增 `test_active_day_mismatch_blocks_backfill_without_shadow_writes`：单独插入 `valid_to=2026-12-02 09:15:00`；以实际 TIMESTAMP 谓词确认 `12-02` 不 active，向上取整候选包含当天；断言 `ACTIVE_DAY_SET_MISMATCH`、回填 BLOCKED；检查三个表 shadow 未变且原始值未改。对两个负例区分 blocker，不能让缺 DDL、错误 DB/session 或空 fixture 提前触发而假绿。
- [ ] **PARTIAL / BLOCKED:** Final-source `V27IamIntegration` includes session negatives, strict identity gate and both date negatives (24/285 PASS); Step 4 actual service-writer lock-wait proof remains BLOCKED and is not implied by this run.

#### Reason

MySQL TIMESTAMP、隔离及行锁语义不能在 SQLite 或 mock 中被证明；负例必须确认实际存储和判定。

#### Risk

仅专用 run-scoped 测试库可写；真实 run 无法启动/验证隔离性时标 `BLOCKED`，不得改用业务数据库。

#### Verification

`bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`。记录新 run-id、MySQL 8.4 实际版本、UTC/RR、两个日期 blocker 与零写入断言、JUnit 的完整身份/计数及清理结果；只有真实执行完成且全部核验才记 PASS。

### Step 7 — GET 用户权限预览 DTO 与前端（R11）

#### Target

- `docs/openapi/openapi.yaml`：`PermissionPreviewEnvelope`、此 GET 所用的 grant 和 role schemas；`frontend/src/generated/api.ts` 只经生成器更新。
- `backend/tests/Contract/OpenApiSchemaContractTest.php`、`backend/tests/Feature/IAM/PermissionPreviewApiTest.php`。
- `frontend/src/modules/platform/components/UserPermissionPreview.vue`、`frontend/src/modules/platform/pages/SystemUsersPage.vue`、`frontend/tests/unit/userPermissionPreview.spec.ts`、`frontend/tests/unit/systemUsersPage.spec.ts`。

#### Current Behavior

（历史基线）GET payload 已含 role objects、grant rows、兼容别名及代码列表；当时 OpenAPI 类型不精确、UI 使用 `roles: string[]` 且 `resourceGet()` data 为 unknown。现况见本节 Change 与最终 execution reconciliation。

#### Change

- [x] RED（contract）：新增 schema 约束首次失败于 `Undefined array key grants`；feature payload 本来已包含目标行为，按最佳实践未伪造 RED。Vitest role-object 展示断言也先因角色对象未消费而失败。真实 API 覆盖九个 grant 字段、direct 来源 `source_role=null`/空 key、role 来源 code/key、`anchor_id` 整数或 null、date-only 日期、角色 `valid_to=null` 和 finite date、`actions === grants`、`action_codes` 字符串值与 wildcard true marker。**live grant `valid_to=null` 因 DB NOT NULL BLOCKED**，仅 OpenAPI nullable 声明保留，不将 mock fixture 当真实 API 证据。
- [x] GREEN：以一个 grant schema 引用描述 `grants` 与 `actions`；对 `roles` 使用对象 schema，保持实际字段 required 与 nullability。不改任何后端 payload 或 POST schema；本次不变更 `/v1/me/permissions` envelope，只检查仍兼容，特别是其 `actions: string[]`。

```yaml
grants:
  type: array
  items: { $ref: '#/components/schemas/PermissionGrant' }
actions:
  type: array
  items: { $ref: '#/components/schemas/PermissionGrant' }
action_codes:
  type: array
  items: { type: string }
```

- [x] `pnpm openapi:generate` 重新生成；在 `SystemUsersPage` 的 `resourceGet<T>` 使用生成的 `PermissionPreviewEnvelope` 据 `data` 派生的非空类型，在组件优先消费该生成类型和已有 UI 格式化逻辑。按 role code 识别、显示 name 和适用的日期，保留既有 loading/error/空状态，保留 getter 对未知或缺失值已有的边界防护。不把 `/me/permissions` 的共享 `PermissionProjection.actions` 改成对象。
- [x] 更新 Vitest fixture 为实际对象/ISO date，断言展示 role、grant 来源与有效期，并确认权限决策仍来自后端。执行 Step 8 时，在原计划 `Plan Adjustments` 记录此已确认的 GET DTO 补充，不改原 POST scope。

#### Reason

真实 JSON、OpenAPI、生成类型与消费者应一致，否则角色归属与授权来源即使存在也无法被正确显示。

#### Risk

避免复用错误的 `/me/permissions` `actions` 类型、把可空改成可省略或把历史 timestamps 填回 date-only 文档。生成差异只应对应批准 schema。

#### Verification

`(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter 'OpenApiSchemaContractTest|PermissionPreviewApiTest')`；`pnpm openapi:generate && pnpm openapi:check && pnpm openapi:validate && node deploy/scripts/openapi-lint.mjs`；`pnpm --dir frontend exec vitest run tests/unit/userPermissionPreview.spec.ts tests/unit/systemUsersPage.spec.ts`；运行 §5 的 typecheck、lint、build、capability/architecture 检查。

### Step 8 — 记录验收、文件、源代码与历史边界（R12）

#### Target

- `docs/superpowers/plans/2026-12-02-v27-iam-code-mysql84-implementation-plan.md`：§5 未勾项、历史执行日志旁的现状说明、`Plan Adjustments`。
- `docs/implementation/v27/implementation-result.md`、`docs/implementation/v27/release-checklist.md`、`docs/implementation/v27/utc-iam-consumer-inventory.md`。
- `evidence/v27-iam-mysql84/<new-run-id>/summary.txt`、`source-hashes.txt`、脱敏后的 `junit.xml` 或等价的 `test-results.txt`（完整身份及计数），以及用于复核 run-scoped gate/session/cleanup 的脱敏文本 `acceptance-evidence.txt`。实际文件名和 run-id 写入 §4，不改 `.gitignore`。

#### Current Behavior

旧 checklist 与执行日志不一致；本地忽略的 runner `.log` 不可作为仓库可复核结果。历史“无提交”描述与现有提交状态需要区分。

#### Change

- [x] 汇总 Steps 1–7 的新验证；在原计划每项后用实际输出定位其 `PASS`、`FAIL`、`NOT RUN` 或 `BLOCKED`，只勾已证实的项目。旧 run 保留为历史记录，不把 superseded/historical PASS 归给本次修复。在原计划记录 GET contract 调整及范围。
- [x] **PASS (provenance capture) / R07 remains BLOCKED:** latest final-source run `7edd9dabf9f9ca645f640bbd` captures run-start Git HEAD/branch, staged/unstaged tracked diff hashes and sanitized path IDs, untracked path/content hashes, source SHA-256, image identity, command, MySQL session, exact identities/counts/gates and cleanup. It explicitly records `DIRTY_NOT_A_CLEAN_COMMIT`; this is provenance of a dirty snapshot, not a clean-commit claim. No old hash or result was rewritten.
- [x] Source-matched final run `7edd9dabf9f9ca645f640bbd` was executed after the latest code/docs/runner changes; canonical OpenAPI and selected source hashes were independently checked (1,012 digest rows / 1,011 unique paths, zero mismatches). Run 9d remains an earlier checkpoint.
- [x] 刷新实施结果、release checklist 与 UTC inventory：区分最新执行状态和历史提交，不虚称本轮 commit/push；隔离 synthetic PASS 不代表生产数据审计、manifest、恢复演练或生产 cutover。真实 source mapping/backfill/runtime switch 继续 NO-GO/BLOCKED。
- [x] 仅将策略允许交付的证据列为新增；核对不被 Git 忽略、路径可追踪，删除输出中的凭据、真实标识、DB URL 和绝对用户名路径，不提交原始 `.log`。完成本文档的实改登记、checklist、Execution Log 和最终报告数据。

#### Reason

验证须可追溯到当前版本，且需要明确隔离测试、历史执行与生产放行的区别。

#### Risk

已有测试通过与工作区里有日志都不是当前提交证据。未经审批不得借此扫清其他 DOC 的历史待办或报告为全量验收通过。

#### Verification

`git diff --check`、`git status --short`、`git check-ignore --no-index <实际证据文件路径>`（交付候选应不匹配 ignore）；逐条核对实际 HEAD/source hash、计数、测试身份、文档链接和失败/未运行状态。所有证据必须来自真实命令输出，不以本计划表格代替。

## 4. Changed Files Tracking

本表登记 follow-up 实际变更的 tracked 源码、文档和可交付证据文件；各 Step 的 Target 是计划范围，不是变更声明。Raw runner logs、docker-info、ignored local handoff 均非交付文件，不能把 run directory 行解释为其中所有物件均已登记。保留的其他 run IDs 是历史执行记录，不作为当前交付物逐文件登记。每个 tracked deliverable 以仓库相对路径列入，Action 为 `Add` / `Modify` / `Delete`。

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md` | Add | 将已确认的 Mini Plan 转为正式执行文档、审批停点和留痕台账，并记录 Step 1–2 执行状态。 |
| `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php` | Modify | Step 1 二次 capability 复核统一使用 UTC 日期。 |
| `backend/tests/Feature/IAM/V27PagePermissionApiTest.php` | Modify | Step 1 验证 UTC/本地跨日正反授权。 |
| `backend/app/Shared/Authorization/LegacyBindingDateMapper.php` | Modify | Step 2 显式区分历史 overlap 与现行 runtime 有效日比较。 |
| `backend/app/Shared/Authorization/IamDateShadowPreflight.php` | Modify | Step 2 使用现行 runtime 语义且不合格 session 不读取源表。 |
| `backend/app/Shared/Authorization/IamDateShadowBackfill.php` | Modify | Step 2 在写事务自身连接验证 session 后才锁源表。 |
| `backend/app/Shared/Authorization/IamDateShadowMySqlSession.php` | Add | Step 2 共用 MySQL session metadata 与拒绝分类。 |
| `backend/tests/Unit/Authorization/LegacyBindingDateMapperTest.php` | Modify | Step 2 验证候选扩展现行 active day 会要求 review。 |
| `backend/tests/Feature/IAM/V27IamMigrationTest.php` | Modify | Step 2 验证 mismatch preflight、零 shadow 写入及一致成功 fixture。 |
| `backend/tests/Integration/IAM/MySql84DateShadowTest.php` | Modify | Step 2 为真实 MySQL session、事务边界和 active-day mismatch 负例提供测试。 |
| `README.md` | Modify | Step 3 描述首装 root/Laravel 目标校验、one-off 顺序、demo 与 reset 边界。 |
| `deploy/compose/docker-compose.yml` | Modify | Step 3 固定 DB 环境并提供仅 CLI 的 bootstrap，不提前启动持久应用进程。 |
| `deploy/scripts/docker_up.sh` | Modify | Step 3 首装 gate 前置、拒绝 reset、隔离 bootstrap 与最终持久服务启动。 |
| `deploy/scripts/lib/database_gate.sh` | Modify | Step 3 核对 root schema/server UUID 与 Laravel 有效写 PDO，失败脱敏关闭。 |
| `deploy/scripts/lib/laravel_database_probe.php` | Add | Step 3 读取 Laravel 最终 default connection 的实际写 PDO 身份，不新增路由或命令。 |
| `deploy/scripts/tests/docker_up_guard_test.sh` | Modify | Step 3 fake-Docker 命令流、负例、故障注入、并发捕获归属与信号覆盖；最终全套 exit 0（320 秒）。 |
| `backend/composer.json` | Modify | 已批准 PA-1 安装 Laravel Boost 开发前置。 |
| `backend/composer.lock` | Modify | PA-1 固定 Boost 及其开发依赖实际版本。 |
| `backend/AGENTS.md` | Modify | PA-1 Boost install 生成的 Laravel 指引。 |
| `backend/CLAUDE.md` | Modify | PA-1 Boost install 生成的 Laravel 指引。 |
| `backend/.mcp.json` | Add | PA-1 Boost install 生成的项目工具配置。 |
| `backend/boost.json` | Add | PA-1 Boost install 生成的安装配置。 |
| `backend/.claude/skills/deploying-to-cloud/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.claude/skills/deploying-to-cloud/reference/checklists.md` | Add | PA-1 Boost generated skill reference. |
| `backend/.claude/skills/infer-conventions/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.claude/skills/infer-conventions/references/checklist.md` | Add | PA-1 Boost generated skill reference. |
| `backend/.claude/skills/laravel-best-practices/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.claude/skills/laravel-best-practices/rules/advanced-queries.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/architecture.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/blade-views.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/caching.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/collections.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/config.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/db-performance.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/eloquent.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/error-handling.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/events-notifications.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/http-client.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/mail.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/migrations.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/queue-jobs.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/routing.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/scheduling.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/security.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/style.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/laravel-best-practices/rules/validation.md` | Add | PA-1 Boost generated Laravel rule. |
| `backend/.claude/skills/tailwindcss-development/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.claude/skills/testing-best-practices/SKILL.md` | Add | PA-1 Boost generated test skill copy. |
| `backend/.claude/skills/testing-best-practices/rules/assertions.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/endpoint-tests.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/finding-features.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/isolation.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/naming.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/performance.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/review.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/security.md` | Add | PA-1 Boost generated test rule. |
| `backend/.claude/skills/testing-best-practices/rules/test-data.md` | Add | PA-1 Boost generated test rule. |
| `backend/.grok/config.toml` | Add | PA-1 Boost generated configuration. |
| `backend/.grok/skills/deploying-to-cloud/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.grok/skills/deploying-to-cloud/reference/checklists.md` | Add | PA-1 Boost generated skill reference. |
| `backend/.grok/skills/infer-conventions/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.grok/skills/infer-conventions/references/checklist.md` | Add | PA-1 Boost generated skill reference. |
| `backend/.grok/skills/laravel-best-practices/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.grok/skills/laravel-best-practices/rules/advanced-queries.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/architecture.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/blade-views.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/caching.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/collections.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/config.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/db-performance.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/eloquent.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/error-handling.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/events-notifications.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/http-client.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/mail.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/migrations.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/queue-jobs.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/routing.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/scheduling.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/security.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/style.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/laravel-best-practices/rules/validation.md` | Add | PA-1 Boost generated Laravel rule mirror. |
| `backend/.grok/skills/tailwindcss-development/SKILL.md` | Add | PA-1 Boost generated skill copy. |
| `backend/.grok/skills/testing-best-practices/SKILL.md` | Add | PA-1 Boost generated test skill copy. |
| `backend/.grok/skills/testing-best-practices/rules/assertions.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/endpoint-tests.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/finding-features.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/isolation.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/naming.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/performance.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/review.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/security.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/.grok/skills/testing-best-practices/rules/test-data.md` | Add | PA-1 Boost generated test rule mirror. |
| `backend/tests/Support/MySql84/v27-iam-expected-tests.json` | Add | Step 5 static whitelist of 24 test identities. |
| `backend/tests/Support/MySql84/verify_junit.php` | Add | Step 5 strict JUnit identity/result verifier and self-tests. |
| `backend/tests/Contract/OpenApiSchemaContractTest.php` | Modify | Step 7 GET preview DTO/OpenAPI contract and `/me`/POST compatibility assertions. |
| `backend/tests/Feature/IAM/PermissionPreviewApiTest.php` | Modify | Step 7 real API coverage for grants, role sources, role null dates, wildcard and compatibility. |
| `docs/openapi/openapi.yaml` | Modify | Step 7 GET-only grant and role DTO schemas; `/me` and POST schemas remain separate. |
| `frontend/src/generated/api.ts` | Modify | Generated typed preview DTO from canonical OpenAPI. |
| `frontend/src/modules/platform/components/UserPermissionPreview.vue` | Modify | Consume generated DTO; display role name/code/date and typed grant/source details. |
| `frontend/src/modules/platform/pages/SystemUsersPage.vue` | Modify | Fetch preview with generated typed `resourceGet<T>` result. |
| `frontend/tests/unit/userPermissionPreview.spec.ts` | Modify | Use DTO role objects and date-only grant examples; verify role names/dates/details. |
| `frontend/tests/unit/systemUsersPage.spec.ts` | Modify | Verify typed server preview role and grant attribution rendering. |
| `scripts/v27_mysql84_evidence.sh` | Modify | Step 5 strict suite/JUnit/identity gate and sanitized evidence accounting. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/summary.txt` | Add | Pre-correction historical run summary; do not use as final-source proof. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/source-hashes.txt` | Add | Repo-relative hashes for the preserved pre-correction run. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/test-results.txt` | Add | Pre-correction exact PHPUnit identities and counts. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/acceptance-evidence.txt` | Add | Sanitized pre-correction provenance and later supersession; no automated Git-state proof. |
| `evidence/v27-iam-mysql84/6a4cfee0c95b4585479d4cbf/static-analysis-results.txt` | Add | Sanitized full PHPStan/Pint results for the pre-correction source checkpoint. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/summary.txt` | Add | Post-correction final-source MySQL 8.4 isolated run result and verified counts. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/source-hashes.txt` | Add | Post-correction run source hashes emitted by approved runner. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/test-results.txt` | Add | Post-correction exact PHPUnit manifest identities and counts. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/acceptance-evidence.txt` | Add | Sanitized post-correction run metadata, test counts, limitations and scoped verification. |
| `evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt` | Add | Fresh final-source regression, all-13-path Pint, targeted/full PHPStan and hash-preservation results. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt` | Add | Latest final-source isolated run: MySQL 8.4.13 UTC/RR, 24 tests / 285 assertions, harness 16/0/0, cleanup PASS. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/source-hashes.txt` | Add | Latest run source hashes and image identity. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/test-results.txt` | Add | Latest exact 24-identity JUnit result. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/git-provenance.txt` | Add | Run-start Git HEAD/branch, dirty counts and sanitized path/content hashes. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/mysql-preflight.txt` | Add | MySQL 8.4.13 / UTC / REPEATABLE-READ run identity. |
| `evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/acceptance-evidence.txt` | Add | Sanitized latest-run summary with explicit R07 non-proof. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/summary.txt` | Add | Observer-denial run result and cleanup status. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/test-results.txt` | Add | FAIL/phpunit_nonzero transport; no R07 identity pass. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/git-provenance.txt` | Add | Run-start provenance for observer probe. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/mysql-preflight.txt` | Add | Isolated MySQL identity used by the observer probe. |
| `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt` | Add | Sanitized app-account P_S denial: SQLSTATE 42000 / native 1142; R07 BLOCKED. |
| `scripts/tests/v27_mysql84_provenance_test.sh` | Add | Regression test for run-start provenance ordering and self-contamination. |
| `.superpowers/sdd/progress.md` | Modify | Append current follow-up status, superseding stale execution state. |
| `docs/implementation/v27/implementation-result.md` | Modify | Append dated follow-up implementation outcome, evidence and blockers. |
| `docs/implementation/v27/release-checklist.md` | Modify | Append scoped follow-up decision; production NO-GO unchanged. |
| `docs/implementation/v27/utc-iam-consumer-inventory.md` | Modify | Append current UTC shadow/session evidence and history boundary. |
| `docs/superpowers/plans/2026-12-02-v27-iam-code-mysql84-implementation-plan.md` | Modify | Append follow-up reconciliation without rewriting historical prior execution. |

## 5. Verification Checklist

本节所有实现验收项初始为 **NOT RUN**。执行者填写实际命令、退出码、结果摘要、运行 ID/证据路径后才可勾选；用例红绿结果分别记录。

### 5.1 主流程验证

- [x] POST 预览 UTC 正反授权，且 403 来源是预期的路由或二次授权层。
- [x] DATE 正常 UTC/RR READY → manifest/hash 校验 → 只回填 shadow；拒绝路径源值与 shadows 不变。
- [x] 隔离 MySQL fresh/现存 gate 与 Laravel write-PDO 身份真实通过（run `7edd9dabf9f9ca645f640bbd`）；普通/demo 部署入口仅 fake-Docker 验证，不声称真实 full-stack；四类 writer serial outcomes 与 R08 identity gate 已执行，**实际 role lock wait 仍 BLOCKED，见 Step4/R07**。
- [x] GET user permission preview DTO/OpenAPI/generated types/UI 消费者一致；contract/API 13/145、预览 UI 25 tests PASS。真实角色 null 日期 covered；grant valid_to null live coverage remains BLOCKED by authority_bindings NOT NULL (not waived).

### 5.2 关联流程验证

- [x] Focused regression verifies authorization/date paths and preview contract; `/v1/me/permissions.actions` remains string[]; POST contract unchanged. See combined 216/2584 and OpenAPI contract 13/145 evidence. Broader unrelated domain-date suite not implied.
- [x] Fake-Docker demo/reset boundary and SQL gate pass; reset refused before Docker. Latest final-source MySQL run `7edd9dabf9f9ca645f640bbd` verifies Laravel write-PDO/server/schema, fresh/existing gate and owned cleanup; 9d remains an earlier checkpoint. No ordinary full-stack deployment or staging was tested.
- [x] Raw lock suite exact identities remain in the final MySQL run; no production writer or one-writer boundary, POST contract, default SQLite configuration, or merged migration changed. This PASS does not establish observed lock waits.
- [x] `capability:audit`, `arch:test`, `pnpm actions:check` exit 0; detailed counts and remaining explicit write gaps recorded in Step 8 evidence.

### 5.3 边界情况验证

- [x] UTC midnight、午夜与非午夜结束、equal/inverted、真 NULL、未知 sentinel、active-day mismatch、normalized collision。
- [x] non-UTC、non-RR、元数据不可读、READY 后回填连接变化均阻断、零写入；SQLite 故障注入及 MySQL 8.4.13 session 用例各按自身证据边界记录。
- [x] Fake-Docker covers existing/partial/unreadable/timeout/identity mismatch/config overrides/cache and fail-closed no persistent-app/migrate path; reset rejects before Docker. Isolated run fresh/existing schema gates PASS. No real existing persistent workload tested.
- [ ] **BLOCKED / NOT PASS (observer denial confirmed):** run `a1ac812fdffca248f916cc95` used the existing application account against `performance_schema.data_lock_waits`, `data_locks` and `threads`; the required observation query was denied with SQLSTATE `42000` / native error `1142`. That run recorded harness 12 PASS / 1 FAIL / cleanup PASS and `phpunit_nonzero`; it did not execute or pass the R07 test bodies. Exact two-connection role-lock wait is therefore not observed, and app-account visibility is denied, not merely unproven. Fixture cleanup and exact empty/skip/incomplete/missing/substitute identity rejection are covered by the raw suite/verifier, but do not satisfy observed-wait acceptance. No `PROCESS`, `INNODB_TRX`, observer service/grant, sleep/processlist substitute or production-writer change was used.

### 5.4 Test

- [x] Steps 1–2 与 Step 7 contract/UI RED/GREEN 记录于本计划；`bash deploy/scripts/tests/docker_up_guard_test.sh` 与 `bash scripts/v27_mysql84_evidence.sh --self-test` 均 exit 0（原始 evidence/log 以 plan Execution Log 和 harness self-test 文本记录；Step 7 不再待办）。
- [x] Lead combined regression includes all named related IAM tests plus date/preview/API contract paths: **216 tests / 2,584 assertions PASS** (PHP 8.4.28; exact filter in original-plan E4). Workflow template writer suite was not separately included beyond the MySQL integration identities.
- [x] Real `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` final-source run `7edd9dabf9f9ca645f640bbd`: MySQL 8.4.13 UTC/RR, exact 24 identities, 24 tests / 285 assertions, zero fail/error/skip/incomplete, cleanup PASS. Run 9d is an earlier post-PHPStan checkpoint and `6a4...` remains pre-correction history; neither is superseded evidence for later runner/R07 changes.
- [x] Preview consumer Vitest suites 25 PASS; `pnpm openapi:check`, `pnpm openapi:validate`, `pnpm openapi:generate`, `node deploy/scripts/openapi-lint.mjs` PASS with 16 Redocly warnings.

### 5.5 Build

- [x] `VITE_API_MODE=http pnpm --dir frontend build` exit 0; existing >1200 kB chunk warning retained.
- [x] Isolated runner image built and executed; PHP 8.4 / pdo_mysql / pcntl available, server version MySQL 8.4.13 verified from actual connection in latest run `7edd9dabf9f9ca645f640bbd`; 9d remains historical.

### 5.6 Lint

- [x] Pint passed on 13 changed/new PHP files before the two-file correction, and scoped `pint --dirty --format agent` on both corrected PHP paths passed afterward; not a repository-wide Pint claim.
- [x] Frontend lint, shell `bash -n`, OpenAPI lint and final documentation `git diff --check` pass. ShellCheck unavailable; do not report it as PASS.

### 5.7 Typecheck

- [x] `pnpm --dir frontend typecheck` and `pnpm openapi:check` pass; generated API updated only through generator.
- [ ] **FAIL (not green):** fresh full PHPStan exit 1 with **5 diagnostics** in two unrelated Talent/Time files; none is on a changed path. No independent baseline comparison was run, so they are not labeled pre-existing and this is not a PASS. The 26- and 33-diagnostic reports are historical checkpoints.

全量 Playwright、E01–E32、21 模块矩阵、全量 `gate:all` 不作为本计划范围；真实生产 source mapping、备份恢复、reset、backfill、cutover 继续 **NOT RUN / BLOCKED**。

## Plan Adjustment

### PA-1 — Laravel Boost 仓库前置

- **原计划：** 只修改 Steps 明确列出的文件；审批前不安装依赖。`backend/AGENTS.md` 要求在修改 Laravel 应用前安装 `laravel/boost --dev`、运行 `boost:install` 并重新读取 AGENTS。
- **新发现：** vendor 目录内有 Boost v2.11.1 文件，但 tracked `composer.json` / `composer.lock` 没有依赖，当前 Composer autoload 无法加载 Boost provider；`.tools/composer.phar` 签名损坏，`.tools/composer2.phar` 可用。
- **原因：** 必须遵守 backend 的仓库应用前置规则并使其工具配置真正受锁文件和 autoload 管理。
- **新增范围：** 运行本地 Composer 2 执行 `composer require laravel/boost --dev`，随后 `php artisan boost:install` 并重新读取 `backend/AGENTS.md`；依实际生成结果更新本节和末尾 Changed Files Tracking。用户已明确允许为最佳结果修改其他文件，执行无需再次询问。不得改动真实数据库或生产部署资源。
- **状态：** 用户确认授权，继续执行。

R11 的 GET DTO 是原 Mini Plan 已确认范围；Step 7–8 负责在历史计划中记录其契约调整，不扩展到 POST 变更预览或无关接口。

### PA-2 — Step 2 有效事务隔离级别验证（已批准）

- **原计划：** Step 2 要求 preflight/backfill 在相应 MySQL session 使用 UTC 与 `REPEATABLE-READ`；backfill 自身事务内重新验证，未通过时不锁源表、不写 shadow。
- **新发现：** `@@session.transaction_isolation` 是会话默认值；MySQL 可用 `SET TRANSACTION ISOLATION LEVEL READ COMMITTED` 只改变下一事务，session 默认仍显示 RR。Laravel `DB::transaction()` 先开始事务再执行 callback，因此 callback 内只检查 session 属性不足以证明当前事务隔离级别。现有 `DatabaseTransactions` 隔离夹具亦不能模拟这个差异。`INFORMATION_SCHEMA.INNODB_TRX.TRX_ISOLATION_LEVEL` 可观察活动事务但要求 PROCESS 权限；不扩大 runner 权限。另补 finite 2038 sentinel 的显式 current-runtime mapper 测试；MySQL collision fixture `valid_to=2026-12-04 09:15:00` 必须用午夜边界避免 collision 前先成为 active-day mismatch。
- **调整原因：** 验证会话默认值之外，确保源读写使用有效的 RR 事务。不新增数据库权限。
- **批准范围：** 选项 A：拒绝外层 Laravel/PDO 事务；验证写连接 UTC/RR 后显式设置下一事务为 RR，再开启自己的事务并核对仍为同一连接。MySQL fixture 改为专用库验证后的精确清理；保持原用例身份计数，验证外层 RC 事务拒绝和正常 RR 路径。
- **状态：** 用户已批准 A，Step 2 恢复执行。

### PA-4 — R07 real-entrypoint contract（已批准）

- **原计划：** Step 4 要求 CLI、HTTP role binding、Workflow、Notice 都经真实入口并核验 idempotency 要求。
- **新发现：** 注册的 IAM `PUT /v1/users/{id}/role-bindings` 控制器直接调用 `UserRoleBindingService`，不是 `IdempotentCommand`，因此不能声称 IAM ledger idempotency。Workflow `createTemplate` 与 Notice `store` 经真实 `CommandRunner`，可以验证 ledger 重放。
- **批准范围：** IAM PUT 只验证注册 HTTP/kernel 路由、合成 session、CSRF、真实 MFA、capability、`expected_version`/`catalog_version` 和绑定 payload；明确不声称 IAM ledger idempotency。Workflow/Notice 必须经真实 HTTP/CommandRunner 并保留其 idempotency 验证。不得绕过授权、直写 catalog 表，或以直接 service 调用冒充 HTTP。
- **状态：** 已批准（2026-12-03）。批准不改变 R07 的真实锁等待门槛；observer denial 仍使 runtime R07 **BLOCKED**。

### PA-3 — Step 3 `--reset` 缺少可证明的独占边界（已批准停用 reset）

- **原计划：** Step 3 仅允许在目标身份、项目归属、独占隔离及无现有应用工作负载均可证明时执行 `--reset`；若现有项目元数据无法证明安全边界，保持拒绝并停审。不对真实部署或存量项目试跑 reset。
- **新发现：** `deploy/compose/docker-compose.yml` 的 `mysql-data` 是普通持久卷，`backend` 是普通 Compose bridge；没有初始化时建立的 disposable/独占归属凭据或与其他启动、连接动作协调的边界。项目、容器和卷的通用 Compose 标签能标识创建归属，不能证明该持久卷及 schema 可销毁、从未共享或没有其他写入方；Docker 状态检查也是会变动的快照。root 和 Laravel 的 `DATABASE()` / `@@server_uuid` 一致只证明连接目标相同，不授权销毁其数据。
- **调整原因：** 不能以 `--reset`、非 production、项目/库名匹配或一次无容器/无连接检查代替独占性证明；也不能自动停止其他工作负载或给既有卷补标后视为可销毁。
- **新增修改范围（已批准）：** 不新增文件，在 Step 3 原目标内让 `--reset` 在 Docker 操作前一律明确拒绝，本步不执行任何 DROP；继续完成普通和 demo 的 gate。若将来必须恢复可执行 reset，则需另行审批明确的自创建、可证明独占且协调并发的 disposable 生命周期，不对普通 reference Compose 持久卷追认归属。
- **状态：** 用户批准推荐方案并授权后续按最优方案自主决策（2026-12-03）；Step 3 恢复执行。只读检查及现有 fake-Docker baseline 已执行（通过）；此前未修改部署脚本、Compose 或测试，未执行真实 gate 或 reset。该段为批准时历史状态；现实现已在任何 Docker 调用前拒绝 `--reset`，最终 fake suite 已验证；真实隔离 PDO 证据随后在历史 run 9c4、较早 checkpoint 9d371f2bb89ba6d9bc492eca 及最新 run 7edd9dabf9f9ca645f640bbd 完成。此批准时快照不再表示待执行。

执行中若发现影响范围扩大、原计划不准确或需要额外文件，追加一条包含**原计划、新发现、调整原因、新增修改范围、待审批状态**的记录，暂停；收到明确确认后再更新 Step Target 并继续。未同意或跳过不代表允许变更。

## Execution Log

### Step 1 Completed

- **Modified:** `backend/app/Modules/IAM/Http/Controllers/AuthorizationPreviewController.php`; `backend/tests/Feature/IAM/V27PagePermissionApiTest.php`。
- **Changes:** 二次预览授权日期改用 Clock UTC 日期；移除未用业务日期注入。新增上海跨 UTC 午夜、上海本地将翻日但 UTC 未翻日及洛杉矶本地未翻日但 UTC 已翻日情形，路由 gate grant 与二次授权 grant 分离。
- **Verification:** RED `vendor/bin/phpunit tests/Feature/IAM/V27PagePermissionApiTest.php --filter=test_preview_secondary_iam_authorization_uses_utc_day_across_company_timezone_midnight`（1 failure：首个应允许 case 被 403）；GREEN targeted filter（2 tests, 22 assertions）；全文件（28 tests, 526 assertions）；`pint --dirty --format agent` passed。

### Step 2 Completed

- **Modified:** `backend/app/Shared/Authorization/LegacyBindingDateMapper.php`; `backend/app/Shared/Authorization/IamDateShadowPreflight.php`; `backend/app/Shared/Authorization/IamDateShadowBackfill.php`; `backend/app/Shared/Authorization/IamDateShadowMySqlSession.php` (Add); `backend/tests/Unit/Authorization/LegacyBindingDateMapperTest.php`; `backend/tests/Feature/IAM/V27IamMigrationTest.php`; `backend/tests/Integration/IAM/MySql84DateShadowTest.php`。
- **Changes:** 增加显式当前运行时 mapper 语义；preflight 使用 `BindingValidity::isActiveOn()`；preflight/backfill 共用 MySQL UTC/RR、活动事务拒绝、下一事务 RR 设置和同 PDO/context 校验。元数据失败/缺失、PDO 建立失败均脱敏阻断，MySQL 不触源表且回填零写；修复 preflight 异常回滚不影响调用方 SQLite 外层事务。MySQL active mismatch 与正常成功断言覆盖 source timestamp 不变、所有 DATE shadow、拒绝状态及零写入；添加 PDO-only 外层事务拒绝检查。未增加 PROCESS 权限或使用 `INNODB_TRX`。
- **TDD:** current-runtime mapper 有先失败后通过记录；活动日 mismatch preflight 有先失败后通过记录。新加故障/回滚回归用例运行旧代码时复现 PDOException 外泄和调用方事务被回滚，修正后通过。
- **Verification:** `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Unit/Authorization/LegacyBindingDateMapperTest.php tests/Feature/IAM/V27IamMigrationTest.php)` — 42 tests / 568 assertions PASS；故障/回滚重点测试 4/4、29 assertions PASS；`vendor/bin/pint --dirty --format agent`、PHP lint、`git diff --check` PASS。真实隔离 MySQL run `55d7c70055b871e11f632767`：MySQL 8.4.13、session UTC/RR、`V27IamIntegration` 24 tests/285 assertions PASS，runner summary 15 pass/0 fail/0 blocked、cleanup PASS；source hashes 与该次执行对应源码相符。另一个较早 run `4ec3034bf763d17af8db0904` 有一个 active-day manifest 测试错误，单独保留 FAIL 记录，不用于 PASS 声明。

### Step 3 Complete (gate scope)

- **范围更新 (PA-3):** `--reset` 在 Docker 操作前明确拒绝，不执行 DROP；普通/demo 继续实施 gate。
- **已执行:** 只读核对 Compose 持久卷/网络边界、现有 gate 实现及 fake-Docker baseline。`bash deploy/scripts/tests/docker_up_guard_test.sh` 在旧实现上通过（仅 baseline）。
- **README:** 将说明 `--reset` 停用原因、恢复条件和普通/demo 首装流程。
- **历史待完成项（已由下方最终记录 supersede）：** RED/GREEN fake-Docker 顺序、root + Laravel 写 PDO 身份探测、fresh/install 后启动顺序及真实 run-scoped SQL gate 验证。

Coding 收尾后提交 `# Implementation Result`：`Changed Files`（File/Change 表）、`Completed Steps`、`Verification Result`、`Remaining Risks`、`Final Summary`；末段说明完成内容、未改内容与是否符合原 Mini Plan。

### Step 3 final fake gate verification (2026-12-03)

- **PASS:** job `bash-4d8a4492084941cd`，私有 `TMPDIR`/`XDG_RUNTIME_DIR`，外层 600s bound，全套 `docker_up_guard_test.sh` 实际 exit **0**、320 秒；输出 `PASS: docker_up first-install guard scenarios (arguments, stages, secrets, parity, concurrency, signals)`。假 Docker 无真实资源。
- **Root cause / TDD:** 并发 contender 的断言错误地把仍存活 owner 的 private capture 视为自身泄漏，导致用例提前退出并遗留 blocked fake mutator；改为只拒绝本次 invocation 新增的 capture，并保留 owner lock、release 后有界等待。另显式复位额外字段 probe 故障状态；focused reset/root TERM 与完整 INT/TERM × ps/migrate/root-gate 信号矩阵 PASS。此前失败、取消日志仍保留，不追认为 PASS。
- **PASS:** Bash syntax、PHP probe lint、`git diff --check`；独立只读复核 `step3-review-new` 未发现 Critical/P1。最终进程检查无 suite、docker_up、fake Docker 子进程，私有目录无 lock/capture 残留。
- **历史状态（已 supersede）：** 当时新源码真实隔离 Laravel PDO probe 尚未运行；后续 run `9c4bfa2d671e4382b1e75254`、较早 checkpoint `9d371f2bb89ba6d9bc492eca` 和最新 run `7edd9dabf9f9ca645f640bbd` 已在批准的 runner 内完成 probe。真实 ordinary/full-stack first install 仍 NOT RUN；未触碰 reference/persistent DB。


#### Step 3 final execution log (2026-12-03, Asia/Singapore)

- **Fake-Docker RED/GREEN:** `bash deploy/scripts/tests/docker_up_guard_test.sh` historical attempts and root causes retained in `.superpowers/sdd/iam-follow-up/step3-report.md`; final private-run job `bash-4d8a4492084941cd` PASS / exit 0 / 320s. It verifies reset before Docker, freshness/identity failure closure, probe env pin, command ordering, failed mutator behavior, capture ownership, lock concurrency and cancellation.
- **Runner adapter RED/GREEN:** `bash scripts/v27_mysql84_evidence.sh --self-test` observed original RED before adapter; final no-Docker self-test passes six adapter checks plus full static harness. `bash -n scripts/v27_mysql84_evidence.sh`, PHP `-l` probe, and `git diff --check` pass. Review: `step3-review-new` no Critical/P1; detailed adapter result `.superpowers/sdd/iam-follow-up/step3-runner-probe-report.md`.
- **Real isolated acceptance:** `bash scripts/v27_mysql84_evidence.sh --run-id 9c4bfa2d671e4382b1e75254` exit 0, MySQL 8.4.13; UTC `+00:00`, session isolation `REPEATABLE-READ`; empty DB before migrations, app user unable to access `factoryhr`; root fresh gate and real Laravel PDO agree, Laravel probe PASS against integration-test image; migrations and `V27IamIntegration`: 24 PHPUnit tests / 285 assertions PASS; post-migration existing DB gate rejected (182 tables, migrations present), harness 16 pass / 0 fail / 0 blocked; final run-scoped container/volume/network/image cleanup PASS. Evidence directory `evidence/v27-iam-mysql84/9c4bfa2d671e4382b1e75254/` (summary, source hashes, root fresh/existing logs, runner log, cleanup). This does not prove production image or production Compose full-stack equivalence.
- No ordinary `docker_up.sh` real install, demo or reset was executed. No reference/persistent DB was accessed.


### Historical Step 4–7 preanalysis checkpoint (2026-12-03; superseded)

The analysis below records an earlier state before implementation of Steps 5–8. It remains historical context only; it is not current status. At that checkpoint R08 lacked a strict JUnit verifier/final run, R09/R10 lacked final-source execution evidence and Step 7 had partial API/UI checks. R07 and live grant-null remain unresolved blockers below.

### Final Steps 4–8 execution reconciliation (2026-12-04, Asia/Singapore)

- **Step 4 / R07 — BLOCKED (observer denial confirmed):** Isolation run `a1ac812fdffca248f916cc95` used the current app account before fixture creation to read the requester/blocker columns across `performance_schema.data_lock_waits`, `data_locks` and `threads`; MySQL denied it with SQLSTATE `42000` / native `1142`. The run therefore failed closed (`R07_OBSERVER_DIAGNOSTIC=SELECT_DENIED`, `phpunit_nonzero`) and cleanup passed. No actual service-writer wait on the target role key was observed. Serial outcomes—including the 8 existing service-writer identities in final-source run `7edd9dabf9f9ca645f640bbd`—do not satisfy this criterion. No privilege expansion, `PROCESS`, `INNODB_TRX`, observer sidecar, sleep/processlist substitute or production-writer refactor was introduced. Evidence: `evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt`; that directory's raw logs and docker-info remain non-deliverable.
- **Step 5 / R08 — PASS:** Independent 24-case expected manifest, strict JUnit and transport verifier, runner result gate and self-tests are implemented. Self-test verifies exact identities, XML rejection and 13 strict transport cases. Final MySQL run verified 24 exact identities with 24 tests / 285 assertions and zero failures, errors, skips or incomplete tests.
- **Step 6 / R09–R10 — PASS (isolated synthetic):** Final identities include sentinel-without-provenance and active-day-set mismatch negatives. They require distinct blockers, BLOCKED backfill and unchanged source/shadow columns in all three tables. This is not production mapping approval.
- **Step 7 / R11 — implemented; live grant-null BLOCKED:** Canonical GET grant/role DTO schemas, generated API types, backend contract/API assertions and typed preview consumers are implemented. Real API covers direct/role provenance, date-only values, wildcard marker, `actions === grants`, `action_codes`, compatibility and actual role null-end-date. `/v1/me/permissions.actions: string[]` and POST payload remain unchanged. Storage `authority_bindings.valid_to NOT NULL` prevents live `grants[].valid_to=null`; nullable schema/UI fixtures are not live API proof.
- **PHPStan correction:** In `V27IamMigrationTest.php`, SQLite metadata-query failure injection is SQL-dependent while retaining transaction-preservation assertions. In `verify_junit.php`, only redundant transport predicates were removed; iterable PHPDoc and a schema-version mutation case were added. No suppression or assertion weakening. Focused migration test: 26 tests / 128 assertions PASS; verifier self-test: 13 strict transport cases PASS.
- **Final-source isolated MySQL run:** `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration`, latest run `7edd9dabf9f9ca645f640bbd`, exit 0. MySQL 8.4.13, UTC `+00:00`, isolation `REPEATABLE-READ`; exact 24 identities / 24 tests / 285 assertions / zero failures, errors, skipped or incomplete. Harness 16 PASS / 0 FAIL / 0 BLOCKED; fresh/existing gates, integration-image Laravel write-PDO target agreement and run-owned cleanup PASS. Evidence files: `summary.txt`, `source-hashes.txt`, `test-results.txt`, `acceptance-evidence.txt`, and `static-analysis-results.txt` in that run directory. No ordinary deployment/full-stack or production-image parity claim.
- **Superseded evidence:** Run `6a4cfee0c95b4585479d4cbf` and its 33-diagnostic static report are pre-correction history; verifier source hash changed in the PHPStan fix. Its immutable hashes were not rewritten. Run 9d includes corrected sources and its manifest hashes match the current selected tree. Runner does not capture execution-time Git HEAD or staged/dirty state; post-run HEAD observations do not prove those runtime facts.
- **Fresh scoped gates:** Backend regression 216 tests / 2,584 assertions PASS; verifier self-test PASS; Pint exit 0 for 13 explicitly selected changed/new PHP paths; targeted PHPStan on two corrected paths exit 0 / zero diagnostics. Full PHPStan remains FAIL, exit 1 / 26 diagnostics; no independent baseline run, so findings are not labeled pre-existing. Exact sanitized report is linked above.
- **Step 8 / R12 — PASS (scoped provenance):** Plan, tracked progress, Changed Files, result/release/inventory docs and selected sanitized evidence have been reconciled. Latest run 7edd captures run-start HEAD/branch, staged/unstaged/untracked Git state and source hashes; it explicitly records `DIRTY_NOT_A_CLEAN_COMMIT`. Ignored `.superpowers/sdd/iam-follow-up` files and raw runner logs are not tracked deliverables. This provenance PASS does not close R07 or production NO-GO.
- **Scope boundary:** Production NO-GO. No persistent/reference DB, ordinary deployment/demo/reset, production mapping, backup/restore, backfill/cutover, full `gate:all`, E01–E32, 21-module matrix or full Playwright was run. No commit, push or merge.
