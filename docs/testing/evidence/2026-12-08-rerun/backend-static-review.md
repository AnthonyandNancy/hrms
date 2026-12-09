# 后端静态复核证据

- 复核日期：2026-12-08（Asia/Singapore）
- 复核仓库 HEAD：`f49ec1bc5dc2199c9367de2ad57c311c9b677c01`
- 对照基线：`8fe5b9307e7c63f6783ea3647cfa073610d584e6`
- 复核范围：后端路由、能力门控、CSRF/幂等声明、修复实现静态证据；不替代真实浏览器、MySQL 8.4、Redis 或 worker 闭环。

## 1. 路由与能力门控

命令：

```text
.tools/php/php.exe -d memory_limit=1G backend/artisan route:list --path=v1 --json
```

当前 `route:list` 返回 449 条 `/v1` 路由记录。JSON 字段是单个 `method`（例如 `GET|HEAD`），按方法拆分并排除 `HEAD` 后得到：

| 方法 | 数量 |
|---|---:|
| GET | 195 |
| POST | 202 |
| DELETE | 18 |
| PATCH | 24 |
| PUT | 10 |
| 写操作合计 | 254 |
| 方法+URI 唯一组合 | 449 |

当前 254 个非 GET 写操作中，252 个受保护写操作包含 `csrf.header` 且包含至少一个 `capability:` middleware；仅 `POST /v1/auth/login` 与 `POST /v1/auth/mfa/challenge` 是未认证的公开认证入口，按设计不挂会话 CSRF 和业务 capability。全量操作中没有其他缺 capability 的业务路由；`GET /v1/health`、`/health/live`、`/health/ready`、`/meta` 是显式公共 allowlist。该结果与旧审计报告中的 447 路由、253 写操作、113 条缺 `csrf.header` 不同，旧数字属于历史部署/旧源码快照，不能直接套用到当前 HEAD。

`php artisan capability:audit` 在当前源码上返回 `Capability audit OK`；`php artisan arch:test` 扫描 909 个模块 PHP 文件，模块边界 OK，仅保留 7 条非阻断动态表名 warning。两项均为静态门禁结果，不代表真实数据库部署已验证。

## 2. 幂等声明的准确口径

按 `route:list` middleware 字符串统计，很多写路由没有显式挂 `IdempotentCommand` 路由中间件；这不能直接等同于“无幂等”。当前代码存在两种合法实现：

1. 路由级 `IdempotentCommand`，例如 `backend/routes/api.php:1423-1468` 的 payroll 写路由。
2. 控制器/服务内的 `CommandRunner` 或 `IdempotencyRunner`，例如：
   - `backend/app/Modules/Talent/Http/Controllers/TrainingController.php:517-553`：`CommandDefinition(idempotent: true)`，通过 `$this->commands->run()` 处理 key、重放和响应头。
   - `backend/app/Modules/Time/Http/TimeIdempotentCommand.php:18-74`：统一校验 `Idempotency-Key`，调用 `IdempotencyRunner`，并返回 replay 状态。
   - Workflow、Lifecycle、People、Engagement 等模块也存在服务内命令封装。

因此，当前静态结果只能表述为“需要逐路由对照命令封装和契约的幂等覆盖审查”；不能把“未出现 `IdempotentCommand` middleware”的数量直接作为无幂等缺陷数量。旧 BUG-0015 的 CSRF/幂等静态数字应保留为历史发现，并在当前版本重新归因。

## 3. 当前源码仍可见的结构风险

### 3.1 招聘重复声明

`backend/routes/api.php:1134-1142` 和 `backend/routes/api.php:1210-1218` 都声明了：

- `GET /v1/recruitment/board`
- `GET /v1/recruitment/budget`
- `GET /v1/recruitment/reports`

当前运行时路由表只保留一条每个方法+URI，后注册声明覆盖前者；当前有效声明均使用 `recruitment.requisition.read`。这会使早先定义的 `recruitment.board.read`/`recruitment.budget.read` 之类能力（若仍存在于 catalog/角色）成为不可达或悬挂授权定义。应删除重复声明或明确迁移 capability，并添加运行时重复声明断言。

### 3.2 EMPLOYEE 角色种子可达性

