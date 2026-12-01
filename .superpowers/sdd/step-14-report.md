# V2.7 Step14 用户/账号管理 UI — 实施报告（PARTIAL）

- Branch：`v27-step14-users-ui`
- 基线：Step9A `c10ab4ebf10d0365f967305bfcd66fb5975a9672`
- 状态：**PARTIAL**，不是 Step14 完成/签收。此提交只交付有前端测试的局部 UI 与 route/menu helper，不声称 Step10 server 已集成。

## 本次可验证切片

- `SystemUsersPage` 只选择并打开所选用户的 role drawer；GET 请求由 drawer 单一负责，按已对齐 DTO 读取 `user/expected_version/catalog_version/current/history`，避免父子重复请求。切换用户或关闭时，generation/user/open 检查忽略过期 response。
- `UserRoleDrawer` 以 binding instance 为编辑单位，显示相同 role 的不同 binding；稳定绑定保留 `binding_id`，新增不提交该字段。GET DTO 必须先全量通过严格 schema 校验（user identity、safe-integer versions、current/history 数组、binding/time/parameter 字段）再一次性安装可编辑状态；任何错误都清空/隐藏 authority rows、禁用添加和保存并显示 retry，避免 malformed GET 被解释成空绑定导致全量撤权。角色目录仅依据合法 capability rows 中的 `anchor_mode=BINDING` 建精确 `anchor_key`/`anchor_type` 参数；显式 `FIXED` 忽略，坏 DTO/mode/key/type/conflicting key fail closed，无参数/显式 FIXED 的合法角色仍可添加；不猜参数名。参数值通过 Department/Case/PayrollRun picker 操作，不接受手工 raw foreign key；picker 外部显示“类型（参数key）”标签，避免仅靠 aria-label/placeholder 无法区分同类型或跨类型参数。保存只触发一次全量 `PUT /users/{id}/role-bindings`，携带 `expected_version`、`catalog_version`、完整 `bindings` 和 `reason`。前端以排序后的 anchor type/id tuples 比较 scope，并使用 exact untouched instants + edited UTC minute 与半开 `[from,to)` 规则检查有效期；失败时保留 draft。加载失败后的 retry 自行生成请求 generation。
- 当前登录 projection 没有经验证的 CompanyBusinessDate/business timezone source；已有 principal timezone 值不能证明是 company business timezone。故本版有效期明确以 **UTC instant** 展示/编辑，输入标签注明 UTC；未变更绑定精确保留原始 ISO `Z` 瞬间（含秒/毫秒），用户改动分钟后严格按 UTC 字段解析再序列化 ISO `Z`。空截止值映射为 API `null`；错误 calendar 日期拒绝，重叠以 UTC epoch 毫秒判定；不表示公司业务日历日期。公司业务时区显示语义 **BLOCKED**，待可靠 session/company-profile contract。
- `pageAccessGuard` 对业务页仅依赖 `canPage(pageCode)`；隐藏菜单不否决可访问页面深链，DISABLED 页面拒绝。独立 `navigationFromServer(menus)` adapter 加入测试；旧 canonical projection 菜单解析保持兼容。
- 原 SystemUsers 用户创建/员工可选绑定、状态、会话撤销、权限 summary、筛选、冲突/差异测试继续存在；原先角色逐写断言迁移成 atomic binding PUT 断言。

## TDD 与刚完成的验证

