# 测试与验收

> 本文件把实施计划 §05 的测试金字塔与量化门禁，落成本仓库**可执行的命令、真实的通过标准与已知缺口**。
> 结论与证据见 [`../evidence/acceptance-report.md`](../evidence/acceptance-report.md)；
> 审计过程见 [`11-joint-audit-history.md`](11-joint-audit-history.md)。

## 1. 一条命令跑全部门禁

```bash
bash scripts/verify_release.sh
```

它按顺序执行发布门禁，写出带时间戳的日志到 `evidence/logs/verify-<UTC>.log`，并在结尾打印
`PASS=<n> FAIL=<n> SKIP=<n>`。任何 FAIL 使脚本以非零退出。

**SKIP 不等于通过。** 需要真实环境或数据的门禁（工资平行、迁移彩排等）在缺少前置条件时
必须显式 SKIP 并注明原因，不得静默视为通过。

## 2. 测试金字塔与落点

本节及第 3、4 节的计数为 V1.0 历史验证。2026-12-04 构建的验收状态、测试和契约计数见[V2.7 验收整改签核](implementation/v27/acceptance-audit-remediation-signoff.md)。

| 类型 | 本仓库落点 | 命令 | V1.0 取样规模 |
|---|---|---|---|
| 单元 | `backend/tests/Unit`（金额、时间、账本、工资域、权限枚举） | `php artisan test --testsuite=Unit` | 259 tests |
| 契约 | `backend/tests/Contract` + OpenAPI lint | `php artisan test --testsuite=Contract`、`node deploy/scripts/openapi-lint.mjs`、`pnpm openapi:validate` | 18 tests |
| 功能 | `backend/tests/Feature`（API 成功/失败/边界） | `php artisan test --testsuite=Feature` | 395 tests |
| 集成 | `backend/tests/Integration`（跨模块契约、as-of 一致、UAT 链路） | `php artisan test --testsuite=Integration` | 21 tests |
| 架构 | `backend/tests/Architecture` + `arch:test` | `php artisan arch:test` | 29 tests |
| 权限负测 | `endpoint_matrix.php`（134 端点）+ `capability:audit` | `php artisan capability:audit` | 134 条 |
| 时间旅行 | Fake/Frozen Clock、as-of、DST、跨夜 | `php artisan test --filter=AsOf`、`--filter=Shift` | 见 E-09 |
| 账本对账 | Artisan 命令 | `php artisan ledger:reconcile` | E-10 |
| 工资平行 | Artisan 命令 + 导出脚本 | `php artisan payroll:parallel-check` | E-11 |
| 迁移彩排 | Artisan + shell | `php artisan migrate:rehearsal`、`bash deploy/scripts/migration_rehearsal.sh` | E-12 |
| E2E | Playwright（mock + 真实后端两套） | `pnpm test:e2e`、`pnpm exec playwright test --config playwright.real.config.ts` | 11 + 8 |
| 前端单元 | Vitest | `pnpm test:unit` | 30 tests |

合计后端 **722 tests / 35,728 assertions**（Unit 259 + Feature 395 + Contract 18 + Integration 21 + Architecture 29；0 failure / 0 error / 0 skipped）。

## 3. 门禁清单（V1.0 历史记录）

| # | 门禁 | 命令 | 阻断 |
|---|---|---|---|
| 1 | PHP 语法 | `find … -name '*.php' \| xargs -n1 php -l` | 是 |
| 2 | 后端测试 | `php artisan test` | 是 |
| 3 | 代码风格 | `vendor/bin/pint --test` | 是 |
| 4 | 静态分析 | `vendor/bin/phpstan analyse`（level 6） | 是 |
| 5 | 能力覆盖 | `php artisan capability:audit` | 是 |
| 6 | 架构边界 | `php artisan arch:test` | 是 |
| 7 | 契约测试 | `php artisan test --filter=OpenApiContractTest` | 是 |
| 8 | 前端类型 | `pnpm typecheck` | 是 |
| 9 | 前端 Lint | `pnpm lint` | 是 |
| 10 | 前端单测 | `pnpm test:unit` | 是 |
| 11 | 前端构建 | `pnpm build` | 是 |
| 12 | Mock E2E | `pnpm test:e2e` | 是 |
| 13 | OpenAPI Lint | `node deploy/scripts/openapi-lint.mjs` | 是 |
| 14 | 备份恢复 | `bash deploy/scripts/backup_restore_smoke.sh` | 是 |
| 15 | 迁移彩排 | `bash deploy/scripts/migration_rehearsal.sh` | 是 |
| 16 | 回滚演练 | `bash deploy/scripts/rollback_drill.sh` | 是 |
| 17 | 分域迁移包装器 ×4 | `php deploy/scripts/migrate_{organizations,people,leave_opening,payroll_ytd}.php` | 是 |
| 18 | 工资对账 | `php artisan payroll:reconciliation` | 是（有批次时） |
| 19 | 工资平行 | `php artisan payroll:parallel-check` | 是（有批次时） |