- `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php:470` 附近仍定义 `EMPLOYEE` 模板。
- `backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php:73-76` 明确跳过 `EMPLOYEE`。
- `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php:60-68` 的 `demo.employee` 使用空角色列表；employment 映射在 `:74-80` 将其关联到 `E002`。

这解释了旧盘点中 `demo.employee` 登录后无角色、无页面、无能力的现象。该策略是否为有意退休员工自助需要与 V2.5/V2.7 管理后台规则一致地决定；在没有新的初始化/种子契约证据前，不能把 `EMPLOYEE` 悬挂模板或 demo.employee 可达性写成已通过。

## 4. 已发现的修复实现静态证据

以下只证明实现存在和受影响模块测试曾有输出；真实运行闭环仍按 `docs/testing/evidence/2026-12-07-admin-audit-remediation/README.md` 的边界处理。

| 缺陷主题 | 当前实现证据 | 静态结论 |
|---|---|---|
| 报表异步导出授权版本 | `backend/app/Modules/Reporting/Services/ExportJobRunner.php:59-84` 读取当前 auth version、比较存储版本，并按存储 scope fingerprint 再授权；最终 `:104-110` 复用授权器，`CapabilityAuthorizer::permits()` 在 `:182-203`、`:549-557` 再检查实时启用状态和 auth_version；真实 job 2 已由 worker 完成并成功下载 | 正常队列、文件生成和签名下载链路 **PASS**；未发现“worker 中途撤权仍产出文件”的静态缺陷，但撤权竞态/拒绝语义仍 **UNVERIFIED** |
| 报表下载次数并发限制 | `backend/app/Modules/Reporting/Services/ExportService.php:146-171` 在无行锁/事务的情况下先检查 `download_count < max_downloads`，读取文件后再保存递增值；`backend/tests/Feature/Reporting/ExportScopeTest.php:320-343` 仅覆盖串行 5 次加第 6 次 | **[P2] 当前可行动风险**：并发下载可能同时通过上限检查，导致超过 5 次下载或计数/审计丢失；应原子锁定检查与递增并补竞态测试 |
| 报表导出 OpenAPI 请求体 | 当前工作树 `docs/openapi/openapi.yaml:22041-22072` 使用 named `#/components/schemas/ReportingExportRequest`；`docs/openapi/openapi.yaml:120-156` 将共享必填字段放在 `ReportingExportCommon`，再以 `allOf` + named `anyOf` 声明 `definition_code`、`reportCode`、`report_code` 三个 alias。实际 `backend/app/Modules/Reporting/Http/Controllers/ReportingController.php:131-163` 执行运行时必填和 alias 冲突校验 | 原 **[P1] BUG-0016 合同缺口已在当前工作树修正**。`backend/tests/Contract/OpenApiSchemaContractTest.php:235-257` 已按 `allOf` 结构断言；在 `APP_ENV=testing` 下实跑通过 9 tests / 94 assertions。生成客户端 `frontend/src/generated/api.ts:6600-6628` 为 `ReportingExportCommon & (alias union)`，共享 `purpose`/`fields` 必填约束已保留，且不再出现 `unknown` 放宽。 |
| Projection rebuild 并发 | `backend/app/Modules/Reporting/Services/ProjectionBuilder.php:47-79` 的 `ensure()` 是 check-then-rebuild；`:94-99` 在事务内 delete 后逐行 insert，但没有 single-flight/advisory lock/重试 | **[P2 / NOT RUN 风险]**：历史部署日志曾记录 `reporting_projection_rows` MySQL deadlock，当前静态代码仍未显示并发协调；本轮未完成真实 MySQL 并发复核，不能把它写成已确认新缺陷或已修复 |
| 考勤重算空 202 | `backend/app/Modules/Time/Services/AttendanceRecalculationService.php:62-73` 创建 `QUEUED`/`BLOCKED` job，并在可处理时 dispatch；`:132-221` 有 claim/run/failure/retry 路径 | 修复实现存在；需 worker、DB 写入和重试闭环验证 |
| headcount/projection 覆盖 | `backend/database/migrations/2026_12_07_141001_add_metric_to_reporting_projection_identity.php:1-90` 为 projection identity 补 `metric_code` 并清理旧唯一索引；相关 projection builder 已按 metric 存储 | 修复实现存在；需 MySQL 迁移和 16/1 数据闭环验证 |
| 员工归档后的组织在编口径 | `backend/app/Modules/People/Services/DepartmentStaffingService.php:18-31`、`PositionOccupancyService.php:18-28` 均要求 `employments.archived_at IS NULL`，并按有效日期过滤 | 修复实现存在；需真实归档/恢复和 dashboard 对账验证 |
| 公告中文正文与元数据 | `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php:1166`、`NoticeService.php:483` 使用 `preg_split('/\\R/u', ...)`；`NoticeMetadataPresenter.php:30-73` 提供作者回退与状态感知的 `publishedAt`；UTF-8 回归见 `backend/tests/Feature/Engagement/NoticeGovernanceTest.php:232-268` | 修复实现及模块回归存在；需真实部署闭环验证 |
| 主管解析与自审批 | `backend/app/Modules/People/Authorization/EloquentEmploymentManagerDirectory.php:25-54` 按 primary assignment 的 `manager_assignment_id`、生效日和 user link 解析；`backend/app/Modules/Workflow/Services/WorkflowDecisionGuard.php:13-23` 拒绝 requester/actor 相同 | 修复实现存在；需真实种子数据审批闭环验证 |
| 培训场次时间 | `backend/app/Modules/Talent/Http/Controllers/TrainingController.php:227-243`、`:246-265` 使用 `CanonicalInstantRule`；前端 `frontend/src/modules/talent/training/api.ts:802-818` 直接发送已转换的 instant；时区转换在 `frontend/src/utils/timezone.ts` | 修复实现存在；需浏览器与公司时区真实闭环验证 |
| 培训员工目录参数 | `frontend/src/modules/talent/training/api.ts:607-616` 发送数值 `include_archived: 0`，并保留 `as_of/page/page_size` | 修复实现存在；需前后端实际请求验证 |