- 初始指定测试基线：Step9A 既有 system-users/navigation 用例 34/34 通过。
- R4/R5 follow-up RED→GREEN：确认共享 `FormDrawer.confirmLoading` 必须只代表正在提交，不应被加载 GET/加载失败复用为 close lock；新增兼容默认false的 `confirmDisabled` 只禁用 footer 确认按钮。Step14 加载/失败使用该专用 prop，实际 PUT 提交仍通过 `confirmLoading` 禁止关闭。shared primitive 测试真实点击取消按钮，并断言 confirmDisabled 时 X/遮罩/Esc仍启用、confirmLoading 时 X/取消禁用且关闭无效；Step14 stub 明确分离两个 prop，加载/失败时可取消、失败可 retry，提交中锁定关闭。额外严格拒绝 user envelope 中额外键；focused malformed user envelope test 先 RED（未知user_id仍加载成功）后 GREEN。
- 4251a3d8 R3 follow-up RED→GREEN：binding row 严格验证必填 role_name/granted_by/reason/schema，参数 anchor_type 必须 JSON string 且仅允许精确枚举，拒绝多余 parameter fields；current/history 间及各自内部 binding_id 唯一。`catalog_version=0` 可正常添加并 PUT；GET 初始加载或失败时 FormDrawer footer confirmation disabled，但加载失败/进行中仍允许取消或关闭；实际提交期间仍由 `confirmLoading` 按共享 overlay 合约锁定关闭。新增 shared FormDrawer contract tests 覆盖 `confirmDisabled` 与 `confirmLoading` 两种独立语义。对应 DTO malformed、0 catalog 和 pending/failed footer tests 均先 RED 后 GREEN。
- RED：首轮新增 binding 单测中，尚无按 binding-instance 管理、详情 GET、原子 PUT 和 hidden-menu deep-link 语义；相关新增行为用例失败。
- RED→GREEN：A 空 current 添加 binding UI；B 未编辑瞬间的秒/毫秒保留与修改后UTC分钟序列化；C UTC calendar 无效日期拒绝、Honolulu 时区下 overlap 按 UTC 比较；D Drawer retry/user switch/close-reopen 旧GET不覆盖当前摘要/版本/rows；E role capability catalog 只使用 BINDING anchor_key/type、排除FIXED、同类型不同key有可辨识picker标签，未知/缺失 mode 与 malformed grants fail closed；另含空 valid_to→null、畸形 history timestamp fallback、精确 sub-minute interval、同分钟不相交窗口、相邻半开窗口及 anchor tuple comparator 测试。
- 上一轮 GET/label 修改后的首轮 4-suite matrix 曾失败 **12/61**；严格 DTO 校验暴露已有 mock envelope/rows 不符合 Step10 response shape（多余 user_id、缺 username/display_name、重复 binding_id），另有输入值错误地通过 wrapper.text 断言；该轮 typecheck pass、lint 因 factory 组件 test double suppression 行位置错误而 fail。已更新为合法 contract fixtures、通过 datetime input value 断言并修正 suppression 位置。
- R4/R5 final fresh verification：Windows/Git Bash 普通 `TZ=Pacific/Honolulu` 不会改变 Node 的系统时区（检测到 `Asia/Singapore`），因此 full matrix 用已验证的 Node preload（设置 `process.env.TZ` 并 assert `Intl.DateTimeFormat().resolvedOptions().timeZone === 'Pacific/Honolulu'`）；vitest runner 明确输出 `[timezone-preload] Pacific/Honolulu`。
  - `TZ=Pacific/Honolulu NODE_OPTIONS="--require=$(cygpath -w /tmp/step14-honolulu-tz.cjs)" pnpm --dir frontend exec vitest run tests/unit/systemUsersPage.spec.ts tests/unit/v27UserRoleBindings.spec.ts tests/unit/navigation.spec.ts tests/unit/v27ActionGate.spec.ts` — **4 files passed, 64/64 tests passed**, exit 0。
  - `pnpm --dir frontend exec vitest run tests/unit/sharedUiPrimitives.spec.ts tests/unit/v27IamPrimitives.spec.ts` — **2 files passed, 52/52 tests passed**, exit 0。
  - `pnpm --dir frontend run typecheck` — exit 0；`pnpm --dir frontend run lint` — exit 0。
  - `VITE_API_MODE=http pnpm --dir frontend run build` — exit 0（Vite 提示已有 large-chunk warning）。
  - `git diff --check` — exit 0（commit 前再确认）。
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
