# R26 真实 Playwright MCP 只读审计摘要（2026-12-26 14:48 SGT）

- 部署：`http://localhost:5180`，`/v1/meta` commit `feeb236fe23cd2d9601058e716d24a3aef5d48b2`，environment `local`。
- 真实登录：Playwright MCP 打开 `/login`，使用 `demo.admin` 显式给定凭证登录成功，落到 `/dashboard`；会话真实 Cookie（脚本未导出/记录密码或 Cookie）。
- 健康：`/v1/health/ready` 返回 `ready`，db/cache/storage/migrations/installation/administrator/app_key 全 true。
- 身份：`/v1/me` 200，user 1，SUPER_ADMIN + SYSTEM_ADMIN；`/v1/me/permissions` 200，wildcard=true，38 accessible pages，206 action codes，455 grants，denied=0。
- 页面实跑：27 个可访问工作区页面全部 HTTP 200，标题/h1/main 内容存在，consoleErrors=0，pageErrors=0，failedApiRequests=0，alerts=0（见 `pages-ui-smoke.json`）。
- API 只读扫描：113 个无路径参数 GET 端点（已排除导出/下载），99 个 200、13 个 422、1 个 403。13 个 422 均由缺失必填日期或管理主体造成，补齐日期/主体后 200；403 的 `/v1/payroll/management/payslips` 在补充必填运行锚点 `run_id` 后 200（含 run_id=1/999999 空结果），属正常锚点守卫，不计缺陷。
- 未认证边界：隔离上下文访问 `/account` 被重定向到 `/login?redirect=/account`；`/v1/me`、`/v1/system/pages`、`/v1/employees` 均 401 UNAUTHENTICATED。
- 真实登出：获取 CSRF 后 `POST /v1/auth/logout` 200 OK；独立随后 `GET /v1/me` 401 UNAUTHENTICATED，`revoked=true`。
- 本次未写入任何业务数据，因此无新建合成记录需要清理；会话已真实撤销。

## 新增确认缺陷

- **BUG-0224（P2 / F09）**：四个管理查询 GET（`/v1/time/attendance/records`、`/v1/time/leave/reports/summary`、`/v1/time/punches`、`/v1/travel/reports/summary`）的 OpenAPI 未声明运行时必填 `from/to`，真实无参调用返回 422 VALIDATION_FAILED，补齐后 200。详见 `confirmed-defects.json`。
- 历史缺陷库最大编号 BUG-0223；本次检索未发现相同缺参缺陷。完整真实读取证据 SHA256 见 `evidence-index.json`。

## 覆盖边界

- 已完成真实读取检查：27 页面加载、113 GET 终点、25 个参数复测、4 个未认证边界检查、1 个登出撤销流程。
- 未执行：业务写入/事务、表单提交（登录/登出除外）、其他角色负向矩阵、导出/下载、MFA/step-up、并发与分页边界、把 2037 个历史/当前用例逐条映射到本轮真实结果。因此不宣“2037 全量用例 PASS”，整体仍为 **IN_PROGRESS / NOT_ACCEPTED**。
