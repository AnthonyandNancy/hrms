# 导出并发下载与后端错误 toast 证据（2026-12-08）

时区：Asia/Singapore（容器日志 UTC）。

## 1. 管理员会话恢复

- `POST /v1/auth/login`（真实登录页，账号 `demo.admin`，合成演示口令）
- `GET /v1/me` → `200`，角色：`SUPER_ADMIN`、`SYSTEM_ADMIN`、`REPORT_VIEWER`、`LINE_MANAGER`、`ATTENDANCE_SPECIALIST`
- `GET /v1/reporting/exports?page=1&page_size=20` → `200`，job 1 与 job 2 均为 `COMPLETED`，各自 `downloadCount=1/5`

## 2. 并发下载测试（job 2）

起始基线（MySQL）：

```
id=2  status=COMPLETED  download_count=1  max_downloads=5
audit_events reporting.export.downloaded 合计 2
```

使用部署返回的真实签名 URL
`GET /v1/reporting/exports/2/download?expires=1796828718&signature=...`
在同一已认证浏览器会话中 **并发 8 次**，全部 `200 OK`、`text/csv`：

| # | HTTP | request_id |
|---|---|---|
| 0 | 200 | 01M9B30DPTECS9J40WMNK3P74Q |
| 1 | 200 | 01M9B30DPT3D2M1YB4AX39WMMF |
| 2 | 200 | 01M9B30DPV5TFBPBPV0Q7YE39H |
| 3 | 200 | 01M9B30E0T4KGP1Q2VKKDQ3WB3 |
| 4 | 200 | 01M9B30E0SKKMYGS4NNV0JBZX6 |
| 5 | 200 | 01M9B30E0SW63EGYJBRD2AC7KM |
| 6 | 200 | 01M9B30E8FBYWXN02SXSZN4Z81 |
| 7 | 200 | 01M9B30E85BFW35PXX4XVJZDSG |

并发后数据库：

```
download_count=4   max_downloads=5
audit_events(action=reporting.export.downloaded, aggregate_id=2) = 9（基线 1 + 新增 8）
export_jobs.audit_trail_json 长度 = 8（基线 1 + 新增 7）
```

**结论：**

- 起始 1/5 时仍允许 8 次并发全部成功，**超过 `maxDownloads=5` 上限**；顺序请求随后只剩 1 次成功、其余 409，证明上限逻辑本身只在串行下生效。
- 计数从 1 只增加到 4（少记 5 次）：`ExportService::download()` 的读取-判断-递增没有行锁/事务，存在**丢失更新**。
- 审计表新增 8 条而 `audit_trail_json` 仅新增 7 条：**审计轨迹同样存在并发覆盖丢失**。
- 最终顺序测试后 `download_count=5`、`audit_events=10`、`audit_trail_json=9`。

**缺陷定级：P1（并发下载上限失效 / 计数与审计不一致）。状态：FAIL（真实部署已复现）。**

## 3. 后端错误 toast 验证

原实现问题：

- 导出下载是裸 `<a href>` 导航，409 直接变成整页错误响应，不经过 axios，也不会显示 toast。
- `useApiFeedback` 注释明确声明不调用 `ElMessage.error`，仅页面内联渲染。

修复：

- 新增 `frontend/src/api/errorToast.ts`：统一 toast 通道，1.2s 内相同文案去重。
- `translateHttpError` 在抛出前发送 toast（登录 401 交由登录页处理，避免双重提示）。
- 导出下载改为 axios blob 请求（`resourceGetBlob`），错误进入同一通道，成功仍触发浏览器下载。

真实端到端验证（Playwright，job 6，0/5 起始）：

| 点击 | HTTP | toast |
|---|---|---|
| 1 | 200 | 无 |
| 2 | 200 | 无 |
| 3 | 200 | 无 |
| 4 | 200 | 无 |
| 5 | 200 | 无 |
| 6 | 409 | 「数据状态已发生变化，请刷新后重试。」 |

页面 URL 保持 `/reports?report=CONTRACT_EXPIRY`，不再整页跳转到下载地址。

**结论：后端错误前端 toast 提示：PASS（导出下载 409 已真实验证）。** 其他页面错误仍同时保留页面内联提示，属于补充而非替代。