该次历史汇总为 `PASS=23 FAIL=0 SKIP=0`。

## 4. 量化标准对照（计划 §5.2）

| 计划门禁 | 量化标准 | 当前状态 | 说明 |
|---|---|---|---|
| 契约 | lint 0 错误；100% 受保护端点入契约 | **达成** | 125 paths / 139 operations；Redocly 3 条非阻断 warning |
| 权限负测 | 每端点 ≥4 类拒绝；高危 ≥8 类 | **达成（元数据）** | 134 端点全部登记拒绝类别；高危端点 8 类。真实重放见 §5 |
| 时间旅行 | T-1/T/T+1、跨夜、跨年、时区 | **达成** | `AsOfQueryTest`、`AsOfConsistencyTest`、`ShiftWindowTest`、`OvernightShiftTest` |
| 身份与会话 | SSO + 本地兜底；MFA 强制；撤权 403 | **部分** | 本地登录、MFA step-up、撤权、CSRF 已测；**真实 IdP/SSO 为 GATE** |
| 账本平衡 | 未解释差异=0；重复 10 次不重复扣减 | **达成** | `ledger:reconcile` 0 差异；`LeaveConcurrencyTest`、`ReversalTest` |
| 工资平行 | ≥2 完整周期；100% 人头；净额 ±0.01；差异=0 | **仅机制达成** | 1 个周期、4 人头、0 差异；**≥2 周期与真实旧系统导出为 GATE-06** |
| 迁移彩排 | 3 次全量；源记录 100% 可追溯；孤儿=0 | **部分** | SHADOW 下 6 域 APPLIED + reconcile；**3 次生产式彩排为 GATE-07** |
| 混沌 | ≥12 场景；RTO≤2h、RPO≤15min | **未达成** | 仅回滚/备份脚本；**混沌测试为 GATE** |
| UAT | P0 100%；Sev1/2=0；签字 100% | **自动化达成，签字 GATE** | UAT-01–13 均有自动化映射；**业务签字为 GATE-08** |
| 性能 | 300 并发 P95<500ms | **未执行** | 无压测环境；**为 GATE** |
| 安全 | 无高危；无默认口令；日志无明文 | **达成（本地）** | composer audit、gitleaks、日志脱敏、口令不入库；**SAST/渗透为 GATE** |
| 合规 | 字段五元组；保留矩阵；法务保全 | **部分** | 字段档位与保留期命令已实现；**法务签字与跨境数据流评估为 GATE** |

## 5. 缺陷分级与修复 SLA

沿用计划 §5.4：

| 等级 | 定义 | SLA | 发布影响 |
|---|---|---|---|
| Sev1 | 数据泄露、工资错发、系统不可用 | 4h 内缓解 | 阻断，必要时回滚 |
| Sev2 | 核心流程不可用、账本/权限错误 | 1 个工作日 | 阻断 |
| Sev3 | 非核心功能错误、体验问题 | 当前 sprint | 可带计划发布 |
| Sev4 | 文案、样式 | 排期 | 不阻断 |

本仓库在联合审计中记录并修复的缺陷（含 2 个 Sev2、1 个架构门禁失效、1 个合规缺陷）见
`11-joint-audit-history.md`。2026-12-04 审计发现的阻断与后续验证结果见[V2.7 验收整改签核](implementation/v27/acceptance-audit-remediation-signoff.md)。

## 6. 测试数据策略

- 所有种子与测试使用**合成数据**；姓名、证件号、手机号为明显虚构值。
- 迁移夹具在 `backend/database/migration-fixtures/`，`known-good/` 为一致的 12 人数据集，
  `broken/` 为每个校验器一条刻意损坏的记录。
- 时间通过可注入 `Clock`（`FrozenClock`）固定；随机与 ID 生成可重放。
- 真实后端 E2E 需要操作者提供 `HRMS_DEMO_PASSWORD`；未提供时整套用例**显式 skip**，不伪装通过。
- 工资平行**不手工改数对齐**；`scripts/payroll_old_export.php` 生成的是合成对照并主动打印警告。

## 7. 复现要点

