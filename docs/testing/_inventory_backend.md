# FactoryHR 后端全量静态盘点

> 盘点时间：2026-12-07 12:43 +08:00（2026-12-07 04:43 UTC）  
> 仓库：`D:\code\ai\factoryHR`  
> 约束：只读静态分析。未修改业务代码；仅新增本盘点文档。数据库只使用 SQLite `mode=ro` 读取 schema，未执行迁移或任何写操作。

## 0. 结论摘要

| 指标 | 数值 | 口径 / 证据 |
|---|---:|---|
| `/v1` 注册路由 | **447** | `php artisan route:list --path=v1 --json` + `backend/routes/api.php`；348 个唯一 path，method+path 无重复 |
| 路由方法分布 | GET 194 / POST 201 / PUT 10 / PATCH 24 / DELETE 18 | HEAD 被并入 GET 计数 |
| 后端代码模块 | **11** | `backend/app/Modules`；88 个 Controller 文件 |
| 能力（capability） | **204** | `CapabilityCatalog::build()`，全部 `ACTIVE`；18 个 `protected` |
| 能力元数据 moduleCode 桶 | **17** | 业务目录标签，不等同 11 个代码模块 |
| 内置角色模板 | **15** | `RoleTemplateCatalog` 实际 15 个；类注释“Fourteen”已漂移 |
| Public allowlist | **6** | `CapabilityAuditCommand::PUBLIC_ALLOWLIST`：health/live/ready、meta、auth/login、auth/mfa/challenge |
| 测试文件 / 测试方法 | **460 / 2448** | `backend/tests/**/*Test.php`；`public function test*` 计数，不是 PHPUnit assertion 数 |
| 数据表（不含 migration ledger） | **184** | 178 张 migrations 静态表 + 6 张动态 `stg_*`；SQLite 当前 schema 共 185 张（另含 `migrations`） |
| 二级唯一约束 | **141** | SQLite `PRAGMA index_list`，分布在 131 张表；另有 9 个主键 unique index |
| 实际数据库外键 | **12** | 13 个列映射；仅 10 张表有 DB FK；其余关系由 service/contract 逻辑维护 |
| 状态字段 | **100 列 / 92 表** | 列名为 `status`、`*_status`、`state`、`*_state` |
| OpenAPI 路径 / operation | **348 / 447** | `docs/openapi/openapi.yaml`；与注册路由 method+path 完全对齐 |
| 前端编译页面契约 | 38 pages / 31 action pages / 300 unique APIs | `docs/generated/registered-resources.json`；页面 API 全部能命中后端路由 |

**最重要的风险信号：**

1. 113 个已认证写路由没有 `csrf.header`；其中 101 个同时没有 `IdempotentCommand`（逐条见第 3 节路由表 Guards 列；第 8.2 有模块汇总）。
2. 32 个 controller 有显式请求校验的写路由，在 OpenAPI 中完全没有 `requestBody`；另有 19 个请求体是 `additionalProperties: true` 的自由对象。
3. `POST /v1/delegations` 与 `POST /v1/reporting/exports` 的 OpenAPI 字段名与 controller 校验不一致，生成客户端按 schema 调用会触发 422。
4. `recruitment/board|budget|reports` 在 `api.php` 中被重复注册；后两条覆盖前一条，导致 `recruitment.board.read` / `recruitment.budget.read` 成为无运行时路由的能力。
5. 15 个路由无法由任一普通内置角色模板覆盖全部所需能力，只有 `SUPER_ADMIN` 通配可达；其中包含薪资工资单、薪资参数、考勤导出、班次、休假 SELF 路由。
6. 184 张非 ledger 表只有 12 个实际 FK（13 个列映射）；绝大多数跨表关系没有数据库级引用完整性。

## 1. 盘点口径与证据

- 路由集合：以 Laravel 注册表为准，避免把 `foreach` 生成的 profile 路由漏掉；`backend/routes/api.php` 有 435 个字面 `Route::*` 调用点，循环展开并对 3 个重复声明去重后为 447 个 method+path operation。
- 契约：`docs/openapi/openapi.yaml` 的 348 个 path / 447 个 operation 与注册路由逐条对齐；本文章节的“响应主要字段”来自 OpenAPI 2xx schema，不把 OpenAPI 未写明的实际 controller 附加字段冒充为契约。
- 校验：`C:` 是 controller（含 `$this->helper()` 递归、FormRequest）源码中的 `$request->validate` 字段；`Q:`/`B:` 是 OpenAPI query/body 字段。`C` 与 `B` 不一致时必须按两端源码判断，不能只看其中一端。
- 角色：`G:` 是路由 middleware 的 anchor gate（无 anchor 参数时默认 `SELF`）；`A:` 是该路由所有 capability 在 `CapabilityCatalog` 中允许的 anchor 类型并集。普通模板角色列是“code 层面同时覆盖该路由所有 capability 的内置角色模板交集”，**不**再检查模板 grant 的 anchor 是否覆盖该 gate（anchor 由运行时 Authorizer 再判定）；`SA*` 是 `SUPER_ADMIN` 的 `*` 通配。
- 表：静态 migration 名称与当前 `backend/database/database.sqlite` 的只读 schema 交叉核对；动态 staging 表由 migration 的 `createStagingTable()` 创建，SQLite 中可实证。

主要源码证据：