## 4. 质量门禁

- `npx vue-tsc --noEmit`：通过
- `npx vitest run`：147 文件，1254/1255 通过；唯一失败为旧断言要求 `<a href>`，已更新为按钮断言后 `ReportingWorkspace.spec.ts` + `errorToast.spec.ts` 25/25 通过
- 定向 ESLint：通过

## 5. 并发缺陷修复与复测（2026-12-08 23:25）

### 修复

`ExportService::download()` 原实现为「读 → 判断 → PHP 侧递增 → save」，并发下互相覆盖。改为：

```php
$claimed = DB::transaction(function () use ($job, $principal): int {
    $locked = ExportJob::query()->whereKey($job->id)->lockForUpdate()->firstOrFail();
    if ((int) $locked->download_count >= (int) $locked->max_downloads) {
        throw new ConflictException(..., ['reason' => 'EXPORT_DOWNLOAD_LIMIT_REACHED']);
    }
    $next = (int) $locked->download_count + 1;
    // 轨迹追加与计数在同一事务内完成，避免读改写覆盖
    $locked->forceFill(['download_count' => $next, 'audit_trail_json' => $trail])->save();
    $this->audit->record(... 'download_count' => $next ...);
    return $next;
});
```

文件校验和（主机与容器一致）：`60bf801cd697eebe6db98074fe6c091389ff6a13a33ec9a9d06db1902fbfd373`

### 回归测试

新增 `test_download_cap_holds_after_repeated_sequential_downloads`：

- 连续下载 `max_downloads` 次全部 200；
- 第 `max+1` 次 409 `EXPORT_DOWNLOAD_LIMIT_REACHED`；
- `download_count == max`；
- `audit_trail_json` 中 `reporting.export.downloaded` 条目数 `== max`。

结果：`OK (1 test, 12 assertions)`；`tests/Feature/Reporting` 全量 `82 tests, 1090 assertions` 全绿。

### 真实部署复测（job 7，起始 0/5）

重建 `php-app` 镜像并重启后，同一已认证会话对真实签名 URL 并发 8 次：

| # | HTTP | request_id |
|---|---|---|
| 0 | 200 | 01M9B40V66V9REB4H5MVEBAB8J |
| 1 | 200 | 01M9B40V68JXRMG3PPYBWANM11 |
| 2 | 200 | 01M9B40V8ASRETVDH78J9M66SD |
| 3 | 200 | 01M9B40VKV8CPJMWCWEG3VRPWM |
| 4 | 200 | 01M9B40VMQ99PJC9X0NDC37HSS |
| 5 | **409** | 01M9B40VND6ETBWZQ1YJ7FPAZC |
| 6 | **409** | 01M9B40VRW73CDQCVGAFPJDV98 |
| 7 | **409** | 01M9B40VT11YS1YSWP4VV3AHAW |

数据库核对：

```
download_count = 5   max_downloads = 5
audit_events(reporting.export.downloaded, aggregate_id=7) = 5
export_jobs.audit_trail_json 长度 = 9（4 条生命周期 + 5 条下载）
```

**结论：** 并发上限、计数与审计三者一致，泄漏的下载名额由 5 个降为 0。原 P1 缺陷状态由 **FAIL → PASS（已修复并真实复测）**。

## 6. toast 覆盖补全：4 处绕过统一通道的路径

初查发现以下路径自行构造 `ApiError`、不经过 `translateHttpError`，因此不会弹 toast：

| 文件 | 原问题 |
|---|---|
| `modules/time/attendance/api.ts` | 裸 `fetch` 下载考勤明细 CSV，`!response.ok` 时手抛 `ApiError` |
| `modules/people/employees/detailApi.ts` | 独立 `axios.create` 归档员工，手写错误映射 |
| `modules/people/departments/api.ts` | 独立 `axios.create` 移除部门成员，手写错误映射 |
| `modules/people/employees/components/EmployeeFileList.vue` | multipart 上传用独立 `axios.create`，`uploadFailure()` 手写映射 |

改造后：

- 三处 axios 路径统一改为 `translateHttpError(error)`，网络错误与 HTTP 错误都走全局 toast。
- 考勤 `fetch` 路径构造 `ApiError` 后显式 `emitErrorToast(errorCopy(failure))` 再抛出。
- 保留原抛错类型/字段语义，页面内联提示继续作为补充。

