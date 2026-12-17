# BUG-0160–0164 修复验证记录

- 日期：2026-12-17–2026-12-18（Asia/Singapore）
- 基线：`e78cd143`（工作树 HEAD：`3a4c6fb9590e8aaf03546b7327cd838fae01857d`）
- 分支：`main`
- 记录范围：本轮修复与门禁；不含用户已有 `docs/testing/evidence/2026-12-17-e78cd143-live/` 内容。

## Focused verification

- BUG-0160：`NoticePublicationSchedulerTest.php` + `NoticeApprovalProjectionTest.php`：33 tests / 173 assertions，PASS。
- BUG-0161：Payroll focused：9 tests / 47 assertions；Idempotency focused：16 tests / 72 assertions；Step 2 combined：33 tests / 153 assertions，PASS。
- BUG-0162：Workflow/Travel/Notice combination：76 tests / 889 assertions，PASS；Travel frontend：23/23，PASS。
- BUG-0162 补充真实模板测试：`TravelApprovalRealTemplateMatrixTest.php`：9 tests / 164 assertions，PASS；使用真实角色模板物化与生产 IAM bridges，含 HR_ADMIN/HR_SPECIALIST 域覆核、LINE_MANAGER 直派/无待办/范围外、ATTENDANCE_SPECIALIST/REPORT_VIEWER 拒绝、自审批与 reason 零写入。
- BUG-0163：catalog affected suite：77 tests / 6,948 assertions，PASS；新增 `OrganizationTemplateScopeTest.php`：3 tests / 734 assertions，PASS；实际请求员工 list/detail、合同 export、requisition list、WORKFORCE_HEADCOUNT 报表和考勤 records API，覆盖根/子组织与 detached outside 单位。
- BUG-0162/0163 verification combination：159 tests / 8,696 assertions，PASS。
- BUG-0164：backend focused：115 tests / 6,564 assertions，PASS；attendance workspace targeted Vitest：29 tests，PASS。
- Step 6：`PayrollRecruitmentDirectoryTest.php` + `RetentionTest.php`：10 tests / 46 assertions，PASS。
- Frontend checks：`pnpm typecheck`、`pnpm lint`、`pnpm openapi:check`，PASS。
- Manifest checks：action manifest、UI business permission manifest、`pnpm ui-permissions:check`，PASS；计数保持 38 pages / 210 page actions / 49 service actions / 124 UI permission rows。

## Full gate

命令：

```text
pnpm gate:all
```

本轮补齐两个模板测试后完整重新运行：`GATE:ALL PASS (22 gates, 1270.9s)`，退出码 0。

- backend PHPUnit：3,279 tests / 81,640 assertions，1 skipped，PASS。
- backend Pint：1,781 files，PASS。
- PHPStan：0 errors，PASS。
- capability audit、architecture、OpenAPI lint/validate/check、action checks，PASS。
- frontend typecheck、lint、unit（152 files / 1,586 tests）、build，PASS。
- product audits 与 `e2e:real-evidence`（clean 60/60、upgrade 60/60），PASS。
- OpenAPI validate 保留 18 个既有 warning；build 保留 chunk size 与 Node deprecation warning；这些没有导致 gate 失败。

第一次完整 gate 在 PHPStan 处失败，原因是 `PayrollRunConcurrencyTest.php` 事件回调共享状态被静态分析判定为恒真/不可达；改为引用捕获的 array shape 后，Payroll test、Pint、PHPStan 及第二次完整 gate 均通过。

## Environment observation

只读检查确认现有 Docker 服务健康：MySQL 8.4、Redis 7、PHP app/worker/scheduler。未使用旧 live 会话脚本，未读取或记录密码/Cookie，未启动额外 worker，未写入 `.env` 或部署数据库。

## Real closed-loop status

- BUG-0160 Redis worker 到点消费、取消/重排/重复延迟任务的真实部署闭环：**NOT RUN**。
- BUG-0161 MySQL 8.4 20 轮、2/6 并发 HTTP 统计与无 `no active transaction` 日志：**NOT RUN**。
- BUG-0162 Redis worker/真实 cookie-session 登录与浏览器审批矩阵：**NOT RUN**。新增 `TravelApprovalRealTemplateMatrixTest.php` 是 SQLite + 测试身份 seam 的真实模板/真实桥接 API 集成测试，不冒充部署浏览器闭环。
- BUG-0163 真实部署 org3/org4 数据与登录矩阵：**NOT RUN**。新增 `OrganizationTemplateScopeTest.php` 使用测试数据库/测试身份 seam，经真实 capability middleware 和各业务 API 验证根/子树与范围外行为，不冒充部署角色验收。
- BUG-0164 真实角色 API 授权后刷新会话并在浏览器导出：**NOT RUN**；本轮只完成合成 focused API/CSV 与页面单元测试。

## Change safety

- 未运行 `git add`、`git commit`、`git push`。
- 未修改禁止文件：`NoticePublicationScheduler.php`、`SeedRolePresetsCommand.php`、`AttendanceWorkspacePage.vue`。
- 未修改 generated action/resource manifests 或其生成器。
- 差旅矩阵首轮因测试身份未命中现有 CSRF `test-session` seam 失败，改用项目测试会话约定后通过；组织测试在共享 authorizer 覆盖基础上补入 API 范围断言。最终 focused、组合与完整门禁通过；此次补充未修改生产实现，也不将测试装配问题描述为业务回归 RED。
