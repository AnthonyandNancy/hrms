manager` 的 `/v1/tasks/my`、`/v1/me/permissions` 正常 200，排除登录/会话问题。

**七、后端错误信息（真实服务端日志）**

- 日志：`[2026-12-19 02:19:53] local.ERROR: SQLSTATE[42S22]: Column not found: 1054 Unknown column '' in 'where clause'`，SQL：
  `select * from reporting_projection_rows where source_projection = workforce and business_date = 2026-12-19 and ((`` in (2, 3, 4, 5, 1020))) and metric_code = headcount order by id asc`
- 异常类型：`Illuminate\Database\QueryException`（PDOException 42S22）
- 堆栈关键帧：`MetricQueryBuilder.php:94`（Eloquent `get()`） ← `DashboardService.php:52` ← `DashboardService.php:40` ← `DashboardController.php:31`；`POST /v1/reporting/run` 同样 500（`reporting.run` route）。
- 证据：`docs/testing/evidence/2026-12-19-e17f5a24-fresh/BUG-0167-server-stack.txt`（完整堆栈 64 行）、`BUG-0167-server-log-lines.txt`、`BUG-0167/dashboard-and-report-500-lines.txt`。

**八、前端错误信息**

- Playwright MCP 浏览器在 `/dashboard` 观测到 Console 1 error（请求 `/v1/reporting/dashboard` 500）；页面显示错误态与 request_id。
- 源码位置：`frontend/src/modules/reporting/pages/DashboardPage.vue`（渲染服务端错误态）；无前端 JS runtime exception 堆栈，错误来自服务端 500。

**九、根因分析（已确认）**

1. `DashboardService::preparedDashboard()` 遍历 metric 调用 `MetricQueryBuilder::query()` → `baseQuery()`（`MetricQueryBuilder.php:229-235`）→ `$this->authorizer->constrain($query, $principal, $capability, $asOf)`。
2. `CapabilityAuthorizer::constrain()`（`backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php:202-218`）为 `LINE_MANAGER` 的 `reporting.dashboard.read@MANAGED` 进入 `constrainForGrant()` 的 `case Anchor::MANAGED`（行 588-591）：取 `managerEmploymentIds()` = `[2,3,4,5,1020]`，调用 `whereColumnIn($query, $this->employmentColumn($query), $employmentIds)`。
3. `employmentColumn()`（行 765-776）：对非 `employments` 表返回 `explicitEmploymentColumn($query) ?? ''`；`ProjectionRow` 模型仅声明 `authorizationOrgColumn()`，**未声明 `authorizationEmploymentColumn()`**，故返回空串 `''`。
4. `whereColumnIn()`（行 639-650）对空串执行 `$query->whereIn('', $clean)`，Laravel/MySQL 生成 `(`` in (2,3,4,5,1020))`，MySQL 1054 `Unknown column ''`。
5. 同类路径 `Anchor::SELF` 也调用 `employmentColumn()`；`ORG_UNIT/ORG_SUBTREE` 走 `constrainOrgUnits()` 使用 `ProjectionRow::authorizationOrgColumn()`（已正确声明）故不触发。`POST /v1/reporting/run` 进入同一 `MetricQueryBuilder::baseQuery()` 同样 500。
6. 根因确认程度：**已确认（代码 + 真实服务端堆栈 + SQL + 管理/角色对照）**；不是脚本/环境/权限配置错误。

**十、影响范围**

- 所有持有 MANAGED 或 SELF 锚点 `reporting.dashboard.read`（及任何经 `MetricQueryBuilder::baseQuery()` 的报表读取/运行）的后台角色：LINE_MANAGER（当前 5 名下属）、可能的自定义 MANAGED/SELF 报表角色；仪表盘与报表运行均核心不可用。
- MANAGED 下属经理看板；依赖 `MetricQueryBuilder::query()` 的报表/钻取；前端 `/dashboard` 与 `/reports` 对应操作；未发现数据泄露（请求在 SQL 阶段失败，无越权返回）。
- 不直接影响 COMPANY（admin）与 ORG_SUBTREE/ORG_UNIT（REPORT_VIEWER/多角色）路径。

**十一、建议修复方向（不修改代码）**

- 为 `backend/app/Modules/Reporting/Models/ProjectionRow.php` 增加 `authorizationEmploymentColumn(): string { return 'employment_id'; }`（与 `authorizationOrgColumn` 对称），并在 `CapabilityAuthorizer` 对空列名 fail-closed（返回 `1=0` 而非生成 SQL）作为纵深防御。
- 增加 LINE_MANAGER / SELF 锚点对 `reporting.dashboard` 与 `reporting.run` 的回归测试：应只返回其下属（2,3,4,5,1020）且不含非下属。
- 同步检查其他只声明 `authorizationOrgColumn` 的模型（全仓 `grep authorizationEmploymentColumn` 仅覆盖部分模型）。

**十二、验收条件**

`GET /v1/reporting/dashboard` 对 LINE_MANAGER 返回 200 且 metrics/rows 只含 5 名下属、不含非下属；`POST /v1/reporting/run` 同样 200；前端 `/dashboard` 无错误态；无权限角色仍 403；回归 admin、ORG_SUBTREE、多角色路径不退化；补充自动化负向/正向测试。

**十三、证据清单**

- `docs/testing/evidence/2026-12-19-e17f5a24-fresh/BUG-0167-dashboard-managed-500.json`
- `docs/testing/evidence/2026-12-19-e17f5a24-fresh/BUG-0167-server-stack.txt`、`BUG-0167-server-log-lines.txt`、`BUG-0167/dashboard-and-report-500-lines.txt`
- `docs/testing/evidence/2026-12-19-e17f5a24-fresh/BUG-0167/manager-dashboard-500.png`
- 复现脚本输出与该浏览器 MCP 上下文记录见 `gate-all-fresh.log` 同目录。

### 36.6 历史缺陷本轮回归结论（e17f5a24 fresh）

| 缺陷 | 本轮真实证据 | 结论 |
|---|---|---|
| **BUG-0160**（P2，公告定时取消 404/worker 空操作） | `batchE-notice-payroll-concurrency-fresh.json` E2–E5：创建→提交→HR 审批→schedule 201（intent SCHEDULED，`authorization_valid_until=2027-12-19`）→真实 Redis worker `PublishScheduledNoticeJob DONE 858.86ms`，intent `EXECUTED` attempts=1，notice `PUBLISHED`；另一公告 cancel 200、intent `CANCELLED`+reason、重排 409 `NOTICE_PUBLICATION_CANCELLED`；E6 Redis key 为 zset（`WRONGTYPE` 仅脚本读法，非缺陷） | **回归通过** |
| **BUG-0161**（P2，薪资同期间并发 500/死锁） | `batchE2-payroll-concurrency-fresh.json`：25 轮真实并发（20×2 + 5×6 = 70 请求）每轮恰 1 个 201、其余 409 `PAYROLL_RUN_ALREADY_EXISTS`；`err500=0`、`activeDup=0`、0 死锁日志 | **回归通过** |
| **BUG-0162**（P2，HR 审批主管指派差旅 / reason 规则） | `batchB` S15/S16/S17/S18/S20/S22 + `batchJ` J4：HR_ADMIN 有效 reason≥10 经 `/v1/travel/requests/{id}/approve` 200/APPROVED|APPLIED；短 reason 422 `TRAVEL_APPROVAL_REASON_REQUIRED` 且 trip/case 保持 PENDING/SUBMITTED；HR_SPECIALIST 范围内 200；ATTENDANCE_SPECIALIST 403 正确；自审批 409 `SELF_APPROVAL_FORBIDDEN` | **回归通过** |
| **BUG-0163**（P2，预置 ORG_UNIT 根锚点范围过窄） | `batchB` S8–S14 + `batchB2`：HR_SPECIALIST 员工列表 200/total 24（含根子树，排除独立组织 108）、独立组织详情 404；RECRUITER 需求范围正确（独立组织创建 404 零写入）；REPORT_VIEWER `WORKFORCE_HEADCOUNT` 200/total 24 且 `hasOut=false`；多角色能力并集 63 含员工+报表；权限即时生效/撤权/停用 401 均在 `batchM2` 复验 | **回归通过**（范围数据正确） |
| **BUG-0164**（P2，自定义 ORG_UNIT(3) 考勤导出无页面 owner） | `batchB` S4/S6/S12/S13 + `batchB2` S13 + `batchD2` D13：自定义 ATTEXP 角色 ORG_UNIT(3) 绑定 read/export+UI；`/me/permissions` 含 `time.attendance.export` 与 UI export；records/export 200 且只返回员工2；范围外员工 404；ATTENDANCE_SPECIALIST 导出 32 行含 DEMO-0002、排除 E008/独立组织员工；真实 worker 重算 `COMPLETED|30|30`、生成 `2026-11-17 NORMAL 480` | **回归通过** |
| **BUG-0165**（P2，离职清单强制校验无效） | `batchF` F28/F29 FAIL + 独立 `BUG-0165/repro.json`（case 31：创建 201、tasks=0、审批 200/APPLIED、员工 TERMINATED、auth_version+1、会话吊销、oldMe 401）+ Playwright 真实 UI 无清单区 | **仍复现，未修复（P2/F03）** |
| **BUG-0166**（P2，PAYROLL_SPECIALIST 无法结算加班） | `batchJ` J10 FAIL（404 `NOT_FOUND`）+ `BUG-0166/proof.json`（request_id `01MA6147W7XG3CTDRNAZ75W26C`；权限投影含 `time.overtime.settle`；admin 对照 201 settlement）+ 真实浏览器 `demo.payroll` 访问 `/overtime` 被 `/forbidden`（页面未授权） | **仍复现，未修复（P2/F11）** |
| **BUG-0103**（P2，薪资目录写路径 COMPANY 锚点不匹配） | `batchJ` J17：`demo.payroll` `POST /v1/payroll/runs` 403 `CAPABILITY_DENIED`（capability `payroll.run.prepare`，anchor_type COMPANY）；DB 无新批次；对照 admin 201 DRAFT | **仍复现残余（历史，不重号）** |
| **BUG-0116**（P3，Workflow effect 失败原因不可诊断） | `contract-renew-terminated/proof.json`：对 TERMINATED 员工 1016 的 `CONTRACT_RENEW` Case 12 审批 200 但 `application_status=APPROVED`、`effect_status=FAILED`，effect `lifecycle.contract_renew|FAILED|attempts=1`，`failure_reason` 仅泛化 `Effect execution failed.`（`failure_summary` 同），未区分 `EMPLOYMENT_TERMINATED`；零数据变更（fail-closed） | **仍存在/同类（既有 BUG-0116，P3）**；不另开新号 |
| **BUG-0124、BUG-0150、BUG-0154 等历史项** | 本轮未逐一完整闭环：BUG-0154 相关加班审批主管路径 `J8` 实际 200/APPLIED（脚本读取字段位置错误），确认主管审批可用；BUG-0150/0124 依赖取消排期与更完整流程，本轮 E3–E5 取消/重排通过，完整关账/加班调休余额未全链执行 | 已执行部分见 §36.7；未闭环项列为未覆盖/残余风险 |

### 36.7 本轮实际执行覆盖与未覆盖边界（诚实声明）

**已实际执行并留存证据**：

- **门禁**：22/22 PASS；PHPUnit 3279/81640/1 skip；Vitest 152 files/1586 tests；OpenAPI 352 paths/452 ops。
- **真实 HTTP/DB 批次**（全部为 `http://localhost:5180` 真实 API + MySQL 8.4 只读查询；测试账号按限流间隔登录）：
  - B/ B2：多角色范围隔离（HR_SPECIALIST/RECRUITER/REPORT_VIEWER/ATTENDANCE_SPECIALIST/自定义 ORG_UNIT(3) 考勤导出/多角色并集）、差旅审批矩阵、真实错误边界（422/404/403/409）。
  - D/ D2：班次模板创建/幂等/冲突、排班、范围拒绝、打卡导入、2026-11 考勤真实 worker 重算 `COMPLETED 30/30`、`attendance_days` 2026-11-17 NORMAL 480、两类考勤导出范围隔离。
  - E/ E2：公告定时排期/取消/重排 + 真实 worker；薪资并发 25 轮（70 请求）。
  - F/F2：员工全生命周期（person/employment/assignment/terms/contract/education/experience/contact/certificate/change-request/onboarding/probation/salary-change/transfer/offboard/rehire/contract-renew）；离职清单漏洞复现。
  - G：招聘全链路（需求审批→opening→candidate→interview/evaluation/communication→Offer 审批/接受→onboarding→convert→projections/export/close）；入职工作地点观察。
  - H/ H2：培训计划/课程/项目/场次/报名容量/签到/反馈/完成/取消/考试/成绩/报表；绩效模板/指标/周期/目标/评价/校准/反馈/发布/冻结/结果快照。
  - I：公告创建/提交/审批/发布/回执/读取导出/撤回/修订/回收站/归档恢复；通知模板/派发（默认无 provider → FAILED `NO_PROVIDER_CONFIGURED`，不伪造已发）/重试/幂等；字典、参数（敏感加密）、功能开关、系统读面；员工 CSV 导入→onboarding case→审批→员工生效（不建 IAM）；销售无效数据错误处理。
  - J：差旅政策/申请/费用、加班政策/申请/主管审批/HR 确认/结算尝试（BUG-0166）、考勤规则/关账预检、福利方案/参保/缴费/冲正、薪资方案/批次/成员/锁定/计算/取消/成员隔离。
  - L/ L2：请假申请→余额预留（7200→reserved 960→balance 6240）→重叠/非法校验→主管审批 200/APPLIED→consumed/ledger 流水→已批准撤销 REVOKED/released 960/balance 恢复 7200（计数器与 ledger 一致）。
  - M/ M2：权限生命周期（创建角色→页面+ui 授权→用户绑定→首次登录能力/范围→撤销能力旧会话即时失效/新会话 403→改绑 REPORT_VIEWER→清空绑定→停用用户旧会话 401→复启用→删除角色清理）。
