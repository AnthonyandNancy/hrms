# BUG-0014 请假审批人解析：当前形态取证（2026-12-08）

## 1. 原缺陷

多个账号绑定同一 employment 时，审批人解析取最小 `user_id`，导致员工 2 的请假被派给申请人 admin 并自审批。

## 2. 代码层：旧缺陷已被「歧义即拒绝」替代

`CaseService::resolveAssignees()`：

```php
if ($type === 'MANAGER_OF_SUBJECT' && count($ids) > 1) {
    throw new ConflictException(
        'The manager approval line has multiple eligible accounts.',
        ['reason' => 'WORKFLOW_ASSIGNEE_AMBIGUOUS'],
    );
}
```

`IamAssigneeDirectory::managerUserIdsForSubject()` 另有自审批排除：

```php
if ($userId === $requesterUserId || ! $this->subjects->isEnabled($userId)) {
    continue;
}
```

并有回归测试明确断言「Multiple valid manager accounts must not be selected by id」
（`V27RoleAssigneeTest.php`）。即：**静默取最小 id 的自审批缺陷已不存在**。

## 3. 但出现新的可用性缺陷：请假流程完全无法提交

真实请求（管理员会话，代员工 2 申请年假）：

```
POST /v1/time/leave/requests/on-behalf
→ 409
{"code":"CONFLICT","message":"The manager approval line has multiple eligible accounts.",
 "data":{"reason":"WORKFLOW_ASSIGNEE_AMBIGUOUS"},
 "request_id":"01M9B5ZQGVPE1RPMWJDG1MXMHP"}
```

## 4. 根因：演示数据把 3 个账号绑到同一 employment

```
employment_user_links:
  employment 1 → user 1 (demo.admin),  2026-01-01 ~ 9999-12-31
  employment 1 → user 2 (demo.hr),     2026-01-01 ~ 9999-12-31
  employment 1 → user 3 (demo.manager),2026-01-01 ~ 9999-12-31
  employment 2 → user 4 (demo.employee)
```

`assignments`: employment 2 的主管是 assignment 1 → employment 1

`SeedPeopleDemoCommand::linkDemoUser()` 被调用四次：

```php
$this->linkDemoUser($manager, 'demo.manager', $clock);
$this->linkDemoUser($employee, 'demo.employee', $clock);
$this->linkDemoUser($manager, 'demo.hr', $clock);
$this->linkDemoUser($manager, 'demo.admin', $clock);
```

三个账号共用 `$manager` employment，形成 3 个候选审批人。

## 5. 定性

| 维度 | 结论 |
|---|---|
| 自审批（原 BUG-0014） | **已修复**（歧义拒绝 + 申请人排除） |
| 请假流程可用性 | **FAIL（P1）**：演示数据下 100% 无法提交请假 |
| 责任层 | 种子/演示数据（与 BUG-0017 同类） |

## 6. 未采用的修复方向与理由

「多候选时按最小 user_id 选取」被代码与测试明确禁止（会重新引入错误审批人风险），
因此不在本轮改动。演示数据应改为**每个 employment 至多一个登录账号**，
使主管审批链唯一。该改动需与 IAM 种子协同，属于跨模块数据修复，本轮先记录不擅自变更。

## 7. 修复（演示数据层）

`SeedPeopleDemoCommand` 原来把三个管理账号绑到同一个 manager employment：

```php
$this->linkDemoUser($manager, 'demo.manager', $clock);
$this->linkDemoUser($manager, 'demo.hr',      $clock);   // 同 employment
$this->linkDemoUser($manager, 'demo.admin',   $clock);   // 同 employment
```

改为**每个管理账号独立 employment**（DEMO-0005 / DEMO-0006），均汇报给同一主管：

```php
$hrPerson    = $this->person('DEMO-HR', '陈静');
$hr          = $this->employment($hrPerson, 'DEMO-0005', $clock);
$this->assignment($hr, $platform->id, (int) $managerAssignment->id, 'PRIMARY', true, $clock);

$adminPerson = $this->person('DEMO-ADMIN', '刘洋');
$admin       = $this->employment($adminPerson, 'DEMO-0006', $clock);
$this->assignment($admin, $platform->id, (int) $managerAssignment->id, 'PRIMARY', true, $clock);

$this->linkDemoUser($hr,    'demo.hr',    $clock);
$this->linkDemoUser($admin, 'demo.admin', $clock);
```

同时 `linkDemoUser()` 增加**历史绑定收敛**：同一 employment 上其他 DEMO_SEED 账号的
`valid_to` 置为 `2026-01-02`（不物理删除，保留审计），并用 `updateOrCreate` 保证幂等。

## 8. 复测

修复前：

```
POST /v1/time/leave/requests/on-behalf → 409 WORKFLOW_ASSIGNEE_AMBIGUOUS
```

重建 php-app、重跑 `people:seed-demo` 后，同一请求：

