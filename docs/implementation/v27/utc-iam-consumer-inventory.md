# UTC IAM 日期消费者清单（只读扫描）

扫描基线：`v27-iam-remediation` HEAD `46dccb38318a237b8d810830d7fc874b69496f40`。
扫描结果由已独立执行的只读inventory提供；未在文档创建时改应用代码。

## 规则调用面

`BindingValidity::whereActiveOn/isActiveOn/dayStart/nextDayStart`：34处调用、17个PHP文件，不含helper定义。

| 类别 | 路径与位置 | 当前职责 / as-of 来源 |
|---|---|---|
| Shared | `backend/app/Shared/Authorization/BindingValidity.php:18-46` | 时间戳区间与传入日期UTC日窗口重叠；当前使用 `[dayStart,nextDayStart)` |
| Shared | `Authorization/BindingGrant.php:26-29` | 内存权限快照调用 `BindingValidity::isActiveOn`，日期显式传入 |
| Shared | `Authorization/AuthorizationSnapshot.php:160` | replay复制当前日有效direct grant |
| Shared | `Authorization/RoleAuthorityPlanner.php:35-53` | current user-role按UTC `Clock::now()->toDateString()`；Role `expires_at` 额外按精确 `$now` |
| IAM authorization | `Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php:58` | runtime binding读取，date来自authorizer |
| IAM authorization | `Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php:29` | principal adapter binding读取，date显式传入 |
| IAM authorization | `Modules/IAM/Authorization/PermissionProjection.php:252-260,291` | role/direct permission projection用UTC日窗口；角色expiry精确now |
| IAM middleware/auth | `Modules/IAM/Http/Middleware/RequireCapability.php:87-100`; `Modules/IAM/Auth/CapabilityAuthorizer.php:571` | route与runtime使用UTC current date |
| IAM guard/service | `Modules/IAM/Services/AdminProtectionGuard.php:184,540,599-610,629,644,687-706,757-772` | last-superadmin/角色保护以UTC日期；Role expiry精确now |
| IAM service | `Modules/IAM/Services/AnchorCoverageService.php:47,97,116-120` | 角色/绑定coverage用UTC日期；Role expiry精确now |
| IAM service | `Modules/IAM/Services/MfaPolicy.php:46-60` | sensitive permission grant date用UTC当前日；挑战TTL为instant另行计算 |
| IAM audience | `Modules/IAM/Services/EloquentUserAudienceDirectory.php:42,57,83-86` | role audience date由caller传入；调用方目前常传CompanyBusinessDate |
| IAM assignee | `Modules/IAM/Services/IamAssigneeDirectory.php:47` | role assignee date显式传入，调用链需检验UTC |
| IAM controllers | `Modules/IAM/Http/Controllers/AccessReviewController.php:43,58`; `Modules/IAM/Console/Commands/AccessReviewCommand.php:43,58` | current access review用UTC Clock date |
| IAM controllers | `Modules/IAM/Http/Controllers/AuthorizationPreviewController.php:494-511,646-655` | preview bindings用UTC日期predicate；Role expiry当前精确now；其他current role query也需改 |
| IAM controller | `Modules/IAM/Http/Controllers/MeController.php:46-51` | 当前role列表用UTC日 |
| IAM controller | `Modules/IAM/Http/Controllers/UserAdminController.php:656-664` | 用户能力查询UTC日 |
| IAM CLI | `Modules/IAM/Console/Commands/SyncCatalogCommand.php:1632-1639` | direct binding reduction用UTC当前日 |

## IAM raw exact-instant readers（当前需对齐的授权日期判断）

下列读取绕过日期helper、直接timestamp比较`$clock->now()`或`$now`；需逐处确认是否是在问“当前角色日期有效”而不是技术instant expiry。

