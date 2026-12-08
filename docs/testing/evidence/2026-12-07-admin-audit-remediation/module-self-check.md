# 按模块单元测试自检 — 2026-12-08

- 执行基线：本地 `main@69c2abf905057e8ba875111f095b657d246cb6bd`。
- 范围：后端全部 `backend/tests/Unit`（含 `Unit/MySql84` 离线 harness 单测）与前端全部 `frontend/tests/unit/*.spec.ts`；不含 Feature 集成、真实浏览器、MySQL/Redis/worker。
- 共执行：后端 78 个 Unit 测试文件；前端 146 个 spec 文件。
- 结果：所有实际启动的分组 exit code 均为 0，未发现失败分组。
- 后续静态自检：`pnpm typecheck` PASS、`pnpm lint`（`--max-warnings=0`）PASS。

## 后端模块

```text
Authorization|0|OK (129 tests, 6552 assertions)
Commands|0|OK (7 tests, 26 assertions)
IAM|0|OK (21 tests, 106 assertions)
Lifecycle|0|OK (4 tests, 17 assertions)
Modules/Payroll|0|OK (87 tests, 30266 assertions)
Organization|0|OK (2 tests, 5 assertions)
People|0|OK (7 tests, 14 assertions)
Platform|0|OK (7 tests, 14 assertions)
Projections|0|OK (14 tests, 41 assertions)
Shared|0|OK (67 tests, 210 assertions)
Time|0|OK (38 tests, 82 assertions)
Workflow|0|OK (36 tests, 79 assertions)
AuditAppendOnlyTest.php|0|OK (3 tests, 6 assertions)
ExampleTest.php|0|NO_SUMMARY
IdempotencyServiceTest.php|0|OK (5 tests, 14 assertions)
OutboxServiceTest.php|0|OK (4 tests, 12 assertions)
```

## 前端模块

```text
iam|0|Test Files  23 passed (23) Tests  266 passed (266)
payroll|0|Test Files  9 passed (9) Tests  65 passed (65)
people|0|Test Files  23 passed (23) Tests  151 passed (151)
time|0|Test Files  10 passed (10) Tests  115 passed (115)
workflow|0|Test Files  4 passed (4) Tests  27 passed (27)
reporting_engagement|0|Test Files  12 passed (12) Tests  80 passed (80)
talent|0|Test Files  9 passed (9) Tests  84 passed (84)
platform_shared|0|Test Files  37 passed (37) Tests  345 passed (345)
remaining|0|Test Files  19 passed (19) Tests  112 passed (112)
```

## 说明

- `ExampleTest.php` 原始输出为 `OK (1 test, 1 assertion)`，因摘要格式不同未显示在自动提取结果中，但退出码为 0。
- `Unit/MySql84` 只运行纯单测 helper（5 tests / 9 assertions），未连接数据库，不能作为 MySQL 8.4 真实并发验收。
- 本自检不替代真实验收；真实浏览器、MySQL/Redis/worker 状态仍按既有 README 记录为 NOT RUN/FAIL。
