# 24-Defect Closure + Archive Interval Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close all 24 audit defects, and replace the "single `archived_at` timestamp" archive model with an append-only worked-interval fact so that **current and historical** staffing answers are both correct and provable.

**Architecture:** Archive/restore become forward-only writes to a new `employment_archive_periods` table (one row per archived interval). All People read models (`AsOfEmployeeQuery`, `DepartmentStaffingService`, `PositionOccupancyService`, `AssignmentDirectoryService`, `EloquentWorkforceReportingDirectory`) stop inferring "is archived" from `employments.archived_at` and instead ask one shared `AsOfQuery::whereNotArchivedOn()` predicate that consults the interval table. `employments.archived_at` stays as a denormalised "currently archived" flag for the write path and existing UI display.

**Tech Stack:** Laravel 12 / PHP 8.4, PHPUnit 12, CarbonImmutable, Vue 3 + TypeScript, Vitest, Element Plus, OpenAPI 3.1 (unchanged), MySQL 8.4 / SQLite for tests.

## Global Constraints

- **Schema changes are allowed** (pre-release). New tables/columns must be forward-only migrations; never edit an already-merged migration.
- **Data may be rebuilt**: `php artisan demo:reset && php artisan demo:seed --live` is the sanctioned way to regenerate demo data after the model change.
- Only modify files listed in this plan. If another file is required, stop and submit a Plan Adjustment.
- No refactor beyond what the interval model requires.
- Archive/restore stays forward-only: never delete or rewrite history rows; restoring closes an interval, it does not erase it.
- UTC storage for timestamps; `as_of` is a company-business-date (`YYYY-MM-DD`). Interval boundaries are stored as company **business dates**, so no timezone math is needed at read time.
- Read models must agree at the same `as_of`: employee list, employee export, department staffing, position occupancy, assignment incumbents, workforce reporting, employee snapshot.
- Do not change OpenAPI schemas, generated clients, capabilities, page grants or UI permission projections.
- Unexecuted checks are `NOT RUN`; never reported as `PASS`.
- All 24 defects must end with an explicit status in §5: `PASS (regression)` or `FIXED (this plan)`. No `UNKNOWN`.

---

## 1. Goal

### 1.1 本次修改目标

1. **把归档建模为区间事实。** 新增 `employment_archive_periods`（append-only）：每次归档开一条区间，恢复时关闭该区间。同一员工多次归档/恢复产生多条区间，历史完全可追溯。
2. **让 6 条读取链按区间判定。** 员工列表、员工导出、部门在编、岗位占用、岗位任职目录、workforce 报表投影，全部改为“该 `as_of` 落在某条归档区间内则不计入”。
3. **保留当前口径与 UI 兼容。** `employments.archived_at/by/reason` 继续维护为“当前是否归档”的冗余标记，供现有接口字段与页面展示使用；但**不再作为区间判断依据**。
4. **补齐 BUG-0012 与 BUG-0024 的回归**，并对其余 22 条缺陷逐条实测复跑。
5. **重建演示数据**，让 `demo:verify` 与扩展后的模型一致。

### 1.2 不包含内容

- 不改 OpenAPI 契约、不新增 API 端点、不改前端请求/响应形状。
- 不改薪资/考勤/审批的业务算法。
- 不做“跨库迁移工具”：区间表由本计划新建，历史数据按 §Step 3 处理（预发布，可重建）。
- 不重跑全量真实 MySQL/worker/浏览器矩阵（`NOT RUN`），但要求每条缺陷至少有一个自动化回归。

### 1.3 成功标准

1. §5 的 24 行全部为 `PASS (regression)` 或 `FIXED (this plan)`。
2. 归档发生在业务日 `2026-11-23` 后：
   - `as_of=2026-11-22` 的列表/导出/部门/岗位/workforce **包含**该员工；
   - `as_of=2026-11-23` 及之后 **不包含**；
   - `include_archived=1` 仍可显式查看归档行。
3. **归档→恢复→再归档**全链路正确：
   - 第一次归档区间 `[2026-11-23, 2026-11-27)`；
   - 恢复后 `as_of=2026-11-24` 该员工**不可见**（历史如实），`as_of=2026-11-28` **可见**；
   - 第二次归档区间 `[2026-12-01, ∞)`，`as_of=2026-12-01` 不可见。
4. 培训场次表单 `2026-12-10 09:00`（Asia/Shanghai）提交体为 `2026-12-10T01:00:00.000Z`，不含裸 `09:00`。
5. `php artisan demo:reset && php artisan demo:seed --live && php artisan demo:verify` 通过。
6. 静态门禁：Pint、PHPStan、capability、arch、前端 typecheck/lint/build、OpenAPI/action 契约全绿。

---

## 2. Current Understanding

### 2.1 当前实现（问题所在）

- `EmploymentService::archive()` 只写 `employments.archived_at/by/reason`；`restore()` 把这三列 **清空**。
- 6 个读模型用 `whereNull('archived_at')` 判断在编：
  - `AsOfEmployeeQuery::scopedQuery()`（列表 + 导出）
  - `DepartmentStaffingService::activeHeadcount()/members()`
  - `PositionOccupancyService::occupancy()`
  - `AssignmentDirectoryService::positionIncumbents()`
  - `EloquentWorkforceReportingDirectory::rows()`
  - `PeopleDirectoryService::employmentSnapshot()`（`archived` 字段）
- 后果：**恢复后历史区间丢失**。`restore()` 清空 `archived_at` 后，任何 `as_of` 都读成“从未归档”，`as_of` 落在归档期间的查询会错误地返回该员工。
- 这是 `archived_at` 单时间戳建模的固有缺陷，不是读取侧能补的；数据可重建的前提下，正确修法是改成区间事实。

### 2.2 数据流（改造后）

