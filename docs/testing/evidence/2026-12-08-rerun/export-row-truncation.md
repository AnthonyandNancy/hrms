# 导出数据被静默截断为 1 行（2026-12-09 00:52）

## 1. 现象

跨模块闭环验证时发现口径矛盾：

| 来源 | 员工数 |
|---|---|
| 员工列表 API | 18 |
| 报表运行 `WORKFORCE_HEADCOUNT` | `items` 18、`total` 18 |
| **导出文件** | **1 行数据**（仅 DEMO-0001） |

导出任务 `row_count` 也记为 1（job 9、job 10 均如此）。

## 2. 排查（逐层排除）

| 假设 | 验证 | 结论 |
|---|---|---|
| 字段权限导致行被过滤 | 用 P0 字段 `employee_no` 导出，仍 1 行 | 排除 |
| 报表代码/筛选条件错误 | `filters_json` = `{"_as_of":"2026-12-08"}`，正确 | 排除 |
| 指标查询口径 | `metricQuery` 按 `metric_code` 过滤，正确 | 排除 |
| `ExportPrincipal` 缺 employmentId | 直接调用 `exportRows`，`ExportPrincipal` 也返回 18 行 | 排除 |
| `csv()` 写出逻辑 | 遍历全部 `$rows`，无截断 | 排除 |
| `assertExportAuthorized` 副作用 | 无写入副作用 | 排除 |
| auth_version 校验 | 严格相等校验，不一致会抛异常 | 排除 |
| **worker 容器代码版本** | **worker 缺 `whereRaw('1 = 1')`，且 `return $table` 仅 1 处；app 为 2 处** | **命中** |

## 3. 根因

`docker compose up -d php-app` 只重建/重启了 `php-app`，
**`php-worker` 仍运行旧镜像**。队列任务由 worker 消费，因此导出走的仍是
修复前的范围谓词，管理员范围被收窄到单个组织，只导出 1 行。

这是**部署一致性问题**，不是代码缺陷——但它会造成极其隐蔽的数据错误：
接口和报表都显示 18，只有导出文件是 1，且没有任何报错。

## 4. 修复与复测

```
docker compose build php-worker
docker compose up -d php-worker
→ worker 内 CapabilityAuthorizer 已含修复
```

复测（job 11，同样参数）：

| 项目 | 修复前（job 9/10） | 修复后（job 11） |
|---|---|---|
| `row_count` | 1 | **18** |
| CSV 数据行 | 1 | **18** |
| 表头 | 工号,watermark | 工号,组织,watermark |
| 首行 | DEMO-0001 | DEMO-0001,平台组 |

下载 HTTP 200，文件含 18 行数据 + 表头，水印完整。

## 5. 结论与建议

| 项 | 状态 |
|---|---|
| 导出静默截断 | **FAIL → PASS（重建 worker 后真实复测 18 行）** |
| 根因分类 | 部署一致性：worker 未随 app 重建 |
| 建议 | 部署脚本应同时重建 `php-app`/`php-worker`/`php-scheduler`，避免共享代码不同步 |

**这是一个流程缺陷而非代码缺陷**，但后果严重（导出数据静默缺失且无告警），
建议在部署门禁中增加「三个 PHP 容器代码校验和一致」的检查。

## 6. UI 端到端闭环（Playwright，demo.admin，2026-12-09 00:57）

修复后不只验证 API，也在真实浏览器走完整用户路径：

| 步骤 | 操作 | 结果 |
|---|---|---|
| 1 | 打开 `/reports?report=WORKFORCE_HEADCOUNT` | 页面正常 |
| 2 | 点击「运行报表」`[data-testid="report-run"]` | UI 显示 **「共 18」** |
| 3 | 点击「创建导出任务」`[data-testid="export-submit"]` | job 13 创建 |
| 4 | 等待异步完成 | 面板显示 **「行数 18」**、水印、`下载 0/5` |
| 5 | 点击「下载 CSV」 | 浏览器真实下载成功 |

下载文件校验：

```
文件:      workforce-headcount-13.csv (1991 bytes)
数据行数:  18
表头:      员工,工号,组织,状态,watermark
首行:      张伟,DEMO-0001,平台组,ACTIVE,"1 · 2026-12-08T16:56:46Z · BUSINESS_OPERATION · ..."
```

数据库：

```
export_jobs id=13  status=COMPLETED  row_count=18  download_count=1
```

**结论：** 报表「共 18」＝导出行数 18 ＝ 文件数据行 18 ＝ 数据库 `row_count=18`，
四方一致；中文姓名与组织正常，无乱码。UI 路径与 API 路径结论相同。
