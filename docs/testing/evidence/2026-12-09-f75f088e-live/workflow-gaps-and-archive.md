# 归档员工历史与流程缺漏（f75f088e 源码审计）

Commit `f75f088e43251a6ac4fbe4cf64c8c599081c5391`，项目业务范围单公司。**本轮不执行请求/浏览器/DB/重置命令；所有真实证据 = NOT RUN / BLOCKED。** 本文从当前代码重建可验历史事实与指定 workflow gaps；旧测试和以前主报告仅为查找样例，绝不继承 PASS。

## X01：员工「档案归档」不是离职、账号删除或档案 purge

员工目录的 `DELETE /v1/employees/{employmentId}` 由 `people.employee.archive` 授权；恢复 `POST .../restore` 用独立 `people.employee.restore` 授权（两者同时还核 MFA step-up/scope）。UI 以 `[data-testid=employee-filter]` 中的 `包含已归档`、`[data-testid=employee-row-<employment_id>]`、行内 `employee-archive` / `employee-restore` 对照名单与档案（恢复在默认列表中隐藏）。预期正反与业务日期不能用今天以外的墙钟猜。

`EmploymentService` archive 独占事务锁：只向 employment 写当前 `archived_at/by/reason`、追加 `employment_archive_periods` 开区间和审计；restore 清当前投影字段并关闭最近 open interval（写 `restored_by/reason`）和 `people.employee.restored` audit，不删除 Employee/Person/employment、Assignment、文件/合同、IAM link/user、workflow/payroll/time 账本/审计。不关闭 assignment/terminate employment/撤 session 与离职不是一回事。迁移把 legacy `archived_at` 按公司 profile timezone 从 UTC 转为 `archived_from` open interval（区间历史只可从此后可靠重建；不能为更老历史推导多次归档）。

`employment_archive_periods` schema 有唯一 `(employment_id, archived_from)`，`archived_to` 开区间采用半开 `[from,to)`（即 `from <= as_of && (to IS NULL || to > as_of)`）；同一就业在**公司业务同一天** restore 再归档会撞唯一键，不能当重复有效区间强测；须用不同业务日模拟生命周期。Reset archive periods artisan 命令会 DELETE intervals 并清空全体 employees 当前归档字段，**只在预发布/演示数据重建、获批且重新种子时**执行；不可用于生产或本轮 cleanup，属于破坏审计的危险数据 reset，不推荐。

### 当前核对面及静态风险

| 面/下游 | 源码实现 | 本轮预期/界限 |
|---|---|---|
| 员工列表、导出 | `EmployeeController::index/export` → `AsOfEmployeeQuery::paginate/exportRows`，`include_archived` 默认 false；显式 true 暴露 permitted archived rows + actor/reason。query 同时使用 employment 有效区间和 archive 半开日期谓词。导出字段和筛选固定。 | 读当前日期与不同 interval 前/当天/恢复当天/复归第二段；列表和导出 total/ID 必须一致；漏掉 archived `archived_by/reason` 只能算字段/权限规则确认，不导出 P3 档案字段。只读时 R0，但真实 export 会审计或写 report/temp file，不能承诺 filesystem 完全无写。 |
| 单 employee detail、附件/合同 | `EmployeeController::show` 当前按 employment `valid_from/valid_to` 与 read scope 取行；**不显式按 as-of 排除或标记归档**。`detail` 在当前固定 as-of 参数中组装 person/terms/assignment；档案文件与合同保留。Profile API test 明确 archive 后仍可读取 historical documents。 | detail 对 archived employment 按路由/read-scope 仍能 200，不代表是否在该日 active；报告要显式用 `archived_at` vs as-of interval，不可拿 detail 仍在当作“复活”。员工直接访问详情若 500（当前同类 live finding 由主代理报告）记实际 FAIL 而非正常 deny；只读取失败不授权再去写。 |
| 部门总员额/成员、岗位编制与在岗 | People `DepartmentStaffingService` / `PositionOccupancyService` 对 effective assignment 与 `employment_archive_periods` 用相同半开排除；`AssignmentDirectoryService::positionIncumbents/occupant`、`EloquentWorkforceReportingDirectory::rows` 和 `AsOfEmployeeQuery` 用共享 `AsOfQuery::whereNotArchivedOn`；部门 snapshot 和 position payload 从 People contract 取数。 | 在归档期间当前员工从 as-of directory/headcount/occupancy/workforce report 缺席，但历史 employment、Assignment、编制目录行仍在。restore 只在 `restored_on` 当天重新呈现在默认 current list/岗位计数；**不补写/更改 assignment**。跨不同区间对比身份/计数，岗位 active status 不能因 vacancy 变化自动 disable。 |
| 旧工资与报表快照 | Payroll InputSnapshot immutable, `Reporting/ProjectionIdentityTest` 覆盖 archive 后 projection fingerprint /历史 workforce 日。Payroll input 的已存 `payload_json/source_hash`、发放工资和 YTD不由 archive reset/rebuild 重新计算。 | 新 archive 状态可过滤当前 workforce/view；旧发薪、发票、报表/审计和人事附件必须仍可追溯。导出/Payroll 重新生成是新查询，按数据日期、源快照、有效期区分；不能宣称重新导出一定复现已保存 artifact。 |
| 写入可用状态 | `PeopleDirectoryService::employmentSnapshot` 的 `archived` 有意代表“当前 archived_at 是否非 null”，不代表请求的历史日 archived；新 `employmentArchivedOn(id,date)` 才按历史 interval。Import/schedule/write guards继续用 current flag。 | 用历史归档日还原旧用途时，不要因 `as_of` 旧日期把当前已归档人错误开放到新导入/排班/福利/薪酬写入；这属于另一个 write negative，不能借历史视图绕过。 |