## 5. OpenAPI 门禁实跑与测试缺口

本轮只读门禁结果：

| 检查 | 结果 | 解释 |
|---|---|---|
| `APP_ENV=testing ... phpunit backend/tests/Contract/OpenApiSchemaContractTest.php` | PASS（刚刚实跑） | 9 tests / 94 assertions；success-schema、error-set、capability 三组均为 0 violations across 449 operations；`allOf`/alias request-body 断言通过 |
| `node frontend/scripts/generate-api.mjs --check` | PASS（刚刚实跑） | `frontend/src/generated/api.ts is current`；生成类型为 `ReportingExportCommon & alias union`，不再出现 `unknown` 联合 |
| `pnpm openapi:check` | PASS（此前实跑） | 生成文件与当前 schema 同步；同步检查不替代 PHPUnit 语义断言 |
| `pnpm openapi:validate` | exit 0 | 保留 17 条既有 warnings；schema 语法/结构可被工具接受 |
| `node deploy/scripts/openapi-lint.mjs` | PASS | 350 paths / 449 operations |

原 BUG-0016 的 OpenAPI `required` 缺口已在当前 schema 结构上修正，且契约测试已同步到 `allOf` 结构并通过；生成 TypeScript 当前为 `ReportingExportCommon & (alias union)`，保留共享 `purpose`/`fields` 必填字段并不再出现 `unknown` 类型退化。

## 5.1 People as-of 查询与格式检查

当前共享工作树的组合实跑：

```text
APP_ENV=testing ./.tools/php/php.exe -d memory_limit=1G backend/vendor/bin/phpunit backend/tests/Contract/OpenApiSchemaContractTest.php backend/tests/Feature/People/AsOfQueryTest.php
```

结果：`15 / 15`，`OK (15 tests, 137 assertions)`；OpenAPI success/error/capability 扫描仍为 0 violations across 449 operations。bundled PHP 的 dirty Pint 检查：

```text
./.tools/php/php.exe backend/vendor/bin/pint --test --dirty --format agent
```

结果：`passed`。这组证据覆盖当前 People as-of 查询改动和 OpenAPI 契约改动；不代表全量 PHPUnit、PHPStan、全量 Pint、MySQL/Redis/worker 或浏览器闭环已通过。

## 5.2 完整聚焦矩阵复核

本轮将 Reporting、Engagement、Talent、OpenAPI contract 和 People as-of 测试合并运行：

