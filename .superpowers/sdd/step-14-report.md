# V2.7 Step14 用户/账号管理 UI — 实施报告（PARTIAL）

- Branch：`v27-step14-users-ui`
- 基线：Step9A `c10ab4ebf10d0365f967305bfcd66fb5975a9672`
- 状态：**PARTIAL**，不是 Step14 完成/签收。此提交只交付有前端测试的局部 UI 与 route/menu helper，不声称 Step10 server 已集成。

## 本次可验证切片

- `SystemUsersPage` 对所选用户请求 `GET /users/{id}/role-bindings`，按已对齐 DTO 读取 `user/expected_version/catalog_version/current/history` 并交给 role drawer。
- `UserRoleDrawer` 以 binding instance 为编辑单位，显示相同 role 的不同 binding；稳定绑定保留 `binding_id`，新增不提交该字段。参数值通过 Department/Case/PayrollRun picker 操作，不接受手工 raw foreign key。保存只触发一次全量 `PUT /users/{id}/role-bindings`，携带 `expected_version`、`catalog_version`、完整 `bindings` 和 `reason`。前端阻止重复且有效期重叠的 role/scope 实例；失败时保留 draft。
- 当前登录 projection 没有经验证的 CompanyBusinessDate/business timezone source；已有 principal timezone 值不能证明是 company business timezone。故本版有效期明确以 **UTC instant** 展示/编辑，转换为 UTC ISO `Z` roundtrip，输入标签注明 UTC；不表示公司业务日历日期。公司业务时区显示语义 **BLOCKED**，待可靠 session/company-profile contract。
- `pageAccessGuard` 对业务页仅依赖 `canPage(pageCode)`；隐藏菜单不否决可访问页面深链，DISABLED 页面拒绝。独立 `navigationFromServer(menus)` adapter 加入测试；旧 canonical projection 菜单解析保持兼容。
- 原 SystemUsers 用户创建/员工可选绑定、状态、会话撤销、权限 summary、筛选、冲突/差异测试继续存在；原先角色逐写断言迁移成 atomic binding PUT 断言。

## TDD 与刚完成的验证

- 初始指定测试基线：Step9A 既有 system-users/navigation 用例 34/34 通过。
- RED：首轮新增 binding 单测中，尚无按 binding-instance 管理、详情 GET、原子 PUT 和 hidden-menu deep-link 语义；相关新增行为用例失败。
- 最新 UTC instant 修改后的完整 GREEN（新鲜执行）：
  - `pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/v27UserRoleBindings.spec.ts tests/unit/navigation.spec.ts tests/unit/v27ActionGate.spec.ts` — **4 files passed, 41/41 tests passed**, exit 0。
  - `pnpm --dir frontend run typecheck` — exit 0。
  - `pnpm --dir frontend run lint` — exit 0。
  - `git diff --check` — 最终提交前单独复核。
- 这些是前端 unit/mock-contract 证据，不等同 HTTP/server/browser integration。

## BLOCKED / NOT RUN / 未覆盖

1. **Backend route/OpenAPI/server integration：BLOCKED / NOT RUN。** Step10 仍未将 role-bindings endpoint 注册进本工作树；测试 mock 仅验证约定 path 与 request shape。真实 HTTP、DB 原子事务、真实响应 envelope、授权拒绝、冲突、审计以及 OpenAPI/route gates 均未执行。没有后端 PASS 声明；后端路由/API/OpenAPI/generated files 未改。
2. **会话导航接线：BLOCKED。** `navigationFromServer(menus)` adapter 有单测，但 session store/app shell 尚未消费此 adapter；现有 canonical projection/navigation 逻辑仍在使用，不能声称菜单完全由 server projection 驱动。
3. **ActionGate/IAM action manifest：BLOCKED。** `ActionGate` 的 `actionKey` 隐藏行为由独立单测验证；SystemUsers 的动作按钮仍有粗粒度 capability gating。disable/enable/reset-password/revoke-session/permissions-preview 动作 key 依赖 manifest owner/生成契约，不能自行更改 generated files 或声称 action-driven IAM complete。
4. **403 清理/失权跳转：BLOCKED / NOT RUN。** FORBIDDEN 后权限投影刷新、撤销当前页时跳转、敏感页面缓存/下载链接清理未实现。用户列表已有的 forbidden state 单测不证明此项。
5. **有效期公司业务日期：BLOCKED。** 本切片只传 UTC instant，不宣称 business timezone。等正式 CompanyBusinessDate/session projection contract 后再改业务时区显示和输入。
6. 权限预览新的按业务模块搜索/具体业务对象 server preview、编辑用户与专用启停/密码重置新流程、真实浏览器视觉 QA（含 brief 所列宽度）：**NOT RUN/NOT COVERED**。未采用猜测字段/端点。

## 提交文件范围

只 stage Step14 UI / unit tests / 本报告。排除 `.superpowers/sdd/step-14-brief.md` 输入 brief；绝不 touch backend route/OpenAPI/generated files。提交说明会标示 partial，避免暗示后端集成完成。