- `AGENTS.md`、`backend/AGENTS.md`
- `backend/routes/api.php`、`backend/bootstrap/app.php`
- `backend/app/Console/Commands/CapabilityAuditCommand.php`
- `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`
- `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
- `backend/app/Modules/*/Http/Controllers/**`、`backend/app/Modules/People/Http/Requests/CreateEmployeeRequest.php`
- `backend/app/Modules/*/Services/*StateMachine*.php`、`backend/app/Modules/*/Enums/*.php`
- `backend/database/migrations/*.php`、`backend/app/Modules/*/Models/*.php`、`backend/database/database.sqlite`（只读 schema）
- `backend/tests/**/*Test.php`
- `docs/openapi/openapi.yaml`、`docs/generated/registered-resources.json`、`frontend/src/generated/pageActions.ts`、`frontend/src/modules/**`

## 2. Public allowlist（精确 6 条）

| Method | Path | 中间件 / 鉴权 | Controller |
|---|---|---|---|
| GET | `/v1/health` | 无 `auth.session`、无 capability | `HealthController` |
| GET | `/v1/health/live` | 无 `auth.session`、无 capability | `LivenessController` |
| GET | `/v1/health/ready` | 无 `auth.session`、无 capability | `ReadinessController` |
| GET | `/v1/meta` | 无 `auth.session`、无 capability | `MetaController` |
| POST | `/v1/auth/login` | public + `throttle:5,1` | `AuthController@login` |
| POST | `/v1/auth/mfa/challenge` | public + `throttle:5,1` | `MfaController@completeChallenge` |

> 文档漂移：根 `AGENTS.md` 的公开白名单文字仍写“`v1/health`, `v1/meta`”，但 `CapabilityAuditCommand::PUBLIC_ALLOWLIST` 及实际路由明确为上述 6 条。`HealthController` 另有 `/v1/health/live`、`/v1/health/ready`；`bootstrap/app.php` 还注册了 `/up`，它不属于 `/v1` 路由集合。

## 3. 全量 `/v1` 路由

列说明：

- `Method` 后 `⚠️` 表示 OpenAPI `deprecated: true`；当前共 11 条。
- `Capability` 是该路由 middleware 中全部 `capability:` 代码；多能力路由必须全部满足。
- `G`/`A` 见第 1 节；普通内置角色使用别名：SA=SUPER_ADMIN, SYS=SYSTEM_ADMIN, HRA=HR_ADMIN, ONB=ONBOARDING_CLERK, HRS=HR_SPECIALIST, REC=RECRUITER, PAYS=PAYROLL_SPECIALIST, PAYA=PAYROLL_APPROVER, ATT=ATTENDANCE_SPECIALIST, LM=LINE_MANAGER, EMP=EMPLOYEE, AUD=AUDITOR, TRN=TRAINING_ADMIN, BEN=BENEFITS_ADMIN, RPT=REPORT_VIEWER。
- Guards 仅列显式 middleware：csrf、mfa-enr、mfa-step、idem、throttle；`auth.session` 与 capability 不重复列出。
- Validation：`C=` 源码校验；`Q=` OpenAPI query；`B=` OpenAPI body。`B: **MISSING**` 表示 controller 有校验而 OpenAPI 没有 requestBody。路径参数已写入 Path，不重复列在 C/Q/B；数值型 `{id}` 多数由 `whereNumber()` 限定，`/auth/sessions/{id}` 用 ULID `[0-9A-Za-z]{26}`，`/system/field-policies/{field_key}` 使用 `.*`，其余 code/key 型参数由 controller/service 校验。
- Response 是 OpenAPI 首选 2xx 的 data 主要字段摘要；所有 JSON 成功/失败共享 `{code,message,data,request_id}` envelope，列表为 `{items,page,page_size,total}`，Projection 另含 `{as_of,freshness,source_hash,partial,partial_reason,drilldown}`。

> OpenAPI 2xx 响应 schema 质量：344 条能抽出具体字段，56 条为 `any`，36 条仅有 `object`，11 条无 2xx content。泛型结果不臆造字段；它们本身也是契约细化缺口。

### IAM / 身份与权限（87 routes；GET 32 / POST 35 / PUT 8 / PATCH 5 / DELETE 7）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| IAM-001 | GET | `/v1/access-review`<br>`AccessReviewController@show` | `iam.audit.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, AUD | csrf, mfa-enr | — | 200 {generated_at:string, unused_high_risk_bindings:array<object>, sod_risks:array<object>} |
| IAM-002 | GET | `/v1/audit/events`<br>`AuditQueryController@index` | `iam.audit.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, AUD | csrf | C: actor, action, result, from, to, page, page_size<br>Q: actor, action, result, from, to, page, page_size | 200 {items:array<{id:integer, user_id:['integer', 'null'], event_type:string, result:string, metadata:object, request_id:['string', 'null'], occurred_at:string}>, page:integer, pa… |
| IAM-003 | POST | `/v1/audit/events/export`<br>`AuditQueryController@export` | `iam.audit.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, AUD | csrf, mfa-enr | C: fields, fields.*, actor, action, result, from, to, page, page_size<br>B: fields, actor, action, result, from, to | 200 {fields:array<string>, rows:array<object>} |
| IAM-004 | POST | `/v1/auth/break-glass`<br>`BreakGlassController@activate` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf, mfa-step | C: approver_user_id, reason, scope, scope.*<br>B: approver_user_id, reason, scope | 201 any |
| IAM-005 | POST | `/v1/auth/break-glass/{id}/revoke`<br>`BreakGlassController@revoke` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {grant_id:integer, revoked_at:['string', 'null']} |
| IAM-006 | GET | `/v1/auth/csrf`<br>`AuthController@csrf` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {csrf_token:string} |
| IAM-007 | GET | `/v1/auth/events`<br>`AuthorizationAdminController@authEvents` | `iam.audit.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, AUD | csrf, mfa-enr | C: page, page_size<br>Q: page, page_size | 200 {items:array<{id:integer, user_id:['integer', 'null'], event_type:string, result:string, metadata:object, request_id:['string', 'null'], occurred_at:string}>, page:integer, pa… |
| IAM-008 | POST | `/v1/auth/login`<br>`AuthController@login` | — | PUBLIC | PUBLIC | throttle:5,1 | C: username, password<br>B: username, password | 200 {user:{id,username,email,is_privileged,mfa_enrolled,auth_version}, csrf_token:string, session:{id,mfa_verified,idle_expires_at,absolute_expires_at}} |
| IAM-009 | POST | `/v1/auth/logout`<br>`AuthController@logout` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {logged_out:boolean} |
| IAM-010 | POST | `/v1/auth/logout-all`<br>`AuthController@logoutAll` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {logged_out:boolean, sessions_revoked:boolean} |
| IAM-011 | POST | `/v1/auth/mfa/challenge`<br>`MfaController@completeChallenge` | — | PUBLIC | PUBLIC | throttle:5,1 | C: challenge_id, factor_type, code<br>B: challenge_id, factor_type, code | 200 {user:{id,username,email,is_privileged,mfa_enrolled,auth_version}, csrf_token:string, session:{id,mfa_verified,idle_expires_at,absolute_expires_at}} |
| IAM-012 | GET | `/v1/auth/mfa/status`<br>`MfaController@status` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {enabled:boolean, enrolled:boolean, mfa_verified:boolean} |
| IAM-013 | POST | `/v1/auth/mfa/step-up`<br>`MfaController@stepUp` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | C: factor_type, code<br>B: factor_type, code | 200 {mfa_verified:boolean, valid_until:['string', 'null']} |
| IAM-014 | POST | `/v1/auth/mfa/totp/confirm`<br>`MfaController@confirmTotp` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | C: factor_id, code<br>B: factor_id, code | 200 {confirmed:boolean, recovery_codes:array<string>} |
| IAM-015 | POST | `/v1/auth/mfa/totp/disable`<br>`MfaController@disableTotp` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | C: factor_type, code<br>B: factor_type, code | 200 {disabled:boolean, reauth_required:boolean} |
| IAM-016 | POST | `/v1/auth/mfa/totp/enroll`<br>`MfaController@enrollTotp` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 201 {otpauth_uri:string, secret:string, factor_id:integer} |
| IAM-017 | POST | `/v1/auth/password`<br>`AuthController@changePassword` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | C: current_password, new_password, new_password_confirmation<br>B: current_password, new_password, new_password_confirmation | 200 {password_changed:boolean, reauth_required:boolean, sessions_revoked:boolean} |
| IAM-018 | GET | `/v1/auth/sessions`<br>`AuthController@sessions` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {items:array<{id:string, device:string, ip:['string', 'null'], current:boolean, mfa_verified:boolean, last_seen_at:string, created_at:string, absolute_expires_at:string}>} |
| IAM-019 | DELETE | `/v1/auth/sessions/{id}`<br>`AuthController@revokeSession` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {revoked:boolean, already_revoked:boolean, current_session:boolean} |
| IAM-020 | POST | `/v1/auth/webauthn/assert/options`<br>`MfaController@webauthnAssertOptions` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {challenge:string, public_key:object} |
| IAM-021 | POST | `/v1/auth/webauthn/register/options`<br>`MfaController@webauthnRegisterOptions` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {challenge:string, public_key:object} |
| IAM-022 | DELETE ⚠️ | `/v1/bindings/{id}`<br>`AuthorizationAdminController@retiredBindingWrite` | `iam.binding.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | — |
| IAM-023 | GET | `/v1/capabilities`<br>`AuthorizationAdminController@capabilities` | `iam.permission.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA, AUD | csrf, mfa-enr | — | 200 {capabilities:array<{code:string, resource:string, actions:array<string>, anchor_types:array<string>, field_profile_max:string, risk:string, sod_group:['string', 'null'], desc… |
| IAM-024 | GET | `/v1/me`<br>`MeController@show` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {id:integer, company_name:string, username:string, email:['string', 'null'], employment_id:['integer', 'null'], is_privileged:boolean, has_mfa:boolean, mfa_verified:boolean, a… |
| IAM-025 | GET | `/v1/me/capabilities`<br>`MeController@capabilities` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {capabilities:array<{capability:string, anchor_type:string, anchor_id:['integer', 'null'], field_profile:string, purpose_code:string, valid_from:['string', 'null'], valid_to:[… |
| IAM-026 | GET | `/v1/me/permissions`<br>`MeController@permissions` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {menus:array<object>, actions:array<string>, ui_business_permissions:array<{permission_key:string, page_code:string, operations:array<string>}>, action_definitions:object, fie… |
| IAM-027 | GET | `/v1/me/workspace`<br>`WorkspaceController@show` | `iam.session.manage` | G: SELF<br>A: SELF | SA* + ALL | csrf | — | 200 {employment_linked:boolean, actor:{userId,username,roles}, businessDate:string, shortcuts:array<{key:string, label:string, path:string, capability:string}>, notices:array<obje… |
| IAM-028 | GET | `/v1/pages/catalog`<br>`PageAdminController@catalog` | `iam.page.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {read_only:boolean, ui_nodes:array<{page_code:string, node_type:string, parent_code:['string', 'null'], detail_of:['string', 'null'], logical_menu_code:['string', 'null'], nam… |
| IAM-029 | GET | `/v1/roles`<br>`AuthorizationAdminController@roles` | `iam.role.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {roles:array<{updated_at:['string', 'null'], scope:object, code:string, name:string, kind:string, status:string, protected:boolean, version:integer, purpose:['string', 'null']… |
| IAM-030 | POST | `/v1/roles`<br>`RoleAdminController@store` | `iam.role.create` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: code, name, purpose, kind, status, expires_at, reason, capabilities, capabilities.*.capability, capabilities.*.anchor_type, capabilities.*.anchor_mode, capabilities.*.anchor_key, capabilities.*.anchor_id, capabilities.*.field_profile<br>B: code, name, purpose, expires_at, capabilities | 201 {updated_at:['string', 'null'], scope:{mode,anchors}, code:string, name:string, kind:string, status:string, protected:boolean, version:integer, purpose:['string', 'null'], exp… |
| IAM-031 | DELETE | `/v1/roles/{id}`<br>`RoleAdminController@destroy` | `iam.role.delete` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | 200 {role_code:string, deleted:boolean} |
| IAM-032 | GET | `/v1/roles/{id}`<br>`RoleAdminController@show` | `iam.role.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {updated_at:['string', 'null'], scope:{mode,anchors}, code:string, name:string, kind:string, status:string, protected:boolean, version:integer, purpose:['string', 'null'], exp… |
| IAM-033 | PATCH | `/v1/roles/{id}`<br>`RoleAdminController@update` | `iam.role.update` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: name, purpose, kind, expires_at, status<br>B: name, purpose, kind, expires_at | 200 {updated_at:['string', 'null'], scope:{mode,anchors}, code:string, name:string, kind:string, status:string, protected:boolean, version:integer, purpose:['string', 'null'], exp… |
| IAM-034 | POST | `/v1/roles/{id}/activate`<br>`RoleAdminController@activate` | `iam.role.update` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | 200 any |
| IAM-035 | GET | `/v1/roles/{id}/authorization`<br>`RoleAuthorizationController@show` | `iam.role.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {role_code:string, version:integer, catalog_version:integer, pages:array<object>, page_codes:array<string>, grants:array<{capability:string, anchor_type:string, anchor_mode:st… |
| IAM-036 | PUT | `/v1/roles/{id}/authorization`<br>`RoleAuthorizationController@update` | `iam.role.authorize` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, pages, pages.*, capabilities, capabilities.*.capability, capabilities.*.anchor_type, capabilities.*.anchor_mode, capabilities.*.anchor_key, capabilities.*.anchor_id, capabilities.*.field_profile, ui_permissions, ui_permissions.*.permission_key, ui_permissions.*.operations, ui_permissions.*.operations.*, reason<br>B: expected_version, catalog_version, pages, ui_permissions, capabilities, reason | 200 {role:{updated_at,scope,code,name,kind,status…}, pages:array<string>} |
| IAM-037 | PUT ⚠️ | `/v1/roles/{id}/capabilities`<br>`RoleAdminController@capabilities` | `iam.role.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | — |
| IAM-038 | POST | `/v1/roles/{id}/copy`<br>`RoleAdminController@copy` | `iam.role.copy` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: code, name, purpose<br>B: code, name, purpose | 201 {updated_at:['string', 'null'], scope:{mode,anchors}, code:string, name:string, kind:string, status:string, protected:boolean, version:integer, purpose:['string', 'null'], exp… |
| IAM-039 | POST | `/v1/roles/{id}/disable`<br>`RoleAdminController@disable` | `iam.role.update` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: reason<br>B: reason | 200 any |
| IAM-040 | GET | `/v1/roles/{id}/disable-preview`<br>`RoleAdminController@disablePreview` | `iam.role.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 any |
| IAM-041 | POST | `/v1/roles/{id}/member-changes`<br>`RoleAdminController@memberChanges` | `iam.user.assign-roles` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: expected_role_version, catalog_version, reason, acknowledge_sod_risk, changes, changes.*.user_id, changes.*.expected_user_version, changes.*.operation, changes.*.binding_id, changes.*.parameters, changes.*.parameters.*, changes.*.parameters.*.key, changes.*.parameters.*.anchor_type, changes.*.parameters.*.anchor_id, changes.*.valid_from, changes.*.valid_to<br>B: expected_role_version, catalog_version, reason, acknowledge_sod_risk, changes | 200 any |
| IAM-042 | GET | `/v1/roles/{id}/members`<br>`RoleAdminController@members` | `iam.role.read`<br>`iam.user.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + SYS | csrf, mfa-enr | — | 200 {role_code:string, expected_role_version:integer, catalog_version:integer, current:array<{binding_id:string, auth_version:integer, role_code:string, role_name:string, state:st… |
| IAM-043 | GET | `/v1/roles/{id}/pages`<br>`RolePageController@index` | `iam.role.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {role_code:string, version:integer, pages:array<{page_code:string, path:string, menu_group:string, menu_label:string, required_capability:string, component_key:string, actions… |
| IAM-044 | PUT ⚠️ | `/v1/roles/{id}/pages`<br>`RolePageController@update` | `iam.role.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | — |
| IAM-045 | POST | `/v1/system/authorization/preview-change`<br>`AuthorizationPreviewController@preview` | `iam.permission.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA, AUD | csrf, mfa-enr | C: change_type, type, kind, target, proposed, changes, catalog_version, page_code, capability_code, permission_code, role_code, user_id, state, status, proposed_state, pages, page_codes, roles, role_codes, grants, capability_grants, capabilities, actions, permission_actions, read_capability, expected_version, actions.*, actions.*.action_key, actions.*.capability_code, actions.*.sort_order, actions.*.state, confirm_remove_orphans, target.page_code, proposed.permissions<br>B: change_type, catalog_version, expected_version, read_capability, actions, confirm_remove_orphans, move_from, target, proposed, page_code, capability_code, permission_code, role_code, user_id | 200 {change_type:string, target:object, diff:{move,removed_operations}, scope_delta:array<object>, field_delta:array<object>, removed_operations:array<{permission_key:string, oper… |
| IAM-046 | GET | `/v1/system/data-scopes`<br>`DataScopeAdminController@index` | `iam.scope.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr | C: page, page_size<br>Q: page, page_size | 200 {items:array<{template:string, anchor_type:string, label:string, active:boolean, sort_order:integer, description:string}>, page:integer, page_size:integer, total:integer, as_o… |
| IAM-047 | PUT | `/v1/system/data-scopes/{id}`<br>`DataScopeAdminController@update` | `iam.scope.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: label, anchor_type, active, sort_order, org_unit_ids, org_unit_ids.*, include_descendants<br>B: label, anchor_type, active, sort_order | 200 {template:string, anchor_type:string, label:string, active:boolean, sort_order:integer, description:string} |
| IAM-048 | GET | `/v1/system/field-policies`<br>`FieldPolicyAdminController@index` | `iam.field.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr | C: page, page_size<br>Q: page, page_size | 200 {items:array<{field_key:string, profile:string, declared_profile:string, can_tighten:boolean}>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string,… |
| IAM-049 | PUT | `/v1/system/field-policies/{field_key}`<br>`FieldPolicyAdminController@update` | `iam.field.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: field_profile<br>B: field_profile | 200 {field_key:string, profile:string, declared_profile:string, can_tighten:boolean} |
| IAM-050 | GET | `/v1/system/menus`<br>`MenuAdminController@index` | `iam.menu.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr | C: page, page_size, page_code<br>Q: page, page_size, page_code | 200 {items:array<{page_code:string, label:['string', 'null'], visible:boolean, sort_order:integer}>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string… |
| IAM-051 | POST ⚠️ | `/v1/system/menus`<br>`MenuAdminController@store` | `iam.menu.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr | — | — |
| IAM-052 | DELETE ⚠️ | `/v1/system/menus/{page_code}`<br>`MenuAdminController@destroy` | `iam.menu.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr | — | — |
| IAM-053 | PATCH ⚠️ | `/v1/system/menus/{page_code}`<br>`MenuAdminController@update` | `iam.menu.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr | — | — |
| IAM-054 | GET | `/v1/system/pages`<br>`PageAdminController@index` | `iam.page.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | C: name, module, read_code, type, state, menu_visible, parent, sort, direction, page, page_size<br>Q: name, module, read_code, type, state, menu_visible, parent, sort, direction, page, page_size | 200 {items:array<{id:integer, page_code:string, type:string, kind:string, parent_id:['integer', 'null'], parent_code:['string', 'null'], parent_name_zh:['string', 'null'], route_k… |
| IAM-055 | POST | `/v1/system/pages`<br>`PageAdminController@store` | `iam.page.create` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: type, page_code, route_key, component_key, required_read_code, name_zh, parent_id, sort_order, icon_key, menu_visible, description, catalog_version, reason<br>B: type, page_code, route_key, component_key, required_read_code, name_zh, parent_id, sort_order, icon_key, menu_visible, description, catalog_version, reason | 201 {id:integer, page_code:string, type:string, kind:string, parent_id:['integer', 'null'], parent_code:['string', 'null'], parent_name_zh:['string', 'null'], route_key:['string',… |
| IAM-056 | POST | `/v1/system/pages/sync`<br>`PageAdminController@sync` | `iam.page.sync` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: reason, dry_run, catalog_version<br>B: reason, dry_run, catalog_version | 200 {dry_run:boolean, catalog_version:integer, diff:object} |
| IAM-057 | DELETE | `/v1/system/pages/{pageCode}`<br>`PageAdminController@destroy` | `iam.page.delete` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, reason<br>B: expected_version, catalog_version, reason | 200 {page_code:string, deleted:boolean, retired:boolean, state:['string', 'null'], version:integer, catalog_version:integer, impact:{role_count,role_codes,user_count,user_ids,depe… |
| IAM-058 | GET | `/v1/system/pages/{pageCode}`<br>`PageAdminController@show` | `iam.page.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {id:integer, page_code:string, type:string, kind:string, parent_id:['integer', 'null'], parent_code:['string', 'null'], parent_name_zh:['string', 'null'], route_key:['string',… |
| IAM-059 | PATCH | `/v1/system/pages/{pageCode}`<br>`PageAdminController@update` | `iam.page.update` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, name_zh, parent_id, sort_order, icon_key, menu_visible, description, reason, page_code, route_key, component_key, required_read_code, node_type, type, protected, detail_of, state<br>B: expected_version, catalog_version, name_zh, parent_id, sort_order, icon_key, menu_visible, description, reason | 200 {id:integer, page_code:string, type:string, kind:string, parent_id:['integer', 'null'], parent_code:['string', 'null'], parent_name_zh:['string', 'null'], route_key:['string',… |
| IAM-060 | POST | `/v1/system/pages/{pageCode}/disable`<br>`PageAdminController@disable` | `iam.page.disable` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, reason<br>B: expected_version, catalog_version, reason | 200 {id:integer, page_code:string, type:string, kind:string, parent_id:['integer', 'null'], parent_code:['string', 'null'], parent_name_zh:['string', 'null'], route_key:['string',… |
| IAM-061 | GET | `/v1/system/pages/{pageCode}/permissions`<br>`PermissionAdminController@pagePermissions` | `iam.permission.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA, AUD | csrf, mfa-enr | — | 200 {page:{id,page_code,name_zh,node_type,route_key,path…}, read_capability:{code,name_zh,exists,state,risk,field_profile_max…}, actions:array<{action_key:string, capability_code:… |
| IAM-062 | PUT | `/v1/system/pages/{pageCode}/permissions`<br>`PermissionAdminController@replacePagePermissions` | `iam.page.bind-permission` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, read_capability, actions, actions.*.action_key, actions.*.capability_code, actions.*.sort_order, actions.*.state, reason, confirm_remove_orphans, confirm_move<br>B: expected_version, catalog_version, read_capability, actions, reason, confirm_remove_orphans, move_from, confirm_move | 200 {page:{id,page_code,name_zh,node_type,route_key,path…}, read_capability:{code,name_zh,exists,state,risk,field_profile_max…}, actions:array<{action_key:string, capability_code:… |
| IAM-063 | POST | `/v1/system/pages/{pageCode}/publish`<br>`PageAdminController@publish` | `iam.page.publish` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, reason<br>B: expected_version, catalog_version, reason | 200 {id:integer, page_code:string, type:string, kind:string, parent_id:['integer', 'null'], parent_code:['string', 'null'], parent_name_zh:['string', 'null'], route_key:['string',… |
| IAM-064 | GET | `/v1/system/pages/{pageCode}/ui-permissions`<br>`PermissionAdminController@pageUiPermissions` | `iam.permission.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA, AUD | csrf, mfa-enr | — | 200 {page_code:string, name_zh:string, node_type:string, node_state:string, catalog_version:integer, permissions:array<{permission_key:string, label:string, kind:string, origin:st… |
| IAM-065 | PUT | `/v1/system/pages/{pageCode}/ui-permissions`<br>`PermissionAdminController@replacePageUiPermissions` | `iam.permission.read`<br>`iam.page.bind-permission` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, impact_hash, reason<br>B: expected_version, catalog_version, permissions, operations, reason, impact_hash | 200 {page_code:string, name_zh:string, node_type:string, node_state:string, catalog_version:integer, permissions:array<{permission_key:string, label:string, kind:string, origin:st… |
| IAM-066 | GET | `/v1/system/permissions`<br>`PermissionAdminController@index` | `iam.permission.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA, AUD | csrf, mfa-enr | C: code, name, module, state, risk, resource, action, related_page, page_code, role, implemented, sort, direction, page, page_size<br>Q: code, name, module, state, risk, resource, action, related_page, page_code, role, implemented, sort, direction, page, page_size | 200 {items:array<{page_options:array<{page_code:string, name_zh:string, read_capability:string, version:['integer', 'null'], state:['string', 'null'], published:boolean, actions:a… |
| IAM-067 | POST | `/v1/system/permissions`<br>`PermissionAdminController@store` | `iam.permission.create` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: code, name_zh, module_code, description_zh, catalog_version, reason<br>B: code, name_zh, module_code, description_zh, catalog_version, reason, state | 201 {page_options:array<{page_code:string, name_zh:string, read_capability:string, version:['integer', 'null'], state:['string', 'null'], published:boolean, actions:array<{action_… |
| IAM-068 | DELETE | `/v1/system/permissions/{code}`<br>`PermissionAdminController@destroy` | `iam.permission.retire` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, reason<br>B: expected_version, catalog_version, reason | 200 {code:string, deleted:boolean, state:null, version:integer, catalog_version:integer} |
| IAM-069 | GET | `/v1/system/permissions/{code}`<br>`PermissionAdminController@show` | `iam.permission.read` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA, AUD | csrf, mfa-enr | Q: include | 200 {page_options:array<{page_code:string, name_zh:string, read_capability:string, version:['integer', 'null'], state:['string', 'null'], published:boolean, actions:array<{action_… |
| IAM-070 | PATCH | `/v1/system/permissions/{code}`<br>`PermissionAdminController@update` | `iam.permission.update` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, name_zh, module_code, description_zh, reason<br>B: expected_version, catalog_version, name_zh, module_code, description_zh, reason | 200 {page_options:array<{page_code:string, name_zh:string, read_capability:string, version:['integer', 'null'], state:['string', 'null'], published:boolean, actions:array<{action_… |
| IAM-071 | POST | `/v1/system/permissions/{code}/activate`<br>`PermissionAdminController@activate` | `iam.permission.activate` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, reason<br>B: expected_version, catalog_version, reason | 200 {page_options:array<{page_code:string, name_zh:string, read_capability:string, version:['integer', 'null'], state:['string', 'null'], published:boolean, actions:array<{action_… |
| IAM-072 | POST | `/v1/system/permissions/{code}/retire`<br>`PermissionAdminController@retire` | `iam.permission.retire` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, reason<br>B: expected_version, catalog_version, reason | 200 {page_options:array<{page_code:string, name_zh:string, read_capability:string, version:['integer', 'null'], state:['string', 'null'], published:boolean, actions:array<{action_… |
| IAM-073 | GET | `/v1/system/registered-resources`<br>`RegisteredResourceController@index` | `iam.page.read` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {registry_digest:string, catalog_version:integer, items:array<{page_code:string, name_zh:string, route_key:string, path:string, component_key:string, kind:string, type:string,… |
| IAM-074 | GET | `/v1/users`<br>`UserAdminController@index` | `iam.user.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + SYS, HRA, AUD | csrf, mfa-enr | C: page, page_size, q, status, role_code<br>Q: page, page_size | 200 {items:array<{id:integer, display_name:string, username:string, email:['string', 'null'], status:string, is_privileged:boolean, mfa_enrolled:boolean, auth_version:integer, las… |
| IAM-075 | POST | `/v1/users`<br>`UserAdminController@store` | `iam.user.create` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: username, email, display_name, password, employment_id, reason<br>B: username, email, display_name, password | 201 {id:integer, username:string, status:string} |
| IAM-076 | PATCH | `/v1/users/{id}`<br>`UserAdminController@update` | `iam.user.update` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: display_name, email, reason<br>B: display_name, email, reason | 200 any |
| IAM-077 | GET | `/v1/users/{id}/bindings`<br>`AuthorizationAdminController@bindings` | `iam.binding.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | — | 200 {bindings:array<{id:integer, capability:string, anchor_type:string, anchor_id:['integer', 'null'], field_profile:string, purpose_code:string, valid_from:string, valid_to:['str… |
| IAM-078 | POST ⚠️ | `/v1/users/{id}/bindings`<br>`AuthorizationAdminController@retiredBindingWrite` | `iam.binding.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | — |
| IAM-079 | POST | `/v1/users/{id}/disable`<br>`UserAdminController@disable` | `iam.user.disable` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: reason<br>B: reason | 200 any |
| IAM-080 | POST | `/v1/users/{id}/enable`<br>`UserAdminController@enable` | `iam.user.update` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: reason<br>B: reason | 200 any |
| IAM-081 | GET | `/v1/users/{id}/permissions-preview`<br>`PermissionPreviewController` | `iam.user.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + SYS, HRA, AUD | csrf, mfa-enr | — | 200 {user:{id,username}, roles:array<{code:string, name:string, valid_from:string, valid_to:['string', 'null']}>, grants:array<{capability:string, anchor_type:string, anchor_id:['… |
| IAM-082 | POST | `/v1/users/{id}/reset-password`<br>`UserAdminController@resetPassword` | `iam.user.reset-password` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: new_password, reason<br>B: new_password, reason | 200 any |
| IAM-083 | POST | `/v1/users/{id}/revoke-sessions`<br>`UserAdminController@revokeSessions` | `iam.user.revoke-session` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: reason<br>B: reason | 200 any |
| IAM-084 | GET | `/v1/users/{id}/role-bindings`<br>`UserAdminController@roleBindings` | `iam.user.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + SYS, HRA, AUD | csrf, mfa-enr | — | 200 {user:{id,username,display_name}, expected_version:integer, catalog_version:integer, current:array<{binding_id:string, auth_version:integer, role_code:string, role_name:string… |
| IAM-085 | PUT | `/v1/users/{id}/role-bindings`<br>`UserAdminController@replaceRoleBindings` | `iam.user.assign-roles` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf, mfa-enr, mfa-step | C: expected_version, catalog_version, bindings, bindings.*.binding_id, bindings.*.role_code, bindings.*.valid_from, bindings.*.valid_to, reason, acknowledge_sod_risk<br>B: expected_version, catalog_version, bindings, reason, acknowledge_sod_risk | 200 {user_id:integer, auth_version:integer, row_version:integer, catalog_version:integer, bindings:array<{binding_id:string, auth_version:integer, role_code:string, role_name:stri… |
| IAM-086 | POST ⚠️ | `/v1/users/{id}/roles`<br>`UserAdminController@retiredRoleWrite` | `iam.role.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | — |
| IAM-087 | DELETE ⚠️ | `/v1/users/{id}/roles/{roleCode}`<br>`UserAdminController@retiredRoleWrite` | `iam.role.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr, mfa-step | — | — |

### People / 员工档案（56 routes；GET 22 / POST 22 / PUT 0 / PATCH 5 / DELETE 7）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| PEO-001 | GET | `/v1/contract-templates`<br>`ContractLifecycleController@templates` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | C: as_of, code, q, status, page, page_size<br>Q: as_of, code, status, page, page_size | 200 {items:array<{id:integer, code:string, name:string, version:integer, status:string, body:string, published_at:['string', 'null']}>, page:integer, page_size:integer, total:inte… |
| PEO-002 | POST | `/v1/contract-templates`<br>`ContractLifecycleController@createTemplate` | `people.contract.template.manage` | G: SELF<br>A: COMPANY | SA* + HRA | — | C: code, name, body<br>B: code, name, body | 201 {id:integer, code:string, name:string, version:integer, status:string, body:string, published_at:['string', 'null']} |
| PEO-003 | POST | `/v1/contract-templates/{id}/publish`<br>`ContractLifecycleController@publishTemplate` | `people.contract.template.manage` | G: SELF<br>A: COMPANY | SA* + HRA | — | — | 200 {id:integer, code:string, name:string, version:integer, status:string, body:string, published_at:['string', 'null']} |
| PEO-004 | DELETE | `/v1/documents/{document_id}`<br>`EmployeeDocumentController@destroy` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | — | 200 {deleted:boolean} |
| PEO-005 | GET | `/v1/documents/{document_id}/content`<br>`EmployeeDocumentController@content` | `people.document.download` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, ATT | — | Q: expires, signature | 200 string |
| PEO-006 | GET | `/v1/documents/{document_id}/download`<br>`EmploymentController@downloadDocument` | `people.document.download` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, ATT | — | — | 200 any |
| PEO-007 | GET | `/v1/documents/{document_id}/signed-download`<br>`EmployeeDocumentController@signedDownload` | `people.document.download` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, ATT | — | — | 200 {document_id:integer, url:string, expires_in_minutes:integer} |
| PEO-008 | GET | `/v1/employee-imports`<br>`EmployeeController@imports` | `people.employee.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<{id:integer, employment_id:integer, status:string, original_name:string, total_rows:integer, valid_rows:integer, failed_rows:integer, errors:array<any>}>, page:in… |
| PEO-009 | GET | `/v1/employees`<br>`EmployeeController@index` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | C: as_of, org_unit_id, q, status, page, page_size, include_archived<br>Q: as_of, org_unit_id, q, status, page, page_size | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| PEO-010 | GET | `/v1/employees/export`<br>`EmployeeController@export` | `people.employee.export` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | — | C: as_of, org_unit_id, q, include_archived, fields<br>Q: as_of, org_unit_id, q, include_archived | 200 string |
| PEO-011 | POST | `/v1/employees/onboard`<br>`EmployeeController@onboard` | `people.employee.manage`<br>`lifecycle.onboarding.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | csrf, mfa-step | B: person, employment, assignment, terms | 202 {case_id:integer, case_no:string, case_type:string, application_status:string, effect_status:string, canonical_endpoint:string, replayed:boolean} |
| PEO-012 | GET | `/v1/employees/{employmentId}/certificates`<br>`EmployeeProfileController@index` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | — | 200 {items:array<{id:integer, employment_id:integer, certificate_type:string, certificate_no:['string', 'null'], issuer:['string', 'null'], issued_on:['string', 'null'], expires_o… |
| PEO-013 | POST | `/v1/employees/{employmentId}/certificates`<br>`EmployeeProfileController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: certificate_type, certificate_no, issuer, issued_on, expires_on, document_id | 201 {id:integer, employment_id:integer, certificate_type:string, certificate_no:['string', 'null'], issuer:['string', 'null'], issued_on:['string', 'null'], expires_on:['string', … |
| PEO-014 | DELETE | `/v1/employees/{employmentId}/certificates/{id}`<br>`EmployeeProfileController@retire` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | C: reason, effective_from<br>B: reason, effective_from | 200 object |
| PEO-015 | PATCH | `/v1/employees/{employmentId}/certificates/{id}`<br>`EmployeeProfileController@update` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: certificate_type, certificate_no, issuer, issued_on, expires_on, document_id | 200 {id:integer, employment_id:integer, certificate_type:string, certificate_no:['string', 'null'], issuer:['string', 'null'], issued_on:['string', 'null'], expires_on:['string', … |
| PEO-016 | GET | `/v1/employees/{employmentId}/change_requests`<br>`EmployeeProfileController@index` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | — | 200 {items:array<{id:integer, employment_id:integer, status:string, reason:string, diff:object, requested_by:integer, case_id:['integer', 'null'], submitted_at:['string', 'null']}… |
| PEO-017 | POST | `/v1/employees/{employmentId}/change_requests`<br>`EmployeeProfileController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: reason, diff | 201 {id:integer, employment_id:integer, status:string, reason:string, diff:object, requested_by:integer, case_id:['integer', 'null'], submitted_at:['string', 'null']} |
| PEO-018 | PATCH | `/v1/employees/{employmentId}/change_requests/{id}`<br>`EmployeeProfileController@update` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: reason, diff | 200 {id:integer, employment_id:integer, status:string, reason:string, diff:object, requested_by:integer, case_id:['integer', 'null'], submitted_at:['string', 'null']} |
| PEO-019 | POST | `/v1/employees/{employmentId}/change_requests/{id}/submit`<br>`EmployeeProfileController@submit` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | — | 200 {id:integer, employment_id:integer, status:string, reason:string, diff:object, requested_by:integer, case_id:['integer', 'null'], submitted_at:['string', 'null']} |
| PEO-020 | GET | `/v1/employees/{employmentId}/contacts`<br>`EmployeeProfileController@index` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | — | 200 {items:array<{id:integer, employment_id:integer, name:string, relationship:string, phone:object, email:['string', 'null'], is_emergency:boolean, is_primary:boolean}>, page:int… |
| PEO-021 | POST | `/v1/employees/{employmentId}/contacts`<br>`EmployeeProfileController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: name, relationship, phone, email, is_emergency, is_primary | 201 {id:integer, employment_id:integer, name:string, relationship:string, phone:{display,masked,profile,revealable,exportable}, email:['string', 'null'], is_emergency:boolean, is_… |
| PEO-022 | DELETE | `/v1/employees/{employmentId}/contacts/{id}`<br>`EmployeeProfileController@retire` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | C: reason, effective_from<br>B: reason, effective_from | 200 object |
| PEO-023 | PATCH | `/v1/employees/{employmentId}/contacts/{id}`<br>`EmployeeProfileController@update` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: name, relationship, phone, email, is_emergency, is_primary | 200 {id:integer, employment_id:integer, name:string, relationship:string, phone:{display,masked,profile,revealable,exportable}, email:['string', 'null'], is_emergency:boolean, is_… |
| PEO-024 | GET | `/v1/employees/{employmentId}/education`<br>`EmployeeProfileController@index` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | — | 200 {items:array<{id:integer, employment_id:integer, school:string, degree:string, major:['string', 'null'], start_date:string, end_date:['string', 'null'], notes:['string', 'null… |
| PEO-025 | POST | `/v1/employees/{employmentId}/education`<br>`EmployeeProfileController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: school, degree, major, start_date, end_date, notes | 201 {id:integer, employment_id:integer, school:string, degree:string, major:['string', 'null'], start_date:string, end_date:['string', 'null'], notes:['string', 'null']} |
| PEO-026 | DELETE | `/v1/employees/{employmentId}/education/{id}`<br>`EmployeeProfileController@retire` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | C: reason, effective_from<br>B: reason, effective_from | 200 object |
| PEO-027 | PATCH | `/v1/employees/{employmentId}/education/{id}`<br>`EmployeeProfileController@update` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: school, degree, major, start_date, end_date, notes | 200 {id:integer, employment_id:integer, school:string, degree:string, major:['string', 'null'], start_date:string, end_date:['string', 'null'], notes:['string', 'null']} |
| PEO-028 | GET | `/v1/employees/{employmentId}/experiences`<br>`EmployeeProfileController@index` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | — | 200 {items:array<{id:integer, employment_id:integer, company:string, title:string, start_date:string, end_date:['string', 'null'], leave_reason:['string', 'null'], notes:['string'… |
| PEO-029 | POST | `/v1/employees/{employmentId}/experiences`<br>`EmployeeProfileController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: company, title, start_date, end_date, leave_reason, notes | 201 {id:integer, employment_id:integer, company:string, title:string, start_date:string, end_date:['string', 'null'], leave_reason:['string', 'null'], notes:['string', 'null']} |
| PEO-030 | DELETE | `/v1/employees/{employmentId}/experiences/{id}`<br>`EmployeeProfileController@retire` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | C: reason, effective_from<br>B: reason, effective_from | 200 object |
| PEO-031 | PATCH | `/v1/employees/{employmentId}/experiences/{id}`<br>`EmployeeProfileController@update` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | B: company, title, start_date, end_date, leave_reason, notes | 200 {id:integer, employment_id:integer, company:string, title:string, start_date:string, end_date:['string', 'null'], leave_reason:['string', 'null'], notes:['string', 'null']} |
| PEO-032 | DELETE | `/v1/employees/{employment_id}`<br>`EmployeeController@archive` | `people.employee.archive` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | mfa-step | C: reason<br>B: reason | 200 object |
| PEO-033 | GET | `/v1/employees/{employment_id}`<br>`EmployeeController@show` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | C: as_of<br>Q: as_of | 200 {employment_id:integer, person_id:integer, person_name:['string', 'null'], employee_no:string, status:string, employment_type:string, valid_from:string, valid_to:string, curre… |
| PEO-034 | POST | `/v1/employees/{employment_id}/restore`<br>`EmployeeController@restore` | `people.employee.restore` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | mfa-step | — | 200 object |
| PEO-035 | DELETE | `/v1/employment-contracts/{id}`<br>`ContractLifecycleController@destroy` | `people.contract.delete` | G: SELF<br>A: COMPANY | SA* + HRA | — | C: reason<br>B: reason | 200 object |
| PEO-036 | POST | `/v1/employment-contracts/{id}/activate`<br>`ContractLifecycleController@activate` | `people.contract.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: effective_from, reason, agreed_salary_cents, agreed_currency<br>B: effective_from, reason, agreed_salary_cents, agreed_currency | 200 {contract:{id,employment_id,contract_no,contract_type,start_date,end_date…}, version:{id,contract_id,employment_id,change_type,terms_version,document_version…}} |
| PEO-037 | GET | `/v1/employment-contracts/{id}/amendments`<br>`ContractLifecycleController@amendments` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | C: as_of, page, page_size<br>Q: as_of, page, page_size | 200 {items:array<{id:integer, contract_id:integer, employment_id:integer, change_type:string, terms_version:integer, document_version:integer, effective_from:string, effective_to:… |
| PEO-038 | POST | `/v1/employment-contracts/{id}/amendments`<br>`ContractLifecycleController@amend` | `people.contract.amend` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: effective_date, reason, changes, changes.contract_type, changes.end_date, changes.signed_on, changes.terms_summary, changes.template_id, changes.work_location, changes.probation_end_date<br>B: effective_date, reason, changes | 201 {contract:{id,employment_id,contract_no,contract_type,start_date,end_date…}, version:{id,contract_id,employment_id,change_type,terms_version,document_version…}} |
| PEO-039 | POST | `/v1/employment-contracts/{id}/restore`<br>`ContractLifecycleController@restore` | `people.contract.restore` | G: SELF<br>A: COMPANY | SA* + HRA | — | — | 200 object |
| PEO-040 | POST | `/v1/employment-contracts/{id}/terminate`<br>`ContractLifecycleController@terminate` | `people.contract.terminate` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: effective_date, reason<br>B: effective_date, reason | 200 {contract:{id,employment_id,contract_no,contract_type,start_date,end_date…}, version:{id,contract_id,employment_id,change_type,terms_version,document_version…}} |
| PEO-041 | POST | `/v1/employments`<br>`EmploymentController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | C: person_id, employee_no, employment_type, status, valid_from, valid_to, hire_date, termination_date, seniority_start_date<br>B: person_id, employee_no, employment_type, status, valid_from, valid_to, hire_date, termination_date, seniority_start_date | 201 any |
| PEO-042 | GET | `/v1/employments/contracts`<br>`ContractLifecycleController@contracts` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | C: as_of, status, q, employment_id, expiry_window, page, page_size<br>Q: as_of, status, page, page_size | 200 {items:array<{id:integer, employment_id:integer, contract_no:string, contract_type:string, start_date:string, end_date:['string', 'null'], signed_on:['string', 'null'], termin… |
| PEO-043 | GET | `/v1/employments/contracts/expiring`<br>`EmploymentContractController@expiring` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | C: within_days, as_of<br>Q: within_days, as_of | 200 {items:array<{id:integer, employment_id:integer, contract_no:string, contract_type:string, start_date:string, end_date:['string', 'null'], signed_on:['string', 'null'], status… |
| PEO-044 | GET | `/v1/employments/contracts/export`<br>`ContractLifecycleController@exportContracts` | `people.contract.export` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | — | C: as_of, status, q, employment_id, expiry_window, page, page_size | 200 string |
| PEO-045 | GET | `/v1/employments/{employmentId}/contract-versions`<br>`EmploymentContractController@versions` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | C: as_of<br>Q: as_of | 200 {items:array<{id:integer, contract_id:integer, employment_id:integer, change_type:string, terms_version:integer, document_version:integer, effective_from:string, effective_to:… |
| PEO-046 | GET | `/v1/employments/{employmentId}/contracts`<br>`EmploymentContractController@index` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | — | 200 {items:array<{id:integer, employment_id:integer, contract_no:string, contract_type:string, start_date:string, end_date:['string', 'null'], signed_on:['string', 'null'], status… |
| PEO-047 | POST | `/v1/employments/{employmentId}/contracts`<br>`EmploymentContractController@store` | `people.contract.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | csrf, mfa-enr | C: contract_no, contract_type, start_date, end_date, probation_end_date, work_location, signed_on, status, terms_summary, agreed_salary_cents, agreed_currency, renewal_of_contract_id, reason<br>B: contract_no, contract_type, start_date, end_date, signed_on, status, terms_summary | 201 {id:integer, employment_id:integer, contract_no:string, contract_type:string, start_date:string, end_date:['string', 'null'], signed_on:['string', 'null'], status:string, vers… |
| PEO-048 | GET | `/v1/employments/{employmentId}/contracts/{id}`<br>`EmploymentContractController@show` | `people.contract.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS | — | — | 200 {id:integer, employment_id:integer, contract_no:string, contract_type:string, start_date:string, end_date:['string', 'null'], signed_on:['string', 'null'], status:string, vers… |
| PEO-049 | POST | `/v1/employments/{employment_id}/assignments`<br>`EmploymentController@storeAssignment` | `people.assignment.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | idem | C: org_unit_id, position_id, manager_assignment_id, assignment_type, is_primary, valid_from, valid_to<br>B: org_unit_id, position_id, manager_assignment_id, assignment_type, is_primary, valid_from, valid_to | 201 {id:integer, employment_id:integer, org_unit_id:integer, position_id:['integer', 'null'], manager_assignment_id:['integer', 'null'], assignment_type:string, is_primary:boolean… |
| PEO-050 | GET | `/v1/employments/{employment_id}/document-files`<br>`EmployeeDocumentController@index` | `people.document.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<any>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partial:boolean, partial_reason:['string', 'null'], dril… |
| PEO-051 | POST | `/v1/employments/{employment_id}/document-files`<br>`EmployeeDocumentController@store` | `people.document.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | — | C: category, retention_class, signed_at, expires_at, legal_hold, file<br>B: category, retention_class, legal_hold, file | 201 {id:integer, version:integer} |
| PEO-052 | POST | `/v1/employments/{employment_id}/documents`<br>`EmploymentController@storeDocument` | `people.contract.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | idem | C: file_object_id, category, signed_at, expires_at, retention_class, legal_hold<br>B: file_object_id, category, signed_at, expires_at, retention_class, legal_hold | 201 any |
| PEO-053 | POST | `/v1/employments/{employment_id}/terms`<br>`EmploymentController@storeTerms` | `people.contract.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | idem | C: effective_from, effective_to, probation_end_date, work_location, work_schedule, salary_scheme_code, base_salary_cents, salary_currency, notice_period_days, confidentiality, non_compete, signed_at<br>B: effective_from, effective_to, probation_end_date, work_location, work_schedule, salary_scheme_code, notice_period_days, confidentiality, non_compete, signed_at | 201 {id:integer, employment_id:integer, version:integer, effective_from:string, effective_to:string, work_location:string, work_schedule:string, salary_scheme_code:['string', 'nul… |
| PEO-054 | GET | `/v1/employments/{employment_id}/timeline`<br>`EmployeeController@timeline` | `people.employee.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/PAYROLL_RUN/SELF | SA* + HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT | — | C: from, to<br>Q: from, to | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| PEO-055 | POST | `/v1/employments/{employment_id}/transfer`<br>`EmploymentController@transfer` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | B: employee_no, valid_from, org_unit_id, position_id, reason | 200 any |
| PEO-056 | POST | `/v1/persons`<br>`PersonController@store` | `people.employee.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | idem | C: legal_name, preferred_name, id_type, id_number, birth_date, gender, nationality, mobile, email<br>B: legal_name, preferred_name, id_type, id_number, birth_date, gender, nationality, mobile, email | 201 {id:integer, legal_name:string, preferred_name:['string', 'null'], birth_date:['string', 'null'], gender:['string', 'null'], nationality:['string', 'null'], email:['string', '… |

### Organization / 组织岗位（24 routes；GET 13 / POST 7 / PUT 0 / PATCH 3 / DELETE 1）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| ORG-001 | GET | `/v1/departments`<br>`DepartmentController@index` | `org.unit.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS, REC | — | C: as_of, q<br>Q: as_of, q | 200 {items:array<{id:integer, parent_id:['integer', 'null'], code:string, name:string, type:string, status:string, headcount_limit:['integer', 'null'], headcount:integer, direct_h… |
| ORG-002 | POST | `/v1/departments`<br>`DepartmentController@store` | `org.unit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | csrf | C: code, name, parent_id, type, status, manager_employment_id, valid_from, valid_to<br>B: code, name, parent_id, type, status, valid_from, valid_to | 201 {id:integer, code:string, name:string} |
| ORG-003 | GET | `/v1/departments/staffing`<br>`DepartmentController@staffing` | `org.unit.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS, REC | — | C: as_of, org_unit_id<br>Q: as_of | 200 {items:array<{org_unit_id:integer, code:string, name:string, headcount_limit:['integer', 'null'], staffed:integer, vacancies:['integer', 'null'], overstaffed:boolean}>, page:i… |
| ORG-004 | PATCH | `/v1/departments/{id}`<br>`DepartmentController@update` | `org.unit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | csrf | C: code, name, type, status, valid_from, valid_to, manager_employment_id, new_parent_id, effective_from, headcount_limit, headcount_effective_from<br>B: new_parent_id, effective_from | 200 any |
| ORG-005 | GET | `/v1/departments/{id}/members`<br>`DepartmentController@members` | `org.unit.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS, REC | — | C: as_of<br>Q: as_of | 200 {items:array<{employment_id:integer, assignment_id:integer, assignment_type:string, is_primary:boolean, valid_from:string, valid_to:string}>, page:integer, page_size:integer, … |
| ORG-006 | POST | `/v1/departments/{id}/members`<br>`DepartmentController@addMember` | `org.unit.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | mfa-enr | C: employment_id, effective_from, reason<br>B: employment_id, effective_from, reason | 201 {assignment_id:integer, employment_id:integer, org_unit_id:integer, valid_from:string, reason:string} |
| ORG-007 | DELETE | `/v1/departments/{id}/members/{employmentId}`<br>`DepartmentController@removeMember` | `org.unit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | csrf | C: effective_from, reason<br>B: effective_from, reason | 200 any |
| ORG-008 | POST | `/v1/org-units`<br>`OrgUnitController@store` | `org.unit.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | idem | B: parent_id, code, name, type, valid_from, valid_to | 201 {id:integer, parent_id:['integer', 'null'], code:string, name:string, type:string, status:string, valid_from:string, valid_to:string} |
| ORG-009 | GET | `/v1/org-units/export`<br>`OrgUnitController@exportTree` | `org.unit.export`<br>`org.tree.read`<br>`org.unit.read` | G: COMPANY/SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA | — | — | 200 string |
| ORG-010 | GET | `/v1/org-units/tree`<br>`OrgUnitController@tree` | `org.tree.read`<br>`org.unit.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ONB, HRS, REC | — | Q: as_of | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| ORG-011 | GET | `/v1/org-units/{id}/impact`<br>`OrgUnitController@impact` | `org.unit.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: new_parent_id, as_of<br>Q: new_parent_id, as_of | 200 any |
| ORG-012 | POST | `/v1/org-units/{id}/move`<br>`OrgUnitController@move` | `org.unit.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | idem | C: new_parent_id, effective_from<br>B: new_parent_id, effective_from | 200 any |
| ORG-013 | GET | `/v1/positions`<br>`PositionController@index` | `org.position.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | C: as_of, q, org_unit_id, status, page, page_size, sort<br>Q: as_of, q, org_unit_id, status, page, page_size, sort | 200 {items:array<{id:integer, org_unit_id:['integer', 'null'], code:string, title:string, grade:['string', 'null'], headcount_limit:['integer', 'null'], occupancy:integer, vacanci… |
| ORG-014 | POST | `/v1/positions`<br>`PositionController@store` | `org.position.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | mfa-enr | C: org_unit_id, code, title, grade, headcount_limit, valid_from, valid_to<br>B: org_unit_id, code, title, grade, headcount_limit, valid_from, valid_to | 201 {id:integer, org_unit_id:['integer', 'null'], code:string, title:string, grade:['string', 'null'], headcount_limit:['integer', 'null'], occupancy:integer, vacancies:['integer'… |
| ORG-015 | GET | `/v1/positions/export`<br>`PositionController@export` | `org.position.export` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: as_of, q, org_unit_id, status, sort | 200 string |
| ORG-016 | GET | `/v1/positions/grades`<br>`PositionCatalogController@grades` | `org.position.grade.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | C: as_of, active, page, page_size<br>Q: as_of, active, page, page_size | 200 {items:array<{id:integer, code:string, name:string, level:integer, active:boolean}>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_has… |
| ORG-017 | POST | `/v1/positions/grades`<br>`PositionCatalogController@storeGrade` | `org.position.grade.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | mfa-enr | C: code, name, level, active<br>B: code, name, level, active | 200 {id:integer, code:string, name:string, level:integer, active:boolean} |
| ORG-018 | GET | `/v1/positions/{id}`<br>`PositionController@show` | `org.position.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS | — | C: as_of<br>Q: as_of | 200 {id:integer, org_unit_id:['integer', 'null'], code:string, title:string, grade:['string', 'null'], headcount_limit:['integer', 'null'], occupancy:integer, vacancies:['integer'… |
| ORG-019 | PATCH | `/v1/positions/{id}`<br>`PositionController@update` | `org.position.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | mfa-enr | C: title, grade, headcount_limit, status<br>B: title, grade, headcount_limit, status | 200 {id:integer, org_unit_id:['integer', 'null'], code:string, title:string, grade:['string', 'null'], headcount_limit:['integer', 'null'], occupancy:integer, vacancies:['integer'… |
| ORG-020 | GET | `/v1/positions/{id}/requirements`<br>`PositionCatalogController@requirements` | `org.position.qualification.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: as_of, page, page_size<br>Q: as_of, page, page_size | 200 {items:array<{id:integer, position_id:integer, version:integer, requirements_json:object, effective_from:string, recorded_at:['string', 'null']}>, page:integer, page_size:inte… |
| ORG-021 | POST | `/v1/positions/{id}/requirements`<br>`PositionCatalogController@storeRequirements` | `org.position.qualification.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | mfa-enr | C: requirements, effective_from<br>B: requirements, effective_from | 201 {id:integer, position_id:integer, version:integer, requirements_json:object, effective_from:string, recorded_at:['string', 'null']} |
| ORG-022 | GET | `/v1/positions/{id}/staff`<br>`PositionCatalogController@staff` | `org.position.staff.read` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, LM | — | C: as_of<br>Q: as_of | 200 {items:array<{assignment_id:integer, employment_id:integer, employee_no:string, person_name:string, org_unit_id:integer, position_id:integer, position_code:string, position_ti… |
| ORG-023 | GET | `/v1/system/company-profile`<br>`CompanyProfileController@show` | `system.settings.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf | — | 200 {name:string, country_code:string, timezone:string, currency_code:string, calendar_policy:['object', 'null']} |
| ORG-024 | PATCH | `/v1/system/company-profile`<br>`CompanyProfileController@save` | `system.settings.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS, HRA | csrf | C: name, country_code, timezone, currency_code<br>B: name, country_code, timezone, currency_code | 200 {name:string, country_code:string, timezone:string, currency_code:string, calendar_policy:['object', 'null']} |

### Lifecycle / 人事异动（13 routes；GET 4 / POST 8 / PUT 0 / PATCH 1 / DELETE 0）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| LIF-001 | GET | `/v1/employees/{employment_id}/onboarding-checklist`<br>`LifecycleController@onboardingChecklist` | `lifecycle.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, LM | — | — | 200 any |
| LIF-002 | GET | `/v1/lifecycle/cases`<br>`LifecycleController@cases` | `lifecycle.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, LM | — | C: case_type, type, kind, status, employment_id, effective_from, effective_to, as_of, q, page, page_size<br>Q: case_type, status, employment_id, q, page, page_size | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| LIF-003 | GET | `/v1/lifecycle/cases/{caseId}`<br>`LifecycleController@showCase` | `lifecycle.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, LM | — | — | 200 {case_id:integer, employee_name:['string', 'null']} |
| LIF-004 | POST | `/v1/lifecycle/contract-renewals`<br>`LifecycleController@contractRenewal` | `lifecycle.contract.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: employment_id, effective_date, effective_to, expires_at, file_object_id, base_salary_minor, salary_scheme_code, submit<br>B: **MISSING** | 201 any |
| LIF-005 | POST | `/v1/lifecycle/offboardings`<br>`LifecycleController@offboarding` | `lifecycle.offboard.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: employment_id, last_working_date, termination_type, reason_code, checklist, checklist.*.task_code, checklist.*.status, checklist.*.waiver_reason, final_payroll_required, final_payroll_waiver_reason, submit<br>B: **MISSING** | 201 any |
| LIF-006 | POST | `/v1/lifecycle/onboarding`<br>`LifecycleController@onboarding` | `lifecycle.onboarding.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ONB, HRS, REC | — | C: person_id, person, person.legal_name, person.email, person.mobile, person.id_type, person.id_number, employee_no, org_unit_id, position_id, manager_assignment_id, hire_date, employment_type, terms, terms.work_location, terms.work_schedule, terms.probation_end_date, terms.salary_scheme_code, terms.base_salary_minor, terms.salary_currency, terms.notice_period_days, terms.confidentiality, terms.non_compete, terms.signed_at, candidate_id, submit<br>B: **MISSING** | 201 any |
| LIF-007 | POST | `/v1/lifecycle/probation-confirmations`<br>`LifecycleController@probationConfirmation` | `lifecycle.probation.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, LM | — | C: employment_id, effective_date, comment, submit<br>B: **MISSING** | 201 any |
| LIF-008 | POST | `/v1/lifecycle/rehires`<br>`LifecycleController@rehire` | `lifecycle.rehire.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: person_id, previous_employment_id, employee_no, org_unit_id, position_id, manager_assignment_id, hire_date, employment_type, seniority_rule, terms, terms.work_location, terms.work_schedule, terms.base_salary_minor, terms.salary_currency, terms.salary_scheme_code, submit<br>B: **MISSING** | 201 any |
| LIF-009 | POST | `/v1/lifecycle/salary-changes`<br>`LifecycleController@salaryChange` | `lifecycle.terms.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: employment_id, effective_date, base_salary_minor, salary_currency, salary_scheme_code, reason, submit<br>B: **MISSING** | 201 any |
| LIF-010 | GET | `/v1/lifecycle/secondments`<br>`SecondmentController@index` | `lifecycle.secondment.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | mfa-enr | C: employment_id, as_of, page, page_size<br>Q: employment_id, as_of, page, page_size | 200 {items:array<{assignment_id:integer, employment_id:integer, employee_no:string, person_name:string, host_org_unit_id:integer, position_id:['integer', 'null'], assignment_type:… |
| LIF-011 | POST | `/v1/lifecycle/secondments`<br>`SecondmentController@store` | `lifecycle.secondment.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | mfa-enr | C: employment_id, host_org_unit_id, position_id, effective_from, effective_to, reason<br>B: employment_id, host_org_unit_id, position_id, effective_from, effective_to, reason | 201 {assignment_id:integer, employment_id:integer, employee_no:string, person_name:string, host_org_unit_id:integer, position_id:['integer', 'null'], assignment_type:string, is_pr… |
| LIF-012 | POST | `/v1/lifecycle/transfers`<br>`LifecycleController@transfer` | `lifecycle.transfer.manage` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, LM | — | C: employment_id, org_unit_id, position_id, manager_assignment_id, effective_date, reason, salary_scheme_code, base_salary_minor, submit<br>B: **MISSING** | 201 any |
| LIF-013 | PATCH | `/v1/onboarding-tasks/{id}`<br>`LifecycleController@updateChecklistTask` | `lifecycle.checklist.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | — | C: status, waiver_reason<br>B: **MISSING** | 200 any |

### Time / 考勤休假差旅（63 routes；GET 29 / POST 32 / PUT 0 / PATCH 2 / DELETE 0）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| TIM-001 | GET | `/v1/leave/balances/{employment_id}`<br>`LeaveController@balances` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | Q: as_of | 200 array<{leaveTypeCode:string, leaveTypeName:string, unit:string, granted:number, used:number, pending:number, available:number, expiresOn:['string', 'null'], leaveTypeId:intege… |
| TIM-002 | GET | `/v1/leave/ledger/{employment_id}`<br>`LeaveController@ledger` | `time.leave.ledger.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | Q: leave_type_id, as_of | 200 {leave_type_id:integer, leave_type_code:string, summary:{balance}, entries:array<{id:string, occurredAt:['string', 'null'], businessDate:string, effectiveOn:string, entryType:… |
| TIM-003 | POST ⚠️ | `/v1/leave/requests`<br>`LeaveController@retiredAlias` | `time.leave.request` | G: SELF<br>A: SELF | **SA* only** | — | — | — |
| TIM-004 | POST ⚠️ | `/v1/leave/requests/{caseId}/cancel`<br>`LeaveController@retiredAlias` | `time.leave.request.cancel` | G: SELF<br>A: SELF | **SA* only** | — | — | — |
| TIM-005 | POST | `/v1/overtime/records/{recordId}/settlements`<br>`OvertimeController@settle` | `time.overtime.settle` | G: SELF<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | — | C: method, reason<br>B: method, reason | 201 {settlement_id:integer, overtime_record_id:integer, employment_id:integer, method:string, minutes:integer, replayed:boolean} |
| TIM-006 | POST | `/v1/system/calendars/publish`<br>`CalendarAdminController@publish` | `time.calendar.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, ATT | csrf, mfa-enr, mfa-step | C: timezone, workweek, workweek.*, standard_day_minutes, holidays, holidays.*.date, holidays.*.name, holidays.*.type<br>B: timezone, workweek, standard_day_minutes, holidays | 200 {version:integer, timezone:string, workweek:array<integer>, standard_day_minutes:integer, holidays:array<{date:string, name:string, type:string}>} |
| TIM-007 | GET | `/v1/time/attendance`<br>`AttendanceController@month` | `time.attendance.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | Q: month, employment_id | 200 {month:string, timezone:string, employment_id:integer, employeeName:string, days:array<{date:string, weekday:string, status:string, scheduledStart:['string', 'null'], schedule… |
| TIM-008 | GET | `/v1/time/attendance/closings`<br>`AttendanceOpsController@closings` | `time.attendance.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | C: month, page, page_size<br>Q: as_of, page, page_size | 200 {items:array<{id:integer, month:string, status:string, closed_by:['integer', 'null'], closed_at:['string', 'null'], reopened_by:['integer', 'null'], reopened_at:['string', 'nu… |
| TIM-009 | POST | `/v1/time/attendance/closings`<br>`AttendanceClosingController@close` | `time.attendance.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ATT | — | C: month<br>B: month | 201 {closure_id:integer, month:string, status:string, replayed:boolean, fact_version:['integer', 'null'], fact_version_id:['integer', 'null'], source_hash:['string', 'null'], exce… |
| TIM-010 | POST | `/v1/time/attendance/closings/{id}/reopen`<br>`AttendanceClosingController@reopen` | `time.attendance.reopen` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + ATT | — | C: reason<br>B: reason | 200 {closure_id:integer, month:string, status:string, replayed:boolean, fact_version:['integer', 'null'], fact_version_id:['integer', 'null'], source_hash:['string', 'null'], exce… |
| TIM-011 | POST | `/v1/time/attendance/corrections`<br>`AttendanceController@correct` | `time.attendance.correct.request` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ATT, LM | — | C: date, correctionType, firstIn, lastOut, reason, employment_id, business_date, corrected_punches<br>B: date, correctionType, firstIn, lastOut, reason, employment_id | 200 {accepted:boolean, requestNo:string, caseId:integer, correctionId:integer, businessDate:string} |
| TIM-012 | GET | `/v1/time/attendance/devices`<br>`AttendanceOpsController@devices` | `time.attendance.device.read` | G: SELF<br>A: COMPANY | SA* + ATT | — | C: active, page, page_size<br>Q: as_of, active, page, page_size | 200 {items:array<{id:integer, code:string, name:string, adapter:string, health:string, last_seen_at:['string', 'null'], active:boolean}>, page:integer, page_size:integer, total:in… |
| TIM-013 | POST | `/v1/time/attendance/recalculate`<br>`AttendanceClosingController@recalculate` | `time.attendance.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ATT | — | C: month, employment_id<br>B: month, employment_id | 202 {accepted:boolean, month:string, employment_id:['integer', 'null']} |
| TIM-014 | GET | `/v1/time/attendance/records`<br>`AttendanceRecordController@index` | `time.attendance.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | C: employment_id, from, to, page, page_size | 200 object |
| TIM-015 | GET | `/v1/time/attendance/records/export`<br>`AttendanceRecordController@export` | `time.attendance.export` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | **SA* only** | — | C: employment_id, from, to, page, page_size | 200 object |
| TIM-016 | GET | `/v1/time/attendance/rules`<br>`AttendanceOpsController@rules` | `time.attendance.rule.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ATT | — | Q: as_of | 200 {items:array<{id:integer, version:string, effective_from:string, checksum:string, config:object, is_effective:boolean, created_at:['string', 'null']}>, page:integer, page_size… |
| TIM-017 | POST | `/v1/time/attendance/rules`<br>`AttendanceOpsController@publishRule` | `time.attendance.rule.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + ATT | csrf | C: version, effective_from, config<br>B: version, effective_from, config | 201 {id:integer, version:string, effective_from:string, checksum:string, config:{late_grace_source,count_break,overtime_after_scheduled,incomplete_threshold_minutes,rounding_minut… |
| TIM-018 | GET | `/v1/time/attendance/{employment_id}`<br>`AttendanceController@days` | `time.attendance.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | Q: from, to | 200 {items:array<{id:integer, employment_id:integer, business_date:string, status:string, scheduled_minutes:integer, worked_minutes:integer, overtime_minutes:integer, late_minutes… |
| TIM-019 | GET | `/v1/time/calendars`<br>`TimeCatalogController@calendar` | `time.calendar.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT | — | Q: year | 200 {year:integer, timezone:string, workweek:array<integer>, standard_day_minutes:integer, version:integer, holidays:array<{date:string, name:string, type:string, source:['string'… |
| TIM-020 | GET | `/v1/time/leave/balances`<br>`LeaveController@balances` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | Q: as_of, employment_id | 200 array<{leaveTypeCode:string, leaveTypeName:string, unit:string, granted:number, used:number, pending:number, available:number, expiresOn:['string', 'null'], leaveTypeId:intege… |
| TIM-021 | GET | `/v1/time/leave/ledger`<br>`LeaveController@ledger` | `time.leave.ledger.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | Q: leave_type, as_of | 200 {leave_type_id:integer, leave_type_code:string, leave_type_name:string, unit:string, employment_id:integer, as_of:string, opening_minutes:integer, closing_minutes:integer, sum… |
| TIM-022 | GET | `/v1/time/leave/policies`<br>`TimeCatalogController@leavePolicies` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | — | 200 {items:array<{leave_type_code:string, unit:string, expiry_rule:['object', 'null'], legal_basis:['string', 'null'], version:integer, payroll_treatment:string, paid_ratio_scaled… |
| TIM-023 | POST | `/v1/time/leave/policies`<br>`LeavePolicyController@store` | `time.leave.policy.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA, HRS, ATT | csrf, idem | C: leave_type_id, effective_from, effective_to, applies_to, applies_to.scope, accrual, accrual.mode, accrual.minutes_per_year, payroll_treatment, paid_ratio_scaled, accrual.payroll_treatment, accrual.paid_ratio_scaled, carryover, min_notice_days, max_consecutive_days, requires_attachment_over_days, allow_half_day, legal_basis<br>B: * (freeform) | 201 object |
| TIM-024 | POST | `/v1/time/leave/policies/{id}/retire`<br>`LeavePolicyController@retire` | `time.leave.policy.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA, HRS, ATT | csrf, idem | C: reason<br>B: * (freeform) | 200 object |
| TIM-025 | POST | `/v1/time/leave/preview`<br>`LeaveController@preview` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | C: leaveTypeCode, startDate, endDate, halfDay, reason, attachment_reference, employment_id<br>B: leaveTypeCode, startDate, endDate, halfDay, reason, employment_id | 200 {workingDays:integer, requestedDays:number, availableBefore:number, availableAfter:number, unit:string, conflicts:array<{code:string, severity:string, message:string}>, note:s… |
| TIM-026 | GET | `/v1/time/leave/reports/summary`<br>`LeaveReportController@summary` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | C: from, to, leave_type_id, employment_id, org_unit_id, as_of | 200 object |
| TIM-027 | GET | `/v1/time/leave/requests`<br>`LeaveController@requests` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | C: employment_id, leave_type_id, org_unit_id, state, from, to, page, page_size<br>Q: as_of, employment_id | 200 {items:array<{id:integer, caseId:integer, caseNo:string, applicationStatus:string, effectStatus:['string', 'null'], fromDate:string, toDate:string, minutes:integer, state:stri… |
| TIM-028 | POST | `/v1/time/leave/requests`<br>`LeaveController@request` | `time.leave.request` | G: SELF<br>A: SELF | **SA* only** | — | C: leaveTypeCode, startDate, endDate, halfDay, reason, attachment_reference, employment_id<br>B: leaveTypeCode, startDate, endDate, halfDay, reason, employment_id | 200 {caseId:integer, caseNo:string, applicationStatus:string, effectStatus:['string', 'null'], leaveTypeId:integer, requestedMinutes:integer} |
| TIM-029 | POST | `/v1/time/leave/requests/on-behalf`<br>`LeaveOnBehalfController@store` | `time.leave.request.on-behalf` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | csrf, idem | C: employment_id, leaveTypeCode, startDate, endDate, halfDay, reason, attachment_reference<br>B: employment_id, leaveTypeCode, startDate, endDate, halfDay, reason, attachment_reference | 200 object |
| TIM-030 | POST | `/v1/time/leave/requests/{caseId}/cancel`<br>`LeaveController@cancel` | `time.leave.request.cancel` | G: SELF<br>A: SELF | **SA* only** | — | C: reason, revoke<br>B: reason | 200 {caseId:integer, state:string, releasedMinutes:integer, replayed:boolean, applicationStatus:string} |
| TIM-031 | POST | `/v1/time/leave/requests/{caseId}/revoke`<br>`LeaveAdminController@revoke` | `time.leave.admin` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ATT | csrf, idem | C: reason<br>B: * (freeform) | 200 object |
| TIM-032 | GET | `/v1/time/leave/types`<br>`TimeCatalogController@leaveTypes` | `time.leave.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | — | 200 {items:array<{id:integer, code:string, name:string, unit:string, is_statutory:boolean, is_annual:boolean, annual_entitlement_days:['string', 'null'], requires_attachment:boole… |
| TIM-033 | POST | `/v1/time/leave/types`<br>`LeaveTypeController@store` | `time.leave.type.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA, HRS, ATT | csrf, idem | C: code, name, unit, is_statutory, is_annual, requires_attachment, allow_negative<br>B: * (freeform) | 201 object |
| TIM-034 | PATCH | `/v1/time/leave/types/{id}`<br>`LeaveTypeController@update` | `time.leave.type.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA, HRS, ATT | csrf, idem | C: code, unit, name, is_statutory, is_annual, requires_attachment, allow_negative, status<br>B: * (freeform) | 200 object |
| TIM-035 | GET | `/v1/time/overtime/policies`<br>`TimeCatalogController@overtimePolicies` | `time.overtime.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS, ATT, LM | — | C: as_of | 200 {multiplier:string, allow_pay:boolean, allow_timeoff:boolean, statutory_holiday_multiplier:string, source:string, note:string} |
| TIM-036 | POST | `/v1/time/overtime/policies`<br>`TimeCatalogController@storeOvertimePolicy` | `time.overtime.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, ATT | csrf, idem | C: effective_from, effective_to, time_unit_minutes, multiplier, statutory_holiday_multiplier, allow_pay, allow_timeoff, allocation, rounding, legal_basis<br>B: * (freeform) | 201 object |
| TIM-037 | POST | `/v1/time/overtime/policies/{id}/retire`<br>`TimeCatalogController@retireOvertimePolicy` | `time.overtime.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, ATT | csrf, idem | C: reason<br>B: * (freeform) | 200 object |
| TIM-038 | GET | `/v1/time/overtime/records`<br>`TimeCatalogController@overtimeRecords` | `time.overtime.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS, ATT, LM | — | — | 200 {items:array<{id:integer, employment_id:integer, business_date:string, minutes:integer, status:string, case_id:['integer', 'null'], settlement_method:['string', 'null'], settl… |
| TIM-039 | GET | `/v1/time/overtime/requests`<br>`OvertimeRequestController@index` | `time.overtime.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS, ATT, LM | — | C: view, employment_id, status, from, to, page, page_size<br>Q: as_of, employment_id, status, page, page_size | 200 {items:array<{id:integer, employment_id:integer, business_date:string, declared_minutes:integer, confirmed_minutes:['integer', 'null'], status:string, reason:string, case_id:[… |
| TIM-040 | POST | `/v1/time/overtime/requests`<br>`OvertimeRequestController@store` | `time.overtime.request` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | — | C: business_date, declared_minutes, reason, employment_id<br>B: employment_id, business_date, declared_minutes, reason | 200 {id:integer, employment_id:integer, business_date:string, declared_minutes:integer, confirmed_minutes:['integer', 'null'], status:string, reason:string, case_id:['integer', 'n… |
| TIM-041 | POST | `/v1/time/overtime/requests/{id}/approve`<br>`OvertimeRequestController@approve` | `time.overtime.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, ATT | — | C: decision, comment<br>B: decision, comment | 200 {id:integer, employment_id:integer, business_date:string, declared_minutes:integer, confirmed_minutes:['integer', 'null'], status:string, reason:string, case_id:['integer', 'n… |
| TIM-042 | POST | `/v1/time/overtime/requests/{id}/confirm`<br>`OvertimeRequestController@confirm` | `time.overtime.confirm` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ATT, LM | — | C: confirmed_minutes<br>B: confirmed_minutes | 200 {id:integer, employment_id:integer, business_date:string, declared_minutes:integer, confirmed_minutes:['integer', 'null'], status:string, reason:string, case_id:['integer', 'n… |
| TIM-043 | GET | `/v1/time/overtime/settlements`<br>`OvertimeController@settlements` | `time.overtime.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, PAYS, ATT, LM | — | C: employment_id, method | 200 object |
| TIM-044 | GET | `/v1/time/overtime/timeoff-balances`<br>`OvertimeRequestController@timeoffBalances` | `time.timeoff.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, PAYS, LM | — | C: employment_id<br>Q: as_of, employment_id | 200 {items:array<{settlement_id:integer, overtime_record_id:integer, employment_id:integer, business_date:['string', 'null'], method:string, minutes:integer, reason:string, record… |
| TIM-045 | GET | `/v1/time/punches`<br>`AttendanceRecordController@punches` | `time.punch.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | **SA* only** | — | C: employment_id, from, to, page, page_size | 200 object |
| TIM-046 | POST | `/v1/time/punches/import`<br>`AttendanceController@importPunches` | `time.punch.import` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, ATT | — | C: employment_id, punches, punches.*.punched_at_utc, punches.*.source, punches.*.device_id, punches.*.source_local_offset, punches.*.raw_payload_hash<br>B: employment_id, punches | 200 {employment_id:integer, total:integer, created:integer, replayed:integer, items:array<{id:integer, punched_at_utc:string, device_id:['string', 'null'], source:string}>} |
| TIM-047 | GET | `/v1/time/shift-schedules`<br>`AttendanceOpsController@schedules` | `time.shift.schedule.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + ATT, LM | — | C: employment_id, from, to, page, page_size<br>Q: as_of, employment_id, from, to, page, page_size | 200 {items:array<{id:integer, employment_id:integer, business_date:string, shift_template_id:integer, shift_code:['string', 'null'], shift_name:['string', 'null'], start_local_tim… |
| TIM-048 | POST | `/v1/time/shift-schedules`<br>`AttendanceOpsController@storeSchedule` | `time.shift.schedule.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + ATT | csrf, idem | C: employment_id, business_date, shift_template_id<br>B: employment_id, business_date, shift_template_id | 201 {schedule_id:integer, employment_id:integer, business_date:string, shift_template_id:integer, replayed:boolean} |
| TIM-049 | GET | `/v1/time/shifts`<br>`TimeCatalogController@shifts` | `time.shift.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT | — | — | 200 {items:array<{id:integer, code:string, name:string, start_local_time:string, end_local_time:string, crosses_midnight:boolean, break_minutes:integer, late_grace_minutes:integer… |
| TIM-050 | POST | `/v1/time/shifts`<br>`ShiftAdminController@store` | `time.shift.manage` | G: COMPANY<br>A: COMPANY | **SA* only** | csrf, idem | C: code, name, start_local_time, end_local_time, crosses_midnight, break_minutes, late_grace_minutes, early_grace_minutes, standard_hours_decimal, valid_from, valid_to<br>B: * (freeform) | 201 object |
| TIM-051 | PATCH | `/v1/time/shifts/{id}`<br>`ShiftAdminController@update` | `time.shift.manage` | G: COMPANY<br>A: COMPANY | **SA* only** | csrf, idem | C: code, name, start_local_time, end_local_time, crosses_midnight, break_minutes, late_grace_minutes, early_grace_minutes, standard_hours_decimal, valid_from, valid_to<br>B: * (freeform) | 200 object |
| TIM-052 | POST | `/v1/time/shifts/{id}/disable`<br>`ShiftAdminController@disable` | `time.shift.manage` | G: COMPANY<br>A: COMPANY | **SA* only** | csrf, idem | C: reason<br>B: * (freeform) | 200 object |
| TIM-053 | GET | `/v1/travel/expenses`<br>`TravelExpenseController@index` | `time.travel.expense` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf | C: travel_id, page, page_size<br>Q: travel_id, page, page_size | 200 {items:array<{id:integer, travel_id:integer, employment_id:integer, category:string, amount_cents:integer, currency:string, receipt_file_id:['integer', 'null'], status:string,… |
| TIM-054 | POST | `/v1/travel/expenses`<br>`TravelExpenseController@store` | `time.travel.expense.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS | csrf, mfa-enr | C: travel_id, amount_cents, category, receipt_file_id, note<br>B: travel_id, amount_cents, category, receipt_file_id, note | 201 {id:integer, travel_id:integer, employment_id:integer, category:string, amount_cents:integer, currency:string, receipt_file_id:['integer', 'null'], status:string, payment_stat… |
| TIM-055 | GET | `/v1/travel/policies`<br>`TravelPolicyController@index` | `time.travel.policy.read` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA | csrf | C: city_tier, as_of, page, page_size<br>Q: city_tier, as_of, page, page_size | 200 {items:array<{id:integer, city_tier:string, hotel_cap_cents:integer, transport_cap_cents:integer, effective_from:string, version:integer, status:string}>, page:integer, page_s… |
| TIM-056 | POST | `/v1/travel/policies`<br>`TravelPolicyController@store` | `time.travel.policy.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | csrf, mfa-enr | C: city_tier, hotel_cap_cents, transport_cap_cents, effective_from<br>B: city_tier, hotel_cap_cents, transport_cap_cents, effective_from | 201 {id:integer, city_tier:string, hotel_cap_cents:integer, transport_cap_cents:integer, effective_from:string, version:integer, status:string} |
| TIM-057 | GET | `/v1/travel/reports/summary`<br>`TravelReportController@summary` | `time.travel.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf | C: from, to, employment_id, department_id | 200 object |
| TIM-058 | GET | `/v1/travel/requests`<br>`TravelController@index` | `time.travel.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf | C: view, status, from, to, employment_id, department_id, page, page_size | 200 {items:array<{travel_id:integer, employment_id:integer, from_date:string, to_date:string, destination:['string', 'null'], purpose:string, status:string, case_id:['integer', 'n… |
| TIM-059 | POST | `/v1/travel/requests`<br>`TravelController@store` | `time.travel.request` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf | C: employment_id, from_date, to_date, destination, purpose<br>B: employment_id, from_date, to_date, destination, purpose | 201 {travel_id:integer, employment_id:integer, from_date:string, to_date:string, destination:['string', 'null'], purpose:string, status:string, case_id:['integer', 'null'], case_n… |
| TIM-060 | GET | `/v1/travel/requests/{id}`<br>`TravelController@show` | `time.travel.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf | — | 200 {travel_id:integer, employment_id:integer, from_date:string, to_date:string, destination:['string', 'null'], purpose:string, status:string, case_id:['integer', 'null'], case_n… |
| TIM-061 | POST | `/v1/travel/requests/{id}/approve`<br>`TravelController@approve` | `time.travel.approve` | G: MANAGED<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, ATT, LM | csrf, mfa-enr | C: decision, comment<br>B: decision, comment | 200 {travel_id:integer, employment_id:integer, from_date:string, to_date:string, destination:['string', 'null'], purpose:string, status:string, case_id:['integer', 'null'], case_n… |
| TIM-062 | POST | `/v1/travel/requests/{id}/cancel`<br>`TravelController@cancel` | `time.travel.request` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf | C: reason<br>B: reason | 200 {travel_id:integer, employment_id:integer, from_date:string, to_date:string, destination:['string', 'null'], purpose:string, status:string, case_id:['integer', 'null'], case_n… |
| TIM-063 | POST | `/v1/travel/requests/{id}/change`<br>`TravelController@change` | `time.travel.request` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, ATT, LM | csrf, idem | C: from_date, to_date, destination, purpose, reason<br>B: from_date, to_date, destination, purpose, reason | 200 object |

### Workflow / 审批流程（13 routes；GET 5 / POST 7 / PUT 0 / PATCH 0 / DELETE 1）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| WKF-001 | GET | `/v1/cases`<br>`CaseController@index` | `workflow.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ONB, HRS, REC, LM | — | Q: page, page_size, view, status, effect_status, type, business_date | 200 {items:array<{id:integer, case_no:string, type:string, subject_type:string, subject_id:['integer', 'null'], title:string, payload:object, application_status:string, effect_sta… |
| WKF-002 | POST | `/v1/cases`<br>`CaseController@store` | `workflow.case.create` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC | — | C: type, subject_type, subject_id, title, payload, template_id, business_date, submit<br>B: type, subject_type, subject_id, title, template_id, business_date, payload, submit | 201 {id:integer, case_no:string, application_status:string, effect_status:string} |
| WKF-003 | POST | `/v1/cases/{caseId}/decisions`<br>`DecisionController@store` | `workflow.case.decide` | G: CASE[caseId]<br>A: CASE/MANAGED | SA* + HRA, HRS, LM | — | C: action, comment, target_user_id, reason<br>B: action, comment, target_user_id, reason | 200 {case_id:integer, application_status:string, effect_status:string, effects:array<{effect_id:integer, effect_type:string, status:string, attempts:integer, requires_escalation:b… |
| WKF-004 | GET | `/v1/cases/{id}`<br>`CaseController@show` | `workflow.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ONB, HRS, REC, LM | — | — | 200 {id:integer, case_no:string, type:string, subject_type:string, subject_id:['integer', 'null'], title:string, payload:object, application_status:string, effect_status:string, r… |
| WKF-005 | POST | `/v1/cases/{id}/submit`<br>`CaseController@submit` | `workflow.case.create` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC | — | — | 200 {id:integer, application_status:string, effect_status:string} |
| WKF-006 | GET | `/v1/cases/{id}/timeline`<br>`CaseController@timeline` | `workflow.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ONB, HRS, REC, LM | — | — | 200 {case_id:integer, application:{status,submitted_at,closed_at}, effect:{status,effects}, items:array<{type:string, occurred_at:['string', 'null'], event_type:string, actor_user… |
| WKF-007 | POST | `/v1/cases/{id}/withdraw`<br>`CaseController@withdraw` | `workflow.case.create` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC | — | C: comment<br>B: **MISSING** | 200 {id:integer, application_status:string, effect_status:string} |
| WKF-008 | POST | `/v1/delegations`<br>`DelegationController@store` | `workflow.case.decide` | G: SELF<br>A: CASE/MANAGED | SA* + HRA, HRS, LM | — | C: proxy_user_id, valid_from, valid_to, max_amount_minor, scope<br>B: delegate_user_id, capability, from, to, max_amount_minor, scope | 201 {id:integer, proxy_user_id:integer, principal_user_id:integer, valid_from:string, valid_to:string, max_amount_minor:['integer', 'null']} |
| WKF-009 | DELETE | `/v1/delegations/{id}`<br>`DelegationController@destroy` | `workflow.case.decide` | G: SELF<br>A: CASE/MANAGED | SA* + HRA, HRS, LM | — | — | 200 {id:integer, active:boolean, revoked_at:['string', 'null']} |
| WKF-010 | POST | `/v1/effects/{id}/retry`<br>`EffectController@retry` | `workflow.case.admin` | G: SELF<br>A: CASE/COMPANY | **SA* only** | — | C: reason<br>B: reason | 200 {effect_id:integer, case_id:integer, effect_status:string, attempts:integer, requires_escalation:boolean, reason:string} |
| WKF-011 | GET | `/v1/tasks/my`<br>`TaskController@my` | `workflow.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ONB, HRS, REC, LM | — | — | 200 {items:array<{task_id:integer, case_id:integer, case_no:['string', 'null'], title:['string', 'null'], node_key:string, application_status:['string', 'null'], effect_status:['s… |
| WKF-012 | GET | `/v1/workflow/templates`<br>`TemplateController@index` | `workflow.case.read` | G: SELF<br>A: CASE/COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, ONB, HRS, REC, LM | — | — | 200 {items:array<{id:integer, code:string, name:string, version:integer, status:string, definition:object}>, page:integer, page_size:integer, total:integer} |
| WKF-013 | POST | `/v1/workflow/templates`<br>`TemplateController@store` | `workflow.template.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | C: code, name, version, status, definition<br>B: code, name, version, status, definition | 201 {id:integer, code:string, version:integer, status:string} |

### Payroll + Benefits / 薪资福利（51 routes；GET 24 / POST 27 / PUT 0 / PATCH 0 / DELETE 0）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| PAY-001 | GET | `/v1/benefits/enrollments`<br>`BenefitController@enrollments` | `benefit.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, BEN | csrf, mfa-enr | C: employment_id, plan_id, page, page_size<br>Q: employment_id, plan_id, page, page_size | 200 {items:array<any>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partial:boolean, partial_reason:['string', 'null'], dril… |
| PAY-002 | POST | `/v1/benefits/enrollments`<br>`BenefitController@storeEnrollment` | `benefit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, BEN | csrf, mfa-enr, mfa-step | C: plan_id, employment_id, base_amount_cents, effective_from, effective_to<br>B: plan_id, employment_id, base_amount_cents, effective_from, effective_to | 200 {id:integer, plan_id:integer, employment_id:integer, base_amount_cents:integer, employee_rate:string, employer_rate:string, employee_contribution_cents:integer, employer_contr… |
| PAY-003 | GET | `/v1/benefits/plans`<br>`BenefitController@plans` | `benefit.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, BEN | csrf, mfa-enr | C: code, page, page_size<br>Q: as_of, code, page, page_size | 200 {items:array<any>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partial:boolean, partial_reason:['string', 'null'], dril… |
| PAY-004 | POST | `/v1/benefits/plans`<br>`BenefitController@storePlan` | `benefit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, BEN | csrf, mfa-enr, mfa-step | C: code, name, employer_rate, employee_rate, effective_from, effective_to<br>B: code, name, employer_rate, employee_rate, effective_from, effective_to | 200 {id:integer, code:string, name:string, employer_rate:string, employee_rate:string, effective_from:string, effective_to:['string', 'null'], version:integer} |
| PAY-005 | GET | `/v1/benefits/references/enrollments/{id}`<br>`BenefitReferenceController@enrollment` | `benefit.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, BEN | csrf, mfa-enr | — | 200 any |
| PAY-006 | GET | `/v1/benefits/references/plans`<br>`BenefitReferenceController@plans` | `benefit.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, BEN | csrf, mfa-enr | C: employment_id<br>Q: employment_id | 200 {items:array<any>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partial:boolean, partial_reason:['string', 'null'], dril… |
| PAY-007 | GET | `/v1/benefits/transactions`<br>`BenefitController@transactions` | `benefit.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, BEN | csrf, mfa-enr | C: employment_id, enrollment_id, payroll_run_id, period, page, page_size<br>Q: employment_id, enrollment_id, payroll_run_id, period, page, page_size | 200 {items:array<any>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partial:boolean, partial_reason:['string', 'null'], dril… |
| PAY-008 | POST | `/v1/benefits/transactions`<br>`BenefitController@storeTransaction` | `benefit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, BEN | csrf, mfa-enr, mfa-step | C: enrollment_id, period, payroll_run_id<br>B: enrollment_id, period, payroll_run_id | 200 {id:integer, enrollment_id:integer, employment_id:integer, period:string, base_amount_cents:integer, employee_amount_cents:integer, employer_amount_cents:integer, total_amount… |
| PAY-009 | POST | `/v1/benefits/transactions/{id}/reverse`<br>`BenefitController@reverseTransaction` | `benefit.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, BEN | csrf, mfa-enr, mfa-step | C: reason<br>B: reason | 200 {id:integer, enrollment_id:integer, employment_id:integer, period:string, base_amount_cents:integer, employee_amount_cents:integer, employer_amount_cents:integer, total_amount… |
| PAY-010 | GET | `/v1/payroll/adjustments`<br>`CompensationController@adjustments` | `payroll.compensation.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + PAYS, PAYA | csrf | C: employment_id, page, page_size<br>Q: as_of, employment_id, page, page_size | 200 {items:array<{id:integer, employment_id:integer, effective_from:string, currency:string, case_id:integer, compensation_id:integer, reason:string, base_salary_cents:integer, cr… |
| PAY-011 | POST | `/v1/payroll/adjustments`<br>`CompensationController@storeAdjustment` | `payroll.salary-adjustment.manage` | G: COMPANY<br>A: COMPANY | SA* + PAYA | csrf | C: employment_id, effective_from, base_salary_cents, currency, reason, case_id, salary_scheme_code, contract_version_id, payroll_scheme_id, parameter_overrides, effective_to<br>B: employment_id, effective_from, base_salary_cents, currency, reason, case_id, salary_scheme_code | 201 {id:integer, employment_id:integer, effective_from:string, currency:string, case_id:integer, compensation_id:integer, reason:string, base_salary_cents:integer, created_by:inte… |
| PAY-012 | GET | `/v1/payroll/employee-plans`<br>`CompensationController@plans` | `payroll.compensation.read` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + PAYS, PAYA | csrf | C: employment_id, page, page_size<br>Q: as_of, employment_id, page, page_size | 200 {items:array<{id:integer, employment_id:integer, effective_from:string, currency:string, salary_scheme_code:['string', 'null'], contract_version_id:['integer', 'null'], effect… |
| PAY-013 | POST | `/v1/payroll/employee-plans`<br>`CompensationController@storePlan` | `payroll.compensation.manage` | G: COMPANY<br>A: COMPANY | SA* + PAYS | csrf | C: employment_id, effective_from, base_salary_cents, currency, salary_scheme_code, contract_version_id, payroll_scheme_id, payroll_scheme_version, parameter_overrides, effective_to, status<br>B: employment_id, effective_from, base_salary_cents, currency, salary_scheme_code, contract_version_id, payroll_scheme_id, payroll_scheme_version, parameter_overrides, effective_to, status | 201 {id:integer, employment_id:integer, effective_from:string, currency:string, salary_scheme_code:['string', 'null'], contract_version_id:['integer', 'null'], effective_to:['stri… |
| PAY-014 | GET | `/v1/payroll/items`<br>`PayrollCatalogController@items` | `payroll.run.read` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {items:array<{id:integer, code:string, name:string, type:string, taxable:boolean, insurable:boolean, calculation:string, sort_order:integer, status:string}>, page:integer, pag… |
| PAY-015 | POST | `/v1/payroll/items`<br>`PayrollCatalogController@storeItem` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: code, name, type, taxable, insurable, calculation, formula_json, sort_order, amount_cents, base_salary_cents, effective_from, effective_to<br>B: **MISSING** | 201 {id:integer, code:string, name:string, type:string, taxable:boolean, insurable:boolean, calculation:string, sort_order:integer, status:string} |
| PAY-016 | POST | `/v1/payroll/items/{id}/retire`<br>`PayrollCatalogController@retire` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: reason<br>B: * (freeform) | 200 object |
| PAY-017 | POST | `/v1/payroll/items/{id}/versions`<br>`PayrollCatalogController@storeVersion` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: name, type, taxable, insurable, calculation, formula_json, sort_order, effective_from, effective_to, version, amount_cents, base_salary_cents<br>B: * (freeform) | 200 object |
| PAY-018 | GET | `/v1/payroll/management/payslips`<br>`PayrollPayslipController@management` | `payroll.payslip.read` | G: PAYROLL_RUN[run_id]<br>A: COMPANY/PAYROLL_RUN/SELF | SA* + PAYS, PAYA | csrf | C: run_id, employment_id, period<br>Q: run_id, employment_id, period | 200 {items:array<{id:integer, run_id:integer, employment_id:integer, version:integer, gross_cents:integer, deductions_cents:integer, net_cents:integer, employer_cost_cents:integer… |
| PAY-019 | GET | `/v1/payroll/management/payslips/export`<br>`PayrollPayslipController@managementExport` | `payroll.export` | G: PAYROLL_RUN[run_id]<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, mfa-step | C: run_id<br>Q: run_id | 200 {filename:string, content:string, sha256:string} |
| PAY-020 | GET | `/v1/payroll/management/payslips/{id}`<br>`PayrollPayslipController@managementShow` | `payroll.payslip.read` | G: PAYROLL_RUN[id]<br>A: COMPANY/PAYROLL_RUN/SELF | SA* + PAYS, PAYA | csrf | — | 200 {id:integer, run_id:integer, employment_id:integer, version:integer, gross_cents:integer, deductions_cents:integer, net_cents:integer, employer_cost_cents:integer, published_a… |
| PAY-021 | GET | `/v1/payroll/payslips`<br>`PayrollPayslipController@mine` | `payroll.payslip.read.self` | G: SELF<br>A: SELF | **SA* only** | csrf | — | 200 {items:array<{id:integer, run_id:integer, employment_id:integer, version:integer, gross_cents:integer, deductions_cents:integer, net_cents:integer, employer_cost_cents:integer… |
| PAY-022 | GET | `/v1/payroll/payslips/{id}`<br>`PayrollPayslipController@show` | `payroll.payslip.read.self` | G: SELF<br>A: SELF | **SA* only** | csrf | — | 200 {id:integer, run_id:integer, employment_id:integer, version:integer, gross_cents:integer, deductions_cents:integer, net_cents:integer, employer_cost_cents:integer, published_a… |
| PAY-023 | GET | `/v1/payroll/reports/summary`<br>`PayrollReportController@summary` | `payroll.report.read` | G: COMPANY<br>A: COMPANY | **SA* only** | csrf | C: period, from, to, group_by | 200 object |
| PAY-024 | GET | `/v1/payroll/rules`<br>`PayrollCatalogController@rules` | `payroll.run.read` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | C: scheme_item_id<br>Q: scheme_item_id | 200 any |
| PAY-025 | POST | `/v1/payroll/rules/{id}/publish`<br>`PayrollCatalogController@publishRule` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | — | 200 any |
| PAY-026 | POST | `/v1/payroll/rules/{id}/retire`<br>`PayrollCatalogController@retireRule` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: reason<br>B: reason | 200 any |
| PAY-027 | GET | `/v1/payroll/runs`<br>`PayrollRunController@index` | `payroll.run.read` | G: SELF<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {items:array<{id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, … |
| PAY-028 | POST | `/v1/payroll/runs`<br>`PayrollRunController@store` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: scheme_id, period, posting_period, pay_date, run_type, rule_version<br>B: **MISSING** | 201 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-029 | GET | `/v1/payroll/runs/{id}`<br>`PayrollRunController@show` | `payroll.run.read` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-030 | POST | `/v1/payroll/runs/{id}/approve`<br>`PayrollRunController@approve` | `payroll.run.approve` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYA | csrf, mfa-step, idem | C: comment<br>B: **MISSING** | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-031 | POST | `/v1/payroll/runs/{id}/calculate`<br>`PayrollRunController@calculate` | `payroll.run.prepare` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | — | 200 {calculated:integer, failed:integer, gross_cents:integer, deductions_cents:integer, net_cents:integer, employer_cost_cents:integer, run:{id,period,run_type,status,correction_o… |
| PAY-032 | POST | `/v1/payroll/runs/{id}/cancel`<br>`PayrollRunController@cancel` | `payroll.run.prepare` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: reason<br>B: **MISSING** | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-033 | POST | `/v1/payroll/runs/{id}/close`<br>`PayrollRunController@close` | `payroll.run.close` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYA | csrf, mfa-step, idem | — | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-034 | POST | `/v1/payroll/runs/{id}/corrections`<br>`PayrollRunController@correction` | `payroll.run.correct` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, mfa-step, idem | C: period, reason<br>B: **MISSING** | 201 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-035 | POST | `/v1/payroll/runs/{id}/corrections/void`<br>`PayrollRunController@voidCorrection` | `payroll.run.correct` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, mfa-step, idem | C: reason<br>B: reason | 200 any |
| PAY-036 | GET | `/v1/payroll/runs/{id}/employees`<br>`PayrollRunController@employees` | `payroll.run.read` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {items:array<{employment_id:integer, status:string, failure_reason:['string', 'null'], gross_cents:integer, taxable_cents:integer, deductions_cents:integer, net_cents:integer,… |
| PAY-037 | GET | `/v1/payroll/runs/{id}/exports/bank`<br>`PayrollRunController@exportBank` | `payroll.export` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, mfa-step | — | 200 {filename:string, content:string, sha256:string} |
| PAY-038 | GET | `/v1/payroll/runs/{id}/exports/tax`<br>`PayrollRunController@exportTax` | `payroll.export` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, mfa-step | — | 200 {filename:string, content:string, sha256:string} |
| PAY-039 | GET | `/v1/payroll/runs/{id}/inputs`<br>`PayrollRunController@inputs` | `payroll.run.read` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| PAY-040 | POST | `/v1/payroll/runs/{id}/lock-inputs`<br>`PayrollRunController@lockInputs` | `payroll.run.prepare` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | — | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-041 | POST | `/v1/payroll/runs/{id}/mark-paid`<br>`PayrollRunController@markPaid` | `payroll.run.close` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYA | csrf, mfa-step, idem | C: reference, manual_confirmation_reason<br>B: **MISSING** | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-042 | POST | `/v1/payroll/runs/{id}/members`<br>`PayrollRunController@assignMember` | `payroll.run.prepare` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf | C: user_id, member_role, reason<br>B: user_id, member_role, reason | 201 any |
| PAY-043 | POST | `/v1/payroll/runs/{id}/publish`<br>`PayrollRunController@publish` | `payroll.run.publish` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYA | csrf, mfa-step, idem | C: reason<br>B: **MISSING** | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-044 | GET | `/v1/payroll/runs/{id}/reconciliation`<br>`PayrollRunController@reconciliation` | `payroll.run.read` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {run_id:integer, period:string, status:string, employee_count:integer, payslip_count:integer, gross_cents:integer, deductions_cents:integer, net_cents:integer, employer_cost_c… |
| PAY-045 | POST | `/v1/payroll/runs/{id}/reopen`<br>`PayrollRunController@reopen` | `payroll.run.reopen` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | **SA* only** | csrf, mfa-step, idem | C: reason, approver_user_ids, approver_user_ids.*<br>B: **MISSING** | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-046 | POST | `/v1/payroll/runs/{id}/review`<br>`PayrollRunController@review` | `payroll.run.review` | G: PAYROLL_RUN<br>A: COMPANY/PAYROLL_RUN | SA* + PAYA | csrf, mfa-step, idem | C: comment<br>B: **MISSING** | 200 {id:integer, period:string, run_type:string, status:string, correction_of_run_id:['integer', 'null'], pay_date:string, employee_count:integer, created_at:string, gross_cents:i… |
| PAY-047 | POST | `/v1/payroll/scheme-items/{id}/rules`<br>`PayrollCatalogController@storeRule` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: ast, stage, dependencies, rounding_mode<br>B: ast, stage, dependencies, rounding_mode | 200 any |
| PAY-048 | GET | `/v1/payroll/schemes`<br>`PayrollCatalogController@schemes` | `payroll.run.read` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS, PAYA | csrf | — | 200 {items:array<{id:integer, code:string, name:string, currency:string, version:integer, status:string, proration_divisor:string, rounding_mode:string, overtime_multiplier:string… |
| PAY-049 | POST | `/v1/payroll/schemes`<br>`PayrollCatalogController@storeScheme` | `payroll.run.prepare` | G: COMPANY<br>A: COMPANY/PAYROLL_RUN | SA* + PAYS | csrf, idem | C: code, name, currency, version, valid_from, valid_to, proration_divisor, rounding_mode, overtime_multiplier, allow_negative_net, base_salary_cents, items, items.*.item_code, items.*.payroll_item_id, items.*.label, items.*.category, items.*.amount_cents, items.*.calculation, items.*.rate_scaled, items.*.rate, items.*.basis, items.*.formula, items.*.sort_order, items.*.taxable<br>B: **MISSING** | 201 {id:integer, code:string, name:string, currency:string, version:integer, base_salary_cents:integer} |
| PAY-050 | GET | `/v1/payroll/statutory-parameters`<br>`PayrollStatutoryParameterController@index` | `payroll.parameters.read` | G: COMPANY<br>A: COMPANY | SA* + PAYS, PAYA, BEN | csrf | — | 200 {items:array<{id:integer, parameter_set:string, code:string, value_decimal:['string', 'null'], value_int:['integer', 'null'], effective_from:string, effective_to:['string', 'n… |
| PAY-051 | POST | `/v1/payroll/statutory-parameters`<br>`PayrollStatutoryParameterController@store` | `payroll.parameters.manage` | G: COMPANY<br>A: COMPANY | **SA* only** | csrf, mfa-step, idem | C: parameter_set, version, effective_from, effective_to, evidence_ref, is_demo, THRESHOLD_CENTS, MIN_BASE_CENTS, MAX_BASE_CENTS, EMPLOYEE_RATE, EMPLOYER_RATE, MODE, brackets, brackets.*.lower_bound_cents, brackets.*.upper_bound_cents, brackets.*.rate_bps, brackets.*.quick_deduction_cents<br>B: **MISSING** | 201 {version:string, parameter_set:string, rows:integer, is_demo:boolean, demo_notice:['string', 'null']} |

### Talent / 招聘绩效培训（77 routes；GET 35 / POST 37 / PUT 0 / PATCH 5 / DELETE 0）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| TAL-001 | GET | `/v1/performance/bonus-mappings`<br>`PerformanceController@bonusMappings` | `performance.report.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: employment_id, period, status, page, page_size<br>Q: employment_id, period, status, page, page_size | 200 any |
| TAL-002 | POST | `/v1/performance/bonus-mappings`<br>`PerformanceController@storeBonusMapping` | `performance.result.publish` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | csrf | C: snapshot_id, payroll_item_code, period, amount_cents, mapping_version<br>B: snapshot_id, payroll_item_code, period, amount_cents, mapping_version | 200 any |
| TAL-003 | POST | `/v1/performance/bonus-mappings/{id}/approve`<br>`PerformanceController@approveBonusMapping` | `performance.result.publish` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | csrf | — | 200 any |
| TAL-004 | GET | `/v1/performance/calibration`<br>`PerformanceCycleController@calibrations` | `performance.calibration.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | Q: as_of | 200 {items:array<{calibration_id:integer, cycle_id:integer, review_id:integer, previous_rating:['string', 'null'], calibrated_rating:string, reason:string, calibrated_by:integer, … |
| TAL-005 | GET | `/v1/performance/cycles`<br>`PerformanceController@cycles` | `performance.cycle.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | — | 200 any |
| TAL-006 | POST | `/v1/performance/cycles`<br>`PerformanceController@storeCycle` | `performance.cycle.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: name, period_from, period_to<br>B: **MISSING** | 201 any |
| TAL-007 | POST | `/v1/performance/cycles/{id}/publish`<br>`PerformanceCycleController@publishCycle` | `performance.result.publish` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | — | 200 {cycle_id:integer, name:string, period_from:string, period_to:string, status:string, review_count:integer} |
| TAL-008 | GET | `/v1/performance/feedback`<br>`PerformanceCycleController@feedback` | `performance.feedback.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM | — | Q: as_of | 200 {items:array<{feedback_id:integer, cycle_id:integer, review_id:['integer', 'null'], from_employment_id:integer, to_employment_id:integer, feedback_type:string, rating:['string… |
| TAL-009 | POST | `/v1/performance/feedback`<br>`PerformanceCycleController@storeFeedback` | `performance.feedback.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM | — | C: cycle_id, review_id, from_employment_id, to_employment_id, feedback_type, rating, comments, anonymous<br>B: cycle_id, review_id, from_employment_id, to_employment_id, feedback_type, rating, comments, anonymous | 201 {feedback_id:integer, cycle_id:integer, review_id:['integer', 'null'], from_employment_id:integer, to_employment_id:integer, feedback_type:string, rating:['string', 'null'], c… |
| TAL-010 | GET | `/v1/performance/goals`<br>`PerformanceCycleController@goals` | `performance.goal.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | Q: as_of | 200 {items:array<{goal_id:integer, cycle_id:integer, employment_id:integer, indicator_id:['integer', 'null'], title:string, target_value:string, weight:integer, due_on:['string', … |
| TAL-011 | POST | `/v1/performance/goals`<br>`PerformanceCycleController@storeGoal` | `performance.goal.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | C: cycle_id, employment_id, indicator_id, title, target_value, weight, due_on, status<br>B: cycle_id, employment_id, indicator_id, title, target_value, weight, due_on, status | 201 {goal_id:integer, cycle_id:integer, employment_id:integer, indicator_id:['integer', 'null'], title:string, target_value:string, weight:integer, due_on:['string', 'null'], stat… |
| TAL-012 | GET | `/v1/performance/indicators`<br>`PerformanceCycleController@indicators` | `performance.indicator.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | — | Q: as_of | 200 {items:array<{indicator_id:integer, code:string, name:string, category:['string', 'null'], data_source:['string', 'null'], description:['string', 'null'], active:boolean, reco… |
| TAL-013 | POST | `/v1/performance/indicators`<br>`PerformanceCycleController@storeIndicator` | `performance.indicator.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | — | C: code, name, category, data_source, description, active<br>B: code, name, category, data_source, description, active | 201 {indicator_id:integer, code:string, name:string, category:['string', 'null'], data_source:['string', 'null'], description:['string', 'null'], active:boolean, recorded_at:['str… |
| TAL-014 | GET | `/v1/performance/reports`<br>`PerformanceCycleController@reports` | `performance.report.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | Q: as_of | 200 {items:array<{cycle_id:integer, name:string, period_from:string, period_to:string, status:string, review_count:integer, submitted_reviews:integer, draft_reviews:integer, calib… |
| TAL-015 | GET | `/v1/performance/results`<br>`PerformanceCycleController@results` | `performance.result.publish` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | Q: as_of | 200 {items:array<{review_id:integer, cycle_id:integer, employment_id:integer, cycle_status:['string', 'null'], status:string, self_rating:['string', 'null'], manager_rating:['stri… |
| TAL-016 | GET | `/v1/performance/reviews`<br>`PerformanceController@reviews` | `performance.review.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM | — | Q: cycle_id, status | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| TAL-017 | POST | `/v1/performance/reviews`<br>`PerformanceController@storeReview` | `performance.review.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM | — | C: cycle_id, employment_id, manager_employment_id, goals_text, self_assessment, self_rating, manager_assessment, manager_rating, goals, goals.*.title, goals.*.target_value, goals.*.weight, goals.*.self_score, goals.*.manager_score, goals.*.due_on, goals.*.status<br>B: **MISSING** | 201 any |
| TAL-018 | POST | `/v1/performance/reviews/{id}/appeals`<br>`PerformanceController@storeAppeal` | `performance.appeal.manage` | G: SELF<br>A: COMPANY/MANAGED/SELF | SA* + HRA | — | C: reason<br>B: **MISSING** | 201 any |
| TAL-019 | POST | `/v1/performance/reviews/{id}/calibration`<br>`PerformanceCycleController@storeCalibration` | `performance.calibration.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: calibrated_rating, reason<br>B: calibrated_rating, reason | 200 {calibration_id:integer, cycle_id:integer, review_id:integer, previous_rating:['string', 'null'], calibrated_rating:string, reason:string, calibrated_by:integer, recorded_at:[… |
| TAL-020 | POST | `/v1/performance/reviews/{id}/submit`<br>`PerformanceController@submitReview` | `performance.review.submit` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM | — | C: manager_assessment, manager_rating, calibrated_rating<br>B: **MISSING** | 200 any |
| TAL-021 | GET | `/v1/performance/templates`<br>`PerformanceTemplateController@index` | `performance.cycle.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | — | 200 {items:array<{template_id:integer, code:string, name:string, sections:array<{key:string, weight:integer}>, weight_total:integer, version:integer, published_at:['string', 'null… |
| TAL-022 | POST | `/v1/performance/templates`<br>`PerformanceTemplateController@store` | `performance.cycle.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: code, name, sections, sections.*.key, sections.*.weight<br>B: code, name, sections | 201 {template_id:integer, code:string, name:string, sections:array<{key:string, weight:integer}>, weight_total:integer, version:integer, published_at:['string', 'null']} |
| TAL-023 | GET | `/v1/recruitment/board`<br>`RecruitmentFunnelController@board` | `recruitment.requisition.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | — | 200 {items:array<{requisition_id:integer, requisition_no:string, title:string, status:string, org_unit_id:integer, headcount:integer, openings_count:integer, candidate_count:integ… |
| TAL-024 | GET | `/v1/recruitment/budget`<br>`RecruitmentFunnelController@budget` | `recruitment.requisition.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | — | 200 {items:array<{requisition_id:integer, requisition_no:string, title:string, status:string, headcount:integer, budget_minor:['integer', 'null'], budget_currency:['string', 'null… |
| TAL-025 | GET | `/v1/recruitment/candidates`<br>`RecruitmentFunnelController@candidates` | `recruitment.candidate.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | Q: requisition_id, candidate_id, status, search, page, page_size | 200 {items:array<{candidate_id:integer, display_name:string, status:string, has_email:boolean, has_mobile:boolean, source:['string', 'null']}>, page:integer, page_size:integer, to… |
| TAL-026 | POST | `/v1/recruitment/candidates`<br>`RecruitmentController@storeCandidate` | `recruitment.candidate.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: display_name, email, mobile, source<br>B: **MISSING** | 201 any |
| TAL-027 | POST | `/v1/recruitment/candidates/imports`<br>`RecruitmentFunnelController@importCandidates` | `recruitment.candidate.import` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | csrf, mfa-enr | C: requisition_id, source, rows<br>B: requisition_id, source, rows | 201 {import_id:integer, requisition_id:['integer', 'null'], source:string, row_count:integer, accepted_count:integer, rejected_count:integer, rows:array<{row_number:integer, statu… |
| TAL-028 | POST | `/v1/recruitment/candidates/{id}/applications`<br>`RecruitmentController@storeApplication` | `recruitment.candidate.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: requisition_id, opening_id, source<br>B: * (freeform) | 200 object |
| TAL-029 | GET | `/v1/recruitment/candidates/{id}/communications`<br>`RecruitmentFunnelController@communications` | `recruitment.communication.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + REC | — | — | 200 {items:array<{communication_id:integer, candidate_id:integer, channel:string, direction:string, subject:['string', 'null'], body:string, consent_basis:string, sent_at:['string… |
| TAL-030 | POST | `/v1/recruitment/candidates/{id}/communications`<br>`RecruitmentFunnelController@storeCommunication` | `recruitment.communication.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + REC | csrf | C: channel, direction, subject, body, consent_basis, sent_at<br>B: channel, direction, subject, body, consent_basis, sent_at | 201 {communication_id:integer, candidate_id:integer, channel:string, direction:string, subject:['string', 'null'], body:string, consent_basis:string, sent_at:['string', 'null'], r… |
| TAL-031 | POST | `/v1/recruitment/candidates/{id}/convert`<br>`RecruitmentFunnelController@convert` | `recruitment.candidate.convert` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | csrf, mfa-enr | C: org_unit_id, employee_no, hire_date<br>B: org_unit_id, employee_no, hire_date | 200 {conversion_id:integer, candidate_id:integer, employment_id:integer, person_id:integer, offer_id:integer, org_unit_id:integer, employee_no:string, status:string, converted_at:… |
| TAL-032 | GET | `/v1/recruitment/candidates/{id}/evaluations`<br>`RecruitmentFunnelController@evaluations` | `recruitment.evaluation.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + REC, LM | — | — | 200 {items:array<{evaluation_id:integer, candidate_id:integer, interview_id:['integer', 'null'], evaluator_user_id:integer, rating:integer, recommendation:string, strengths:['stri… |
| TAL-033 | POST | `/v1/recruitment/candidates/{id}/evaluations`<br>`RecruitmentFunnelController@storeEvaluation` | `recruitment.evaluation.manage` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + REC, LM | csrf | C: interview_id, rating, recommendation, strengths, concerns, comments<br>B: interview_id, rating, recommendation, strengths, concerns, comments | 201 {evaluation_id:integer, candidate_id:integer, interview_id:['integer', 'null'], evaluator_user_id:integer, rating:integer, recommendation:string, strengths:['string', 'null'],… |
| TAL-034 | GET | `/v1/recruitment/candidates/{id}/interviews`<br>`RecruitmentController@interviews` | `recruitment.interview.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | — | 200 any |
| TAL-035 | POST | `/v1/recruitment/candidates/{id}/interviews`<br>`RecruitmentController@storeInterview` | `recruitment.interview.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: requisition_id, scheduled_at, duration_minutes, interviewer, mode, feedback, recommendation<br>B: **MISSING** | 201 any |
| TAL-036 | PATCH | `/v1/recruitment/candidates/{id}/stage`<br>`RecruitmentController@moveCandidateStage` | `recruitment.candidate.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | csrf | C: status, application_id, requisition_id, reason<br>Q: candidate_id<br>B: status, reason | 200 any |
| TAL-037 | GET | `/v1/recruitment/candidates/{id}/talent-pool`<br>`RecruitmentFunnelController@talentPool` | `recruitment.talent-pool.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | — | 200 {items:array<{tag_id:integer, candidate_id:integer, tag:string, reason:['string', 'null'], retention_until:['string', 'null'], status:string, recorded_at:['string', 'null']}>,… |
| TAL-038 | POST | `/v1/recruitment/candidates/{id}/talent-pool`<br>`RecruitmentFunnelController@storeTalentPoolTag` | `recruitment.talent-pool.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | csrf | C: tag, reason, retention_until<br>B: tag, reason, retention_until | 201 {tag_id:integer, candidate_id:integer, tag:string, reason:['string', 'null'], retention_until:['string', 'null'], status:string, recorded_at:['string', 'null']} |
| TAL-039 | GET | `/v1/recruitment/offers`<br>`RecruitmentController@offers` | `recruitment.offer.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: candidate_id, requisition_id, status, page, page_size<br>Q: candidate_id, requisition_id, status, page, page_size | 200 {items:array<object>, page:integer, page_size:integer, total:integer} |
| TAL-040 | POST | `/v1/recruitment/offers`<br>`RecruitmentController@storeOffer` | `recruitment.offer.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: candidate_id, requisition_id, base_salary_minor, salary_currency, salary_scheme_code, start_date<br>B: candidate_id, requisition_id, base_salary_minor, salary_currency, salary_scheme_code, start_date | 201 any |
| TAL-041 | POST | `/v1/recruitment/offers/{id}/accept`<br>`RecruitmentController@acceptOffer` | `recruitment.offer.accept` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: org_unit_id, employee_no, hire_date<br>B: **MISSING** | 201 any |
| TAL-042 | GET | `/v1/recruitment/reports`<br>`RecruitmentFunnelController@reports` | `recruitment.requisition.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | — | 200 {items:array<{requisition_id:integer, requisition_no:string, title:string, status:string, headcount:integer, openings_count:integer, candidate_count:integer, interview_count:i… |
| TAL-043 | GET | `/v1/recruitment/requisitions`<br>`RecruitmentController@requisitions` | `recruitment.requisition.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: status, search, page, page_size | 200 any |
| TAL-044 | POST | `/v1/recruitment/requisitions`<br>`RecruitmentController@storeRequisition` | `recruitment.requisition.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: org_unit_id, requisition_no, title, headcount, budget_minor, budget_currency, target_start_date<br>B: org_unit_id, requisition_no, title, headcount, budget_minor, budget_currency, target_start_date | 201 any |
| TAL-045 | GET | `/v1/recruitment/requisitions/export`<br>`RecruitmentController@exportRequisitions` | `recruitment.requisition.export`<br>`recruitment.requisition.read` | G: COMPANY/SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: status, search | 200 string |
| TAL-046 | PATCH | `/v1/recruitment/requisitions/{id}`<br>`RecruitmentController@updateRequisition` | `recruitment.requisition.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | csrf | C: org_unit_id, title, headcount, budget_minor, budget_currency, target_start_date<br>B: title, headcount, org_unit_id, budget_minor, budget_currency, target_start_date | 200 any |
| TAL-047 | POST | `/v1/recruitment/requisitions/{id}/close`<br>`RecruitmentController@closeRequisition` | `recruitment.requisition.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | csrf | C: reason<br>B: reason | 200 any |
| TAL-048 | GET | `/v1/recruitment/requisitions/{id}/openings`<br>`RecruitmentOpeningController@index` | `recruitment.requisition.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | — | 200 {items:array<{opening_id:integer, requisition_id:integer, channel:string, status:string, published_at:['string', 'null']}>, page:integer, page_size:integer, total:integer} |
| TAL-049 | POST | `/v1/recruitment/requisitions/{id}/openings`<br>`RecruitmentOpeningController@store` | `recruitment.requisition.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, REC | — | C: channel<br>B: channel | 201 {opening_id:integer, requisition_id:integer, channel:string, status:string, published_at:['string', 'null'], replayed:boolean} |
| TAL-050 | GET | `/v1/training/checkins`<br>`TrainingController@checkins` | `training.checkin.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | Q: session_id, as_of | 200 {items:array<{checkin_id:integer, session_id:integer, employment_id:integer, checked_in_at:['string', 'null'], checked_out_at:['string', 'null'], study_minutes:integer, record… |
| TAL-051 | GET | `/v1/training/courses`<br>`TrainingController@courses` | `training.course.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | Q: plan_id, as_of | 200 {items:array<{course_id:integer, plan_id:['integer', 'null'], code:string, title:string, instructor:['string', 'null'], delivery_mode:string, duration_minutes:integer, cost_ce… |
| TAL-052 | POST | `/v1/training/courses`<br>`TrainingController@storeCourse` | `training.course.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | C: plan_id, code, title, instructor, delivery_mode, duration_minutes, cost_cents, currency, materials, status<br>B: plan_id, code, title, instructor, delivery_mode, duration_minutes, cost_cents, currency, materials, status | 201 {course_id:integer, plan_id:['integer', 'null'], code:string, title:string, instructor:['string', 'null'], delivery_mode:string, duration_minutes:integer, cost_cents:integer, … |
| TAL-053 | PATCH | `/v1/training/courses/{id}`<br>`TrainingController@updateCourse` | `training.course.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | C: title, instructor, duration_minutes, materials, status<br>B: * (freeform) | 200 object |
| TAL-054 | GET | `/v1/training/enrollments`<br>`TrainingController@enrollments` | `training.enrollment.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | Q: session_id, employment_id, as_of | 200 {items:array<{enrollment_id:integer, session_id:integer, employment_id:integer, status:string, attended:boolean, completion_result:['string', 'null'], score:['integer', 'null'… |
| TAL-055 | POST | `/v1/training/enrollments`<br>`TrainingController@storeEnrollment` | `training.enrollment.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: session_id, employment_id<br>B: session_id, employment_id | 200 {enrollment_id:integer, session_id:integer, employment_id:integer, status:string, attended:boolean, completion_result:['string', 'null'], score:['integer', 'null'], completed_… |
| TAL-056 | POST | `/v1/training/enrollments/{id}/cancel`<br>`TrainingController@cancelEnrollment` | `training.enrollment.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: reason<br>B: * (freeform) | 200 object |
| TAL-057 | POST | `/v1/training/enrollments/{id}/complete`<br>`TrainingController@completeEnrollment` | `training.completion.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: attended, completion_result, score, completed_on<br>B: attended, completion_result, score | 200 {enrollment_id:integer, session_id:integer, employment_id:integer, status:string, attended:boolean, completion_result:['string', 'null'], score:['integer', 'null'], completed_… |
| TAL-058 | GET | `/v1/training/exams`<br>`TrainingController@exams` | `training.exam.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | Q: as_of | 200 {items:array<{exam_id:integer, course_id:['integer', 'null'], code:string, title:string, version:integer, passing_score:integer, max_score:integer, status:string, published_at… |
| TAL-059 | POST | `/v1/training/exams`<br>`TrainingController@storeExam` | `training.exam.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | C: course_id, session_id, code, title, passing_score, max_score, publish<br>B: course_id, code, title, passing_score, max_score, publish | 201 {exam_id:integer, course_id:['integer', 'null'], code:string, title:string, version:integer, passing_score:integer, max_score:integer, status:string, published_at:['string', '… |
| TAL-060 | POST | `/v1/training/exams/{id}/attempts`<br>`TrainingController@submitExamAttempt` | `training.exam.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | C: enrollment_id, score, answers<br>B: enrollment_id, score, answers | 200 any |
| TAL-061 | POST | `/v1/training/exams/{id}/publish`<br>`TrainingController@publishExam` | `training.exam.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | — | 200 {exam_id:integer, course_id:['integer', 'null'], code:string, title:string, version:integer, passing_score:integer, max_score:integer, status:string, published_at:['string', '… |
| TAL-062 | GET | `/v1/training/feedback`<br>`TrainingController@feedback` | `training.feedback.manage` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + LM, TRN | csrf | Q: enrollment_id, as_of | 200 {items:array<{training_feedback_id:integer, enrollment_id:integer, session_id:integer, employment_id:integer, rating:['integer', 'null'], comments:string, questionnaire:['obje… |
| TAL-063 | POST | `/v1/training/feedback`<br>`TrainingController@storeFeedback` | `training.feedback.manage` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + LM, TRN | csrf | C: enrollment_id, rating, comments, questionnaire<br>B: enrollment_id, rating, comments, questionnaire | 201 {training_feedback_id:integer, enrollment_id:integer, session_id:integer, employment_id:integer, rating:['integer', 'null'], comments:string, questionnaire:['object', 'null'],… |
| TAL-064 | GET | `/v1/training/plans`<br>`TrainingController@plans` | `training.plan.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | Q: as_of | 200 {items:array<{plan_id:integer, code:string, title:string, year:integer, budget_cents:integer, currency:string, status:string, recorded_at:['string', 'null']}>, page:integer, p… |
| TAL-065 | POST | `/v1/training/plans`<br>`TrainingController@storePlan` | `training.plan.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: code, title, year, budget_cents, currency, status<br>B: code, title, year, budget_cents, currency, status | 201 {plan_id:integer, code:string, title:string, year:integer, budget_cents:integer, currency:string, status:string, recorded_at:['string', 'null']} |
| TAL-066 | GET | `/v1/training/programs`<br>`TrainingController@programs` | `training.program.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, TRN | csrf | Q: as_of | 200 {items:array<{program_id:integer, code:string, title:string, status:string}>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:strin… |
| TAL-067 | POST | `/v1/training/programs`<br>`TrainingController@storeProgram` | `training.program.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: code, title, default_capacity<br>B: code, title, default_capacity | 201 {program_id:integer, code:string, title:string, status:string} |
| TAL-068 | PATCH | `/v1/training/programs/{id}`<br>`TrainingController@updateProgram` | `training.program.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: title, default_capacity, status<br>B: * (freeform) | 200 object |
| TAL-069 | GET | `/v1/training/records`<br>`TrainingController@records` | `training.record.read` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, TRN | csrf | Q: employment_id, as_of | 200 {items:array<{enrollment_id:integer, employment_id:integer, session_id:integer, course_code:['string', 'null'], course_title:['string', 'null'], session_starts_on:['string', '… |
| TAL-070 | GET | `/v1/training/records/export`<br>`TrainingController@exportRecords` | `training.record.read` | G: COMPANY<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, TRN | csrf | Q: fields, employment_id, as_of | 200 {items:array<object>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partial:boolean, partial_reason:['string', 'null'], d… |
| TAL-071 | GET | `/v1/training/report`<br>`TrainingController@report` | `training.report.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM, TRN | csrf | Q: program_id, employment_id, as_of | 200 {items:array<{enrollment_id:integer, session_id:integer, employment_id:integer, status:string, attended:boolean, completion_result:['string', 'null'], score:['integer', 'null'… |
| TAL-072 | GET | `/v1/training/reports`<br>`TrainingController@reports` | `training.report.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT | SA* + HRA, LM, TRN | csrf | Q: plan_id, as_of | 200 {items:array<{plan_id:integer, code:string, title:string, year:integer, budget_cents:integer, training_cost_cents:integer, currency:string, course_count:integer, session_count… |
| TAL-073 | GET | `/v1/training/sessions`<br>`TrainingController@sessions` | `training.session.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | Q: program_id, status, as_of | 200 {items:array<{session_id:integer, program_id:integer, plan_id:['integer', 'null'], course_id:['integer', 'null'], starts_on:string, ends_on:string, starts_at:['string', 'null'… |
| TAL-074 | POST | `/v1/training/sessions`<br>`TrainingController@storeSession` | `training.session.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: program_id, plan_id, course_id, starts_on, ends_on, starts_at, ends_at, capacity, location<br>B: program_id, plan_id, course_id, starts_on, ends_on, starts_at, ends_at, capacity, location | 201 {session_id:integer, program_id:integer, plan_id:['integer', 'null'], course_id:['integer', 'null'], starts_on:string, ends_on:string, starts_at:['string', 'null'], ends_at:['… |
| TAL-075 | PATCH | `/v1/training/sessions/{id}`<br>`TrainingController@updateSession` | `training.session.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, TRN | csrf | C: program_id, plan_id, course_id, starts_on, ends_on, starts_at, ends_at, capacity, location, status<br>B: * (freeform) | 200 object |
| TAL-076 | GET | `/v1/training/sessions/{id}/checkins`<br>`TrainingController@checkins` | `training.checkin.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | Q: as_of | 200 {items:array<{checkin_id:integer, session_id:integer, employment_id:integer, checked_in_at:['string', 'null'], checked_out_at:['string', 'null'], study_minutes:integer, record… |
| TAL-077 | POST | `/v1/training/sessions/{id}/checkins`<br>`TrainingController@storeCheckin` | `training.checkin.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + TRN | csrf | C: employment_id, checked_in_at, checked_out_at<br>B: employment_id, checked_in_at, checked_out_at | 200 {checkin_id:integer, session_id:integer, employment_id:integer, checked_in_at:['string', 'null'], checked_out_at:['string', 'null'], study_minutes:integer, recorded_at:['strin… |

### Engagement / 公告通知（25 routes；GET 9 / POST 14 / PUT 0 / PATCH 1 / DELETE 1）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| ENG-001 | GET | `/v1/engagement/notice-templates`<br>`NoticeGovernanceController@templates` | `engagement.notice.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | — | 200 {items:array<{id:integer, code:string, name:string, version:integer, body_template:string, variables:array<string>, status:string}>, page:integer, page_size:integer, total:int… |
| ENG-002 | POST | `/v1/engagement/notice-templates`<br>`NoticeGovernanceController@storeTemplate` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: code, name, body_template, variables, variables.*<br>B: code, name, body_template, variables | 201 {id:integer, code:string, name:string, version:integer, body_template:string, variables:array<string>, status:string} |
| ENG-003 | GET | `/v1/engagement/notices`<br>`NoticeController@index` | `engagement.notice.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | C: filter, status, q, page, page_size<br>Q: filter, status, q, page, page_size | 200 {items:array<{id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, tr… |
| ENG-004 | POST | `/v1/engagement/notices`<br>`NoticeController@store` | `engagement.notice.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: title, body, audience, audienceLabel, audience_label, orgUnitIds, orgUnitIds.*, org_unit_ids, org_unit_ids.*, roleCodes, roleCodes.*, role_codes, role_codes.*, publishAt, publish_at, expiresAt, expires_at, requiresAck, requires_ack, approvalRequired, approval_required, template_code, business_date<br>B: title, body, audience, audienceLabel, orgUnitIds, roleCodes, publishAt, requiresAck | 201 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-005 | GET | `/v1/engagement/notices/archive`<br>`NoticeGovernanceController@archiveIndex` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<{id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, tr… |
| ENG-006 | POST | `/v1/engagement/notices/audience-preview`<br>`NoticeController@previewAudience` | `engagement.notice.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: audience, audienceLabel, orgUnitIds, orgUnitIds.*, roleCodes, roleCodes.*, business_date<br>B: * (freeform) | 201 object |
| ENG-007 | DELETE | `/v1/engagement/notices/{notice}`<br>`NoticeGovernanceController@trash` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: reason, business_date<br>B: reason, business_date | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-008 | GET | `/v1/engagement/notices/{notice}`<br>`NoticeController@show` | `engagement.notice.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | — | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-009 | PATCH | `/v1/engagement/notices/{notice}`<br>`NoticeController@update` | `engagement.notice.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: title, body, audience, audienceLabel, audience_label, orgUnitIds, orgUnitIds.*, org_unit_ids, org_unit_ids.*, roleCodes, roleCodes.*, role_codes, role_codes.*, publishAt, publish_at, expiresAt, expires_at, requiresAck, requires_ack, template_code, business_date<br>B: title, body, audience, audienceLabel, orgUnitIds, roleCodes, publishAt, requiresAck | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-010 | POST | `/v1/engagement/notices/{notice}/acknowledge`<br>`NoticeController@acknowledge` | `engagement.notice.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | — | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-011 | POST | `/v1/engagement/notices/{notice}/archive`<br>`NoticeGovernanceController@archive` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: reason, business_date<br>B: reason, business_date | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-012 | GET | `/v1/engagement/notices/{notice}/audience`<br>`NoticeGovernanceController@audience` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: as_of<br>Q: as_of | 200 {notice_id:integer, audienceType:string, audienceLabel:string, orgUnitIds:array<integer>, roleCodes:array<string>, recipientUserIds:array<integer>, recipientCount:integer, res… |
| ENG-013 | POST | `/v1/engagement/notices/{notice}/decision`<br>`NoticeGovernanceController@decision` | `engagement.notice.publish` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | mfa-enr, mfa-step | C: action, comment, business_date<br>B: action, comment, business_date | 200 {id:integer, status:string, notice_status:string, application_status:string, case_id:integer} |
| ENG-014 | POST | `/v1/engagement/notices/{notice}/publish`<br>`NoticeGovernanceController@publish` | `engagement.notice.publish` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | mfa-enr, mfa-step | C: business_date<br>B: **MISSING** | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-015 | GET | `/v1/engagement/notices/{notice}/reads`<br>`NoticeGovernanceController@reads` | `engagement.notice.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<{user_id:integer, acknowledged_at:['string', 'null']}>, page:integer, page_size:integer, total:integer, as_of:string, freshness:string, source_hash:string, partia… |
| ENG-016 | GET | `/v1/engagement/notices/{notice}/reads/export`<br>`NoticeGovernanceController@exportReads` | `engagement.notice.export` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | mfa-enr | C: fields<br>Q: fields | 200 {fields:array<string>, rows:array<object>, row_count:integer, as_of:string} |
| ENG-017 | POST | `/v1/engagement/notices/{notice}/remind`<br>`NoticeGovernanceController@remind` | `engagement.notice.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: business_date<br>B: * (freeform) | 200 object |
| ENG-018 | POST | `/v1/engagement/notices/{notice}/restore`<br>`NoticeGovernanceController@restore` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: business_date<br>B: **MISSING** | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-019 | POST | `/v1/engagement/notices/{notice}/restore-trash`<br>`NoticeGovernanceController@restoreTrash` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: business_date<br>B: **MISSING** | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-020 | POST | `/v1/engagement/notices/{notice}/retract`<br>`NoticeController@retract` | `engagement.notice.publish` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | mfa-enr, mfa-step | — | 200 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-021 | GET | `/v1/engagement/notices/{notice}/revisions`<br>`NoticeGovernanceController@revisions` | `engagement.notice.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, LM | — | — | 200 {items:array<{id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, tr… |
| ENG-022 | POST | `/v1/engagement/notices/{notice}/revisions`<br>`NoticeGovernanceController@createRevision` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: business_date<br>B: **MISSING** | 201 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-023 | POST | `/v1/engagement/notices/{notice}/submit`<br>`NoticeGovernanceController@submit` | `engagement.notice.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA | — | C: business_date<br>B: **MISSING** | 201 {id:integer, title:string, summary:string, body:array<string>, status:string, storedStatus:string, application_status:['string', 'null'], effect_status:string, trashed:boolean… |
| ENG-024 | GET | `/v1/engagement/notifications`<br>`NotificationController@index` | `notification.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, TRN, BEN, RPT | — | — | 200 {items:array<{id:integer, type:string, payload:object, read:boolean, valid:boolean, invalidReason:['string', 'null'], delivery:['object', 'null'], createdAt:['string', 'null']… |
| ENG-025 | POST | `/v1/engagement/notifications/{notification}/read`<br>`NotificationController@markRead` | `notification.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, TRN, BEN, RPT | — | — | 200 {id:integer, type:string, payload:object, read:boolean, valid:boolean, invalidReason:['string', 'null'], delivery:{id,status,attempts,provider_message_id,last_error,sent_at}, … |

### Reporting / 报表看板（12 routes；GET 6 / POST 4 / PUT 0 / PATCH 1 / DELETE 1）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| REP-001 | GET | `/v1/reporting/dashboard`<br>`DashboardController@show` | `reporting.dashboard.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, RPT | — | Q: as_of | 200 {asOf:string, freshness:string, freshnessState:string, metrics:array<{code:string, label:string, value:integer, unit:string, unitLabel:string, status:string, availability:stri… |
| REP-002 | GET | `/v1/reporting/dashboard/metrics/{metric}`<br>`DashboardController@metric` | `reporting.dashboard.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, RPT | — | — | 200 {metric:string, label:string, predicate:string, asOf:string, total:integer, unit:string, status:string, reason:['string', 'null'], columns:array<object>, items:array<object>…} |
| REP-003 | GET | `/v1/reporting/definitions`<br>`ReportingController@definitions` | `reporting.report.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, TRN, BEN, RPT | — | C: page, page_size | 200 {items:array<{id:integer, code:string, name:string, description:string, asOfSupported:boolean, drilldownRoute:['string', 'null'], fields:array<object>, filters:array<object>}>… |
| REP-004 | POST | `/v1/reporting/definitions`<br>`ReportingController@createDefinition` | `reporting.definition.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, HRS, RPT | mfa-step | C: code, name, description, source_projection, fields, fields.*, filters<br>B: code, name, description, source_projection, fields, filters | 201 {id:integer, code:string, name:string, description:string, asOfSupported:boolean, drilldownRoute:['string', 'null'], fields:array<object>, filters:array<object>} |
| REP-005 | GET | `/v1/reporting/exports`<br>`ReportingController@exports` | `reporting.export.read` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, RPT | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<{id:string, reportCode:string, reportName:string, status:string, purpose:string, fields:array<string>, fieldWhitelist:array<string>, rowCount:integer, source_hash… |
| REP-006 | POST | `/v1/reporting/exports`<br>`ReportingController@createExport` | `reporting.export` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, RPT | mfa-step, throttle:10,1 | C: reportCode, report_code, purpose, fields, fields.*, filters, asOf, as_of<br>B: definition_code, purpose, filters, fields | 202 {id:string, reportCode:string, reportName:string, status:string, purpose:string, rowCount:integer, createdAt:['string', 'null'], expiresAt:['string', 'null'], downloadCount:in… |
| REP-007 | GET | `/v1/reporting/exports/{jobId}/download`<br>`ReportingController@download` | `reporting.export` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + HRA, RPT | — | Q: token | 200 string |
| REP-008 | POST | `/v1/reporting/run`<br>`ReportingController@run` | `reporting.report.read` | G: SELF<br>A: COMPANY/MANAGED/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, TRN, BEN, RPT | — | C: definition_code, filters, as_of<br>B: definition_code, filters, as_of | 200 {runId:integer, definitionCode:string, title:string, subtitle:string, columns:array<object>, rows:array<object>, chart:array<object>, totalRows:integer, generatedAt:string, wa… |
| REP-009 | GET | `/v1/reporting/subscriptions`<br>`ReportSubscriptionController@index` | `reporting.subscription.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<{id:integer, definitionCode:string, recipientUserId:integer, frequency:string, filters:object, active:boolean, lastRunAt:['string', 'null'], nextRunAt:['string', … |
| REP-010 | POST | `/v1/reporting/subscriptions`<br>`ReportSubscriptionController@store` | `reporting.subscription.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | mfa-step | C: definition_code, recipient_user_id, frequency, filters<br>B: definition_code, recipient_user_id, frequency, filters | 201 {id:integer, definitionCode:string, recipientUserId:integer, frequency:string, filters:object, active:boolean, lastRunAt:['string', 'null'], nextRunAt:['string', 'null'], crea… |
| REP-011 | DELETE | `/v1/reporting/subscriptions/{subscriptionId}`<br>`ReportSubscriptionController@destroy` | `reporting.subscription.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | mfa-step | — | 200 {id:integer, deleted:boolean} |
| REP-012 | PATCH | `/v1/reporting/subscriptions/{subscriptionId}`<br>`ReportSubscriptionController@update` | `reporting.subscription.manage` | G: COMPANY<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT/SELF | SA* + HRA, HRS | mfa-step | C: active, definition_code, recipient_user_id, frequency, filters<br>B: active, definition_code, recipient_user_id, frequency, filters | 200 {id:integer, definitionCode:string, recipientUserId:integer, frequency:string, filters:object, active:boolean, lastRunAt:['string', 'null'], nextRunAt:['string', 'null'], crea… |

### Platform / 平台、系统设置与导入（26 routes；GET 15 / POST 8 / PUT 2 / PATCH 1 / DELETE 0）

| ID | M | Path / controller action | Capability | Gate / anchors | Built-in roles | Guards | Validation | OpenAPI 2xx data |
|---|---|---|---|---|---|---|---|---|
| PLT-001 | GET | `/v1/health`<br>`HealthController` | — | PUBLIC | PUBLIC | — | — | 200 {status:string, workflow_assignees:string, version:string, checks:{db,cache,storage,migrations,installation,administrator}, time:string} |
| PLT-002 | GET | `/v1/health/live`<br>`LivenessController` | — | PUBLIC | PUBLIC | — | — | 200 any |
| PLT-003 | GET | `/v1/health/ready`<br>`ReadinessController` | — | PUBLIC | PUBLIC | — | — | 200 {status:string, workflow_assignees:string, version:string, checks:{db,cache,storage,migrations,installation,administrator}, time:string} |
| PLT-004 | GET | `/v1/imports/jobs`<br>`ImportController@index` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-enr | C: page, page_size, type<br>Q: page, page_size, type | 200 {items:array<{id:integer, type:string, schema_version:string, format:string, status:string, original_name:string, total_rows:integer, valid_rows:integer, invalid_rows:integer,… |
| PLT-005 | POST | `/v1/imports/jobs`<br>`ImportController@upload` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-step, idem | C: type, mode, file<br>B: type, mode, file | 201 {id:integer, type:string, mode:string, schema_version:string, format:string, status:string, original_name:string, file_hash:string, file_size:integer, total_rows:integer…} |
| PLT-006 | GET | `/v1/imports/jobs/{id}`<br>`ImportController@show` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-enr | — | 200 {id:integer, type:string, mode:string, schema_version:string, format:string, status:string, original_name:string, file_hash:string, file_size:integer, total_rows:integer…} |
| PLT-007 | POST | `/v1/imports/jobs/{id}/commit`<br>`ImportController@commit` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-step, idem | C: preview_hash<br>B: preview_hash | 200 {id:integer, type:string, mode:string, schema_version:string, format:string, status:string, original_name:string, file_hash:string, file_size:integer, total_rows:integer…} |
| PLT-008 | GET | `/v1/imports/jobs/{id}/errors`<br>`ImportController@errors` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-enr | — | 200 {items:array<{source_row:integer, external_key:['string', 'null'], validation_status:string, action:['string', 'null'], error_code:['string', 'null'], error_field:['string', '… |
| PLT-009 | GET | `/v1/imports/jobs/{id}/errors.csv`<br>`ImportController@downloadErrors` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-enr | — | 200 string |
| PLT-010 | POST | `/v1/imports/jobs/{id}/retry-failed`<br>`ImportController@retryFailed` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-step, idem | C: preview_hash<br>B: preview_hash | 200 {id:integer, type:string, mode:string, schema_version:string, format:string, status:string, original_name:string, file_hash:string, file_size:integer, total_rows:integer…} |
| PLT-011 | POST | `/v1/imports/jobs/{id}/validate`<br>`ImportController@validate` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-step, idem | — | 200 {id:integer, type:string, mode:string, schema_version:string, format:string, status:string, original_name:string, file_hash:string, file_size:integer, total_rows:integer…} |
| PLT-012 | GET | `/v1/imports/types`<br>`ImportController@types` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-enr | — | 200 {items:array<{type:string, label:string, schema_version:string, capability:string, columns:array<{key:string, header:string, required:boolean, type:string, description:string,… |
| PLT-013 | GET | `/v1/imports/types/{type}/template`<br>`ImportController@template` | `platform.import.job.manage` | G: SELF<br>A: COMPANY/ORG_SUBTREE/ORG_UNIT | SA* + SYS, HRA, HRS, REC, PAYS, ATT, BEN | csrf, mfa-enr | C: format, mode<br>Q: mode, format | 200 string |
| PLT-014 | GET | `/v1/meta`<br>`MetaController` | — | PUBLIC | PUBLIC | — | — | 200 {version:string, environment:string, server_time:string, api_version:string, commit:string, build_time:string, spa_build_sha:string, supported_timezones:array<string>} |
| PLT-015 | GET | `/v1/notification-templates`<br>`NotificationAdminController@templates` | `notification.template.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | C: page, page_size<br>Q: page, page_size | 200 {items:array<{id:integer, code:string, channel:string, subject:string, body:string, version:integer, active:boolean}>, page:integer, page_size:integer, total:integer, as_of:st… |
| PLT-016 | POST | `/v1/notification-templates`<br>`NotificationAdminController@storeTemplate` | `notification.template.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | C: code, channel, subject, body<br>B: code, channel, subject, body | 201 {id:integer, code:string, channel:string, subject:string, body:string, version:integer, active:boolean} |
| PLT-017 | GET | `/v1/notifications/deliveries`<br>`NotificationAdminController@deliveries` | `notification.delivery.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | C: status, page, page_size<br>Q: status, page, page_size | 200 {items:array<{id:integer, delivery_id:integer, template_code:string, recipient_user_id:integer, channel:string, status:string, attempts:integer, provider_message_id:['string',… |
| PLT-018 | POST | `/v1/notifications/deliveries/{id}/retry`<br>`NotificationAdminController@retry` | `notification.delivery.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | — | 200 {id:integer, delivery_id:integer, template_code:string, recipient_user_id:integer, channel:string, status:string, attempts:integer, provider_message_id:['string', 'null'], las… |
| PLT-019 | POST | `/v1/notifications/dispatch`<br>`NotificationAdminController@dispatch` | `notification.delivery.manage` | G: COMPANY<br>A: COMPANY | SA* + HRA | — | C: event_key, template_code, recipient_user_id, variables, variables.*<br>B: event_key, template_code, recipient_user_id, variables | 200 {id:integer, delivery_id:integer, template_code:string, recipient_user_id:integer, channel:string, status:string, attempts:integer, provider_message_id:['string', 'null'], las… |
| PLT-020 | GET | `/v1/platform/features`<br>`FeatureFlagController@index` | `platform.feature.manage` | G: SELF<br>A: COMPANY | SA* + SYS | — | — | 200 any |
| PLT-021 | PUT | `/v1/platform/features/{flag}`<br>`FeatureFlagController@update` | `platform.feature.manage` | G: SELF<br>A: COMPANY | SA* + SYS | — | C: enabled, reason<br>B: enabled, reason | 200 any |
| PLT-022 | GET | `/v1/system/dictionaries`<br>`DictionaryAdminController@dictionaries` | `system.dictionary.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | C: type, page, page_size<br>Q: type, page, page_size | 200 {items:array<{id:integer, type:string, code:string, label:string, sort_order:integer, active:boolean}>, page:integer, page_size:integer, total:integer, as_of:string, freshness… |
| PLT-023 | POST | `/v1/system/dictionaries`<br>`DictionaryAdminController@storeDictionary` | `system.dictionary.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | C: type, code, label, sort_order, active<br>B: type, code, label, sort_order, active | 201 {id:integer, type:string, code:string, label:string, sort_order:integer, active:boolean} |
| PLT-024 | PATCH | `/v1/system/dictionaries/{id}`<br>`DictionaryAdminController@updateDictionary` | `system.dictionary.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | C: label, sort_order, active<br>B: label, sort_order, active | 200 {id:integer, type:string, code:string, label:string, sort_order:integer, active:boolean} |
| PLT-025 | GET | `/v1/system/parameters`<br>`DictionaryAdminController@parameters` | `system.parameter.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | C: key, scope, page, page_size<br>Q: key, scope, page, page_size | 200 {items:array<{id:integer, key:string, scope:string, value:any, sensitive:boolean, masked:boolean}>, page:integer, page_size:integer, total:integer, as_of:string, freshness:str… |
| PLT-026 | PUT | `/v1/system/parameters`<br>`DictionaryAdminController@updateParameter` | `system.parameter.manage` | G: COMPANY<br>A: COMPANY | SA* + SYS | csrf, mfa-enr | C: key, scope, value, sensitive<br>B: key, scope, value, sensitive | 200 {id:integer, key:string, scope:string, value:any, sensitive:boolean, masked:boolean} |

## 4. 能力（Capability）全量盘点

### 4.1 汇总

- 总数 **204**，全部 `state=ACTIVE`，其中 **18** 个 `protected=true`。
- 风险分布：`high` 95；`medium` 53；`critical` 35；`low` 21。
- 字段上限分布：`P1_INTERNAL` 113；`P2_SENSITIVE` 78；`P3_RESTRICTED` 7；`P0_PUBLIC` 6。
- 角色模板实际 **15** 个；显式非 session grant 417 条，加 14 个运行时自动 `iam.session.manage`（SUPER_ADMIN 由通配覆盖）= 431 条有效静态 grant。
- catalog 代码被至少一个路由直接引用：**184**；无直接路由：**20**（其中 8 个是导入 handler 能力）。
- catalog 代码未被普通角色模板显式授予：**14**（`SUPER_ADMIN` 通配仍覆盖；见 4.4）。
- 路由无法由任何普通角色模板同时覆盖全部 capability：**15**（见 8.3）。

### 4.2 capability moduleCode 分布

| moduleCode | capability 数 |
|---|---:|
| 考勤休假 | 40 |
| IAM | 36 |
| 员工档案 | 18 |
| 薪资管理 | 18 |
| 招聘管理 | 15 |
| 组织架构 | 12 |
| 培训管理 | 12 |
| 绩效考核 | 11 |
| 人事异动 | 10 |
| 报表中心 | 6 |
| 审批流程 | 5 |
| 公告通知 | 5 |
| 系统设置 | 4 |
| 福利管理 | 3 |
| 人才管理 | 3 |
| 通知管理 | 3 |
| 平台管理 | 3 |

### 4.3 capability 明细（204 行）

`routes` 是直接带该 capability middleware 的注册路由数；角色模板列为内置普通模板，不含 SA*；`SA*` 通配覆盖全部。

| code | 名称 | moduleCode | actions | anchors | max field | risk / SoD | protected | routes | role templates |
|---|---|---|---|---|---|---|---:|---:|---|
| `iam.user.read` | 读取用户账号 | IAM | read | SELF/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / identity_governance | YES | 4 | SYS, HRA, AUD |
| `iam.user.manage` | 管理用户账号 | IAM | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | critical / identity_governance | — | 0 | SYS, HRA |
| `iam.role.manage` | 管理角色 | IAM | read/create/update | COMPANY | P1_INTERNAL | critical / identity_governance | — | 4 | SYS |
| `iam.binding.manage` | 管理授权绑定 | IAM | read/create/delete | COMPANY | P1_INTERNAL | critical / identity_governance | — | 3 | SYS |
| `iam.session.manage` | 管理本人会话 | IAM | read/revoke | SELF | P0_PUBLIC | low / — | — | 19 | SYS, HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, EMP, AUD, TRN, BEN, RPT |
| `iam.audit.read` | 读取安全审计 | IAM | read/export | COMPANY | P2_SENSITIVE | high / identity_audit | YES | 4 | SYS, AUD |
| `iam.menu.manage` | 管理菜单 | IAM | create/update/delete/sort | COMPANY | P1_INTERNAL | high / identity_governance | — | 4 | SYS, HRA |
| `iam.permission.read` | 读取权限目录 | IAM | read | COMPANY | P1_INTERNAL | medium / identity_governance | YES | 7 | SYS, HRA, AUD |
| `iam.scope.manage` | 管理数据范围 | IAM | create/update/delete | COMPANY | P2_SENSITIVE | critical / identity_governance | — | 2 | SYS, HRA |
| `iam.field.manage` | 管理字段策略 | IAM | create/update | COMPANY | P2_SENSITIVE | critical / identity_governance | — | 2 | SYS, HRA |
| `iam.page.read` | 读取页面目录 | IAM | read | COMPANY | P1_INTERNAL | medium / identity_governance | YES | 4 | SYS |
| `iam.page.create` | 创建页面 | IAM | create | COMPANY | P1_INTERNAL | high / identity_governance | YES | 1 | SYS |
| `iam.page.update` | 更新页面 | IAM | update | COMPANY | P1_INTERNAL | high / identity_governance | YES | 1 | SYS |
| `iam.page.delete` | 退役页面 | IAM | delete | COMPANY | P1_INTERNAL | high / identity_governance | — | 1 | SYS |
| `iam.page.publish` | 发布页面 | IAM | publish | COMPANY | P1_INTERNAL | critical / identity_governance | YES | 1 | SYS |
| `iam.page.disable` | 停用页面 | IAM | disable | COMPANY | P1_INTERNAL | high / identity_governance | — | 1 | SYS |
| `iam.page.sync` | 同步页面目录 | IAM | sync | COMPANY | P1_INTERNAL | critical / identity_governance | YES | 1 | SYS |
| `iam.page.bind-permission` | 绑定页面权限 | IAM | bind | COMPANY | P1_INTERNAL | critical / identity_governance | YES | 2 | SYS |
| `iam.permission.create` | 创建权限资源 | IAM | create | COMPANY | P1_INTERNAL | high / identity_governance | YES | 1 | SYS |
| `iam.permission.update` | 更新权限资源 | IAM | update | COMPANY | P1_INTERNAL | high / identity_governance | YES | 1 | SYS |
| `iam.permission.retire` | 退役权限资源 | IAM | retire | COMPANY | P1_INTERNAL | high / identity_governance | YES | 2 | SYS |
| `iam.permission.activate` | 启用权限资源 | IAM | activate | COMPANY | P1_INTERNAL | high / identity_governance | YES | 1 | SYS |
| `iam.role.read` | 读取角色 | IAM | read | COMPANY | P1_INTERNAL | medium / identity_governance | YES | 6 | SYS |
| `iam.role.create` | 创建角色 | IAM | create | COMPANY | P1_INTERNAL | high / identity_governance | — | 1 | SYS |
| `iam.role.update` | 更新角色 | IAM | update | COMPANY | P1_INTERNAL | high / identity_governance | — | 3 | SYS |
| `iam.role.delete` | 退役角色 | IAM | delete | COMPANY | P1_INTERNAL | critical / identity_governance | — | 1 | SYS |
| `iam.role.copy` | 复制角色 | IAM | copy | COMPANY | P1_INTERNAL | high / identity_governance | — | 1 | SYS |
| `iam.role.authorize` | 角色授权 | IAM | authorize | COMPANY | P2_SENSITIVE | critical / identity_governance | YES | 1 | SYS |
| `iam.role.assign-users` | 分配角色用户 | IAM | assign | COMPANY | P2_SENSITIVE | critical / identity_governance | YES | 0 | SYS |
| `iam.user.create` | 创建用户 | IAM | create | COMPANY | P1_INTERNAL | high / identity_governance | — | 1 | SYS, HRA |
| `iam.user.update` | 更新用户 | IAM | update | COMPANY | P1_INTERNAL | high / identity_governance | — | 2 | SYS, HRA |
| `iam.user.disable` | 停用用户 | IAM | disable | COMPANY | P1_INTERNAL | critical / identity_governance | — | 1 | SYS, HRA |
| `iam.user.reset-password` | 重置用户密码 | IAM | reset-password | COMPANY | P1_INTERNAL | critical / identity_governance | — | 1 | SYS, HRA |
| `iam.user.assign-roles` | 分配用户角色 | IAM | assign-roles | COMPANY | P2_SENSITIVE | critical / identity_governance | YES | 2 | SYS, HRA |
| `iam.user.revoke-session` | 撤销用户会话 | IAM | revoke-session | COMPANY | P1_INTERNAL | high / identity_governance | — | 1 | SYS, HRA |
| `iam.audit.export` | 导出安全审计 | IAM | export | COMPANY | P2_SENSITIVE | high / identity_audit | YES | 0 | SYS |
| `org.unit.read` | 读取组织单元 | 组织架构 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 5 | HRA, ONB, HRS, REC |
| `org.unit.manage` | 管理组织单元 | 组织架构 | create/update/delete | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / — | — | 7 | HRA |
| `org.tree.read` | 读取组织树 | 组织架构 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P0_PUBLIC | low / — | — | 2 | HRA, ONB, HRS, REC, ATT, LM, AUD, TRN, BEN, RPT |
| `org.unit.export` | 导出组织单元 | 组织架构 | export | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / org_export | — | 1 | HRA |
| `org.position.read` | 读取岗位 | 组织架构 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, ONB, HRS |
| `org.position.manage` | 管理岗位 | 组织架构 | create/update/delete | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / org_position | — | 2 | HRA, HRS |
| `org.position.export` | 导出岗位 | 组织架构 | export | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / org_export | — | 1 | HRA |
| `benefit.read` | 读取福利方案 | 福利管理 | read | SELF/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 5 | HRA, BEN |
| `benefit.manage` | 管理福利方案 | 福利管理 | create/update/approve | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | critical / benefit_admin | — | 4 | HRA, BEN |
| `people.employee.read` | 读取员工档案 | 员工档案 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/CASE/PAYROLL_RUN/COMPANY | P2_SENSITIVE | high / — | — | 8 | HRA, ONB, HRS, REC, PAYS, PAYA, ATT, LM, TRN, BEN, RPT |
| `people.employee.manage` | 管理员工档案 | 员工档案 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_manage | — | 21 | HRA, ONB, HRS |
| `people.assignment.manage` | 管理任职关系 | 员工档案 | create/update/end | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / — | — | 1 | HRA, HRS |
| `people.contract.read` | 读取劳动合同 | 员工档案 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 7 | HRA, HRS, PAYS |
| `people.contract.manage` | 管理劳动合同 | 员工档案 | create/update/terminate | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 4 | HRA, HRS |
| `people.contract.delete` | 删除劳动合同 | 员工档案 | delete | COMPANY | P2_SENSITIVE | high / people_contract | — | 1 | HRA |
| `people.contract.restore` | 恢复劳动合同 | 员工档案 | restore | COMPANY | P2_SENSITIVE | high / people_contract | — | 1 | HRA |
| `people.employee.archive` | 归档员工档案 | 员工档案 | archive | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_employee | — | 1 | HRA, HRS |
| `people.employee.restore` | 恢复员工档案 | 员工档案 | restore | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_employee | — | 1 | HRA |
| `people.employee.export` | 导出员工档案 | 员工档案 | export | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_export | — | 1 | HRA, HRS |
| `people.contract.export` | 导出劳动合同 | 员工档案 | export | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_export | — | 1 | HRA, HRS |
| `people.document.download` | 下载员工文档 | 员工档案 | download | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_export | — | 3 | HRA, HRS, REC, ATT |
| `workflow.case.read` | 读取审批事项 | 审批流程 | read | SELF/MANAGED/CASE/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 5 | HRA, ONB, HRS, REC, LM |
| `lifecycle.case.read` | 读取人事异动事项 | 人事异动 | read | SELF/MANAGED/CASE/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | HRA, HRS, REC, LM |
| `lifecycle.onboarding.manage` | 办理入职 | 人事异动 | create | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / lifecycle_people | — | 2 | HRA, ONB, HRS, REC |
| `lifecycle.probation.manage` | 办理试用期转正 | 人事异动 | confirm | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / lifecycle_people | — | 1 | HRA, HRS, LM |
| `lifecycle.transfer.manage` | 办理调动 | 人事异动 | transfer | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / lifecycle_people | — | 1 | HRA, HRS, LM |
| `lifecycle.terms.manage` | 管理雇佣条款版本 | 人事异动 | version | ORG_UNIT/ORG_SUBTREE/COMPANY | P3_RESTRICTED | critical / lifecycle_people | — | 1 | HRA, HRS |
| `lifecycle.offboard.manage` | 办理离职 | 人事异动 | terminate | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | critical / lifecycle_people | — | 1 | HRA, HRS |
| `lifecycle.contract.manage` | 办理合同续签 | 人事异动 | renew | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / lifecycle_people | — | 1 | HRA, HRS |
| `lifecycle.rehire.manage` | 办理返聘 | 人事异动 | rehire | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / lifecycle_people | — | 1 | HRA, HRS |
| `lifecycle.checklist.manage` | 更新异动清单 | 人事异动 | update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 1 | HRA, HRS |
| `workflow.case.create` | 创建审批事项 | 审批流程 | create | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | HRA, HRS, REC |
| `workflow.case.decide` | 作出审批决定 | 审批流程 | decide | CASE/MANAGED | P1_INTERNAL | high / — | — | 3 | HRA, HRS, LM |
| `workflow.case.admin` | 管理审批事项及改派 | 审批流程 | admin/reassign | CASE/COMPANY | P2_SENSITIVE | critical / — | — | 1 | — (SA* only) |
| `workflow.template.manage` | 管理审批流程模板 | 审批流程 | create/update/publish | COMPANY | P1_INTERNAL | high / workflow_admin | — | 1 | HRA |
| `time.attendance.read` | 读取考勤记录 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 4 | HRA, HRS, ATT, LM |
| `time.punch.import` | 导入打卡记录 | 考勤休假 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / — | — | 1 | HRA, ATT |
| `time.attendance.correct.request` | 申请考勤更正 | 考勤休假 | request | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 1 | HRA, ATT, LM |
| `time.calendar.read` | 读取公司日历 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA, HRS, ATT |
| `time.shift.manage` | 管理班次模板 | 考勤休假 | create/update/disable | COMPANY | P1_INTERNAL | high / time_calendar | — | 3 | — (SA* only) |
| `time.punch.read` | 读取打卡记录 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 1 | — (SA* only) |
| `time.attendance.export` | 导出考勤记录 | 考勤休假 | export | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 1 | — (SA* only) |
| `time.shift.read` | 读取班次模板 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA, HRS, ATT |
| `time.attendance.manage` | 管理考勤记录 | 考勤休假 | create/update/correct | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / — | — | 2 | HRA, ATT |
| `time.leave.read` | 读取休假账户 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 7 | HRA, HRS, ATT, LM |
| `time.leave.request` | 提交或撤回休假申请 | 考勤休假 | create/withdraw | SELF | P0_PUBLIC | low / — | — | 2 | — (SA* only) |
| `time.leave.type.manage` | 管理假别 | 考勤休假 | create/update/disable | COMPANY | P1_INTERNAL | high / — | — | 2 | HRA, HRS, ATT |
| `time.leave.policy.read` | 读取休假政策版本 | 考勤休假 | read | COMPANY | P1_INTERNAL | low / — | — | 0 | HRA, HRS, ATT |
| `time.leave.policy.manage` | 管理休假政策版本 | 考勤休假 | create/retire | COMPANY | P2_SENSITIVE | high / — | — | 2 | HRA, HRS, ATT |
| `time.leave.request.on-behalf` | 代提休假申请 | 考勤休假 | create | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / — | — | 1 | HRA, HRS |
| `time.leave.admin` | 发放及调整休假额度 | 考勤休假 | grant/adjust/admin | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 1 | HRA, ATT |
| `time.leave.request.cancel` | 取消休假申请 | 考勤休假 | cancel | SELF | P0_PUBLIC | low / — | — | 2 | — (SA* only) |
| `time.leave.ledger.read` | 读取休假台账 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, HRS, ATT, LM |
| `time.calendar.manage` | 管理公司日历 | 考勤休假 | create/update/publish | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_calendar | — | 1 | SYS, HRA, ATT |
| `time.overtime.read` | 读取加班申请 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 4 | HRA, HRS, PAYS, ATT, LM |
| `time.overtime.request` | 提交或撤回加班申请 | 考勤休假 | create/withdraw | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P0_PUBLIC | low / — | — | 1 | HRA, HRS, ATT, LM |
| `time.overtime.manage` | 管理加班申请 | 考勤休假 | create/update/approve | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_overtime | — | 3 | HRA, HRS, ATT |
| `time.overtime.settle` | 结算或冲销加班 | 考勤休假 | settle/reverse | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_publish | — | 1 | PAYS |
| `time.travel.read` | 读取出差申请 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | HRA, HRS, ATT, LM |
| `time.travel.request` | 提交或取消出差申请 | 考勤休假 | create/update/cancel | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P0_PUBLIC | low / — | — | 3 | HRA, HRS, ATT, LM |
| `time.travel.expense` | 维护差旅费用 | 考勤休假 | create/update | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / time_travel | — | 1 | HRA, HRS, ATT, LM |
| `payroll.report.read` | 读取薪资报表 | 薪资管理 | read/report | COMPANY | P2_SENSITIVE | high / — | — | 1 | — (SA* only) |
| `payroll.run.read` | 读取薪资批次 | 薪资管理 | read | PAYROLL_RUN/COMPANY | P2_SENSITIVE | high / payroll_prepare | — | 8 | PAYS, PAYA |
| `payroll.run.prepare` | 准备薪资批次 | 薪资管理 | prepare | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_prepare | — | 12 | PAYS |
| `payroll.run.review` | 复核薪资批次 | 薪资管理 | review | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_review | — | 1 | PAYA |
| `payroll.run.approve` | 审批薪资批次 | 薪资管理 | approve | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_approve | — | 1 | PAYA |
| `payroll.run.publish` | 发布薪资批次 | 薪资管理 | publish | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_publish | — | 1 | PAYA |
| `payroll.payslip.read` | 读取工资单 | 薪资管理 | read | SELF/PAYROLL_RUN/COMPANY | P3_RESTRICTED | high / payroll_prepare | — | 2 | PAYS, PAYA |
| `payroll.payslip.read.self` | 读取本人历史工资单 | 薪资管理 | read | SELF | P3_RESTRICTED | medium / — | — | 2 | — (SA* only) |
| `payroll.export` | 导出薪资批次 | 薪资管理 | export | PAYROLL_RUN/COMPANY | P3_RESTRICTED | critical / payroll_publish | — | 3 | PAYS |
| `payroll.run.close` | 关闭薪资批次 | 薪资管理 | close | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_publish | — | 2 | PAYA |
| `payroll.run.correct` | 更正薪资批次 | 薪资管理 | create/correct | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_approve | — | 2 | PAYS |
| `payroll.run.reopen` | 重开薪资批次 | 薪资管理 | reopen | PAYROLL_RUN/COMPANY | P2_SENSITIVE | critical / payroll_approve | — | 1 | — (SA* only) |
| `payroll.parameters.read` | 读取薪资参数 | 薪资管理 | read | COMPANY | P2_SENSITIVE | high / payroll_parameters | — | 1 | PAYS, PAYA, BEN |
| `payroll.parameters.manage` | 管理薪资参数 | 薪资管理 | create/approve | COMPANY | P2_SENSITIVE | critical / payroll_parameters | — | 1 | — (SA* only) |
| `talent.recruitment.manage` | 管理招聘事务 | 人才管理 | create/update/admin | ORG_UNIT/ORG_SUBTREE/CASE/COMPANY | P2_SENSITIVE | high / — | — | 0 | REC |
| `talent.performance.manage` | 管理绩效考核 | 人才管理 | create/update/admin | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 0 | — (SA* only) |
| `talent.training.manage` | 管理培训事务 | 人才管理 | create/update/admin | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 0 | — (SA* only) |
| `recruitment.requisition.read` | 读取招聘需求 | 招聘管理 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 6 | HRA, REC |
| `recruitment.board.read` | 读取招聘看板 | 招聘管理 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 0 | HRA, REC |
| `recruitment.budget.read` | 读取招聘预算 | 招聘管理 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 0 | HRA, REC |
| `recruitment.requisition.manage` | 管理招聘需求 | 招聘管理 | create/approve | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 4 | HRA, REC |
| `recruitment.requisition.export` | 导出招聘需求 | 招聘管理 | export | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / recruitment_export | — | 1 | HRA, REC |
| `recruitment.candidate.read` | 读取候选人 | 招聘管理 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 1 | HRA, REC |
| `recruitment.candidate.manage` | 管理候选人 | 招聘管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 3 | HRA, REC |
| `recruitment.interview.manage` | 管理面试 | 招聘管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, REC |
| `recruitment.offer.manage` | 管理录用意向 | 招聘管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P3_RESTRICTED | high / recruitment_offer | — | 2 | HRA, REC |
| `recruitment.offer.accept` | 接受录用意向 | 招聘管理 | accept | ORG_UNIT/ORG_SUBTREE/COMPANY | P3_RESTRICTED | high / recruitment_offer | — | 1 | HRA, REC |
| `performance.cycle.read` | 读取绩效周期 | 绩效考核 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, LM |
| `performance.cycle.manage` | 管理绩效周期 | 绩效考核 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA |
| `performance.review.manage` | 管理绩效评估 | 绩效考核 | create/update | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 2 | HRA, LM |
| `performance.review.submit` | 提交绩效评估 | 绩效考核 | submit | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 1 | HRA, LM |
| `performance.appeal.manage` | 处理绩效申诉 | 绩效考核 | create | SELF/MANAGED/COMPANY | P2_SENSITIVE | medium / — | — | 1 | HRA |
| `performance.calibration.manage` | 管理绩效校准 | 绩效考核 | create/update/publish | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / performance_calibration | — | 2 | HRA |
| `performance.report.read` | 读取绩效报表 | 绩效考核 | read | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA |
| `training.program.read` | 读取培训项目 | 培训管理 | read | SELF/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA, TRN |
| `training.program.manage` | 管理培训项目 | 培训管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, TRN |
| `training.session.manage` | 管理培训场次 | 培训管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | HRA, TRN |
| `training.enrollment.manage` | 管理培训报名 | 培训管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | HRA, TRN |
| `training.completion.manage` | 登记培训完成情况 | 培训管理 | complete | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 1 | HRA, TRN |
| `training.report.read` | 读取培训报表 | 培训管理 | read | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, LM, TRN |
| `engagement.notice.read` | 读取公告 | 公告通知 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 6 | HRA, LM |
| `engagement.notice.manage` | 管理公告 | 公告通知 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 13 | HRA |
| `engagement.notice.publish` | 发布或撤回公告 | 公告通知 | publish/retract | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / notice_publish | — | 3 | HRA |
| `engagement.notice.export` | 导出公告 | 公告通知 | export | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / notice_publish | — | 1 | HRA |
| `notification.read` | 读取通知 | 通知管理 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 2 | HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, TRN, BEN, RPT |
| `engagement.notification.read` | 读取通知 | 公告通知 | read | SELF | P1_INTERNAL | low / — | — | 0 | — (SA* only) |
| `reporting.dashboard.read` | 读取报表看板 | 报表中心 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, RPT |
| `reporting.export` | 导出报表 | 报表中心 | export | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 2 | HRA, RPT |
| `reporting.export.read` | 读取报表导出任务 | 报表中心 | read | SELF/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 1 | HRA, RPT |
| `reporting.report.read` | 读取报表 | 报表中心 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | medium / — | — | 2 | HRA, HRS, REC, PAYS, PAYA, ATT, LM, AUD, TRN, BEN, RPT |
| `reporting.subscription.manage` | 管理报表订阅 | 报表中心 | create/update/delete | SELF/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / report_create | — | 4 | HRA, HRS |
| `platform.settings.read` | 读取系统设置 | 平台管理 | read | COMPANY | P1_INTERNAL | low / — | — | 0 | SYS, HRA, HRS, ATT |
| `system.settings.manage` | 管理系统设置 | 系统设置 | create/update/delete | COMPANY | P2_SENSITIVE | critical / system_config | — | 2 | SYS, HRA |
| `org.position.qualification.manage` | 管理岗位任职资格 | 组织架构 | create/update/delete | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / org_position | — | 2 | HRA, HRS |
| `org.position.grade.manage` | 管理岗位等级 | 组织架构 | create/update | COMPANY | P1_INTERNAL | medium / org_position | — | 2 | HRA |
| `org.position.staff.read` | 读取岗位人员 | 组织架构 | read | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA, HRS, LM |
| `lifecycle.secondment.manage` | 管理借调 | 人事异动 | create/update/terminate | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / lifecycle_people | — | 2 | HRA, HRS |
| `people.document.read` | 读取员工文档 | 员工档案 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 2 | HRA, HRS |
| `people.contract.template.manage` | 管理合同模板 | 员工档案 | create/update/publish | COMPANY | P1_INTERNAL | high / people_manage | — | 2 | HRA |
| `people.contract.amend` | 变更劳动合同 | 员工档案 | amend | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_manage | — | 1 | HRA, HRS |
| `people.contract.terminate` | 终止劳动合同 | 员工档案 | terminate | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | critical / people_manage | — | 1 | HRA |
| `time.attendance.rule.read` | 读取考勤规则 | 考勤休假 | read | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA, ATT |
| `time.attendance.rule.manage` | 管理考勤规则 | 考勤休假 | create/update/publish | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_calendar | — | 1 | ATT |
| `time.shift.schedule.read` | 读取排班计划 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | ATT, LM |
| `time.shift.schedule.manage` | 管理排班计划 | 考勤休假 | create/update/publish | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_calendar | — | 1 | ATT |
| `time.attendance.reopen` | 重开考勤期间 | 考勤休假 | reopen | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_calendar | — | 1 | ATT |
| `time.attendance.device.read` | 读取考勤设备 | 考勤休假 | read | COMPANY | P1_INTERNAL | medium / — | — | 1 | ATT |
| `time.overtime.confirm` | 确认加班申请 | 考勤休假 | confirm | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_overtime | — | 1 | HRA, ATT, LM |
| `time.timeoff.read` | 读取调休余额 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA, PAYS, LM |
| `time.travel.policy.read` | 读取差旅政策 | 考勤休假 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 1 | HRA |
| `time.travel.policy.manage` | 管理差旅政策 | 考勤休假 | create/update/publish | COMPANY | P1_INTERNAL | high / time_travel | — | 1 | HRA |
| `time.travel.approve` | 审批出差申请 | 考勤休假 | approve | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_travel | — | 1 | HRA, HRS, ATT, LM |
| `time.travel.expense.manage` | 管理差旅报销 | 考勤休假 | create/update/submit | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / time_travel | — | 1 | HRA, HRS |
| `payroll.compensation.read` | 读取员工薪酬 | 薪资管理 | read | SELF/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 2 | PAYS, PAYA |
| `payroll.compensation.manage` | 管理员工薪酬 | 薪资管理 | create/update | COMPANY | P2_SENSITIVE | critical / payroll_parameters | — | 1 | PAYS |
| `payroll.salary-adjustment.manage` | 管理调薪 | 薪资管理 | create/approve | COMPANY | P2_SENSITIVE | critical / payroll_approve | — | 1 | PAYA |
| `performance.indicator.manage` | 管理绩效指标 | 绩效考核 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, TRN |
| `performance.goal.manage` | 管理绩效目标 | 绩效考核 | create/update | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | medium / — | — | 2 | HRA, LM |
| `performance.feedback.manage` | 管理绩效反馈 | 绩效考核 | create/update | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | medium / — | — | 2 | HRA, LM |
| `performance.result.publish` | 发布绩效结果 | 绩效考核 | publish | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / performance_calibration | — | 4 | HRA |
| `recruitment.candidate.import` | 导入候选人 | 招聘管理 | create | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / — | — | 1 | HRA, REC |
| `recruitment.evaluation.manage` | 管理候选人评价 | 招聘管理 | create/update | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | medium / — | — | 2 | REC, LM |
| `recruitment.communication.manage` | 管理候选人沟通 | 招聘管理 | create | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | medium / — | — | 2 | REC |
| `recruitment.talent-pool.manage` | 管理人才库标签 | 招聘管理 | create/delete | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | medium / — | — | 2 | HRA, REC |
| `recruitment.candidate.convert` | 办理候选人入职 | 招聘管理 | convert | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | critical / recruitment_offer | — | 1 | HRA, REC |
| `training.plan.manage` | 管理培训计划 | 培训管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 2 | HRA, TRN |
| `training.course.manage` | 管理培训课程 | 培训管理 | create/update | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | TRN |
| `training.checkin.manage` | 登记培训签到 | 培训管理 | create | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 3 | TRN |
| `training.exam.manage` | 管理培训考试 | 培训管理 | create/update/publish | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / — | — | 4 | TRN |
| `training.feedback.manage` | 登记培训反馈 | 培训管理 | create | MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 2 | LM, TRN |
| `training.record.read` | 读取培训记录 | 培训管理 | read | SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | low / — | — | 2 | HRA, TRN |
| `system.dictionary.manage` | 管理数据字典 | 系统设置 | create/update/delete | COMPANY | P1_INTERNAL | high / system_config | — | 3 | SYS |
| `system.parameter.manage` | 管理系统参数 | 系统设置 | create/update | COMPANY | P2_SENSITIVE | high / system_config | — | 2 | SYS |
| `system.backup.manage` | 管理系统备份 | 系统设置 | create/read/restore | COMPANY | P2_SENSITIVE | critical / system_config | — | 0 | — (SA* only) |
| `notification.template.manage` | 管理通知模板 | 通知管理 | create/update | COMPANY | P1_INTERNAL | high / notification_admin | — | 2 | HRA |
| `notification.delivery.manage` | 查看及重试通知发送 | 通知管理 | retry/read | COMPANY | P1_INTERNAL | high / notification_admin | — | 3 | HRA |
| `reporting.definition.manage` | 管理报表定义 | 报表中心 | create/update/publish | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | medium / report_create | — | 1 | HRA, HRS, RPT |
| `platform.feature.manage` | 管理功能开关 | 平台管理 | read/update | COMPANY | P1_INTERNAL | high / system_config | — | 2 | SYS |
| `platform.import.job.manage` | 管理导入任务 | 平台管理 | create/read/validate/commit/retry | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / import_platform | — | 10 | SYS, HRA, HRS, REC, PAYS, ATT, BEN |
| `people.employee.import` | 导入员工档案 | 员工档案 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_manage | — | 0 | HRA, HRS |
| `org.unit.import` | 导入组织单元 | 组织架构 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / org_position | — | 0 | HRA, HRS |
| `org.position.import` | 导入岗位 | 组织架构 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / org_position | — | 0 | HRA, HRS |
| `people.contract.import` | 导入劳动合同 | 员工档案 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / people_contract | — | 0 | HRA, HRS |
| `time.attendance.import` | 导入考勤记录 | 考勤休假 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P1_INTERNAL | high / time_calendar | — | 0 | HRA, HRS, ATT |
| `time.leave.import` | 导入休假数据 | 考勤休假 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / time_leave | — | 0 | HRA, HRS, ATT |
| `payroll.compensation.import` | 导入员工薪酬 | 薪资管理 | import | COMPANY | P3_RESTRICTED | critical / payroll_parameters | — | 0 | PAYS |
| `benefit.import` | 导入福利数据 | 福利管理 | import | ORG_UNIT/ORG_SUBTREE/COMPANY | P2_SENSITIVE | high / benefit_admin | — | 0 | HRA, PAYS, BEN |

### 4.4 未被普通角色模板显式授予的 14 个 capability

> `SUPER_ADMIN` 的 `*` 仍覆盖全部；这些代码在 `capability:audit` 的 wildcard fast-path 下不会报“unissued”。

| code | moduleCode | routes | 结论 |
|---|---|---:|---|
| `workflow.case.admin` | 审批流程 | 1 | 仅 SA* 可达 |
| `time.shift.manage` | 考勤休假 | 3 | 仅 SA* 可达 |
| `time.punch.read` | 考勤休假 | 1 | 仅 SA* 可达 |
| `time.attendance.export` | 考勤休假 | 1 | 仅 SA* 可达 |
| `time.leave.request` | 考勤休假 | 2 | 仅 SA* 可达 |
| `time.leave.request.cancel` | 考勤休假 | 2 | 仅 SA* 可达 |
| `payroll.report.read` | 薪资管理 | 1 | 仅 SA* 可达 |
| `payroll.payslip.read.self` | 薪资管理 | 2 | 仅 SA* 可达 |
| `payroll.run.reopen` | 薪资管理 | 1 | 仅 SA* 可达 |
| `payroll.parameters.manage` | 薪资管理 | 1 | 仅 SA* 可达 |
| `talent.performance.manage` | 人才管理 | 0 | 无直连路由 |
| `talent.training.manage` | 人才管理 | 0 | 无直连路由 |
| `engagement.notification.read` | 公告通知 | 0 | 无直连路由 |
| `system.backup.manage` | 系统设置 | 0 | 无直连路由 |

### 4.5 无直连路由的 capability（20）

| code | moduleCode | 内置角色模板 | 判定 |
|---|---|---|---|
| `iam.user.manage` | IAM | SYS, HRA | 无路由：legacy/被覆盖/未接线 |
| `iam.role.assign-users` | IAM | SYS | 无路由：legacy/被覆盖/未接线 |
| `iam.audit.export` | IAM | SYS | 无路由：legacy/被覆盖/未接线 |
| `time.leave.policy.read` | 考勤休假 | HRA, HRS, ATT | 无路由：legacy/被覆盖/未接线 |
| `talent.recruitment.manage` | 人才管理 | REC | 无路由：legacy/被覆盖/未接线 |
| `talent.performance.manage` | 人才管理 | — (SA* only) | 无路由：legacy/被覆盖/未接线 |
| `talent.training.manage` | 人才管理 | — (SA* only) | 无路由：legacy/被覆盖/未接线 |
| `recruitment.board.read` | 招聘管理 | HRA, REC | 无路由：legacy/被覆盖/未接线 |
| `recruitment.budget.read` | 招聘管理 | HRA, REC | 无路由：legacy/被覆盖/未接线 |
| `engagement.notification.read` | 公告通知 | — (SA* only) | 无路由：legacy/被覆盖/未接线 |
| `platform.settings.read` | 平台管理 | SYS, HRA, HRS, ATT | 无路由：legacy/被覆盖/未接线 |
| `system.backup.manage` | 系统设置 | — (SA* only) | 无路由：legacy/被覆盖/未接线 |
| `people.employee.import` | 员工档案 | HRA, HRS | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `org.unit.import` | 组织架构 | HRA, HRS | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `org.position.import` | 组织架构 | HRA, HRS | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `people.contract.import` | 员工档案 | HRA, HRS | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `time.attendance.import` | 考勤休假 | HRA, HRS, ATT | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `time.leave.import` | 考勤休假 | HRA, HRS, ATT | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `payroll.compensation.import` | 薪资管理 | PAYS | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |
| `benefit.import` | 福利管理 | HRA, PAYS, BEN | 导入 handler 能力：经 `/v1/imports/jobs` commit 时由 handler 校验，无独立路由 |

### 4.6 内置角色模板

| 模板 | 含运行时 session 的 grant 数 | 直接 capability 数 | 备注 |
|---|---:|---:|---|
| `SUPER_ADMIN` | 1 | 1 | 通配 `*` |
| `SYSTEM_ADMIN` | 43 | 43 | 显式能力 |
| `HR_ADMIN` | 137 | 137 | 显式能力 |
| `ONBOARDING_CLERK` | 8 | 8 | 显式能力 |
| `HR_SPECIALIST` | 61 | 61 | 显式能力 |
| `RECRUITER` | 29 | 29 | 显式能力 |
| `PAYROLL_SPECIALIST` | 20 | 20 | 显式能力 |
| `PAYROLL_APPROVER` | 14 | 14 | 显式能力 |
| `ATTENDANCE_SPECIALIST` | 38 | 38 | 显式能力 |
| `LINE_MANAGER` | 34 | 34 | 显式能力 |
| `EMPLOYEE` | 1 | 1 | 仅 intrinsic session |
| `AUDITOR` | 8 | 8 | 显式能力 |
| `TRAINING_ADMIN` | 18 | 18 | 显式能力 |
| `BENEFITS_ADMIN` | 10 | 10 | 显式能力 |
| `REPORT_VIEWER` | 9 | 9 | 显式能力 |

> `RoleTemplateCatalog.php` 文件头仍写“Fourteen code-owned role templates”，但数组实际是 15 个；这是代码注释漂移，不是盘点推算。

## 5. 数据表、关系、唯一约束与状态字段

### 5.1 口径与总量

| 指标 | 数值 |
|---|---:|
| 当前 SQLite 物理表（含 `migrations`） | 185 |
| 非 ledger 表 | 184 |
| migrations 静态声明表（扣除 up() 中 drop 的 `legal_entities`、`user_role_anchors`） | 178 |
| migration 动态 staging 表 | 6（`stg_organizations`, `stg_people`, `stg_assignments`, `stg_terms`, `stg_leave_openings`, `stg_payroll_ytd`） |
| 非主键 unique index | 141 |
| 有非主键 unique 的表 | 131 |
| SQLite FK constraint / 列映射 | 12 / 13（仅 10 张表） |
| 含 status/state 列的表 / 列 | 92 / 100 |

模块归属按表的实际业务 owner 划分；`Platform` 包含框架基础设施表、导入平台、迁移 staging 和平台治理表。

| owner module | 表数 |
|---|---:|
| IAM | 22 |
| People | 15 |
| Organization | 7 |
| Lifecycle | 4 |
| Time | 30 |
| Workflow | 10 |
| Payroll | 22 |
| Talent | 30 |
| Engagement | 7 |
| Reporting | 6 |
| Platform | 31 |

### 5.2 核心关系图（逻辑关系）

数据库实际只声明 12 个 FK（13 个列映射，见 5.3）；以下关系来自 migration 列、model fillable/relation 与 domain service 契约，属于逻辑关系而非全部 DB 强约束。

- **IAM**：`users → sessions/mfa_factors/recovery_codes/user_roles/authority_bindings`；`roles → role_capabilities/role_pages/role_ui_permissions`；`capabilities → role_capabilities/iam_page_actions`；`iam_pages → iam_page_actions/iam_ui_permissions`；`user_roles` 是用户—角色有效期绑定，`authority_bindings` 是最终 principal capability 投影。
- **Organization**：`org_units` 自引用 parent；`org_unit_closure` 保存闭包；`positions → position_grades/position_qualifications/org_units`；`org_unit_headcount_versions` 按 org unit + effective date 版本化；单公司后 `legal_entities` 已 drop，`company_profile` 为单例行。
- **People**：`persons → employments → assignments / employment_terms / employment_contracts → employment_contract_versions / documents`；员工 profile 子表（education/experiences/contacts/certificates/change_requests）以 `employment_id` 归属；`employment_user_links` 仅表示可选账号链接，不创建账号。
- **Lifecycle**：`lifecycle_intents` 以 `case_id` 关联 Workflow case，并引用 employment/offer/result employment；`lifecycle_tasks` 以 case/task_code 唯一；`employment_contract_versions` 按 employment/terms version 持有合同版本快照；checklist template 独立版本。
- **Workflow**：`workflow_templates → workflow_template_nodes`；`cases → workflow_instances / workflow_tasks / decisions / effects / case_events / case_members`；`decisions` 与 `effects` 通过 case、decision_seq、effect_seq 建立不可变链；`effects.reversal_of_id` 唯一。
- **Time**：`attendance_days` 按 employment+business_date 唯一，引用 shift/calendar/rule version；`leave_accounts → leave_ledger_entries → leave_balances/leave_request_projections`；`overtime_requests → overtime_records → overtime_settlements → timeoff_ledger_entries`；`travel policies/request changes/attendance links` 各自按版本或 case 约束。
- **Payroll/Benefits**：`payroll_schemes → payroll_scheme_items → payroll_rule_versions`；`payroll_runs → payroll_run_members / payroll_run_employees / payroll_input_snapshots / payslips → payslip_lines`；`payroll_runs.correction_of_run_id / correction_baseline_run_id` 形成更正链；`benefit_plans → benefit_enrollments → benefit_transactions`；`statutory_parameters → tax_brackets`。
- **Talent**：`recruitment_requisitions → requisition_openings → candidate_applications`；`candidates → interviews/offers/conversions/evaluations/communications/talent_pool_tags`；`performance_cycles → performance_reviews → performance_appeals/performance_result_snapshots`；`training_plans/programs/courses/sessions → enrollments/checkins/exams/attempts`。
- **Engagement**：`notices` 以 `aggregate_id + revision_no` 版本化，关联 `notice_aggregates/notice_acknowledgements/notice_audience_snapshots/notice_reminders/notice_templates`；`notifications → notification_deliveries`，`notification_outbox` 以 event_key 幂等。
- **Reporting**：`report_definitions → report_runs/report_subscriptions/export_jobs`；`reporting_projection_rows` 与 `dashboard_snapshots` 是读模型，不能作为业务事实源。
- **Platform**：`import_jobs → import_rows`；`migration_runs → migration_issues/migration_shadow_rows/stg_*`；另有 audit_events/outbox_events/idempotency_keys/file_objects/menu_overrides/sys_dictionaries/sys_parameters/feature_flags。

### 5.3 实际数据库外键（12 个 constraint / 13 个列映射）

| table.from | → target | on delete |
|---|---|---|
| `iam_page_actions.(capability_code)` | `capabilities.(code)` | NO ACTION |
| `iam_page_actions.(page_code)` | `iam_pages.(page_code)` | NO ACTION |
| `iam_ui_permissions.(page_code)` | `iam_pages.(page_code)` | NO ACTION |
| `migration_issues.(run_id)` | `migration_runs.(id)` | CASCADE |
| `role_ui_permissions.(permission_key,operation_key)` | `iam_ui_permissions.(permission_key,operation_key)` | CASCADE |
| `role_ui_permissions.(role_code)` | `roles.(code)` | CASCADE |
| `stg_assignments.(run_id)` | `migration_runs.(id)` | CASCADE |
| `stg_leave_openings.(run_id)` | `migration_runs.(id)` | CASCADE |
| `stg_organizations.(run_id)` | `migration_runs.(id)` | CASCADE |
| `stg_payroll_ytd.(run_id)` | `migration_runs.(id)` | CASCADE |
| `stg_people.(run_id)` | `migration_runs.(id)` | CASCADE |
| `stg_terms.(run_id)` | `migration_runs.(id)` | CASCADE |

> 这意味着大量 `*_id` 只是逻辑键；删除/归档/重放必须通过 owning service，数据库不会兜底阻止孤儿行。

### 5.4 主要状态机与状态值

| 域 | 字段/位置 | 状态值 / 转移 |
|---|---|---|
| Workflow Case | `cases.status` | DRAFT, SUBMITTED, IN_REVIEW, APPROVED, REJECTED, WITHDRAWN, CANCELLED；DRAFT→SUBMITTED/WITHDRAWN/CANCELLED；SUBMITTED→IN_REVIEW/APPROVED/REJECTED/…；终态 REJECTED/WITHDRAWN/CANCELLED。APPROVED 仍可 CANCELLED，且不等于生效。 |
| Workflow effect | `cases.effect_status`, `effects.status` | NONE/PENDING/SCHEDULED/APPLIED/PARTIAL/FAILED/REVERSED；effect 终态 APPLIED/REVERSED。 |
| Workflow task | `workflow_tasks.status` | PENDING → APPROVED/REJECTED/DELEGATED/CANCELLED/EXPIRED；其余为终态。 |
| Payroll run | `payroll_runs.status` | DRAFT → INPUT_LOCKED → CALCULATED / CALCULATED_WITH_BLOCKERS → REVIEWED → APPROVED → PUBLISHED/PAID → CLOSED；允许的回到 INPUT_LOCKED/REVIEWED 及 CANCELLED 见 `PayrollStateMachine::TRANSITIONS`。 |
| Payroll employee | `payroll_run_employees.status` | PENDING/CALCULATED/EXCLUDED/BLOCKED/FAILED。 |
| Offer | `offers.status` | DRAFT → PENDING_APPROVAL → APPROVED/REJECTED/WITHDRAWN；APPROVED → ACCEPTED/DECLINED/SUPERSEDED/WITHDRAWN；ACCEPTED 等为终态。 |
| Performance review | `performance_reviews.status` | 仅 DRAFT 可 submit；appeal 要求 cycle=PUBLISHED 且 review=SUBMITTED/APPEALED。 |
| Candidate application | `candidate_applications.stage/status` | NEW→SCREENING→INTERVIEW→OFFER→OFFER_ACCEPTED；任意 active 可 REJECTED；CONVERTED/REJECTED 终态；convert 只允许 OFFER_ACCEPTED/CONVERTED。 |
| Notice | `notices.status` | DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, PUBLISHED, RETRACTED, ARCHIVED；另有 `archive_previous_status`。审批走 Workflow，不直接写状态。 |
| Employment | `employments.status` | PROBATION, ACTIVE, LEAVE, SUSPENDED, TERMINATED；`archived_at/archived_by/archive_reason` 是归档维度。 |
| Employment contract | `employment_contracts.status` | DRAFT, PENDING_EFFECTIVE, ACTIVE, EXPIRING, EXPIRED, RENEWED, TERMINATED, ARCHIVED；可操作态 ACTIVE/EXPIRING。 |
| Lifecycle intent | `lifecycle_intents.status` | DRAFT/EFFECTIVE/FAILED；审批 application/effect 状态由 Workflow 另存。 |
| Overtime request | `overtime_requests.status` | SUBMITTED/APPROVED/CONFIRMED/REJECTED/CANCELLED；确认写入 confirmed_minutes，申请声明不得覆盖。 |
| Attendance closure / fact | `attendance_period_closures.status`, `time_payroll_fact_versions.status` | OPEN/CLOSED/REOPENED；fact version 另有 OPEN/CLOSING/CLOSED/REOPENED，CLOSED 只能转 REOPENED，版本不可删除。 |
| Travel | `business_trip_records.status`, `travel_request_changes.status`, `travel_attendance_links.status` | DRAFT/PENDING_APPROVAL/APPROVED/REJECTED/CANCELLED/COMPLETED；变更 PENDING/APPLIED/REJECTED/CANCELLED；考勤链接 ACTIVE/RETIRED。 |

### 5.5 全量表清单（184 张非 ledger 表，含 staging）

列中的 `unique` 是 SQLite 实际非主键唯一索引列集合；`relation *_id` 仅列 schema 中出现的逻辑引用键（排除 `request_id`）；`status/state` 是该表实际列名；`FK` 仅列真实数据库外键。

#### IAM（22 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `auth_events` | 9 | — | user_id, request_id | — | — |
| `authority_bindings` | 18 | (principal_id,capability_code,anchor_type,anchor_key,valid_from,auth_version,source_binding_key) | principal_id, anchor_id, source_id | — | — |
| `break_glass_grants` | 11 | — | requester_user_id, approver_user_id | — | — |
| `capabilities` | 16 | — | — | state | — |
| `iam_catalog_publication_guard` | 1 | — | — | — | — |
| `iam_catalog_revisions` | 10 | (version) | actor_user_id | status | — |
| `iam_data_scope_policies` | 8 | (template_code) | — | — | — |
| `iam_field_policies` | 5 | (field_key) | — | — | — |
| `iam_page_actions` | 11 | (page_code,action_key) | — | state | (capability_code)→capabilities.(code), (page_code)→iam_pages.(page_code) |
| `iam_pages` | 21 | (page_code) | parent_id | state | — |
| `iam_ui_permissions` | 21 | (permission_key,operation_key) | — | state | (page_code)→iam_pages.(page_code) |
| `login_attempts` | 5 | — | — | — | — |
| `mfa_factors` | 11 | (user_id,credential_id) | user_id, credential_id | — | — |
| `password_reset_tokens` | 3 | — | — | — | — |
| `recovery_codes` | 5 | (user_id,code_hash) | user_id | — | — |
| `role_capabilities` | 10 | (role_code,capability_code,anchor_type,anchor_mode,anchor_key) | anchor_id | — | — |
| `role_pages` | 4 | (role_code,page_code) | — | — | — |
| `role_ui_permissions` | 5 | (role_code,permission_key,operation_key) | — | — | (permission_key,operation_key)→iam_ui_permissions.(permission_key,operation_key), (role_code)→roles.(code) |
| `roles` | 11 | — | — | status | — |
| `sessions` | 16 | (token_hash) | user_id | — | — |
| `user_roles` | 17 | — | user_id | state | — |
| `users` | 14 | (username) | person_id | status | — |

#### People（15 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `assignments` | 15 | — | employment_id, org_unit_id, position_id, manager_assignment_id, source_id | — | — |
| `contract_templates` | 9 | (code,version) | — | status | — |
| `documents` | 12 | (owner_type,owner_id,category,version) | owner_id, file_object_id | — | — |
| `employee_certificates` | 12 | — | employment_id, document_id | — | — |
| `employee_change_requests` | 12 | — | employment_id, case_id | status | — |
| `employee_contacts` | 12 | — | employment_id | — | — |
| `employee_educations` | 12 | — | employment_id | — | — |
| `employee_experiences` | 12 | — | employment_id | — | — |
| `employee_import_batches` | 12 | — | — | status | — |
| `employment_contracts` | 24 | (contract_no) | employment_id, previous_contract_id, renewed_by_id, template_id, source_id | status | — |
| `employment_terms` | 20 | (employment_id,version) | employment_id, source_id | — | — |
| `employment_user_links` | 10 | (user_id,employment_id,valid_from) | user_id, employment_id, source_id | — | — |
| `employments` | 19 | (employee_no) | person_id, source_id | status | — |
| `people_onboarding_drafts` | 11 | (pending_employee_no)<br>(case_id)<br>(idempotency_key) | case_id | status | — |
| `persons` | 13 | (id_type,id_number_hash) | — | — | — |

#### Organization（7 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `company_profile` | 8 | — | — | — | — |
| `org_unit_closure` | 9 | — | ancestor_id, descendant_id, source_id | — | — |
| `org_unit_headcount_versions` | 8 | (org_unit_id,effective_from) | org_unit_id | — | — |
| `org_units` | 16 | (code) | parent_id, source_id, manager_employment_id | status | — |
| `position_grades` | 7 | (code) | — | — | — |
| `position_qualifications` | 8 | (position_id,version) | position_id | — | — |
| `positions` | 15 | (code) | org_unit_id, source_id | status | — |

#### Lifecycle（4 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `employment_contract_versions` | 23 | (employment_id,terms_version) | employment_id, file_object_id, source_id, contract_id | status | — |
| `lifecycle_intents` | 20 | (case_type,offer_id)<br>(case_id) | case_id, subject_id, employment_id, result_employment_id, offer_id | status | — |
| `lifecycle_tasks` | 17 | (case_id,task_code) | case_id, employment_id, completed_by_user_id, source_id | status | — |
| `onboarding_checklist_templates` | 7 | (task_code) | — | — | — |

#### Time（30 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `attendance_corrections` | 9 | (case_id) | employment_id, case_id | — | — |
| `attendance_days` | 16 | (employment_id,business_date) | employment_id, shift_template_id | status | — |
| `attendance_devices` | 9 | (code) | — | — | — |
| `attendance_period_closures` | 11 | (month) | current_fact_version_id | status | — |
| `attendance_rule_versions` | 6 | (version) | — | — | — |
| `business_trip_records` | 11 | — | employment_id, case_id | status | — |
| `holidays` | 7 | (date) | — | — | — |
| `leave_accounts` | 7 | (employment_id,leave_type_id,opened_on) | employment_id, leave_type_id | — | — |
| `leave_balances` | 13 | (employment_id,leave_type_id) | employment_id, leave_type_id | — | — |
| `leave_ledger_entries` | 14 | (employment_id,leave_type_id,source_type,source_id,account) | employment_id, leave_type_id, source_id, case_id | — | — |
| `leave_policy_versions` | 21 | (leave_type_id,version) | leave_type_id | status | — |
| `leave_request_projections` | 13 | (case_id) | employment_id, leave_type_id, case_id, actor_user_id, leave_policy_version_id, org_unit_id | state | — |
| `leave_types` | 15 | (code) | — | status | — |
| `legal_entity_calendars` | 7 | — | — | — | — |
| `overtime_policy_versions` | 19 | (version) | — | status | — |
| `overtime_records` | 7 | — | employment_id, case_id | status | — |
| `overtime_requests` | 14 | (employment_id,business_date)<br>(overtime_record_id) | employment_id, case_id, overtime_record_id, policy_version_id | status | — |
| `overtime_settlements` | 11 | (overtime_record_id) | overtime_record_id, employment_id, payroll_run_id, leave_ledger_entry_id | — | — |
| `punch_records` | 8 | (employment_id,raw_payload_hash) | employment_id, device_id | — | — |
| `shift_assignments` | 7 | — | employment_id, shift_template_id | — | — |
| `shift_schedules` | 6 | (employment_id,business_date) | employment_id, shift_template_id | — | — |
| `shift_templates` | 19 | (code,version,valid_from) | source_id | — | — |
| `time_payroll_fact_rows` | 25 | (fact_version_id,employment_id,business_date,source_type,source_id) | fact_version_id, employment_id, leave_type_id, leave_policy_version_id, source_id | approval_status | — |
| `time_payroll_fact_versions` | 16 | (period,version) | reopened_from_version_id | status | — |
| `time_period_locks` | 4 | (month) | — | — | — |
| `timeoff_ledger_entries` | 11 | (overtime_settlement_id) | employment_id, overtime_settlement_id | — | — |
| `travel_attendance_links` | 11 | (travel_id) | travel_id, employment_id, source_case_id | status | — |
| `travel_expenses` | 10 | — | employment_id, travel_id, receipt_file_id | status | — |
| `travel_policies` | 9 | (city_tier,version)<br>(city_tier,effective_from) | — | status | — |
| `travel_request_changes` | 12 | (case_id) | travel_id, employment_id, case_id | status | — |

#### Workflow（10 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `case_events` | 6 | — | case_id, actor_user_id | — | — |
| `case_members` | 5 | (case_id,user_id,role) | case_id, user_id | — | — |
| `cases` | 18 | (case_no) | subject_id, requester_user_id, template_id | status, effect_status | — |
| `decisions` | 12 | (case_id,node_key,actor_user_id,decision_seq) | case_id, actor_user_id, request_id | — | — |
| `effects` | 18 | (reversal_of_id)<br>(effect_type,aggregate_id,effect_seq) | case_id, decision_id, aggregate_id, reversal_of_id | status | — |
| `workflow_delegations` | 12 | — | proxy_user_id, principal_user_id | — | — |
| `workflow_instances` | 6 | (case_id) | case_id | status | — |
| `workflow_tasks` | 8 | (case_id,node_key,assignee_user_id) | case_id, assignee_user_id | status | — |
| `workflow_template_nodes` | 11 | (template_id,key) | template_id | — | — |
| `workflow_templates` | 7 | (code,version) | — | status | — |

#### Payroll（22 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `benefit_enrollments` | 9 | (employment_id,plan_id,effective_from,version) | employment_id, plan_id | — | — |
| `benefit_plans` | 10 | (code,version) | — | — | — |
| `benefit_transactions` | 17 | (reversal_of_id)<br>(enrollment_id,period,entry_type) | employment_id, enrollment_id, payroll_run_id, reversal_of_id, reversed_by_id | status | — |
| `employee_compensations` | 19 | (employment_id,effective_from) | employment_id, contract_version_id, payroll_scheme_id, approved_case_id, source_id, supersedes_id | status | — |
| `payroll_adjustments` | 10 | — | run_id, employment_id, case_id | — | — |
| `payroll_input_snapshots` | 8 | (run_id,employment_id,snapshot_type,snapshot_version) | run_id, employment_id | — | — |
| `payroll_item_versions` | 18 | (payroll_item_id,version) | payroll_item_id | status | — |
| `payroll_items` | 5 | (code) | — | status | — |
| `payroll_receipts` | 9 | — | run_id | — | — |
| `payroll_rule_versions` | 17 | (scheme_item_id,version) | scheme_item_id | status | — |
| `payroll_run_employees` | 21 | (run_id,employment_id) | run_id, employment_id | status | — |
| `payroll_run_members` | 9 | (run_id,user_id,member_role) | run_id, user_id | — | — |
| `payroll_runs` | 55 | — | scheme_id, correction_of_run_id, approval_case_id, correction_baseline_run_id | status, approval_effect_status, payslip_status, disbursement_status, correction_status | — |
| `payroll_scheme_items` | 15 | (scheme_id,item_code) | scheme_id, payroll_item_id | — | — |
| `payroll_schemes` | 16 | (code,version) | — | status | — |
| `payroll_ytd` | 15 | (employment_id,tax_year) | employment_id, last_run_id, source_id | — | — |
| `payroll_ytd_ledger_entries` | 16 | (source_run_id,employment_id,entry_type) | employment_id, source_run_id, source_employee_id | — | — |
| `payslip_lines` | 13 | — | payslip_id, source_id | — | — |
| `payslips` | 12 | (run_id,employment_id) | run_id, employment_id, pdf_file_id | — | — |
| `salary_adjustments` | 10 | (case_id) | employment_id, case_id, compensation_id | — | — |
| `statutory_parameters` | 14 | (parameter_set,code,version,effective_from) | — | — | — |
| `tax_brackets` | 7 | — | parameter_set_id | — | — |

#### Talent（30 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `candidate_applications` | 10 | (candidate_id,requisition_id) | candidate_id, requisition_id, opening_id | status | — |
| `candidate_communications` | 11 | — | candidate_id | — | — |
| `candidate_conversions` | 12 | (candidate_id) | candidate_id, employment_id, person_id, offer_id, org_unit_id, onboarding_case_id | status | — |
| `candidate_evaluations` | 13 | — | candidate_id, interview_id, evaluator_user_id | status | — |
| `candidate_imports` | 11 | — | requisition_id | status | — |
| `candidates` | 12 | (mobile_hash)<br>(email_hash) | linked_person_id | status | — |
| `interviews` | 13 | — | candidate_id, requisition_id | status | — |
| `offers` | 17 | (candidate_id,version) | candidate_id, requisition_id, case_id, onboarding_case_id, superseded_by_id | status | — |
| `performance_appeals` | 8 | (review_id)<br>(case_id) | review_id, case_id | status | — |
| `performance_bonus_mappings` | 14 | (performance_snapshot_id,period,mapping_version) | performance_snapshot_id, cycle_id, employment_id | status | — |
| `performance_calibrations` | 10 | — | cycle_id, review_id | — | — |
| `performance_cycles` | 10 | (name) | — | status | — |
| `performance_feedback` | 13 | — | cycle_id, review_id, from_employment_id, to_employment_id | status | — |
| `performance_goals` | 12 | — | cycle_id, employment_id, indicator_id | status | — |
| `performance_indicators` | 10 | (code) | — | — | — |
| `performance_result_snapshots` | 15 | (cycle_id,review_id) | cycle_id, review_id, employment_id | — | — |
| `performance_reviews` | 15 | (cycle_id,employment_id) | cycle_id, employment_id, manager_employment_id | status | — |
| `performance_templates` | 8 | (code,version) | — | — | — |
| `recruitment_requisitions` | 13 | (requisition_no) | org_unit_id, case_id | status | — |
| `requisition_openings` | 9 | (requisition_id,channel) | requisition_id | status | — |
| `talent_pool_tags` | 9 | (candidate_id,tag) | candidate_id | status | — |
| `training_checkins` | 9 | (session_id,employment_id) | session_id, employment_id | — | — |
| `training_courses` | 14 | (code) | plan_id | status | — |
| `training_enrollments` | 11 | (session_id,employment_id) | session_id, employment_id | status | — |
| `training_exam_attempts` | 14 | (exam_id,enrollment_id,attempt_no) | exam_id, session_id, enrollment_id, employment_id | — | — |
| `training_exams` | 13 | (code,version) | course_id, session_id | status | — |
| `training_feedback` | 11 | — | enrollment_id, session_id, employment_id | status | — |
| `training_plans` | 10 | (code) | — | status | — |
| `training_programs` | 8 | (code) | — | status | — |
| `training_sessions` | 14 | — | program_id, plan_id, course_id | status | — |

#### Engagement（7 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `notice_acknowledgements` | 6 | (notice_id,user_id) | notice_id, user_id | — | — |
| `notice_aggregates` | 8 | — | current_revision_id | trash_previous_status | — |
| `notice_audience_snapshots` | 4 | (notice_id,user_id) | notice_id, user_id | — | — |
| `notice_reminders` | 8 | (notice_id,user_id,requested_by) | notice_id, user_id, notification_id | — | — |
| `notice_templates` | 10 | (code,version) | — | status | — |
| `notices` | 26 | (aggregate_id,revision_no) | approval_case_id, template_id, aggregate_id, previous_revision_id | status, archive_previous_status | — |
| `notifications` | 8 | (event_key,user_id) | user_id | — | — |

#### Reporting（6 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `dashboard_snapshots` | 13 | (metric_code,as_of,scope_hash) | — | status | — |
| `export_jobs` | 24 | — | file_object_id, parent_job_id | status | — |
| `report_definitions` | 16 | (code) | — | — | — |
| `report_runs` | 12 | — | — | status | — |
| `report_subscriptions` | 12 | — | owner_user_id, recipient_user_id | — | — |
| `reporting_projection_rows` | 17 | (source_projection,business_date,entity_type,entity_id) | entity_id, employment_id, org_unit_id | status | — |

#### Platform（31 张）

| table | cols | unique | relation *_id keys | status / state | DB FK |
|---|---:|---|---|---|---|
| `audit_events` | 13 | — | actor_user_id, aggregate_id, request_id | — | — |
| `cache` | 3 | — | — | — | — |
| `cache_locks` | 3 | — | — | — | — |
| `demo_datasets` | 10 | (dataset) | — | status | — |
| `failed_jobs` | 7 | (uuid) | — | — | — |
| `feature_flags` | 7 | (flag) | — | — | — |
| `file_objects` | 11 | (storage_key) | owner_user_id | — | — |
| `idempotency_keys` | 12 | (principal_id,scope,key) | principal_id, resource_id | status, response_status | — |
| `import_jobs` | 25 | — | file_object_id | status | — |
| `import_rows` | 18 | (job_id,source_row) | job_id, entity_id | validation_status, result_status | — |
| `job_batches` | 10 | — | — | — | — |
| `jobs` | 7 | — | — | — | — |
| `legal_holds` | 12 | — | subject_id | — | — |
| `menu_overrides` | 7 | (page_code) | — | — | — |
| `migration_issues` | 10 | — | run_id, stg_id | — | (run_id)→migration_runs.(id) |
| `migration_runs` | 18 | — | — | status | — |
| `migration_shadow_rows` | 9 | (domain,natural_key) | migration_run_id, source_id | — | — |
| `notification_deliveries` | 17 | (notification_id,recipient_user_id)<br>(notification_outbox_id) | notification_outbox_id, recipient_user_id, notification_id, provider_message_id | status | — |
| `notification_outbox` | 8 | (event_key) | recipient_user_id | status | — |
| `notification_templates` | 9 | (code) | — | — | — |
| `outbox_events` | 12 | — | aggregate_id | — | — |
| `platform_installation_states` | 12 | (instance_key) | admin_user_id | status | — |
| `retention_purge_runs` | 12 | — | — | status | — |
| `stg_assignments` | 9 | (run_id,source_row_number) | run_id, target_id | validation_status | (run_id)→migration_runs.(id) |
| `stg_leave_openings` | 9 | (run_id,source_row_number) | run_id, target_id | validation_status | (run_id)→migration_runs.(id) |
| `stg_organizations` | 9 | (run_id,source_row_number) | run_id, target_id | validation_status | (run_id)→migration_runs.(id) |
| `stg_payroll_ytd` | 9 | (run_id,source_row_number) | run_id, target_id | validation_status | (run_id)→migration_runs.(id) |
| `stg_people` | 9 | (run_id,source_row_number) | run_id, target_id | validation_status | (run_id)→migration_runs.(id) |
| `stg_terms` | 9 | (run_id,source_row_number) | run_id, target_id | validation_status | (run_id)→migration_runs.(id) |
| `sys_dictionaries` | 8 | (type,code) | — | — | — |
| `sys_parameters` | 7 | (key,scope) | — | — | — |

### 5.6 关键唯一约束（便于测试造数）

| 约束语义 | 实际列 |
|---|---|
| 用户登录名 | `users`: `username` |
| 角色/能力主键 | `roles / capabilities`: `code` |
| 角色能力唯一 | `role_capabilities`: `role_code,capability_code,anchor_type,anchor_mode,anchor_key` |
| 授权绑定唯一 | `authority_bindings`: `principal_id,capability_code,anchor_type,anchor_key,valid_from,auth_version,source_binding_key` |
| 员工号 | `employments`: `employee_no` |
| 人员身份 | `persons`: `id_type,id_number_hash` |
| 任职条款版本 | `employment_terms`: `employment_id,version` |
| 合同号 | `employment_contracts`: `contract_no` |
| 合同条款版本 | `employment_contract_versions`: `employment_id,terms_version` |
| 考勤日 | `attendance_days`: `employment_id,business_date` |
| 休假台账幂等 | `leave_ledger_entries`: `employment_id,leave_type_id,source_type,source_id,account` |
| 加班/调休结算 | `overtime_requests / overtime_settlements`: `employment_id,business_date；overtime_record_id` |
| 薪资批次成员 | `payroll_run_members`: `run_id,user_id,member_role` |
| 薪资员工/工资单 | `payroll_run_employees / payslips`: `run_id,employment_id` |
| 审批决策序列 | `decisions`: `case_id,node_key,actor_user_id,decision_seq` |
| Effect 幂等序列 | `effects`: `effect_type,aggregate_id,effect_seq` |
| 公告聚合修订 | `notices`: `aggregate_id,revision_no` |
| 导入行 | `import_rows`: `job_id,source_row` |

## 6. 后端测试文件与覆盖点

### 6.1 总量（按 PHPUnit 顶层目录）

| suite | 文件数 | test 方法数 |
|---|---:|---:|
| Unit | 78 | 350 |
| Feature | 338 | 1924 |
| Contract | 17 | 81 |
| Architecture | 9 | 40 |
| Integration | 17 | 49 |
| Support | 1 | 4 |
| **合计** | **460** | **2448** |

### 6.2 按模块 / 主题统计

> 归并规则：`Feature/<Module>`、`Unit/<Module>`、`Unit/Modules/Payroll`、`Integration/<Module>` 归入模块；`Feature/Authorization` 与 `Unit/Authorization` 归入 IAM/授权；`Feature/Imports|Install|Migration` 归入 Platform；其余 Contract/Architecture/Shared/Projections 等为横切。

| 模块 / 主题 | 文件数 | test 方法数 | 主要覆盖点 |
|---|---:|---:|---|
| IAM | 108 | 788 | 登录/会话/MFA/TOTP/WebAuthn、CSRF、deny-by-default、锚点/字段/SoD、角色/页面/权限/UI 业务权限、V2.7 catalog、MySQL 并发/竞态、管理端工作台 |
| Platform | 40 | 309 | 导入平台与各领域 handler/更新安全、迁移命令/演练/对账、安装、feature flags、health/meta、审计、通知、设置、retention |
| Cross-cutting / global | 61 | 267 | OpenAPI/action/page parity、架构边界与 capability audit、授权引擎/管理员保护、金额/幂等/outbox/projection、跨模块集成链 |
| Time | 41 | 246 | 考勤月/记录/punch/排班/设备、班次与规则、关账/重开/facts、休假策略/账户/ledger/并发/撤销、加班确认/结算/冻结、差旅政策/申请/变更/费用/报表、workflow effects |
| Payroll | 56 | 226 | run lifecycle/state machine、审批/发布/关闭/重开/更正、输入快照/规则版本/导出/审计、payslip 管理/self、薪酬/福利、金额 decimal/no-float/property/极值 |
| People | 35 | 151 | employee/employment/assignment/terms、合同生命周期/版本/软删、profile 子资源、documents、timeline/as-of/pagination、字段隐私、人员去重、导入幂等 |
| Workflow | 23 | 98 | case/task/decision 并发、delegation/改派、effect 幂等/定时、template 版本、应用状态与生效状态分离、outbox、认证 |
| Talent | 19 | 96 | 招聘 funnel/requisition/application/offer→onboarding、training lifecycle/exam/checkin/capacity、performance cycle/review/appeal/snapshot/bonus |
| Organization | 21 | 82 | OrgUnit/部门/岗位/职级/任职资格/编制/closure/移动影响、单写者、org scope 隔离 |
| Engagement | 15 | 76 | 公告草稿/治理/受众/确认/阅读/提醒/回收站/恢复/修订锁、通知投递/撤销/重试、角色受众 |
| Lifecycle | 27 | 60 | onboarding/effect/dedup/checklist、transfer future effect、offboarding、salary change、contract renewal、rehire、secondment、授权 |
| Reporting | 14 | 49 | dashboard 契约与一致性、报表定义/运行/导出/二次授权/字段范围、订阅、payroll/recruitment 指标 |
| **合计** | **460** | **2448** | |

### 6.3 代表性测试文件

- IAM：`Feature/IAM/*`（30+ 文件）、`Feature/Authorization/*`、`Unit/Authorization/*`、`Integration/IAM/MySql84*`；覆盖登录、CSRF、deny-by-default、角色/页面/UI 权限、字段/锚点/SoD、并发与公开目录。
- Platform：`Feature/Imports/*`、`Feature/Migration/*`、`Feature/Install/*`、`Feature/Platform/*`、`Unit/Platform/ImportUpdateResolverTest.php`。
- Time：`Feature/Time/Http/*`、`Feature/Time/Leave*`、`Feature/Time/Overtime*`、`Feature/Time/Travel*`、`Unit/Time/*`。
- Payroll：`Feature/Payroll/*`、`Unit/Modules/Payroll/Domain/*`、`Integration/Payroll/*`。
- People/Organization/Workflow/Talent/Lifecycle/Engagement/Reporting 均在对应 `Feature/<Module>/*` 和 `Unit/<Module>/*` 下。

### 6.4 全量测试文件清单（460 个文件）

文件按 6.2 的模块/主题归并；“tests”为首层 `public function test*` 方法数。未列测试方法名，避免把 data provider 或 helper 误算为测试。

<details><summary><b>IAM</b> — 108 files / 788 tests</summary>

- `Feature/Authorization/AccountSecurityTest.php` (9)
- `Feature/Authorization/AdminProtectionTest.php` (16)
- `Feature/Authorization/AnchorScopeTest.php` (9)
- `Feature/Authorization/AuthorizationConsistencyTest.php` (6)
- `Feature/Authorization/AuthorizationScopeTest.php` (7)
- `Feature/Authorization/AuthorizationSnapshotReplayTest.php` (11)
- `Feature/Authorization/AuthorizerEngineTest.php` (9)
- `Feature/Authorization/BindingValidityHttpTest.php` (3)
- `Feature/Authorization/BreakGlassTest.php` (7)
- `Feature/Authorization/CompanyAnchorTest.php` (3)
- `Feature/Authorization/ConcurrencyTest.php` (1)
- `Feature/Authorization/CsrfTest.php` (3)
- `Feature/Authorization/DenyByDefaultTest.php` (5)
- `Feature/Authorization/EmploymentScopeColumnTest.php` (1)
- `Feature/Authorization/FeatureAccessVersusRowScopeTest.php` (2)
- `Feature/Authorization/FieldDenialHttpTest.php` (2)
- `Feature/Authorization/FieldProjectionTest.php` (8)
- `Feature/Authorization/LoginSecurityTest.php` (5)
- `Feature/Authorization/ManagementWorkspaceProjectionTest.php` (3)
- `Feature/Authorization/MfaDisabledApiAccessTest.php` (4)
- `Feature/Authorization/MfaLoginChallengeTest.php` (6)
- `Feature/Authorization/MfaTest.php` (6)
- `Feature/Authorization/NoActiveEmploymentTest.php` (2)
- `Feature/Authorization/PasswordOnlyLoginTest.php` (3)
- `Feature/Authorization/PrincipalAuthorityReaderTest.php` (4)
- `Feature/Authorization/RoleMatrixTest.php` (7)
- `Feature/Authorization/SessionRevocationTest.php` (8)
- `Feature/Authorization/SodRiskAcknowledgementTest.php` (6)
- `Feature/Authorization/SuperuserFullAuthorityTest.php` (4)
- `Feature/Authorization/V27AdminProtectionTest.php` (16)
- `Feature/Authorization/V27AuthorizationMaterializerTest.php` (11)
- `Feature/Authorization/V27LegacyIamBoundaryTest.php` (10)
- `Feature/Authorization/WildcardGrantTest.php` (6)
- `Feature/IAM/AccessReviewEndpointTest.php` (3)
- `Feature/IAM/AssignedRunAuthorityTest.php` (3)
- `Feature/IAM/BindRoleCommandTest.php` (12)
- `Feature/IAM/EmployeeSelfServiceRetirementMigrationTest.php` (3)
- `Feature/IAM/FieldPolicyEscalationTest.php` (2)
- `Feature/IAM/GovernanceAdminValidationTest.php` (5)
- `Feature/IAM/ManagementWorkspaceTest.php` (5)
- `Feature/IAM/MeCapabilitiesWildcardTest.php` (4)
- `Feature/IAM/MePermissionsPageGrantTest.php` (4)
- `Feature/IAM/MePermissionsTest.php` (6)
- `Feature/IAM/MfaEnrollmentInvariantTest.php` (4)
- `Feature/IAM/NoticePermissionProjectionTest.php` (5)
- `Feature/IAM/PageCatalogApiTest.php` (7)
- `Feature/IAM/PermissionPreviewApiTest.php` (5)
- `Feature/IAM/RealEntrypointClientLoginTest.php` (1)
- `Feature/IAM/RoleAdminTest.php` (6)
- `Feature/IAM/RoleAdminWriteTest.php` (5)
- `Feature/IAM/RoleAuthorizationApiTest.php` (18)
- `Feature/IAM/RoleAuthorizationConcurrencyTest.php` (3)
- `Feature/IAM/RolePagesApiTest.php` (6)
- `Feature/IAM/RolePagesTest.php` (3)
- `Feature/IAM/RolePresetLocalizationTest.php` (2)
- `Feature/IAM/RoleUiPermissionAuthorizationApiTest.php` (15)
- `Feature/IAM/ScopePolicyWriteTest.php` (3)
- `Feature/IAM/SeedCalendarCommandTest.php` (3)
- `Feature/IAM/SuperadminBaselineTest.php` (3)
- `Feature/IAM/SyncCapabilitiesPreservesCustomGrantsTest.php` (1)
- `Feature/IAM/SyncCapabilitiesWildcardTest.php` (2)
- `Feature/IAM/UserRoleAssignmentApiTest.php` (6)
- `Feature/IAM/V27CapabilityMetadataLocalizationTest.php` (2)
- `Feature/IAM/V27CatalogSyncTest.php` (36)
- `Feature/IAM/V27ExportApiTest.php` (4)
- `Feature/IAM/V27FrontendUiPermissionCatalogSyncTest.php` (13)
- `Feature/IAM/V27FrontendUiPermissionProjectionTest.php` (10)
- `Feature/IAM/V27FrontendUiPermissionSchemaTest.php` (9)
- `Feature/IAM/V27GranularIamCapabilityApiTest.php` (7)
- `Feature/IAM/V27IamMigrationTest.php` (26)
- `Feature/IAM/V27IamSchemaTest.php` (16)
- `Feature/IAM/V27PageAdminApiTest.php` (20)
- `Feature/IAM/V27PagePermissionApiTest.php` (23)
- `Feature/IAM/V27PageUiPermissionApiTest.php` (24)
- `Feature/IAM/V27PermissionAdminApiTest.php` (12)
- `Feature/IAM/V27PermissionProjectionTest.php` (23)
- `Feature/IAM/V27RoleAdminApiTest.php` (33)
- `Feature/IAM/V27UserAdminApiTest.php` (7)
- `Feature/IAM/V27UserRoleBindingApiTest.php` (36)
- `Integration/IAM/MySql84AuthorizationCeilingTest.php` (2)
- `Integration/IAM/MySql84CatalogPublicationRaceTest.php` (4)
- `Integration/IAM/MySql84DateShadowTest.php` (7)
- `Integration/IAM/MySql84FrontendBusinessPermissionTest.php` (1)
- `Integration/IAM/MySql84IamMutationConcurrencyTest.php` (5)
- `Integration/IAM/MySql84RoleReferenceDeleteConcurrencyTest.php` (2)
- `Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php` (4)
- `Unit/Authorization/AdminProtectionCoverageTest.php` (4)
- `Unit/Authorization/AllowedActionResolverTest.php` (2)
- `Unit/Authorization/AnchorTypeTest.php` (2)
- `Unit/Authorization/BindingDateRangeTest.php` (9)
- `Unit/Authorization/BindingValidityTest.php` (7)
- `Unit/Authorization/CapabilityCatalogCoverageTest.php` (7)
- `Unit/Authorization/CapabilityCatalogTest.php` (9)
- `Unit/Authorization/CapabilityWildcardTest.php` (2)
- `Unit/Authorization/FailClosedAuthorizerTest.php` (1)
- `Unit/Authorization/FieldProfileTest.php` (6)
- `Unit/Authorization/LegacyBindingDateMapperTest.php` (16)
- `Unit/Authorization/ManagementWorkspaceContractTest.php` (5)
- `Unit/Authorization/RoleAuthorityPlannerTest.php` (1)
- `Unit/Authorization/RoleTemplateCoverageTest.php` (5)
- `Unit/Authorization/SodConflictTest.php` (6)
- `Unit/Authorization/V27CapabilityCatalogTest.php` (8)
- `Unit/IAM/IamCommandsTest.php` (4)
- `Unit/IAM/MfaPolicyTest.php` (6)
- `Unit/IAM/TotpTest.php` (5)
- `Unit/IAM/WebAuthnChallengeTest.php` (4)
- `Unit/MySql84/RealEntrypointClientTest.php` (2)
- `Unit/MySql84/RoleLockBarrierTest.php` (3)

</details>

<details><summary><b>Platform</b> — 40 files / 309 tests</summary>

- `Feature/Imports/BenefitUpdateImportTest.php` (9)
- `Feature/Imports/CandidateImportHandlerTest.php` (10)
- `Feature/Imports/CandidateUpdateImportTest.php` (22)
- `Feature/Imports/CompensationUpdateImportTest.php` (8)
- `Feature/Imports/ContractImportHandlerTest.php` (9)
- `Feature/Imports/ContractUpdateImportTest.php` (18)
- `Feature/Imports/DepartmentUpdateImportTest.php` (14)
- `Feature/Imports/EmployeeUpdateImportTest.php` (18)
- `Feature/Imports/ImportModeTest.php` (8)
- `Feature/Imports/ImportPlatformSecurityTest.php` (9)
- `Feature/Imports/ImportPlatformTest.php` (9)
- `Feature/Imports/ImportUpdateSafetyTest.php` (3)
- `Feature/Imports/LeaveOpeningUpdateImportTest.php` (12)
- `Feature/Imports/OrganizationImportHandlersTest.php` (12)
- `Feature/Imports/PayrollImportHandlersTest.php` (15)
- `Feature/Imports/PositionUpdateImportTest.php` (14)
- `Feature/Imports/PunchUpdateImportTest.php` (9)
- `Feature/Imports/TimeImportHandlersTest.php` (18)
- `Feature/Install/InstallAndDemoGuardTest.php` (2)
- `Feature/Install/InstallCatalogDisplayMetadataTest.php` (2)
- `Feature/Install/InstallCommandTest.php` (8)
- `Feature/Install/InstallWorkflowTemplatesTest.php` (2)
- `Feature/Migration/LeaveOpeningMigrationTest.php` (4)
- `Feature/Migration/MigrationCommandsTest.php` (6)
- `Feature/Migration/MigrationIdempotencyTest.php` (2)
- `Feature/Migration/MigrationMetricsScopeTest.php` (3)
- `Feature/Migration/MigrationReconciliationTest.php` (4)
- `Feature/Migration/MigrationRehearsalTest.php` (3)
- `Feature/Migration/MigrationValidateTest.php` (3)
- `Feature/Platform/AuditQueryTest.php` (2)
- `Feature/Platform/BenefitTest.php` (6)
- `Feature/Platform/CalendarAdminTest.php` (2)
- `Feature/Platform/DictionaryAdminTest.php` (4)
- `Feature/Platform/MenuOverrideTest.php` (3)
- `Feature/Platform/NotificationAuditWorkspaceTest.php` (5)
- `Feature/Platform/NotificationDeliveryTest.php` (7)
- `Feature/Platform/PlatformKernelTest.php` (11)
- `Feature/Platform/ReleaseTraceabilityTest.php` (2)
- `Feature/Platform/SettingsWorkspaceTest.php` (4)
- `Unit/Platform/ImportUpdateResolverTest.php` (7)

</details>

<details><summary><b>Cross-cutting / global</b> — 61 files / 267 tests</summary>

- `Architecture/ArchTestCommandTest.php` (3)
- `Architecture/ArchitectureBoundaryTest.php` (5)
- `Architecture/CapabilityAuditCommandTest.php` (6)
- `Architecture/ModuleOwnershipTest.php` (5)
- `Architecture/ModuleScannerTest.php` (7)
- `Architecture/PageAuthorizationDecisionTest.php` (1)
- `Architecture/V27FrontendBusinessPermissionAdrTest.php` (2)
- `Architecture/V27IamGovernanceTest.php` (7)
- `Architecture/WorkflowArchitectureTest.php` (4)
- `Contract/ActionManifestParityTest.php` (3)
- `Contract/ErrorCodeContractTest.php` (3)
- `Contract/GapCompletionCapabilityMatrixTest.php` (7)
- `Contract/IamOpenApiContractTest.php` (3)
- `Contract/IamRouteMatrixTest.php` (2)
- `Contract/LegacyRouteInventoryTest.php` (8)
- `Contract/NoTenantNoLegalEntityTest.php` (4)
- `Contract/OpenApiActionLabelTest.php` (3)
- `Contract/OpenApiContractTest.php` (4)
- `Contract/OpenApiLintCliTest.php` (3)
- `Contract/OpenApiSchemaContractTest.php` (8)
- `Contract/PageActionCatalogParityTest.php` (2)
- `Contract/PagePermissionCoverageTest.php` (13)
- `Contract/PeopleDirectoryFrozenSignatureTest.php` (2)
- `Contract/PeopleOrgApiContractTest.php` (5)
- `Contract/V25ManagementContractTest.php` (5)
- `Contract/V27RegisteredResourceContractTest.php` (6)
- `Feature/CapabilityGuardTest.php` (4)
- `Feature/Console/CapabilityCoverageAuditTest.php` (4)
- `Feature/CorsPreflightTest.php` (2)
- `Feature/DemoLiveOrganizationReuseTest.php` (1)
- `Feature/DemoSeedTest.php` (3)
- `Feature/ErrorEnvelopeTest.php` (5)
- `Feature/ExampleTest.php` (1)
- `Feature/FeatureFlagTest.php` (5)
- `Feature/HealthProbeTest.php` (7)
- `Feature/HealthTest.php` (3)
- `Feature/LogRedactionTest.php` (4)
- `Feature/MetaTest.php` (2)
- `Feature/RequestIdTest.php` (4)
- `Feature/RetentionTest.php` (5)
- `Feature/SeedChineseReferenceDataTest.php` (2)
- `Integration/AsOfConsistencyTest.php` (2)
- `Integration/BackupRestoreSmokeTest.php` (2)
- `Integration/DirectoryContractTest.php` (6)
- `Integration/LifecycleToIamTest.php` (1)
- `Integration/LifecycleToPeopleTest.php` (1)
- `Integration/ModuleContractBoundaryTest.php` (3)
- `Integration/UatOnboardingToFirstPayrollPreparationTest.php` (1)
- `Support/MySql84/MySql84ConnectionTest.php` (4)
- `Unit/AuditAppendOnlyTest.php` (3)
- `Unit/Commands/CommandRunnerTest.php` (7)
- `Unit/ExampleTest.php` (1)
- `Unit/IdempotencyServiceTest.php` (5)
- `Unit/OutboxServiceTest.php` (4)
- `Unit/Projections/ProjectionResponderTest.php` (14)
- `Unit/Shared/Money/DecimalScaleTest.php` (7)
- `Unit/Shared/Money/DecimalTest.php` (9)
- `Unit/Shared/Money/MoneyTest.php` (11)
- `Unit/Shared/Money/PercentageTest.php` (3)
- `Unit/Shared/Money/RoundingTest.php` (3)
- `Unit/Shared/SharedSingleCompanyContractTest.php` (7)

</details>

<details><summary><b>Time</b> — 41 files / 246 tests</summary>

- `Feature/Time/AttendanceClosingTest.php` (3)
- `Feature/Time/AttendanceCorrectionTest.php` (3)
- `Feature/Time/AttendanceOperationsTest.php` (22)
- `Feature/Time/AttendanceRecordFilterTest.php` (5)
- `Feature/Time/Console/LedgerReconcileCommandTest.php` (5)
- `Feature/Time/Http/TimeEndpointsTest.php` (10)
- `Feature/Time/Http/TimeHttpAuthorizationTest.php` (7)
- `Feature/Time/LeaveConcurrencyTest.php` (2)
- `Feature/Time/LeaveLedgerBalanceTest.php` (6)
- `Feature/Time/LeavePolicyAndOnBehalfTest.php` (8)
- `Feature/Time/LeaveRevokeFreezeTest.php` (5)
- `Feature/Time/LeaveWorkflowEffectTest.php` (14)
- `Feature/Time/OvernightShiftTest.php` (4)
- `Feature/Time/OvertimeFrozenPeriodTest.php` (4)
- `Feature/Time/OvertimePolicyMigrationTest.php` (2)
- `Feature/Time/OvertimePolicyVersionTest.php` (7)
- `Feature/Time/OvertimeRequestTest.php` (10)
- `Feature/Time/OvertimeSettlementTest.php` (5)
- `Feature/Time/ReversalTest.php` (2)
- `Feature/Time/SeedLeaveTypesCommandTest.php` (4)
- `Feature/Time/ShiftAdminTest.php` (4)
- `Feature/Time/TimeCatalogsTest.php` (3)
- `Feature/Time/TimeContainerResolutionTest.php` (2)
- `Feature/Time/TimeFactVersionTest.php` (33)
- `Feature/Time/TimeWorkflowIntegrationTest.php` (5)
- `Feature/Time/TravelAttendanceLinkTest.php` (3)
- `Feature/Time/TravelChangeAttendanceMigrationTest.php` (1)
- `Feature/Time/TravelChangeTest.php` (7)
- `Feature/Time/TravelPolicyExpenseTest.php` (8)
- `Feature/Time/TravelReportTest.php` (4)
- `Feature/Time/TravelRequestFilterTest.php` (2)
- `Feature/Time/TravelRequestTest.php` (8)
- `Unit/Time/AsOfQueryTest.php` (2)
- `Unit/Time/BusinessCalendarTest.php` (6)
- `Unit/Time/BusinessDateTest.php` (5)
- `Unit/Time/ClockTest.php` (2)
- `Unit/Time/DateRangeTest.php` (5)
- `Unit/Time/LeaveEquationTest.php` (5)
- `Unit/Time/QuantityUnitTest.php` (4)
- `Unit/Time/ShiftWindowTest.php` (4)
- `Unit/Time/StatutoryFloorTest.php` (5)

</details>

<details><summary><b>Payroll</b> — 56 files / 226 tests</summary>

- `Feature/Payroll/BenefitFrozenPayrollTest.php` (2)
- `Feature/Payroll/BenefitPayrollInputTest.php` (2)
- `Feature/Payroll/BenefitReferencePickerTest.php` (2)
- `Feature/Payroll/BenefitVersionHistoryTest.php` (1)
- `Feature/Payroll/BenefitsParameterSourceTest.php` (3)
- `Feature/Payroll/CompensationContractPickerTest.php` (3)
- `Feature/Payroll/CompensationTest.php` (17)
- `Feature/Payroll/CorrectionRunTest.php` (8)
- `Feature/Payroll/ManagementPayslipTest.php` (5)
- `Feature/Payroll/MarkPaidEvidenceTest.php` (2)
- `Feature/Payroll/PayrollAcceptanceSampleTest.php` (1)
- `Feature/Payroll/PayrollApprovalWorkflowAdapterTest.php` (2)
- `Feature/Payroll/PayrollCatalogHttpTest.php` (5)
- `Feature/Payroll/PayrollCommandTest.php` (7)
- `Feature/Payroll/PayrollCompensationPendingTest.php` (2)
- `Feature/Payroll/PayrollExportTest.php` (3)
- `Feature/Payroll/PayrollFieldProjectionTest.php` (4)
- `Feature/Payroll/PayrollHttpLifecycleTest.php` (5)
- `Feature/Payroll/PayrollInputsApiTest.php` (3)
- `Feature/Payroll/PayrollItemVersionTest.php` (6)
- `Feature/Payroll/PayrollReopenTest.php` (5)
- `Feature/Payroll/PayrollRuleVersionSnapshotTest.php` (4)
- `Feature/Payroll/PayrollRunLifecycleTest.php` (12)
- `Feature/Payroll/PayrollSchemeRuleExecutionTest.php` (2)
- `Feature/Payroll/PayrollSensitiveReadAuditTest.php` (2)
- `Feature/Payroll/PayrollSnapshotTest.php` (11)
- `Feature/Payroll/PayrollTravelFactTest.php` (1)
- `Feature/Payroll/PayrollWorkspaceTest.php` (8)
- `Feature/Payroll/PerformanceBonusPayrollTest.php` (1)
- `Feature/Payroll/SeedDemoPayrollRunCommandTest.php` (5)
- `Feature/Payroll/WorkflowPayrollApprovalTest.php` (2)
- `Integration/Payroll/ContractCompensationChainTest.php` (3)
- `Integration/Payroll/PeopleToPayrollIntegrationTest.php` (2)
- `Integration/Payroll/TimeToPayrollIntegrationTest.php` (3)
- `Unit/Modules/Payroll/Domain/CumulativeWithholdingTest.php` (9)
- `Unit/Modules/Payroll/Domain/ManualAdjustmentAmountTest.php` (2)
- `Unit/Modules/Payroll/Domain/NegativeZeroTest.php` (2)
- `Unit/Modules/Payroll/Domain/NetPayTest.php` (3)
- `Unit/Modules/Payroll/Domain/NoFloatTest.php` (3)
- `Unit/Modules/Payroll/Domain/PayrollCalculationInputTest.php` (3)
- `Unit/Modules/Payroll/Domain/PayrollCalculationPropertyTest.php` (2)
- `Unit/Modules/Payroll/Domain/PayrollCalculationResultInvariantTest.php` (3)
- `Unit/Modules/Payroll/Domain/PayrollCalculationResultTest.php` (1)
- `Unit/Modules/Payroll/Domain/PayrollCorrectionDeltaTest.php` (3)
- `Unit/Modules/Payroll/Domain/PayrollIntermediateOverflowTest.php` (2)
- `Unit/Modules/Payroll/Domain/PayrollOverflowTest.php` (2)
- `Unit/Modules/Payroll/Domain/PayrollResultExtremeValueTest.php` (1)
- `Unit/Modules/Payroll/Domain/PayrollRuleEngineTest.php` (6)
- `Unit/Modules/Payroll/Domain/PayrollValueObjectTest.php` (9)
- `Unit/Modules/Payroll/Domain/PayslipLineSourceTest.php` (3)
- `Unit/Modules/Payroll/Domain/PercentageIntegrationTest.php` (1)
- `Unit/Modules/Payroll/Domain/ProrationRoundingTest.php` (3)
- `Unit/Modules/Payroll/Domain/ProrationTest.php` (7)
- `Unit/Modules/Payroll/Domain/SocialInsuranceBaseTest.php` (6)
- `Unit/Modules/Payroll/Domain/TaxTableTest.php` (7)
- `Unit/Modules/Payroll/Domain/UserProvidedMetadataTest.php` (4)

</details>

<details><summary><b>People</b> — 35 files / 151 tests</summary>

- `Feature/People/AsOfQueryTest.php` (5)
- `Feature/People/AssignmentTimelineTest.php` (5)
- `Feature/People/ContractAgreedTermsTest.php` (3)
- `Feature/People/ContractLedgerFilterTest.php` (6)
- `Feature/People/ContractLifecycleTest.php` (5)
- `Feature/People/ContractSoftDeleteTest.php` (2)
- `Feature/People/ContractVersionAppendTest.php` (3)
- `Feature/People/ContractWorkspaceTest.php` (5)
- `Feature/People/CreateEmployeeCommandTest.php` (13)
- `Feature/People/CrossLegalEntityTest.php` (3)
- `Feature/People/CrossTenantIsolationTest.php` (3)
- `Feature/People/EmployeeChangeRequestWorkflowTest.php` (4)
- `Feature/People/EmployeeChangeWorkflowAdapterTest.php` (2)
- `Feature/People/EmployeeCrudTest.php` (4)
- `Feature/People/EmployeeDocumentTest.php` (5)
- `Feature/People/EmployeeExportTest.php` (4)
- `Feature/People/EmployeeImportBatchTest.php` (3)
- `Feature/People/EmployeeImportListTest.php` (3)
- `Feature/People/EmployeeProfileApiTest.php` (12)
- `Feature/People/EmployeeProfileRetireTest.php` (4)
- `Feature/People/EmploymentContractApiTest.php` (5)
- `Feature/People/EmploymentWriteTest.php` (6)
- `Feature/People/FieldPrivacyTest.php` (5)
- `Feature/People/FieldProfileProjectionTest.php` (1)
- `Feature/People/IdempotencyHttpTest.php` (2)
- `Feature/People/OnboardingPiiRedactionTest.php` (2)
- `Feature/People/OrgClosureTest.php` (4)
- `Feature/People/OrgUnitAsOfBoundaryTest.php` (4)
- `Feature/People/PaginationScopeTest.php` (2)
- `Feature/People/PersonDedupTest.php` (5)
- `Feature/People/RequirementGapsTest.php` (7)
- `Feature/People/TermsVersionTest.php` (4)
- `Feature/People/TimelineTest.php` (3)
- `Unit/People/AssignmentOverlapTest.php` (4)
- `Unit/People/PersonPrivacyTest.php` (3)

</details>

<details><summary><b>Workflow</b> — 23 files / 98 tests</summary>

- `Feature/Workflow/ApprovedNotEffectiveTest.php` (2)
- `Feature/Workflow/AuthorizationTest.php` (7)
- `Feature/Workflow/CaseProjectionNamesTest.php` (5)
- `Feature/Workflow/CommandsTest.php` (7)
- `Feature/Workflow/ConcurrentApprovalTest.php` (3)
- `Feature/Workflow/DecisionAssignmentNegativesTest.php` (9)
- `Feature/Workflow/DecisionImmutabilityTest.php` (4)
- `Feature/Workflow/DelegationTest.php` (5)
- `Feature/Workflow/EffectIdempotencyTest.php` (3)
- `Feature/Workflow/OutboxOnDecisionTest.php` (2)
- `Feature/Workflow/ReassignTest.php` (3)
- `Feature/Workflow/ScheduledEffectTest.php` (3)
- `Feature/Workflow/StatusSeparationTest.php` (2)
- `Feature/Workflow/TemplateVersionTest.php` (6)
- `Feature/Workflow/V27RoleAssigneeTest.php` (2)
- `Feature/Workflow/WorkflowAuthSessionTest.php` (2)
- `Feature/Workflow/WorkflowCenterTest.php` (8)
- `Feature/Workflow/WorkflowSchemaTest.php` (3)
- `Unit/Workflow/AssignedApprovalNodeTest.php` (1)
- `Unit/Workflow/ConditionEvaluatorTest.php` (8)
- `Unit/Workflow/EffectRegistryTest.php` (4)
- `Unit/Workflow/IdempotencyHashTest.php` (3)
- `Unit/Workflow/WorkflowStateMachineTest.php` (6)

</details>

<details><summary><b>Talent</b> — 19 files / 96 tests</summary>

- `Feature/Talent/CandidateApplicationTest.php` (4)
- `Feature/Talent/OfferOnboardingSinglePathTest.php` (4)
- `Feature/Talent/PerformanceCycleTest.php` (9)
- `Feature/Talent/PerformanceResultSnapshotTest.php` (9)
- `Feature/Talent/PerformanceWorkspaceTest.php` (12)
- `Feature/Talent/RecruitmentApplicationStageGuardTest.php` (2)
- `Feature/Talent/RecruitmentClosureContractTest.php` (2)
- `Feature/Talent/RecruitmentFunnelTest.php` (9)
- `Feature/Talent/RecruitmentWorkspaceTest.php` (12)
- `Feature/Talent/TalentLedgerReadTest.php` (2)
- `Feature/Talent/TrainingEnrollmentLifecycleTest.php` (3)
- `Feature/Talent/TrainingExamAttemptSourceTest.php` (3)
- `Feature/Talent/TrainingExamSessionTest.php` (3)
- `Feature/Talent/TrainingLifecycleTest.php` (6)
- `Feature/Talent/TrainingLifecycleWritesTest.php` (5)
- `Feature/Talent/TrainingWorkspaceTest.php` (4)
- `Feature/Talent/V25TalentManagedSubjectTest.php` (5)
- `Unit/Lifecycle/OfferStateMachineTest.php` (1)
- `Unit/Lifecycle/PerformanceStateMachineTest.php` (1)

</details>

<details><summary><b>Organization</b> — 21 files / 82 tests</summary>

- `Feature/Organization/ClosureHistoryTest.php` (3)
- `Feature/Organization/CompanyProfileApiTest.php` (3)
- `Feature/Organization/DepartmentApiTest.php` (5)
- `Feature/Organization/DepartmentHeadcountTest.php` (5)
- `Feature/Organization/DepartmentIntegrationContractTest.php` (2)
- `Feature/Organization/DepartmentMoveImpactTest.php` (4)
- `Feature/Organization/DepartmentPatchAndManagerTest.php` (3)
- `Feature/Organization/DepartmentSingleWriterContractTest.php` (1)
- `Feature/Organization/DepartmentSingleWriterTest.php` (5)
- `Feature/Organization/DepartmentWriteTest.php` (5)
- `Feature/Organization/OrgScopeIsolationTest.php` (3)
- `Feature/Organization/OrgUnitWriteTest.php` (3)
- `Feature/Organization/PositionApiTest.php` (4)
- `Feature/Organization/PositionCatalogTest.php` (5)
- `Feature/Organization/PositionGradeValidationTest.php` (4)
- `Feature/Organization/PositionQualificationVersionTest.php` (4)
- `Feature/Organization/PositionQueryTest.php` (6)
- `Feature/Organization/PositionStaffProjectionTest.php` (5)
- `Feature/Organization/SingleCompanyMigrationTest.php` (7)
- `Feature/Organization/SingleCompanyPreflightTest.php` (3)
- `Unit/Organization/ClosureBuilderTest.php` (2)

</details>

<details><summary><b>Engagement</b> — 15 files / 76 tests</summary>

- `Feature/Engagement/NoticeApprovalProjectionTest.php` (4)
- `Feature/Engagement/NoticeAudienceTest.php` (6)
- `Feature/Engagement/NoticeDraftLifecycleTest.php` (5)
- `Feature/Engagement/NoticeGovernanceTest.php` (5)
- `Feature/Engagement/NoticeLifecycleAuthorizationTest.php` (4)
- `Feature/Engagement/NoticeLifecycleLockTest.php` (4)
- `Feature/Engagement/NoticeReadsAndReminderTest.php` (4)
- `Feature/Engagement/NoticeRestoreProvenanceTest.php` (2)
- `Feature/Engagement/NoticeRevisionIntegrityTest.php` (5)
- `Feature/Engagement/NoticeTrashLifecycleTest.php` (4)
- `Feature/Engagement/NotificationDeliveryAndRevocationTest.php` (11)
- `Feature/Engagement/PayslipPublicationNotificationTest.php` (3)
- `Feature/Engagement/V25ManagedAudienceTest.php` (2)
- `Feature/Engagement/V25NotificationLinkAndRetryTest.php` (2)
- `Feature/Engagement/V27RoleAudienceTest.php` (15)

</details>

<details><summary><b>Lifecycle</b> — 27 files / 60 tests</summary>

- `Feature/Lifecycle/ContractRenewalTest.php` (1)
- `Feature/Lifecycle/IamAssigneeDirectoryTest.php` (1)
- `Feature/Lifecycle/LifecycleAuthorizationTest.php` (3)
- `Feature/Lifecycle/LifecycleCaseListTest.php` (4)
- `Feature/Lifecycle/LifecycleReferenceValidationTest.php` (4)
- `Feature/Lifecycle/MovementDetailEffectTest.php` (2)
- `Feature/Lifecycle/MovementLedgerQueryTest.php` (6)
- `Feature/Lifecycle/MovementWorkspaceTest.php` (4)
- `Feature/Lifecycle/OffboardingChecklistTest.php` (1)
- `Feature/Lifecycle/OffboardingOffboardTest.php` (1)
- `Feature/Lifecycle/OfferIdempotencyTest.php` (1)
- `Feature/Lifecycle/OfferListApiTest.php` (1)
- `Feature/Lifecycle/OnboardingCaseCommandTest.php` (3)
- `Feature/Lifecycle/OnboardingDedupTest.php` (2)
- `Feature/Lifecycle/OnboardingEffectTest.php` (5)
- `Feature/Lifecycle/PerformanceAppealTest.php` (1)
- `Feature/Lifecycle/PerformanceCycleTest.php` (1)
- `Feature/Lifecycle/RecruitmentToHireTest.php` (1)
- `Feature/Lifecycle/RehireTest.php` (1)
- `Feature/Lifecycle/SalaryChangeHistoryTest.php` (1)
- `Feature/Lifecycle/SecondmentTest.php` (5)
- `Feature/Lifecycle/TalentRedLinesTest.php` (4)
- `Feature/Lifecycle/TrainingCapacityConcurrencyTest.php` (1)
- `Feature/Lifecycle/TrainingEnrollmentTest.php` (2)
- `Feature/Lifecycle/TransferFutureEffectTest.php` (2)
- `Unit/Lifecycle/ChecklistPolicyTest.php` (1)
- `Unit/Lifecycle/SeniorityRuleTest.php` (1)

</details>

<details><summary><b>Reporting</b> — 14 files / 49 tests</summary>

- `Feature/Dashboard/DashboardPanelsTest.php` (3)
- `Feature/Reporting/DashboardConsistencyTest.php` (3)
- `Feature/Reporting/DashboardContractTest.php` (5)
- `Feature/Reporting/ExportReauthorizationTest.php` (4)
- `Feature/Reporting/ExportScopeTest.php` (6)
- `Feature/Reporting/MetricDefinitionTest.php` (4)
- `Feature/Reporting/PayrollRecruitmentDirectoryTest.php` (2)
- `Feature/Reporting/PayrollRecruitmentMetricTest.php` (3)
- `Feature/Reporting/ReportCatalogCopyTest.php` (4)
- `Feature/Reporting/ReportDefinitionTest.php` (3)
- `Feature/Reporting/ReportFieldProjectionTest.php` (4)
- `Feature/Reporting/ReportSubscriptionTest.php` (4)
- `Feature/Reporting/V25ManagementScopeTest.php` (2)
- `Feature/Reporting/V25ReportAuthorizationTest.php` (2)

</details>

## 7. 前端调用与接口一致性

### 7.1 已编译页面契约

- `docs/generated/registered-resources.json`：38 个页面节点（31 个有 actions），300 个页面 required/action API；全部可在 447 个后端路由中命中。
- 143 个 service-only API 和上述页面 API 无交集，且 143 个全部能在路由表命中；另有 4 个路由不在这两套清单中：`GET /v1/health`、`GET /v1/health/live`、`GET /v1/meta`、`POST /v1/auth/mfa/challenge`（public 基础面）。
- 前端页面动态拼接的路径需要人工核对参数名，但页面清单中的 300 个 API 没有悬空引用。

### 7.2 已确认的不一致

| 严重度 | 证据 | 影响 |
|---|---|---|
| High | `frontend/src/modules/people/peopleService.ts:56` 调 `GET /v1/employees/{id}/imports`；后端没有该路由，`backend/tests/Feature/People/EmployeeImportBatchTest.php:72` 明确 `assertNotFound()`，实际列表路由是 `GET /v1/employee-imports` | 员工导入页读取会 404；页面可能显示空白/接口错误 |
| High | OpenAPI `POST /v1/delegations` requestBody 使用 `delegate_user_id/capability/from/to`（`docs/openapi/openapi.yaml:11999,12017`）；`DelegationController@store` 只校验 `proxy_user_id/valid_from/valid_to`（controller:21-27） | 生成客户端按 OpenAPI 调用会 422；真实请求字段与文档相反 |
| High | OpenAPI `POST /v1/reporting/exports` requestBody 使用 `definition_code`（`openapi.yaml:21661,21677`）；`ReportingController@createExport` 只接受 `reportCode`/`report_code`（controller:131-140）。`frontend/src/modules/reporting/api.ts` 发 `reportCode` | 生成客户端/按文档集成会 422；当前该前端模块本身走的是 controller 私有字段而不是契约字段 |
| High | 32 个写操作在 controller 有校验但在 OpenAPI 无 `requestBody` | 契约无法表达必填字段，生成的 TS client 无 body 类型，客户端可绕过文档校验；详见第 8.1 |
| Medium | 19 个写操作 OpenAPI body 是自由对象 `additionalProperties: true` | 契约没有字段/类型/必填约束，和 controller 的严格校验脱节 |
| Medium | `frontend/src/modules/people/employees/api.ts:216-224` 把 archive reason 放 query；OpenAPI `DELETE /v1/employees/{employment_id}` 声明 JSON body；另一处 `detailApi.ts` 又发 JSON body | 后端 Laravel 会把 query/body 合并后通过校验，当前两端都能工作，但契约与两个调用形态不统一 |

### 7.3 无前端页面入口的能力（严格按编译页面清单判定）

按“至少一个路由出现在页面 `required_apis` 或 action manifest”判定，50 个 capability 在页面清单中没有直接命中。注意：service-only 可能是有意的后端内部能力，不等于业务缺口；真正无路由的 20 个见 4.5。

| code | moduleCode | routes | 判定 |
|---|---|---:|---|
| `iam.user.manage` | IAM | 0 | NO ROUTE；legacy 或被覆盖 |
| `iam.role.manage` | IAM | 4 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `iam.menu.manage` | IAM | 4 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `iam.scope.manage` | IAM | 2 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `iam.field.manage` | IAM | 2 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `iam.role.assign-users` | IAM | 0 | NO ROUTE；legacy 或被覆盖 |
| `iam.audit.export` | IAM | 0 | NO ROUTE；legacy 或被覆盖 |
| `people.contract.delete` | 员工档案 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `people.contract.restore` | 员工档案 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `people.employee.export` | 员工档案 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `people.document.download` | 员工档案 | 3 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `lifecycle.contract.manage` | 人事异动 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `lifecycle.rehire.manage` | 人事异动 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `time.punch.import` | 考勤休假 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `time.shift.read` | 考勤休假 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `time.leave.policy.read` | 考勤休假 | 0 | NO ROUTE；legacy 或被覆盖 |
| `time.leave.ledger.read` | 考勤休假 | 2 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `payroll.parameters.read` | 薪资管理 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `talent.recruitment.manage` | 人才管理 | 0 | NO ROUTE；legacy 或被覆盖 |
| `talent.performance.manage` | 人才管理 | 0 | NO ROUTE；legacy 或被覆盖 |
| `talent.training.manage` | 人才管理 | 0 | NO ROUTE；legacy 或被覆盖 |
| `recruitment.board.read` | 招聘管理 | 0 | NO ROUTE；legacy 或被覆盖 |
| `recruitment.budget.read` | 招聘管理 | 0 | NO ROUTE；legacy 或被覆盖 |
| `training.report.read` | 培训管理 | 2 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `engagement.notice.export` | 公告通知 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `engagement.notification.read` | 公告通知 | 0 | NO ROUTE；legacy 或被覆盖 |
| `reporting.export.read` | 报表中心 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `reporting.subscription.manage` | 报表中心 | 4 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `platform.settings.read` | 平台管理 | 0 | NO ROUTE；legacy 或被覆盖 |
| `org.position.staff.read` | 组织架构 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `time.attendance.rule.read` | 考勤休假 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `time.shift.schedule.read` | 考勤休假 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `time.attendance.device.read` | 考勤休假 | 1 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `payroll.compensation.read` | 薪资管理 | 2 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `payroll.salary-adjustment.manage` | 薪资管理 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `performance.indicator.manage` | 绩效考核 | 2 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `performance.goal.manage` | 绩效考核 | 2 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `performance.feedback.manage` | 绩效考核 | 2 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `training.record.read` | 培训管理 | 2 | PAGE MANIFEST GAP；路由只在 service-only 清单 |
| `system.backup.manage` | 系统设置 | 0 | NO ROUTE；legacy 或被覆盖 |
| `notification.template.manage` | 通知管理 | 2 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `reporting.definition.manage` | 报表中心 | 1 | SERVICE-ONLY；编译清单标为 service action，无 page action |
| `people.employee.import` | 员工档案 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `org.unit.import` | 组织架构 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `org.position.import` | 组织架构 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `people.contract.import` | 员工档案 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `time.attendance.import` | 考勤休假 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `time.leave.import` | 考勤休假 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `payroll.compensation.import` | 薪资管理 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |
| `benefit.import` | 福利管理 | 0 | IMPORT HANDLER；无直连路由，经通用导入 job 执行 |

## 8. 危险缺口与建议

### 8.1 OpenAPI / controller 请求体缺口

- 253 个写 operation 中仅 181 个有 `requestBody`；其中 32 个是“controller 有显式校验、OpenAPI 无 body”，按模块：

| 模块 | count | routes |
|---|---:|---|
| Lifecycle | 8 | `POST /v1/lifecycle/contract-renewals`<br>`POST /v1/lifecycle/offboardings`<br>`POST /v1/lifecycle/onboarding`<br>`POST /v1/lifecycle/probation-confirmations`<br>`POST /v1/lifecycle/rehires`<br>`POST /v1/lifecycle/salary-changes`<br>`POST /v1/lifecycle/transfers`<br>`PATCH /v1/onboarding-tasks/{id}` |
| Workflow | 1 | `POST /v1/cases/{id}/withdraw` |
| Payroll | 11 | `POST /v1/payroll/items`<br>`POST /v1/payroll/runs`<br>`POST /v1/payroll/runs/{id}/approve`<br>`POST /v1/payroll/runs/{id}/cancel`<br>`POST /v1/payroll/runs/{id}/corrections`<br>`POST /v1/payroll/runs/{id}/mark-paid`<br>`POST /v1/payroll/runs/{id}/publish`<br>`POST /v1/payroll/runs/{id}/reopen`<br>`POST /v1/payroll/runs/{id}/review`<br>`POST /v1/payroll/schemes`<br>`POST /v1/payroll/statutory-parameters` |
| Talent | 7 | `POST /v1/performance/cycles`<br>`POST /v1/performance/reviews`<br>`POST /v1/performance/reviews/{id}/appeals`<br>`POST /v1/performance/reviews/{id}/submit`<br>`POST /v1/recruitment/candidates`<br>`POST /v1/recruitment/candidates/{id}/interviews`<br>`POST /v1/recruitment/offers/{id}/accept` |
| Engagement | 5 | `POST /v1/engagement/notices/{notice}/publish`<br>`POST /v1/engagement/notices/{notice}/restore`<br>`POST /v1/engagement/notices/{notice}/restore-trash`<br>`POST /v1/engagement/notices/{notice}/revisions`<br>`POST /v1/engagement/notices/{notice}/submit` |

- 19 个 body 是自由对象；应改为具体 schema 和必填字段。
- `docs/openapi/openapi.yaml` 是 AGENTS 声明的 API source of truth；这些缺口说明契约测试目前只能保证 path/method/capability/label，不保证请求体完整性。

### 8.2 CSRF / idempotency / MFA 路由级缺口

| 指标 | 数值 |
|---|---:|
| 写 operation 总数（POST/PUT/PATCH/DELETE） | 253 |
| 已认证写路由缺 `csrf.header` | 113 |
| 已认证写路由缺 `IdempotentCommand` | 202 |
| 同时缺 CSRF 与 IdempotentCommand | 101 |
| 缺 `mfa.enrolled` | 187 |
| 缺 `mfa.step-up` | 185 |

按模块：

| 模块 | 写路由 | 缺 CSRF | 缺 idempotency | 两者都缺 |
|---|---:|---:|---:|---:|
| IAM | 53 | 0 | 53 | 0 |
| People | 34 | 32 | 24 | 22 |
| Organization | 11 | 7 | 9 | 5 |
| Lifecycle | 9 | 9 | 9 | 9 |
| Time | 34 | 14 | 21 | 14 |
| Workflow | 8 | 8 | 8 | 8 |
| Payroll | 27 | 0 | 7 | 0 |
| Talent | 42 | 17 | 42 | 17 |
| Engagement | 16 | 16 | 16 | 16 |
| Reporting | 6 | 6 | 6 | 6 |
| Platform | 11 | 4 | 7 | 4 |

> 这些是**路由 middleware 层面的静态缺口**。某些 controller 内部 CommandRunner 会对重复 key 做幂等，另一些 POST 是 read/preview/ack 类天然幂等；但缺 CSRF 的 113 条是确定的 middleware 事实，不能由 OpenAPI 的 `csrfHeader` 安全声明替代。

### 8.3 只有 SUPER_ADMIN 内置模板可达的 15 条路由

> `SUPER_ADMIN` 的 `*` 使 capability:audit 通过；但普通模板的 capability-code 交集为空（本表不展开 anchor 匹配；这里的结论因“代码完全未授予”而成立）。自定义角色可在数据库层面显式授权这些 capability，因此这是“开箱内置模板不可达”，不是绝对不可达。

| ID | 路由 | capability | gate |
|---|---|---|---|
| WKF-010 | `POST /v1/effects/{id}/retry` | `workflow.case.admin` | SELF |
| TIM-003 | `POST /v1/leave/requests` | `time.leave.request` | SELF |
| TIM-004 | `POST /v1/leave/requests/{caseId}/cancel` | `time.leave.request.cancel` | SELF |
| PAY-021 | `GET /v1/payroll/payslips` | `payroll.payslip.read.self` | SELF |
| PAY-022 | `GET /v1/payroll/payslips/{id}` | `payroll.payslip.read.self` | SELF |
| PAY-023 | `GET /v1/payroll/reports/summary` | `payroll.report.read` | COMPANY |
| PAY-045 | `POST /v1/payroll/runs/{id}/reopen` | `payroll.run.reopen` | PAYROLL_RUN |
| PAY-051 | `POST /v1/payroll/statutory-parameters` | `payroll.parameters.manage` | COMPANY |
| TIM-015 | `GET /v1/time/attendance/records/export` | `time.attendance.export` | SELF |
| TIM-028 | `POST /v1/time/leave/requests` | `time.leave.request` | SELF |
| TIM-030 | `POST /v1/time/leave/requests/{caseId}/cancel` | `time.leave.request.cancel` | SELF |
| TIM-045 | `GET /v1/time/punches` | `time.punch.read` | SELF |
| TIM-050 | `POST /v1/time/shifts` | `time.shift.manage` | COMPANY |
| TIM-051 | `PATCH /v1/time/shifts/{id}` | `time.shift.manage` | COMPANY |
| TIM-052 | `POST /v1/time/shifts/{id}/disable` | `time.shift.manage` | COMPANY |

### 8.4 能力目录 / 路由接线缺口

- `recruitment/board`、`budget`、`reports` 各有两次 `Route::get`：`backend/routes/api.php:1131-1138` 与 `1207-1213`。后注册者覆盖前者；运行时 board/budget 使用 `recruitment.requisition.read`，因此 `recruitment.board.read`、`recruitment.budget.read` 没有运行时路由。
- `iam.audit.export` 和 `time.leave.policy.read` 等 capability 被角色模板授予，但对应路由实际使用另一 capability；这是“授权代码可授予但永远不被路由检查”的悬挂能力。
- 无直连路由的 20 个 capability 中，8 个是 import handler 能力（合理但应明确标注 service-only）；其余 12 个需要逐项确认是 legacy 清理还是遗漏入口。
- 11 个 OpenAPI deprecated operation 仍注册在路由表：
  - `DELETE /v1/bindings/{id}` → `AuthorizationAdminController@retiredBindingWrite`
  - `POST /v1/leave/requests` → `LeaveController@retiredAlias`
  - `POST /v1/leave/requests/{caseId}/cancel` → `LeaveController@retiredAlias`
  - `PUT /v1/roles/{id}/capabilities` → `RoleAdminController@capabilities`
  - `PUT /v1/roles/{id}/pages` → `RolePageController@update`
  - `POST /v1/system/menus` → `MenuAdminController@store`
  - `PATCH /v1/system/menus/{page_code}` → `MenuAdminController@update`
  - `DELETE /v1/system/menus/{page_code}` → `MenuAdminController@destroy`
  - `POST /v1/users/{id}/bindings` → `AuthorizationAdminController@retiredBindingWrite`
  - `POST /v1/users/{id}/roles` → `UserAdminController@retiredRoleWrite`
  - `DELETE /v1/users/{id}/roles/{roleCode}` → `UserAdminController@retiredRoleWrite`

### 8.5 数据完整性 / 状态机风险

- 184 张非 ledger 表仅 12 个真实 FK constraint（13 个列映射）；`assignments`、`leave_*`、`payroll_run_*`、`cases`、`candidates` 等核心域几乎全部依赖 service 层关系校验。任何 raw `DB::table` 或异常重放都可能留下孤儿行。
- 状态字段 100 列，真正集中式状态机只有 Workflow、Payroll、Offer、Performance、CandidateApplication；Notice/Employment/Contract/Overtime/Attendance/Travel 的状态值分散在 Model 常量与 service/controller 逻辑中，必须在每个写命令上做转移校验。
- `payroll_runs` 的 `status + payslip_status + disbursement_status + correction_status` 是多个正交状态；仅看 `status` 不足以判断能否发布、重开、关闭或导出。
- 数据库 unique 约束 141 个非主键索引，但大多不是跨域 FK；造测试数据时优先复用 unique 列（employee_no、contract_no、case_no、run_id+employment_id、decision_seq、effect_seq、notice aggregate+revision）避免误判。

### 8.6 建议的下一步（按优先级）

1. 先修 2 个已确认 schema 字段错位（delegations、reporting exports），再让 OpenAPI body 覆盖 32 条有 controller 校验的写命令；禁止继续新增 `additionalProperties: true` 的写 body。
2. 对 113 条缺 `csrf.header` 的已认证写路由做归因：要么补 middleware，要么显式记录为何该 endpoint 安全；同时对 101 条两者都缺的写命令补幂等或说明。
3. 增加运行时 `recruitment/board|budget|reports` 的重复声明断言；修复后让 `recruitment.board.read/budget.read` 恢复真实路由，或从 catalog/roles 删除。
4. 对 15 条 SA-only 路由决定：补普通角色模板（最小权限），或把它们标为 service/管理专用并从页面动作中移除；不要用 wildcard 掩盖。
5. 为员工导入前端改用 `/v1/employee-imports` 或 `/v1/imports/jobs`，并补一条前后端契约测试。
6. 建立 DB-level FK 策略或至少在 architecture test 中列出“必须由 service 校验的逻辑 FK”清单；优先处理删除/归档/更正链。

## 9. 复现命令（只读）

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G artisan route:list --path=v1 --json
grep -RhoE "new CapabilityDefinition\('[^']+" app/Modules/IAM/Authorization/CapabilityCatalog.php | wc -l
grep -RIn -- '->unique(' database/migrations | wc -l
find tests -name '*Test.php' | wc -l
grep -RhoE 'public function test[A-Za-z0-9_]*\(' tests --include='*Test.php' | wc -l
```

SQLite schema 只读核对使用 Python `sqlite3.connect(..., mode=ro)` 读取 `backend/database/database.sqlite`；未运行 `php artisan migrate`、未写数据库。

---

**盘点结论**：后端路由/能力/契约文件覆盖面完整，OpenAPI path+method 与 447 条注册路由完全一致；但请求体契约、CSRF/幂等路由 middleware、重复路由声明、内置角色可达性和数据库引用完整性仍存在可复现的高风险缺口。以上均以源码/当前只读 schema 为依据，未使用未执行推测。
