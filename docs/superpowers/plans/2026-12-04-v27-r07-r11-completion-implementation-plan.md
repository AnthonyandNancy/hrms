# V2.7 R07 + R11 Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用真实证据关闭 V2.7 剩余两项：R07（四类真实写入口在同一 `roles` 行锁上的实际等待）与 R11（live `grants[].valid_to = null`），并统一“开放结束”的领域语义。

**Architecture:** R07 不扩生产权限，只给 run-scoped 隔离测试账号授予 `performance_schema` 三张表的最小 `SELECT`，并用 test-only 文件屏障 + `QueryExecuted` 监听器把真实生产事务停在持锁点，由父进程从 `data_lock_waits`/`data_locks`/`threads` 观察两侧真实锁。R11 新增 forward-only migration 把 `authority_bindings.valid_to` 改为 nullable，并一次性统一 planner、materializer、snapshot、cache、binding-grant、coverage、admin-guard 的 null 语义，避免只改 schema 引入空指针。

**Tech Stack:** Laravel/PHP 8.4、PHPUnit 12、MySQL 8.4/InnoDB、Docker Compose、Bash、OpenAPI 3.1。

**Approved by user:** 2026-12-04，用户批准“只要能完成 V2.7 的任何方案”，并明确要求从第一性原理评估二阶/三阶影响后落地。批准范围仅限本计划的 R07 观测授权与 R11 nullable 迁移；不改变生产授权语义，不接触持久库。

## Global Constraints

- 工作目录：`D:/code/ai/factoryHR`（main 工作树），分支 `main`，基线 `cf07cc368716788b072d9dc307c0c11c3bc0f1b1`。旧 worktree `D:/code/ai/factoryHR/.worktrees/v27-iam-remediation`（HEAD `efd4595e`）只作为只读参考，不得在其中提交或运行实验。不得改写已合并 migration，只能新增 forward-only migration。
- 只在隔离 runner `scripts/v27_mysql84_evidence.sh` 创建的 run-scoped MySQL/容器/网络中执行真实数据库验证；禁止连接 `factoryhr`、staging 或任何持久库。
- R07 观测授权只能授给 run-scoped 临时应用账号 `v27u_<run_id>@'%'`，只允许 `SELECT` 三张 Performance Schema 表；禁止 `PROCESS`、`SUPER`、`INNODB_TRX`、observer 服务或固定 sleep 替代。
- R07 的 HTTP 入口必须经真实 Laravel kernel 的注册路由，带真实 session cookie、CSRF、MFA challenge/step-up、capability 与 `expected_version`/`catalog_version`；禁止 `AllowAllAuthorizer`、`Request::create()` 直调 service、或绕过 middleware。
- IAM role-binding PUT 没有 `IdempotentCommand`，本计划不声称其 ledger idempotency；Workflow/Notice 必须经真实 `CommandRunner` 并保留 idempotency 断言。
- catalog 只能通过官方 `iam:sync-catalog` 发布；禁止从测试直接写 `iam_pages`/`capabilities`/`role_capabilities`。
- 不覆盖、不删除预先存在的 `SYSTEM_ADMIN` 或其他共享 role/authority 行；CLI 案例用 `GET_LOCK` 串行并在 `finally` 释放。
- 安全不变式：开放结束（`valid_to=null`）不等于扩权。授予开放结束绑定的 actor 必须自己持有**开放结束**且覆盖目标 anchor/field-profile 的授权；有界 actor 不得授予开放结束绑定。禁止为了测试通过而修改该规则。
- `authority_bindings.tenant_id`、`valid_to` 的 R07 fixture 写有限 UTC 值；R11 之后允许 NULL，但只允许经真实 HTTP/CommandRunner 产生。
- 所有新测试先写并观察 RED，再最小实现转 GREEN；失败原因必须是缺少行为，而非语法或环境错误。
- 每个 Task 结束运行该 Task 的命令并提交；提交信息遵循 `feat(v2.7): ...` / `fix(v2.7): ...`。
- 不运行 full `gate:all`、E01–E32、21-module matrix、full Playwright；这些保持 NOT RUN。
- 生产结论保持 **NO-GO**，直到本计划两项均 PASS 且另行完成生产 gate。

### Notice dataset constraint (R07)

`NoticeAccessPolicy::canManageAudience()` only honours a COMPANY `engagement.notice.manage` grant when the principal has an **effective employment snapshot** for the business date (`PeopleDirectory::employmentSnapshot()` returns non-null). A principal without employment falls through to org/self anchors and is denied with 403 before any role lock is attempted.

Therefore the Notice dataset must create real People fixtures, not just an authority row:

- Use `Tests\Support\PeopleScenario` (`person()`, `employment()`, `assignment()`, `userLink()`) to create one person, one employment, one org unit assignment and one `employment_user_links` row for the actor.
- Pass the resulting employment id to the worker payload as `actor_employment_id` so the Workflow/Notice principals carry it.
- Assert that the HTTP response is **201** before asserting lock-wait evidence; a 403 means the fixture is wrong, not that the lock is absent.

### CLI dataset constraint (R07)

`iam:bind-role` 的 `--role` 只接受 `RoleTemplateCatalog::find()` 中代码拥有的角色，因此 CLI 数据集**必须**使用 `SYSTEM_ADMIN`，不能改用伪角色。由此产生三条硬约束，执行时必须遵守：

- `SYSTEM_ADMIN` 是**共享目录角色**，不是每个 run 新建的临时角色。测试前必须断言该 role 与既有 `user_roles`/`authority_bindings` 没有冲突；若已有绑定，则 CLI 数据集 fail-closed，不得覆盖或删除既有数据。
- 命令内置时间盒：`SYSTEM_ADMIN` 最多 366 天，`SUPER_ADMIN` 最多 30 天，且 `valid_to` 永远是有界值。因此 CLI 案例**不能**用于 open-ended 断言，也不能断言 `valid_to=null`。
- 命令会在事务内 `Role::lockForUpdate()` 并调用 `AuthorizationSnapshot::replay()`，因此 CLI 案例的 writer-first 断言必须容忍 auth_version 递增，并断言 `source_type='CLI'` 的 authority 行与 `user_roles` 行的精确终态。

CLI 的 delete-first 期望不是稳定 reason code：命令只输出 `The role is missing, inactive, or expired.` 并以 `FAILURE` 退出。断言必须匹配该标准化文本或非零退出码，不得伪造 `ROLE_INACTIVE` reason。

## File Structure

| 文件 | 责任 |
|---|---|
| `backend/database/migrations/2026_12_04_000100_allow_null_authority_binding_valid_to.php` | 新增：`authority_bindings.valid_to` 改 nullable；down 先回填哨兵再收紧。 |
| `backend/app/Shared/Authorization/RoleAuthorityPlanner.php` | 删除 2038 哨兵；open-ended 规划行输出 `null`；null-aware 去重比较。 |
| `backend/app/Modules/IAM/Services/AuthorizationMaterializer.php` | null-aware row/binding signature。 |
| `backend/app/Shared/Authorization/AuthorizationSnapshot.php` | 快照重放保留 NULL；manual source key 以 `NULL` 表示开放结束。 |
| `backend/app/Shared/Authorization/BindingGrant.php` | `validTo` 改为 `?string`。 |
| `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php` | 缓存载荷与 `BindingGrant` 允许 NULL。 |
| `backend/app/Modules/IAM/Services/AnchorCoverageService.php` | 开放结束绑定视为无界有效。 |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | 覆盖判定正确区分无界/有界；签名允许 NULL。 |
| `backend/app/Modules/IAM/Models/AuthorityBinding.php` | PHPDoc 改为 nullable。 |
| `backend/database/factories/AuthorityBindingFactory.php` | 新增 `openEnded()` 状态。 |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | 新增真实 HTTP `valid_to=null` → preview `grants[].valid_to=null`。 |
| `backend/tests/Feature/IAM/V27IamSchemaTest.php` | 断言 nullable 与 migration down 行为。 |
| `backend/tests/Unit/Authorization/RoleAuthorityPlannerTest.php` | 新增：规划器 null 语义测试。 |
| `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php` | 覆盖判定 null 语义单元测试（新建）。 |
| `scripts/v27_mysql84_evidence.sh` | 新增 run-scoped observer grant、可见性自检与自测。 |
| `backend/tests/Support/MySql84/RoleLockBarrier.php` | 新增：test-only 文件屏障协议。 |
| `backend/tests/Support/MySql84/RealEntrypointClient.php` | 新增：真实登录/MFA/CSRF/kernel 请求客户端。 |
| `backend/tests/Support/MySql84/service_writer_worker.php` | 重写：四类真实入口 + 持锁屏障 + 结果协议。 |
| `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php` | 重写：observer 前置、两连接真实等待、逐入口终态与清理断言。 |
| `docs/superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md` | 追加 PA-5/PA-6 与 R07/R11 最终状态。 |
| `docs/implementation/v27/implementation-result.md`、`release-checklist.md` | 追加最终证据与生产 NO-GO 边界。 |

---

### Task 1: `authority_bindings.valid_to` forward-only nullable migration

**Files:**
- Create: `backend/database/migrations/2026_12_04_000100_allow_null_authority_binding_valid_to.php`
- Modify: `backend/tests/Feature/IAM/V27IamSchemaTest.php`

**Interfaces:**
- Consumes: 现有 `authority_bindings` schema（`valid_to` TIMESTAMP NOT NULL，索引 `authority_binding_lookup_idx`）。
- Produces: `authority_bindings.valid_to` 可为 NULL；`down()` 可回滚并把 NULL 回填为 `2038-01-19 03:14:06`。

- [ ] **Step 1: 写失败测试**

在 `backend/tests/Feature/IAM/V27IamSchemaTest.php` 末尾增加：

```php
    public function test_authority_bindings_allow_null_valid_to_and_down_restores_sentinel(): void
    {
        $user = User::factory()->create();
        $binding = AuthorityBinding::factory()->forPrincipal((int) $user->id)->create([
            'valid_to' => null,
        ]);

        $this->assertNull($binding->fresh()->valid_to);

        $migration = require database_path('migrations/2026_12_04_000100_allow_null_authority_binding_valid_to.php');
        $migration->down();

        $this->assertSame(
            '2038-01-19 03:14:06',
            (string) DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to'),
        );

        $migration->up();
        $this->assertNull(
            DB::table('authority_bindings')->where('id', (int) $binding->id)->update(['valid_to' => null]) === 1
                ? DB::table('authority_bindings')->where('id', (int) $binding->id)->value('valid_to')
                : 'update-failed',
        );
    }
```

- [ ] **Step 2: 运行并确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Feature/IAM/V27IamSchemaTest.php --filter test_authority_bindings_allow_null_valid_to_and_down_restores_sentinel
```

Expected: FAIL，`SQLSTATE[23000]` 或 `Column 'valid_to' cannot be null`。

- [ ] **Step 3: 写 migration**

```php
<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->timestamp('valid_to')->nullable()->change();
        });
    }

    public function down(): void
    {
        DB::table('authority_bindings')
            ->whereNull('valid_to')
            ->update(['valid_to' => '2038-01-19 03:14:06']);

        Schema::table('authority_bindings', function (Blueprint $table): void {
            $table->timestamp('valid_to')->nullable(false)->change();
        });
    }
};
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Feature/IAM/V27IamSchemaTest.php
```

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add backend/database/migrations/2026_12_04_000100_allow_null_authority_binding_valid_to.php backend/tests/Feature/IAM/V27IamSchemaTest.php
git commit -m "feat(v2.7): allow null authority binding valid_to"
```