```
DELETE /v1/employees/{id}  -> EmployeeController@archive -> EmploymentService::archive
                               -> employments.archived_at = now (冗余标记)
                               -> INSERT employment_archive_periods (employment_id, archived_from, archived_to=NULL, reason, actor)

POST /v1/employees/{id}/restore -> EmploymentService::restore
                               -> employments.archived_at = NULL
                               -> UPDATE 该员工 archived_to IS NULL 的区间：archived_to = 恢复业务日

GET /v1/employees?as_of=...    -> AsOfEmployeeQuery::scopedQuery
                               -> AsOfQuery::whereNotArchivedOn(query, as_of, archive table)
                                   = NOT EXISTS (
                                       employment_archive_periods p
                                       WHERE p.employment_id = employments.id
                                         AND p.archived_from <= as_of
                                         AND (p.archived_to IS NULL OR p.archived_to > as_of)
                                     )
```

### 2.3 影响范围

- **新增**：migration、`EmploymentArchivePeriod` model、`EmploymentArchiveDirectory` contract + service（People 模块内）。
- **修改**：`EmploymentService`（archive/restore 写区间）、`AsOfQuery`（区间谓词）、6 个读模型、`PeopleServiceProvider`（绑定）、演示数据 seeder（如需）。
- **测试**：`EmployeeCrudTest`、`DepartmentHeadcountTest`、`ProjectionIdentityTest`、`AssignmentTimelineTest`、`EmployeeDocumentTest`（职业卫生/历史文档）、`TrainingWorkspaceTabs.spec.ts`。
- **文档**：审计报告 §25。

### 2.4 为什么区间表优于时间戳比较

| 方案 | 当前口径 | 历史区间 | 多次归档 | 维护成本 |
| --- | --- | --- | --- | --- |
| A. `archived_at` + 时区换算 | ✅ | ❌ 恢复即丢失 | ❌ | 低但错 |
| B. 给 `employments` 加 `restored_at` | ✅ | ⚠️ 只能表达最后一次 | ❌ | 中 |
| **C. append-only 区间表** | ✅ | ✅ | ✅ | 中，但一次到位 |

选 C：预发布、数据可重建，且它是唯一能同时满足“历史可查 + 多次归档 + 审计可追溯”的模型。

---

## 3. Implementation Steps

### 3.0 执行顺序

| Step | 类型 | 首次结果 |
| --- | --- | --- |
| 1 | 新增区间表 migration + model | 迁移可跑 |
| 2 | 区间读写目录（contract + service） | 单测 PASS |
| 3 | `EmploymentService` 写入区间 | 归档/恢复单测 PASS |
| 4 | `AsOfQuery::whereNotArchivedOn` 改为区间查询 | 语法 PASS |
| 5 | 6 个读模型接入 | 历史/当前断言 PASS |
| 6 | BUG-0012 回归（含多次归档/恢复） | RED → GREEN |
| 7 | BUG-0024 回归 | PASS |
| 8 | 数据重建（demo:reset / seed / verify） | PASS 或如实记录 |
| 9 | 24 缺陷全量复跑 + 静态门禁 | 全绿或如实记录 |
| 10 | 报告 §25 | 已追加 |

### Step 1: 新增归档区间表与模型

#### Target

- 新增：`backend/database/migrations/2026_12_09_000100_create_employment_archive_periods.php`
- 新增：`backend/app/Modules/People/Models/EmploymentArchivePeriod.php`

#### Current Behavior

无归档区间表；`employments.archived_at` 是唯一归档痕迹。

#### Change

Migration：

```php
<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employment_archive_periods', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('employment_id');
            $table->date('archived_from');
            $table->date('archived_to')->nullable();
            $table->unsignedBigInteger('archived_by');
            $table->unsignedBigInteger('restored_by')->nullable();
            $table->string('archive_reason', 500);
            $table->string('restore_reason', 500)->nullable();
            $table->timestamp('recorded_at', 6);
            $table->timestamps(6);

            $table->unique(['employment_id', 'archived_from'], 'employment_archive_period_unique_idx');
            $table->index(['employment_id', 'archived_from', 'archived_to'], 'employment_archive_period_scope_idx');
            $table->index(['archived_to', 'employment_id'], 'employment_archive_period_open_idx');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employment_archive_periods');
    }
};
```

Model：

```php
<?php

declare(strict_types=1);

namespace App\Modules\People\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Append-only archived interval. `archived_to` is exclusive; NULL means the
 * employment is still archived. Restoring closes the row and never deletes it.
 */
final class EmploymentArchivePeriod extends Model
{
    protected $table = 'employment_archive_periods';

    /** @var list<string> */
    protected $fillable = [
        'employment_id',
        'archived_from',
        'archived_to',
        'archived_by',
        'restored_by',
        'archive_reason',
        'restore_reason',
        'recorded_at',
    ];

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'employment_id' => 'integer',
            'archived_from' => 'immutable_date:Y-m-d',
            'archived_to' => 'immutable_date:Y-m-d',
            'archived_by' => 'integer',
            'restored_by' => 'integer',
            'recorded_at' => 'immutable_datetime',
        ];
    }
}
```

#### Reason

区间是唯一能同时表达“当前归档”“历史归档区间”“多次归档”的事实模型。

#### Risk

- 新表无外键约束（与仓库现有表一致，People 模块自持写入）。
- `archived_to` 必须 exclusive（恢复当天即可见），测试会锁定这一点。

#### Verification

```bash
cd backend
../.tools/php/php.exe artisan migrate:fresh --env=testing --database=sqlite 2>/dev/null || true
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'EmployeeCrudTest' 2>&1 | tail -20
```

Expected: migration 应用成功；`EmployeeCrudTest` 现有断言仍 PASS（尚未改读取逻辑）。

---

### Step 2: 区间目录 contract + service

#### Target

- 新增：`backend/app/Modules/People/Contracts/EmploymentArchiveDirectory.php`
- 新增：`backend/app/Modules/People/Services/EloquentEmploymentArchiveDirectory.php`
- 修改：`backend/app/Modules/People/Providers/PeopleServiceProvider.php`（绑定）

#### Current Behavior

无区间读取/写入能力。

#### Change

Contract：

