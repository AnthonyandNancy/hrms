# BUG-0006 公告模板写控件泄漏：修复与复测（2026-12-08 23:56）

## 1. 复现

`demo.hr`（`HR_ADMIN` + `AUDITOR`）打开 `/notices?tab=templates`。

后端投影：

```
ui_business_permissions:
  platform.notice → operations: ["read"]

page_actions["notices"]:
  含 engagement.notice-templates.create   ← 由能力推导，允许
```

页面实际渲染出完整模板创建表单：

```
notice-template-code / notice-template-name / notice-template-body
notice-template-variables / notice-template-submit
```

即「能力允许 + UI grant 只读」两个维度不一致，写控件泄漏。

## 2. 根因（系统性，不止此一处）

`NoticeDetailDrawer.vue` 的表单确实包了 `ActionGate`：

```vue
<ActionGate page-code="notices" action-key="engagement.notice-templates.create">
```

但 `ActionGate` 内部只查 `session.canAction()` → `pageActions[page]`，
而 `page_actions` 由后端 `PermissionProjection` **仅按 capability 推导**，
不含 `ui_business_permissions`。因此 `ActionGate` 对这类不一致完全失效。

部门页（BUG-0006 上一轮）是同一根因的另一个表现。

## 3. 修复（单点，覆盖全部同类泄漏）

新增 page → UI 权限 key 映射：

```ts
// uiBusinessPermissionCatalog.ts
export const UI_PERMISSION_KEYS_BY_PAGE: Record<string, string[]>
```

`ActionGate` 改为**两个维度取交集**：

```ts
const capabilityOk = /* 原 canAction / can 判定 */

const keys = UI_PERMISSION_KEYS_BY_PAGE[pageCode]
if (keys === undefined || keys.length === 0) return true
// 仅在完全没有投影时回退（与 canPage() 既有约定一致）
if (session.uiBusinessPermissions.length === 0) return true
return keys.some((key) => session.uiCan(key, props.uiOperation))
```

新增 `uiOperation` prop（默认 `update`）。导出按钮显式声明 `ui-operation="export"`，
因为 `reporting.report` 的操作集是 `read`/`export`，没有 `update`。

不新增第二套权限评估器，符合 AGENTS.md 规则 20。

## 4. 回归测试

全量单测首轮出现 13 项失败，均为测试夹具**只设能力、无 UI 投影**导致，
暴露了改动的兼容性问题。加入「无投影时回退」后：

```
147 文件，1254 / 1255 通过
```

最后 1 项 `v27RoleAuthorizationDrawer.spec.ts` 失败是**正确的**：夹具只给了
`platform.system-roles: read`，却要点击「编辑授权」。按真实语义需要 `update`，
已把夹具改为 `['read','update']`，该文件 35 tests 全绿。

`vue-tsc --noEmit` 通过。

## 5. 实机复测（重建 nginx 后）

| 账号 | UI grant | 模板写控件 | 公告写控件 |
|---|---|---|---|
| `demo.hr` | `platform.notice: read` | **无（`[]`）** | **无（`[]`）** |
| `demo.admin` | 全部操作 | `notice-template-code`、`notice-template-submit` | `notice-create` |

## 6. 结论

- BUG-0006（公告页模板创建）：**FAIL → PASS（已修复并真实复测）**
- 修复位于 `ActionGate`，属**系统性修复**，同时覆盖部门页与其他使用该组件的页面
- 请假页未单独复测，但其模板层本就显式 `session.uiCan(...) && capability`，风险较低，
  仍标 **UNVERIFIED**（不以推断代替实测）