- **Playwright MCP 真实浏览器**（`docs/testing/evidence/2026-12-19-e17f5a24-fresh/`）：
  - 39/39 页面模板逐页访问（33 个路由 + 7 详情 + 1 UI 权限子页）：HTTP 200，main 正常渲染，0 Console Error/PageError；`/login` 已登录重定向 `/dashboard` 正常；`/hr/contracts/1` 无 `employment_id` 参数时显示“未找到该劳动合同”（源码注释明确深链需员工关系参数，非缺陷；带参数路径在合同台账中由 UI 生成）。
  - 真实截图 10 张：`mcp-login.png`、`mcp-dashboard.png`、`mcp-employees.png`、`mcp-system-users.png`、`mcp-notices.png`、`mcp-payroll-run1.png`、`mcp-payroll-overtime-forbidden.png`、`mcp-hr-movement31.png`、`BUG-0165/ui-offboard-case31.png`、`BUG-0167/manager-dashboard-500.png`；`mcp-route-matrix.json` 记录 39 页摘要。
  - 多角色真实浏览器：demo.admin（全部页面正常）、demo.payroll（/payroll 200 无批次提示、/overtime 403 `/forbidden`、/system/users 403 `/forbidden`）、demo.hr（员工/异动/考勤/公告正常、/payroll 空态“缺少 payroll.run.read”、/system/users 与 /roles `/forbidden`、`/hr/movements/31` 无清单区）、demo.manager（`/dashboard` 显示 BUG-0167 500 错误态）、demo.employee（无角色 → `/forbidden`，登录后降级符合预期）。
  - 匿名 `/login` 触发 `/v1/me` 401 Console 1 条，属未登录探测/观察项，不判缺陷。