---

### Task 2: Planner / Materializer / Snapshot null-safe

**Files:**
- Modify: `backend/app/Shared/Authorization/RoleAuthorityPlanner.php`
- Modify: `backend/app/Modules/IAM/Services/AuthorizationMaterializer.php`
- Modify: `backend/app/Shared/Authorization/AuthorizationSnapshot.php`
- Modify: `backend/app/Modules/IAM/Models/AuthorityBinding.php`
- Modify: `backend/database/factories/AuthorityBindingFactory.php`
- Create: `backend/tests/Unit/Authorization/RoleAuthorityPlannerTest.php`

**Interfaces:**
- Consumes: `RoleAuthorityPlanner::planForVersion(User $user, int $authVersion): array{rows: array<string, array<string,mixed>>, deduplicated_count: int}`。
- Produces: `rows[*]['valid_to']` 类型为 `string|null`；`AuthorizationMaterializer::rowSignature()` 与 `bindingSignature()` 接受 NULL；`AuthorityBinding::factory()->openEnded()`。

- [ ] **Step 1: 写失败测试**

新建该测试文件：命名空间为 Tests Unit Authorization，继承 Tests TestCase 并使用 RefreshDatabase；需 import Role、RoleCapability、User、UserRole、AnchorType、FieldProfile、RoleAuthorityPlanner、Str。文件头为 PHP open tag 加 declare(strict_types=1)。加入：

```php
    public function test_open_ended_user_role_plans_a_null_valid_to(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => 'PLANNER_OPEN_ENDED',
            'name' => 'Synthetic planner open ended',
            'status' => 'ACTIVE',
        ]);
        RoleCapability::query()->create([
            'role_code' => 'PLANNER_OPEN_ENDED',
            'capability_code' => 'people.employee.read',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_mode' => 'FIXED',
            'anchor_key' => '0',
            'field_profile' => FieldProfile::P1_INTERNAL->value,
        ]);
        UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => 'PLANNER_OPEN_ENDED',
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => null,
            'granted_by' => 1,
            'reason' => 'Synthetic planner open ended',
            'auth_version' => 1,
            'state' => 'ACTIVE',
            'row_version' => 1,
            'binding_key' => (string) Str::ulid(),
            'created_at' => now(),
        ]);

        $plan = app(RoleAuthorityPlanner::class)->planForVersion($user->fresh(), 1);

        $this->assertSame([null], array_values(array_unique(
            array_map(static fn (array $row): mixed => $row['valid_to'], $plan['rows']),
        )));
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Unit/Authorization/RoleAuthorityPlannerTest.php --filter test_open_ended_user_role_plans_a_null_valid_to
```

Expected: FAIL，实际值为 `2026-01-19 03:14:06` 或 `2038-01-19 03:14:06`。

- [ ] **Step 3: 修改 planner**

删除 `private const OPEN_ENDED_VALID_TO = '2038-01-19 03:14:06';`。

把 `validityWindow()` 替换为：

```php
    /**
     * @return array{from: CarbonImmutable, to: CarbonImmutable|null}|null
     */
    private function validityWindow(UserRole $userRole): ?array
    {
        $from = CarbonImmutable::parse((string) $userRole->valid_from);
        $to = $userRole->valid_to === null
            ? null
            : CarbonImmutable::parse((string) $userRole->valid_to);
        $role = $userRole->role;

        if ($role instanceof Role && $role->expires_at !== null) {
            $expiryDate = CarbonImmutable::parse((string) $role->expires_at)->utc()->toDateString();
            $expiry = CarbonImmutable::parse($expiryDate.' 00:00:00', 'UTC');

            if ($to === null || $expiry->lessThan($to)) {
                $to = $expiry;
            }
        }

        if ($to !== null && $to->lessThanOrEqualTo($from)) {
            return null;
        }

        return ['from' => $from, 'to' => $to];
    }
```

把去重比较替换为：

```php
                    $newValidTo = $row['valid_to'] === null
                        ? null
                        : CarbonImmutable::parse((string) $row['valid_to']);
                    $existingValidTo = $existing['valid_to'] === null
                        ? null
                        : CarbonImmutable::parse((string) $existing['valid_to']);
                    $newIsLater = $newValidTo === null || ($existingValidTo !== null && $newValidTo->greaterThan($existingValidTo));
                    $existingIsLater = $existingValidTo === null;

                    if ($newRank > $existingRank || ($newRank === $existingRank && $newIsLater && ! $existingIsLater)) {
                        $rows[$persistenceKey] = $row;
                    }
```

- [ ] **Step 4: 修改 materializer / snapshot / model / factory**

`AuthorizationMaterializer::rowSignature()` 中 `valid_to` 行改为：

```php
            $row['valid_to'] === null ? 'NULL' : CarbonImmutable::parse((string) $row['valid_to'])->format('Y-m-d H:i:s'),
```

`bindingSignature()` 中改为：

```php
            $binding->valid_to?->format('Y-m-d H:i:s') ?? 'NULL',
```

`AuthorizationSnapshot::insertRoleBindings()` 保持 `'valid_to' => $row['valid_to']` 不变（数组原样保留 NULL）。

`AuthorityBinding` 的 PHPDoc 改为：

```php
 * @property \Carbon\CarbonImmutable|null $valid_to
```

`AuthorityBindingFactory` 增加：

```php
    public function openEnded(): static
    {
        return $this->state(fn (): array => [
            'valid_to' => null,
        ]);
    }
```

- [ ] **Step 5: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Unit/Authorization/RoleAuthorityPlannerTest.php tests/Feature/IAM/V27IamMigrationTest.php
```

Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add backend/app/Shared/Authorization/RoleAuthorityPlanner.php backend/app/Modules/IAM/Services/AuthorizationMaterializer.php backend/app/Shared/Authorization/AuthorizationSnapshot.php backend/app/Modules/IAM/Models/AuthorityBinding.php backend/database/factories/AuthorityBindingFactory.php backend/tests/Unit/Authorization/RoleAuthorityPlannerTest.php
git commit -m "feat(v2.7): preserve null valid_to through authority materialization"
```

---

### Task 3: BindingGrant / repository / coverage / admin guard null semantics

**Files:**
- Modify: `backend/app/Shared/Authorization/BindingGrant.php`
- Modify: `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php`
- Modify: `backend/app/Modules/IAM/Services/AnchorCoverageService.php`
- Modify: `backend/app/Modules/IAM/Services/AdminProtectionGuard.php`
- Create: `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php`

**Interfaces:**
- Consumes: `BindingGrant::isEffectiveOn(string $businessDate): bool`。
- Produces: `BindingGrant::__construct(..., ?string $validTo, ...)`；`AdminProtectionGuard::holderCoversValidity(?CarbonImmutable, ?CarbonImmutable)` 对 NULL 持有者返回无界。

- [ ] **Step 1: 写失败测试**

新建 `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php`：

```php
<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\AnchorCoverageService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingGrant;
use App\Shared\Authorization\FieldProfile;
use Carbon\CarbonImmutable;
use ReflectionMethod;
use Tests\TestCase;

final class AdminProtectionCoverageTest extends TestCase
{
    /**
     * @param  array<string, mixed>  $attributes
     */
    private function binding(array $attributes): AuthorityBinding
    {
        return new AuthorityBinding(array_merge([
            'principal_id' => 1,
            'capability_code' => 'iam.role.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
            'purpose_code' => 'TEST',
            'source_type' => 'TEST',
            'source_binding_key' => '',
            'auth_version' => 1,
            'valid_from' => '2026-01-01 00:00:00',
            'created_at' => '2026-01-01 00:00:00',
        ], $attributes));
    }

    public function test_open_ended_grant_is_effective_on_any_later_date(): void
    {
        $grant = new BindingGrant(
            id: 1,
            principalId: 1,
            capabilityCode: 'iam.role.manage',
            anchorType: AnchorType::COMPANY,
            anchorId: null,
            fieldProfile: FieldProfile::P3_RESTRICTED,
            validFrom: '2026-01-01 00:00:00',
            validTo: null,
            authVersion: 1,
            purposeCode: 'TEST',
        );

        $this->assertTrue($grant->isEffectiveOn('2099-12-31'));
    }

    public function test_open_ended_target_is_covered_only_by_open_ended_holder(): void
    {
        $from = CarbonImmutable::parse('2026-01-01 00:00:00', 'UTC');
        $openEnded = $this->binding(['valid_to' => null]);
        $bounded = $this->binding(['valid_to' => '2027-01-01 00:00:00']);

        $guard = app(AdminProtectionGuard::class);
        $method = new ReflectionMethod($guard, 'holderCoversValidity');
        $method->setAccessible(true);

        $this->assertTrue($method->invoke($guard, $openEnded, $from, null));
        $this->assertFalse($method->invoke($guard, $bounded, $from, null));
        $this->assertTrue($method->invoke($guard, $openEnded, $from, CarbonImmutable::parse('2029-01-01 00:00:00', 'UTC')));
        $this->assertFalse($method->invoke($guard, $bounded, $from, CarbonImmutable::parse('2028-01-01 00:00:00', 'UTC')));

        $coverage = app(AnchorCoverageService::class);
        $this->assertTrue($coverage->covers($openEnded, AnchorType::COMPANY, null));
        $this->assertTrue($coverage->covers($bounded, AnchorType::COMPANY, null));
    }
}
```

- [ ] **Step 2: 运行确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Unit/Authorization/AdminProtectionCoverageTest.php
```

Expected: FAIL，`TypeError: BindingGrant::__construct(): Argument #8 ($validTo) must be of type string, null given`。

- [ ] **Step 3: 修改 `BindingGrant`**

```php
        public readonly ?string $validTo,
```

`isEffectiveOn()` 不变（`BindingValidity::isActiveOn` 已接受 `?string`）。

- [ ] **Step 4: 修改 repository 与 coverage**

`EloquentAuthorityBindingRepository` 中：

```php
            validTo: $row['valid_to'] === null ? null : (string) $row['valid_to'],
```

`AnchorCoverageService::bindingActive()` 中：

```php
        return BindingValidity::isActiveOn(
            $held->valid_from->format('Y-m-d H:i:s'),
            $held->valid_to?->format('Y-m-d H:i:s'),
            $this->clock->now()->utc()->toDateString(),
        );
```

- [ ] **Step 5: 修改 `AdminProtectionGuard`**

`holderCoversValidity()` 改为：

```php
    private function holderCoversValidity(
        AuthorityBinding $holder,
        ?CarbonImmutable $targetFrom,
        ?CarbonImmutable $targetTo,
    ): bool {
        if ($targetFrom === null && $targetTo === null) {
            return true;
        }

        if ($targetFrom === null || $targetTo === null) {
            // An open-ended target can only be covered by an open-ended holder;
            // otherwise granting it would extend the actor's own ceiling.
            return $holder->valid_to === null;
        }

        $holderFrom = CarbonImmutable::parse((string) $holder->valid_from);
        $holderTo = $holder->valid_to === null
            ? null
            : CarbonImmutable::parse((string) $holder->valid_to);

        return $targetFrom->greaterThanOrEqualTo($holderFrom)
            && ($holderTo === null || $targetTo->lessThanOrEqualTo($holderTo));
    }
```