```php
<?php

declare(strict_types=1);

namespace App\Modules\People\Contracts;

interface EmploymentArchiveDirectory
{
    /** Open an archived interval starting on the company business date. */
    public function open(int $employmentId, string $businessDate, int $actorUserId, string $reason): void;

    /** Close the currently open interval; returns true when one existed. */
    public function close(int $employmentId, string $businessDate, int $actorUserId, string $reason): bool;

    /** True when the employment was archived on that business date. */
    public function isArchivedOn(int $employmentId, string $businessDate): bool;
}
```

Service：

```php
<?php

declare(strict_types=1);

namespace App\Modules\People\Services;

use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use App\Modules\People\Models\EmploymentArchivePeriod;
use App\Shared\Time\Clock;

final class EloquentEmploymentArchiveDirectory implements EmploymentArchiveDirectory
{
    public function __construct(private readonly Clock $clock) {}

    public function open(int $employmentId, string $businessDate, int $actorUserId, string $reason): void
    {
        $existing = EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->whereNull('archived_to')
            ->lockForUpdate()
            ->exists();

        if ($existing) {
            return; // idempotent: already archived
        }

        EmploymentArchivePeriod::query()->create([
            'employment_id' => $employmentId,
            'archived_from' => $businessDate,
            'archived_to' => null,
            'archived_by' => $actorUserId,
            'archive_reason' => $reason,
            'recorded_at' => $this->clock->now(),
        ]);
    }

    public function close(int $employmentId, string $businessDate, int $actorUserId, string $reason): bool
    {
        $period = EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->whereNull('archived_to')
            ->lockForUpdate()
            ->first();

        if ($period === null) {
            return false;
        }

        $period->forceFill([
            'archived_to' => $businessDate,
            'restored_by' => $actorUserId,
            'restore_reason' => $reason,
        ])->save();

        return true;
    }

    public function isArchivedOn(int $employmentId, string $businessDate): bool
    {
        return EmploymentArchivePeriod::query()
            ->where('employment_id', $employmentId)
            ->where('archived_from', '<=', $businessDate)
            ->where(function ($query) use ($businessDate): void {
                $query->whereNull('archived_to')->orWhere('archived_to', '>', $businessDate);
            })
            ->exists();
    }
}
```

Provider 增加绑定：

```php
use App\Modules\People\Contracts\EmploymentArchiveDirectory;
use App\Modules\People\Services\EloquentEmploymentArchiveDirectory;
// ...
$this->app->bind(EmploymentArchiveDirectory::class, EloquentEmploymentArchiveDirectory::class);
```

#### Reason

把区间读写集中在一个 People 自有服务，读模型与写入路径共用同一事实来源。

#### Risk

- `open()` / `close()` 用 `lockForUpdate()` 需要事务；调用方（`EmploymentService`）已在事务内。
- `archived_to` exclusive 语义必须与读取谓词一致。

#### Verification

```bash
cd backend
../.tools/php/php.exe -l app/Modules/People/Services/EloquentEmploymentArchiveDirectory.php
../.tools/php/php.exe artisan capability:audit
```

---

### Step 3: `EmploymentService` 写入区间

#### Target

- `backend/app/Modules/People/Services/EmploymentService.php::archive()/restore()`

#### Current Behavior

只写/清空 `employments.archived_at/by/reason`。

#### Change

1. 构造注入 `EmploymentArchiveDirectory` 与 `CompanyBusinessDate`。
2. `archive()` 在原有 `forceFill` 之后、`audit->record` 之前插入：

```php
$this->archives->open(
    (int) $employment->id,
    $this->businessDates->today()->value(),
    $actorUserId,
    $reason,
);
```

3. `restore()` 在清空三列之后插入：

```php
$this->archives->close(
    (int) $employment->id,
    $this->businessDates->today()->value(),
    $actorUserId,
    'Restored by management action',
);
```

4. 两条审计事件的 `after` 增加 `archive_period_opened` / `archive_period_closed` 布尔，便于审计追溯。

#### Reason

归档/恢复必须在同一事务内同时维护冗余标记与区间事实，避免两者不一致。

#### Risk

- `CompanyBusinessDate` 由容器解析（`Clock` + `CompanyProfileReader`），无需额外注册。
- 重复归档（已归档再归档）保持幂等：`open()` 检测到未关闭区间直接返回。
- 恢复未归档员工：`close()` 返回 false，不创建错误区间。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never \
  --filter 'test_archive_hides_from_default_list_preserves_history_and_can_be_restored|test_archive_restore_aligns_current_statistics_without_mutating_payroll_history'
```

Expected: PASS，且新增断言见 Step 6。

---

### Step 4: `AsOfQuery` 区间谓词

#### Target

- `backend/app/Shared/Time/AsOfQuery.php`

#### Current Behavior

只有 `whereValidOn()` / `whereKnownAt()`。

#### Change

加入区间谓词（**与 Step 2 的 `archived_to` exclusive 语义一致**）：

```php
use Illuminate\Database\Query\Builder as QueryBuilder;

    /**
     * Exclude rows that were archived on the supplied company business date.
     *
     * The archive fact lives in `employment_archive_periods` (append-only
     * intervals). A row is excluded when an interval covers `$on`:
     * `archived_from <= $on AND (archived_to IS NULL OR archived_to > $on)`.
     *
     * @param  QueryBuilder  $query
     * @return QueryBuilder
     */
    public static function whereNotArchivedOn(
        QueryBuilder $query,
        BusinessDate|string $on,
        string $employmentColumn = 'employments.id',
        string $archiveTable = 'employment_archive_periods',
    ): QueryBuilder {
        $date = $on instanceof BusinessDate ? $on->value() : BusinessDate::from($on)->value();

        return $query->whereNotExists(function (QueryBuilder $sub) use ($date, $employmentColumn, $archiveTable): void {
            $sub->selectRaw('1')
                ->from($archiveTable.' as archive_periods')
                ->whereColumn('archive_periods.employment_id', $employmentColumn)
                ->where('archive_periods.archived_from', '<=', $date)
                ->where(function (QueryBuilder $inner) use ($date): void {
                    $inner->whereNull('archive_periods.archived_to')
                        ->orWhere('archive_periods.archived_to', '>', $date);
                });
        });
    }