```
POST /v1/time/leave/requests/on-behalf → 409 NEGATIVE_LEAVE_BALANCE
{"data":{"reason":"NEGATIVE_LEAVE_BALANCE","available_minutes":-480}}
```

**审批人解析已通过**（不再报歧义），请求推进到了余额校验这一正确业务规则。

数据库校验：

```
有效 employment_user_links 中，每个 employment 至多 1 个账号（无重复行）
新绑定：1013 → demo.hr，1014 → demo.admin
```

## 9. 结论与边界

| 项 | 状态 |
|---|---|
| BUG-0014 自审批（静默取最小 id） | **已修复**（歧义拒绝 + 申请人排除） |
| 多账号导致的 `WORKFLOW_ASSIGNEE_AMBIGUOUS` 阻断 | **已修复**（演示数据每 employment 唯一账号） |
| 请假端到端提交闭环 | **UNVERIFIED**：员工 2 无假期余额（`NEGATIVE_LEAVE_BALANCE`），需先补余额数据才能验证审批派发给正确的人 |

未把“余额不足”记为缺陷——这是正确的业务校验。

## 10. 请假端到端闭环：演示数据缺口（2026-12-09 更新）

为让请假走到审批派发，尝试补齐假期余额，发现三处数据层事实：

### 10.1 余额投影为空

```
leave_ledger_entries: 12 行（全部为 E001–E012 的 GRANT 4800 分钟）
leave_balances:        0 行   ← 投影未生成
```

执行 `php artisan ledger:reconcile --rebuild` 后：

```
Rebuilt projections: 12
Differences: 0
leave_balances: 12 行（E001–E012 各 4800 分钟）
```

### 10.2 DEMO 账号不在演示数据覆盖范围内

| 数据 | 覆盖范围 |
|---|---|
| 假期开场（`stg_leave_openings` / ledger GRANT） | 仅 E001–E012 |
| `leave_accounts` | 仅 1001–1012 |
| DEMO 员工 | DEMO-0001…0004 **及新增 0005/0006，共 6 个，全部无账户、无余额** |

因此 `POST /v1/time/leave/requests/on-behalf`（员工 2）必然返回
`409 NEGATIVE_LEAVE_BALANCE (available_minutes: -480)`。

### 10.3 `demo:verify` 自身存在一个独立 FAIL

```
| organizations reconciles | FAIL | Differences: {"count":-1} |
```

`org_units` 实际 8 行，与 manifest 期望相差 -1。该失败**与本轮改动无关**
（本轮未修改组织种子），属既有演示数据不一致，单独记录。

## 11. 结论修订

| 项 | 状态 |
|---|---|
| BUG-0014 自审批 | **PASS（已修复）** |
| 多账号歧义阻断 | **PASS（已修复并真实复测）** |
| 请假端到端审批派发 | **BLOCKED（演示数据缺口）**：DEMO 账号无假期账户/账本，无法构造合法请假 |
| `organizations reconciles` | **FAIL（既有，非本轮引入）** |

补齐 DEMO 员工的假期开场需要走 staging 迁移管线（`stg_leave_openings`），
不属于本轮审计修复范围，如实记录为数据缺口而非产品缺陷。

## 12. 请假端到端仍 BLOCKED 的精确原因（2026-12-09 01:00）

此前只记录「DEMO 员工无假期账户」。本轮进一步实测，确认**双侧缺口**：

### 12.1 有余额的员工无法登录

```
leave_balances: employment 1001..1012 各有 4800 分钟
employment_user_links: 1001..1012 均无 user_id
```

即拥有余额的员工**没有任何登录账号**，既不能作为申请人也不能作为审批人。

### 12.2 有账号的员工没有余额

```
DEMO-0001..0006（含新增 0005/0006）→ 无 leave_accounts、无 leave_balances
```

### 12.3 有余额的员工主管链断头

以管理员代申请的方式绕开账号问题，直接为 employment 1001 提交：

```
POST /v1/time/leave/requests/on-behalf
→ 409
{"code":"CONFLICT","message":"Approval node has no eligible assignee.",
 "data":{"reason":"WORKFLOW_ASSIGNEE_UNRESOLVED"},
 "request_id":"01M9B9DH02H8VD3DSWWP71WENQ"}
```

`assignments` 中 employment 1001 的 `manager_assignment_id` 为 **NULL**，
主管链断头，无法解析审批人。

### 12.4 结论

| 主体类型 | 有余额 | 有账号 | 有主管 | 可否请假 |
|---|---|---|---|---|
| DEMO-0001…0006 | ✗ | ✓ | 部分 | ✗（无余额） |
| E001…E012 | ✓ | ✗ | ✗ | ✗（无账号、无主管） |

**请假端到端在本演示数据集内不可达**，属**BLOCKED（数据前置缺失）**，
不是产品缺陷。要闭环需同时补齐：假期账户、账号绑定、主管 assignment 三项。

已确认没有开通假期账户的 HTTP 写接口，补齐只能走迁移 staging 管线，超出本轮审计范围。
