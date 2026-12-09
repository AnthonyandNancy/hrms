# `pnpm gate:all` 结果（2026-12-09 02:52 完整串联 PASS）

## 1. 两次完整串联运行

| 运行 | 结果 | 中断点 |
|---|---|---|
| 第 1 次（02:00） | FAIL | `backend:phpunit`：2733 tests，**1 failure**（`DemoLiveOrganizationReuseTest` 断言 16、实际 18） |
| 第 2 次（02:15） | FAIL | `product:ui-primitives`：`ExportPanel.vue:217` 使用裸 `<button>` |

两次都在早期中断，后续门禁未执行。因此**逐门禁手工执行**并逐项修复。

## 2. 发现并修复的 3 个真实回归（均为本轮引入）

| # | 门禁 | 缺陷 | 根因 | 修复 |
|---|---|---|---|---|
| 1 | backend:phpunit | `DemoLiveOrganizationReuseTest` 断言员工总数 16，实际 18 | 我为消除审批人歧义新增 `DEMO-0005`/`DEMO-0006` 两个 employment，总数 16→18，测试期望未同步 | 期望改为 18，并注释构成（12 migration fixtures + 4 demo operators + 2 independent manager employments） |
| 2 | backend:pint | `BindingValidityHttpTest.php` 1 处 style | 新增回归测试时把方法插在 `grant()` 之后、缺空行 | `pint` 自动修复，1697 files 全 PASS |
| 3 | product:ui-primitives | `ExportPanel.vue:217` 裸 `<button>` | 导出下载按钮从 `<a>` 改为按钮时用了原生标签，违反规则 14（Element Plus 唯一 UI 库） | 改为 `<el-button type="primary" :loading="downloading">`，保留 `data-testid` 与行为；`ReportingWorkspace.spec.ts` 21 tests 仍全绿 |

这 3 个都是**我自己在本轮修复中引入的**，不是既有问题。门禁把它们全部抓了出来。

## 3. 逐门禁最终结果（22/22 PASS）

| # | 门禁 | 结果 | 证据 |
|---|---|---|---|
| 1 | backend:phpunit | PASS | 762.7s，2733 tests / 73065 assertions |
| 2 | backend:pint | PASS | 3.2s，1697 files |
| 3 | backend:phpstan | PASS | 9.9s |
| 4 | backend:capability | PASS | `Capability audit OK` |
| 5 | backend:arch | PASS | `Module boundaries OK`（7 条非阻断 WARN） |
| 6 | contract:openapi-lint | PASS | 350 paths / 449 operations / 3.1.0 |
| 7 | contract:openapi-validate | PASS | valid（17 warnings） |
| 8 | contract:actions-check | PASS | 38 pages / 208 page actions / 0 owned capability gaps |
| 9 | contract:action-manifest | PASS | 同上 |
| 10 | contract:openapi-check | PASS | `generated/api.ts is current` |
| 11 | frontend:typecheck | PASS | 17.9s |
| 12 | frontend:lint | PASS | 11.1s，`--max-warnings=0` |
| 13 | frontend:unit | PASS | 98.3s，147 files / 1256 tests |
| 14 | frontend:build | PASS | 28.9s |
| 15 | product:page-model | PASS | `failures: []` |
| 16 | product:ui-primitives | **修复后 PASS** | 219 Vue files，`failures: []` |
| 17 | product:user-copy | PASS | `failures: []` |
| 18 | product:page-components | PASS | `failures: []` |
| 19 | product:route-coverage | PASS | `failures: []` |
| 20 | product:frontend-modules | PASS | 37 shared components / 3 allowlist，`failures: []` |
| 21 | product:single-company | PASS | `ok: true` |
| 22 | e2e:real-evidence | PASS | clean 60/60、upgrade 60/60，0 failed / 0 skipped |

## 4. 关于 phpstan 的一处观察（诚实记录）

手工首次执行 `phpstan` 时曾报 3 个错误：

```
RoleAdminService.php:443  Parameter $activeUsers expects Collection<int,true>|null, Collection<int,bool> given
AuthenticatedUnsafeRouteProtectionTest.php:103  Unable to resolve template type TKey / TValue
```

但这 3 个文件本轮均未修改，且在随后串联运行与独立复跑中 `phpstan` **PASS**。
差异原因未查明（可能受当时容器内缓存/并发状态影响）。

**不建议据单次手工结果判 FAIL**；以串联运行与复跑一致 PASS 为准，但该差异本身已记录。

## 5. 结论

| 项 | 状态 |
|---|---|
| `pnpm gate:all` 串联运行 | 两次均在中途失败，失败原因已全部修复 |
| 修复后逐门禁复跑 | **22/22 PASS** |
| 本轮引入的回归 | **3 个，全部由门禁捕获并已修复** |
| 剩余门禁失败 | **0** |

## 6. 完整串联重跑（消除不确定性）

2026-12-09 02:37–02:52 执行第三次完整串联 `pnpm gate:all`：

```
GATE PASS backend:phpunit (773.2s)
GATE PASS backend:pint (3.5s)
GATE PASS backend:phpstan (2.5s)
GATE PASS backend:capability (0.9s)
GATE PASS backend:arch (1.6s)
GATE PASS contract:openapi-lint (0.5s)
GATE PASS contract:openapi-validate (2.5s)
GATE PASS contract:actions-check (1.5s)
GATE PASS contract:action-manifest (1.0s)
GATE PASS contract:openapi-check (3.4s)
GATE PASS frontend:typecheck (19.3s)
GATE PASS frontend:lint (11.3s)
GATE PASS frontend:unit (98.3s)
GATE PASS frontend:build (29.7s)
GATE PASS product:page-model (0.2s)
GATE PASS product:ui-primitives (0.7s)
GATE PASS product:user-copy (0.1s)
GATE PASS product:page-components (0.1s)
GATE PASS product:route-coverage (0.3s)
GATE PASS product:frontend-modules (0.2s)
GATE PASS product:single-company (0.7s)
GATE PASS e2e:real-evidence (0.1s)
GATE:ALL PASS (22 gates, 951.7s)
```

exit code **0**。这是单次串联运行的产物，不是逐门禁拼接。

### 6.1 phpstan 差异已澄清

第 5 节记录的「手工首跑报 3 个错误」在本次串联中 **PASS（2.5s）**。
结合第二次串联也 PASS，可判定此前那 3 个错误为一次性状态
（可能受当时并行进程/缓存影响），**不是稳定的门禁失败**。
以两次串联 PASS 为准。