```

> 该谓词放在 `Shared/Time` 会引入对 People 表名的知识。若评审认为违反模块边界，可改为在 `People` 模块内提供 `EmploymentArchiveScope` 帮助类；但仓库已有 `AsOfQuery` 作为“有效日期谓词唯一入口”的既有约定，本计划沿用并显式参数化表名。

#### Reason

所有读取链共用同一谓词，杜绝“6 处各写一份日期判断”的不一致。

#### Risk

- `whereNotExists` 需要外层表有可引用的 id 列；`AsOfEmployeeQuery` 的派生表别名是 `employments`，满足。
- SQLite 与 MySQL 都支持 `whereNotExists` + `whereColumn`。
- 该谓词只读，不改变写入。

#### Verification

```bash
cd backend
../.tools/php/php.exe -l app/Shared/Time/AsOfQuery.php
```

---

### Step 5: 六个读模型接入区间谓词

#### Target

1. `backend/app/Modules/People/Queries/AsOfEmployeeQuery.php::scopedQuery()`
2. `backend/app/Modules/People/Services/DepartmentStaffingService.php`（2 处）
3. `backend/app/Modules/People/Services/PositionOccupancyService.php`
4. `backend/app/Modules/People/Services/AssignmentDirectoryService.php`
5. `backend/app/Modules/People/Services/EloquentWorkforceReportingDirectory.php`
6. `backend/app/Modules/People/Services/PeopleDirectoryService.php::employmentSnapshot()`（`archived` 字段改为按 `as_of` 判定）

#### Current Behavior

全部 `whereNull('archived_at')`。

#### Change

**1. `AsOfEmployeeQuery`**：

```php
if (! (bool) ($filters['include_archived'] ?? false)) {
    AsOfQuery::whereNotArchivedOn($query->getQuery(), $on, 'employments.id');
}
```

**2. `DepartmentStaffingService` / `PositionOccupancyService`**（`DB::table` 查询）：

```php
->whereNotExists(fn ($sub) => $sub->selectRaw('1')
    ->from('employment_archive_periods as archive_periods')
    ->whereColumn('archive_periods.employment_id', 'assignments.employment_id')
    ->where('archive_periods.archived_from', '<=', $on)
    ->where(function ($inner) use ($on): void {
        $inner->whereNull('archive_periods.archived_to')->orWhere('archive_periods.archived_to', '>', $on);
    }))
```

**3. `AssignmentDirectoryService`**：同样用 `whereNotExists` 替换 `whereNull('archived_at')` 子查询。

**4. `EloquentWorkforceReportingDirectory`**：`->whereNotExists(...)` 同上。

**5. `PeopleDirectoryService`：新增按 `as_of` 的归档判定方法，不改 `employmentSnapshot().archived` 语义。**

原因：`EmploymentSnapshot.archived` 被 Time/Payroll 的**写入路径**消费（`TimeRequestScope::activeEmployment()`、`LeaveOpeningImportHandler`、`PunchImportHandler`、`BenefitImportHandler`、`CompensationImportHandler`），语义是“当前不可写”。若把它改成 `as_of` 判定，历史日期的导入/排班会因为“当时处于归档区间”被错误拒绝。

因此在 `PeopleDirectory` contract 增加一个显式方法：

```php
/** True when the employment was archived on that business date. */
public function employmentArchivedOn(int $employmentId, string $businessDate): bool;
```

实现（注入 `EmploymentArchiveDirectory`）：

```php
public function employmentArchivedOn(int $employmentId, string $businessDate): bool
{
    return $this->archives->isArchivedOn($employmentId, BusinessDate::from($businessDate)->value());
}
```

`employmentSnapshot().archived` **保持** `$employment->archived_at !== null`（当前状态），供写路径继续使用。

消费方按需迁移：
- **写路径**（Time/Payroll 导入、排班、请假申请）继续用 `snapshot.archived` = “当前是否归档”。
- **历史只读查询**（如需判断某 `as_of` 是否归档）调用 `employmentArchivedOn()`。

本计划**不修改** Time/Payroll 任何调用点；它们的语义不变，因此无回归风险。

> 为减少重复，可在 People 模块内新增 `EmploymentArchiveScope::whereNotArchived(QueryBuilder $query, string $on, string $employmentColumn)`，各处调用它；本计划允许这一处小抽象（只包装 Step 4 谓词）。

#### Reason

6 条读取链必须给出一致答案；`archived` 字段也必须按 `as_of` 而非“当前状态”返回，否则薪资/考勤读取历史快照会误判。

#### Risk

- `EmploymentSnapshot.archived` 保持“当前状态”语义，Time/Payroll 写入路径不受影响；历史归档判定通过新增的 `employmentArchivedOn()` 显式获取。
- `include_archived=1` 时跳过谓词，保持显式查看语义。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never \
  --filter 'EmployeeCrudTest|EmployeeExportTest|AsOfQueryTest|DepartmentHeadcountTest|DepartmentApiTest|PositionStaffProjectionTest|ProjectionIdentityTest|DashboardConsistencyTest|DashboardPanelsTest|AssignmentTimelineTest'
```

---

### Step 6: BUG-0012 回归（含多次归档/恢复）

#### Target

- `backend/tests/Feature/People/EmployeeCrudTest.php`
- `backend/tests/Feature/Organization/DepartmentHeadcountTest.php`
- `backend/tests/Feature/Reporting/ProjectionIdentityTest.php`

#### Current Behavior

只断言“归档后当前为 0、`include_archived=1` 可见”；没有历史区间断言。

#### Change

新增（`EmployeeCrudTest`）：