**未覆盖 / 阻塞 / 残余风险（不得当作 PASS）**：

- 452 个 OpenAPI 操作**未逐条全量执行**（本轮实测覆盖约 189 个唯一断言 + 若干读接口与 39 页；其余未测路由未宣称通过）。
- 发票/支付/银行导出等真实外部 provider 未配置（默认 `UnavailableNotificationTransport`，通知派发 FAILED `NO_PROVIDER_CONFIGURED` 是如实失败而非已发送）。
- MFA 开启双姿态（`IAM_MFA_ENABLED=true/false`）未完整执行（本轮为 false）；跨时区（仅 Asia/Shanghai 业务日）未执行；多租户/多公司（单公司设计）不适用。
- 完整薪资周期（复核→批准→发布→发放→关闭→YTD/更正/多币种税务）未在本轮全新库闭环（本轮仅验证批次创建/成员/锁定/部分计算/CANCEL；`2035-04` 计算为 CALCULATED_WITH_BLOCKERS，因缺薪酬档案，非缺陷，但后续步骤未执行）。
- 出勤月结完整 CLOSED/REOPEN 未完成（缺月排班仅验证了 409 预检；2026-11 重算与导出已通过）；绩效申诉/奖金映射全链、招聘全部子步骤的极端分支、培训全部操作按钮层未逐项覆盖。
- 部分历史缺陷（BUG-0124 全链、BUG-0150/0154 的完整上下游等）仅验证到对应主链局部，不宣称全部关闭。
- 并发/大数据量/故障注入仅在本地测试环境执行有限规模；未在正式环境做压力或破坏性测试。
- 本轮新增脚本中 `batchD` 首轮与 `batchM` 首轮等失败已逐条归因并修正复测；原始日志保留在证据目录，无结果被删除或篡改。