- `Modules/IAM/Http/Controllers/UserAdminController.php:83-119`：用户列表role filter和serialized角色行以`valid_from <= $now < valid_to`；不含role expiry filter。绑定写入/response另见`:281-338,371-461`。
- `Modules/IAM/Http/Controllers/AuthorizationAdminController.php:115-137`：role member counts/current assignment；`:218-238` direct binding列表active；`:295-299` SoD direct binding查询。
- `Modules/IAM/Http/Controllers/AuthorizationPreviewController.php:507-511,993-1011`：role expires精确now；用户角色ids精确now。
- `Modules/IAM/Services/PagePermissionService.php:554-567,768-782`：page/capability impact current-role查询。
- `Modules/IAM/Services/PermissionAdminService.php:550-573,714-803`：capability impact及role/direct绑定相关用户查询。
- `Modules/IAM/Services/RoleAdminService.php:195-221`：role delete in-use predicate仅valid_to>null/now，不检查valid_from；需改为active-or-future references语义，role delete锁审另见并发任务。
- `Modules/IAM/Console/Commands/BindRoleCommand.php:67-74`：idempotent already-bound只检查valid_to，不检查from。
- `Modules/IAM/Console/Commands/VerifySuperadminCommand.php:43-80`：last-admin role与wildcard/concrete绑定检查精确now。
- `Modules/IAM/Console/Commands/SyncCatalogCommand.php:1586-1620`：role expiry/assignment起止精确now；同命令direct bindings又走BindingValidity `:1632-39`。
- Role expiry夹断/资格：`PermissionProjection.php:244-260`; `RoleAuthorityPlanner.php:37-53,248-262`; `AdminProtectionGuard.php:590-610,687-706`; `AnchorCoverageService.php:95-108`; `AuthorizationPreviewController.php:494-511,540-547,581-598`; `UserAdminController.php:309-333,391-413`; `SyncCatalogCommand.php:1586-1594`。会话/MFA/token expiry精确instant是非目标，须留着。

## Writers, validators, casts and serializers

- `UserAdminController.php:281-338,371-461`：UserRole写入。Laravel validator只用通用`date`，之后输入被parse并`startOfDay()`；Role expiry被精确instant截断。返回UserRole timestamp ISO8601Z：`:113-120`。
- `AuthorizationAdminController.php:241-252,314-354`：AuthorityBinding写入。通用`date` rule、解析到UTC day start后写timestamp。
- `BindRoleCommand.php:59-64,82-121`：start用UTC `startOfDay()`，end为瞬时日期加天。
- `SeedDemoCommand.php:137-150,169-200`：seed binding timestamp canonical day start。
- `AuthorizationMaterializer.php:214-249`：role-derived authority写入由Planner rows得出。
- `AuthorizationSnapshot.php:156-209`：direct binding generation replay复制源起止值。
- `RoleAdminController.php:30-53`; `RoleAdminService.php:43-81,137-152,463-475`; `Role.php:31`：Role expiry validator目前为通用`date`，模型cast `immutable_datetime`，serialized为ISO8601Z；普通create/copy写入具体expires_at timestamp。
- `SeedRolePresetsCommand.php:63-83,125-134`：preset expiry null。
- `UserRole.php:45-46`; `AuthorityBinding.php:65-66`; `Role.php:31`：当前timestamp均cast immutable_datetime；authority valid_to为非null类型。
- `EloquentAuthorityBindingRepository.php:61-72` cache value存UTC datetime strings；`PermissionProjection.php:218-233,393-403`输出role/bindings ISO8601Z；Admin role list serializes expiry/time ISO；这些需在date schema切换后输出严格date。
- 新Web IAM日期输入必须明确拒绝RFC3339/offset，不靠`Carbon::parse()`截日期；step10新binding route现未注册。

## IAM audience/assignee使用People日期边界

- `CompanyBusinessDate.php:22-39` 根据company profile timezone读取业务日；它不是部署服务器UTC日期。
- 公告 caller常传CompanyBusinessDate：`NoticeService.php:37`、`NoticeGovernanceService.php:183`等；`EloquentUserAudienceDirectory`对IAM role binding使用该值。IAM role recipient/assignee资格应改为server UTC as-of。
- People employment/contract仍使用原SQL DATE和其owning算法；仅IAM用其判断当前employee linkage/role audience/assignee时给owner query传server UTC日期。新增测试应固定server Clock为UTC日D而profile本地calendar为D±1，验证IAM判断以UTC为准但People DATE边界逻辑本身未改。
- Reporting explicit `as_of`通过`BusinessDateRule`/`CompanyBusinessDate`有独立合约，不在本次一概替换。