```php
public function test_archive_intervals_preserve_history_across_archive_restore_archive(): void
{
    $scenario = $this->scenario();
    $org = $scenario->orgUnit('ARCH-INTERVAL');
    $employment = $scenario->employment($scenario->person(), 'ARCH-INTERVAL-001');
    $scenario->assignment($employment, $org);

    // Archive on 2026-11-23.
    $this->clock->set('2026-11-23T01:00:00Z');
    $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic first archive'])->assertOk();

    // Restore on 2026-11-27.
    $this->clock->set('2026-11-27T01:00:00Z');
    $this->postJson('/v1/employees/'.$employment->id.'/restore')->assertOk();

    // Re-archive on 2026-12-01.
    $this->clock->set('2026-12-01T01:00:00Z');
    $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic second archive'])->assertOk();

    $visible = fn (string $date): int => (int) $this->getJson('/v1/employees?as_of='.$date)
        ->assertOk()->json('data.total');

    // Before the first archive: visible.
    $this->assertSame(1, $visible('2026-11-22'));
    // Inside the first archived interval: hidden.
    $this->assertSame(0, $visible('2026-11-23'));
    $this->assertSame(0, $visible('2026-11-26'));
    // After restore, before the second archive: visible again.
    $this->assertSame(1, $visible('2026-11-27'));
    $this->assertSame(1, $visible('2026-11-30'));
    // Second archived interval: hidden.
    $this->assertSame(0, $visible('2026-12-01'));
    $this->assertSame(0, $visible('2026-12-31'));

    $this->assertDatabaseCount('employment_archive_periods', 2);
    $this->assertDatabaseHas('employment_archive_periods', [
        'employment_id' => $employment->id,
        'archived_from' => '2026-11-23',
        'archived_to' => '2026-11-27',
    ]);
    $this->assertDatabaseHas('employment_archive_periods', [
        'employment_id' => $employment->id,
        'archived_from' => '2026-12-01',
        'archived_to' => null,
    ]);
}
```

新增（`DepartmentHeadcountTest`）：

```php
public function test_department_staffing_follows_archive_intervals(): void
{
    $scenario = $this->scenario();
    $unit = $scenario->orgUnit('ARCH-HC-INTERVAL');
    $employment = $scenario->employment($scenario->person(), 'ARCH-HC-INTERVAL-001');
    $scenario->assignment($employment, $unit);

    $staffed = fn (string $date): int => (int) $this->getJson(
        "/v1/departments/staffing?as_of={$date}&org_unit_id={$unit->id}"
    )->assertOk()->json('data.items.0.staffed');

    $this->assertSame(1, $staffed('2026-11-22'));

    $this->clock->set('2026-11-23T01:00:00Z');
    $this->deleteJson('/v1/employees/'.$employment->id, ['reason' => 'Synthetic staffing interval'])->assertOk();
    $this->assertSame(0, $staffed('2026-11-23'));

    $this->clock->set('2026-11-27T01:00:00Z');
    $this->postJson('/v1/employees/'.$employment->id.'/restore')->assertOk();

    // The archived interval stays closed; the historical date must still be 0.
    $this->assertSame(0, $staffed('2026-11-25'));
    $this->assertSame(1, $staffed('2026-11-27'));
    $this->assertSame(1, $staffed('2026-12-02'));
}
```

新增（`ProjectionIdentityTest`）：

```php
public function test_workforce_projection_respects_archive_intervals(): void
{
    $ids = $this->seedSyntheticWorkforce();
    $employment = Employment::query()->whereKey((int) $ids['employment_a1_id'])->firstOrFail();
    $builder = app(ProjectionBuilder::class);

    $builder->rebuild('2026-11-23');
    $before = ProjectionRow::query()
        ->where('business_date', '2026-11-23')
        ->where('source_projection', 'workforce')
        ->where('metric_code', 'headcount')
        ->count();

    $this->clock->set('2026-11-23T01:00:00Z');
    $employment->forceFill(['archived_at' => $this->clock->now()])->save();
    app(\App\Modules\People\Contracts\EmploymentArchiveDirectory::class)
        ->open((int) $employment->id, '2026-11-23', 10, 'Synthetic projection archive');

    $builder->rebuild('2026-11-23');
    $this->assertSame($before - 1, ProjectionRow::query()
        ->where('business_date', '2026-11-23')
        ->where('source_projection', 'workforce')
        ->where('metric_code', 'headcount')
        ->count());

    $builder->rebuild('2026-11-22');
    $this->assertSame($before, ProjectionRow::query()
        ->where('business_date', '2026-11-22')
        ->where('source_projection', 'workforce')
        ->where('metric_code', 'headcount')
        ->count());
}
```

#### Reason

不只验证“归档前 vs 归档后”，而是验证**区间**语义：多次归档、恢复后历史仍如实、再归档正确。

#### Risk

- `clock->set` 必须在调用 API 前，归档业务日取 `CompanyBusinessDate::today()`。
- 测试间 `RefreshDatabase` 隔离，区间表每例清空。
- `assertDatabaseCount` 依赖 Step 1 迁移已应用。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never \
  --filter 'test_archive_intervals_preserve_history_across_archive_restore_archive|test_department_staffing_follows_archive_intervals|test_workforce_projection_respects_archive_intervals'
