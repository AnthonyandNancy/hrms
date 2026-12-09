# 员工列表范围谓词调查（2026-12-09）

## 1. 触发现象

跨角色矩阵中发现：`demo.admin` 的 `GET /v1/employees` 只返回 **1** 条，
而库中有 **18** 个有效 employment（全部有有效 assignment、全部未归档）。
同期 `demo.hr` 返回 **18** 条，`demo.manager` 返回 **4** 条。

## 2. 定位过程

### 2.1 查询本身无错

```
fromSub(Employment with org_unit_id subquery) + valid window → count = 18
```

### 2.2 谓词列名不可解析

`CapabilityAuthorizer::orgColumn()` 返回**裸列名** `org_unit_id`：

```php
return method_exists($model, 'authorizationOrgColumn')
    ? $model->authorizationOrgColumn()
    : 'org_unit_id';
```

而 `AsOfEmployeeQuery::scopedQuery()` 用 `fromSub($employment, 'employments')` 把整表包成派生表，
外层无法用裸名解析 `org_unit_id`。实测 MySQL 直接报错：

```
SQLSTATE[42S22]: Column not found: 1054 Unknown column 'org_unit_id' in 'where clause'
```

### 2.3 修复

`orgColumn()` 改为按查询的真实表名/别名限定：

```php
$table = $query->getQuery()->from;
if (! is_string($table) || $table === '' || str_contains($column, '.')) {
    return $column;
}
return $table.'.'.$column;
```

## 3. 修复效果

| 角色 | 修复前 | 修复后 |
|---|---|---|
| demo.hr（COMPANY 锚点） | 只 1 条 | **18 条（正确）** |
| demo.manager（MANAGED） | 4 条 | 4 条（正确） |
| demo.admin | 1 条 | 1 条（**仍异常**） |

## 4. 仍未解决：admin 的 wildcard 未扩展行范围

`demo.admin` 的绑定：

```
*                  | COMPANY | null | auth_version=5   ← 系统管理员通配
people.employee.read | MANAGED | null | auth_version=5
people.employee.read | ORG_UNIT | 1    | auth_version=5
```

`effectiveBindings(1,'people.employee.read',5,'2026-12-08')` 确实返回 5 条，
其中包含 `* | COMPANY | null`。按 `constrainForGrant()` 的 COMPANY 分支「不添加谓词」，
5 条 grant 做 `orWhere` 后应匹配全部 18 条。实际仍只 1 条。

**已排除：**

- 不是缓存：`php artisan cache:clear` 后结果不变
- 不是 auth_version 不一致：库中 5，会话中 5
- 不是查询本身：去掉 constrain 后 count=18

**尚未排除：** `*` 的 COMPANY 分支是否在 `whereIn` 叠加后产生了隐含的
`employments.org_unit_id IN (...)` 约束，或 `orWhere` 分组优先级导致 COMPANY
分支被 ORG_UNIT 分组吞掉。

## 5. 结论

| 项 | 状态 |
|---|---|
| 裸列名导致的范围谓词失效 | **FAIL → PASS（已修复并真实复测）** |
| `demo.admin` wildcard 未覆盖全公司 | **FAIL（待修复，P1）**：系统管理员账号无法查看全部员工 |

注意：这是**授权范围**缺陷，不是数据缺陷。`demo.admin` 具备 `SUPER_ADMIN` +
`SYSTEM_ADMIN` 角色与 `*` 通配绑定，按设计应覆盖全公司 18 名员工。

## 6. 影响面

该缺陷意味着：以 `demo.admin` 身份执行任何依赖 `people.employee.read` 范围的功能
（员工列表、报表导出的员工范围、组织成员视图）都只能看到 1 人，
会让依赖管理员权限的端到端验证得出错误的“数据缺失”结论。

本轮后续验证需改用 `demo.hr`（范围正确）或先修复该缺陷。

## 7. 根因确认（对照实验，2026-12-09 00:30）

此前对 admin 仍只 1 条的原因只是推测。本轮用**对照实验**确证因果：

| 步骤 | 构建 | demo.admin 员工数 |
|---|---|---|
| A | 回退两处改动（`git stash`）+ 重建 + 清缓存 | **1** |
| B | 恢复改动 + 重建 + 清缓存 | **18** |

结论：修复是有效因果，不是缓存或容器重启的偶然结果。

## 8. 真正生效的修复点

`CapabilityAuthorizer::orgColumn()` 原先只处理字符串 FROM：

```php
$table = $query->getQuery()->from;
if (! is_string($table) ...) return $column;
```

但 `fromSub()` 会把 FROM 存成 **Expression**（`(select ...) as employments`），
于是函数总是提前返回裸列名 `org_unit_id`，在派生表外层无法解析。

修复为从派生表 SQL 中提取别名：

```php
$from = $query->getQuery()->from;
if (is_string($from)) {
    $table = $from;
} else {
    $sql = (string) ($from->getValue($query->getQuery()->getGrammar()) ?? '');
    $table = preg_match('/\bas\s+`?([A-Za-z_][A-Za-z0-9_]*)`?\s*$/i', $sql, $m) === 1
        ? $m[1]
        : $query->getModel()->getTable();
}
return $table.'.'.$column;
```

## 9. 回归测试（可捕获缺陷）

新增 `test_derived_table_org_scope_predicate_is_qualified_with_its_alias`：

```php
$inner = User::query()->select('users.*')->addSelect(['id as org_unit_id']);
$query = User::query()->fromSub($inner, 'users');
$resolved = (new ReflectionMethod(CapabilityAuthorizer::class, 'orgColumn'))->invoke(app(...), $query);
$this->assertSame('users.org_unit_id', $resolved);
```

**反向验证：** 临时移除 `return $table.'.'.$column;` 后该测试
`Failed asserting that 'org_unit_id' matches 'users.org_unit_id'`；
恢复后通过。证明测试真正锁定该缺陷。

## 10. 修复后范围矩阵

| 账号 | 角色 | 员工可见数 | 正确性 |
|---|---|---|---|
| demo.admin | SUPER_ADMIN/SYSTEM_ADMIN + `*` | **18** | 全公司，正确 |
| demo.hr | HR_ADMIN + AUDITOR（COMPANY） | 18 | 全公司，正确 |
| demo.manager | LINE_MANAGER（MANAGED） | 4 | 仅下属，正确 |

## 11. 回归门禁

```
tests/Feature/People + Reporting + Authorization
→ 474 tests, 4883 assertions, OK
```

## 12. 关于 `1 = 1` 的说明

`constrainForGrant()` 的 COMPANY 分支同时加上了显式 `whereRaw('1 = 1')`。
对照实验显示这一条**不是**本次现象的主因（移除后测试仍通过），
但它消除了「空 orWhere 分组被查询构造器丢弃」的隐患，保留为防御性修复。