### 36.8 测试数据创建与残留清单

- 前缀：`AI-FRESH-*`、`AI-E17-*`、`AI-B165-*`、`AI-B166-*`、`AI-B2-*`、`AI-M2-*`、`AI-H*` 等（均带本轮时间戳），均为合成测试数据。
- 本轮到结束时的增量：users 7→20（新增 13 测试账号）、roles 14→16、org_units 8→9、persons 18→28、employments 18→28、cases 0→32、payroll_runs 0→51、lifecycle_tasks 0→25、sessions 2→32、overtime_records 0→1、overtime_settlements 0→1、notices 0→6、import_jobs 0→2、export_jobs 0→1（另有若干清理后的临时测试角色/用户；详见 DB 快照与脚本）。
- 临时会话 `docs/testing/evidence/.../.scratch/fresh19-http-sessions/` 只存于本地忽略目录，不进入报告；测试脚本、JSON、日志、截图均存 `docs/testing/evidence/2026-12-19-e17f5a24-fresh/`。
- 清理状态：本轮为测试数据库环境，测试数据保留为可复现证据；未执行数据库重置/批量删除，未触碰既有演示数据以外的业务数据。Playwright 浏览器在切换账号时清空 Cookie，并覆写独立会话，不影响管理员演示账号之外的真实凭证。
- 敏感信息：报告与证据中无密码明文、Cookie、Token、CSRF、签名 URL；日志中 `MYSQL_PWD=[REDACTED]` 是脱敏占位；所有 `request_id` 可追溯到本地 Laravel 日志。