```

Expected: 首次 FAIL（无区间表/未接入），Step 1–5 后 PASS。

---

### Step 7: BUG-0024 培训场次时区回归

（内容与已验证探针一致，生产代码不改）

```ts
describe('training session local-time contract', () => {
  it('submits a company-zone RFC3339 instant instead of the raw HH:mm wall clock', async () => {
    mockReads()
    const wrapper = await mountAt('/training?tab=sessions')
    useSessionStore().$patch({ principal: { userId: 1, tenantTimezone: 'Asia/Shanghai' } as never })
    await flushPromises()

    await wrapper.get('[data-testid="training-session-create"]').trigger('click')
    await flushPromises()

    const panel = wrapper.getComponent({ name: 'TrainingSessionsPanel' })
    const datePickers = panel.findAllComponents({ name: 'BusinessDatePicker' })
    expect(datePickers).toHaveLength(2)
    datePickers[0]!.vm.$emit('update:modelValue', '2026-12-10')
    datePickers[1]!.vm.$emit('update:modelValue', '2026-12-10')

    const timePickers = panel.findAllComponents({ name: 'ElTimePicker' })
    expect(timePickers).toHaveLength(2)
    timePickers[0]!.vm.$emit('update:modelValue', '09:00')
    timePickers[1]!.vm.$emit('update:modelValue', '11:00')
    await flushPromises()

    resource.post.mockResolvedValueOnce(sessionRaw({ starts_at: '2026-12-10T01:00:00Z', ends_at: '2026-12-10T03:00:00Z' }))
    await wrapper.get('[data-testid="training-session-submit"]').trigger('click')
    await flushPromises()

    expect(resource.post).toHaveBeenCalledWith(
      '/v1/training/sessions',
      expect.objectContaining({
        starts_on: '2026-12-10',
        ends_on: '2026-12-10',
        starts_at: '2026-12-10T01:00:00.000Z',
        ends_at: '2026-12-10T03:00:00.000Z',
      }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    )
    const payload = resource.post.mock.calls[0]?.[1] as Record<string, unknown>
    expect(payload.starts_at).not.toBe('09:00')
    expect(payload.ends_at).not.toBe('11:00')
    wrapper.unmount()
  })
})
```

#### Verification

```bash
cd frontend
pnpm exec vitest run tests/unit/TrainingWorkspaceTabs.spec.ts
```

Expected: PASS；临时改回 `` `${date}T${time}:00Z` `` 必须 FAIL。

---

### Step 8: 迁移与数据重建

#### Target

- 新增：`backend/database/migrations/2026_12_09_000200_backfill_employment_archive_periods.php`
- 修改：`backend/app/Modules/Platform/Demo/Services/DemoSeeder.php::reset()`（清理区间表）
- 视需要修改：`backend/app/Modules/People/Commands/SeedPeopleDemoCommand.php`（若演示数据直接写 `archived_at`，改为同时写区间）

#### Current Behavior

- 现有 `employments.archived_at` 非空的行没有对应区间记录；迁移后这些员工会被读模型判为“未归档”。
- `DemoSeeder::reset()` 只清 `migration_*` / `demo_datasets` / `feature_flags`，**不会清理新表**，重建后区间会残留。

#### Change

**1. 回填迁移**（一次性把现存 `archived_at` 转成区间，保证升级不丢语义）：

```php
<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $timezone = (string) (DB::table('company_profile')->value('timezone') ?? 'Asia/Shanghai');

        DB::table('employments')
            ->whereNotNull('archived_at')
            ->orderBy('id')
            ->chunkById(200, function ($rows) use ($timezone): void {
                foreach ($rows as $row) {
                    $businessDate = \Carbon\CarbonImmutable::parse(
                        (string) $row->archived_at,
                        'UTC',
                    )->setTimezone($timezone)->format('Y-m-d');

                    DB::table('employment_archive_periods')->insertOrIgnore([
                        'employment_id' => (int) $row->id,
                        'archived_from' => $businessDate,
                        'archived_to' => null,
                        'archived_by' => (int) ($row->archived_by ?? 0),
                        'archive_reason' => (string) ($row->archive_reason ?? 'Backfilled from employments.archived_at'),
                        'recorded_at' => (string) $row->archived_at,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            });
    }

    public function down(): void
    {
        // Forward-only data migration: the table itself is dropped by Step 1's down().
    }
};
```

**2. `DemoSeeder::reset()` 增加清理（修正事实）**：

`DemoSeeder::reset()` 只删除 `migration_shadow_rows` / `migration_runs` / `staging_rows` / `demo_datasets` / `feature_flags`，**不删除任何业务表**，因此不能靠它清理区间。

正确做法：`reset()` 只负责它已有职责，**额外**清空区间表（区间是派生的、可重建的事实）：

```php
// Archive intervals are derived facts rebuilt by the People seed; clearing
// them keeps `demo:reset` honest without touching employment history.
$deleted += DB::table('employment_archive_periods')->delete();
```

同时必须清空 `employments.archived_at/by/reason`，否则 `demo:seed` 的幂等 upsert 会保留旧的归档标记：

```php
DB::table('employments')->update([
    'archived_at' => null,
    'archived_by' => null,
    'archive_reason' => null,
]);
```

> 这一步会改变“reset 不动业务表”的既有行为，属于**有意的范围调整**：归档派生事实与 `archived_at` 冗余标记必须成对重建，否则模型自相矛盾。若评审不同意，替代方案是新增独立命令 `people:rebuild-archive-periods`，本计划默认采用前者（更少概念、更少命令）。

**3. `SeedPeopleDemoCommand`**：若它设置 `archived_at`，改为同时调用 `EmploymentArchiveDirectory::open()`，保证 seed 数据区间一致。

#### Reason

- 回填保证升级后现有归档员工语义不变（否则会突然“复活”）。
- `demo:reset` 必须清新表，否则重建后残留区间会把新员工误判为已归档。

#### Risk

- 回填用 `insertOrIgnore` 需表上有唯一约束才能幂等；若无，重复执行会插入重复区间。因此**同时**在 Step 1 迁移中加唯一索引 `(employment_id, archived_from)`。
- `archived_at` 是 UTC timestamp，必须转公司时区再取日期，不能用 `substr()`。
- 预发布可直接 `demo:reset` 重建；回填只影响“升级不重建”的场景。

#### Verification

```bash
cd backend
../.tools/php/php.exe artisan migrate --env=testing 2>&1 | tail -5
../.tools/php/php.exe artisan demo:reset --force
../.tools/php/php.exe artisan demo:seed --live
../.tools/php/php.exe artisan demo:verify
```

Expected: 迁移应用；`demo:verify` 输出 `PASS`；`employment_archive_periods` 行数与 `employments where archived_at is not null` 一致（重建前检查）。

---

### Step 9: 24 缺陷全量复跑 + 静态门禁

#### Target

- §5 表格全部命令。
- Pint / PHPStan / capability / arch / typecheck / lint / build / OpenAPI。

#### Verification

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never \
  --filter 'NoticeGovernanceTest|TimeEndpointsTest|BindingValidityHttpTest|ExportReauthorizationTest|AttendanceRecalculationTest|ProjectionIdentityTest|V27RoleAssigneeTest|CsrfTest|AuthenticatedUnsafeRouteProtectionTest|IdempotencyHttpTest|OpenApiSchemaContractTest|IamCommandsTest|EmployeeDocumentTest|AllowedActionResolverTest|ClosedExportReceiptTest|EmployeeCrudTest|DepartmentHeadcountTest|AssignmentTimelineTest'
../.tools/php/php.exe vendor/bin/pint --test
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
../.tools/php/php.exe artisan capability:audit
../.tools/php/php.exe artisan arch:test
../.tools/php/php.exe artisan migrate:fresh --env=testing
```

```bash
cd frontend
pnpm typecheck
pnpm lint
pnpm run build
pnpm exec vitest run
```

```bash
cd ..
pnpm openapi:check
pnpm actions:check
node deploy/scripts/openapi-lint.mjs
```

Expected: 全 PASS；真实 MySQL/worker/浏览器矩阵 `NOT RUN`。

---

### Step 10: 报告 §25

```markdown
## 25. 2026-12-09 24 条缺陷闭环 + 归档区间模型

本节只追加当前证据，不覆写第 15–24 节历史复现。

### 25.1 结论

24 条缺陷全部闭环。归档从单时间戳改为 append-only 区间事实
（`employment_archive_periods`），当前与历史口径一致且可追溯多次归档/恢复。

### 25.2 BUG-0012

- 归档区间 `[archived_from, archived_to)`；`archived_to` 为空表示仍归档。
- 员工列表/导出/部门在编/岗位占用/任职目录/workforce 投影统一按区间判定。
- 回归：`EmployeeCrudTest::test_archive_intervals_preserve_history_across_archive_restore_archive`、
  `DepartmentHeadcountTest::test_department_staffing_follows_archive_intervals`、
  `ProjectionIdentityTest::test_workforce_projection_respects_archive_intervals`。

### 25.3 BUG-0024

- 生产修复已在 `b921d380`；组件回归 `TrainingWorkspaceTabs.spec.ts` 锁定 Asia/Shanghai 09:00 → `2026-12-10T01:00:00.000Z`。
- 真实浏览器回归 NOT RUN。

### 25.4 其余 22 条

见 §5 状态表；均有自动化回归，本轮已实际执行。
```

---

## 4. Changed Files Tracking

| File | Action | Reason |
| ---- | ------ | ------ |
| `backend/database/migrations/2026_12_09_000100_create_employment_archive_periods.php` | Add | 归档区间事实表 |
| `backend/database/migrations/2026_12_09_000200_backfill_employment_archive_periods.php` | Add | 回填现存 archived_at 为区间 |
| `backend/app/Modules/People/Models/EmploymentArchivePeriod.php` | Add | 区间模型 |
| `backend/app/Modules/People/Contracts/EmploymentArchiveDirectory.php` | Add | 区间读写契约 |
| `backend/app/Modules/People/Services/EloquentEmploymentArchiveDirectory.php` | Add | 区间读写实现 |
| `backend/app/Modules/People/Providers/PeopleServiceProvider.php` | Modify | 绑定区间契约 |
| `backend/app/Modules/Platform/Demo/Services/DemoSeeder.php` | Modify | `reset()` 清理区间表 |
| `backend/app/Modules/People/Services/EmploymentService.php` | Modify | 归档/恢复写区间 |
| `backend/app/Shared/Time/AsOfQuery.php` | Modify | 新增区间谓词 |
| `backend/app/Modules/People/Queries/AsOfEmployeeQuery.php` | Modify | 列表/导出按区间 |
| `backend/app/Modules/People/Services/DepartmentStaffingService.php` | Modify | 部门在编按区间 |
| `backend/app/Modules/People/Services/PositionOccupancyService.php` | Modify | 岗位占用按区间 |
| `backend/app/Modules/People/Services/AssignmentDirectoryService.php` | Modify | 任职目录按区间 |
| `backend/app/Modules/People/Services/EloquentWorkforceReportingDirectory.php` | Modify | workforce 投影按区间 |
| `backend/app/Modules/People/Contracts/PeopleDirectory.php` | Modify | 新增 `employmentArchivedOn()` 契约方法 |
| `backend/app/Modules/People/Services/PeopleDirectoryService.php` | Modify | 新增 `employmentArchivedOn()`，保持 `snapshot.archived` 当前语义 |
| `backend/tests/Feature/People/EmployeeCrudTest.php` | Modify | 区间历史回归 |
| `backend/tests/Feature/Organization/DepartmentHeadcountTest.php` | Modify | staffing 区间回归 |
| `backend/tests/Feature/Reporting/ProjectionIdentityTest.php` | Modify | 投影区间回归 |
| `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts` | Modify | BUG-0024 回归 |
| `docs/testing/后台管理系统全量测试与缺陷审计报告.md` | Modify | 追加 §25 |

---

## 5. 24 条缺陷处置矩阵

> 基线实测（2026-12-09）：后端 `159 tests / 1000 assertions` PASS；前端 `8 files / 91 tests` PASS。
> 除 BUG-0012 / BUG-0024 外，其余 22 条已有回归并通过。

| # | 缺陷 | 生产实现 | 回归 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | BUG-0001 主管报表页空白 | `RolePageAssignmentCatalog` + `ReportsPage` + `DepartmentPicker` 403 降级 | `ReportingWorkspace.spec.ts` | `PASS (regression)`；e2e `NOT RUN` |
| 2 | BUG-0002 MANAGED 无主体选择器 | `LeaveWorkspacePage.hasManagedSubject` | `leaveWorkspaceTabs.spec.ts` | `PASS (regression)`；e2e `NOT RUN` |
| 3 | BUG-0003 仪表盘重复请求 | `stores/app.ts` 壳层不读 dashboard | `ReportingWorkspace.spec.ts:503-525` | `PASS (regression)` |
| 4 | BUG-0004 中文公告 500 | `preg_split('/\R/u')` | `NoticeGovernanceTest` | `PASS (regression)` |
| 5 | BUG-0005 负余额符号 | `LeaveController::balancePayload` 去 `abs` | `TimeEndpointsTest` | `PASS (regression)` |
| 6 | BUG-0006 UI 门控 | `ActionGate` 能力×UI grant | `v27ActionGate.spec.ts` 等 | `PASS (regression)` |
| 7 | BUG-0007 登录英文报错 | `LoginView` + `errorCopy(login)` | `LoginView.spec.ts` | `PASS (regression)` |
| 8 | BUG-0008 角色有效期 | `RoleValidityLimitService` + `UserRoleDrawer` | `BindingValidityHttpTest` | `PASS (regression)` |
| 9 | BUG-0009 导出 auth_version | `ExportJobRunner` live version | `ExportReauthorizationTest` | `PASS (regression)` |
| 10 | BUG-0010 考勤重算空 202 | `AttendanceRecalculationService` + Job | `AttendanceRecalculationTest` | `PASS (regression)` |
| 11 | BUG-0011 headcount 覆盖 | `ProjectionBuilder` identity + migration | `ProjectionIdentityTest` | `PASS (regression)` |
| 12 | BUG-0012 归档仍在编 | 区间表 + 6 读模型 | `EmployeeCrudTest` / `DepartmentHeadcountTest` / `ProjectionIdentityTest` | **FIXED (this plan)** |
| 13 | BUG-0013 入职无主管 | `EmployeeCreateDrawer` + `LifecycleValidator` | `employeeOnboardingManager.spec.ts` + Lifecycle tests | `PASS (regression)` |
| 14 | BUG-0014 自审批/歧义 | `IamAssigneeDirectory` + `CaseService` | `V27RoleAssigneeTest` | `PASS (regression)` |
| 15 | BUG-0015 CSRF/幂等 | 路由 + 契约扫描 | `CsrfTest` / `IdempotencyHttpTest` / `AuthenticatedUnsafeRouteProtectionTest` | `PASS (regression)`；攻击面 `NOT RUN` |
| 16 | BUG-0016 OpenAPI 导出字段 | OpenAPI alias + 控制器 | `OpenApiSchemaContractTest` | `PASS (regression)` |
| 17 | BUG-0017 悬空 EMPLOYEE 角色 | `SeedDemoCommand` | `IamCommandsTest` | `PASS (regression)` |
| 18 | BUG-0018 公告作者/时间 | `NoticeMetadataPresenter` | `NoticeGovernanceTest` | `PASS (regression)` |
| 19 | BUG-0019 员工文件死链 | `document-files` + files tab | `EmployeeDocumentTest` | `PASS (regression)`；e2e `NOT RUN` |
| 20 | BUG-0020 薪资动作 SOD | `ObjectAllowedActionResolver` | `AllowedActionResolverTest` + `payrollAllowedActions.spec.ts` | `PASS (regression)` |
| 21 | BUG-0021 发布后按钮 | `PayrollActionBar` 用 `allowedActions` | `payrollAllowedActions.spec.ts` | `PASS (regression)` |
| 22 | BUG-0022 CLOSED 导出 500 | `PayrollExportArtifact` | `ClosedExportReceiptTest` | `PASS (regression)` |
| 23 | BUG-0023 培训目录 422 | `training/api.ts` `include_archived: 0` | `TrainingWorkspaceTabs.spec.ts` | `PASS (regression)` |
| 24 | BUG-0024 培训场次时区 | `TrainingSessionsPanel` `localDateTimeToUtc` | 新增 `TrainingWorkspaceTabs.spec.ts` 用例 | **FIXED (this plan)** |

---

## 6. Verification Checklist

### 归档区间（BUG-0012）

- [ ] `employment_archive_periods` 表创建，`archived_to` exclusive。
- [ ] 归档开区间，恢复闭区间，重复归档幂等，恢复未归档不建区间。
- [ ] 多次归档：`[11-23,11-27)` + `[12-01,∞)`，各日判定符合 §1.3。
- [ ] 列表/导出/部门/岗位/任职目录/workforce 六链同 `as_of` 一致。
- [ ] `PeopleDirectory::employmentArchivedOn($id, $on)` 按区间判定；`snapshot.archived` 仍为当前状态。
- [ ] `include_archived=1` 仍显式返回归档行。
- [ ] `demo:reset && demo:seed --live && demo:verify` PASS。

### 培训时区（BUG-0024）

- [ ] `2026-12-10 09:00` Asia/Shanghai → `2026-12-10T01:00:00.000Z`。
- [ ] 不含裸 `09:00`。
- [ ] 回退 `localInstant` 时用例 FAIL。

### 24 条整体

- [ ] §5 24 行状态均为 `PASS (regression)` / `FIXED (this plan)`。
- [ ] Step 9 命令全部实际执行并记录。

### Build / Lint / Typecheck

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm run build`
- [ ] `vendor/bin/pint --test`
- [ ] `phpstan analyse`
- [ ] `openapi-lint.mjs`、`pnpm openapi:check`、`pnpm actions:check`

### 其他门禁

- [ ] `php artisan capability:audit`
- [ ] `php artisan arch:test`
- [ ] `php artisan migrate:fresh --env=testing`

---

## 7. Plan Adjustment

> 执行中发现影响范围扩大、原 Plan 不准确或需修改额外文件时，暂停并在此记录。

- 原计划：
- 新发现：
- 为什么需要调整：
- 新增修改范围：

---

## 8. Execution Log

### Step N Completed

Modified:

- `path/to/file`

Changes:

- 修改内容

Reason:

- 修改原因

Verification:

- 命令与结果

---

## 9. Final Report Template

# Implementation Result

## Changed Files

| File | Change |
| ---- | ------ |

## Completed Steps

## Verification Result

## Remaining Risks

## Final Summary
