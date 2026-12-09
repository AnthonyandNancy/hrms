# BUG-0006 UI 权限门控：反向审计与修复（2026-12-08 23:42）

## 1. 原缺陷

3 个页面（部门管理 / 请假 / 公告）未接入 UI 权限门控，未授权用户仍能看到写按钮。

## 2. 反向审计：源码层「已接入」但运行时仍泄漏

静态计数显示三个页面均已 import 门控组件：

| 文件 | 门控引用数 |
|---|---|
| `DepartmentWorkspacePage.vue` | 13 |
| `LeaveWorkspacePage.vue` | 3 |
| `NoticesPage.vue` | 25 |

但实机验证发现**部门成员面板仍泄漏写按钮**。以 `demo.hr`（`HR_ADMIN` + `AUDITOR`）登录
`/hr/departments?tab=members&dept=1`，可见按钮：

```
member-remove-7    （移除成员）
member-add-open    （调入成员）
```

此时后端该账号的真实授权：

```
role_ui_permissions:
  HR_ADMIN        people.department  →  read
  HR_SPECIALIST   people.department  →  read
  SUPER_ADMIN     people.department  →  create,delete,export,read,update

capabilities:
  demo.hr 含 org.unit.manage（能力维度允许）
```

两个维度不一致：**能力允许、UI grant 只读**。

## 3. 根因

`DepartmentWorkspacePage.vue`：

```ts
const canManage = computed(() => session.can('org.unit.manage'))
```

`canManage` 只看**能力**，为 true 就渲染写按钮，并把 `:can-manage` 传入
`DepartmentMembersPanel`，后者据此显示「移除」；「调入成员」虽有 `ActionGate`，
但其 `action-key` 与后端下发的 action key 不同名，实际未生效。

后端 `PermissionProjection` 的 `page_actions` 仅按 capability 推导，不含 UI grant，
因此 `ActionGate`（查 `pageActions`）无法拦截这类不一致。

## 4. 修复

```ts
// Page access, action execution and UI grants are independent decisions.
// A capability alone must not render a write control the operator's UI
// business grant does not include; otherwise a read-only operator sees
// controls the backend will reject.
const canManage = computed(
  () => session.can('org.unit.manage') && session.uiCan('people.department', 'update'),
)
```

符合 AGENTS.md 规则 20「页面访问、menu_visible、动作执行、对象范围、字段上限是独立决策」，
不新增第二套权限评估器，只把两个既有维度取交集。

## 5. 回归测试

`frontend/tests/unit/DepartmentWorkspace.spec.ts` 原有测试只断言顶层按钮
（`department-create` / `department-edit` 等），**遗漏成员面板**，因此该缺陷一直未被发现。
补充断言：

```ts
expect(wrapper.find('[data-testid="member-add-open"]').exists()).toBe(false)
```

结果：`DepartmentWorkspace.spec.ts` **11 tests 通过**；`vue-tsc --noEmit` 通过。

## 6. 实机复测（重建 nginx 后）

| 账号 | UI grant | 可见写按钮 |
|---|---|---|
| `demo.hr` | `people.department: read` | **无（`[]`）** |
| `demo.admin` | `people.department: create,delete,export,read,update` | `department-create`、`department-add-child`、`department-edit`、`member-remove-7`、`member-add-open` |

即：只读角色不再看到写操作，全权角色功能不受影响。

## 7. 结论

- BUG-0006（部门页面部分）：**FAIL → PASS（已修复并真实复测）**
- 请假页与公告页的同类检查：**本轮未复测，保持 UNVERIFIED**（不能由部门页结论外推）
- 遗留建议：`ActionGate` 的 `action-key` 与后端下发的 key 命名不一致，属潜在同类风险，
  建议后续统一，但本轮不改契约。
