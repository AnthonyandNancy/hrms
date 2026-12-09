# 2026-12-08 部署与浏览器复测证据

时区：Asia/Singapore（容器日志为 UTC）。

## 部署一致性

- 重建命令：`docker compose -f deploy/compose/docker-compose.yml build php-app php-worker php-scheduler`
- 重启命令：`docker compose -f deploy/compose/docker-compose.yml up -d php-app php-worker php-scheduler nginx`
- 主机 `backend/app/Modules/People/Queries/AsOfEmployeeQuery.php` SHA-256：`5c39e56a1ba1155e6d53aa309504ad9c0fe218b54c706c0d2cd9c63f6a8eedab`
- 容器 `/var/www/html/backend/app/Modules/People/Queries/AsOfEmployeeQuery.php` SHA-256：`5c39e56a1ba1155e6d53aa309504ad9c0fe218b54c706c0d2cd9c63f6a8eedab`
- `php-app`、`php-worker`、`php-scheduler` 健康；重启后旧浏览器 session 失效，重新登录后继续复测。

## 员工列表真实接口

登录账号：`demo.admin`（合成演示账号）。

请求：`GET /v1/employees?page=1&page_size=20&as_of=2026-12-08`

- HTTP：`200`
- request_id：`01M9ASH6J4N701DB8ZSDXEJHQS`
- data.total：`3`
- 返回 employment：`2`（李娜）、`3`（王强）、`1001`（孙建国）
- 结论：修复后的容器不再出现 `Unknown column 'org_unit_id' in 'EXISTS subquery'` / HTTP 500。该部署闭环为 **PASS**。

同一会话请求：`GET /v1/employees?as_of=2026-12-08&page=1&page_size=100&include_archived=0`

- HTTP：`200`
- request_id：`01M9ASSYKKNQTTV4M6DV9GNW8Z`
- data.total：`3`
- 结论：培训员工目录依赖的 `include_archived=0` 参数在真实部署中可接受，接口层 **PASS**。

## 考勤重算真实闭环

先请求 `GET /v1/auth/csrf`，HTTP `200`；随后发送：

```http
POST /v1/time/attendance/recalculate
Idempotency-Key: ai-test-attendance-recalc-1796732466526
Content-Type: application/json
X-CSRF-Token: <session csrf>

{"month":"2026-11","employment_id":2}
```

- POST HTTP：`202`
- POST request_id：`01M9ASKDB8P9TGKV7Y57RKMAYX`
- job id：`1`
- 初始响应：`QUEUED`，`totalUnits=30`
- 轮询 request_id：`01M9ASKDST76SZ82B7SPD2ZV16`（QUEUED）、`01M9ASKEGJY6XEBQ5P3AQQY3EF`（RUNNING，18/30）、`01M9ASKF8DWTW1GYJ7P7BRR9JR`（COMPLETED，30/30）
- 最终状态：`COMPLETED`
- `processedUnits=30`、`failedUnits=0`、`failureReason=null`、`notProcessed=[]`
- 结论：POST、队列 worker、状态轮询和业务单位完成均有证据；考勤重算该正向闭环为 **PASS**。

## 培训场次 canonical instant

创建请求：`POST /v1/training/sessions`

```json
{"program_id":1,"starts_on":"2026-12-15","ends_on":"2026-12-15","starts_at":"2026-12-15T01:00:00Z","ends_at":"2026-12-15T02:00:00Z","capacity":10,"location":"测试教室"}
```

- HTTP：`201`
- request_id：`01M9ASZXVWFVQHSSGY9J9C5AWW`
- 返回 session_id：`1`
- 返回 `starts_at=2026-12-15T01:00:00Z`、`ends_at=2026-12-15T02:00:00Z`
- 随后 `GET /v1/training/sessions?as_of=2026-12-08` HTTP `200`，request_id `01M9AT0EXM21GREE9TB7QMASJW`，列表保留同一 UTC instant。

负例：使用 `starts_at=2026-12-16 09:00:00`（无 RFC3339 offset/Z）创建场次。

- HTTP：`422`
- request_id：`01M9AT0EZG5AQNMTCBTAJ7GNZY`
- 字段错误：`starts_at` 必须为带显式 UTC offset 或 `Z` 的 RFC3339 instant。
- 结论：canonical instant 正/负验证均 **PASS**。

## 培训项目读取

`GET /v1/training/programs?as_of=2026-12-08` 返回 HTTP `200`，request_id `01M9ASSYGNEKR08B7BCMM7MMYZ`，`DEMO-SAFETY` 项目 1 条；`GET /v1/training/sessions` 在创建前曾返回空列表，创建后已取得 session 1。该证据只覆盖 API 读取和场次写入，不代表培训 UI 报名、签到、考试、反馈和报表均通过。

## 报表导出真实正常链路

使用管理员新会话，按修复后的契约发送：

```json
{"definition_code":"CONTRACT_EXPIRY","purpose":"BUSINESS_OPERATION","fields":["employee","org_path"]}
```

- POST `/v1/reporting/exports`：HTTP `202`，request_id `01M9AXP3RNMJ765VAVYHNNA8AV`，创建 `export_jobs.id=2`。
- 返回审计信息含 `auth_version=5`、actor user 1、scope fingerprint、`maxDownloads=5`，说明请求已进入当前导出状态机。
- `php-worker` 日志：`2026-12-08 13:32:30 App\\Modules\\Reporting\\Jobs\\GenerateExportJob ... DONE`。
- `GET /v1/reporting/exports?page=1&page_size=20`：HTTP `200`，request_id `01M9AXXD67QQDZRT3D7GB19MDF`；job 2 状态 `COMPLETED`，`file_object_id=2`，`downloadCount=1`，`maxDownloads=5`，审计轨包含 `reporting.export.completed` 和 `reporting.export.downloaded`。
- 签名下载 URL：HTTP `200`，`Content-Type: text/csv; charset=UTF-8`，request_id `01M9AXW9Z3WSM10DDX78HK59D6`，响应内容为 `员工,组织,watermark` 表头。
- 轮询 `/v1/reporting/exports/2` 返回 404 是因为当前 API 没有 job 详情路由；不能将该路径误判为 worker 失败。导出历史与 worker 日志提供了正确的完成证据。
- 结论：修复后的请求体契约、队列执行、文件生成和一次签名下载均 **PASS**；撤权竞态、并发下载上限和大数据量内容仍 **UNVERIFIED**。

## 认证环境与聚焦 PHPUnit

- 未显式设置 `APP_ENV` 的一次运行读取 `backend/.env` 的 `APP_ENV=local`，测试专用认证 seam 未启用，首个受保护请求统一 401；该结果作废，不计产品 FAIL。
- 显式 `APP_ENV=testing` 的聚焦命令：Reporting ExportScope/Reauthorization/WorkerReliability/ProjectionIdentity、Engagement NoticeGovernance、Talent TrainingEnrollmentLifecycle。
- 结果：`55 tests / 441 assertions / 0 failures`，`PHPUnit 12.5.45`，约 `01:02.897`，`314 MB`。
- 该 PASS 不替代真实浏览器、MySQL 8.4、Redis/worker 的全量矩阵。