### 36.9 系统质量评估（基于本轮与历史证据）

| 评估维度 | 结论 |
|---|---|
| 功能完整性 | **部分可用**：39 页可加载；核心 CRUD/审批/招聘/培训/绩效/假勤/公告/导入导出大部分实测可用；但 BUG-0165 离职清单控制完全失效、BUG-0166 合法角色加班结算不可用、BUG-0103 薪资专员批次创建权限不匹配。 |
| 业务逻辑正确性 | **有严重缺口**：离职 checklist 不物化导致强制控制失效（F28/F29），薪资加班结算权限语义矛盾（BUG-0166），历史 BUG-0103；其他审批/状态机主链表现良好。 |
| 前端稳定性 | **良好**：39/39 页面模板 0 Console Error/PageError；登录、列表、搜索、表单、详情、角色切换、错误态均无白屏；仅 `/dashboard` 因后端 500 显示受控错误态。 |
| 后端稳定性 | **有 P2 缺陷**：正常路径与 3279 PHPUnit 全绿；但真实 MANAGED 锚点仪表盘/报表 500（BUG-0167），错误根因是缺失 `authorizationEmploymentColumn()`；另有历史 BUG-0116 失败原因不透明。 |
| 数据一致性 | **总体良好**：员工/合同/考勤/请假/福利/薪资/招聘/培训/绩效/公告主链 DB 投影与流水一致；但离职清单不物化（BUG-0165）导致 Case/intent/tasks 与业务语义不一致。 |
| 角色权限正确性 | **总体正确但存在缺口**：多角色并集、撤权即时生效、停用即时失效、受保护角色、对象级 404/403 多数正确；BUG-0166 权限投影与实际可执行不一致，BUG-0103 路由锚点不匹配；LINE_MANAGER 仪表盘因 BUG-0167 不可用。 |
| 数据隔离可靠性 | **良好**：员工/招聘需求/报表范围（ORG_UNIT/ORG_SUBTREE/MANAGED 对照）在已执行用例中无越权泄露；BUG-0167 为 500 fail-closed，无数据返回。 |
| 跨模块协同性 | **主链良好**：招聘→入职→薪酬档案→Offer→Onboarding→Employee 生效（无自动 IAM）可闭环；请假/加班/差旅→审批→余额/费用联动正常；公告→通知/回执正常；离职→授权回收在 BUG-0165 场景异常加速。 |
| 异常处理能力 | **多数正确**：422/409/403/404/419 具有明确业务 reason 且无脏写；BUT 报告系统 500 暴露；通知无 provider 返回 FAILED 并保存 `NO_PROVIDER_CONFIGURED`，不伪造成功。 |
| 用户操作体验 | **基本可用**：页面结构、中文文案、错误态、搜索/重置/分页/详情/面包屑正常；但 BUG-0165 离职页无清单区，BUG-0166 无结算入口/页面未授权，BUG-0167 经理看板错误态，显著影响体验。 |
| 系统整体可用性 | **条件可用**：编译/契约/既有测试全绿，主链大体可用，但存在多个 P2 功能/授权/运行缺陷，不能作为可验收生产版本。 |
| 正式上线风险 | **高风险**：离职合规控制失效、经理看板 500、薪资专员结算与创建批次不可用、合法角色权限语义不一致；建议修复 P2 后回归再评估。 |