全仓复查结果：

```
rg "await fetch\(" frontend/src        → 仅 1 处（已改造）
rg "axios\.create" frontend/src         → 2 处共享客户端（已接入）+ 3 处业务路径（已改造）
```

验证：

- `npx vue-tsc --noEmit`：通过
- 定向 ESLint（9 个改动文件）：通过（清理了 4 个失效 import）
- 单测 `errorToast.spec.ts` + `apiErrorFeedback.spec.ts` + `ReportingWorkspace.spec.ts`：**53/53 通过**
- 重建 nginx 后真实复测（job 8）：1–5 次 200，第 6 次 409 且 toast「数据状态已发生变化，请刷新后重试。」，URL 保持 `/reports?report=CONTRACT_EXPIRY`

## 7. 其他状态码 toast 真实回归（2026-12-08 23:30）

### 404（真实端到端，PASS）

- 管理员上下文导航到 `/hr/employees/999998`
- 网络：`GET /v1/employees/999998 → 404 Not Found`
- toast 采样（每 300ms，共 10 次，前 6 次均捕获到）：

```
未找到该记录，可能已被撤回、移出你的数据范围，或链接有误。
```

- 同时页面渲染 ErrorState「员工不存在或不在你的数据范围内」，两者并存，符合“toast 为统一通道、页面内联为补充”。
- 该方法走 `resourceGet → translateHttpError`，与导出下载同一条通道。

### 403（部分覆盖）

| 场景 | 结果 |
|---|---|
| MANAGED 角色访问 `/system/users` | 路由守卫在前端直接跳转 `/forbidden?reason=PAGE_NOT_GRANTED`，**未发出后端请求**，因此不产生后端 toast。属前端页面级拦截，不属于“后端报错”范畴。 |
| MANAGED 角色请求 `/v1/users`、`/v1/roles`、`/v1/payroll/runs`、`/v1/access-review` | 后端均返回真实 `403 FORBIDDEN` |
| 越权读取员工 1001 | 后端按设计返回 `404`（不泄露记录存在性），而非 403 |

结论：403 的后端分支已确认存在，但没有找到“已授权页面内的按钮触发后端 403”的 UI 路径，因此 **403 toast 的真实端到端仍为 UNVERIFIED**。

### 422（部分覆盖）

- 经真实会话提交 `fields: ["totally_not_a_field"]`：`POST /v1/reporting/exports → 422`
  `{"code":"VALIDATION_FAILED","data":{"fields":{...}},"reason":"EXPORT_FIELD_NOT_ALLOWED"}`
- 但界面只提供白名单字段复选框，无法从 UI 构造该 422；裸 `fetch` 也不经过 axios 拦截器。
- 因此 422 的后端响应已确认，**422 toast 的真实 UI 端到端仍为 UNVERIFIED**。

### 汇总

| 状态码 | 后端真实可达 | UI 触发路径 | toast 端到端 |
|---|---|---|---|
| 409 | 是 | 导出下载超限 | **PASS** |
| 404 | 是 | 员工详情不存在 | **PASS** |
| 403 | 是 | 无（守卫前置拦截） | UNVERIFIED |
| 422 | 是 | 无（表单只允许合法值） | UNVERIFIED |
| 401 | 是 | 需破坏会话，未执行 | UNVERIFIED |
| 500 | 未构造 | — | UNVERIFIED |

## 8. 403 取得 UI 级真实证据（2026-12-08 23:33）

### 场景

以 MANAGED（`demo.manager`，仅 `LINE_MANAGER`）登录，打开其**有权限**的报表页
`/reports?report=WORKFORCE_HEADCOUNT`（该报表带 `ORG` 类型筛选），
展开组织筛选器 `[data-testid="report-filter-org_unit_id"]`，触发懒加载。

### 证据

```
GET /v1/departments?as_of=2026-12-08  →  403 Forbidden
```

toast（每 250ms 采样 12 次，前 11 次均捕获）：

```
你没有执行此操作的权限。如确需访问，请提交授权申请。
```

选择器内部同时显示页内提示：