```bash
# 后端全部
cd backend && php artisan test

# 单类门禁
php artisan test --filter=Reporting
php artisan test --filter=TimeWorkflowIntegrationTest
php artisan ledger:reconcile --as-of=2026-12-31
php artisan capability:audit && php artisan arch:test

# 前端全部
cd frontend
pnpm typecheck && pnpm lint && pnpm test:unit && pnpm build && pnpm test:e2e

# 真实后端 E2E（需先启动 8000 与演示数据）
export HRMS_DEMO_PASSWORD='<the password you seeded>'
pnpm exec playwright test --config playwright.real.config.ts

# 端到端发布门禁
cd .. && bash scripts/verify_release.sh
```

## 8. V2.5 验收增量（门禁与证据规则）

V2.5 不推翻 V2.4 的测试金字塔与工资历史保护；在其上增加以下可执行规则。

### 8.1 管理主体与员工对象

- 无任职的管理账号（超管、HR、薪酬、审计）可以登录、加载管理工作台并访问其授权业务；员工不要求
  拥有账号。
- 管理操作必须由明确选择的 `employment_id` 或域记录解析 subject；不得回退到操作者本人任职。
- 操作者本人也是员工时，可显式选择自己；仍须具备管理 capability、数据范围，并执行审批防自批。
- 每个新增管理路由至少覆盖：未认证 `401`、无 capability `403`、越权 subject `403/404`、
  CSRF 缺失（写请求）、字段/导出策略负测。
- 员工导入/候选人转换后：员工数增加，IAM 用户数不增加；导入的 `0007` 保持文本；同名员工不合并。

### 8.2 导入专用负测

- 模板版本错误、重复/未知/缺失列、恶意宏/公式、外部链接、超限文件/行/列必须拒绝。
- 预检前后对比业务表：预检必须零业务写入。
- 同一文件/同一 Idempotency-Key/双击提交不产生重复业务记录；失败行重试不重跑成功行。
- 预览后撤销角色或移除范围，再提交必须 `403/404`，不得部分绕过。
- 错误文件必须私有存储、鉴权下载、转义 `= + - @` 起始文本。
- 导入适配器不得通过 `DatabaseMigrationTarget`、shell 或任意服务器路径写入。

### 8.3 真实浏览器与证据

- `pnpm gate:all` 的 Playwright `--list` 不计为浏览器通过。真实浏览器验收必须单独运行
  `frontend/playwright.real.config.ts`，并绑定同一 HEAD 镜像与真实 MySQL/Redis/MinIO。
- 每个模块签收记录包含：功能 ID、操作 actor、managed subject、页面/弹层、选择器、服务端命令、
  状态输出、上游输入、下游断言、正/负测试、截图或 trace、结果。
- 37/37 当前路由、1081/1081 行候选、162/162 补充候选均须有处置证据。
- `BLOCKED` 表示未执行；`FAIL` 表示执行失败；二者都不能计入 PASS。
- 清理/副本数据库必须由备份恢复或迁移建立，禁止直接清空生产式业务数据。

### 8.4 Step 2 契约门禁

当前 Step 2 只维护治理、能力目录、页面 actor/subject 元数据和管理标签。新增 OpenAPI 操作必须
与注册路由、capability 中间件、负测、页面/action manifest 在所属实施 Step 同一变更中落地，
不得先写“无路由的契约”或“无契约的路由”。因此：

- `V25ManagementContractTest` 在 Step 2 只验证能力、角色发放和页面 actor/subject 语义；
- 管理工资条、导入、防重复请假预览、管理加班/出差路由的 OpenAPI 与 E2E 断言归入 Step 6–10；
- `EMPLOYEE` 移除自助业务授权及绑定迁移归入 Step 7，必须与管理工作路径同时上线。

## 9. 明确的未完成项

| 项 | 原因 | 责任 |
|---|---|---|
| 真实 IdP/OIDC 联调 | 无外部身份提供方 | 安全 / 平台 |
| ≥2 个完整周期的真实工资平行 | 无旧系统导出 | 财务 / QA |
| 三次生产式迁移彩排（含冻结窗口） | 仅 SHADOW 演练 | 数据 / QA |
| 混沌测试 ≥12 场景、RTO/RPO 实测 | 无故障注入环境 | DevOps |
| 性能压测（300 并发 / 10k 员工） | 无压测环境 | DevOps / 后端 |
| 渗透测试与 SAST 结果 | 需外部环境，CodeQL 仅在 CI | 安全 |
| UAT-01–13 业务签字 | 需业务方 | 业务 |
| S-01–S-08 组织签认 | 需发起人与责任人 | 发起人 |
