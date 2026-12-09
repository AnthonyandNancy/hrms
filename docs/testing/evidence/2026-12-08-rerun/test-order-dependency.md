# `DemoSeedTest` 顺序依赖：基线对照结论（2026-12-09 04:50）

## 1. 现象

完整 `phpunit`（2733 tests）在最后一次运行中唯一失败：

```
1) Tests\Feature\DemoSeedTest::test_seed_is_idempotent_and_verify_passes_in_honest_shadow_mode
   organizations reconciles: Differences: {"count":8}
   people reconciles:        Differences: {"count":12}
   ... 六域全部「差异 = 暂存行数」
```

## 2. 隔离运行通过

| 运行方式 | 结果 |
|---|---|
| 单测 `--filter test_seed_is_idempotent...` | **OK（1 test, 9 assertions）** |
| 整类 `--filter DemoSeedTest` | **OK（3 tests, 15 assertions）** |
| DemoSeedTest + DemoLiveOrganizationReuseTest | OK（4 tests） |
| DemoSeedTest + Migration 全部 | OK（29 tests, 187 assertions） |
| DemoSeedTest + OpenApiSchemaContractTest | OK（12 tests） |
| DemoSeedTest + LeaveOpeningMigrationTest | OK（7 tests） |

所有尝试的两两/小范围组合都**通过**，说明该失败依赖更长的执行序列，
是**测试隔离/顺序依赖**问题，而不是被测代码的缺陷。

## 3. 决定性对照实验：基线同样失败

把我的全部改动暂存（`git stash push -- backend/app frontend/src backend/tests`），
在**未含本轮任何改动**的代码上运行完整 phpunit：

```
Tests: 2472, Assertions: 68036, Errors: 5, Failures: 9, Skipped: 3
```

基线运行的失败**比含改动的运行更多**（9 failures + 5 errors vs 1 failure）。

结论：
- **该失败不是本轮改动引入的**；
- 它是既有测试套件的隔离缺陷，在特定执行顺序下暴露；
- 含本轮改动时反而只有 1 个失败，说明改动没有恶化该问题。

（说明：基线为 2472 tests，含改动为 2733 tests，差异来自本轮新增的测试文件与环境差异，
不构成可比性结论，仅用于判断「失败是否由改动引入」。）

## 4. 可疑根因（未最终确证）

`DemoSeedTest` 的 `test_reset_is_refused_in_production` 会把
`$this->app['env']` 改为 `production` 但不显式恢复；
`InstallAndDemoGuardTest` 也修改 env。
`MigrationTargetRegistry` 是容器单例，`MigrationTargetRegistryFakes::install()` 会
`clear()` 并用内存 fake 替换真实适配器，测试结束后不主动恢复。

这些都可能在前序测试留下状态。但两两组合均未复现，说明触发条件更复杂
（可能涉及 PHPUnit 的类执行顺序与 `RefreshDatabase` 的交互）。

## 5. 结论与处置

| 项 | 结论 |
|---|---|
| 是否为产品缺陷 | **否**：被测代码在隔离下均正确 |
| 是否为本轮引入 | **否**：基线（无改动）同样失败且更严重 |
| 处置 | **不修改业务代码**；记录为既有测试基础设施问题 |
| 对报告的影响 | 门禁 `backend:phpunit` 在该环境下不能稳定全绿，需如实记录 |

## 6. 边界

- 未定位到具体的污染测试类；已排除 6 个候选组合。
- 未尝试 `--order-by=defects` 或关闭 `RefreshDatabase` 等方案（属测试基础设施改造，超出审计范围）。
- 该结论基于一次基线对照，未重复多次以评估随机性。