## 明确排除的非IAM DATE列

- Organization migration `2026_11_23_000010_create_organization_tables.php:38-39,56-57,77-78`中org units/closure/positions valid_from/to是DATE；继续其原business date规则。
- People migration `2026_11_23_000011_create_people_tables.php:43-46,68-69,117,131-132`中employment/assignment/employment_user_links/document expiry是DATE；列类型、owner writer和业务端点不改。只对调用IAM资格查询的current as-of选择UTC。
- Workflow delegated DATE、Payroll有效日与所有非IAM业务Date字段不因通用搜索`valid_from`/`valid_to`被改。这份inventory按IAM表/model/调用链列入，不以字符串泛搜作为变更清单。

## 更新验证规则

实现阶段必须按每个以上raw reader所在方法增加同一FrozenClock矩阵测试；记录那些用于session/MFA/token/技术TTL的精确instant比较为retained exceptions。新增或迁移失败必须标`FAIL/BLOCKED/NOT RUN`，不得把本只读inventory称为代码已修复。


## 2026-12-02 implementation status update

- IAM role-binding write APIs now accept strict UTC calendar dates (`YYYY-MM-DD`) only; `valid_to` is exclusive, `null` is unbounded, and same-day finite ranges are rejected.
- The application stores those calendar boundaries in the existing UTC-midnight timestamp columns; no destructive column rewrite was performed.
- `LegacyBindingDateMapper` retains the old instant-overlap predicate only inside the migration-equivalence analyzer. Runtime authorization uses `BindingValidity` date-window semantics.
- The frontend role and user drawers use strict `type=date` controls and do not send `datetime-local` values or end-of-day sentinels.
- ADR-0043 DATE shadow columns, production cutover, real source-row mapping and MySQL 8.4 RR/lock evidence remain **BLOCKED / NOT RUN**. This update does not claim DATE shadow implementation.

## 2026-12-02 coding-execution update

This update records the scoped code execution on the `v27-iam-remediation` worktree. The worktree HEAD remains `7509cf9769b2b430d69934a56f5819aeccc07ead`; the changes described here are uncommitted.

- Runtime IAM consumers now use the server UTC calendar date for binding windows and role expiry. `BindingValidity` is the shared date predicate; temporary role expiry is interpreted as the first invalid UTC date, including legacy non-midnight TIMESTAMP rows.
- `PrincipalResolver` resolves employment linkage with the UTC date. Notice audience/authority code separates the company/domain `businessDate` from the IAM UTC authorization date; People/Organization/Engagement business-date rules remain unchanged.
- Role lists, projections, previews, SoD/last-admin checks, CLI verification, impact queries and snapshot replay use date semantics rather than exact `now()` comparisons.
- The frontend consumes server action/risk metadata, recursive menu directories and per-grant projection source metadata without adding client authorization decisions.
- The additive nullable DATE shadow migration and read-only preflight service are present. The preflight reports mappings, collisions, sentinel/non-midnight blockers and source hashes without printing PII. The backfill service requires a complete explicit manifest, revalidates source hashes and performs a zero-write failure on unknown rows or collisions.
- OpenAPI role expiry, user-role binding, direct binding and projection validity fields use `format: date`; session/MFA/token/notice instants remain `format: date-time`.
- Dedicated MySQL 8.4 synthetic evidence: run `bf2dcadcd6219799dfb2f632`, MySQL `8.4.13`, UTC `+00:00`, `REPEATABLE-READ`, 20 tests / 193 assertions PASS. Evidence: `evidence/v27-iam-mysql84/bf2dcadcd6219799dfb2f632/`.

Still **BLOCKED / NOT RUN**: approved real source-row manifest and owner mapping, production DATE backfill/cutover, NOT NULL tightening, runtime DATE switch, backup/restore rehearsal, R08 business reconciliation, production `iam:migrate-v27 --apply`, full E01–E32, full Playwright and `gate:all`. The DATE columns are shadow-only and runtime remains on the existing timestamp columns.