```
搜索并选择部门
没有读取组织结构的权限   重试
```

### 结论

这是**已授权页面内的真实后端 403**（不是路由守卫拦截），toast 与页内提示并存，
证明 `translateHttpError` 通道对 403 同样生效。**403 toast：PASS（UI 端到端）。**

### 补充：为什么此前找不到 403 路径

访问 `/system/users` 时，前端路由守卫在页面加载前即判断 `PAGE_NOT_GRANTED`
并跳转 `/forbidden`，**不发出后端请求**，因此不会产生后端 toast。
只有“页面本身可进入、但页面内某个子资源被后端拒绝”才会走 toast 通道。

## 9. 422 仍无 UI 路径（UNVERIFIED，已穷举）

| 尝试路径 | 结果 |
|---|---|
| 导出表单取消全部字段后提交 | 前端 `submit()` 直接 `return` 并显示「请至少选择一个可导出字段。」，**不发请求** |
| 部门成员移除：非法日期 + 过短原因 | 「确定移除」按钮被前端校验**禁用**（`is-disabled`），无法提交 |
| 部门成员移除（裸 fetch 复现） | 后端确实返回 422，含 `effective_from`、`reason` 两条字段错误 |

结论：422 后端分支真实存在且有字段级错误结构，但当前 UI 的写操作普遍做前置校验，
**未能构造出“前端放行、后端拒绝”的真实 422**。保持 **UNVERIFIED**，不记为缺陷。

### 更新后的状态码矩阵

| 状态码 | 后端真实可达 | UI 触发路径 | toast 端到端 |
|---|---|---|---|
| 409 | 是 | 导出下载超限 | **PASS** |
| 404 | 是 | 员工详情不存在 | **PASS** |
| 403 | 是 | 报表页组织筛选器懒加载 | **PASS** |
| 422 | 是 | 无（前端前置校验拦截） | UNVERIFIED |
| 401 | 是 | 需破坏会话，未执行 | UNVERIFIED |
| 500 | 未构造 | — | UNVERIFIED |

## 10. 401 取得 UI 级真实证据（2026-12-08 23:36）

为避免破坏主测试会话，使用独立隔离上下文 `unauth-probe`：

1. 真实登录 `demo.admin`，进入 `/dashboard`；
2. 清除会话 Cookie（`hrms_session`），保留其余状态；
3. 导航到 `/reports?report=CONTRACT_EXPIRY&cb=401` 触发应用内请求。

### 证据

```
首个 /v1/ 请求 → 401 Unauthorized
```

toast（每 250ms 采样 10 次，前 5 次捕获）：

```
登录状态已失效，请重新登录后继续。
```

路由（自动跳转并保留回跳地址）：

```
http://localhost:5180/login?redirect=/reports?report=CONTRACT_EXPIRY%26cb=401
```

### 结论

- 401 **先弹 toast，再由 `session.handleApiError()` 触发 `expire()` 与登录页跳转**，两者顺序正确、不互相吞掉。
- 对比修复前：`translateHttpError` 完全不发 toast，用户只会被静默踢回登录页。
- 登录接口本身的 401 仍由登录页展示「账号或密码错误」，不发全局 toast（避免双重提示），这是有意设计。

**401 toast：PASS（UI 端到端）。**

## 11. 500：本轮未构造（UNVERIFIED）

未在真实部署中人为制造 5xx。代码层面 `translateHttpError` 对未匹配状态码统一落到 `INTERNAL`，
并通过同一 toast 通道提示「系统暂时无法完成该操作，请稍后重试并联系管理员。」，
但**没有真实 500 响应证据**，故保持 UNVERIFIED。

### 最终状态码矩阵

| 状态码 | 后端真实可达 | UI 触发路径 | toast 端到端 |
|---|---|---|---|
| 409 | 是 | 导出下载超限 | **PASS** |
| 404 | 是 | 员工详情不存在 | **PASS** |
| 403 | 是 | 报表页组织筛选器懒加载 | **PASS** |
| 401 | 是 | 清除会话后导航到受保护页 | **PASS** |
| 422 | 是 | 无（前端前置校验拦截） | UNVERIFIED |
| 500 | 未构造 | — | UNVERIFIED |