### 36.10 缺陷统计与汇总（本轮增量）

**新增确认**：BUG-0167（P2）。**仍复现/未修复**：BUG-0165（P2）、BUG-0166（P2）、BUG-0103（历史 P2）。**本轮回归通过**：BUG-0160、BUG-0161、BUG-0162、BUG-0163、BUG-0164。**既有同类**：BUG-0116（P3，effect 失败原因泛化）。

| 缺陷编号 | 模块 | 功能 | 描述 | 测试角色 | 等级 | 责任层 | 状态 |
|---|---|---|---|---|---|---|---|
| BUG-0167 | Reporting/IAM | 仪表盘/报表运行 | MANAGED/SELF 锚点 `reporting_projection_rows` SQL 空列 500；`ProjectionRow` 缺 `authorizationEmploymentColumn()`；LINE_MANAGER `/dashboard`、`/reporting/run` 不可用 | demo.manager | P2 | 后端 | 本轮新增，待修复 |
| BUG-0165 | Lifecycle | 离职清单 | 创建离职 Case 不物化 `lifecycle_tasks`，必办清单校验恒空通过；带无效豁免/未完成项仍 200/APPLIED/TERMINATED/吊销会话 | demo.admin/hr | P2 | 后端 | 仍复现，待修复 |
| BUG-0166 | Time/IAM | 加班结算 | `PAYROLL_SPECIALIST` 持有 `time.overtime.settle@PAYROLL_RUN`，但控制器用缺失的 `time.overtime.manage` 解析范围，恒 404；UI 页面也未授权 | demo.payroll | P2 | 后端/权限 | 仍复现，待修复 |
| BUG-0103 | Payroll/IAM | 薪资目录/批次创建 | 路由硬编码 `payroll.run.prepare,COMPANY`，角色仅 `PAYROLL_RUN` 动态授予 → 薪资专员恒 403 | demo.payroll | P2 | 后端/权限 | 历史残余，待修复 |
| BUG-0116 | Workflow | Effect 诊断 | Effect 失败仅落泛化 `Effect execution failed.`；TERMINATED 员工合同续签 Case 12 审批 APPROVED/FAILED 无具体原因 | demo.hr / admin | P3 | 后端 | 既有，待修复 |