同文件 `line 768` 附近的签名拼接改为：

```php
            $binding->valid_to?->format('Y-m-d H:i:s') ?? 'NULL',
```

- [ ] **Step 6: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Unit/Authorization/AdminProtectionCoverageTest.php tests/Feature/IAM/V27UserAdminApiTest.php tests/Feature/IAM/V27RoleAdminApiTest.php
```

Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add backend/app/Shared/Authorization/BindingGrant.php backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php backend/app/Modules/IAM/Services/AnchorCoverageService.php backend/app/Modules/IAM/Services/AdminProtectionGuard.php backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php
git commit -m "feat(v2.7): make binding coverage and grants null-aware"
```

---

### Task 4: Live HTTP open-ended grant → preview `valid_to: null`

**Files:**
- Modify: `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php`
- Modify: `backend/tests/Feature/IAM/PermissionPreviewApiTest.php`

**Interfaces:**
- Consumes: `PUT /v1/users/{id}/role-bindings`、`GET /v1/users/{id}/permissions-preview`。
- Produces: 真实 API 证明 `grants[].valid_to = null` 与 `roles[].valid_to = null`。

- [ ] **Step 1: 写失败测试**

在 `V27UserRoleBindingApiTest` 增加：

```php
    public function test_role_binding_http_open_end_produces_live_null_grant(): void
    {
        $this->artisan('iam:sync-capabilities')->assertSuccessful();
        [$actor] = $this->roleManager();

        // Open-ended delegation must not extend the actor's own ceiling.
        // Replace the finite fixture authority with an open-ended wildcard.
        AuthorityBinding::query()->where('principal_id', (int) $actor->id)->update(['valid_to' => null]);
        $this->enableMfa($actor);
        $auth = $this->loginAs($actor);
        $this->stepUp();
        $headers = ['X-CSRF-Token' => $auth['csrf']];
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->seedFixedBindingRole('USER_HTTP_OPEN_END', 'people.employee.read');

        $this->putJson('/v1/users/'.$target->id.'/role-bindings', [
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'bindings' => [[
                'role_code' => 'USER_HTTP_OPEN_END',
                'parameters' => [],
                'valid_from' => '2026-11-23',
                'valid_to' => null,
            ]],
            'reason' => 'Synthetic open ended HTTP replacement',
        ], $headers)->assertOk();

        $this->assertDatabaseHas('user_roles', [
            'user_id' => (int) $target->id,
            'role_code' => 'USER_HTTP_OPEN_END',
            'valid_to' => null,
        ]);

        $grant = AuthorityBinding::query()
            ->where('principal_id', (int) $target->id)
            ->where('capability_code', 'people.employee.read')
            ->where('auth_version', (int) $target->fresh()->auth_version)
            ->firstOrFail();

        $this->assertNull($grant->valid_to);

        $preview = $this->getJson('/v1/users/'.$target->id.'/permissions-preview', $headers)
            ->assertOk()
            ->json('data');

        // Guard against a false pass on an empty payload: the open-ended role
        // binding must actually materialize a ROLE authority row with NULL end.
        $this->assertCount(1, $preview['roles']);
        $this->assertSame('USER_HTTP_OPEN_END', $preview['roles'][0]['code']);
        $this->assertNull($preview['roles'][0]['valid_to']);

        $openEnded = collect($preview['grants'])
            ->firstWhere('capability', 'people.employee.read');
        $this->assertIsArray($openEnded, 'The open-ended role grant was not materialized.');
        $this->assertNull($openEnded['valid_to']);
        $this->assertSame('USER_HTTP_OPEN_END', $openEnded['source_role']);
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Feature/IAM/V27UserRoleBindingApiTest.php --filter test_role_binding_http_open_end_produces_live_null_grant
```

Expected: FAIL；`authority_bindings.valid_to` 为 `2038-01-19 03:14:06` 或插入失败。

- [ ] **Step 3: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/IAM/PermissionPreviewApiTest.php
```

Expected: PASS。若失败，检查 Task 2/3 是否遗漏 null 分支，不得修改断言。

- [ ] **Step 4: 提交**

```bash
git add backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php backend/tests/Feature/IAM/PermissionPreviewApiTest.php
git commit -m "test(v2.7): prove live open-ended grant reaches permission preview"
```

---

### Task 5: Runner grants minimal Performance Schema `SELECT` to run-scoped account

**Files:**
- Modify: `scripts/v27_mysql84_evidence.sh`

**Interfaces:**
- Consumes: `compose exec`、`MYSQL_ROOT_PASSWORD`、`MYSQL_USER`、`MYSQL_PASSWORD`、`DATABASE`。
- Produces: `grant_observer_permissions()`；证据文件 `observer-preflight.txt`；grant 失败时 fail-closed。

- [ ] **Step 1: 写自测断言（RED）**

在 `run_self_test()` 的 runner contract 检查块内加入：

```bash
  grep -Fq 'GRANT SELECT ON performance_schema.data_lock_waits TO' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh" \
    || fail_self_test "observer grant for data_lock_waits is missing"
  grep -Fq 'GRANT SELECT ON performance_schema.data_locks TO' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh" \
    || fail_self_test "observer grant for data_locks is missing"
  grep -Fq 'GRANT SELECT ON performance_schema.threads TO' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh" \
    || fail_self_test "observer grant for threads is missing"
  if grep -Fq 'GRANT PROCESS' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh"; then
    fail_self_test "observer grant must not include PROCESS"
  fi
  echo "PASS: observer grants are limited to three Performance Schema SELECTs"
