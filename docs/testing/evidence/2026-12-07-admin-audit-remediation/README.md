# 后台审计修复证据（2026-12-07 / 2026-12-08）

- 计划：`docs/superpowers/plans/2026-12-07-admin-audit-24-defects-implementation-plan.md`
- 隔离分支：`codex/admin-audit-24-defects`
- 基线：`8fe5b9307e7c63f6783ea3647cfa073610d584e6`
- 执行日期：2026-12-07 至 2026-12-08（Asia/Singapore）
- 交付方式：本地提交并合入 `main`；**不推送远程，不部署**。

## 结论边界

| 类别 | 状态 | 说明 |
| --- | --- | --- |
| Steps 1–27 实现 | PASS（模块范围） | 各 Step 目标测试与受影响模块回归有实际输出；Step 24–27 本轮补跑见下 |
| Step 28 追溯与矩阵 | PASS | 105 例矩阵、CSV 追加、历史报告追溯和实际文件清单已生成 |
| 真实浏览器矩阵 | NOT RUN | 本轮无 `HRMS_DEMO_PASSWORD`、无浏览器登录态；本地前端未运行 |
| MySQL 8.4 并发轨 | FAIL（历史实际运行） | 两个 run-scoped 运行均 `STATUS=FAIL`、PHPUnit exit 2；原样保留，不冒充 PASS |
| 完整 `gate:all` | NOT RUN（按用户最新范围） | 本轮只跑受影响模块和相关 type/lint/build/契约检查 |
| 部署 / 远程推送 / 共享数据库 | NOT RUN | 明确禁止；未操作 |

## 本轮实际验证

| 检查 | 结果 | 原始输出 |
| --- | --- | --- |
| IAM 初始化 RED→GREEN | `IamCommandsTest` 6 tests / 69 assertions PASS | `iam-commands-red.log`、`iam-commands-green.log` |
| IAM 单元模块 | 21 tests / 106 assertions PASS | `iam-unit-module.log` |
| 前端旧契约回归 | 3 files / 58 tests PASS | `frontend-regression-focused.log` |
| Step 24–27 前端模块 | 12 files / 146 tests PASS | `steps24-27-frontend-modules-full.log` |
| Step 24–27 后端模块 | 15 files / 105 tests / 899 assertions PASS | `steps24-27-backend-modules-full.log` |
| 时区 focused | 4 files / 45 tests PASS | `timezone-focused.log` |
| TypeScript | `vue-tsc -b` PASS | `frontend-regression-focused.log` |
| ESLint | `--max-warnings=0` PASS | `frontend-regression-focused.log` |
| 前端生产构建 | 2357 modules，HTTP 模式，12.52 s，PASS | `frontend-build.log` |
| PHPStan | 全配置 `[OK] No errors` | `phpstan-full-module.log` |
| Pint | dirty 与全仓 `--test` 均 PASS | `pint-dirty.log`、`architecture-capability-pint.log` |
| OpenAPI lint | 350 paths / 449 operations / 3.1.0 PASS | `openapi-lint.log` |
| OpenAPI 生成漂移 | `api.ts is current` PASS | `generated-contract.log` |
| 动作 / 页面契约 | 38 pages / 208 page actions / 49 service actions / 4096 write gaps=49，0 owned gaps PASS | `generated-contract.log` |
| 产品审计 | page model、UI primitives、user copy、page components、route coverage、frontend modules、single-company 均 PASS | `product-scoped-gates.log` |
| 架构 / 能力 | `arch:test`、`capability:audit` PASS；保留既有 nonblocking warnings | `architecture-capability-pint.log` |

`frontend-scoped-gates.log` 保留为本轮早期全量前端 `1245 tests / 4 failed` 的 RED 证据；修复后相关三个模块 58/58 PASS。按用户最新要求，未再启动该全量套件，不能把该文件中的旧汇总当作最终全量 PASS。

## 真实集成未闭合项

- 本地只读健康检查：后端 `/v1/health/ready` 返回 503，`migrations=false`；scratch SQLite 仍有待应用迁移 `2026_12_07_160200_create_payroll_export_artifacts`。
- 前端 `127.0.0.1:5174` 未监听；`frontend/test-results/auth/hr.json` 不存在。
- `HRMS_DEMO_PASSWORD` 未设置，未执行真实登录/浏览器流程。
- MySQL 8.4 证据目录中 `84e6b99a356b17e54fb01197` 与 `23b54e9534ce104282a15df0` 均记录 `STATUS=FAIL`、`PHPUNIT_EXIT_CODE=2`；JUnit 计数仍为 `NOT VERIFIED`，属于真实 FAIL，不是 PASS。
- 因此 `case-execution-matrix.md` 对所有 24 缺陷只标记“实现+模块已验证、真实验收未运行”，历史 PASS/FAIL 原样保留。

## 文件与安全

- 实际文件清单：`changed-files.md`（从 `git diff` 与新增文件生成）。
- 不包含 `.env`、真实凭据、真实个人数据、SQLite 数据库或依赖目录。
- 既有未跟踪 `nul` 未修改、未提交。
- 未操作现有共享 Docker 容器、共享 MySQL/Redis/MinIO；未推送远程。


## 本地主分支交付

- main 实际交付提交：`b921d380e78dc7bbd0080c5bad1bd375f897b2ee`（`fix(admin-audit): close 24 remediation defects`）。
- 该提交以 `--ff-only` 从隔离分支合入；本地 `main` 领先 `origin/main` 1 个提交，**未 push**。
- 交付后在 main 实际复跑：IAM 模块 `21 tests / 106 assertions` PASS；前端 5 文件 `72/72` PASS，见 `main-delivery-verification.log`。
- 工作树仅保留既有未跟踪 `nul`；未执行部署或共享数据库写入。