**关于 BUG-0166 的 UI 补充**：真实浏览器用 `demo.payroll` 访问 `/overtime` 被重定向 `/forbidden`（`role_pages` 未授予 `overtime` 页面），`/payroll` 页面加载但“还没有工资批次”，与 API 404/403 共同证明该角色权限投影与页面/接口可执行性不一致；计入 BUG-0166 影响面，不另开新号。

### 36.11 建议修复顺序

1. **BUG-0167（P2）**：为 `ProjectionRow` 增加 `authorizationEmploymentColumn()`（返回 `employment_id`），`CapabilityAuthorizer` 对空列 fail-closed；补 LINE_MANAGER/SELF 仪表盘与报表运行测试；回归 admin/ORG_SUBTREE。
2. **BUG-0165（P2）**：离职 Case 创建事务内物化 `lifecycle_tasks`（复用入职模板机制/独立离职模板）；`ChecklistPolicy` 空任务集 fail-closed；审批前校验未完成项返回 409/422 且零状态变化；删除/改写直接插 `LifecycleTask::create` 的测试夹具。
3. **BUG-0166 + BUG-0103（P2）**：统一 `time.overtime.settle` 与 `payroll.run.prepare` 的锚点/范围语义（路由锚点与角色授权一致，或修正角色模板/能力目录），补 `PAYROLL_SPECIALIST` 端到端正负测试；修正 `/me/permissions` 与页面授权（overtime 页面）。
4. **BUG-0116（P3）**：`EffectExecutor::recordFailure` 保留具体 DomainException reason/字段消息，便于诊断；补回归。
5. 补齐未覆盖边界后再申请正式验收。

### 36.12 最终验收结论

**NOT ACCEPTED（不予验收）**。

- 质量门禁 22/22 PASS（PHPUnit 3279 tests / 81,640 assertions；Vitest 152 files / 1,586 tests；OpenAPI 352 paths / 452 ops；前后端构建与产品审计全绿），仅说明编译/契约/既有自动化测试通过。
- 真实部署 `e17f5a24` 仍存在 **BUG-0165（离职清单控制完全失效，P2/F03）**、**BUG-0166（合法 PAYROLL_SPECIALIST 恒不可结算加班，P2/F11）**、**BUG-0103 残余（P2/F11）**、**新增 BUG-0167（LINE_MANAGER 仪表盘/报表 500，P2/F08）**，以及 BUG-0116（P3）失败原因不透明。
- BUG-0160、BUG-0161、BUG-0162、BUG-0163、BUG-0164 本轮回归通过；39/39 页面模板真实浏览器巡检无 Console/PageError；但多项未覆盖边界（452 操作未逐条、MFA/跨时区/外部通知/完整薪资发布关账等）仍为 NOT RUN/BLOCKED，不能声称全量通过。
- 修复以上缺陷并重新完成回归和未覆盖边界测试前，不应将本系统标记为通过全量验收。

**报告更新日期**：2026-12-19（UTC+8）——本章节为本轮唯一新增权威章节，未删改历史章节与历史证据。