### 基线回归资产（存在 ≠ 本轮验证）

- `backend/tests/Feature/People/EmployeeCrudTest.php`：首次 archive/restore 当前标记 + 两份审计；`include_archived` 显式打开；复归多区间测试用有间隔的日期验证 `[2026-11-23,2026-11-27)` 与从 `2026-12-01` 的第二 open period；员工目录 11/22→1，11/23/11/26→0，11/27/11/30→1，12/1→0。注意旧示例日期只是 test clock，不是本次真业务日。
- 同测试 `test_archive_restore_aligns_current_statistics_without_mutating_payroll_history` 预期 archive 时 dept headcount/members、position occupancy/incumbents、workforce reporting 1→0，restore 0→1；核原 `PayrollInputSnapshot` 原字段 hash 不变、Assignment 有效期 `9999-12-31` 不变。`test_archive_excludes_current_incumbents_but_preserves_secondment_history` 排除岗位现任但仍可查 secondment/source occupant。`test_include_archived_is_an_explicit_opt_in` 说明默认筛除。
- `backend/tests/Feature/Organization/DepartmentHeadcountTest.php::test_department_staffing_follows_archive_intervals`、`Organization/PositionStaffProjectionTest.php`、`Reporting/ProjectionIdentityTest.php::test_workforce_projection_respects_archive_intervals` + `test_archived_employment_disappears_from_current_workforce_projection`，以及 `People/EmployeeProfileApiTest.php::test_archived_employee_keeps_historical_documents_readable` 覆盖相关 projections/文件语义。
- 当前真实浏览器没有查到覆盖 employee archive/restore 的 `frontend/tests/e2e/real/*`；UI controls 属实现路径证据，unit 不替代真实 UI/权限验证。`[0m` 本轮没有任何 UI 点击或调用。

## X02：旧 W 编号和主报告 MC 不能混用

`docs/testing/_inventory_workflows.md` 定义 W01 lifecycle/W02 contract/W03 leave/W04 overtime/W05 travel/W06 attendance close/W07 payroll/W08 recruitment/W09 training/W10 performance/W11 notice/W12 IAM。其 MC01–MC18 属推荐的新整合验收闭环。

`docs/testing/后台管理系统全量测试与缺陷审计报告.md` 早前 MC01–MC16 是另一套：旧 MC02→leave 而不是新 MC02→first payroll；旧 MC03→公告而不是新 MC03→confirmation；旧 MC04→archive/history，而不是新 MC04→movement; 旧 MC05→report export; 旧 MC06→IAM; 旧 MC07→角色→页面；旧 MC08→dashboard/contract expiry; 旧 MC09→attendance/time/payroll; 旧 MC10→recruitment; 旧 MC11→training; 旧 MC12→performance; 旧 MC13→contract; 旧 MC14→overtime/travel; 旧 MC15→notification; 旧 MC16→full payroll. 对新 MC-17/18 没有旧编号。编号对不上是一种项目 sign-off 报告可追溯性缺陷；不得把旧表里归档的测试案例结果/实测样本、`PASS`、bug status 移到对应新 MC 当本基线证据。以本目录三份文件为新 ID 指针，仍 Not Run。

