# 后端注册、契约与入口审计

锁定提交：`f75f088e43251a6ac4fbe4cf64c8c599081c5391`。应用源码和生成物取自该提交；运行部分只读取已有的 `runtime-route-bindings.jsonl` 和 `runtime-routes.json`。未发送 HTTP 请求、执行 Artisan 业务指令、读取凭据、写入业务数据、切换配置或使用浏览器。

## 优先处理

1. **调动 API 缺少控制器方法（锁定源码已确认，部署调用未测）。** OpenAPI 第 15377 行与 `backend/routes/api.php:468` 均有 `POST /v1/employments/{employment_id}/transfer`；运行绑定第 105 行仍指向 `EmploymentController@transfer`。锁定提交的 `EmploymentController.php:25` 是无基类、无 trait 的 final 类，没有 `transfer` 方法。运行路由列表不能证明处理器可调用。请由业务负责人确认应实现还是退役该旧操作，同时更新路由、契约和登记；`POST /v1/lifecycle/transfers` 是独立入口，本次未认定其语义等价。
2. **招聘的 3 个 GET 有重复源码声明。** `backend/routes/api.php:1134–1142` 与 `:1210–1218` 重复声明 board、budget、reports，capability 不同；后段的 `recruitment.requisition.read` 与现有绑定一致。建议收敛为每个方法＋路径一个声明，并回归批准的权限契约。
3. **5 个复合权限 API 的生成目录只列主 capability。** 运行绑定的附加中间件是 AND，不是可选替代。前端静态条件有的显示同一附加权限，有的只显示页面或动作投影；未验证实际浏览器阻断。见 [逐项守卫复核](backend-runtime-capability-extra-guard-review.json)。
4. **平台功能开关和应用调度不是运行通过项。** 5 个开关都归 Platform 管理，449 条绑定中没有 `feature:`。ADR-0012 第 87–91 行明确说明未接到真实域路由，不据开关名判缺陷，也不推断员工自助可启用。Compose 声明 `schedule:work`，锁定 app/bootstrap/routes 未找到应用任务注册；宿主调度及实际执行未检查。

## 可确认分母

- OpenAPI **350 路径 / 449 操作**；绑定 **449 行**，展开 644 个方法，只折叠 195 个随 GET 同行的隐式 HEAD。精确对账 **449/449**，两向差集及重复键为 0。源码展开 452 条声明；有 **448/449** 条绑定能在锁定源码找到对应控制器方法。
- **411** 个 OpenAPI schema、**378** 个含参数的操作（837 条有效参数行）、**183** 个含请求体的操作；**2,854** 个响应 schema 根，**22,502** 条响应 schema 路径记录和 **8** 条响应头记录。整体字段目录 **34,933** 行，包含 PHP 输入观察和 DTO 定义，不是独立运行用例数。
- **38** 页（7 详情页）、**208** 页面动作、**49** 服务动作、**143** 服务 API、**17** 菜单、**124** UI 权限行。另有 **50** 个不同的静态 Artisan 命令名（含 `inspire`）、**2** 个队列 Job、**164** 个 Provider 绑定记录和 **487** 个服务/契约等静态表面。
- 本分项独立验证的是目录完整性，不是业务功能：HTTP、入参验证、响应验证各 **449/449 NOT_TESTED**，页面/动作、5 个开关实值或切换效果、50 个命令执行、2 个 Job 投递及调度运行同样未测。其他分项的独立实机结论不在此统计内。

## 证据入口

| 内容 | 文件 |
|---|---|
| 总结、证据哈希 | [审计总结](backend-runtime-audit-summary.json) · [复核记录](backend-runtime-static-verification.json) · [来源清单](backend-runtime-source-provenance.json) |
| 路由方法、路径、声明、运行绑定 | [逐行对账](backend-runtime-route-reconciliation.jsonl) · [分母及差集](backend-runtime-route-denominators.json) · [处理器缺口](backend-runtime-handler-resolution.json) |
| 入参、DTO、响应路径 | [操作入参](backend-runtime-operation-input-catalog.jsonl) · [字段与响应](backend-runtime-dto-field-input-catalog.jsonl) · [响应分母](backend-runtime-response-schema-denominators.json) |
| API、页面、动作、权限、开关 | [编译映射](backend-runtime-api-page-action-capability-map.jsonl) · [附加守卫](backend-runtime-capability-extra-guard-review.json) · [开关权属](backend-runtime-feature-control-map.json) |
| 命令、调度、Job、服务入口 | [入口目录](backend-runtime-entrypoints.jsonl) · [非 HTTP 摘要](backend-runtime-non-http-entrypoint-summary.json) · [静态调用行](backend-runtime-service-call-graph.jsonl) |

筛选 `api` 可在三份逐行目录中关联操作；字段目录按 `kind`、`field_path`、`response_status` 区分。静态条件分支是观察到的并集，动态参数转发留作边界，不据此断言授权、字段或业务行为。

复跑抽取需保留同目录的 `backend-runtime-extractor.py` 与 `backend-runtime-extract-php.php`，并从仓库根目录运行 Python 脚本。它读取锁定 Git 对象和现有路由证据，不启动应用，也不发起请求。复跑会重新生成目录；已交付版本的哈希以复核记录为准。