```text
APP_ENV=testing ./.tools/php/php.exe -d memory_limit=1G backend/vendor/bin/phpunit backend/tests/Feature/Reporting/ExportScopeTest.php backend/tests/Feature/Reporting/ExportReauthorizationTest.php backend/tests/Feature/Reporting/ExportWorkerReliabilityTest.php backend/tests/Feature/Reporting/ProjectionIdentityTest.php backend/tests/Feature/Engagement/NoticeGovernanceTest.php backend/tests/Feature/Talent/TrainingEnrollmentLifecycleTest.php backend/tests/Contract/OpenApiSchemaContractTest.php backend/tests/Feature/People/AsOfQueryTest.php
```

结果：`70 / 70`，`OK (70 tests, 578 assertions)`，运行时间 `01:10.255`，内存 `318.00 MB`；OpenAPI success/error/capability diagnostics 均为 0 violations across 449 operations。该矩阵通过不替代全量 PHPUnit、PHPStan、全量 Pint、真实浏览器、MySQL 8.4 并发、Redis/worker 或部署闭环。

证据文件本身执行 `git diff --check -- docs/testing/evidence/2026-12-08-rerun/backend-static-review.md` 无输出。全工作树 `git diff --check` 仅报告并行修改的主报告 `docs/testing/后台管理系统全量测试与缺陷审计报告.md` 新追加段落存在 trailing whitespace；该文件不属于本轮后端证据改动。

## 6. 聚焦 PHPUnit 实跑边界

第一次无环境前缀的 PHPUnit 运行结果作废，不计为业务失败。该运行读取 `backend/.env` 的 `APP_ENV=local`，使 `app()->environment()` 为 `local`，测试专用 `auth.session`/capability middleware seam 未启用，首个 authenticated API 调用统一返回 401；因此此前的 29 failures / 26 passes 和 Notice UTF-8 rollback 断言失败都是环境配置造成的探针结果，不能作为当前代码回归证据。

在显式设置 `APP_ENV=testing` 后，使用仓库自带 PHP 的完整命令为：

```text
APP_ENV=testing ./.tools/php/php.exe -d memory_limit=1G backend/vendor/bin/phpunit backend/tests/Feature/Reporting/ExportScopeTest.php backend/tests/Feature/Reporting/ExportReauthorizationTest.php backend/tests/Feature/Reporting/ExportWorkerReliabilityTest.php backend/tests/Feature/Reporting/ProjectionIdentityTest.php backend/tests/Feature/Engagement/NoticeGovernanceTest.php backend/tests/Feature/Talent/TrainingEnrollmentLifecycleTest.php
```

原始摘要：

```text
PHPUnit 12.5.45 ... ....................................................... 55 / 55 (100%)
Time: 01:02.897, Memory: 314.00 MB
OK (55 tests, 441 assertions)
```

该结果证明本组 Reporting ExportScope/Reauthorization/WorkerReliability/ProjectionIdentity、Engagement NoticeGovernance 和 Talent TrainingEnrollmentLifecycle 聚焦测试在正确的 testing 环境下通过；Notice UTF-8 rollback case 也通过。它不替代真实浏览器、MySQL 8.4、Redis 或 worker 闭环验证。

第一次尝试使用 `cd backend && ..\\.tools\\php\\php.exe ...`，因 Bash 将 Windows 路径转义为 `...toolsphpphp.exe` 而未启动，不计入测试结果；随后无环境前缀的 `APP_ENV=local` 运行也已作废，以上 PASS 只来自显式 `APP_ENV=testing` 的实际 PHPUnit 运行。

## 7. 结论边界

本文件支持以下表述：当前 HEAD 已有上述修复实现，受影响模块静态/模块级门禁已有证据，路由层 CSRF 与 capability 覆盖在当前源码中为全覆盖；旧 BUG-0015 的路由扫描数字不适用于当前 HEAD，幂等需按路由内外两类实现重新审查；OpenAPI 生成、语法和报表导出请求体语义契约门禁均已通过；本轮聚焦 PHPUnit 在显式 `APP_ENV=testing` 下通过，但仍不等于真实浏览器、MySQL、Redis/worker 或部署验收通过。

本文件不支持以下表述：24 个缺陷已完成真实验收、worker 已处理考勤重算、MySQL 8.4 迁移/并发轨已通过、浏览器 UI 已回归、`demo.employee` 已获得有效业务角色、招聘重复声明已清理，或当前所有写命令都已通过统一路由中间件实现幂等。