## X03–X10：当前源码/计划暴露的缺漏和边界

| ID | 静态证实差异/盲点 | 未来可验条件；不能做的事 | 关键源和断言 |
|---|---|---|---|
| X03 Performance appeal 仅能开启，没有已落实结案 effect | `PerformanceService` 建 `PerformanceAppeal(OPEN)`/`review=APPEALED` 与 Case；当前 Workflow template `workflow.noop`，Talent provider 未注册 appeal effect。正反链不能承诺 manager 决议后 `APPROVED/CLOSED` 或 review 回 ACTIVE；需产品/代码明确处置后以新版本测试。 | 仅观测真实 Case/Decision 与 appeal 仍 `OPEN/APPEALED` 可以证状态差异；不可伪造“申诉已处理”结果。 | `docs/testing/_inventory_workflows.md` §W10 / `backend/app/Modules/Talent/Providers/TalentServiceProvider.php` / `backend/app/Modules/Talent/Services/PerformanceService.php` / `backend/tests/Feature/Lifecycle/PerformanceAppealTest.php`。 |
| X04 薪资→通知是 afterCommit 单向 best effort | Payroll 发布 commit 后 notifier 异常仅 `report()`，工资发布不可回滚；不持久化可证明 outbox receipt、或将通知和工资发布做成强原子事务。publish/mark-paid 两种顺序需 separately verify payslip.status 与已注册 disbursement；页面显示“已通知”不能单凭 run published 推断。 | 核 notification recipient/receipt/attempt/retry；未发送为单独失败，不能重复发布或重发整工资；不开真实派送队列。 | `Payroll/Services/PayrollPublicationEventBridge.php:12–41`、`Engagement/Services/PayslipNotificationService.php`、`Payroll/Services/ApprovalService.php`、`Engagement/NotificationDeliveryAndRevocationTest.php`。 |
| X05 培训 datetime 与时区采集 | 新 defect-plan 收尾中存在培训 datetime-local→UTC/明确 IANA timezone 的修复目标；同一个机器/日期的浏览器 default timezone 不能当公司业务时区。单个 Training unit Test 的日期序列化不证明浏览器 round-trip DST/non-SG。 | 能安全时才用预置测试 session 做 non-writing edit-view/read；若落地保存即影响 attendees/downstream 应 R3。记录 local string、tzid、offset、API UTC instant/raw `Intl` input；没有当前基线 real multi-zone 证据则标 Not Run。 | `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`（日期回归测试存在，但这轮未运行）、`backend/tests/Feature/Talent/TrainingLifecycleTest.php`、计划 `2026-12-09-24-defect-closure-implementation-plan.md` BUG-0024。 |
| X06 离职 effect 取消导出的接口是 Null no-op | `offboard` 调 `ExportTaskCanceller` port，不表示已有排队报告/私有文件被删除或取消；导出完成检查/下载另按 auth_version 重认证保护，completed artifact 可能继续有存档 retention。工资币种/假期余额 source 的不可混同要求同前。 | 测试隔离 pending export job 的 actor/scope/auth_version 与文件状态 before/after；未实现真实 canceller 则标 unsupported，不要宣称清空 export；不删文件。 | `Lifecycle/Providers/LifecycleServiceProvider.php`、`Lifecycle/EffectHandlers/OffboardEffectHandler.php`、`Reporting/{Services/ExportService,Services/ExportJobRunner}.php`、`Reporting/ExportReauthorizationTest.php`。 |
| X07 导入只可按已注册 domain handler 逐型闭环，不能泛化成 MC17 跨 Payroll | MC17 是需求/审计矩阵，不意味着专

## X11：主代理建议的 synthetic position 状态流（仅静态候选）