```

- [ ] **Step 2: 运行确认 RED**

```bash
bash scripts/v27_mysql84_evidence.sh --self-test
```

Expected: FAIL，`observer grant for data_lock_waits is missing`。

- [ ] **Step 3: 实现 grant 函数**

在 `query_mysql_preflight()` 之后加入：

```bash
grant_observer_permissions() {
  local sql
  sql="GRANT SELECT ON performance_schema.data_lock_waits TO '${MYSQL_USER}'@'%';"
  sql+="GRANT SELECT ON performance_schema.data_locks TO '${MYSQL_USER}'@'%';"
  sql+="GRANT SELECT ON performance_schema.threads TO '${MYSQL_USER}'@'%';"

  if ! compose exec -T -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql \
      mysql --protocol=TCP -h 127.0.0.1 -uroot --batch --skip-column-names -e "$sql" >>"$LOG" 2>&1; then
    fail "Unable to grant run-scoped observer SELECT permissions"
    return 1
  fi

  if ! compose exec -T -e MYSQL_PWD="$MYSQL_PASSWORD" mysql \
      mysql --protocol=TCP -h 127.0.0.1 -u "$MYSQL_USER" --batch --skip-column-names "$DATABASE" \
      -e "SELECT COUNT(*) AS waits FROM performance_schema.data_lock_waits; SELECT COUNT(*) AS locks FROM performance_schema.data_locks; SELECT COUNT(*) AS threads FROM performance_schema.threads;" \
      >"${EVIDENCE_DIR}/observer-preflight.txt" 2>>"$LOG"; then
    fail "Run-scoped app account cannot read the Performance Schema observer tables"
    return 1
  fi

  if grep -Fq 'ERROR ' "${EVIDENCE_DIR}/observer-preflight.txt"; then
    fail "Observer preflight returned an error despite success exit"
    return 1
  fi

  pass "Run-scoped app account has SELECT on observer tables (no PROCESS)"
}
```

并在 `query_mysql_preflight || exit 1` 之后调用：

```bash
grant_observer_permissions || exit 1
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
bash -n scripts/v27_mysql84_evidence.sh
bash scripts/v27_mysql84_evidence.sh --self-test
```

Expected: PASS，含新断言。

- [ ] **Step 5: 提交**

```bash
git add scripts/v27_mysql84_evidence.sh
git commit -m "feat(v2.7): grant run-scoped performance schema observer select"
```

---

### Task 6: Test-only `RoleLockBarrier` filesystem protocol

**Files:**
- Create: `backend/tests/Support/MySql84/RoleLockBarrier.php`
- Modify: `backend/tests/Support/MySql84/MySql84ConnectionTest.php`

**Interfaces:**
- Produces:
  - `RoleLockBarrier::create(string $baseDir): string`
  - `RoleLockBarrier::announce(string $barrier, string $name, array $payload): void`
  - `RoleLockBarrier::waitFor(string $barrier, string $name, float $timeoutSeconds): array`
  - `RoleLockBarrier::release(string $barrier, string $name): void`
  - `RoleLockBarrier::released(string $barrier, string $name, float $timeoutSeconds): bool`
  - `RoleLockBarrier::destroy(string $barrier): void`

- [ ] **Step 1: 写失败测试**

在 `MySql84ConnectionTest` 增加：

```php
    public function test_role_lock_barrier_publishes_waits_and_releases(): void
    {
        $base = sys_get_temp_dir().'/v27-barrier-'.bin2hex(random_bytes(6));
        mkdir($base, 0700, true);
        $barrier = RoleLockBarrier::create($base);

        RoleLockBarrier::announce($barrier, 'ready', ['connection_id' => 42]);

        $this->assertSame(
            ['connection_id' => 42],
            RoleLockBarrier::waitFor($barrier, 'ready', 1.0),
        );

        RoleLockBarrier::release($barrier, 'release');
        $this->assertTrue(RoleLockBarrier::released($barrier, 'release', 1.0));

        RoleLockBarrier::destroy($barrier);
        $this->assertDirectoryDoesNotExist($barrier);
        @rmdir($base);
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84
```

Expected: FAIL，`Class "Tests\Support\MySql84\RoleLockBarrier" not found`。

- [ ] **Step 3: 实现协议**

```php
<?php

declare(strict_types=1);

namespace Tests\Support\MySql84;

use RuntimeException;

final class RoleLockBarrier
{
    public static function create(string $baseDir): string
    {
        $path = rtrim($baseDir, '/').'/barrier-'.bin2hex(random_bytes(8));

        if (! mkdir($path, 0700, true) && ! is_dir($path)) {
            throw new RuntimeException('Unable to create role lock barrier directory.');
        }

        return $path;
    }

    /** @param array<string, mixed> $payload */
    public static function announce(string $barrier, string $name, array $payload): void
    {
        $target = self::path($barrier, $name);
        $tmp = $target.'.'.bin2hex(random_bytes(4)).'.tmp';

        if (file_put_contents($tmp, json_encode($payload, JSON_THROW_ON_ERROR)) === false) {
            throw new RuntimeException('Unable to write role lock barrier message.');
        }

        if (! rename($tmp, $target)) {
            @unlink($tmp);
            throw new RuntimeException('Unable to publish role lock barrier message.');
        }
    }

    /** @return array<string, mixed> */
    public static function waitFor(string $barrier, string $name, float $timeoutSeconds): array
    {
        $path = self::path($barrier, $name);
        $deadline = microtime(true) + $timeoutSeconds;

        do {
            if (is_file($path)) {
                $decoded = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

                if (! is_array($decoded)) {
                    throw new RuntimeException('Role lock barrier message is not an object.');
                }

                return $decoded;
            }
            usleep(20000);
        } while (microtime(true) < $deadline);

        throw new RuntimeException('Timed out waiting for role lock barrier message: '.$name);
    }

    public static function release(string $barrier, string $name): void
    {
        self::announce($barrier, $name, ['released_at' => microtime(true)]);
    }

    public static function released(string $barrier, string $name, float $timeoutSeconds): bool
    {
        $path = self::path($barrier, $name);
        $deadline = microtime(true) + $timeoutSeconds;

        do {
            if (is_file($path)) {
                return true;
            }
            usleep(20000);
        } while (microtime(true) < $deadline);

        return false;
    }

    public static function destroy(string $barrier): void
    {
        $resolved = realpath($barrier);

        if ($resolved === false || ! is_dir($resolved)) {
            return;
        }

        $base = realpath(sys_get_temp_dir());
        if ($base === false || ! str_starts_with($resolved, $base.'/')) {
            throw new RuntimeException('Refusing to remove a barrier outside the temp directory.');
        }

        foreach (glob($resolved.'/*') ?: [] as $file) {
            if (is_file($file)) {
                unlink($file);
            }
        }

        rmdir($resolved);
    }

    private static function path(string $barrier, string $name): string
    {
        if (preg_match('/^[a-z][a-z0-9_.-]{0,63}$/', $name) !== 1) {
            throw new RuntimeException('Invalid role lock barrier message name.');
        }

        return $barrier.'/'.$name.'.json';
    }
}
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84
```

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add backend/tests/Support/MySql84/RoleLockBarrier.php backend/tests/Support/MySql84/MySql84ConnectionTest.php
git commit -m "feat(v2.7): add test-only role lock barrier protocol"
```

---

### Task 7: `RealEntrypointClient` with real login, MFA challenge, CSRF and kernel dispatch

**Files:**
- Create: `backend/tests/Support/MySql84/RealEntrypointClient.php`
- Modify: `backend/tests/Support/MySql84/MySql84ConnectionTest.php`

**Interfaces:**
- Consumes: `Illuminate\Contracts\Foundation\Application`、`Illuminate\Contracts\Http\Kernel`、`config('iam.session.cookie')`。
- Produces:
  - `new RealEntrypointClient(Application $app)`
  - `login(string $username, string $password): array{cookie:string, csrf:string}`
  - `stepUp(string $cookie, string $csrf): void`
  - `put(string $uri, array $payload, string $cookie, string $csrf): array{status:int, body:array<string,mixed>}`
  - `post(string $uri, array $payload, string $cookie, string $csrf): array{status:int, body:array<string,mixed>}`

真实登录行为必须复刻 `Tests\Support\AuthenticatesRequests::loginAs()`：先 `POST /v1/auth/login`；若返回 202 `MFA_REQUIRED`，用 `POST /v1/auth/mfa/challenge` 完成 challenge；TOTP code 由 `MfaFactor.secret_ciphertext` 解密后经 `TotpService` 生成。**不得**从 env 读取 code。

- [ ] **Step 1: 写失败测试**

在 `backend/tests/Support/MySql84/MySql84ConnectionTest.php` 增加。该基类继承 `PHPUnit\Framework\TestCase`，不提供 `$app`，所以测试改为断言“未认证请求必须被拒绝”这一可观察行为：

```php
    public function test_real_entrypoint_client_rejects_missing_session_before_dispatch(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('authenticated session');

        $client = new RealEntrypointClient(require __DIR__.'/../../../bootstrap/app.php');
        $client->put('/v1/users/1/role-bindings', [], '', '');
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84 --filter test_real_entrypoint_client_rejects_missing_session_before_dispatch
```

Expected: FAIL — `Class "Tests\Support\MySql84\RealEntrypointClient" not found`。

- [ ] **Step 3: 实现客户端**

```php
<?php

declare(strict_types=1);

namespace Tests\Support\MySql84;

use App\Modules\IAM\Models\MfaFactor;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\TotpService;
use App\Shared\Time\Clock;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;

final class RealEntrypointClient
{
    public function __construct(private readonly Application $app) {}

    /** @return array{cookie: string, csrf: string} */
    public function login(string $username, string $password): array
    {
        $response = $this->dispatch('POST', '/v1/auth/login', [
            'username' => $username,
            'password' => $password,
        ]);

        if ($response->getStatusCode() === 202) {
            $challenge = $this->body($response);
            $response = $this->dispatch('POST', '/v1/auth/mfa/challenge', [
                'challenge_id' => (string) ($challenge['data']['challenge_id'] ?? ''),
                'factor_type' => 'TOTP',
                'code' => $this->totpCodeForUsername($username),
            ]);
        }

        if ($response->getStatusCode() !== 200) {
            throw new RuntimeException('Real login failed with status '.$response->getStatusCode().'.');
        }

        $body = $this->body($response);
        $cookie = $this->cookieValue($response, (string) config('iam.session.cookie'));
        $csrf = (string) ($body['data']['csrf_token'] ?? '');

        if ($cookie === '' || $csrf === '') {
            throw new RuntimeException('Real login did not return a session cookie and CSRF token.');
        }

        return ['cookie' => $cookie, 'csrf' => $csrf];
    }

    public function stepUp(string $cookie, string $csrf): void
    {
        $response = $this->dispatch('POST', '/v1/auth/mfa/step-up', [
            'factor_type' => 'TOTP',
            'code' => $this->totpCodeForSession($cookie),
        ], $cookie, $csrf);

        if ($response->getStatusCode() !== 200) {
            throw new RuntimeException('Real MFA step-up failed with status '.$response->getStatusCode().'.');
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    public function put(string $uri, array $payload, string $cookie, string $csrf): array
    {
        return $this->send('PUT', $uri, $payload, $cookie, $csrf);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    public function post(string $uri, array $payload, string $cookie, string $csrf): array
    {
        return $this->send('POST', $uri, $payload, $cookie, $csrf);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    private function send(string $method, string $uri, array $payload, string $cookie, string $csrf): array
    {
        if ($cookie === '' || $csrf === '') {
            throw new RuntimeException('Real HTTP entrypoint requires an authenticated session and CSRF token.');
        }

        $response = $this->dispatch($method, $uri, $payload, $cookie, $csrf);
        $status = $response->getStatusCode();
        $body = $this->body($response);

        if ($status >= 400) {
            $reason = (string) ($body['reason'] ?? $body['data']['reason'] ?? '');
            throw new RuntimeException('Real HTTP entrypoint failed with status '.$status.' reason '.$reason.'.');
        }

        return ['status' => $status, 'body' => $body];
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function dispatch(string $method, string $uri, array $payload, string $cookie = '', string $csrf = ''): Response
    {
        $server = ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json'];
        $request = Request::create($uri, $method, [], [], [], $server, json_encode($payload, JSON_THROW_ON_ERROR));
        $request->headers->set('Accept', 'application/json');

        if ($cookie !== '') {
            $request->cookies->set((string) config('iam.session.cookie'), $cookie);
        }

        if ($csrf !== '') {
            $request->headers->set('X-CSRF-Token', $csrf);
        }

        return $this->app->make(HttpKernel::class)->handle($request);
    }

    /** @return array<string, mixed> */
    private function body(Response $response): array
    {
        $decoded = json_decode((string) $response->getContent(), true, 512, JSON_THROW_ON_ERROR);

        if (! is_array($decoded)) {
            throw new RuntimeException('Real HTTP entrypoint returned a non-object body.');
        }

        return $decoded;
    }

    private function cookieValue(Response $response, string $name): string
    {
        foreach ($response->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $name) {
                return (string) $cookie->getValue();
            }
        }

        return '';
    }

    private function totpCodeForUsername(string $username): string
    {
        $userId = (int) User::query()->where('username', $username)->value('id');

        return $this->totpCodeForUserId($userId);
    }

    private function totpCodeForSession(string $cookie): string
    {
        $session = Session::query()->where('token_hash', hash('sha256', $cookie))->first();

        if ($session === null) {
            throw new RuntimeException('Real session was not found for MFA step-up.');
        }

        return $this->totpCodeForUserId((int) $session->user_id);
    }

    private function totpCodeForUserId(int $userId): string
    {
        $factor = MfaFactor::query()
            ->where('user_id', $userId)
            ->whereNotNull('confirmed_at')
            ->whereNull('disabled_at')
            ->latest('id')
            ->first();

        if ($factor === null) {
            throw new RuntimeException('No confirmed MFA factor exists for the real HTTP user.');
        }

        $secret = Crypt::decryptString((string) $factor->secret_ciphertext);

        return $this->app->make(TotpService::class)->code(
            $secret,
            $this->app->make(Clock::class)->now()->getTimestamp(),
        );
    }
}
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84
../.tools/php/php.exe -l tests/Support/MySql84/RealEntrypointClient.php
```

Expected: PASS + `No syntax errors detected`。

- [ ] **Step 5: 提交**

```bash
git add backend/tests/Support/MySql84/RealEntrypointClient.php backend/tests/Support/MySql84/MySql84ConnectionTest.php
git commit -m "feat(v2.7): add real kernel entrypoint client with MFA challenge"
```

---

### Task 8: Fixture contract + worker with explicit handshake and failure propagation

**Files:**
- Modify: `backend/tests/Support/MySql84/service_writer_worker.php`（整文件替换）
- Modify/Create: `backend/tests/Support/MySql84/RoleLockBarrier.php`（Task 6 已创建则 Modify）
- Modify: `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php`（替换现有 `fixture()`、`startWorker()`、`finishWorker()`，不得新增同名方法）
- Test: `backend/tests/Support/MySql84/MySql84ConnectionTest.php`

**Interfaces:**
- Barrier 消息（固定名称，与 mode 无关）：
  - `writer.ready` → `{connection_id:int, action:string}`
  - `deleter.ready` → `{connection_id:int}`
  - `writer.locked` → `{connection_id:int, role_code:string, action:string}`（仅在该 worker 持有锁时出现；被阻塞的一方不会发出）
  - `deleter.locked` → `{connection_id:int, role_code:string}`（同上）
  - `release` → `{released_at:float}`
  - `writer.result` / `deleter.result` → `{ok:bool, result?:array, class?:string, error?:string, reason?:?string}`
- Worker payload（唯一契约，替换旧 `fixture()` 返回的 `user_id`）：

```json
{
  "role": "writer|deleter",
  "barrier": "/tmp/.../barrier-...",
  "action": "cli_bind|http_replace|workflow_create|notice_create|delete",
  "role_code": "MYSQL84_...",
  "marker": "MYSQL84_...",
  "actor_user_id": 12,
  "target_user_id": 34,
  "auth_version": 1,
  "expected_version": 1,
  "catalog_version": 7,
  "username": "synthetic...",
  "password": "Correct-Horse-9!",
  "business_date": "2026-12-04"
}
```

- [ ] **Step 1: 写失败测试（证明 barrier 校验，而非未知 action）**

```php
    public function test_service_writer_worker_requires_existing_barrier_directory(): void
    {
        $payload = tempnam(sys_get_temp_dir(), 'v27-worker-');
        file_put_contents($payload, json_encode([
            'role' => 'writer',
            'barrier' => '/tmp/does-not-exist-'.bin2hex(random_bytes(8)),
            'action' => 'cli_bind',
        ], JSON_THROW_ON_ERROR));

        $process = proc_open(
            [PHP_BINARY, __DIR__.'/service_writer_worker.php', $payload],
            [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $pipes,
        );
        $this->assertIsResource($process);
        $stderr = stream_get_contents($pipes[2]);
        $this->assertNotSame(0, proc_close($process));
        $this->assertStringContainsString('barrier', strtolower($stderr));
        @unlink($payload);
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84 --filter test_service_writer_worker_requires_existing_barrier_directory
```

Expected: FAIL — 旧 worker 对不存在的 barrier 无校验，`stderr` 不含 `barrier`。

- [ ] **Step 3: 重写 worker（整文件替换）**

```php
<?php

declare(strict_types=1);

use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\RoleAdminService;
use App\Modules\Workflow\Contracts\WorkflowPrincipal;
use App\Modules\Workflow\Services\WorkflowCommandService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\Support\MySql84\RoleLockBarrier;

require __DIR__.'/../../../vendor/autoload.php';

$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$payloadPath = $argv[1] ?? '';
$payload = is_file($payloadPath)
    ? json_decode((string) file_get_contents($payloadPath), true, 512, JSON_THROW_ON_ERROR)
    : [];

try {
    $barrier = (string) ($payload['barrier'] ?? '');
    $role = (string) ($payload['role'] ?? '');
    $action = (string) ($payload['action'] ?? '');
    $roleCode = (string) ($payload['role_code'] ?? '');

    if ($barrier === '' || ! is_dir($barrier) || ! is_writable($barrier)) {
        throw new RuntimeException('R07 worker requires an existing writable barrier directory.');
    }
    if (! in_array($role, ['writer', 'deleter'], true)) {
        throw new RuntimeException('R07 worker role must be writer or deleter.');
    }
    if (! in_array($action, ['cli_bind', 'http_replace', 'workflow_create', 'notice_create', 'delete'], true)) {
        throw new RuntimeException('Unknown R07 worker action.');
    }
    if ($role === 'deleter' && $action !== 'delete') {
        throw new RuntimeException('R07 deleter must use the delete action.');
    }
    if ($role === 'writer' && $action === 'delete') {
        throw new RuntimeException('R07 writer must use a production write action.');
    }

    $connectionId = (int) DB::connection()->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();
    RoleLockBarrier::announce($barrier, $role.'.ready', [
        'connection_id' => $connectionId,
        'action' => $action,
    ]);

    // Both roles hold the same `roles` row lock. The callback fires after the
    // locking SELECT/DELETE completes, which is exactly the point where the
    // transaction owns the row lock and must be held open for observation.
    $captured = false;
    DB::listen(function (QueryExecuted $query) use (&$captured, $barrier, $role, $roleCode, $action, $connectionId): void {
        if ($captured) {
            return;
        }

        $sql = strtolower((string) preg_replace('/\s+/', ' ', $query->sql));

        // Match the exact `roles` table, not `user_roles` or other names.
        if (! str_contains($sql, 'from `roles`')
            || ! str_contains($sql, 'for update')) {
            return;
        }

        $bindings = array_map(static fn (mixed $binding): string => (string) $binding, $query->bindings);

        if (! in_array($roleCode, $bindings, true)) {
            return;
        }

        $captured = true;
        RoleLockBarrier::announce($barrier, $role.'.locked', [
            'connection_id' => $connectionId,
            'role_code' => $roleCode,
            'action' => $action,
        ]);
        RoleLockBarrier::waitFor($barrier, 'release', 30.0);
    });

    $result = match ($action) {
        'cli_bind' => run_cli_bind($payload),
        'http_replace' => run_http_replace($app, $payload),
        'workflow_create' => run_workflow_create($app, $payload),
        'notice_create' => run_notice_create($app, $payload),
        'delete' => run_delete($app, $barrier, $payload),
    };

    RoleLockBarrier::announce($barrier, $role.'.result', ['ok' => true, 'result' => $result]);
    exit(0);
} catch (Throwable $exception) {
    $detail = [
        'ok' => false,
        'class' => $exception::class,
        'error' => $exception->getMessage(),
        'reason' => method_exists($exception, 'details') ? ($exception->details()['reason'] ?? null) : null,
    ];
    fwrite(STDERR, json_encode($detail, JSON_THROW_ON_ERROR)."\n");

    if (isset($barrier) && $barrier !== '' && is_dir($barrier) && isset($role) && in_array($role, ['writer', 'deleter'], true)) {
        RoleLockBarrier::announce($barrier, $role.'.result', $detail);
    }

    exit(1);
}

/** @param array<string, mixed> $payload */
function run_cli_bind(array $payload): array
{
    $status = Artisan::call('iam:bind-role', [
        '--user' => (int) $payload['target_user_id'],
        '--role' => (string) $payload['role_code'],
    ]);
    $output = trim(Artisan::output());

    if ($status !== 0) {
        throw new RuntimeException('CLI bind-role rejected the role: '.$output);
    }

    return ['status' => $status, 'output' => $output];
}

/** @param array<string, mixed> $payload */
function run_http_replace($app, array $payload): array
{
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);

    return $client->put('/v1/users/'.(int) $payload['target_user_id'].'/role-bindings', [
        'expected_version' => (int) $payload['expected_version'],
        'catalog_version' => (int) $payload['catalog_version'],
        'bindings' => [[
            'role_code' => (string) $payload['role_code'],
            'parameters' => [],
            'valid_from' => (string) $payload['business_date'],
            'valid_to' => null,
        ]],
        'reason' => 'Synthetic R07 real HTTP replacement',
    ], $auth['cookie'], $auth['csrf']);
}

/** @param array<string, mixed> $payload */
function run_workflow_create($app, array $payload): array
{
    // Use the registered HTTP route: it runs auth.session, the real
    // WorkflowPrincipalBridge and the capability middleware, then reaches
    // WorkflowCommandService::createTemplate through CommandRunner.
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);

    return $client->post('/v1/workflow/templates', [
        'code' => (string) $payload['marker'],
        'name' => 'Synthetic R07 workflow template',
        'version' => 1,
        'status' => 'PUBLISHED',
        'definition' => [
            'nodes' => [
                ['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
                [
                    'key' => 'approval',
                    'name' => 'Role approval',
                    'type' => 'APPROVAL',
                    'sequence' => 2,
                    'assignee_rule' => ['type' => 'ROLE', 'role_code' => (string) $payload['role_code']],
                    'required_count' => 1,
                ],
                ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 3],
            ],
            'effects' => [],
        ],
    ], $auth['cookie'], $auth['csrf']);
}

/** @param array<string, mixed> $payload */
function run_notice_create($app, array $payload): array
{
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);

    return $client->post('/v1/engagement/notices', [
        'title' => (string) $payload['marker'],
        'body' => 'Synthetic R07 notice role audience.',
        'audience' => 'ROLE',
        'roleCodes' => [(string) $payload['role_code']],
        'publishAt' => (string) $payload['business_date'].'T00:00:00Z',
        'business_date' => (string) $payload['business_date'],
        'approval_required' => true,
    ], $auth['cookie'], $auth['csrf']);
}

/** @param array<string, mixed> $payload */
function run_delete($app, string $barrier, array $payload): array
{
    // RoleAdminService::delete() opens its own transaction, takes the roles row
    // lock, and commits. The DB::listen callback holds that transaction open at
    // the lock point until the parent releases it, so no manual transaction or
    // second wait is added here.
    return $app->make(RoleAdminService::class)->delete((string) $payload['role_code']);
}
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84
../.tools/php/php.exe -l tests/Support/MySql84/service_writer_worker.php
../.tools/php/php.exe -l tests/Support/MySql84/RoleLockBarrier.php
```

Expected: PASS + 两个 `No syntax errors detected`。

- [ ] **Step 5: 提交**

```bash
git add backend/tests/Support/MySql84/service_writer_worker.php backend/tests/Support/MySql84/RoleLockBarrier.php backend/tests/Support/MySql84/MySql84ConnectionTest.php backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php
git commit -m "feat(v2.7): add R07 worker handshake fixture contract"
```

---

### Task 9: Observed two-connection wait for writer-first, four datasets

**Files:**
- Modify: `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php`
- Modify: `backend/tests/Support/MySql84/MySql84Environment.php`

**Interfaces:**
- Consumes: Task 8 payload contract；`RoleLockBarrier`。
- Produces:
  - `MySql84Environment::observerPdo(): PDO`
  - `createFixture(string $action, string $roleCode, string $marker): array`
  - `startWorker(array $payload): array{process:resource,payload:string,pipes:array}`
  - `requireObservedRoleLockWait(int $requesterId, int $blockerId, string $roleCode): array`

- [ ] **Step 1: 写失败测试（替换 writer-first 方法，并删除旧 `fixture()`/`startWorker()`/`finishWorker()`）**

```php
    #[DataProvider('writerKinds')]
    public function test_real_writer_first_then_real_role_delete_sees_reference_without_orphan(
        string $action,
        string $ownerTable,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();

        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = $label === 'cli' ? 'SYSTEM_ADMIN' : 'MYSQL84_WRITER_'.strtoupper($label).'_'.$suffix;
        $marker = 'MYSQL84_'.strtoupper($label).'_'.$suffix;
        $fixture = $this->createFixture($action, $roleCode, $marker);
        $barrier = RoleLockBarrier::create(sys_get_temp_dir());
        $writer = null;
        $deleter = null;

        try {
            $writer = $this->startWorker(['role' => 'writer', 'barrier' => $barrier, 'action' => $action, 'role_code' => $roleCode, 'marker' => $marker, ...$fixture]);
            $writerReady = RoleLockBarrier::waitFor($barrier, 'writer.ready', 30.0);
            $locked = RoleLockBarrier::waitFor($barrier, 'writer.locked', 30.0);

            $deleter = $this->startWorker(['role' => 'deleter', 'barrier' => $barrier, 'action' => 'delete', 'role_code' => $roleCode, 'marker' => $marker, ...$fixture]);
            // The deleter blocks inside `lockForUpdate()`, so it cannot emit
            // `deleter.locked` before the writer releases. Only its pre-entry
            // connection id is needed to prove the wait.
            $deleterReady = RoleLockBarrier::waitFor($barrier, 'deleter.ready', 30.0);

            $observed = $this->requireObservedRoleLockWait(
                (int) $deleterReady['connection_id'],
                (int) $writerReady['connection_id'],
                $roleCode,
            );

            $this->assertSame((int) $writerReady['connection_id'], (int) $locked['connection_id']);
            $this->assertSame($roleCode, (string) $observed['lock_data']);

            RoleLockBarrier::release($barrier, 'release');

            $writerResult = RoleLockBarrier::waitFor($barrier, 'writer.result', 30.0);
            $deleterResult = RoleLockBarrier::waitFor($barrier, 'deleter.result', 30.0);

            $this->assertTrue((bool) $writerResult['ok'], json_encode($writerResult, JSON_THROW_ON_ERROR));
            $this->assertFalse((bool) $deleterResult['ok'], json_encode($deleterResult, JSON_THROW_ON_ERROR));
            // RoleAdminService checks domain references BEFORE holders, so the
            // reason is determined by the reference kind written by the entry
            // point, not by whether the entry point is CLI or HTTP.
            $this->assertSame(
                in_array($action, ['workflow_create', 'notice_create'], true) ? 'ROLE_REFERENCED' : 'ROLE_IN_USE',
                $deleterResult['reason'] ?? null,
                json_encode($deleterResult, JSON_THROW_ON_ERROR),
            );

            $this->assertNotNull(DB::table('roles')->where('code', $roleCode)->first());
            $this->assertSame(1, $this->ownerReferenceCount($ownerTable, $roleCode, $marker));
            $this->assertNoOrphanReferences($action, $roleCode, $marker);
        } finally {
            RoleLockBarrier::release($barrier, 'release');
            $this->closeWorker($deleter);
            $this->closeWorker($writer);
            RoleLockBarrier::destroy($barrier);
            $this->cleanupFixture($action, $roleCode, $marker, $fixture);
        }
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
```

Expected: FAIL — `createFixture()`/`requireObservedRoleLockWait()`/`observerPdo()` 缺失。

- [ ] **Step 3: 实现 fixture、worker 管理、观察器、orphan 断言**

```php
    /** @return array{actor_user_id:int,target_user_id:int,auth_version:int,expected_version:int,catalog_version:int,username:string,password:string,business_date:string} */
    private function createFixture(string $action, string $roleCode, string $marker): array
    {
        $businessDate = app(Clock::class)->now()->utc()->toDateString();
        $actor = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $target = User::factory()->create(['auth_version' => 1, 'row_version' => 1]);
        $this->enableRoleAuthority($actor, $roleCode, $action, $businessDate);

        return [
            'actor_user_id' => (int) $actor->id,
            'target_user_id' => (int) $target->id,
            'auth_version' => 1,
            'expected_version' => 1,
            'catalog_version' => $this->publishedCatalogVersion(),
            'username' => (string) $actor->username,
            'password' => 'Correct-Horse-9!',
            'business_date' => $businessDate,
        ];
    }

    private function publishedCatalogVersion(): int
    {
        return (int) (IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version') ?? 0);
    }

    /** @param array<string, mixed> $payload */
    private function startWorker(array $payload): array
    {
        $file = tempnam(sys_get_temp_dir(), 'v27-r07-payload-');
        file_put_contents($file, json_encode($payload, JSON_THROW_ON_ERROR));

        $process = proc_open(
            [PHP_BINARY, __DIR__.'/../../Support/MySql84/service_writer_worker.php', $file],
            [0 => ['file', '/dev/null', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['pipe', 'w']],
            $pipes,
            base_path(),
        );

        if (! is_resource($process)) {
            throw new RuntimeException('Unable to start R07 worker.');
        }

        return ['process' => $process, 'payload' => $file, 'pipes' => $pipes];
    }

    /** @param array<string, mixed>|null $worker */
    private function closeWorker(?array $worker): void
    {
        if ($worker === null) {
            return;
        }

        foreach ($worker['pipes'] as $pipe) {
            if (is_resource($pipe)) {
                fclose($pipe);
            }
        }

        if (is_resource($worker['process'])) {
            proc_terminate($worker['process']);
            proc_close($worker['process']);
        }

        if (is_file((string) ($worker['payload'] ?? ''))) {
            unlink((string) $worker['payload']);
        }
    }

    /** @return array<string, mixed> */
    private function requireObservedRoleLockWait(int $requesterId, int $blockerId, string $roleCode): array
    {
        $pdo = MySql84Environment::observerPdo();
        $deadline = microtime(true) + 30.0;
        $sql = 'SELECT requester.PROCESSLIST_ID AS requester_connection_id, '
            .'blocker.PROCESSLIST_ID AS blocker_connection_id, '
            .'requested.OBJECT_SCHEMA AS requested_schema, requested.OBJECT_NAME AS requested_table, '
            .'requested.INDEX_NAME AS requested_index, requested.LOCK_TYPE AS requested_type, '
            .'requested.LOCK_STATUS AS requested_status, requested.LOCK_MODE AS requested_mode, '
            .'requested.LOCK_DATA AS lock_data, '
            .'blocking.OBJECT_SCHEMA AS blocking_schema, blocking.OBJECT_NAME AS blocking_table, '
            .'blocking.INDEX_NAME AS blocking_index, blocking.LOCK_TYPE AS blocking_type, '
            .'blocking.LOCK_STATUS AS blocking_status, blocking.LOCK_MODE AS blocking_mode '
            .'FROM performance_schema.data_lock_waits waits '
            .'JOIN performance_schema.data_locks requested ON requested.ENGINE = waits.ENGINE '
            .'AND requested.ENGINE_LOCK_ID = waits.REQUESTING_ENGINE_LOCK_ID '
            .'JOIN performance_schema.data_locks blocking ON blocking.ENGINE = waits.ENGINE '
            .'AND blocking.ENGINE_LOCK_ID = waits.BLOCKING_ENGINE_LOCK_ID '
            .'JOIN performance_schema.threads requester ON requester.THREAD_ID = requested.THREAD_ID '
            .'JOIN performance_schema.threads blocker ON blocker.THREAD_ID = blocking.THREAD_ID '
            .'WHERE waits.ENGINE = ? AND requester.PROCESSLIST_ID = ? AND blocker.PROCESSLIST_ID = ? '
            .'AND requested.OBJECT_SCHEMA = DATABASE() AND requested.OBJECT_NAME = ? '
            .'AND requested.INDEX_NAME = ? AND requested.LOCK_TYPE = ? AND requested.LOCK_DATA = ? '
            .'AND requested.LOCK_STATUS = ? AND blocking.OBJECT_SCHEMA = DATABASE() '
            .'AND blocking.OBJECT_NAME = ? AND blocking.INDEX_NAME = ? AND blocking.LOCK_TYPE = ? '
            .'AND blocking.LOCK_DATA = ? AND blocking.LOCK_STATUS = ? LIMIT 1';

        do {
            $statement = $pdo->prepare($sql);
            $statement->execute(['INNODB', $requesterId, $blockerId, 'roles', 'PRIMARY', 'RECORD', $roleCode, 'WAITING', 'roles', 'PRIMARY', 'RECORD', $roleCode, 'GRANTED']);
            $row = $statement->fetch();

            if (is_array($row)) {
                $this->assertStringContainsString('X', (string) $row['requested_mode']);
                $this->assertStringContainsString('X', (string) $row['blocking_mode']);

                return $row;
            }

            usleep(20000);
        } while (microtime(true) < $deadline);

        $this->fail('R07 did not observe a real roles PRIMARY RECORD lock wait between the worker connections.');
    }

    private function assertNoOrphanReferences(string $action, string $roleCode, string $marker): void
    {
        // A surviving role reference must point at the role it names. JSON
        // references cannot use a SQL foreign key, so assert the structural
        // invariant directly instead of a table-existence join.
        if (DB::table('user_roles')->where('role_code', $roleCode)->exists()) {
            $this->assertNotNull(DB::table('roles')->where('code', $roleCode)->first());
        }

        if ($action === 'workflow_create' && DB::table('workflow_templates')->where('code', $marker)->exists()) {
            $definition = (string) DB::table('workflow_templates')->where('code', $marker)->value('definition_json');
            $this->assertStringContainsString($roleCode, $definition);
            $this->assertNotNull(DB::table('roles')->where('code', $roleCode)->first());
        }

        if ($action === 'notice_create' && DB::table('notices')->where('title', $marker)->exists()) {
            $audience = (string) DB::table('notices')->where('title', $marker)->value('audience_json');
            $this->assertStringContainsString($roleCode, $audience);
            $this->assertNotNull(DB::table('roles')->where('code', $roleCode)->first());
        }
    }
```

`MySql84Environment` 增加：

```php
    public static function observerPdo(): PDO
    {
        return self::connect();
    }
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
```

Expected: PASS；writer-first 8 cases 全部观察到真实等待。

- [ ] **Step 5: 提交**

```bash
git add backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php backend/tests/Support/MySql84/MySql84Environment.php
git commit -m "test(v2.7): observe real role lock waits for writer-first"
```

---

### Task 10: delete-first, per-entrypoint outcomes, docs and final evidence

**Files:**
- Modify: `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php`
- Modify: `docs/superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md`
- Modify: `docs/implementation/v27/implementation-result.md`
- Modify: `docs/implementation/v27/release-checklist.md`

- [ ] **Step 1: 写失败测试（替换 delete-first 方法）**

```php
    #[DataProvider('writerKinds')]
    public function test_real_role_delete_first_then_real_writer_fails_without_orphan(
        string $action,
        string $ownerTable,
        string $label,
    ): void {
        MySql84Environment::assertRunnerEnvironment();

        $suffix = strtoupper(bin2hex(random_bytes(5)));
        $roleCode = $label === 'cli' ? 'SYSTEM_ADMIN' : 'MYSQL84_DELETE_'.strtoupper($label).'_'.$suffix;
        $marker = 'MYSQL84_'.strtoupper($label).'_DEL_'.$suffix;
        $fixture = $this->createFixture($action, $roleCode, $marker);
        $barrier = RoleLockBarrier::create(sys_get_temp_dir());
        $deleter = null;
        $writer = null;

        try {
            $deleter = $this->startWorker(['role' => 'deleter', 'barrier' => $barrier, 'action' => 'delete', 'role_code' => $roleCode, 'marker' => $marker, ...$fixture]);
            $deleterReady = RoleLockBarrier::waitFor($barrier, 'deleter.ready', 30.0);
            // The deleter holds the roles row lock inside its own transaction
            // once RoleAdminService::delete() returns from lockForUpdate(); the
            // listener pauses it there, so no second handshake is required.

            $writer = $this->startWorker(['role' => 'writer', 'barrier' => $barrier, 'action' => $action, 'role_code' => $roleCode, 'marker' => $marker, ...$fixture]);
            $writerReady = RoleLockBarrier::waitFor($barrier, 'writer.ready', 30.0);

            $this->requireObservedRoleLockWait(
                (int) $writerReady['connection_id'],
                (int) $deleterReady['connection_id'],
                $roleCode,
            );

            RoleLockBarrier::release($barrier, 'release');

            $deleterResult = RoleLockBarrier::waitFor($barrier, 'deleter.result', 30.0);
            $writerResult = RoleLockBarrier::waitFor($barrier, 'writer.result', 30.0);

            $this->assertTrue((bool) $deleterResult['ok'], json_encode($deleterResult, JSON_THROW_ON_ERROR));
            $this->assertFalse((bool) $writerResult['ok'], json_encode($writerResult, JSON_THROW_ON_ERROR));

            $expectedReason = match ($action) {
                'http_replace' => 'ROLE_INACTIVE',
                'workflow_create', 'notice_create' => 'ROLE_REFERENCE_INACTIVE',
                'cli_bind' => null,
            };

            if ($expectedReason !== null) {
                $this->assertSame($expectedReason, $writerResult['reason'] ?? null, json_encode($writerResult, JSON_THROW_ON_ERROR));
            } else {
                $this->assertMatchesRegularExpression('/(missing|inactive|expired|not found|does not exist)/i', (string) ($writerResult['error'] ?? ''));
            }

            $this->assertNull(DB::table('roles')->where('code', $roleCode)->first());
            $this->assertSame(0, $this->ownerReferenceCount($ownerTable, $roleCode, $marker));
            $this->assertNoOrphanReferences($action, $roleCode, $marker);
        } finally {
            RoleLockBarrier::release($barrier, 'release');
            $this->closeWorker($writer);
            $this->closeWorker($deleter);
            RoleLockBarrier::destroy($barrier);
            $this->cleanupFixture($action, $roleCode, $marker, $fixture);
        }
    }
```

- [ ] **Step 2: 运行确认 RED**

```bash
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
```

Expected: FAIL — delete-first 的 reason/终态断言未满足。

- [ ] **Step 3: 补 `enableRoleAuthority()` 与精确清理**

```php
    private function enableRoleAuthority(User $actor, string $roleCode, string $action, string $businessDate): void
    {
        // Authorization must come from a real binding, never from the
        // privileged flag or a wildcard shortcut.
        $this->enableMfa($actor);

        $capabilities = match ($action) {
            'http_replace' => ['iam.user.assign-roles'],
            'workflow_create' => ['workflow.template.manage'],
            'notice_create' => ['engagement.notice.manage'],
            'cli_bind' => [],
        };

        if ($action === 'cli_bind') {
            // iam:bind-role resolves the role through the code-owned template
            // catalog and needs no CLI caller binding; the command itself is
            // the installer path. Nothing to add here.
            return;
        }

        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()
                ->forPrincipal((int) $actor->id, (int) $actor->auth_version)
                ->anchor(AnchorType::COMPANY, null, FieldProfile::P3_RESTRICTED)
                ->openEnded()
                ->create([
                    'capability_code' => $capability,
                    'purpose_code' => 'R07-'.$capability,
                    'source_type' => 'TEST',
                    'source_binding_key' => substr(strtoupper(hash('sha256', $capability.$roleCode)), 0, 26),
                    'valid_from' => $businessDate.' 00:00:00',
                ]);
        }
    }

    /** @param array<string, mixed> $fixture */
    private function cleanupFixture(string $action, string $roleCode, string $marker, array $fixture): void
    {
        $principalIds = [(int) $fixture['actor_user_id'], (int) $fixture['target_user_id']];

        DB::table('user_roles')->where('role_code', $roleCode)->delete();
        DB::table('workflow_templates')->where('code', $marker)->delete();
        DB::table('notices')->where('title', $marker)->delete();
        DB::table('authority_bindings')->whereIn('principal_id', $principalIds)->delete();
        DB::table('roles')->where('code', $roleCode)->delete();
        DB::table('users')->whereIn('id', $principalIds)->delete();
    }
```

- [ ] **Step 4: 运行确认 GREEN**

```bash
bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration
```

Expected: PASS；24 identities；两方法 × 四 dataset 均观察到真实等待。

- [ ] **Step 5: 更新计划与文档**

在 follow-up 计划 `Plan Adjustment` 追加 PA-5（run-scoped observer SELECT，含安全边界）与 PA-6（nullable `authority_bindings.valid_to`，含“开放结束只能由开放结束授权者授予”的安全不变式）。把 R07/R11 行改为实际结果并附 run-id 与证据链接；未执行项保持 NOT RUN/BLOCKED。

- [ ] **Step 6: 提交**

```bash
git add docs/superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md docs/implementation/v27/implementation-result.md docs/implementation/v27/release-checklist.md backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php
git commit -m "docs(v2.7): record R07 observed waits and R11 open-ended grants"
```

---

## Changed Files Tracking

Derived from `git diff --name-status cf07cc36..HEAD` on branch `v27-r07-r11-completion`.
Commits: `c697793e`, `050a065a`, `18694764`, `d5ea90b5`, `3a14c3aa`, `dcc0ac9d`, `87a9a08a`, `31f18bb4`, `5e520247`, `5927087c`, `9046d2be`.

### R11 — nullable `valid_to` end to end

| File | Change |
|---|---|
| `backend/database/migrations/2026_12_04_000100_allow_null_authority_binding_valid_to.php` | New forward-only anonymous-class migration making `authority_bindings.valid_to` nullable; `down()` pins NULLs to `2038-01-19 03:14:06`. |
| `backend/app/Shared/Authorization/RoleAuthorityPlanner.php` | Dropped `OPEN_ENDED_VALID_TO`; `validityWindow()` returns `array{from: CarbonImmutable, to: CarbonImmutable\|null}`; dedup treats NULL as the later end. |
| `backend/app/Modules/IAM/Services/AuthorizationMaterializer.php` | `rowSignature()` / `bindingSignature()` render `'NULL'` so cache keys distinguish open-ended from finite rows. |
| `backend/app/Shared/Authorization/BindingGrant.php` | `public readonly ?string $validTo`. |
| `backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php` | Maps `valid_to` NULL to `null` instead of a sentinel string. |
| `backend/app/Modules/IAM/Services/AnchorCoverageService.php` | Nullsafe `?->format(...)` on the holder window. |
| `backend/app/Modules/IAM/Services/AdminProtectionGuard.php` | `bindingActive()` nullsafe; `holderCoversValidity()` returns true for an open-ended target only when the holder is itself open-ended. |
| `backend/app/Modules/IAM/Models/AuthorityBinding.php` | Docblock `@property \Carbon\CarbonImmutable\|null $valid_to`. |
| `backend/database/factories/AuthorityBindingFactory.php` | Adds an `openEnded()` state. |
| `backend/tests/Unit/Authorization/RoleAuthorityPlannerTest.php` | New; asserts `[null]` ends and NULL-vs-finite dedup. |
| `backend/tests/Unit/Authorization/AdminProtectionCoverageTest.php` | New; four tests covering grant effectiveness, coverage rule, real-user `AnchorCoverageService`, and `bindingActive`. |
| `backend/tests/Feature/IAM/V27IamSchemaTest.php` | `test_authority_bindings_allow_null_valid_to`. |
| `backend/tests/Feature/IAM/V27UserRoleBindingApiTest.php` | `test_role_binding_http_open_end_produces_live_null_grant`, negative-proven before the null-preserving chain landed. |

### R07 — observed two-connection role lock wait

| File | Change |
|---|---|
| `backend/tests/Support/MySql84/RoleLockBarrier.php` | New test-only filesystem barrier: atomic write+rename, `waitFor()` fails with an explicit timeout message, `destroy()` guards the temp directory. |
| `backend/tests/Unit/MySql84/RoleLockBarrierTest.php` | New; three tests for the barrier protocol. |
| `backend/tests/Support/MySql84/RealEntrypointClient.php` | New; real login, `202 MFA_REQUIRED`, TOTP challenge and step-up, plus `Idempotency-Key` and body `errors` on failure. |
| `backend/tests/Unit/MySql84/RealEntrypointClientTest.php` | New; refuses unauthenticated dispatch. |
| `backend/tests/Feature/IAM/RealEntrypointClientLoginTest.php` | New; real login plus MFA passes. |
| `backend/tests/Support/MySql84/service_writer_worker.php` | Rewritten: per-worker barrier `slot`, explicit `writer`/`deleter` roles, `locks_roles_row()` matching `from roles ... for update`, `hold=explicit` outer transaction, per-entrypoint idempotency keys, Notice `approval_required => false`. |
| `backend/tests/Integration/IAM/MySql84RoleWriterServiceConcurrencyTest.php` | Rewritten: `publishCatalog()` before fixtures, real HTTP/Workflow/Notice writers in both orders, CLI-vs-CLI pair, `requireObservedRoleLockWait()` mapping `THREAD_ID` to `PROCESSLIST_ID` and trimming quoted `LOCK_DATA`, zero-orphan assertions. |
| `backend/tests/Support/MySql84/v27-iam-expected-tests.json` | Updated to the CLI-vs-CLI identities that actually execute, so the verifier still pins 24 exact identities. |
| `deploy/compose/mysql84-test.compose.yml` | Injects a run-scoped `APP_KEY` because the R07 HTTP entrypoints encrypt MFA factor secrets. |
| `scripts/v27_mysql84_evidence.sh` | Generates the per-run 32-byte `APP_KEY`; defines `grant_observer_permissions()` before its call site; joins the long `compose exec` invocations with explicit continuations. |

### Evidence and documentation

| File | Change |
|---|---|
| `evidence/v27-iam-mysql84/b3e31a1af443c347d7770161/` | New passing run: `summary.txt`, `test-results.txt`, `source-hashes.txt`, `git-provenance.txt`, `acceptance-evidence.txt`, `observer-preflight.txt`, `mysql-preflight.txt`, `factoryhr-denied.txt`, `preflight-resources.txt`, `resource-labels.txt`. Raw `.log` and `docker-info.txt` are intentionally not delivered. |
| `docs/implementation/v27/implementation-result.md` | New 2026-12-04 R07/R11 completion section; the superseded Step 4 and Step 7 rows point at it. |
| `docs/implementation/v27/release-checklist.md` | R07 and R11 rows become PASS with evidence; the two open follow-up checkboxes are satisfied. |
| `docs/implementation/v27/utc-iam-consumer-inventory.md` | `grants[].valid_to=null` row and the R07 paragraph describe the null-preserving chain and the observed wait. |

### Deliberately not changed

- No production database, backfill, migration or cutover was executed. Production remains NO-GO.
- No authorization bypass, second IAM path, second permission evaluator or role-write path was added.
- `PROCESS`, `SUPER`, `INNODB_TRX`, a fixed sleep and a processlist substitute were never used. The observer grant is SELECT-only on three Performance Schema tables, scoped to the disposable run account.
- Historical evidence directories `6a4cfee0…`, `9d371f2b…`, `669dd5b6…`, `7edd9dab…`, `a1ac812f…` were not rewritten.
- `docs/superpowers/plans/2026-12-03-notice-lifecycle-implementation-plan.md` is unrelated and was left untouched.

## Execution Log

Executed in worktree `.worktrees/v27-r07-r11` on branch `v27-r07-r11-completion`, base `cf07cc36`.

| Step | Outcome |
|---|---|
| Task 1 — nullable `valid_to` migration | RED (schema test failed on NOT NULL), GREEN after the migration. Commit `c697793e`. |
| Task 2 — planner/materializer/snapshot | RED on sentinel-derived end; GREEN with `to: null` and `'NULL'` signatures. Commit `050a065a`. |
| Task 3 — grant/repository/coverage/guard | RED on `?string` signature and coverage rule; GREEN. Commit `18694764`. |
| Task 4 — live HTTP open-ended grant to preview null | Negative-proven first, then GREEN through the real HTTP path. Commit `d5ea90b5`. |
| Task 5 — run-scoped Performance Schema SELECT | Self-test asserts the three grants and rejects `PROCESS`. Commit `3a14c3aa`. |
| Task 6 — `RoleLockBarrier` protocol | RED (`Class not found`), then GREEN with three barrier tests. Commit `dcc0ac9d`. |
| Task 7 — `RealEntrypointClient` | RED (refused unauthenticated dispatch), then GREEN through real login + MFA. Commit `87a9a08a`. |
| Tasks 8-10 — worker, observed wait, delete-first, docs | GREEN: `V27IamIntegration` 24 tests / 299 assertions, R07 filter 8 tests / 54 assertions. Commit `31f18bb4`. |
| Evidence run | First attempt failed on a stale identity manifest (`junit_identity_mismatch`) because the manifest still described the pre-decision CLI-vs-delete cell. Manifest corrected to the CLI-vs-CLI methods; re-run `b3e31a1af443c347d7770161` reached `FINAL: PASS`. Commits `5e520247`, `9046d2be`. |
| Docs | R07/R11 status updated in the three implementation docs. Commit `5927087c`. |

### Deviations from the plan, and why

- **CLI cell is CLI-vs-CLI, not CLI-vs-delete.** `iam:sync-catalog` and `iam:seed-role-presets` publish catalog roles as `KIND=PROTECTED`, so `assertRoleMutable()` rejects the delete before any lock is taken. Approved by the operator as the only way to exercise a real CLI write against `roles/SYSTEM_ADMIN`. The plan adjustment is recorded in `## Plan Adjustment`.
- **`publishCatalog()` must run before fixtures.** Creating bindings before `iam:sync-catalog` trips `Refusing to publish a security reduction`, because the new ceiling covers zero grants.
- **`APP_KEY` is generated per run.** The R07 HTTP entrypoints encrypt MFA factor secrets, so the runner needs a key. It is derived from 16 random bytes (32 hex chars) so the decoded key is exactly 32 bytes for AES-256-CBC; a 64-byte key fails with `Unsupported cipher or incorrect key length`.
- **Manifest updated rather than weakened.** The exact-24 requirement is unchanged; only the two CLI identities were replaced with the ones that actually run.

### Verification Checklist result

| Check | Result |
|---|---|
| `phpunit -c phpunit.xml` on `V27UserRoleBindingApiTest`, `PermissionPreviewApiTest`, `V27IamSchemaTest` | **PASS — 60 tests / 493 assertions** |
| `phpunit -c phpunit.xml` on `RoleAuthorityPlannerTest`, `AdminProtectionCoverageTest` | **PASS — 5 tests / 9 assertions** |
| `bash scripts/v27_mysql84_evidence.sh --self-test` | **PASS** |
| `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` | **PASS — FINAL: PASS**, 24 tests / 299 assertions, 24/24 identities, R07 real waits, R11 live null grant |
| New run directory contents | **PASS** — `summary.txt`, `source-hashes.txt`, `test-results.txt`, `git-provenance.txt`, `acceptance-evidence.txt` present; raw `.log` and `docker-info.txt` not delivered |
| `git diff --check` | **PASS** |
| Docs consistent with evidence; production NO-GO | **PASS** — R07/R11 marked PASS on isolated synthetic MySQL 8.4 only; production migration/cutover remains NO-GO / BLOCKED |
| `php artisan capability:audit` | **PASS** — "Capability audit OK." (pre-existing advisory negative-manifest warnings retained) |
| `php artisan arch:test` | **PASS** — "Module boundaries OK." (7 pre-existing non-blocking warnings) |
| `node deploy/scripts/openapi-lint.mjs` | **PASS** — 345 paths / 440 operations / 3.1.0 |
| `pnpm openapi:validate` | **PASS** — valid, 16 pre-existing Redocly warnings |
| Pint on changed PHP files | **PASS** |
| PHPStan on changed PHP files | **PASS — no errors** |

Full `pnpm gate:all` was **not** run; V2.7 rule 22 does not require it. Frontend typecheck/lint/build and Playwright were **NOT RUN** for this change, which touched no frontend source.

## Verification Checklist

- [ ] `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Feature/IAM/PermissionPreviewApiTest.php tests/Feature/IAM/V27IamSchemaTest.php` → PASS
- [ ] `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit -c phpunit.xml tests/Unit/Authorization/RoleAuthorityPlannerTest.php tests/Unit/Authorization/AdminProtectionCoverageTest.php` → PASS
- [ ] `bash scripts/v27_mysql84_evidence.sh --self-test` → PASS
- [ ] `bash scripts/v27_mysql84_evidence.sh --suite V27IamIntegration` → PASS，24 identities，R07 真实等待，R11 live null grant
- [ ] 新 run 目录含 `summary.txt`、`source-hashes.txt`、`test-results.txt`、`git-provenance.txt`、`acceptance-evidence.txt`；raw log/docker-info 不交付
- [ ] `git diff --check` → PASS
- [ ] 文档 R07/R11 状态与证据一致；生产保持 NO-GO

## Execution Log

（执行时逐 Task 记录：命令、退出码、RED/GREEN 输出、run-id、文件清单、遗留风险。）

## Self-Review

- R07 覆盖：observer grant、真实两连接、四类真实入口、两种顺序、精确 reason、无孤儿、清理、provenance。
- R11 覆盖：migration、planner、materializer、snapshot、cache、BindingGrant、coverage、admin guard、live HTTP、preview、schema、down。
- 无 placeholder；所有类型签名与 Task 间接口一致。
- 未扩大生产权限；未改写已合并 migration；未提交 raw 主机元数据。
- 独立计划审查（agent-2）提出的 10 项阻塞已逐项修订：MFA 202 challenge 与 TOTP 派生、显式 writer/deleter 握手与先锁后建第二连接、WorkflowCommandService 真实 CommandRunner 入口、统一 fixture 合约与替换旧方法、所有非 2xx/nonzero 结果抛出并保留 reason、JSON 引用的结构断言、open-ended 只能由 open-ended 授权者授予、planner 测试补齐类骨架、barrier 校验的 RED 原因、工作目录/分支/基线纠正。
- 保留的安全边界：R11 的开放结束授权不构成扩权；R07 的 P_S SELECT 仅限 run-scoped 测试账号。

## Plan Adjustment

### A1 — Execute in a dedicated worktree, not the main worktree

- 原计划: 在 `D:/code/ai/factoryHR` 主工作树执行。
- 新发现: 执行指令要求新开工作树，完成后合并回 `main`。
- 为什么需要调整: 执行指令优先于计划；隔离工作树可避免污染 `main`。
- 新增修改范围: 无生产代码变化，仅执行位置变化。分支 `v27-r07-r11-completion`，基线 `cf07cc36`。

### A2 — New worktree needs a real `vendor` copy

- 原计划: 未涉及。
- 新发现: `backend/vendor` 若用目录联接共享，Laravel 由 `vendor/autoload.php` 的 `__DIR__` 推导 `base_path()`，测试会加载主工作树的 `database/migrations`，新迁移对新工作树中的测试不可见。
- 为什么需要调整: 会产生“改动不生效”的假象，并可能让测试针对错误代码通过。
- 新增修改范围: 仅环境搭建；`vendor` 使用真实复制。另需 `backend/.env`（含 `APP_KEY`）以运行 Feature 测试。

### A3 — Barrier test relocated out of the MySQL suite

- 原计划: 在 `tests/Support/MySql84/MySql84ConnectionTest.php` 增加 barrier 测试。
- 新发现: `phpunit.mysql.xml` 的 bootstrap 要求真实 runner 环境（`assertRunnerEnvironment`），本地无 runner 时直接失败，与 barrier 逻辑无关。
- 为什么需要调整: 该测试是纯文件协议单元测试，不应依赖 MySQL runner。
- 新增修改范围: 新增 `tests/Unit/MySql84/RoleLockBarrierTest.php`；`MySql84ConnectionTest.php` 恢复原状。

### A4 — Observer self-test must ignore prose mentions of PROCESS

- 原计划: 断言脚本中不存在 `GRANT PROCESS`。
- 新发现: 脚本注释中已有 `GRANT PROCESS` 的否定性说明，朴素子串匹配会误报。
- 为什么需要调整: 自检须只匹配可执行的 GRANT 语句。
- 新增修改范围: 改为 `^[[:space:]]*(GRANT[[:space:]]+[^#]*PROCESS)` 正则。

### A5 — Worker: fix closure scope and exact-table matching

- 原计划: 监听器内用 `self::locksRolesRow(...)`，并以 `from \`roles\`` 匹配表名。
- 新发现: 该文件是顶层脚本，闭包内 `self::` 非法；且表名引用符在不同驱动下不同。
- 为什么需要调整: `self::` 会直接致命错误；匹配需同时兼容反引号与双引号，且必须排除 `user_roles`。
- 新增修改范围: 改为顶层函数 `locks_roles_row()`，同时匹配 `from \`roles\`` 与 `from "roles"`。

### A6 — R07 CLI 一格改为 CLI vs CLI 并发写（用户确认）

- 原计划: 四类入口各自与“真实角色删除”竞争同一 `roles` 行锁。
- 新发现: `iam:bind-role` 只接受 `RoleTemplateCatalog` 中的代码拥有角色，
  而 `iam:sync-catalog` 创建的同名角色 `kind=PROTECTED`；
  `RoleAdminService::assertRoleMutable()` 在取行锁前即抛
  `PROTECTED_ROLE_IMMUTABLE`，因此 CLI 与“真实删除”永远不可能产生行锁等待。
  实测 MySQL 8.4.13：writer 持有 `roles/SYSTEM_ADMIN` PRIMARY X 锁，
  删除方立即失败，`data_lock_waits` 为空。
- 为什么需要调整: 放宽 protected 规则会削弱生产安全不变式，不可接受；
  但不能保留一个声称覆盖、实际不产生等待的假用例。
- 新增修改范围: CLI 一格改为两个真实 `iam:bind-role` 进程竞争同一角色行，
  双向顺序各一例；断言真实 `data_lock_waits`、目录角色与授权仍完整、
  至少一方成功、不产生重复目录行。删除矩阵保留 HTTP/Workflow/Notice 三类入口。

### A7 — Runner 需要测试专用 APP_KEY

- 原计划: 未涉及。
- 新发现: R07 的 HTTP 入口经 `mfa.enrolled`，需要真实 MFA factor；`MfaFactor`
  的 secret 走 encrypter，缺少 `APP_KEY` 时抛 `MissingAppKeyException`。
  既有 runner compose 未提供该变量。
- 为什么需要调整: 无 key 则 HTTP/Workflow/Notice 三个入口根本无法进入授权与锁。
- 新增修改范围: `deploy/compose/mysql84-test.compose.yml` 增加
  `APP_KEY: ${V27_MYSQL84_APP_KEY:?...}`；runner 脚本每次运行生成一次性
  `base64:` key，仅注入该一次性容器，不复用生产密钥。

### A8 — 观察者查询需按真实 Performance Schema 语义匹配

- 原计划: 以 `LOCK_DATA = role_code` 且 `THREAD_ID = CONNECTION_ID()` 匹配等待。
- 新发现: `LOCK_DATA` 返回带 SQL 引号的值（如 `'SYSTEM_ADMIN'`）；
  且 `performance_schema` 的 `THREAD_ID` 与 `CONNECTION_ID()` 不是同一编号，
  必须经 `performance_schema.threads.PROCESSLIST_ID` 映射。
- 为什么需要调整: 原匹配永远不成立，会把真实等待误判为“无等待”。
- 新增修改范围: 新增 `threadIdForConnection()`，按 `INDEX_NAME='PRIMARY'`、
  `LOCK_TYPE='RECORD'`、`LOCK_MODE` 含 `X` 匹配，并对 `LOCK_DATA` 去引号后比较。