主代理报告 positions=0、已有 18 employment / 20 assignments / 7 IAM users；Employee detail 的 HR 只读流程报 500。此子代理未读线上数据库/browser，也未增建岗位、employee 或用户；这些数字是转述而非本轮验证。若 lead 已获授权、该静态候选对其环境有益，可以不选到任何现有人员的唯一 code，使用部署后确认为可选的普通部门 picker 值：`

1. `/hr/positions` → `[data-testid=position-create]` → `[data-testid=position-form-drawer]`。填只针对本次合成对象的 code/title（如果页面需要部位才选现有可见且可合法管理的部门；无合格部门或 scope 不明则停，不先建组织）、合法生效日、headcount，提交 `[data-testid=position-save]`。
2. 对指定 unique code 搜 `[data-testid=position-filter-q]`、筛选 `[data-testid=position-filter-status]`，`SearchPanel` 为 `[data-testid=position-filter]`；明确 exact ID 后从该行进入唯一 detail `[data-testid=position-detail]`，用 `[data-testid=position-edit]` 和 form drawer / `position-save` 只更改该 synthetic title。
3. `[data-testid=position-toggle-status]` 将独占岗位由 ACTIVE→DISABLED；再按禁用筛选找到同 ID 点一次回 ACTIVE；第三次改为最终 DISABLED。重读列表和 detail；独立 GET 列表、staffing/occupancy projection、已验证的 audit action 数量，保存 create+edit+3 次转换的**残留审计/岗位计数**。

静态业务守卫：`POST /v1/positions` + `PATCH /v1/positions/{id}` 均 auth/CSRF、`mfa.enrolled`、`org.position.manage`，UI read 另 `org.position.read`；list scope 来源仍必须是有效读授权。`PositionService::reviseLocked` 仅在状态从非 DISABLED 转 DISABLED 时读取今天的有效编制 occupancy，有员额回 `409 POSITION_STAFFED` 不写入；`org.position.manage` 的审计命令用 current status、不会关闭职位日期、不做 delete。职位编辑限制只更新 title/grade/headcount_limit/status，不将 org/code/有效区间当日常编辑。disabled row 本身、它的 audit 轨迹、code 保留，所以这条**不是“硬清理”或零持久化**；比员工归档/生命周期/工资/公告发布等风险小，也比公告回收留的 trash 标志方便复核，但仍只能叫“synthetic identity 的 lifecycle closed、审计残留”。错位应按获批 runbook 停止，不做物理 delete/SQL 反向。

路径证据：`frontend/src/router/registry.ts:139`、`frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue:498–505,562–573,660–691`、`frontend/src/modules/people/positions/components/PositionFormDrawer.vue:173–214,228–284,329–339`、`backend/routes/api.php:572–608`、`backend/app/Modules/Organization/Services/PositionService.php:83–105,137–188`，对 `PositionOccupancyDirectory` 的源来自 People assignment，不需要为了让 vacancy=0 去改员工事实。对应同域 E2E 未找到 real Chromium position spec。实际依赖选择可见现有 org unit 与普通账号的页面/能力/范围，当前不能从“position row count=0”推断它安全或已选。

**停止条件：** 读列表不是 0、出现重复 code、当前范围不涵盖建议 org、zero occupancy 未能从既有后端投影确认、UI 需要新增组织、MFA/授权需提权、worker/runtime 未绑定正确提交、任何 HTTP/界面异常或 idempotency 意外结果，均在受影响动作前停。出现岗位在岗就不得关闭，不找岗位员工/不改 assignment；主代理已遇 employee-detail 500 不要改 HR 数据或绕账号限制，不用员工 API 取详情，独立本样例是否能完成需由 lead 自行另行评估。如无法只读验证前置则记 NOT RUN。下游不得根据初始 row count 或同一 tester 旧记录声称 PASS。

## 事实边界与文件索引

- `docs/testing/_inventory_workflows.md` §8 原本声明为静态盘点；本子目录更新了静态重建，并没有运行 tests、Playwright/浏览器、HTTP/API、MySQL/Redis、MCP 或 gate。未继承旧证书、通过或安全会话。
- **绝不建议 `php artisan people:reset-archive-periods`**：基线实现全体 `EmploymentArchivePeriod::query()->delete()` 和 all-employments archived fields null；不是单对象 action 而是宽域、破坏历史事实。任何数据库行删除均不在工作授权内。
- 如果业务规则要求保留审计，合法“清理”仍然会有明示的历史记录、disabled/tombstone/trash or retained receipt；必须在交付报告中写残留，不能说 clean。不能为了颜色/CI/e2e 清理 audit、IAM history、员工、授权、workflow、薪资事实或公司时区。

关联：[边界与可逆路径](workflow-00-scope-and-cleanup.md) · [W01–W12](workflow-w01-w12.md) · [MC-01–18](workflow-mc01-mc18.md)。
