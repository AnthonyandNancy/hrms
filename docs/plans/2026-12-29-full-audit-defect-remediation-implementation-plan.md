# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: 使用 `superpowers:executing-plans` 在当前会话按 Step 顺序执行。每个 Step 使用复选框记录进度；本文件获用户确认前，只允许计划文档工作。

**Goal:** 修复全量审计报告中所有仍存在的真实缺陷，并以逐编号的当前部署证据完成历史复测闭环。
**Feature:** 后台全量缺陷审计修复与历史复测闭环。
**Status:** APPROVED — CODING IN PROGRESS。
**Self-review:** 2026-12-29；用户已授权按本计划 Coding，全部完成并验证后合并主分支并推送远程。未执行的验证继续记录为 NOT RUN。
**Latest execution authority:** 用户明确要求遇到阻力时深度调查、自主修正本计划并继续执行，无需逐项批准，只提交最终结果。本条取代此前遇到计划冲突/额外范围就等待确认的执行约定；每次调整仍记录根因、必要范围、风险和验证，保持最小实现与真实证据。
**Created:** 2026-12-29，工作区本地时区 UTC+08:00。
**Baseline:** `d4803aa297168d371f5a1cf4d60bdf92403625eb`。
**Source:** `docs/testing/后台管理系统全量测试与缺陷审计报告.md`，当前权威轮次 R32。
**Architecture:** 沿用模块化单体、唯一 IAM 授权与角色写入路径、owning domain commands、Contracts 和不可变历史。修复入口守卫、领域投影、显式 UI 授权预设和局部布局，不改工资计算或工作流核心状态图。
**Tech Stack:** PHP 8.4 / Laravel 13、PHPUnit 12、Vue 3、TypeScript、Pinia、Element Plus 2.14.8、ECharts、Vitest、Playwright、MySQL / Redis / Docker。版本依据当前 composer/package 文件，执行前复核实际安装版本。

## 1. Goal

### 1.1 本次目标

1. 逐项处置报告中的全部 230 个实际 BUG 编号，保留原始证据、冻结清单和历次复测记录。
2. 修复 BUG-0230/0231、20 个冻结清单现存缺口，以及自审确认遗漏的 BUG-0104/0105；BUG-0121 同时修正明确的默认 UI 预设和通知投递/模板管理入口。共 25 个编号有本计划明确的应用修改，所有其余编号都有独立验证落点。
3. 对历史冻结清单其余 32 项、BUG-0216–0229 和更早的既有修复补齐专项验证；按附录 A 的逐编号判据复用已存在的源码/测试。源码或历史计划声称已有修复不等于本次复测 PASS。
4. 将正向结果、负向拒绝、真实持久事实、浏览器表现及下游影响关联到具体编号，消除仅由页面可进入、HTTP 200 或历史门禁推导关闭的情况。

### 1.2 范围边界

- 保持管理后台、actor/employee subject 分离、无员工自助门户、无员工自动创建账号。
- 工资算法、金额精度、规则版本、已发布工资快照、税务/YTD 历史、publication state machine、Workflow 核心状态图保持现有规则。
- 使用既有 `/v1` 操作与单一 capability evaluator；不新增授权旁路、权限推断、管理员快捷通道或第二角色写入路径。
- 不重新修复已关闭的 BUG-0225；其错误节点布局作为 BUG-0231 的关联回归。
- 不增加通用冲突规则引擎、通用导出平台、第三方 IAM、新 UI 库或外部字体。
- 仅修改各 Step 的目标文件和明确列出的证据目录；发现额外必要源码文件或规则变化时，先调查并记录 Plan Adjustment、修正对应 Target/逻辑/验证，再继续，不进行无关扩展。
- 本阶段按用户最新授权自主自检、修订并执行本计划，包括必要 Coding、迁移、测试、合成业务接口与验证部署；所有步骤和真实验收通过后执行已授权的主分支合并与远程推送。

### 1.3 成功标准

- 所有实际编号都有最新 disposition：已执行通过并 CLOSED，或有既有 Accepted ADR/明确已批准策略与报告非缺陷证据的设计处置。未执行项记 `NOT RUN`，无法执行项记 `BLOCKED`，失败项记 `FAIL`，三者均不能算关闭。
- HR_SPECIALIST 四个已授权页面渲染真实内容，员工导入入口可完成平台预览/提交；缺 UI read 时呈现本页无权查看说明。HR_ADMIN 的明确管理 UI 预设、通知投递/模板入口和 SYSTEM_ADMIN/AUDITOR 的只读访问复核入口分别验证；未授权操作拒绝。新角色与现存角色均得到验证。
- 新建员工薪酬状态长标签在 1920、1440、640 及移动视口中不越界、不遮挡基本工资；错误/帮助文本仍由所属字段承载。
- Payroll 普通 review 不能绕过受控 reopen；合同重复激活不重复追加版本，导出完整且保留行范围/字段上限。
- Time 冲突在预览、申请、变更与执行时一致；差旅撤回/取消收尾 cases/tasks/effects/owner projections/calendar links；请假撤销返回真实账本增量。
- 自然过期公告零催阅业务写入；未读通知口径一致；审计日期按公司业务日查询；旧文档描述端点执行行级授权。
- 员工变更申请持久记录审批结果与生效结果，失败/重试/升级/驳回/撤回可见，已退役资料不被复活；最后真实决定时间/actor 不取后台重试时间或同步命令身份。
- 受影响 contract/unit/feature、Pint、PHPStan、capability/architecture、Typecheck、Lint、Build 和最小真实闭环均执行；提交前执行仓库规定的完整 gate:all。

### 1.4 Global Constraints

- 遵守根目录与 backend 的 AGENTS.md；TDD where practical，新增行为先 RED，再最小实现、GREEN。
- 使用 `.tools/php/php.exe -d memory_limit=1G` 执行 PHPUnit；不使用会受 128 MB 限制影响的 `artisan test`。
- 所有 `/v1` 非 public allowlist 路由保留 capability guard；UI grant、page access、menu_visible、action、scope、field ceiling 独立。
- 每张表由原 owning module 写入；跨域读写经 Contracts。已合并迁移不得修改，新迁移使用 anonymous class。
- 金额为整数 minor units，费率为 decimal string；测试/证据使用合成名字与明确假的标识。
- 不保存账号密码、Cookie、CSRF token、会话文件、APP_KEY、环境文件、vendor/node_modules、数据库文件到提交或审计证据。
- 使用共享 SearchPanel/SearchField、BusinessForm/BusinessField 与现有 V2.5/V2.6 tokens；不做全局 `.el-*` reset。
- UI/navigation 参考 `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`、`docs/05-ui-guidelines.md`、ADR-0041；权限参考 ADR-0047/0048。
- 本计划覆盖全缺陷修复而非仅 V2.7；仍不扩大为全 E01–E32、21 模块所有真实数据场景或所有视觉基线。

---

## 2. Current Understanding

### 2.1 基线、工作树和环境

- 报告共 14,533 行，机械扫描得到 230 个不同编号：BUG-0001–0231 中不存在 BUG-0173。不得补造该编号。
- R32 的门禁与实机结果属于旧部署证据：22/22 门禁通过、570 个角色页面组合中 4 个失败、两个新缺陷。R32 明确未逐项覆盖全部历史缺陷。
- 预存工作树包含报告修改、`docs/testing/evidence/R32_20261228_d4803aa2/` 和 `evidence/deploy-d4803aa2-20261228T120049Z/`，本计划创建过程保留它们。
- 报告创建计划前 SHA-256：`64EFCDE21F3ADD09EF8BBFABF63F0403B07D10CB1A7E7C1126E0F0032D2902E0`。Coding 时只追加新的处置/证据，不覆盖 R32 原始证据。
- 初稿创建时的只读检查确认 `.tools/php/php.exe`、backend PHPUnit、root/frontend node_modules 存在，factoryhr 的 nginx/app/worker/scheduler/mysql/redis/minio 容器当时 healthy。此项仅为准备资源快照，不是本轮真实运行验证，不证明修复或运行时代码同源。
- 本轮没有运行软件测试，没有调用业务写接口，没有修改应用代码。

### 2.2 当前调用链与状态所有权

| 领域 | 调用 / 数据流 | 状态与消费者 |
| --- | --- | --- |
| IAM / UI | RolePageAssignmentCatalog → seed-role-presets 或原子 role authorization PUT → RoleAuthorizationService → AuthorizationMaterializer → me/permissions → Pinia session → router / UiPermissionGate / ActionGate | role_pages、role_ui_permissions、role_capabilities、authority_bindings 由 IAM 管理；页面入口和 UI 控件分别消费授权。 |
| 员工表单 | EmployeeCreateDrawer draft / fieldErrors → BusinessForm → 本地 fieldset grid → BusinessField → Element Plus checkbox/input/error | draft 在组件内，提交使用现有 employee owning command；布局缺陷不涉及薪酬 payload。 |
| Payroll | review/approve/reopen controllers → ApprovalService / ReopenService → PayrollStateMachine / Workflow Contracts → payroll snapshots / payslips | Payroll 持有批次，Workflow 持有审批；allowed_actions 是读投影，不能代替命令守卫。 |
| Contract | ContractLifecycleController → ContractLifecycleService → People 合同表；历史 append 经 Lifecycle EmploymentContractVersionLedger → 前端 contracts/api normalize → 列表/详情 | People 持有合同与模板，Lifecycle 持有不可变版本；Payroll 消费历史合同薪酬快照。 |
| Time / Workflow | Leave/Overtime/Travel controllers → Time owning services → WorkflowCasePort → CaseCommandPort / CaseDecisionPort → cases/tasks/decisions/effects → Time effect handler | Workflow 持有审批事实；Time 持有请求投影、账本、行程和 attendance links；工资、报表、考勤/月结消费 Time 事实。 |
| Notice / Notification | NoticeGovernanceService → NoticeAccessPolicy → 提醒/通知/outbox；NotificationsPage 消费即时 valid/read 状态 | Engagement / Platform 各持有自己的记录；失效通知仍保留历史占位。 |
| Audit / Documents | AuditQueryController → IAM SecurityAuditReader；旧文档 download → EmploymentController → People DocumentService | UTC 安全事件由 IAM 读投影；People 持有 document owner/employee 范围，Platform 提供文件能力。 |
| Employee Change | EmployeeProfileService → EmployeeChangeApprovalPort → EmployeeChangeWorkflowService → Workflow cases/effects → EmployeeProfileChangeEffectHandler / Applier → 资料版本与申请行 | 当前申请 status 只有成功 apply 后变 APPROVED；effect 失败后申请一直 SUBMITTED，列表又只读本表。 |

### 2.3 已确认根因及影响范围

- BUG-0230：HR_SPECIALIST 已有四页 page grant，compiled UI 也有四个 read，但 preset 缺四对；已有 role 只要存在任意 UI 行，seeder 就不再插入 preset。改默认值不能修现存数据。四页根级 gate 无 fallback 又把缺 read 表现为空白。
- BUG-0231：共享表单在容器 <=759px、字段在视口 <=879px 时把 span-2 归一为单列，但员工本地 fieldset 保持两列；长 checkbox 被挤入半宽列。抽屉宽度决定布局，即使外部视口 1920px 也会触发。
- BUG-0105：EmployeeListPage 已有 people.employee/import 控件和平台 owning import 路径；RoleTemplateCatalog 给 HR_SPECIALIST 两项导入能力，RolePageAssignmentCatalog 却只给 people.employee/read，仍是真实 UI 入口缺口。
- BUG-0104/0121 后续旁证：SystemAuditPage 没有 GET /v1/access-review 或 /v1/auth/events 消费者，NotificationsPage 只有个人 inbox/mark-read。既有模板、投递列表、dispatch、delivery.retry API 已存在；只补角色 grant 无法凭空产生管理控件。旧聚合 http.ts 的 catch-null 读取不构成生产页面入口。
- Time 的现有锁顺序并不统一：Travel change/cancel/apply、OT apply/confirm 和 Leave apply/cancel 多处先锁本域行再锁期间；EffectExecutor 独立 retry 先锁 effect 后更新 case；Travel.approve 逐案 decide 会在首案 LOCAL effect 获取 Time 锁后再锁第二案。计划必须修这些实际相关入口，不能宣称已有统一顺序。
- 合同 ledger history 不返回 effective_to；原计划比较该字段会恒不匹配。合同 CSV 的 generator 首次查询发生在响应开始后，原草案不能保证权限/数据校验先完成。两处已改为真实 snapshot.after 字段和响应前完整文件准备。
- 历史现存缺口由重复入口守卫、状态投影与事实不同步、领域不变量只在单方向/单时点检查、分页结果误当全量、业务日误当 UTC 日等共同原因形成。
- 修复位置沿事实所有权收敛：共享的是当前三种 Time 命令确实需要的冲突谓词；其他改动优先入口 guard / existing projection / existing Contracts，不建立新引擎。

### 2.4 全编号覆盖口径

| 集合 | 数量 | 本次落点 |
| --- | ---: | --- |
| BUG-0001–0164，剔除 0013/0029 | 162 | 附录 A 逐号定义当前实现/复用测试和独立判据；0104/0105/0121 在 Step 3 实施，Step 18 运行专项证据；0097/0133 保留明确设计依据。 |
| 冻结清单：0013/0029 + 0165–0215，剔除不存在的 0173 | 52 | 下表逐项关联 Step；其中 20 项新增修复，32 项既有修复专项复测。 |
| BUG-0216–0229 | 14 | Step 18 逐项回归 R25/R26 修复；0225 保留 CLOSED 并回归。 |
| BUG-0230/0231 | 2 | Step 3/4。 |
| 合计 | 230 | 不重编号、不把复测失败计为新缺陷、不以共享用例代替各编号独立断言。 |

本计划明确应用修改涉及 25 个不同编号：冻结 20 项 + BUG-0230/0231 + BUG-0104/0105/0121。BUG-0104/0105 的遗漏以及 BUG-0121 只有授权没有控件的缺口已在自审阶段纳入，不能推迟到 Coding 才发现。附录 A 与冻结 52 表共同覆盖全部 230 个实际编号；其余编号复用已有修复并执行各自独立判据。真实验证若发现未列出的必要源码改动，记录原编号 FAIL、调查根因并自主修正 Plan Adjustment 后执行，完成实际复测前不关闭。

### 2.5 冻结 52 项逐项处理表

表中“既有修复”仅表示调查找到对应源码，全部本次执行结果仍为 NOT RUN。

| BUG | 报告定位 | 当前处理 | Step | 必需专项断言 | 本轮验证 |
| --- | --- | --- | --- | --- | --- |
| BUG-0168 | L1838 | 既有修复，P1 复测 | 2 | 无 APP_KEY fail-fast；合法 key 加密建档并回读，密钥不输出。 | NOT RUN |
| BUG-0184 | L1840 | 既有修复，P1 复测 | 2 | 同方案多参保版本同月一笔有效计费；Payroll 下游只消费一次。 | NOT RUN |
| BUG-0186 | L1841 | 既有修复，P1 复测 | 2 | 不存在/停用/资格撤销/休假审批人拒绝；独立合格管理账号成功。 | NOT RUN |
| BUG-0209 | L1842 | 既有修复，P1 复测 | 2、15 | AUDITOR 导出 403，缺幂等键拒绝，合法导出保留字段上限/MFA 原规则。 | NOT RUN |
| BUG-0013 | L3680 | 既有修复 | 18 | 明确主管入职→代请假→真实独立审批；缺主管字段级拒绝且零写入。 | NOT RUN |
| BUG-0029 | L4632 | 既有修复 | 18 | 旧 transfer 410/replacement/零写入；正式生命周期调动完整生效。 | NOT RUN |
| BUG-0165 | L11543 | 既有修复 | 18 | required 清单持久化；未完成审批效果失败，完成后离职下游生效。 | NOT RUN |
| BUG-0166 | L11565 | 既有修复 | 18 | PAYROLL_SPECIALIST 对实际 PAYROLL_RUN 授权可结算，其他 run 拒绝。 | NOT RUN |
| BUG-0167 | L12077 | 既有修复 | 18 | LINE_MANAGER 仪表盘/报表 MANAGED 范围无非法 SQL、不扩范围。 | NOT RUN |
| BUG-0169 | L2059 | 既有修复 | 18 | 合法薪资专员建批次，非成员后续操作仍拒绝。 | NOT RUN |
| BUG-0170 | L2060 | 既有修复 | 18 | 候选人 page/page_size/非法参数/总数和边界。 | NOT RUN |
| BUG-0171 | L1740 | 既有修复 | 13、18 | 撤销后今天与未来 pending/used 均净额化，账本合计不变。 | NOT RUN |
| BUG-0172 | L1834 | 既有修复 | 10、18 | 归档/终止主体 preview/submit 同样拒绝。 | NOT RUN |
| BUG-0174 | L2063 | 新增修复 | 5 | APPROVED 普通 review 409，原审批历史、快照和 actor 不变。 | NOT RUN |
| BUG-0175 | L2064 | 新增修复 | 5 | reopen 投影与实际合法状态一致，双人独立授权保留。 | NOT RUN |
| BUG-0177 | L2065 | 既有修复 | 6、18 | 已过期合同不暴露 amend/terminate；有效合同仍正常。 | NOT RUN |
| BUG-0180 | L2066 | 既有修复 | 8、18 | 高版本发布后旧草稿拒绝回退，重放/并发只产生有效单一版本。 | NOT RUN |
| BUG-0182 | L2067 | 新增修复 | 9 | >20、>100 全量导出，scope/field/as_of/总审计行数一致。 | NOT RUN |
| BUG-0187 | L2068 | 既有修复 | 2、18 | 缴费月份必须落在有效参保区间，过期月份零台账。 | NOT RUN |
| BUG-0188 | L14441 | 既有修复 | 18 | 实际 scheduler→job→subscription execution→report run 闭环及取消。 | NOT RUN |
| BUG-0189 | L2070 | 既有修复 | 18 | 跨课程考试拒绝，正确课程签到考试结业成功。 | NOT RUN |
| BUG-0190 | L14424 | 既有修复 | 18 | CANCELLED 报名不能签到，无 attendance 行。 | NOT RUN |
| BUG-0191 | L2072 | 既有修复 | 18 | COMPLETED/CANCELLED 场次拒绝新报名，容量不误增。 | NOT RUN |
| BUG-0192 | L1686 | 既有修复 | 18 | 不存在/跨组织/停用/超期岗位拒绝，无孤儿任职。 | NOT RUN |
| BUG-0193 | L2074 | 新增修复 | 14 | expires_at<=now 催阅拒绝，reminder/notification/outbox 零新增。 | NOT RUN |
| BUG-0194 | L2075 | 既有修复 | 18 | 直接任职组织宿主 ACTIVE 且完整覆盖有效期。 | NOT RUN |
| BUG-0195 | L1839 | 既有修复 | 18 | 借调组织宿主使用同一 owning validator。 | NOT RUN |
| BUG-0196 | L2077 | 既有修复 | 18 | 1.250000 等超范围费率拒绝，字符串精度与边界保留。 | NOT RUN |
| BUG-0197 | L1704 | 既有修复 | 18 | DONE/WAIVED 新 key 改判 409；同 key replay 不重复审计。 | NOT RUN |
| BUG-0198 | L2079 | 新增修复 | 10 | 无有效加班 policy 申请前拒绝，执行时再次确认并冻结快照。 | NOT RUN |
| BUG-0199 | L2080 | 既有修复 | 2、18 | 参保区间与方案有效期一致，完全不重叠零写入。 | NOT RUN |
| BUG-0200 | L2081 | 新增修复 | 10 | 差旅 change/apply 对 leave/OT/attendance 检查与 create 一致。 | NOT RUN |
| BUG-0201 | L2082 | 新增修复 | 11 | 未来业务日真实 task assignee 专用队列和审批可用，非任务主体拒绝。 | NOT RUN |
| BUG-0202 | L2083 | 新增修复 | 11 | 两层保留 domain override 理由；管理员长理由成功、短理由 422。 | NOT RUN |
| BUG-0203 | L2084 | 新增修复 | 12 | 通用 withdraw 后行程和依赖变更同步取消，tasks/queue 无残留。 | NOT RUN |
| BUG-0204 | L2085 | 新增修复 | 12 | 取消已批行程收尾 pending change cases，随后不能错误 APPLIED。 | NOT RUN |
| BUG-0205 | L2086 | 新增修复 | 10 | travel→OT 和 OT→travel 冲突顺序均拒绝，无 confirmed OT fact。 | NOT RUN |
| BUG-0206 | L2087 | 新增修复 | 10 | travel→leave 和 leave→travel 一致拒绝，无 RESERVE/CONSUME。 | NOT RUN |
| BUG-0207 | L2088 | 新增修复 | 13 | APPROVED/CONSUMED + revoke:false 拒绝；默认撤销真实逆转。 | NOT RUN |
| BUG-0210 | L2089 | 新增修复 | 15 | 公司本地日起点含、次日起点不含，UTC/微秒/DST 边界正确。 | NOT RUN |
| BUG-0176 | L1835 | 既有修复 | 5、18 | REGULAR 永不显示 void-correction，合法 CORRECTION 保留。 | NOT RUN |
| BUG-0178 | L2096 | 新增修复 | 6 | PENDING_EFFECTIVE 标签正确，激活入口与续签/终止状态准确。 | NOT RUN |
| BUG-0179 | L2097 | 新增修复 | 7 | 同有效日/条款新 key 再激活业务 no-op，无重复 ACTIVATION/audit。 | NOT RUN |
| BUG-0181 | L2098 | 新增修复 | 8 | 每个旧 PUBLISHED→ARCHIVED 都有 before/after/actor/request 审计。 | NOT RUN |
| BUG-0183 | L13457 | 既有修复 | 17、18 | 四类子档案未来 retirement_effective_on 不立即退役，缺日期拒绝。 | NOT RUN |
| BUG-0185 | L1722 | 既有修复 | 7、18 | direct terms 薪资字段 422；合同快照工资保持历史、无第二金额 writer。 | NOT RUN |
| BUG-0208 | L1836 | 既有修复 | 13、18 | 一次成功撤销恰好一次业务撤销审计，重放零增量。 | NOT RUN |
| BUG-0211 | L2102 | 新增修复 | 14 | 未读列表/计数/全部已读均 valid&&!read，全部仍保留失效占位。 | NOT RUN |
| BUG-0212 | L13434 | 新增修复 | 16 | 旧 descriptor 路由对范围外对象 404；签名下载原有保护不变。 | NOT RUN |
| BUG-0213 | L1837 | 既有修复 | 18 | null 未分配、字段省略/遮蔽分别显示正确文案。 | NOT RUN |
| BUG-0214 | L2105 | 新增修复 | 17 | 目标有效性、申请持久状态、生效失败/重试/升级与真实决定一致。 | NOT RUN |
| BUG-0215 | L1843 | 既有修复 | 18 | 六分支 as_of 的过滤、分页 total、端点边界分别断言。 | NOT RUN |

### 2.6 文档差异与本次审批决策

1. **BUG-0121：** 报告 §26.283/284 及后续旁证认为 UI 与后端能力应当一致，但同时明确未判断只读预设是否有意。ADR-0047/0048 则规定二者独立。本计划建议：保留独立授权，按 Step 3 的静态白名单为 HR_ADMIN 补齐现有管理操作，为 SYSTEM_ADMIN 补齐 audit/export；不撤业务能力、不从 capability 自动生成 UI grant。批准本计划即批准这些明确的默认 UI 预设变更；显式撤权的存量角色仍保留撤权。
2. **BUG-0097：** Accepted ADR-0012 的“Feature flags are not wired to real domain routes in this reference build”及已批准 Step42 的 reference-only 选择共同明确当前边界。逐号记录该设计证据与现有接口行为，不擅自把旗标接到所有路由、工资或状态机。
3. **BUG-0133：** 同 code 合同模板递增版本是既有显式设计；不能用禁止重复 code 的方式修复。真正版本回退与审计缺口由 BUG-0180/0181 验证。
4. **BUG-0134/0135/0138、旧员工角色/SELF 场景：** 按当前管理后台与官方初始化命令复测。缺 demo 主管账号/假期账户/法定参数应显式准备，不通过员工创建自动 provision IAM 或恢复员工门户。
5. **BUG-0104：** 旧 2026-12-11 计划 PA-008/Q10 曾限为 service-level，并未交付生产 UI，也没有 Accepted ADR 将此登记缺陷判为非缺陷。本次“全部真实缺陷”的范围要求补最小原生读入口；本草案在既有 SystemAuditPage 接入两项现成投影，保持现有 MFA/capability 中间件，不新建治理控制面。
6. **BUG-0121 扩证：** R35（报告约 13325 行）的模板/投递/重试无入口事实一并处理；新增 UI 资源只属通知管理区域。原 inbox 的 page_action 身份和 caller-scoped 行为保留，不能因同页新增管理资源而使普通管理账号无法标记已读。
7. **0214 持久投影：** 仅展示 Workflow 读状态不足以解决本表永久 SUBMITTED；新增 People-owned effect_status 及幂等同步命令，申请 status 表示审批结果，effect_status 表示实际应用结果。此项是本次缺陷所需的领域投影修复，不改变 Workflow 状态图。

### 2.7 二阶 / 三阶影响与采用理由

- 授权采用访问控制中的“执行权”和“展示权”分离：只修明确遗漏与管理预设。自动 capability→UI 映射会使后续权限发布失去表达只读界面的能力，并可能将 clone/custom role 的撤权恢复。
- Time 采用数据库一致性中的“同一不变量在所有写入口重检”，并复用既有期间互斥。只修某个按钮会让反向申请、异步 effect 和并发再次产生冲突；统一三种实际写入谓词可避免长期复制漂移。
- Workflow/People/Travel 采用进程状态与应用结果分离的投影方式。批准不等于生效，取消不能只隐藏列表；收尾依赖 tasks/links 后，下游考勤和工资才能消费可信终态。
- 合同采用业务幂等与传输幂等分离：不同 Idempotency-Key 的相同激活仍是 no-op。已签条款不由重复激活隐式改写，减少审计噪声和工资来源歧义。
- 导出采用集合查询与分页展示分离，保留同一授权投影；日期查询采用本地日→UTC 半开区间，避免末秒/微秒/DST 边界人为补丁。
- 局部布局随实际容器宽度变化；额外纵向高度交给现有 drawer body 滚动。保持共享错误原语避免再次引入 BUG-0225 或影响 94 个 BusinessField 使用文件。

### 2.8 需求 / 方案文档逐项符合性

| 已确认约束 / 方案 | 本计划落实 | 需要明确的边界 |
| --- | --- | --- |
| 全量审计报告 R32 与历史冻结索引（`docs/testing/后台管理系统全量测试与缺陷审计报告.md`） | §2.5 冻结52 + 附录A 其余178，逐编号独立判据，25编号明确实施、其余复用当前修复 | 旧PASS不继承，原BUG-0225保持CLOSED；不存在0173不补造。 |
| `docs/HRMS_V1.0_解决方案_第一性原理重构.md` 的事实/关系/时间/决定/账目边界；`docs/01-architecture.md`、`docs/03-data-model.md` | 一事实一owner、Contracts、业务幂等、持久决定与应用投影、UTC+公司business date | 旧方案中的tenant/自助表述以已批准V2.5管理后台规则为准，不能借全修复恢复SELF或SaaS控制面。 |
| `docs/FactoryHR_V2.4_需求与技术设计说明书.md`；`docs/07-business-rules.md` | Step2/5/7/10/13验证钱整数、规则版本、immutable payroll、freeze与ledger净额 | 不修改计薪算法、publication状态图或既有钱/税务历史。 |
| `docs/02-permissions.md`；ADR-0047/0048；`docs/implementation/v27/requirements-breakdown.md` | Step3精确预设、编译UI/action、唯一page/role snapshot writer、scope/field反例 | 展示与执行独立；91对静态产品预设不从capability推导，显式撤权/自定义不能强制恢复。 |
| `docs/06-workflows.md`；Accepted ADR-0005；现有Case/Decision/Effect Contracts | Step10–12原合法edge、所有case先锁、Time owner终态；Step17最终Decision+独立effect结果 | 原public权限/状态规则保留；因果收尾仅是真实持久root终态的合法依赖后果，无session伪造。 |
| `docs/05-ui-guidelines.md`、ADR-0041、`docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md` | Step3/4原页面区域、BusinessForm/Field、SearchPanel/Field、compact lazy picker与局部容器布局 | 不改菜单授权、全局Element内部CSS或共享form contract，不加第二UI库。 |
| `docs/adr/0012-configuration-and-feature-release.md` + 已批准Step42 | BUG0097 reference-only设计证据与真实行为/披露验证 | 不把仅有service/synthetic-route等同live kill-switch，不扩大实际路由拦截。 |
| `docs/superpowers/plans/2026-12-07-admin-audit-24-defects-implementation-plan.md` | 0001–24复用其已落源码、真实worker/DB/browser独立断言 | 其过时历史状态、fixture、部署结果不是本轮PASS。 |
| `docs/superpowers/plans/2026-12-11-054cf234-audit-remediation-implementation-plan.md`；docs/execution/2026-12-15-bug-0129-0141/ 与 2026-12-15-bug-0142-0146/ | 0025–147逐号验收；0103既有configuration能力复用；0104/0105/0121遗漏在本次补齐 | 原access-review service-level选择没有交付UI，本次在已有审计页最小接入；与旧限范围差异已明确列为草案修订。 |
| `docs/superpowers/plans/2026-12-16-bug-0148-0159-audit-remediation-implementation-plan.md`；`docs/plans/2026-12-17-factoryhr-bug-0160-0164-implementation-plan.md` | 0148–164保留真实并发/scope/worker/动态审批残余的独立验证 | 0150→0160、0154→0162、0151/0157→0163不能只测后一个而关闭两个不同触发。 |
| 根/ backend AGENTS 的TDD、forward-only、Contracts/route/action/tests同批、证据规则 | 各Step先行为RED、修改后GREEN；契约/生成物在发生行为变化的Step同步；Step19做最终门禁 | 本轮只文档静态校验；Coding未批、迁移/软件测试/部署NOT RUN。pure V2.7/V2.6不新增全matrix要求，但本全修任务提交前遵循现有gate:all。 |

### 2.9 Impact Map 的自审结论

- **直接修改：** 各Step Target是唯一执行白名单；新增范围限于0104既有audit读区域、0105导入grant、0121通知管理区域/两项编译UI资源及两项已有POST动作，以及经真实调查修正的Time owner锁协议和People结果投影。所有API都复用已有route/Contracts，不造不可达stub。
- **关联检查：** role发布/version/会话缓存、同页inbox mark-read、员工import preview/commit、Workflow其他CaseDecisionPort实现、effect retry、month freeze/closing、attendance link/recalc、immutable Payroll输入、合同version/CSV字段上限、People旧成功/失败状态与真实决定、所有附录编号各自触发。
- **确认无需修改：** 全局ActionGate/UiPermissionGate/session evaluator、IAM RoleAuthorizationService与既有catalog writer、通知后端路由/算法、access-review与auth-events后端、Payroll金额/税务算法与publication图、Workflow Decision资格算法/状态图、Lifecycle合同ledger公共payload、共享BusinessForm/Field/FormDrawer样式、canonical signed-download与storage adapter。只运行相应负向/关联验证。
- **风险 / 注意：** 默认preset与已编辑存量角色不同；新UI候选需原page snapshot激活后才可grant。读取当前scope、最终Decision和Time current facts是事实前提；不以page/menu/200/历史PASS冒充授权或生效。新增必要应用文件或业务逻辑时先记录 Plan Adjustment 与最小范围，再执行。

---

## 3. Implementation Steps

后端测试命令的工作目录为 `backend`，前端命令从仓库根目录执行。每一步完成一个独立可验证结果，再更新 Changed Files Tracking 和 Execution Log。新增测试先在未修复代码上执行，确认是目标行为导致失败；已修复历史项先运行既有测试，不为制造 RED 回退代码。

### Step 1 — 锁定全编号处置账本与执行基线

#### Target

- Modify: `docs/testing/后台管理系统全量测试与缺陷审计报告.md`（仅在批准后追加本轮章节）。
- Add: `docs/testing/evidence/audit-remediation-20261229/defect-disposition.json`。
- Add: `docs/testing/evidence/audit-remediation-20261229/verification-summary.md`。
- Reuse: 报告 R32、R25、冻结 52 索引、历史注册正文及现有 evidence inventories。

#### Current Behavior

报告混合冻结状态、旧部署重现、新部署主流程 PASS 与未执行专项。仅看报告顶部或某个旧汇总会漏历史编号或误判关闭。

#### Change

- [ ] 用固定 BUG-[0-9]{4} 扫描全部报告，建立 230 个唯一编号账本；原注册、复现、修复、复测及 Accepted ADR 分开存储。
- [ ] 每条包含 bug_id、原始注册行/章节、当前源码依据、对应 Step、positive/negative/API/DB/browser/downstream 断言、真实 evidence 路径、实际部署 SHA、result、disposition。所有尚未执行的结果初始化 NOT RUN。
- [ ] 显式检查不存在 0173、52 冻结集合恰好全部覆盖、0230/0231 与 0225 状态分别保留；0121/0097/0133 不藏入一般 CLOSED。
- [ ] 记录工作树、安装版本、运行时 meta/build/source parity、迁移状态、healthy stack；只记录不含秘密的摘要。
- [ ] 先复用各 Step 对应测试建立基线；额外现存缺口若超出目标逻辑/文件，完成调查并添加 Plan Adjustment 后执行，不隐含扩大实施。

账本结构使用明确状态，例如：

```text
bug_id: BUG-0174
source_state: GAP_CONFIRMED
implementation_step: 5
positive_result: NOT RUN
negative_result: NOT RUN
db_result: NOT RUN
browser_result: NOT RUN
disposition: OPEN
```

#### Reason

完整性来自编号与独立断言的对应，不能由“主流程通过”推出全部历史缺陷已经消失。

#### Risk

现存报告和 R32 是用户工作树内容；保留原证据和冻结历史，新增章节只描述本轮执行。

#### Verification

- 编号集合 230，冻结集合 52，所有编号有明确 Step/设计依据；没有 NOT RUN/BLOCKED/FAIL 被计为 CLOSED。
- 基线 HEAD 与实际部署分别记录；不同源先更新部署，之后再进行实机验收。

### Step 2 — 补齐四项历史 P1 的专项与下游证据

#### Target

- Test: `backend/tests/Feature/HealthTest.php`。
- Test: `backend/tests/Feature/Payroll/BenefitVersionHistoryTest.php`、`backend/tests/Feature/Payroll/BenefitPayrollInputTest.php`、`backend/tests/Feature/Payroll/BenefitFrozenPayrollTest.php`。
- Test: `backend/tests/Unit/Workflow/EmploymentAssigneeEligibilityTest.php`、`backend/tests/Feature/Workflow/AssigneeEligibilityDecisionTest.php`、`backend/tests/Feature/Platform/AuditQueryTest.php`。
- Inspect: 当前 HealthService/部署 APP_KEY fail-fast、BenefitService/BenefitPayrollInputService、EmploymentAssigneeEligibility 与 audit/export 路由；已有修复代码不重复修改。
- Real evidence: Step 18 的 `frontend/tests/e2e/real/full-audit-defect-closure.spec.ts` 与固定 evidence 目录。

#### Current Behavior

源码已有 APP_KEY 校验、跨参保版本去重、真实审批人资格 reader、audit.export capability+幂等守卫。R25/R62 仍有工资下游和休假不适任审批人等未覆盖分支。

#### Change

- [ ] 运行现有 P1 定向测试，在真实栈执行各编号原始正/反路径。
- [ ] 在 Step 18 的本次 real spec 补未覆盖分支：同 plan 两个 enrollment versions 同月仅一笔 payroll input；APPROVED leave 中不适任 actor 不得决定；management-only 合格账号无需 employee link 也可审批。既有 PHPUnit 用例不重复添加。
- [ ] 无 APP_KEY 的负例在独立测试配置或隔离部署中执行，不修改正在运行的真实密钥；合法 key 的人员加密字段建档、回读成功且不落明文日志。
- [ ] 使用真实 AUDITOR 会话请求 export→403/零导出；授权 actor 缺 key 拒绝，同 key 重放无第二次业务审计，新 key 按原规则处理。
- [ ] 历史错误费用只能经现有 correction/reversal 流程处置；不删除费用行或改已发布工资。若复测证实缺口仍在，记录 FAIL 并申请具体调整。

关键断言：

```text
同 employment + 同 plan + 同 month，旧/新 enrollment version：
  有效缴费事实 = 1；Payroll 员工扣款/单位成本来源各消费一次
停用/休假/缺 WORKFLOW_APPROVER 资格 actor：
  decisions/effects/业务事实增量 = 0
只读 AUDITOR 导出：
  HTTP 403；export 业务结果增量 = 0
```

#### Reason

四项 P1 不能因已找到新守卫就算关闭；计费需证明下游一次消费，资格需证明真实负向拒绝。

#### Risk

计费与审批历史不可变；测试使用新合成对象与独立 actor，原账号/任职/审计历史保持。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'HealthTest|BenefitVersionHistoryTest|BenefitPayrollInputTest|BenefitFrozenPayrollTest|EmploymentAssigneeEligibilityTest|AssigneeEligibilityDecisionTest|AuditQueryTest'
```

预期为目标套件执行通过；真实部署的 API/DB/下游证据单独记录，PHPUnit 通过不代替实机闭环。


### Step 3 — 修复 BUG-0230、0104、0105、0121 的授权预设与实际管理入口

#### Target

- Modify: `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`（明确静态 UI whitelist）。
- Modify: `frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue`、`frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue`、`frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`、`frontend/src/modules/people/contracts/pages/ContractDetailPage.vue`（四个根级 read gate 的局部 fallback）。
- Modify: `frontend/src/modules/platform/pages/NotificationsPage.vue`、`frontend/src/modules/platform/api/notifications.ts`（既有通知管理 API 的实际消费）。
- Modify: `frontend/src/modules/platform/pages/SystemAuditPage.vue`、`frontend/src/modules/platform/api/audit.ts`（既有 access-review / auth/events 只读入口）。
- Modify: `frontend/src/authorization/uiBusinessPermissionCatalog.ts`（仅两项通知管理资源）、`frontend/src/router/registry.ts`（两个既有页面的实际 requiredApis）、`docs/generated/action-input.json`（两个既有 POST 的 PAGE_ACTION）。
- Modify: `docs/audit/2026-11-26-v2-action-gaps.json`（仅移除已被本步真实接入的 POST /v1/notification-templates、POST /v1/notifications/dispatch 两个旧“无页面映射”条目）。
- Modify: `scripts/generate_action_manifest.mjs`、`scripts/audit_action_manifest.mjs`（仅同步三处固定计数断言；见 Plan Adjustment 1）。
- Generate/Modify: `frontend/src/generated/uiBusinessPermissions.ts`、`backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php`、`docs/generated/ui-business-permissions.json`、`backend/database/seeders/sql/iam_ui_permissions.sql`。
- Generate/Modify: `docs/generated/page-actions.json`、`frontend/src/generated/pageActions.ts`、`backend/app/Modules/IAM/Authorization/pageActions.generated.php`、`docs/generated/registered-resources.json`、`backend/app/Modules/IAM/Authorization/registeredResources.generated.php`、`docs/implementation/v27/resource-contract.json`、`docs/implementation/v27/action-disposition.csv`（官方 action generator 的输出）。
- Test: `backend/tests/Feature/IAM/RoleUiPermissionAuthorizationApiTest.php`、`backend/tests/Feature/IAM/RolePagesTest.php`；run existing `backend/tests/Feature/IAM/AccessReviewEndpointTest.php`、`backend/tests/Feature/Platform/NotificationAuditWorkspaceTest.php`、`backend/tests/Feature/Platform/NotificationDeliveryTest.php`。
- Add test: `frontend/tests/unit/peoplePageReadGates.spec.ts`；modify `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`、`frontend/tests/unit/employeeImportExportActions.spec.ts`。
- Operational evidence: `docs/testing/evidence/audit-remediation-20261229/role-authorization-repair.json`（仅脱敏 diff、版本、结果，不包含会话）。
- Reuse only: 唯一 role authorization GET/PUT、iam:sync-catalog、page UI snapshot GET/PUT、UiPermissionGate、session.canAction、既有 ResourceClient/ProjectionResult、DataTable、BusinessForm/BusinessField、FormDrawer/FormDialog；不改全局 gate/session/router evaluator。

#### Current Behavior

HR_SPECIALIST 四页缺 read UI、员工导入缺 import UI，能力和页面入口已存在；已有角色 seeder 跳过补齐。HR_ADMIN 的既有管理页面多数只给 read。NotificationsPage 只有 caller-scoped inbox，没有模板、dispatch、投递管理和真正 delivery retry 控件；现有“重试”仅重新拉 inbox。SystemAuditPage 未消费 /v1/access-review 和 /v1/auth/events。添加 grant 无法解决没有控件的问题。

#### Change

- [ ] RED：新/现存 HR_SPECIALIST 四页正常内容与员工 import 可达；缺 read 角色看到本页拒绝说明；HR_ADMIN 的通知模板/投递入口必须发真实管理 API；SYSTEM_ADMIN/AUDITOR 可从审计页读取实际访问复核。分别断言缺 UI、缺 capability、scope 外和对象终态仍拒绝。
- [ ] HR_SPECIALIST 明确增量为五对：people.position/read、people.movement/read、people.contract/read、people.contract.detail/read、people.employee/import。people.employee/read 以及全部既有 grants 保留；不新增 create/update/approve 能力或业务 SELF。
- [ ] HR_ADMIN 采用下表静态 whitelist：原草案 86 对 + 两项通知管理资源 5 对 = 91 对；SYSTEM_ADMIN 的 platform.audit 增加 export 并保留 read。SUPER_ADMIN 继续复用既有“所有已发布 compiled 项”设计；其他角色不自动增管理 grant。

| HR_ADMIN page_key | approved default UI operations |
| --- | --- |
| people.employee | create, delete, export, import, read, restore, update |
| people.employee.detail | create, delete, read, update |
| people.department | create, delete, export, read, update |
| people.position | create, export, import, read, update |
| people.movement | approve, create, read, update |
| people.contract | archive, create, create_template, publish_template, read, update |
| people.contract.detail | read, update |
| time.attendance | create, delete, export, import, read, update |
| time.leave | approve, create, delete, read, update |
| time.overtime | approve, create, read, update |
| time.travel | approve, create, publish, read, update |
| talent.performance | approve, create, publish, read, update |
| talent.recruitment | approve, create, read, update |
| talent.training | create, delete, publish, read, update |
| benefits.plan | create, delete, read, update |
| platform.notice | archive, create, delete, publish, read, update |
| platform.workflow | approve, create, read, review, update |
| reporting.report | export, read |
| payroll.run / payroll.run.detail | read |
| platform.notification.delivery | create, read, update |
| platform.notification.template | create, read |

- [ ] 两个新 compiled 资源均 pageCode=notifications、kind=SECTION：platform.notification.delivery 的 read/create/update，platform.notification.template 的 read/create。没有 inbox 资源或新页面；所有新键在同一现有 catalog 编译，不引入第二 catalog。
- [ ] NotificationsPage 增加两个独立管理区域。可见性与请求前置同时要求精确资源 read UI 与相应 notification.delivery.manage / notification.template.manage；隐藏区域零请求，切换时只加载选中区域。投递列表按既有 status/PENDING,SENT,FAILED + page/page_size 查询并显示状态、次数、错误、收件账号；SENT 不显示重试。retry 使用现有 notifications.delivery.retry page action + delivery/update UI + backend capability，并保留 Idempotency-Key；成功刷新管理列表，不调用 inbox.reload 伪装管理重试。
- [ ] 模板列表消费 GET /v1/notification-templates，新增模板表单只提交现有 code/channel/subject/body，channel 限现有三值；dispatch 表单只提交 event_key/template_code/recipient_user_id/variables。template 使用懒加载紧凑 el-select、分页 100 行且可以继续加载；recipient 使用本页远程 el-select 复用 GET /v1/users 的 q/status/page/page_size 查询，只有 iam.user.read 才请求，不提供裸 ID 输入。variables 由名称+标量值字段生成，不支持任意对象/表达式；稳定 event_key、命令 key 仅在明确新命令重建，失败重试复用。
- [ ] 同步两个真实 PAGE_ACTION：notifications.template.create → POST /v1/notification-templates / notification.template.manage / UI create；notifications.delivery.dispatch → POST /v1/notifications/dispatch / notification.delivery.manage / UI create。现有 delivery.retry action 保留；两项原 action gap 仅在控件、接口、测试、生成物一起落地时删除。
- [ ] **同页二阶影响：** 当前 mark-read 的 ActionGate 因 notifications 尚无 UI catalog 而只判断 page_action；新增管理资源后 generic any-key 检查会误使普通 inbox 用户失去标记已读。仅此页的两处 inbox 控件改为直接消费同一个 session.canAction('notifications','engagementNotificationsRead') 与 valid/!read 条件，保持原实际授权等价；不改变 ActionGate，也不从 capability 补 UI grant。管理控件外层仍必须用精确 UiPermissionGate，不能靠 any-key 交集放行。
- [ ] SystemAuditPage 增加可展开的“访问复核”和“授权事件”只读区域，保留 platform.audit/read 与 iam.audit.read 前置；展开才分别调用 GET /v1/access-review 和 GET /v1/auth/events。前者显示 generated_at、unused_high_risk_bindings、sod_risks，后者消费现有分页 AuthEvent 信封；不新增绑定编辑/撤权/导出能力。沿当前 mfa.enrolled 中间件处理明确拒绝，既有安全页可以承接用户主动操作，不新增强制 MFA 流程。
- [ ] 四页根级 UiPermissionGate 增加 ReportsPage 已有静态 #fallback 模式。写/approve/Tab gate 不改变；page 只授按钮/Tab、缺 read 的独立语义保持。
- [ ] 按顺序生成 UI/action artifacts，运行对应 check。新安装通过既有 install/catalog/seed 路径验证；现存环境先 iam:sync-catalog --dry-run 核对仅预期差异，再原命令发布。已有 catalog 的新候选默认 RETIRED/unconfigured，因此必须 GET /v1/system/pages/notifications/ui-permissions，合并原完整 operations 与本步五对，用原 PUT 激活配置；保留自定义/显式撤销项，携 expected_version/catalog_version/reason/Idempotency-Key，409 必须读取新快照。不能只生成文件就假定存量角色可以获得这些新 grant。
- [ ] 最后 GET /v1/roles/{roleCode}/authorization，只修已证明默认遗漏的 HR_SPECIALIST、HR_ADMIN、SYSTEM_ADMIN 标准预设；PUT 完整 pages/ui_permissions，省略 capabilities。91 对是静态产品预设，不按当前 capability 动态推导。存在明确撤权/自定义策略的目标不强制恢复；记录需要按实际配置验证的拒绝结果。无 diff 不写，409 fresh merge，authority history 不删除。
- [ ] 复用现有 fresh-snapshot 竞争更新测试；同时检查新 UI publication 与角色授权版本竞争、会话失效后的重新登录，以及普通 inbox 角色没有管理 grants 时标记已读依旧可用。

```php
// RolePageAssignmentCatalog.php 的 HR_SPECIALIST 片段，其余既有条目保留
'people.employee' => ['read', 'import'],
'people.position' => ['read'],
'people.movement' => ['read'],
'people.contract' => ['read'],
'people.contract.detail' => ['read'],
```

```ts
// NotificationsPage.vue：仅 inbox 已存在的动作，保持原 page_action 身份
const canMarkInboxRead = computed(() =>
  session.canAction('notifications', 'engagementNotificationsRead'),
)
const canReadDeliveries = computed(() =>
  session.uiCan('platform.notification.delivery', 'read') &&
  session.can('notification.delivery.manage'),
)
```

```vue
<template #fallback>
  <section class="panel" role="status">
    <h2 class="panel__title">无权查看</h2>
    <p class="panel__subtitle">当前账号没有此页面的查看权限，请联系管理员。</p>
  </section>
</template>
```

新 API wrapper 复用 ResourceClient，只解码已存在的服务器信封：listNotificationDeliveries({status,page,pageSize})、listNotificationTemplates({page,pageSize}) 返回 PageResult；createNotificationTemplate、dispatchNotification、retryNotificationDelivery 返回既有 row；getAccessReview 返回 AccessReviewData；listAuthorizationEvents 返回 PageResult<AuthEvent>。目录/列表空值、信封缺必填值和结构错误用现有 ApiError，不用 catch-null 吞错。

#### Reason

从默认数据、存量发布和真实控件三个层面闭环，消除“页面能进但行为不可达”。通知管理与个人 inbox 是不同对象权限，局部保留原 action 判断避免跨区域权限污染；访问复核只读消费当前契约，不引入新 IAM。

#### Risk

HR_ADMIN 将显示更多已注册管理操作，后端 object/capability/SOD 仍必须实际验证。新 UI 候选发布、role snapshot 冲突和缓存失效需真实运行。通知管理不能泄露给普通 inbox 用户；收件账号选择依旧受原 IAM/MFA 约束。不得将 audit read 推成 export 或将菜单组作为授权 selector。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'RoleUiPermissionAuthorizationApiTest|RolePagesTest|AccessReviewEndpointTest|NotificationAuditWorkspaceTest|NotificationDeliveryTest'
pnpm ui-permissions:generate
pnpm actions:generate
pnpm ui-permissions:check
pnpm actions:check
pnpm --dir frontend exec vitest run tests/unit/peoplePageReadGates.spec.ts tests/unit/employeeImportExportActions.spec.ts tests/unit/NotificationAuditWorkspace.spec.ts tests/unit/PositionWorkspace.spec.ts tests/unit/MovementWorkspace.spec.ts tests/unit/ContractWorkspace.spec.ts tests/unit/sessionUiPermission.spec.ts
```

生成与测试按上述实施顺序执行，backend PHPUnit 在 backend、pnpm 命令在根目录运行，不能将两个目录混用。真实标准角色与独立缺 UI/capability 角色完成四页、平台 import preview→commit、IN_APP 模板→dispatch→delivery→retry、access-review/auth/events 正反例。浏览器取证仅合成收件账号/IN_APP；EMAIL/WECHAT_WORK 不发送真实外部消息。管理区域隐匿时无管理请求，普通 inbox 标记已读仍成功；AUDITOR export 403 与零导出事实独立验证。

### Step 4 — 修复 BUG-0231 员工抽屉薪酬状态标签布局

#### Target

- Modify: `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue`（scoped styles）。
- Test: `frontend/tests/e2e/real/form-search-conformance.spec.ts`。
- Inspect only: BusinessForm、BusinessField、FormDrawer、BUG-0225 已关闭错误节点实现。

#### Current Behavior

员工抽屉实际内部约 592–608px，fieldset 仍为两列，而共享 form/field 在窄容器/视口将 span-2 降为单列。薪酬状态长标签进入约半宽列，覆盖相邻基本工资。仅调整宽视口 media query 无法覆盖桌面抽屉。

#### Change

- [ ] RED：复用真实 conformance 页面的员工新建路径，采集 label/checkbox/所属 BusinessField/基本工资的 bounding boxes，证明当前三个原视口有交叠或越界。
- [ ] 在本组件 scoped CSS 中，沿用 BusinessForm 的 <=759px 容器断点与 BusinessField 的 <=879px viewport 分支，使本地 fieldset 同步单列；宽容器仍双列。
- [ ] 该 checkbox 的 item/root 设置 min-width:0、max-width:100%、height:auto；本地 label 使用 white-space:normal、overflow-wrap 与正常行高，避免内部单行最小宽度撑列。
- [ ] 使用真实所属容器而非仅外部 viewport 判断；不改 compensationPending 值、工资字段含义或提交 payload。
- [ ] 覆盖 compensationPending true/false、error/help 节点与横向滚动；错误仍在字段正常流内，BUG-0225 原关闭行为保留。

```css
@container (max-width: 759px) {
  .employee-drawer__group { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 879px) {
  .employee-drawer__group { grid-template-columns: minmax(0, 1fr); }
}
/* data-testid 只限定本地薪酬状态 checkbox，不能全局修改 Element Plus。 */
.employee-drawer__group :deep([data-testid="compensation-pending"]) {
  min-width: 0; max-width: 100%; height: auto;
}
.employee-drawer__group :deep([data-testid="compensation-pending"] .el-checkbox__label) {
  white-space: normal; overflow-wrap: anywhere;
}
```

#### Reason

布局必须与实际容器及共享 span 归一规则一致；局部修复即可消除标签与邻列冲突。

#### Risk

窄抽屉纵向变长，由现有 body 滚动承载；必须确认 footer、焦点、帮助/错误文案不被遮挡。共享 BusinessField 不改，避免影响其他表单。

375px 存在既有共享 640px drawer 部分裁出视口的可见性限制；本次仍验证所属字段内的标签/工资/错误几何及 footer、焦点，明确记录裁切，不把字段几何 PASS 表述为整个移动抽屉可读性 PASS。该限制不扩大为共享 overlay 重设计。

#### Verification

```powershell
$env:HRMS_BACKEND_URL='http://localhost:5180'
$env:HRMS_FRONTEND_URL='http://localhost:5180'
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/form-search-conformance.spec.ts --project real-chromium
```

至少验证 1920×1080、1440×900、640×900、375×812：label rect 在所属 field 内、与基本工资 rect 不相交、无水平 overflow；invalid submit 不发送新增员工请求且 DB 零新增。截图只使用合成信息。

### Step 5 — 修复 BUG-0174/0175 的 Payroll 命令与动作投影

#### Target

- Modify: `backend/app/Modules/Payroll/Services/ApprovalService.php::review`。
- Modify: `backend/app/Modules/IAM/Authorization/ObjectAllowedActionResolver.php`（reopen allowed states）。
- Test: `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php`、`backend/tests/Feature/Payroll/PayrollReopenTest.php`、`backend/tests/Feature/Payroll/PayrollReopenApproverAuthorizationTest.php`（均同目录）。
- Test: `backend/tests/Unit/Authorization/AllowedActionResolverTest.php`。
- Inspect only: ReopenService、PayrollStateMachine、Payroll publication / immutable snapshots。

#### Current Behavior

review 加锁和 SOD 后直接 transition；核心 APPROVED→REVIEWED edge 为受控 reopen 所需，却被普通 review 重用。动作投影的 reopen states 含 INPUT_LOCKED、遗漏 APPROVED 与 CALCULATED_WITH_BLOCKERS。

#### Change

- [ ] RED：APPROVED 普通 review 必须 409，批次状态、已记 review/approve 决定、snapshot/hash 和审计无业务变更。
- [ ] 在原 lockRun 后、任何 review 决定/transition 前要求当前状态 CALCULATED；继续使用原 SOD 与 transaction，不删除为受控 reopen 保留的状态图 edge。
- [ ] reopen allowed_states 对齐现有 ReopenService：CALCULATED、CALCULATED_WITH_BLOCKERS、REVIEWED、APPROVED；移除 INPUT_LOCKED。
- [ ] table-driven 测试验证每个状态的 allowed_actions 与实际命令结果，包含 REGULAR 无 void-correction、published/paid 不可 reopen。
- [ ] 受控 reopen 保留双人独立授权、重新计算 hash 与 immutable publication；不修改 payroll 算法、工资来源或 Workflow state machine。

review 在原 lockRun 后执行的完整前置分支：

```php
$status = $run->status instanceof PayrollRunStatus
    ? $run->status
    : PayrollRunStatus::from((string) $run->status);
if ($status !== PayrollRunStatus::CALCULATED) {
    throw new ConflictException('Only a calculated payroll run can be reviewed.', [
        'reason' => 'PAYROLL_RUN_NOT_REVIEWABLE',
        'status' => $status->value,
    ]);
}
```

沿用既有 enums/exception；该分支在 SOD/transition 的业务写入之前。动作投影的完整配置行：

```php
'payroll.run.detail.reopen' => ['CALCULATED', 'CALCULATED_WITH_BLOCKERS', 'REVIEWED', 'APPROVED'],
```

#### Reason

入口必须表达普通 review 的业务前置条件，读投影必须反映已经存在的合法命令规则。

#### Risk

不能删除 APPROVED→REVIEWED 核心 edge，否则合法 reopen 也被破坏；需要同时验证两条路径及未授权 actor。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'PayrollHttpLifecycleTest|PayrollReopenTest|PayrollReopenApproverAuthorizationTest|AllowedActionResolverTest'
```

实机 calculate→review→approve 后普通 review 拒绝，双人 reopen 正常；已发布 payslip、税务/YTD/原 snapshot 哈希保持不变。该步骤只修命令守卫和投影。

### Step 6 — 修复 BUG-0178 合同等待生效展示与操作状态

#### Target

- Modify: `frontend/src/modules/people/contracts/api.ts`（ContractDisplayStatus、normalizeContract、status label/tone）。
- Modify: `frontend/src/modules/people/contracts/pages/ContractDetailPage.vue`、`frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`。
- Test: `frontend/tests/unit/ContractWorkspace.spec.ts`。
- Regression: `backend/tests/Feature/People/ContractWorkspaceTest.php`。

#### Current Behavior

详情历史 snapshot 已处理 PENDING_EFFECTIVE，但合同主对象 normalize 缺该显示状态；详情激活条件与列表续签/终止条件没有一致表达后端状态规则。

#### Change

- [ ] RED：未来已激活合同显示“待生效”；DRAFT/PENDING_EFFECTIVE 显示合法激活入口，待生效/已过期/已终止不得误显示续签/终止。
- [ ] ContractDisplayStatus 与 label/tone 补 PENDING_EFFECTIVE，并从现有 snapshot status 统一映射；不要由中文标签反推业务状态。
- [ ] 详情 canActivate 使用 DRAFT/PENDING_EFFECTIVE；列表/详情续签、终止只对后端规则允许的有效状态开放，保留各自 capability、UI gate 和 available action checks。
- [ ] 回归 BUG-0177 expired 状态与只读角色，合同详情 wrapper/route 复用不变。

实际 status 映射与按钮条件的核心增量：

```diff
 export type ContractDisplayStatus =
   | 'DRAFT'
+  | 'PENDING_EFFECTIVE'
   | 'EFFECTIVE'

   const serverStatus = row.status.toUpperCase()
   if (serverStatus === 'DRAFT') return 'DRAFT'
+  if (serverStatus === 'PENDING_EFFECTIVE') return 'PENDING_EFFECTIVE'
```

```ts
const canActivate = computed(() =>
  session.can('people.contract.manage') &&
  contract.value !== null &&
  ['DRAFT', 'PENDING_EFFECTIVE'].includes(contract.value.display_status),
)
```

在现有 label/tone 表中加入 PENDING_EFFECTIVE→待生效，使用已有 warning 等待态 tone；列表合法状态使用 display_status 的 EFFECTIVE/EXPIRING 等后端允许集合，避免中文 label 判断。

#### Reason

同一合同的主对象、历史 snapshot 和按钮必须共享准确状态含义。

#### Risk

等待生效与已生效是不同业务事实；不能靠日期显示强行修改合同状态，也不能只隐藏按钮替代后端 guard。

#### Verification

```powershell
pnpm --dir frontend exec vitest run tests/unit/ContractWorkspace.spec.ts
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter ContractWorkspaceTest
```

实机 DRAFT→未来激活→PENDING_EFFECTIVE→生效日 ACTIVE，列表/详情标签及操作一致；HR_SPECIALIST read 正向与写操作反向一起验证。

### Step 7 — 修复 BUG-0179 合同重复激活的业务幂等

#### Target

- Modify: `backend/app/Modules/People/Services/ContractLifecycleService.php::activate`。
- Test: `backend/tests/Feature/People/ContractLifecycleTest.php`、`backend/tests/Feature/People/ContractVersionAppendTest.php`、`backend/tests/Feature/People/ContractAgreedTermsTest.php`。
- Modify/generate in this Step: `docs/openapi/openapi.yaml` 的既有activation业务幂等说明、`frontend/src/generated/api.ts`（若只有description不改变类型，记录生成零diff）。
- Reuse only: `backend/app/Modules/Lifecycle/Contracts/EmploymentContractVersionLedger.php::history(int $contractId, bool $currentRead = false): array`、现有 lockContractHistory、agreedTerms、append、公司 business date 与命令幂等。

#### Current Behavior

PENDING_EFFECTIVE 在新 Idempotency-Key 再次激活时会重复 append ACTIVATION；传输幂等只识别相同 key。原草案误比较 history 并不返回的 effective_to，条件恒不能匹配。

#### Change

- [ ] RED：两个不同 key 的同 contract/start/effective/agreedTerms 激活后，仅一个 ACTIVATION 和一次真实首次激活审计；第二次业务 no-op 仍返回同一版本。
- [ ] 沿原 lockContractHistory 后调用 history(contractId, currentRead:true)，筛选 ACTIVATION 并按 document_version/id 选最新一条；不从其他历史变更推断激活事实。
- [ ] 保留有效日必须等于合同 start_date 的原校验。用现有 agreedTerms 归一整数金额与大写 currency；比较公共 effective_from、snapshot.after.start_date/end_date 和 snapshot 顶层 agreed_salary_cents/agreed_currency。end_date 的 null 按 BusinessDate::OPEN_END 处理，不读取不存在的 effective_to。
- [ ] PENDING_EFFECTIVE 且已有激活：同意图返回当前 contractPayload 和既有 version，不 append、不记录重复激活审计；意图不同在任何 save/append 前返回 409 CONTRACT_ACTIVATION_INTENT_MISMATCH，仍走既有 amendment 流程。
- [ ] 同一激活的业务生效日到达时，若确有 PENDING_EFFECTIVE→ACTIVE 的实际推进，只保存这一状态变化并记录真实增量，返回同一 ACTIVATION version；不修改旧 snapshot、工资或历史版本。ACTIVE 及其他原不允许状态仍按既有 guard 拒绝，不额外扩展 lifecycle edge。
- [ ] DRAFT 首次激活沿原 overlap guard、append 和 audit；同 key replay 保留命令原响应。并发由现有合同/history lock 串行，不能跨域直读 Lifecycle 模型。

```php
/** @param array<string, mixed> $version @param array<string, mixed> $agreed */
private function activationMatches(array $version, array $agreed, string $from, string $to): bool
{
    $snapshot = (array) ($version['snapshot'] ?? []);
    $after = (array) ($snapshot['after'] ?? []);
    $recordedTo = $after['end_date'] ?? BusinessDate::OPEN_END;

    return ($version['change_type'] ?? null) === 'ACTIVATION'
        && ($version['effective_from'] ?? null) === $from
        && ($after['start_date'] ?? null) === $from
        && (string) $recordedTo === $to
        && ($snapshot['agreed_salary_cents'] ?? null) === $agreed['agreed_salary_cents']
        && ($snapshot['agreed_currency'] ?? null) === $agreed['agreed_currency'];
}
```

此 helper 的 $to 来自当前合同 end_date ?? BusinessDate::OPEN_END；$agreed 由原 agreedTerms 返回，两键均存在。不同 reason/request key 不构成新的激活意图；合同 period/约定条款差异才拒绝。历史缺 ACTIVATION snapshot 不凭猜测返回成功，保留显式异常与原事实供专项验证。

#### Reason

一次业务激活只能产生一次不可变事实，客户端换 key 不能重写历史；必须依据 Contracts 真实字段实现比较。

#### Risk

生效日推进与重复请求需分别判断，旧 PENDING 快照仍为历史事实。不能将未匹配的历史记录静默补成成功，不能为本修复更改 Payroll 读取的合同薪资规则。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'ContractLifecycleTest|ContractVersionAppendTest|ContractAgreedTermsTest'
```

真实新 key 重复、同 key replay、两个并发激活、开放截止日、差异条款/有效日拒绝、生效日前后；版本与业务审计增量明确，BUG-0185 的 direct terms 薪资字段仍拒绝，工资不可变历史 hash 不变。

### Step 8 — 修复 BUG-0181 合同模板隐式归档审计

#### Target

- Modify: `backend/app/Modules/People/Services/ContractLifecycleService.php::publishTemplate`。
- Test: `backend/tests/Feature/People/ContractLifecycleTest.php`。
- Reuse: 当前同 code 全版本锁、单调版本检查与业务审计 writer。

#### Current Behavior

新版本 publish 时旧 PUBLISHED rows 被批量归档，缺逐行 before/after 业务审计。版本单调与并发锁的 BUG-0180 已修复。

#### Change

- [ ] RED：发布 v2 后 v1 PUBLISHED→ARCHIVED 有真实 actor/request/reason、before/after；新版本 publish 审计仍恰好一条。
- [ ] 使用当前已锁 collection 找旧 PUBLISHED rows；逐旧行保存并记录 archive 审计，再发布目标行，保持同一 transaction。
- [ ] 同 key replay 或已发布目标不重复 archive/audit；旧 DRAFT 低版本发布仍 409。失败时整批归档和审计回滚。
- [ ] 不改变同 code 多版本设计，也不改任何已合并迁移。

替换批量 archive 的 owning writer 代码，复用已经锁定的版本集合：

```php
foreach ($versions as $previous) {
    if ((string) $previous->status !== 'PUBLISHED') {
        continue;
    }
    $before = $this->templatePayload($previous);
    $previous->forceFill(['status' => 'ARCHIVED'])->save();
    $this->audit->record(
        actorUserId: $actorUserId,
        action: 'people.contract.template.archived',
        aggregateType: 'contract_template',
        aggregateId: (int) $previous->id,
        before: $before,
        after: $this->templatePayload($previous),
        metadata: ['superseded_by_template_id' => $templateId],
    );
}
```

目标 publish 保存与原审计继续放在同一事务中，request 上下文由现有 AuditRecorder 保留。

#### Reason

隐式状态变化也是可审计业务事实，批量 SQL 的便利不能消除各行历史。

#### Risk

额外逐行审计必须在原锁顺序与事务内；避免重复、漏 actor 或出现目标发布失败但旧模板已归档。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter ContractLifecycleTest
```

真实 v1→v2、低版本回退拒绝、重复 key/新 key、并发 publish；DB 单一 PUBLISHED、审计逐行准确。BUG-0133/0180 的设计与旧修复保持。

### Step 9 — 修复 BUG-0182 合同导出首批截断与真实审计行数

#### Target

- Modify: `backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php::exportContracts / csvResponse`。
- Test: `backend/tests/Feature/People/ContractLedgerFilterTest.php`、`backend/tests/Feature/People/ContractWorkspaceTest.php`。
- Modify in this Step: `docs/openapi/openapi.yaml` 中既有 export 全集合、page 忽略及日期语义；generate `frontend/src/generated/api.ts` 并验证，只在 Step 19 汇总。
- Reuse only: 当前contractProjection的过滤、scope、as_of、start_date DESC/id DESC排序、字段投影，PHP 自带 php://temp 和既有 StreamedResponse。csvResponse 当前只有本导出一处 caller，不增加通用导出框架或共享 callback API。

#### Current Behavior

export 把默认 page_size=20 的投影当 CSV 全集，又用今天而非投影 as_of 命名和审计。原草案惰性 generator 的查询在 HTTP 响应开始后才实际执行，固定 as_of/排序也不足以防多页之间的新建/删除导致 offset 漏行。

#### Change

- [ ] RED：121 条范围内合成合同 + 范围外记录；导出实际集合等于同 filter/scope/as_of 的完整列表，只有一份表头。空、20/21/100/101、跨 scope 与不合法日期分别断言。
- [ ] export 在一次现有 DB::transaction 中调用原 contractProjection 校验请求、权限与字段；从其 asOf 固定日期。合法 page/page_size 是列表参数，导出后续固定 page=1 起、page_size=100；不合法值仍由原校验拒绝。后续 clone request 只覆写这三个值，复用原过滤/授权投影，保留原 start_date DESC、id DESC 排序。
- [ ] 在当前 MySQL 默认 REPEATABLE READ 的同一事务中完成全部分页读取与 CSV 准备；保留原 start_date DESC、id DESC 稳定排序，并检查 emittedRows 等于同事务首批 total。原主体/字段授权、软删除/合同状态/业务日规则不新写一份查询。真实 MySQL 并发新增/归档验证集合一致；不以 as_of 日期本身等价于数据库快照。
- [ ] csvResponse 只改这一现有私有 helper：rows 为 iterable，先写 php://temp/maxmemory:2097152（超过内存限自动临时文件），检查 fopen/fwrite/fputcsv/rewind 返回值；完整准备成功后才返回 StreamedResponse。任何准备/投影失败在发送响应前抛现有异常，finally/catch 关闭资源，无截断成功响应。
- [ ] 审计在完整准备及总数核对后写一次 people.contract.exported，rows 为真实生成行数，as_of 与 filename 均用解析后日期；metadata phase=FILE_GENERATED 明确这是服务端完整文件准备，不声称客户端已收完字节。审计失败同样不返回成功文件。
- [ ] response callback 仅 rewind/copy 已准备资源，finally 关闭；客户端中断/输出错误不追加“全部下载完成”审计。响应前生成可以把错误作为标准信封返回，传输完成不能由服务端生成审计推断。
- [ ] 空集合只表头与现有 BOM/CSV 编码；字段拒绝/省略不泄露。临时资源只存在运行期，不进入计划、证据或提交。

分页 iterator 放在 export 的数据库事务内，调用 csvResponse 会立即消费它，不在下载 callback 中延迟查询：

```php
$first = $this->contractProjection($request, $principal, 'people.contract.export');
$resolvedAsOf = $first->asOf;
$expectedRows = $first->total;
$rows = (function () use ($request, $principal, $resolvedAsOf): \Generator {
    for ($page = 1; ; $page++) {
        $pageRequest = $request->duplicate(query: array_replace($request->query->all(), [
            'page' => $page, 'page_size' => 100, 'as_of' => $resolvedAsOf,
        ]));
        $projection = $this->contractProjection($pageRequest, $principal, 'people.contract.export');
        foreach ($projection->items as $row) {
            yield [$row['contract_no'] ?? '', $row['employee_no'] ?? '',
                $row['employee_name'] ?? $row['person_name'] ?? '',
                $row['contract_type'] ?? '', $row['status'] ?? '',
                $row['start_date'] ?? '', $row['end_date'] ?? '', $row['signed_on'] ?? ''];
        }
        if (count($projection->items) < 100) {
            break;
        }
    }
})();
```

helper 签名为 csvResponse(string $filename, array $headers, iterable $rows, \Closure $afterPrepared): StreamedResponse；afterPrepared 接收实际 int rows，在核对 expectedRows 后沿原 AuditRecorder 记录。helper 内的控制流如下，所有 I/O 检查都在返回响应前完成：

```php
$out = fopen('php://temp/maxmemory:2097152', 'w+b');
if ($out === false) {
    throw new \RuntimeException('Unable to prepare contract CSV.');
}
try {
    if (fwrite($out, chr(0xEF).chr(0xBB).chr(0xBF)) !== 3) {
        throw new \RuntimeException('Unable to prepare contract CSV.');
    }
    if (fputcsv($out, $headers, ',', '"', chr(92), "\n") === false) {
        throw new \RuntimeException('Unable to prepare contract CSV.');
    }
    $written = 0;
    foreach ($rows as $row) {
        if (fputcsv($out, $row, ',', '"', chr(92), "\n") === false) {
            throw new \RuntimeException('Unable to prepare contract CSV.');
        }
        $written++;
    }
    if (! rewind($out)) {
        throw new \RuntimeException('Unable to prepare contract CSV.');
    }
    $afterPrepared($written);
} catch (\Throwable $exception) {
    fclose($out);
    throw $exception;
}
```

之后用原 response()->streamDownload 构造 callback，stream_copy_to_stream 的 false 作为传输异常处理，callback finally 关闭 $out；不要在临时文件中记录敏感审计元数据。保持此 helper 的现有 CSV 换行格式，示例使用现有 LF 换行格式，不额外变更下载契约。

#### Reason

分页显示与全量导出服务不同目的，但必须复用同一数据范围。响应前完整准备、固定查询快照和真实行数审计一起解决截断、错误成功与多页漂移，临时流控制内存。

#### Risk

准备文件期间较长只读快照会保留 MVCC 历史，释放事务后才传输文件；不持行业务锁等待客户端。服务端完整生成与网络实际收到是不同证据，验收必须读真实 CSV 文件。项目仅当前 MySQL 路径承担一致性验证，不新增跨数据库抽象。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'ContractLedgerFilterTest|ContractWorkspaceTest'
pnpm openapi:generate
pnpm openapi:check
```

按目录分别运行。真实 0/20/21/100/101+、filter/as_of、MANAGED scope、字段省略、生成中异常、并发新增/归档；实际 CSV 无缺行/重复，生成审计 rows 精确。发生准备失败时不写 FILE_GENERATED 成功审计，下载传输失败不被宣称为已收到。

### Step 10 — 修复 BUG-0198/0200/0205/0206 的 Time 对称冲突与执行重验

#### Target

- Add: `backend/app/Modules/Time/Services/TimePeriodConflictGuard.php`（仅 Time-owned 三种命令所需谓词）。
- Modify: `backend/app/Modules/Time/Services/TravelService.php`（openRequest、requestChange、applyDecidedCase、applyPendingChange；cancel 的完整收尾在 Step 12）。
- Modify: `backend/app/Modules/Time/Services/OvertimeRequestService.php`（apply、applyDecidedCase、confirm）。
- Modify: `backend/app/Modules/Time/Services/LeaveRequestService.php`（preview、submit、cancel 的锁顺序）；`backend/app/Modules/Time/Services/LeaveApprovalService.php`（applyApprovedCase、settlePendingCase、reverse 与生效前重验）。
- Modify: `backend/app/Modules/Time/Services/PayrollFreezeGuard.php::lockAndAssertOpen`（月份 mutex 后以 current locking read 读取 Time-owned closure，保持原关闭拒绝规则）。
- Modify: `backend/app/Modules/Workflow/Contracts/CaseCommandPort.php`、`backend/app/Modules/Workflow/Services/CaseCommandService.php`（同一个 port 的既有 case 预锁，不新增授权路径）。
- Modify: `backend/app/Modules/Time/Contracts/WorkflowCasePort.php`、`backend/app/Modules/Time/Adapters/WorkflowCaseAdapter.php`、`backend/tests/Support/Time/FakeWorkflowCasePort.php`（command 预锁 adapter/fake）。
- Modify: `backend/app/Modules/Workflow/Services/EffectExecutor.php::apply/reverse/retry`（只把关联 case lock 前移至 effect lock 之前；executeLocked 仍只有本类调用）。
- Test: `backend/tests/Feature/Time/TravelRequestTest.php`、`backend/tests/Feature/Time/TravelChangeTest.php`、`backend/tests/Feature/Time/OvertimeRequestTest.php`、`backend/tests/Feature/Time/OvertimePolicyVersionTest.php`、`backend/tests/Feature/Time/LeavePolicyAndOnBehalfTest.php`、`backend/tests/Feature/Time/LeaveWorkflowEffectTest.php`、`backend/tests/Feature/Workflow/EffectIdempotencyTest.php`。
- Modify test fixtures: `backend/tests/Feature/Time/TimeApprovalEffectTest.php`、`backend/tests/Feature/Time/OvertimeApprovalAuthorizationTest.php`（Adjustment 2 已批准；仅补正向申请前的有效合成政策前提）。
- Add test: `backend/tests/Feature/Time/TimePeriodConflictTest.php`。
- Modify in this Step: `docs/openapi/openapi.yaml` 的既有 Time 冲突/error 描述；generate `frontend/src/generated/api.ts`。不延迟到 Step 19 才同步。
- Reuse: 原 policy effectiveFor、PayrollFreezeGuard::periodsForRange、月份 mutex、BusinessDate、现有 Scope/Contract；guard 可 autowire，无新 provider/平台。

#### Current Behavior

Travel create 已检查活动 trip、SUBMITTED/APPROVED/CONSUMED leave、APPROVED/CONFIRMED OT 及 attendance.worked_minutes>0，change/effect 未全部复用；OT apply 无有效 policy 仍创建 case，confirm 才拒绝；OT/Leave 的反向提交不检查活动 travel。多个 effect/cancel/confirm 先锁本域行再取得月份 mutex。TimePeriodLock 仅有 month，现状是公司级月份锁，原草案的“employment/month mutex”和“既有统一顺序”均不符合源码。

#### Change

- [ ] RED：四个原冲突方向、差旅变更/生效重验及无 policy 的申请失败；记录正确 reason 与零 case/ledger/OT/link 增量。测试须分别覆盖提交阶段和最终应用阶段，不能用一组 pending 对象替代所有状态组合。
- [ ] guard 固定复用下列已有不变量，不扩大状态集合：Travel 要避开其他 PENDING_APPROVAL/APPROVED trip、SUBMITTED/APPROVED/CONSUMED leave、APPROVED/CONFIRMED OT 和实际 attendance；OT/Leave 反向检查 PENDING_APPROVAL/APPROVED travel。REJECTED/CANCELLED/REVOKED 终态不阻挡，差旅排除自身。日期 inclusive 端点与当前业务日/有效政策规则保持。
- [ ] guard 的预览读取无锁、零写；写入调用在取得月份 mutex 后用 current locking reads 读取冲突事实（按表固定顺序、id 升序），避免事务在 mutex 前的 lookup 已建立 RR snapshot 而漏掉刚提交的竞争事实。guard 不创建自己的业务事务或写入投影。
- [ ] Travel open/change/apply 共用 travelConflicts；变更期间锁为当前 trip 区间与 proposed 区间的月份并集；拒绝/撤回/取消也必须关闭相同区间相关 facts，不用旧月份残留阻挡后续申请。
- [ ] OT apply 在 createCase 前调用原有效 policy 查询；applyDecidedCase/confirm 在实际入账前重验活动 trip，confirm 仍复核有效 policy 并沿原字段保存规则快照。无 policy 零 case；不新加 leave/OT 冲突规则、不改 multiplier/money 算法。
- [ ] 两个既有审批/生效回归文件在正向 apply 前创建本地合成有效 PUBLISHED policy，移除申请后的重复 setup；保留批准不等于确认/政策快照、全部授权与零写入负例。原月份/关闭守卫先于申请政策前提，保持 `TimeFactVersionTest` 的 `PERIOD_CLOSED` 优先级，不修改该只读回归。
- [ ] Leave preview 将活动 travel 的稳定 code 追加现有 BLOCKING conflicts；submit、applyApprovedCase 在月锁后再验。settlePendingCase 的 REJECTED/WITHDRAWN/RETURNED 只释放预留并收尾，允许处理已有活动差旅冲突；保留 case/effect/月锁、关闭月份拒绝、current projection/range/state、账本/审计/幂等。preview 不取得/创建 durable lock、不预留账户，最终生效不相信旧预览。
- [ ] Leave cancel 的 pending withdrawal 失败时复用 reversal 已有的 cancellation periods catch/recheck，关闭 request/posting month 返回原 PERIOD_CLOSED 并整事务零写回滚；月份开放时保留原错误。不把月锁前移到 case/effect 前，也不更改 Workflow 全局错误包装。TimePeriodConflictTest 覆盖两种活动差旅状态与三个纯收尾目标，LeaveWorkflowEffectTest 覆盖真实 adapter 的收尾、重放和两个关闭月份反例。
- [ ] **固定锁协议：** 对已存在 case 的本轮入口，Workflow case（多案先排序预锁）→本案 effect（如有）→月份 mutex 升序→Time row。EffectExecutor apply/reverse/retry 先普通只读定位 immutable case_id，再锁该 case，再锁 effect 并校验 case_id 一致；保留全部原授权、次数、调度、reversal、异常/投影逻辑。不能让 effect→case 与 normal case→effect 并存。
- [ ] CaseCommandPort 增 lockCasesForCommand；在调用方已开启同一数据库事务中，Workflow owner 升序锁指定 cases，复用现有 requester/合法 command capability 身份核验，Time 在前后都验证 owning record/subject。adapter 只从 server principal 取 actor，空集合 no-op；不接受客户端任选 case IDs，不新增 endpoint、读授权或状态转移。
- [ ] Travel requestChange 先无锁发现 root case 与区间，取得原 root case 锁，再取 old∪new 月锁，最后锁 trip 并重读 range/dependency/status；new change case 的 insert 不会逆向锁既有 case。OT confirm 和 Leave cancel 在月锁前预锁各自 existing case；Travel approve 的多案预锁在 Step 11，cancel 全依赖在 Step 12。
- [ ] 任何 lock 后重读发现 range/case_id/dependency 不同，整事务回滚返回稳定 409 供 fresh retry；不能持 Time row 再補更早月份、不能部分取消/部分写入。PayrollFreezeGuard 的 closure 检查改 current read，原 Payroll 冻结 reader、错误状态和无 reader 拒绝保持。
- [ ] 原创建命令只 insert 新 case，在月锁期间不访问未预锁的 existing case；原 policy、scope、模板/assignee 仍复用。已批准而 effect 新冲突时按现有 APPROVED/FAILED 记录失败与合法 retry，不改变审批状态图。

```text
Read-only preview -> existing BLOCKING result; zero business writes
Existing-case command -> Workflow pre-lock -> periods(old union new) -> Time row -> current conflict reads -> owning write
New request -> period mutex -> current conflict reads/policy -> insert new case and Time facts
Effect retry -> associated case lock -> effect lock -> month mutex -> Time owner/current reads
Changed range/dependencies after locking -> roll back whole command -> 409 -> fresh read/retry
```

接口约定（Workflow owner 锁，Time owner 谓词）：

```php
// Workflow/Contracts/CaseCommandPort：必须在同一外层 transaction 内调用
/** @param list<int> $caseIds */
public function lockCasesForCommand(WorkflowPrincipal $principal, array $caseIds, ?string $authorizingCapability = null): void;
// Time/Contracts/WorkflowCasePort：actor 来自 server principal
/** @param list<int> $caseIds */
public function lockCasesForCommand(array $caseIds, ?string $authorizingCapability = null): void;
// Time/Services/TimePeriodConflictGuard：currentRead=true 仅在已持月锁的写事务使用
/** @return list<array{code: string, severity: string, message: string}> */
public function travelConflicts(int $employmentId, string $fromDate, string $toDate, ?int $excludeTravelId = null, bool $currentRead = false): array;
/** @return list<array{code: string, severity: string, message: string}> */
public function activeTravelConflicts(int $employmentId, string $fromDate, string $toDate, bool $currentRead = false): array;
```

assertTravelPeriodAvailable 只将 travelConflicts(currentRead:true) 的非空集合转为既有 ConflictException；activeTravelConflicts 的预览输出沿已有 severity/code 信封。写入角色不把 Code-generated UI 作为后端授权。

#### Reason

领域不变量必须在互斥范围内重新读取真实 facts 后维护；重复校验、错误锁顺序或 stale snapshot 都会让“检查通过”与“最终生效”脱节。只调整必要相关入口，复用原月锁，不新增分布式锁或通用冲突框架。

#### Risk

公司级月锁会串行同月不同员工命令，继续沿现架构而不提前优化；事务保持短。异步生效可能合法失败，批准不等于应用。不能解锁已冻结月份、写 Payroll 或通过扩大 pending-OT 排斥集改变原业务政策。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'TimePeriodConflictTest|TravelRequestTest|TravelChangeTest|OvertimeRequestTest|OvertimePolicyVersionTest|LeavePolicyAndOnBehalfTest|LeaveWorkflowEffectTest|LeaveConcurrencyTest|OvertimeFrozenPeriodTest|TimeApprovalEffectTest|OvertimeApprovalAuthorizationTest|TimeFactVersionTest|EffectIdempotencyTest'
pnpm openapi:generate
pnpm openapi:check
```

按目录分别运行。真实 MySQL 两进程/连接验证提交与生效的所有原允许状态组合、同日端点、跨月 old∪new、自身排除、取消再申请、policy 生效边界、approval 前新增冲突、effect retry 与 cancel/confirm 并发。不得笼统承诺所有 pending 组合均一成一拒；必须证明原定义为互斥的最终 facts 不共存、无死锁和零失败副作用，Time ledger/OT/attendance/Payroll 不双计。

### Step 11 — 修复 BUG-0201/0202 的真实 task 队列与审批理由传递

#### Target

- Modify: `backend/app/Modules/Workflow/Contracts/CaseDecisionPort.php`（pendingCaseIds、approvalContext 与 decideMany）。
- Modify: `backend/app/Modules/Workflow/Services/CaseDecisionService.php`、`backend/app/Modules/Workflow/Services/DecisionService.php`（既有 approvalContext 增可选 domain context）。
- Modify: `backend/app/Modules/Time/Contracts/WorkflowCasePort.php`、`backend/app/Modules/Time/Adapters/WorkflowCaseAdapter.php`。
- Modify: `backend/app/Modules/Time/Services/TravelService.php::requestProjection / approve`。
- Modify: `backend/app/Modules/Time/Http/Controllers/TravelController.php::index / approve`。
- Sync fake: `backend/tests/Support/Time/FakeWorkflowCasePort.php`、`backend/tests/Feature/Engagement/NoticeApprovalProjectionTest.php` 的匿名 CaseDecisionPort 实现。
- Test: `backend/tests/Feature/Time/TravelApprovalAuthorizationTest.php`、`backend/tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php`、`backend/tests/Feature/Time/TravelRequestFilterTest.php`。
- Regression: Workflow DecisionAssignmentNegatives/AssigneeEligibilityDecision/V27RoleAssignee，Leave/Overtime approval 现有测试。
- Modify in this Step: `docs/openapi/openapi.yaml` 的既有差旅 view/override reason 说明；生成 `frontend/src/generated/api.ts`，不新建 route/action。

#### Current Behavior

my_approvals 与 approve 用“今天的 managedEmploymentIds”过滤未来业务日已正确分配的 case；controller 和 CaseDecisionService 又把 authorizer 的 wildcard allows 当真实 direct task，清掉 domain capability 与 reason。核心 DecisionService 已能区分真实 PENDING task、delegation 与 override，并执行理由/SOD/资格校验。Travel.approve 逐案调用 decide，首案 LOCAL effect 后才锁第二案，可能形成 Time→Workflow 锁逆序；批量預锁必须同本步骤修正。

#### Change

- [ ] RED：未来生效管理关系产生的真实任务，正确 actor 能在专用队列看到并审批；无任务/越范围 actor 不能借队列进入。HR_ADMIN domain override 长理由成功，短理由 422，immutable Decision 保留实际理由。
- [ ] 既有 TravelApprovalAuthorizationTest 的两处范围外反例当前把该 actor 自己设为真实 assignee，却期待 today scope 404，与本步 task 规则不一致。仅把负向 case 分配给独立其他 actor，使“无真实任务且范围外”仍稳定拒绝、零决定；保留原 role/capability grants，并新增真实任务超出 today scope 的正向证明。
- [ ] 既有 real-template 的无任务经理反例同时把该经理设为 AssigneeEligibility=false，仍保留真实 domain/case 权利和对象范围。完整传递 domain/reason 后应由既有核心资格守卫返回 409 ASSIGNEE_INELIGIBLE；保留原角色、materialized grants、无 pending task、零 decision/override audit 和 case/trip 不变断言，不增加早期授权旁路来维持旧 404。
- [ ] 在既有 CaseDecisionPort 加 server-principal-bound pendingCaseIds / approvalContext 读投影；CaseDecisionService 查询 Workflow-owned PENDING tasks/current node，必要 delegation 仍由既有规则解析，不新增 evaluator。
- [ ] my_approvals 使用真实 assigned case IDs（初案或 pending change）限定 Time 投影，仅该 view 替代 today employment 列表。team/general read 保持原 scope；空 task IDs 返回空集合，不能转为 company-wide。
- [ ] approve 在每个候选初案/变更 case 上使用既有 core approvalContext；真实 task assignee 不再被 today employment 误拒，非 task actor 仍需已存在的 domain/case override、scope、SOD 与理由。
- [ ] DecisionService::approvalContext 只增加可选 domain capability，继续调用原 resolveActingGrant / guard / eligibility。默认调用者行为保持，不复制授权算法。
- [ ] controller 解析 reason 或有效 comment 后完整传入；CaseDecisionService 不再根据 wildcard allows 清掉它。Core decide 在真正的 direct task/delegation/domain override 分支最终判定并记录。
- [ ] subject 由各 owning case/record 推导，authorization validity 用当前真实时点，assignee eligibility 用 case 冻结业务日；不更改管理 actor、SELF grants、路由 guard 或角色权利。
- [ ] 同一 trip 初案与变更都待审时，逐 case 独立判断；一项不合法不能用另一项的合法任务身份代替。
- [ ] 新 CaseDecisionPort::decideMany 在同一 transaction 先去重/排序锁全体 existing cases，再逐案调用同一核心 decide；每案 businessDate 从自身持久 snapshot 读取，不套用首案或当前日期。Time adapter 保留 server principal 匹配，Travel.approve 收集本 trip 初案/变更候选后一次调用，根案先于后创建的变更案。
- [ ] 批量授权/状态失败抛异常回滚整个 command；单案 effect 的业务失败仍保留原 APPROVED/FAILED 语义，不把 batch 变成新的审批算法、状态机或假 APPLIED。没有 Time 行/月锁时才能进入此 batch；锁后重新核对候选归属，新增候选不逆序补锁。
- [ ] 本步 own-connection listener 只能证明整批预锁顺序与候选变化拒绝逻辑。approve 在预锁后的普通 trip/pending-change reread 仍可能受 MySQL RR 旧快照影响；外部连接等待期间提交的新候选/变更按 Adjustment 9 在 Step 18 实际 RED、必要最小修复、相同 GREEN 和复审，未完成不得关闭最终验收。此处不提前加 Time 锁、回调接口或第二读取连接。
- [ ] CaseDecisionService 与所有 fake 的接口形状同步；NoticeApprovalProjectionTest 的匿名 CaseDecisionPort 实现补三项新增方法（pendingCaseIds/approvalContext/decideMany），不让只跑 Time 测试掩盖其他模块的 contract break。

接口约定（均验证传入 userId 与 server principal 一致）：

```php
// Workflow/Contracts/CaseDecisionPort
/** @param list<string> $caseTypes @return list<int> */
public function pendingCaseIds(int $userId, array $caseTypes): array;
/** @return array{can_decide: bool, can_admin_override: bool, requires_reason: bool} */
public function approvalContext(int $userId, int $caseId, ?string $overrideDomainCapability = null): array;
/** @param list<int> $caseIds @return array<int, array{case_id: int, case_status: string, effect_status: string}> */
public function decideMany(int $userId, array $caseIds, string $action, string $comment, ?string $reason = null, ?string $overrideDomainCapability = null): array;
// Time/Contracts/WorkflowCasePort：adapter 从当前 server principal 取 actor
/** @param list<string> $caseTypes @return list<int> */
public function pendingDecisionCaseIds(array $caseTypes): array;
/** @return array{can_decide: bool, can_admin_override: bool, requires_reason: bool} */
public function approvalContext(int $caseId, ?string $overrideDomainCapability = null): array;
/** @param list<int> $caseIds */
public function decideMany(array $caseIds, string $action, string $comment, ?string $reason = null, ?string $overrideDomainCapability = null): void;
```

消费者是 Time requestProjection/approve；实现者只读 Workflow-owned task/context，最终 decide 仍由既有核心服务执行。

CaseDecisionService 保留参数而不按 wildcard 判断清空：

```php
$case = $this->decisions->decide(
    principal: $principal,
    caseId: $caseId,
    action: $decision,
    comment: $comment,
    targetUserId: null,
    reason: $reason,
    overrideDomainCapability: $overrideDomainCapability,
);
```

其前置授权仍按原 session/capability/core context；真假 direct task 由 resolveActingGrant 判定。任何 transport wrapper 不能把“广域允许”改称真实 task。

#### Reason

任务分配是审批资格的事实来源；今天的组织范围和广域 capability 只回答其他授权问题，不能替代任务或消除 override 理由。

#### Risk

专用队列不能扩大一般数据可见范围；真实任务、delegation、domain override 的边界必须独立测试。跨域只经现有 Contracts，所有实现/fake 同步。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'TravelApprovalAuthorizationTest|TravelApprovalRealTemplateMatrixTest|TravelRequestFilterTest|DecisionAssignmentNegativesTest|AssigneeEligibilityDecisionTest|V27RoleAssigneeTest|NoticeApprovalProjectionTest|OvertimeApprovalAuthorizationTest|LeaveWorkflowEffectTest'
```

真实 future task assignee、delegate、HR_ADMIN override、无资格 actor 四类路径，检查 case decision 的 actor/reason、效果与 API/DB 零写反例；general list 与其他审批类型权限不扩张；真实初案+变更同次审批与 cancel/effect retry 竞争，全部 case 在首个 Time effect 前已预锁，没有死锁或部分决定成功。

### Step 12 — 修复 BUG-0203/0204 的差旅取消/撤回依赖收尾

#### Target

- Modify: `backend/app/Modules/Workflow/Contracts/CaseCommandPort.php`、`backend/app/Modules/Workflow/Services/CaseCommandService.php`（withdrawMany 与严格持久 outcome 派生收尾）。
- Modify: `backend/app/Modules/Workflow/Services/CaseService.php`（保留原 public withdraw 授权/withdrawable 校验，复用同一私有合法撤回写入流程关闭源案已终止的关联变更）。
- Modify: `backend/app/Modules/Time/Contracts/WorkflowCasePort.php`、`backend/app/Modules/Time/Adapters/WorkflowCaseAdapter.php`（requestCancelMany 与 exact-source outcome adapter）。
- Modify: `backend/app/Modules/Time/Services/TravelService.php::cancel/applyDecidedCase`、`backend/app/Modules/Time/EffectHandlers/TravelApprovalEffectHandler.php`（将真实 DomainEffectCommand 传给 outcome 分支）。
- Sync fake: `backend/tests/Support/Time/FakeWorkflowCasePort.php`。
- Test: `backend/tests/Feature/Time/TravelChangeTest.php`、`backend/tests/Feature/Time/TravelProjectionQueueTest.php`、`backend/tests/Feature/Time/TravelAttendanceLinkTest.php`、`backend/tests/Feature/Time/TravelChangeAttendanceMigrationTest.php`、`backend/tests/Feature/Workflow/CommandsTest.php`、`backend/tests/Feature/Workflow/EffectIdempotencyTest.php`。
- Modify in this Step: `docs/openapi/openapi.yaml` 的 existing cancel/withdraw 结果与错误说明，generate `frontend/src/generated/api.ts`；不新增 endpoint、角色 grant、state graph edge 或 outbox consumer。

#### Current Behavior

applyDecidedCase 对 WITHDRAWN/CANCELLED 返回 null，handler 却返回 APPLIED；公开 cancel 只改 Time trip/change 而不关闭 Workflow 变更案。requestChange 原允许初案待审批，父/子可能同时 pending。原草案只在 HTTP session 中收尾、后台无 principal 则失败，不能解决合法持久 outcome 的完整重放。

#### Change

- [ ] RED：通用 withdraw 后 trip、pending changes、tasks/instance/专用队列同时结束；取消 APPROVED trip 后变更案不能再 APPROVE/误 APPLIED。覆盖 root pending+change pending、root APPROVED+change pending、不同 requester 的关联变更、无 RequestContext 的持久 outcome 重放和旧取消行程收到迟到审批。
- [ ] 原 TravelProjectionQueueTest 在 testing 环境沿用 fake CaseMembershipDirectory，却要求真实 Workflow tasks 的专用队列；仅在该 test setup 绑定已有 Eloquent owner reader。原 user99 无任务反例实际具有该员工管理范围、domain/case 权利和合格长理由，应是合法 override；仅把负向管理范围设为独立另一员工，保留权利、assigned20 正向和零写拒绝，不能削弱 Step 11 的合法 override。不可变历史前后比较实际行字段值，不用 stdClass 实例身份判定。
- [ ] 用户 cancel 继续由原 Time controller/session capability/scope 判断 actor 与 employment；先无锁发现 trip、root/child case IDs、原与全部 proposed ranges。通过 Step 10 的 owner 预锁全部 root/child cases，按年月排序取得全部月份并集，再锁 Time trip/change current-read，重验 owning subject、依赖集合、可取消/expenses/freeze 状态；变化整笔 409 回滚。
- [ ] CaseCommandPort::withdrawMany 仅为原用户撤回命令的批量形态：同事务去重、升序预锁全体，先逐案复用原 requester/authorizingCapability 与 assertWithdrawable，再执行原 public withdraw。全部 mutation cases 在第一项效果前已预锁；Time 已锁全 periods，子效果只能触碰其子集。已有 root APPROVED 不撤回、不删除 approval history，仅关闭 pending child cases；root pending 可一并合法 withdraw。显式新 key 重复 cancel 的原状态拒绝保持，同 key 命令 replay 保持。
- [ ] **通用根案撤回的因果收尾：** handler 使用 executor 提供的真实 DomainEffectCommand，先通过 Time owning rows 验证 trip.case_id=root、相同 employment、全部 pending change.case_id/travel_id；尚未取得 Time mutex/row lock。唯一 CaseCommandPort 的 prepareTravelWithdrawalOutcome 对已持久源 case/effect 和所有 child cases 校验并预锁，返回真实 root withdrawal event actor/reason，不执行任何 Time 写。
- [ ] Workflow owner 的 source 校验固定：source.caseId 与 persisted effect.case_id 匹配；effect_type=time.travel.apply、aggregate_type=case、aggregate_id=source.caseId、reversal_of_id=null；root type=TRAVEL_REQUEST、subject=employment、payload.change!=true，root 已真实 WITHDRAWN（CANCELLED 只接受已有 owner 真实终态事件），源 template snapshot 明确声明此 outcome_effect_type；已有 case.withdrawn/cancelled 事件存在。执行中的 SCHEDULED 与合法 FAILED retry 都是有效 source，不能错误要求 APPLIED。所有 source 值来自持久数据，不信任 caller 复制的 payload。
- [ ] child 校验固定为同 subject/employment、type=TRAVEL_REQUEST、payload.change=true、payload.travel_id=Time 已核对的 trip ID，id>rootCaseId，输入恰为 Time 当前关联 pending 变更集合；任何陌生/跨员工/非关联/已批 child 必须稳定失败并整笔回滚。只预锁这些真实依赖，不把任意 client case IDs 或 client capability flags 当依据。
- [ ] prepare 后 Time 获取原∪全部 proposed 月份锁、trip/change current locks并再次核对集合，再调用同 owner 的 withdrawTravelDependentsForOutcome 关闭**已经预锁**的合法 pending children；此内部命令重复 source 校验，使用同 CaseService 的私有合法撤回写入（status/tasks/instance/event/LOCAL outcome），不调用 principalFor、不造 requester/admin/session。actor 来自原不可变 withdrawal event；无个人 actor 保持真实 null，不伪造决定。
- [ ] 两阶段 owner 仅记录精确 source effect/travel/child IDs 与同一个实际 DB transaction record，证明已经在该事务预锁依赖；该 server-only 协调记录不提供授权，settle 仍独立校验全部持久 source/child。无 prepare、不同集合/事务稳定拒绝，commit/rollback/nested rollback 清除，长驻 worker 不复用旧记录，不接受 client bool 或“已授权” flag。
- [ ] 该内部收尾是已授权源终态的持久后果，与现有 DomainEffect 执行方式一致；它不授予任何用户新权限，不暴露路由、不引入第二 evaluator。原 public withdraw 的授权条件完全保留。仅为本修复抽取共享私有写入段，不增加通用依赖平台或 future abstraction。
- [ ] 根案 outcome 只在上述 children 已合法收尾后关闭 Time trip、retire active attendance links，记录实际 cancel 增量。变更案 WITHDRAWN/CANCELLED 只关自身 change，不回锁/撤回 parent；可以只读 parent snapshot。root→child 锁 ID 单调递增，所有依赖 case 在任何 Time lock 前取得；新子 outcome 的 effect 只属已预锁 child，不再获得未知 existing case/月锁。
- [ ] APPROVED change 的合法 parent/源状态检查不能放在 CANCELLED change 的早返回之后；仅本 case 已真实 APPLIED 的既有结果可业务 no-op，取消/缺记录/不支持状态必须抛稳定 conflict，handler 不能以 null 或未应用 projection 返回 APPLIED。已 APPLIED 的不可变 Workflow 历史不重新执行或反写。
- [ ] 公开 cancel 与 generic withdraw 的业务审计使用实际增量；撤回不伪造新的旅行决定。多次重放对 tasks/links/effects/ledger/audit 零额外写。真实异常使用原 effect 失败/回滚机制，后台不因缺 HTTP principal 漏收合法持久依赖。
- [ ] 针对报告中已经生成的合成 orphan trip/queue，读取其 root/child facts 后由合法管理 actor 用本修复后的原 cancel 命令收尾并记录修复证据；保留原错误 APPLIED 轨迹，不直接编辑/删除历史、不借 retry 重跑 APPLIED effect。非本轮真实个人数据不复制到证据。

```text
Public cancel:
  real session/scope -> discover root+children -> lock existing cases -> lock period union
  -> lock/revalidate Time facts -> owner withdrawMany (only pending) -> Time cancel/link retirement
Generic root withdraw LOCAL outcome / persisted retry:
  source case+effect held -> Time read/discover -> owner validate+prelock true children
  -> Time period union + current rows + dependency recheck
  -> owner causal withdrawal of prelocked children -> Time root terminal projection -> APPLIED
Child withdraw:
  child case held -> Time period/current rows -> close only child -> no parent lock/recursion
```

精确接口（沿唯一 port，prepare/settle 只可在同一外层 transaction 内调用）：

```php
// Workflow/Contracts/CaseCommandPort：用户命令仍需要真实 principal
/** @param list<int> $caseIds @return list<array{id: int, case_no: string, status: string, effect_status: string}> */
public function withdrawMany(WorkflowPrincipal $principal, array $caseIds, string $reason, ?string $authorizingCapability = null): array;
// 仅 DomainEffect 源事实的收尾，非用户授权入口；所有 source fields 必须重新查持久数据
/** @param list<int> $childCaseIds @return array{actor_user_id: int|null, reason: string} */
public function prepareTravelWithdrawalOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): array;
/** @param list<int> $childCaseIds */
public function withdrawTravelDependentsForOutcome(DomainEffectCommand $source, int $travelId, array $childCaseIds): void;
// Time/Contracts/WorkflowCasePort：同样两个 outcome 方法；用户批量 cancel 仍核验 actor
/** @param list<int> $caseIds */
public function requestCancelMany(array $caseIds, int $actorUserId, string $reason, ?string $authorizingCapability = null): void;
```

Time port 的 prepareTravelWithdrawalOutcome / withdrawTravelDependentsForOutcome 与上述 source/参数/返回类型完全同形，adapter 仅委托；没有“已授权”布尔旗标。第二阶段不得重新发现并锁新 child：持锁期间若集合变化只能回滚 fresh retry。CaseService 原的 onboarding release 分支保持；travel 因果收尾不扩到任意 case 类型。

#### Reason

取消是依赖图的合法收尾，不是单表状态标签。源终态已使 pending change 无法满足，故由原 owning Workflow writer 关闭其合法 pending 状态；精确的持久 source 使重放可执行，又不依赖虚构登录身份。

#### Risk

父/子并发 approve、create-change、cancel、retry 为主要风险，涉及新内部 port 方法，必须用真实 MySQL 验证单调 case 锁、月份并集和全部回滚。scope/parent/child/source 反例都需零写。若发现原方案不可执行，先调查并自主修正 Plan Adjustment；禁止以放宽权限、伪造 source 或增加无关 consumer 来通过验证。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'TravelChangeTest|TravelProjectionQueueTest|TravelAttendanceLinkTest|TravelChangeAttendanceMigrationTest|CommandsTest|EffectIdempotencyTest'
pnpm openapi:generate
pnpm openapi:check
```

按目录分别运行。真实 generic/public 两种取消、初案+变更同 pending、approved trip+pending change、异 requester、无 session retry、double replay、陌生 source/child 零写和两进程 approve/cancel、change/cancel；cases/tasks/instances/effects/change queue/link/attendance/recalc 无残留、死锁、假 APPLIED、双审计。合法取消不能改变原 approval Decision/金额/历史 snapshot；缺 provider/outbox consumer 不作为自动收尾方案。

### Step 13 — 修复 BUG-0207 并保留 BUG-0171/0208 请假账本语义

#### Target

- Modify: `backend/app/Modules/Time/Services/LeaveRequestService.php::cancel`。
- Test: `backend/tests/Feature/Time/LeaveRevokeFreezeTest.php`、`backend/tests/Feature/Time/LeaveLedgerBalanceTest.php`、`backend/tests/Feature/Time/LeaveWorkflowEffectTest.php`。
- Contract in this Step: 核对/补齐 `docs/openapi/openapi.yaml` 的既有cancel request revoke:false状态拒绝语义，仅在必要处修改；官方生成 `frontend/src/generated/api.ts` 并核对。
- Reuse: 原 approvedEffectReversal、LeaveLedgerEntry、release/reverse、freeze guard 与幂等审计。

#### Current Behavior

shouldRevoke 使用客户端 revoke ?? state 推导，APPROVED/CONSUMED 显式 false 可绕过 consume 反转。部分返回 released/reversed 依据请求分钟而非实际本次账本写入。

#### Change

- [ ] RED：APPROVED/CONSUMED + revoke:false 稳定 409，case/projection/ledger/audit 零业务变更。
- [ ] 以服务器状态确定路径；APPROVED/CONSUMED 只能走原 reverse，显式 false 拒绝；SUBMITTED 走原 release/withdraw。REVOKED/WITHDRAWN 终态按原合法幂等返回，不切回其他状态。
- [ ] released/reversed 从本次实际账本增量或净额差计算：使用已有 entry.wasRecentlyCreated/前后 outstanding，不能把 requested_minutes 作为新写入量。重复 key 与新 key 重放均零新增。
- [ ] 保留 BUG-0171 的 pending/used 净额化和 BUG-0208 单次撤销审计；冻结月份按原规则拒绝，不直接改工资。

服务器状态前置分支放在当前 shouldRevoke 推导之前：

```php
if ($revoke === false && in_array($state, ['APPROVED', 'CONSUMED'], true)) {
    throw new ConflictException('An approved or consumed leave must be revoked.', [
        'reason' => 'LEAVE_REVOCATION_REQUIRED',
        'state' => $state,
    ]);
}
```

ledger delta 由实际返回的 entry.wasRecentlyCreated 和原 outstanding 净额取得，计算分支不得使用 requested_minutes 伪装为已新写。该处不新增账本 writer。

#### Reason

客户端请求不能决定是否冲销已经发生的业务事实；返回值需描述实际事务结果。

#### Risk

今天/未来已批准假期、部分消费与重复撤销可能有不同账本净额；验证实际 entries 和汇总，防止双反转或虚报成功。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'LeaveRevokeFreezeTest|LeaveLedgerBalanceTest|LeaveWorkflowEffectTest'
```

真实 SUBMITTED、APPROVED（今天/未来）、CONSUMED、REVOKED；false/omitted/true、同 key/新 key、frozen period。ledger 净额、余额、API delta 与唯一审计一致。


### Step 14 — 修复 BUG-0193/0211 公告过期与通知未读口径

#### Target

- Modify: `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php::remind`。
- Modify: `frontend/src/modules/platform/pages/NotificationsPage.vue`。
- Test: `backend/tests/Feature/Engagement/NoticeReadsAndReminderTest.php`、`backend/tests/Feature/Engagement/NoticeLifecycleLockTest.php`、`backend/tests/Feature/Engagement/NoticeGovernanceTest.php`。
- Test: `frontend/tests/unit/NotificationFactsBoundary.spec.ts`、`frontend/tests/unit/NotificationAuditWorkspace.spec.ts`。
- Inspect / reuse: NoticeAccessPolicy::isExpired，公告实际前端 `frontend/src/modules/reporting/pages/NoticesPage.vue`，通知 markAllRead 的已有 valid&&!read predicate。

#### Current Behavior

remind 仅检查 status，而自然 expires_at 到期的 PUBLISHED 公告未必立即归档，仍可新增提醒。通知 unreadCount/markAllRead 已排除 invalid，但“未读”列表仅排除 read，导致空内容占位与计数不一致。

#### Change

- [ ] RED：自然 expires_at==now 或早于 now，催阅拒绝，reminder/notification/outbox/成功业务 audit 零新增；尚有效公告催阅成功。
- [ ] 在原 notice 锁内、创建提醒之前调用既有 NoticeAccessPolicy::isExpired，采用 shared clock；不依赖 scheduler 归档完成。
- [ ] 前端为 unread rows、unreadCount 和 markAllRead 复用同一 valid&&!read predicate；template 的 notification-row--unread 也使用同一 predicate，invalid 历史行不能被样式误标为未读。all tab 保留 invalid 历史占位，不伪标为已读、不删除通知历史。
- [ ] 不给 NoticeAccessPolicy::allowed 凭空新增 remind 契约；已确认其仅表示 ack/history。现有提醒 command guard 与 UI action 权限保持。

公告锁内增加单一过期守卫：

```php
if ($this->policy->isExpired($notice)) {
    throw new ConflictException('An expired notice cannot be reminded.', [
        'reason' => 'NOTICE_EXPIRED',
    ]);
}
```

通知本页复用同一 predicate：

```ts
const isUnread = (item: { valid: boolean; read: boolean }): boolean => item.valid && !item.read
const unreadCount = computed(() => notifications.value.filter(isUnread).length)
// rows 的 unread 分支使用 isUnread，markAllRead 的 pending 集合同样 filter(isUnread)。
```

#### Reason

过期是时间事实而非仅 status 标签；未读是同一集合的列表、计数与批量操作，应采用同一口径。

#### Risk

通知失效后仍应可追溯历史，不能以修复列表为由删记录或改变服务端已读语义。时点边界在锁内判断，避免过期竞态。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'NoticeReadsAndReminderTest|NoticeLifecycleLockTest|NoticeGovernanceTest'
pnpm --dir frontend exec vitest run tests/unit/NotificationFactsBoundary.spec.ts tests/unit/NotificationAuditWorkspace.spec.ts
```

真实 expires_at 到期催阅与 still valid 正向；混合 valid unread / read / invalid 通知，未读 tab、数字、全部已读一致，all tab 保留占位；查 notification/outbox DB 增量。

### Step 15 — 修复 BUG-0210 审计公司业务日过滤

#### Target

- Modify: `backend/app/Modules/IAM/Services/EloquentSecurityAuditReader.php::filtered`。
- Modify: `backend/app/Modules/IAM/Http/Controllers/AuditQueryController.php`（from/to 顺序校验）。
- Test: `backend/tests/Feature/Platform/AuditQueryTest.php`。
- Reuse: `Organization/Contracts/CompanyProfileReader::current()->timezone`、既有 CarbonImmutable/date rule 与 list/export 共用 reader。
- Modify/generate in this Step: `docs/openapi/openapi.yaml` 的既有from/to日期参数描述、`frontend/src/generated/api.ts`；契约/测试与当前reader同时提交，Step19只汇总，不改UTC storage。

#### Current Behavior

from/to 拼 UTC 字面 00:00:00 与 23:59:59，未按公司 timezone 转换，本地日凌晨/午夜边界漏查或混入，末秒微秒也不完整。

#### Change

- [ ] RED：非 UTC 公司时区的本地 from 起点包含、to 次日零点不含；末秒微秒包含；from>to 返回 validation 422。
- [ ] 从唯一 company profile 读取时区，from 本地 startOfDay→UTC 作为 >=；to 本地 addDay 后 startOfDay→UTC 作为 <，保持半开区间。
- [ ] 无 from / 无 to 只应用相应边界；list/export 共用 filtered，分页 total 与导出集合一致。
- [ ] 使用 timezone 的日历 addDay 计算 DST 日，不把每个业务日硬编码为 86400 秒；不读取浏览器时区或修改事件存储。
- [ ] 保留 actor/action/security-event filters、audit export 独立 capability、Idempotency-Key、scope/field ceilings 与原 MFA 规则。

```text
local_from 00:00 (company timezone) -> utc_lower, occurred_at >= utc_lower
local_(to + 1 calendar day) 00:00 -> utc_upper, occurred_at < utc_upper
```

filtered 的实际时间列为 occurred_at。新增 CompanyProfileReader constructor injection 后替换两段过滤：

```php
$timezone = $this->companyProfiles->current()->timezone;
if (($filters['from'] ?? '') !== '') {
    $lower = CarbonImmutable::parse($filters['from'], $timezone)->startOfDay()->utc();
    $query->where('occurred_at', '>=', $lower);
}
if (($filters['to'] ?? '') !== '') {
    $upper = CarbonImmutable::parse($filters['to'], $timezone)->addDay()->startOfDay()->utc();
    $query->where('occurred_at', '<', $upper);
}
```

constructor 使用 CompanyProfileReader 类型与 companyProfiles 属性，增加正确 use；null/省略 from/to 先归一为空，不将 null 当日期。原 reader 的其他 predicates 不变。

#### Reason

UTC 负责存储，公司日历负责业务日；半开区间同时解决时区和末秒精度问题。

#### Risk

生产公司时区变化会改变查询含义，应始终依据当前唯一 profile 的明确业务规则。本次不新增 per-user 时区选项；DST 测试使用隔离 profile。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter AuditQueryTest
```

真实公司时区业务日事件列表/导出集合相同，前一天/后一天排除；UTC、Asia/Shanghai、DST 时区分别用确定时间夹具，AUDITOR export 403 仍保持。

### Step 16 — 修复 BUG-0212 旧文档描述端点行级授权

#### Target

- Modify: `backend/app/Modules/People/Http/Controllers/EmploymentController.php::downloadDocument`。
- Test: `backend/tests/Feature/People/RequirementGapsTest.php`、`backend/tests/Feature/People/EmployeeDocumentTest.php`。
- Reuse: `backend/app/Modules/People/Services/DocumentService.php::assertDocumentAccess`。
- Inspect only: canonical signed-download、EmployeeFileList、Platform storage adapter。

#### Current Behavior

`/v1/documents/{document_id}/download` 保留 descriptor-only 返回，但仅 permits + find 检查，未执行 owning document 的 employment 行级范围。canonical signed-download 已有保护。

#### Change

- [ ] RED：合法 HR 管理 actor 在 scope 内拿 descriptor；同 capability 对 scope 外 document 404，nonexistent 同样 404，不能通过响应差异枚举。
- [ ] 找到 document 后调用已有 assertDocumentAccess(document, people.document.download)，沿原 authenticated principal 与 document owning employment 判定。
- [ ] 保留该路由既有 people.contract.read guard、descriptor schema、storage_key=null；不返回真实 storage path，不将旧端点变下载直通。
- [ ] signed URL 下载、employee file list 和历史引用分别回归，不改变 object storage 或 file capabilities。

沿原方法注入的 DocumentService 增加 owning access 校验，完整方法形态：

```php
public function downloadDocument(int $documentId, DocumentService $service): JsonResponse
{
    $principal = $this->principals->resolve();
    $today = $this->businessDates->today();
    $this->assertAllows($principal, 'people.contract.read', $today->value());
    $this->assertAllows($principal, 'people.document.download', $today->value());
    $document = $service->findForDownload($documentId);
    if ($document === null) {
        throw new NotFoundOrForbiddenException;
    }
    $service->assertDocumentAccess($document, 'people.document.download');
    return ApiResponse::ok([
        'document_id' => (int) $document->id,
        'download_requires_signed_url' => true,
        'storage_key' => null,
    ]);
}
```

#### Reason

对象存在与总体 capability 不等于行级授权；旧兼容端点应复用同一 owning access policy。

#### Risk

改成统一 404 会改变范围外响应，但符合现有 concealment 规则。不得扩大为第二文件权限 evaluator。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'RequirementGapsTest|EmployeeDocumentTest'
```

真实 scope 内/外与不存在三类对象；旧 descriptor、canonical signed-download、跨员工引用和字段隐藏同时核查，无 URL/路径泄露。

### Step 17 — 修复 BUG-0214 员工变更目标验证与持久审批/生效投影

#### Target

- Modify: `backend/app/Modules/People/Services/EmployeeProfileService.php`（open change_requests、updateChangeRequestDraft、submitChangeRequest、payload）。
- Modify: `backend/app/Modules/People/Services/EmployeeProfileChangeApplier.php`、`backend/app/Modules/People/Services/EmployeeProfileChangeEffectHandler.php`。
- Modify: `backend/app/Modules/People/Contracts/EmployeeChangeApprovalPort.php`、`backend/app/Modules/People/Services/EmployeeChangeWorkflowService.php`。
- Modify: `backend/app/Modules/People/Models/EmployeeChangeRequest.php`。
- Add: `backend/database/migrations/2026_12_29_010000_add_effect_status_to_employee_change_requests.php`（forward-only anonymous class）。
- Add: `backend/app/Modules/People/Services/EmployeeChangeRequestProjectionService.php`。
- Add: `backend/app/Modules/People/Console/SyncEmployeeChangeRequestsCommand.php`。
- Modify: `backend/app/Modules/People/Providers/PeopleServiceProvider.php`、`backend/routes/console.php`。
- Modify: `backend/app/Modules/Workflow/Contracts/CaseCommandPort.php`、`backend/app/Modules/Workflow/Services/CaseCommandService.php`（同一个既有 port 的 batch result projection）。
- Modify: `backend/app/Modules/Workflow/Services/EffectExecutor.php::recordFailure`（仅新增本需求稳定 reason 白名单，不泄露异常内容/PII）。
- Modify: `backend/app/Modules/People/Http/Controllers/EmployeeProfileController.php::withChangeDecisions`。
- Modify: `frontend/src/modules/people/employees/components/EmployeeChangeList.vue`。
- Test: `backend/tests/Feature/People/EmployeeChangeRequestWorkflowTest.php`、`backend/tests/Feature/People/EmployeeChangeWorkflowAdapterTest.php`。
- Add test: `backend/tests/Feature/People/EmployeeChangeRequestProjectionTest.php`。
- Test: `frontend/tests/unit/employeeChangeWorkflow.spec.ts`。
- Modify/generate in this Step: `docs/openapi/openapi.yaml::EmployeeChangeRequest` 与既有 effects retry operation 的实际 202 response、`frontend/src/generated/api.ts`，schema/生成类型与本步响应同步；Step 19 只汇总检查（Adjustment 16）。

#### Current Behavior

草稿创建/修改/提交只验证 diff shape，未查询目标有效性；已退役/被 supersede 的资料可进入审批。只有 successful applier 写 APPROVED，Workflow effect FAILED/REJECTED/WITHDRAWN 后本表仍 SUBMITTED。withChangeDecisions 又只读本表，永久显示空决定；Workflow 的失败/五次升级机制本身正确。Applier 还用 clock.now 与当前 RequestContext 记录 decided_at/decided_by，后台 retry 会错误替代真实决定。EmployeeChangeList 有自己的 ChangeRow/parser，不能只改 schema 而遗漏本地字段消费。

#### Change

- [ ] RED：四类子档案 invalid/cross-employment/superseded/retired target 在创建/修改/提交各入口拒绝，零 case；提交后目标被退役则审批 APPROVED、effect FAILED，资料不复活，申请投影能持久同步真实结果。
- [ ] People owning writer 增加目标归属与有效性检查，复用当前 resource→model、superseded_at、retirement_effective_on 与公司 business date；submit 事务重验，effect 执行时保留最终重验。未来尚未到的 retirement_effective_on 保持 BUG-0183 规则。
- [ ] 新 migration 只新增 nullable string(24) effect_status；status 保留审批状态含义，决策 actor/time 仍写已有列。Model fillable/payload 增加 effect_status；不改已有 migration 或删除历史申请。
- [ ] 在现有 CaseCommandPort 增加批量结果投影，Workflow owner 返回 case_id/type/subject/case_no/application status/effect_status、最后真实 Decision actor/time、实际 effect failure_reason/attempts/requires_escalation。People approval port 与唯一 adapter 委托该接口；不新建第二 reader 或直接查询 Workflow 模型。
- [ ] batch query 每类表一次读取，按 case_id 索引避免 N+1；仅在最终 APPROVED/REJECTED 时按 case 内不可变追加 Decision id 选择与最终状态相符的最后真实 APPROVE/REJECT，取其 actor_user_id/decided_at。decision_seq 仅在 case/node/actor 内递增，不用于全局时间顺序；不能取中间节点或同步身份。WITHDRAWN/未决无最终决定时保持 null。只取 people.employee.change.apply 的有效非 reversal 最新 effect；存在时其 decision_id 必须匹配该最终 Decision，不匹配作为明确投影异常，其 attempts/failure/escalation 不误读其他 effects。
- [ ] 使用 owning commands 构造独立 requester、A RETURN(seq1)、重提、A APPROVE(seq2)、B 最终 APPROVE(seq1/更晚 id) 的确定性回归；中间阶段决定字段为空，最终 actor/time/id 与不可变记录及相关 effect 一致，不改 Decision writer 或 state graph（Adjustment 3）。
- [ ] People projection service 校验 case_id/link、subject employment 和类型，更新本域申请 status/effect_status/真实 decided fields；APPROVED+FAILED 表示批准但未生效，REJECTED/WITHDRAWN 不再滞留 SUBMITTED。失败摘要仅 API live projection，不新增冗余错误数据库列。
- [ ] 新 command 为 `people:sync-employee-change-requests`：默认按 id 游标、100 行批次处理 linked pending/failed/null-effect 申请；`--all` 一次性回填全部 linked 历史。Provider 注册，console schedule 每分钟 withoutOverlapping；日志只汇总 scanned/changed/missing/conflict，不输出 PII/diff。
- [ ] 同步先 batch 读取 Workflow snapshots，再只锁 People 行；case_id/subject/type 不匹配拒绝旧投影。所有 terminal approval 不被旧 SUBMITTED/IN_REVIEW 回退，已 APPLIED 不被旧 FAILED 覆盖；同一 case 的互斥 terminal 结果冲突不静默覆写，记录 conflicts。真实终态与真实 decision 字段一起保存，无变化不 save/audit；缺 case 保留当前数据并明确报告，不伪造成功。
- [ ] GET 通过 batch live projection 即时展示结果，保持只读零业务写；persistent command 最迟下一周期收敛。本表决定值不再覆盖更新的 live真实值，scope/敏感字段规则沿当前 response path 保留。
- [ ] Handler 通过现有 CaseCommandPort 的 batch 结果拿最终 Decision actor/time，核对 case/type/subject 与 command.decisionId，传给 Applier 的新 optional decidedAt 参数（真实 UTC 时间，null 不用 now 猜值）。Applier 不注入 approval port 或 Workflow service，避免原循环依赖；成功同事务写 APPROVED+APPLIED 和真实决定值，审计也用真实决定 actor。
- [ ] replay 只将 APPROVED+APPLIED 当作已应用；APPROVED+FAILED 加入既有 retry 合法输入，最终有效性仍重验。历史 APPROVED+null 仅由成功旧 applier 产生，可兼容回填 APPLIED，不再次生成资料版本；SUBMITTED+FAILED 绝非成功。legacy decided_by/at 先由最终 Decision 修正，缺失真实决定保留原历史并记录异常，不造新个人决定。
- [ ] EmployeeChangeList 的 ChangeRow、normaliseRow/状态 label 和 table columns 一并消费 effectStatus/failureReason/attempts/escalation/real decided actor/time；字段缺失/遮蔽继续原“无权查看”，明确 null 决定为未产生。IN_REVIEW 映射 People IN_APPROVAL；UI 分别显示审批和应用状态，不新增 retry API，链接仍复用原 case/effect 页面与原权限。
- [ ] 提交前与执行时的 target 缺失/跨 employment/retired/superseded 保持原 concealment。effect 仅将预期不可用目标转为稳定 CHANGE_TARGET_UNAVAILABLE，无姓名/字段值；EffectExecutor::recordFailure 原 allowedReasons 中只加这个 code，沿 normalizeFailureReason/原日志路径，不暴露 arbitrary exception/details。BUG-0116 的已有诊断与五次升级独立回归。
- [ ] 部署后先 migration，再执行 --all 回填，最后启动每分钟同步；重跑 command 零新增资料/decisions/effects/业务审计。
- [ ] 沿既有 retryEffect 的 APPLIED→200、其他合法执行结果→202 行为，给原 `/v1/effects/{id}/retry` 契约补实际 202 信封并官方生成；失败重试测试断言实际 202、审批与生效分离及真实历史，不修改状态机或响应实现。

```text
Workflow fact                         People persisted projection
APPROVED + APPLIED                 -> APPROVED + APPLIED, real decision
APPROVED + FAILED                  -> APPROVED + FAILED, real decision
REJECTED / WITHDRAWN                -> same approval outcome, actual effect outcome
retry FAILED -> APPLIED             -> same APPROVED decision, APPLIED effect
legacy APPROVED + null              -> already applied compatibility, no re-apply
stale SUBMITTED after final outcome -> do not regress approval
stale FAILED snapshot after APPLIED -> do not regress effect
```

接口约定（结果投影不执行决定或业务应用）：

```php
// Workflow/Contracts/CaseCommandPort：结果按 case ID 索引
/** @param list<int> $caseIds @return array<int, array<string, mixed>> */
public function resultsById(array $caseIds, string $subjectType): array;
// People/Contracts/EmployeeChangeApprovalPort：只取 employment subject 的结果
/** @param list<int> $caseIds @return array<int, array<string, mixed>> */
public function resultsById(array $caseIds): array;
// People/Services/EmployeeChangeRequestProjectionService
/** @param list<array<string, mixed>> $items @return list<array<string, mixed>> */
public function decorate(array $items): array; // live read, zero writes
/** @return array{scanned: int, changed: int, missing: int, conflicts: int} */
public function synchronize(bool $all = false): array; // People rows only
```

每个有效 case result 的字段为 case_id/type/subject_type/subject_id/case_no/status/effect_status/decision_id/decided_by/decided_at/effect_failure_reason/effect_attempts/effect_requires_escalation/projection_issue；actor/time 来自真实决定，不来自 command 执行身份。projection_issue 为 nullable 安全原因码：CHANGE_CASE_NOT_FOUND、CHANGE_CASE_MISMATCH、CHANGE_DECISION_MISSING、CHANGE_DECISION_MISMATCH、CHANGE_OUTCOME_CONFLICT，正常结果为 null。Workflow 标记真实决定缺失/不匹配；People 标记本域 linkage、subject/type、缺 case 或互斥终态异常。单条异常不抛出携带部分正常结果的批量异常，不阻止其他有效记录同步；异常条保留原 status/effect_status/decided history，synchronize 分别计 missing/conflicts。decorate 只读输出同名 nullable 字段，EmployeeChangeList 显示“审批记录待核查”，该字段缺失/遮蔽继续原无权查看语义；与现有 schema、官方生成类型和测试同批同步，不新增数据库列或审批 writer（Adjustment 14）。

新 migration 为独立 forward-only 文件；down 仅用于未发布测试 rollback，不回退已部署业务历史：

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
        Schema::table('employee_change_requests', function (Blueprint $table): void {
            $table->string('effect_status', 24)->nullable();
        });
    }
    public function down(): void
    {
        Schema::table('employee_change_requests', function (Blueprint $table): void {
            $table->dropColumn('effect_status');
        });
    }
};
```

schedule 的独立增量使用现有 reporting 命令模式：

```php
Schedule::command('people:sync-employee-change-requests')->everyMinute()->withoutOverlapping();
```

#### Reason

审批结果与应用结果是两个独立事实。持久同步解决本表永久卡住，live projection 解决用户即时反馈，入口与执行重验保护不可变资料版本。

#### Risk

新增列需先迁移再部署消费者；历史成功兼容、防重复应用和同步并发是重点。同步不能成为新的审批 writer 或绕过 effect retry 授权，也不能为后台任务伪造个人决定。

#### Verification

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never --filter 'EmployeeChangeRequestWorkflowTest|EmployeeChangeWorkflowAdapterTest|EmployeeChangeRequestProjectionTest|StatusSeparationTest|ApprovedNotEffectiveTest|EffectIdempotencyTest'
pnpm openapi:generate
pnpm openapi:check
pnpm --dir frontend exec vitest run tests/unit/employeeChangeWorkflow.spec.ts
```

已获批准的执行阶段在测试/目标环境用原部署迁移流程执行新 migration，再：

```powershell
& ../.tools/php/php.exe artisan people:sync-employee-change-requests --all
& ../.tools/php/php.exe artisan people:sync-employee-change-requests
```

真实成功、目标失效失败、驳回、撤回、未决定、手工合法 retry、五次失败升级、历史 APPROVED/null、旧 SUBMITTED/FAILED；列表即时状态与下一 schedule 周期 DB 状态一致。GET 零写、重复同步零副作用、并发 retry/sync 不倒退、case subject 不匹配不同步，所有新字段的遮蔽/省略行为有断言。真实 actor/time 等于不可变 Decision，后台 retry 不取当前执行人，纯中间节点批准不显示最终决定；缺 case/终态冲突不伪装收敛。


### Step 18 — 逐项执行历史缺陷复测与当前部署真实闭环

#### Target

- Add: `frontend/tests/e2e/real/full-audit-defect-closure.spec.ts`（本次明确缺陷与历史独立断言，按 owning domain 分组）。
- Add: `docs/testing/evidence/audit-remediation-20261229/run-api-db-probes.cjs`（本轮证据执行器，API 行为 + 只读 DB assertions）。
- Add evidence: `docs/testing/evidence/audit-remediation-20261229/api-db-evidence.json`、`docs/testing/evidence/audit-remediation-20261229/browser-evidence.json`、`docs/testing/evidence/audit-remediation-20261229/runtime-source-parity.json`、合成对象截图（均在同目录）。
- Add preparation evidence: `docs/testing/evidence/audit-remediation-20261229/early-subscription-setup.json`（Adjustment 4；仅记录正式 API 的合成订阅身份核验、id、nextRunAt、request provenance，不含凭据）。
- Add isolated verification configuration/evidence: `docs/testing/evidence/audit-remediation-20261229/temporal-isolation.compose.yml`、`temporal-integration-evidence.json`（Adjustment 8；沿现有 Compose/current images，独立 synthetic MySQL/Redis/network/storage，配置只包含非敏感覆盖与环境变量引用）。
- Conditional Modify: `backend/app/Modules/People/Services/ContractLifecycleService.php::publishTemplate`（Adjustment 5；仅在本步真实双连接 RED 复现 BUG-0180 后，用已锁版本集合替换 stale 普通最高版本查询）。
- Conditional Modify: `backend/app/Modules/Workflow/Services/EffectExecutor.php`、`backend/app/Modules/Workflow/Services/EffectProjectionService.php`（Adjustment 7；真实双连接复现后，将 case 锁后的 reversal、sibling statuses、previous case projection 改为 current facts，保持原聚合与状态算法）；覆盖既有 `backend/tests/Feature/Workflow/EffectIdempotencyTest.php`。
- Conditional Modify: `backend/app/Modules/Time/Services/TravelService.php::approve`，覆盖既有 `backend/tests/Feature/Time/TravelApprovalAuthorizationTest.php`、`backend/tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php`（Adjustment 9；仅在真实两连接复现外部候选变化的 RR 缺口后，按既有 case→effect→全部月份→Time 协议修正必要当前事实校验，不新增授权算法或通用回调平台）。
- Conditional Modify: 同一 `backend/app/Modules/Time/Services/TravelService.php::applyDecidedCase` 及原 `backend/tests/Feature/Time/TravelApprovalRealTemplateMatrixTest.php`（Adjustment 11；真实双批次月份反序复现后，仅补齐批次已知月份 mutex 并集，保留每个实际 effect 的原关闭期校验与 APPROVED/FAILED 语义）。
- Modify evidence/report: Step 1 的 defect-disposition.json、verification-summary.md、原报告的本轮追加章节。
- Reuse only: `frontend/tests/e2e/real/support/sessionApi.ts`、现有 real-auth setup、角色/session 登录、registered page catalog、report fixtures 和 owning domain APIs。
- Read only: R32 的 audit-common.cjs、run-business-loop-corrections.cjs、run-all-role-browser-audit.cjs、run-attendance-recalc-audit.cjs；借鉴证据格式，不重写旧证据。
- Existing-real-spec execution: 复用正式登录所得真实会话，在进程内保存 storageState；对旧 spec 声明的五个 auth/*.json 路径采用本轮外部、精确路径限定的只读内存适配器，不写 Cookie/会话文件。沿原 real config 的浏览器、locale/timezone/test match，外部本轮 config 只设置当前部署 URL、关闭 auth-setup 文件写入、trace/screenshot/video/HTML reporter 与 dev webServer。业务页面/HTTP/中间件/响应完全使用当前部署，不替换或 mock；执行原 spec 的源文件和结果逐项登记（Adjustment 15）。
- Existing regression suites: 附录 A 逐号列出的真实 Feature/Unit 测试及下表相关 real specs 只运行；新应用/测试改动必须通过 Plan Adjustment。

#### Current Behavior

R32 的 570 role×page、1222 拒绝探针和九业务闭环是旧部署广度证据，未逐项覆盖历史 52，且若干历史尾部章节来源于更早运行时。默认 Playwright config 使用 mock，不能用于真实审计关闭。

#### Change

- [ ] 从 Step 1 的 230 编号账本读取原始触发、预期、证据与复测差额，逐行对照 §2.5 / 附录 A 的明确原触发和最新历史状态，为每个编号增加独立实际断言；共享 setup 和同一闭环可以复用，但每个编号记录自己的 observed/expected/result。
- [ ] 已批准将本步唯一 DAILY 测试前提提前到 Step 10 前：核验现有合成 HR_ADMIN 的真实 me/permissions，使用正式 POST `/v1/reporting/subscriptions`、fresh CSRF/MFA 与 Idempotency-Key，创建 `WORKFORCE_HEADCOUNT`、实际 recipient_user_id、`DAILY`、`filters.org_unit_id=108`。保留返回 nextRunAt、active/frequency 和自然时钟，不 SQL 回拨、不增加 API/Clock hook。scheduler→worker→output/access 与取消/权限/重放断言仍在本步当前源码部署执行；setup 不是 BUG-0188 PASS。
- [ ] BUG-0188 时间前提按 Adjustment 8 可用独立同源 Compose 数据集确定性验证：官方 API 在 SystemClock 下创建 DAILY 合成订阅；仅隔离数据集的一次性已 bootstrap command process 用既有 FrozenClock 绑定 API 返回 due instant，分别 due-1s 与 due 时刻两次执行原 run-due；HTTP/browser/Redis worker 保持 SystemClock。必须真实 queue→execution→report metadata/notification→recipient execution read→浏览器授权重新运行与输出，精确 pause/delete/grant-loss/replay 断言。记录 actual/injected UTC 与独立 source parity，标为 DETERMINISTIC_CLOCK_REAL_MYSQL_REDIS_HTTP，不称自然 DAILY 到期或加速 cron。保留 live subscription 2；若自然到期则另取真实证据，否则仅 pending/setup 或经正式 API 清理，不用 setup 关闭。
- [ ] ReportRun 仅存 metadata/row_count，没有历史 rows retrieval 或 GET runs/{id}。scheduled reportRunId 与浏览器 POST reporting/run 的新 runId 分别记录；核对 scheduled recipient/definition/as_of/filters/非零精确 row_count、通知和真实 execution access，以及浏览器重建的 scoped rows/source_hash，不能把新结果说成旧冻结输出。
- [ ] BUG-0180 真实双连接先 RED：高版本 publisher 持锁，低版本 DRAFT publisher 建立较早 RR snapshot 并等待，高版本提交后低版本必须拒绝 `TEMPLATE_VERSION_REGRESSION`、高版本保持唯一 PUBLISHED、低版本零新增归档/发布业务审计。只有实际复现失败时，改 `publishTemplate` 从原已锁 versions 中对非空 published_at 的行计算历史最高版本，保持原比较、reason、锁序、事务及 Step 8 审计；同场景 GREEN 和 Lifecycle 低版本/replay/rollback 回归。未复现不凭风险推测改源码。
- [ ] Step 10 review I2 真实双连接先 RED：同案 A 持 case 锁完成 E1，B immutable reference lookup 建立较早 RR snapshot 并等锁，A 提交后 B 应用 E2，精确核对两 effect 和 case projection/previous-state event；另测 A reversal 提交后 B 必须终态重放且无重复业务 effect。只有复现后修正原 executor/projection 的 mutable current reads，保持 case→effect 锁序、原 aggregation/retry/escalation/authorization/audit/outbox；同场景 GREEN、无死锁/重复 ledger 与相关 PHPUnit。此项为 Step 18 明确验收项，NOT RUN 不关闭；Step 10 先完成 I1/I3 与 scoped review 后继续 11–17。
- [ ] Step 11 的外部候选竞态实际 RED：A 在合法管理命令的 outer transaction 持 root case 锁并创建或修改 pending change，B 已读取旧 trip/proposal 后等待该 case；通过不同 CONNECTION_ID 与 performance_schema.data_lock_waits 证明实际等待，A 提交后 B 必须拒绝 TRAVEL_REQUEST_CHANGED 并零额外 decision/effect/Time ledger/audit，不能只批准旧候选而遗留新任务。另测取消/状态变化及未变候选正常审批。若复现，先调查最小一致读取位置和完整锁序，记录具体调整后修复并重复相同 GREEN；不得把自己的连接回调当外部快照证据，也不得在 effect/月锁前添加 Time 行锁。最终验收未执行或失败均不能合并。
- [ ] Step 11 批量月份反序实际验证：使用不同员工、独立 trip/case 集合的两个合法初案+变更批次，A 原月份早/新月份晚，B 原月份晚/新月份早；每批 root effect 后仍需 child 月份时可能互等。用真实连接/lock waits 证明时序，原月 mutex 所有者先触发 LOCAL effect；不得仅高频随机并发。若实际复现死锁，按 Adjustment 11 在第一个 Time effect 内先锁已知原+proposed 全月份 mutex 的有序并集，随后每 effect 只执行自己原本的 closed-period guard，不把 child 关闭月提前变成 root 的失败。重复相同 GREEN、精确原 root/child APPLIED/FAILED 与下游差异、关闭月及 unchanged-batch 回归；既有候选 RR 防护仍独立验证。
- [ ] BUG-0001–0164（剔除 0013/0029）按附录 A 的162个独立判据执行，源码索引与B/F路径是已核实的复用落点；0104/0105/0121先完成Step3。0097按既有Accepted ADR-0012/已批准Step42边界，0133按报告明确版本化非缺陷设计处置；不得把0097的历史未闭环记录删掉，也不恢复已删除self-service/legacy写入口。
- [ ] 冻结 52 按 §2.5 的每条断言执行；20 个新修复与32个既有修复均使用当前同源部署取证。
- [ ] BUG-0216–0229 按附录A.7逐项复测其原注册与 R25/R26 修复证据，特别覆盖已关闭 BUG-0225 的多错误/帮助字段、日期/分页、scope、state、重复命令；不更改旧 CLOSED 历史。
- [ ] 新 real spec 使用真实 browser/sessionApi、原 owning API 创建合成业务对象、明确 employee subject 和独立审批账号；不以 fixture 中 capability 数组作为授权证明，必须读取真实 me/permissions 并请求负向 API。
- [ ] 证据执行器保留安全会话协议，API 操作沿 owning command；DB 仅 SELECT 目标合成对象和必要下游数据，沿既有安全环境连接或容器探针，不用 SQL 造业务事实或打印密码。
- [ ] 角色页检查包含根级内容、同页 nested action denial、按钮/对象状态和真实 HTTP；不能只验证菜单。BUG-0231 使用 Step 4 的真实几何而非仅截图存在。
- [ ] BUG-0231 单独登记 375px 既有整体 drawer 裁切限制与本次字段几何结果；原 1920/1440/640 三视口及所有当前标签/工资/错误/帮助断言实际验证，不能以截图存在或布局测量替代整体可见性结果。
- [ ] 权限/审计负向必须同时证明 401/403/404/422/409 的契约响应和 DB 零业务增量；幂等负向分别检查 audit、outbox、effects/ledger 真实差异。
- [ ] 真实业务下游包括 Payroll immutable hash、福利一次输入、Time 净额/考勤 link、离职 checklist/effect、员工无 IAM 自动新增、报告 subscription job/output、训练报名考试终态、公告有效期/通知失效历史。
- [ ] 仅在合成对象、隔离环境使用破坏性业务流程。报告原真实数据不下载到证据，session files/traces/PII 不提交；截屏只显示本轮合成对象，失败日志脱敏。
- [ ] 严格区分 PASS、FAIL、NOT RUN、BLOCKED 和 design disposition；任何新失败都记录原编号，调查必要源码缺口、修正 Plan Adjustment 后继续，不重新定义需求。

| 关联领域 | 现有测试 / 真正消费者 | 执行重点 |
| --- | --- | --- |
| IAM / scope / audit | backend/tests/Feature/IAM、Feature/Authorization、Feature/Platform/AuditQueryTest.php；role-matrix.spec.ts | 当前 session 权利、page/UI/action/scope/field 独立、真实写拒绝、员工账号分离。 |
| People / Contract / lifecycle | backend/tests/Feature/People、Feature/Lifecycle；employee-records.spec.ts、contract-workspace.spec.ts、movement-workspace.spec.ts | 入职主管、资料版本、合同日期/导出、清单/离职、直接任职/借调组织有效期。 |
| Time / approval / payroll | backend/tests/Feature/Time、Feature/Workflow、Feature/Payroll；time-managed-subjects.spec.ts、payroll-workspace.spec.ts | 冲突对称、冻结、任务/理由、取消收尾、工资历史与费用输入。 |
| Benefits / effective dates | BenefitVersionHistory/BenefitPayrollInput/BenefitFrozenPayroll/BenefitOrgUnitScope；payroll-benefits-management.spec.ts | 参保日期、版本计费唯一性、下游扣款、规则快照。 |
| Recruitment / Training / Performance | backend/tests/Feature/Talent；recruitment-workspace.spec.ts、training-workspace.spec.ts、performance-workspace.spec.ts | 终态拒绝、课程考试归属、场次容量、岗位过滤、绩效快照。 |
| Notice / Notification / Reports | backend/tests/Feature/Engagement、Feature/Reporting；notice-lifecycle.spec.ts、notification-audit.spec.ts、reporting.spec.ts | 自然过期、失效未读、受众、scheduled subscription/job/output、导出授权。 |
| Contracts / validation / UI | OpenAPI/action catalog、已有 frontend unit、form-search-conformance.spec.ts | 过滤契约、from/to/as_of、字段错误、局部布局、原 0225/0231。 |

现有 `audit-remediation.spec.ts` 的 authoring-only/Q12 fixture 约束保持；本次不把未满足该文件前置条件的 whole-suite invocation 作为闭环路径。选择上述相关 real specs 与本次新 spec，避免将历史 authoring-only 或失效 self-service 用例误当本次验收。

本次 real spec 的拒绝用例通过独立真实账号登录；compiled export path 与 synthetic actor 从本轮 fixture 清单提供，密码只来自安全运行环境：

```ts
import { expect, test } from '@playwright/test'
import { browserFetch, idempotency } from './support/sessionApi'

test('@real BUG-0209 AUDITOR cannot export audit events', async ({ browser }) => {
  const username = process.env.HRMS_DEMO_AUDITOR
  const password = process.env.HRMS_DEMO_PASSWORD ?? process.env.DEMO_SEED_PASSWORD
  const exportPath = process.env.HRMS_AUDIT_EXPORT_PATH
  if (!username || !password || !exportPath) {
    throw new Error('BLOCKED: synthetic AUDITOR and compiled export path are required')
  }
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto('/')
    const login = await browserFetch(page, 'POST', '/v1/auth/login', { username, password })
    expect(login.status).toBe(200)
    const result = await browserFetch(page, 'POST', exportPath,
      { fields: ['event_type', 'result'] }, idempotency('audit-auditor-denial'))
    expect(result.status).toBe(403)
  } finally {
    await context.close()
  }
})
```

run-api-db-probes 的同编号断言另外核对该请求前后导出业务结果零增量；403 与零写入两项都实际完成才关闭。代码不打印凭据或整段响应，缺 fixture 标 BLOCKED，不用 skip 伪装执行。

#### Reason

报告覆盖度与本次修复正确性需由编号级实际证据证明；旧 PASS、mock 或单一 focused test 均不足。

#### Risk

历史复测可能暴露额外真实缺口；按最新授权完成调查、记录调整并继续修复。所有 DB 证据是只读查询，业务初始化使用官方域命令/API，不破坏单 writer 或账户安全。

#### Verification

```powershell
$env:HRMS_BACKEND_URL='http://localhost:5180'
$env:HRMS_FRONTEND_URL='http://localhost:5180'
pnpm --dir frontend exec playwright test --config playwright.real.config.ts tests/e2e/real/full-audit-defect-closure.spec.ts tests/e2e/real/form-search-conformance.spec.ts tests/e2e/real/contract-workspace.spec.ts tests/e2e/real/employee-records.spec.ts tests/e2e/real/time-managed-subjects.spec.ts tests/e2e/real/notification-audit.spec.ts --project real-chromium --trace=off
node docs/testing/evidence/audit-remediation-20261229/run-api-db-probes.cjs
```

其余表内相关 spec 按编号和实际影响执行；运行结果逐个登记，未执行项不汇总为 PASS。230 账本行唯一且完整，25个明确修复编号、其余既有修复及设计/已关闭项均按各自独立判据形成结果；每条真实缺陷具有适用的当前API/DB/browser证据，纯contract/tool项有真实命令与生产输入结果。design disposition有原依据而非临时豁免；NOT RUN/BLOCKED/FAIL一个都不能计关闭。

### Step 19 — 汇总 Contracts / 编译目录、完成门禁、自审与最终报告

#### Target

- Modify: `docs/openapi/openapi.yaml`（核查Step7/9/10/11/12/13/15/17已同批落下的现有operations/schema；不把合同同步延期到收尾）。
- Generate/Modify: `frontend/src/generated/api.ts`，由各受影响Step的现有openapi:generate生成，最终仅校核差异，禁止手改。
- Modify: `docs/testing/后台管理系统全量测试与缺陷审计报告.md` 的本轮记录。
- Modify: `docs/plans/2026-12-29-full-audit-defect-remediation-implementation-plan.md`（tracking / log / verification）。
- Evidence: `docs/testing/evidence/audit-remediation-20261229/verification-summary.md`、`docs/testing/evidence/audit-remediation-20261229/defect-disposition.json`、`gates/` 下实际门禁日志。
- Verify/generated in Step3: 该Step明确两项通知管理UI资源、两项既有POST的PAGE_ACTION及全部原官方UI/action artifacts；本步只汇总校验，不新增其他条目。
- Inspect / run only: root package gate:all、既有capability/arch/OpenAPI/product gates；不新增route或修改gate实现。

#### Current Behavior

基线EmployeeChangeRequest contract未说明生效结果和真实决定字段；合同/Time/audit行为说明需在对应修改Step内同步，不能等本步才补。Step3新增了真实通知管理消费者，对应UI/action编译资源和生成物已在该步交付。gate:all 为 22 个 fail-fast gates；最后一步实际仅检查固定 clean/upgrade 两份旧 60/60 summary，代码未校验部署 SHA 或 freshness，因此它不替代本次 real evidence。

#### Change

- [ ] 校核Step17已同批同步的现有response事实：EmployeeChangeRequest effect_status（nullable）、decided_by/at（nullable）、实际 effect failure/attempts/escalation；审批 status 与应用状态分别描述，不伪造 actor。
- [ ] 校核Step7的合同activation业务幂等、Step9全量CSV/scope/field/as_of、Step10–13现有Time conflict/cancel/withdraw合法409/422与revoke:false行为、Step15审计business-date半开UTC过滤均同实际代码/负向证据一致；其他operations与必填参数不扩大。
- [ ] 复核官方生成api.ts只含上述schema/operation预期差异。UI/action编译目录只新增Step3明确的两个SECTION、五对operation和两个已有POST动作；现有retry/inbox身份保留。检查同批生成的UI/SQL/action/registeredResources/resource-contract/action-disposition等产物一致，不手改或引入第二目录。
- [ ] 各步骤测试已通过后运行受影响 contract/backend/frontend gates，再执行 root gate:all。任何非零退出立即记录并处理，不跳过/降阈值/追加 || true。
- [ ] 将 full gate 的 stored-summary 检查与 Step 18 当前实际部署闭环分开登记；明确 source parity 和真实执行时间。保持既有 checker，不借旧 evidence 宣称当前专项 PASS。
- [ ] 全部 230 编号 disposition 与 report/evidence 一致；保留 R32 原缺陷证据，新增本轮 root cause、改动、验证和 downstream 记录。
- [ ] 每个已改文件在 tracking 中记 Action/Reason，每 Step 的 Execution Log 写真实 modified/changes/reason/verification；没有执行的门禁写 NOT RUN。
- [ ] 自审 diff：只在本计划 target 范围、无凭据/真实个人信息、无已合并迁移修改、无跨模块 writer、无业务 SELF、无第二授权/新 UI 库或 payroll/workflow 算法改动。
- [ ] 完成后按用户要求输出 Implementation Result：Changed Files、Completed Steps、Verification Result、Remaining Risks、Final Summary。需要 commit 时先满足仓库门禁；当前计划创建阶段不 commit。

EmployeeChangeRequest schema 的新增字段类型明确为真实事实：

```yaml
effect_status:
  type: [string, "null"]
  description: Workflow 实际生效结果；独立于审批 status。
decided_by:
  type: [integer, "null"]
  description: 最后真实决定 actor；无决定时为空。
decided_at:
  type: [string, "null"]
  format: date-time
effect_failure_reason:
  type: [string, "null"]
effect_attempts:
  type: integer
  minimum: 0
effect_requires_escalation:
  type: boolean
```

这些属性加入现有 properties，required 仅与最终真实每条 response 是否必含一致；从原生成器产出 api.ts，不手工同步类型。

#### Reason

API文档、编译UI/action资源、生成类型、行为和证据需在各自修改Step同批闭环；既有门禁的实际能力边界必须如实记录。

#### Risk

全 gate 可能遇到与当前改动无关的已存在失败，记录与定位，若修复超范围按 Plan Adjustment；不得为了 PASS 弱化 checker。软件测试通过与真实业务闭环都需独立满足。

#### Verification

以下命令明确各项验收能力和工作目录。实际执行以一次 root `pnpm gate:all` 的 22 项 fail-fast 子门禁为完整矩阵，逐项提取真实命令、exit/result 与日志；其覆盖的同源完整 PHPUnit/Pint/PHPStan/capability/arch、OpenAPI、frontend 和 product 检查不再另跑一遍。先执行它未覆盖的 `pnpm openapi:generate` 与 `pnpm ui-permissions:check`；若生成改变生产输入，重新建立 Step 18 parity/必要真实闭环后才最终验收。只有新的改动、失败或具体未解决疑问才重跑相关子门禁，最终所有子项都必须通过，不以重复执行增加虚假证据。不得并行执行依赖生成物、迁移或业务 mutations。

从仓库根目录：

```powershell
pnpm openapi:generate
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
pnpm openapi:check
pnpm actions:check
pnpm ui-permissions:check
pnpm typecheck
pnpm lint
pnpm test:unit
$env:VITE_API_MODE='http'
pnpm --dir frontend run build
```

从 backend：

```powershell
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never
& ../.tools/php/php.exe vendor/bin/pint --test
& ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress
& ../.tools/php/php.exe artisan capability:audit
& ../.tools/php/php.exe artisan arch:test
```

从仓库根目录，提交前 fail-fast 完整矩阵：

```powershell
pnpm gate:all
```

上述 gates 当前均 NOT RUN。收尾报告必须列实际执行、未执行、阻塞和失败，不引用 R32 的 3474 backend/1611 frontend/22 gates 作为本次数量。

---

## Plan Adjustment

### Adjustment 1 — Step 3 action 生成与审计的固定基线

- 原计划：接入两个既有通知 POST，移除对应两项 action gap，并用官方生成器同步产物。
- 新发现：官方生成器一处、审计脚本两处固定断言 pageActions=210 / writeGaps=49；实际接入后为 212 / 47，生成器因此拒绝写出产物。
- 调整原因：必须使严格计数基线与本计划授权的两个动作一致，才能执行既有生成和审计流程；不能跳过或弱化契约、路由、资源与权限检查。
- 新增修改范围：scripts/generate_action_manifest.mjs 和 scripts/audit_action_manifest.mjs；仅将三处 expectedCounts 改为 pageActions=212 / writeGaps=47，capabilityGaps=0 保持。
- 授权依据：向用户报告两文件与具体阻断后，用户要求未完成则继续按计划执行；本调整是继续完成已批准 Step 3 的必要最小修改。
- 执行记录约定：遵循用户最新 Coding 规则，代码与验证优先；Changed Files Tracking 在任务完成后据实际 diff 汇总，取代原逐文件实时记录约定。

### Adjustment 2 — Step 10 正向加班审批/生效测试的政策前提（已批准）

- 原计划：申请前必须存在有效 PUBLISHED overtime policy；两个相关审批/生效测试文件只列为后续回归，未列修改目标。
- 新发现：`TimeApprovalEffectTest.php` 的六处正向申请及 `OvertimeApprovalAuthorizationTest.php::pendingRequest` 缺政策或在申请后才创建政策，无法到达其原审批断言。
- 调整原因：补真实业务前提，避免跳过回归或弱化生产 guard；保留审批不等于确认/快照与全部权限负例。
- 新增修改范围：仅上述两个 existing test files，加入 Step 10 Target/verification；使用本地合成政策，不改 shared support/default policy。
- 授权依据：用户明确回复“批准”，同意本轮捆绑提出的 Adjustments 2–5。

### Adjustment 3 — Step 17 最终 Decision 的不可变追加顺序（已批准）

- 原计划：按 decision_seq/id 选最终匹配决定。
- 新发现：seq 按 case/node/actor 分别递增；A RETURN→重提→A APPROVE(seq2)→B 最终 APPROVE(seq1) 时 seq-first 会错选 A。
- 调整原因：最后真实决定的 actor/time 必须对应事实，不以局部序号代表全局发生顺序。
- 修改范围：原批准 `CaseCommandService.php::resultsById` 与 `EmployeeChangeRequestProjectionTest.php`，按 case 内 append id 选最终匹配决定，核对相关 effect.decision_id；无新增文件/接口/状态边。
- 授权依据：用户明确回复“批准”，同意本轮捆绑提出的 Adjustments 2–5。

### Adjustment 4 — 提前自然 DAILY 订阅测试前提（已批准）

- 原计划：Step 18 才创建并执行全部真实合成场景。
- 新发现：此前只读探针显示 active/due/executions 均零；正式 DAILY next_run_at=now.addDay，API 无 due-time 参数，run-due 只有 limit。
- 调整原因：让已批准真实订阅在后续 Coding 期间自然成熟，避免最后另等一天，不用 SQL backdate 或 FrozenClock 代替真实执行。
- 顺序与范围：仅正式 API setup 提前到 Step 10 前，合成 HR_ADMIN recipient + WORKFORCE_HEADCOUNT + OrgUnit 108；证据为本目录 early-subscription-setup.json。完整 scheduler/job/output/access/negative 仍在 Step 18；无应用源码变化。
- 授权依据：用户明确回复“批准”，同意本轮捆绑提出的 Adjustments 2–5。

### Adjustment 5 — BUG-0180 真实 RR 竞态后的条件修复（已批准）

- 原计划：Step 8 仅补隐式归档审计，Step 18 验证模板版本单调而未列新增应用修改。
- 新发现：publishTemplate 普通 target/max reads 可共享锁等待前 RR snapshot；实际现有 app connection isolation 为 REPEATABLE-READ，竞态尚未验证。
- 调整原因：已锁版本是 current facts，普通 aggregate 可能遗漏刚提交高版本；必须以真实两连接 RED 决定是否修复。
- 新增逻辑范围：仅 Step 18 的 ContractLifecycleService.php::publishTemplate，用原已锁 collection 计算有 published_at 的历史最高版本；保留 guard/锁序/事务/审计，无新增文件/接口/迁移/状态算法。没有实际复现则不改源。
- 授权依据：用户明确回复“批准”，同意本轮捆绑提出的 Adjustments 2–5。

### Adjustment 6 — 纯请假 RELEASE/收尾可消除已有活动差旅冲突（自主修订）

- 原计划：settlePendingCase 与提交/消费一起重验活动差旅。
- 新发现/根因：该方法只处理 REJECTED/WITHDRAWN/RETURNED，guard 在 RELEASE 前令 LOCAL outcome 回滚，已有冲突无法释放预留或收尾；把减少占用的命令错误当作新增占用。
- 调整：仅移除此纯收尾路径的活动差旅拒绝，保持提交/消费 guard、原权限/subject、case/effect/月锁、关闭期/current row 检查和账本/审计/幂等。
- 范围：原 Step 10 LeaveApprovalService.php、TimePeriodConflictTest.php、LeaveWorkflowEffectTest.php；同步修正原范围 LeaveRequestService.php pending withdrawal 的 PERIOD_CLOSED 包装优先级。
- 验证：两 active travel 状态×三 settlement 目标，实际 RELEASE/零 CONSUME/重放/原 travel 不变；真实 Workflow adapter 收尾与关闭 request/posting month 零写。
- 授权：用户最新明确要求自主调查、修正计划并继续，无需逐项批准。

### Adjustment 7 — case 锁后的 mutable effect 事实使用当前读取（自主修订，条件执行）

- 原计划：immutable reference→case→effect 锁，原 reversal/projection 未列额外修改。
- 新发现/根因：reference 普通查询建立 RR snapshot，等锁期间提交的 reversal/sibling effect/case previous status 可被后续普通读取遗漏，导致错误重放/聚合/事件历史；真实复现尚 NOT RUN。
- 调整：在 Step 18 原同源部署执行最小真实双连接 RED，复现后仅将必要 reversal/current case/sibling reads 改为 current facts；保留原聚合、状态图、权限、次数、outbox 和锁协议，固定 id 顺序。未复现保留实际结果，不猜测改源。
- 新增必要范围：Step 18 条件 EffectExecutor.php（原 Step 10 target）与 EffectProjectionService.php；原 EffectIdempotencyTest 和已批准 real runner/spec。
- 顺序：I2 明确交由 Step 18 真实 RED/必要修复/GREEN/复审，Step 10 完成 I1/I3 scoped review 后继续 11–17；最终验收仍须关闭此项。
- 验证：同案 sibling 两次应用与重复 reversal 的真实竞态、准确 previous-state event、零重复 ledger/audit/outbox、无死锁及相关 PHPUnit/static/full gates。
- 授权：用户最新自主执行授权；不再暂停请求确认。

### Adjustment 8 — 真实 DAILY 调度采用隔离数据集的确定性时钟证据（自主修订）

- 原计划：仅等待 live subscription 2 自然次日到期；保留原 nextRunAt，不 backdate/增加生产 hook。
- 新发现/根因：正式 API 每次从自然 now 计算 nextRunAt，run-due 只有 limit 无单订阅 selector；提前用 future clock 对 live DB 会推进原订阅。等待日界不是调度/权限/队列逻辑的必要测试前提。
- 最小方案：复用既有部署 Compose/current frozen images，独立命名 project/MySQL8.4/Redis/network/storage与合成官方 setup；仅一次性 scheduler-command PHP process 在 bootstrap 后通过现有 Clock contract 使用 FrozenClock。所有 owning API、worker/lease/HTTP/browser保持真实 SystemClock，无 SQL backdate、OS clock 改动、新业务参数/路由或生产绑定。
- 必要新增范围：本证据目录 temporal-isolation.compose.yml 与 temporal-integration-evidence.json；执行逻辑仍在已批准 Step 18 runner/spec，不修改通用 Compose、Clock、support或Reporting应用。配置不含凭据，源码/asset/image/hash与主验证环境一致。
- 验证：due前零执行；due两次仅一 occurrence/真实job并advance到未来；真实worker完成一次report/notification，paused/deleted取消零report，recipient revoke失败零report；completed replay零增量。execution访问与浏览器授权重建分别取证，不伪造历史rows endpoint。
- 证据边界：明确 DETERMINISTIC_CLOCK_REAL_MYSQL_REDIS_HTTP 与 actual/injected times，不声称自然到期/cron触发。原 live subscription 2 始终不受测试clock影响，若未自然成熟，保留独立 pending/setup或用正式 API 清理；它不阻止已完整覆盖原缺陷的确定性真实集成验收。
- 授权：用户最新要求自主调查并修正计划后继续；不增加额外审批。

### Adjustment 9 — Step 11 核心资格拒绝与外部候选 RR 证据（自主修订）

- 原计划：完整传递 domain/reason、批量 case 预锁并普通 reread trip/proposal；既有 no-task manager fixture 期待 404。
- 新发现/根因：该 fixture 显式使 actor 不具资格，但保留真实对象 scope 和 domain/case 权利；旧 transport 丢 domain context 才提前 404，修复后原核心资格守卫准确拒绝 409 ASSIGNEE_INELIGIBLE。另在 RR 中，普通 reread 不会刷新等待期间外部提交的 proposal。
- 调整：保留完整 transport 和既有资格守卫，修正唯一反例的精确响应/名称，所有无任务/零写/角色断言不弱化。Step 11 scoped 检查完成后继续 12–17；外部候选竞态作为 Step 18 必须完成的真实 RED/条件最小修复/GREEN/复审，不能将 own-connection listener 计为一致性证明。
- 必要范围：原 Step 11 real-template test；Step 18 条件 TravelService::approve 和原两项 Travel 审批测试，实际实验沿原 run-api-db-probes/spec。若实际修复需进一步改变 owner 协议，先调查并明确更新本计划后执行，不凭推测增加通用接口。
- 锁约束：维持 case→effect→全部月份→Time，不在 core effect/months 前加 Time 行锁，不以第二 evaluator、client flag 或虚构 actor 绕过。外部并发变化拒绝整笔、零 decision/effect/账本/审计增量；未变集合保持原成功/FAILED 效果语义。
- 验证：两个真实 CONNECTION_ID、可观测 case lock wait、外部 proposal 新增/替换/取消、正常 unchanged path；相同场景重跑及关联权限回归。NOT RUN/FAIL 不得计最终关闭或合并条件。
- 授权：用户最新要求自主调查、修正计划并继续。

### Adjustment 10 — Step 19 使用一次权威完整矩阵，逐项记录结果（自主修订）

- 原计划：先独立执行完整 backend/frontend/contract gates，再执行包含这些同样命令的 gate:all。
- 新发现/根因：仓库 package.json 的 gate:all 已顺序执行并 fail-fast 记录 22 项同源完整门禁；重复全量 PHPUnit、静态分析和 frontend 单测/build 不增加任何验收覆盖，延长验证窗口并使来源记录复杂。
- 调整：先做未覆盖的官方生成与 UI permission catalog check，再执行一次未弱化的 gate:all；按实际输出逐子项登记 Test/Build/Lint/Typecheck/Contracts/architecture 等结果与日志。受影响步骤已有 scoped TDD/检查继续独立保留。只有新修改或失败/明确疑问才重跑必要检查，最终完整矩阵仍必须 PASS。
- 范围：仅本计划 Step 19 验证执行说明和实际 evidence/log，不修改 package scripts 或 checker、不减门禁。若最终生成/格式导致生产源码变化，Step 18 的 parity 与受影响真实证据必须重新确认。
- 授权：用户允许深度调查后自主修正计划继续；减少同源重复执行不省略任何成功标准。

### Adjustment 11 — 批量差旅审批的全月份锁序真实验证（自主修订，条件执行）

- 原计划：Step 11 全 case 批量预锁；各 Time effect 只各自取得原/新月份。Step 12 的取消/撤回已明确全 proposed 月份并集。
- 新发现/根因：两个无共享 case 的审批批次可分别持早月/晚月 mutex 和 Time 行，再由 child effect 等待另一月份，形成跨批次反序。完整 case 预锁不能消除独立 case 的月份循环；风险仍需真实复现，当前 NOT RUN。
- 调整：Step 18 增加确定性双连接早→晚、晚→早的合法批量审批试验；若实际 RED，仅在原 Travel 第一 Time effect 写之前锁已知 trip 原与 pending proposed 的完整月份 mutex，顺序去重升序。用原 public lockPeriod 能力即可，不增加抽象层。每 effect 的原 lockAndAssertOpen 校验仍仅适用于它实际触及的月份，保留各 case 原 APPLIED/FAILED，不因额外 mutex 把 root 错判 child 的关闭期。
- 必要范围：Step 18 条件 TravelService::applyDecidedCase 与原 TravelApprovalRealTemplateMatrixTest；真实实验沿原 runner，外部新候选由 Adjustment 9 独立确保整个 wrapper 拒绝回滚。若实际源实现已有完整并集或未复现，不凭假设改源。
- 风险/验证：不能先取 Time 行锁或额外未知 case，不能扩大关闭期业务规则；真实等待/无死锁、精确父子效果、独立员工下游/审计、关闭月与批次回滚均记录，SQLite 锁语句顺序不是 MySQL 证据。
- 授权：用户要求继续推演跨模块影响并自主修正计划，无需额外批准。

### Adjustment 12 — Step 12 实际任务夹具与两阶段锁凭据（自主修订）

- 原计划：复用 TravelProjectionQueueTest 的真实任务队列和无任务反例，prepare/settle 在同一事务且不重新取得未知 case。
- 新发现/根因：test 环境仍绑定 fake membership，真实任务不进入队列；user99 的 scope 与 domain override 理由本来满足 Step 11 原核心规则，旧无任务 404 不能当正确授权断言；历史行 assertSame 比较的是不同 stdClass 实例。
- 调整：仅原 target test setup 绑定既有 Eloquent membership；负向 actor 保留权利而使用明确范围外 employee，assigned20 正向继续成功；历史比较字段值。owner 两阶段使用精确已预锁 IDs 与真实 transaction record 的私有协调记录，完整持久 source/child 再校验，所有 commit/rollback/nested rollback 清理；绝非授权 flag 或新的 evaluator。
- 范围：原 Step 12 CaseCommandService 和 TravelProjectionQueueTest/CommandsTest，未新增 source 目标或用户权限。
- 验证：真实任务队列、合法 override/范围外零写、immutable history 字段一致，无 prepare/异事务/异集合/嵌套 rollback/同 worker 新命令拒绝旧锁记录；最终 real MySQL 仍由 Step 18 完成。
- 授权：用户最新自主修正并继续执行指令。

### Adjustment 13 — BUG-0065 原始下载上限与过期响应口径（自主修订）

- 原计划：附录 A 将下载上限 409 与 link-expired 410 并列。
- 新发现/根因：原报告 §26.154（L6915）只触发第六次下载，并指出契约把实际 409 错列为 410；§26.233（L8124）明确过期分支未验证。当前 OpenAPI 的 reportingExportsDownload、ExportService::download 和 ExportScopeTest 均使用 409/EXPORT_EXPIRED；原附录把历史错误契约带入了新的过期判据。
- 调整：BUG-0065 原始验收仍是实际下载上限 409/EXPORT_DOWNLOAD_LIMIT_REACHED、计数维持 5/5、拒绝零下载审计及对应契约。过期作为独立关联回归使用当前 409/EXPORT_EXPIRED，分别记录证据；不得用错误签名或权限拒绝替代过期。
- 复用：原 owning GET /v1/reporting/exports 返回本人历史，downloadUrl 按当前 UTC 签发新的有效短效链接；若存在自然到期的明确合成 COMPLETED job，可通过本人真实会话重新授权后验证过期，不修改 expires_at、时钟或业务行。
- 范围：本计划附录 A 与 Step 18 编号证据/执行器；无 Reporting 生产源码或契约修改。
- 风险与验证：旧 job 必须有相同 owner、明确合成 filters/对象、有效 scope/auth-version fingerprint 和文件元数据；权限/文件前提不足或无自然到期样本时如实记录该关联分支 NOT RUN，不能冒充过期 PASS。原始下载上限缺陷和关联过期结果分别处置。
- 授权：用户最新自主修正并继续执行指令；这是依据原报告与当前代码纠正计划，不改变原缺陷定义。

### Adjustment 14 — 员工变更批量投影的逐行异常表达（自主修订）

- **原计划：** 规定 case result 的固定字段，并要求缺失/不匹配的最终 Decision、case linkage 和互斥终态显式报告，但未规定逐行异常载体。
- **新发现：** 一个异常 case 若使 resultsById 整批抛错，会阻止正常申请同步；在异常中携带部分正常结果会使控制流和数据传递混杂，也容易把投影异常误记为实际 effect 失败。
- **调整理由：** 审批、生效和投影可用性是不同事实。沿现有批量接口为每个结果加 nullable projection_issue，允许正常行继续收敛，异常行保留历史并明确提示，具有最小且可检查的维护成本。
- **修改范围：** 仅 Step 17 已列的 CaseCommandPort/CaseCommandService、People approval adapter/projection/handler、EmployeeChangeList、EmployeeChangeRequest OpenAPI/生成类型和对应现有测试；不新增文件、表列、reader、权限路径或异常类型。
- **实现与验收：** 使用五个固定安全原因码，不返回任意异常或 PII；混合正常/异常批次同步正常行并准确计数，异常历史不覆盖，GET 零业务写，UI 正常 null 与缺失/遮蔽分开；Handler 不应用异常 case。原真实最终 Decision、目标有效性、重试和单调性验收全部保留。
- **授权依据：** 用户明确允许遇到阻力深度调查、自主修正计划并继续，无需再次确认。若判断错误，成本是同范围字段协议与 UI 回归调整，不改变业务事实或不可变历史。

### Adjustment 15 — 既有真实浏览器用例的会话内存适配（自主修订）

- **原计划：** 运行受影响既有 real specs，并复用正式会话；不将 Cookie、会话文件或 trace 写入提交/审计证据。
- **新发现：** 原 real-auth.setup 把真实登录 Cookie 写入五个 auth/*.json，多个既有 spec 再声明这些文件路径；原 config 还默认 retain-on-failure trace、失败截图和开发 webServer。直接全套调用会保存会话，并可能把开发 SPA 当成当前部署。
- **调整理由：** 保留原业务断言与真实鉴权，同时让证据来源明确、会话只在内存中存在。已安装 Playwright 1.62.1 的 prepareStorageState 通过 fs.promises.readFile 读取路径，因此可用精确路径限定的外部内存适配，无需修改业务代码、既有 spec 或安装包。
- **修改范围：** 仅本轮临时目录中的执行 config/preload 与已批准 Step 18 runner 的调用方式；无新增 repository/source target、授权 evaluator、route、依赖或生产配置。固定路径仅限 frontend/test-results/auth/{admin,hr,manager,employee,payroll}.json，非这些路径仍使用原文件读取；禁止写入这些路径。
- **既有几何输出保留：** form-search-conformance 原 saveEvidence 会写 `evidence/v26-form-search/`，可能覆盖历史测量。外部 preload 仅把该精确目录的 mkdir/write 输出重定向到本轮临时 legacy-v26-form-search，保留原测量内容与断言；相关脱敏测量/合成截图再纳入已批准本轮 evidence 目录。读取会话仍只适配上述五个精确路径，不修改旧 evidence、业务请求或现有 spec。
- **实现与验收：** 会话全部由当前正式 login/me/permissions 创建并核验，适配器只提供这些真实 storageState，不伪造 token/principal 或 HTTP 响应；跳过写文件的 auth-setup，按实际已满足前提的原 spec 执行，强制当前同源 SPA/API、无 dev server、无 trace/video/默认截图/HTML。逐号记录用例结果、部署源哈希和会话撤销，未执行或前提不足如实记录；所有业务/DB/downstream 判据仍独立验证。
- **授权依据及成本：** 用户允许自主调查和修订；若安装包读取机制发生变化，成本是本轮测试适配修正，未改变任何业务或权限行为。

### Adjustment 16 — 员工变更合法失败重试的既有 202 契约（自主修订）

- **原计划：** Step 17 验证 APPROVED+FAILED 重试与真实结果投影，原 OpenAPI target 只明确 EmployeeChangeRequest schema。
- **新发现：** 原 WorkflowCommandService::retryEffect 在 APPLIED 时返回 200，其余合法结果返回 202；RespondsToWorkflowCommands 原 accepted 信封同样为 202，但既有 `/v1/effects/{id}/retry` OpenAPI 未声明 202。新失败重试用例最初错误期待 200。
- **调整理由：** 真实审批结果和生效结果分离后，合法的失败重试必须保持原 accepted 语义，契约与 generated client 要完整描述这个当前响应；不能通过改变状态机或伪造 200 修正测试。
- **修改范围：** 仅 Step 17 已批准的同一个 docs/openapi/openapi.yaml 与其官方 frontend/src/generated/api.ts；补既有 retry operation 的 202 与原真实信封，原 People projection test 修正合法失败的精确响应。无新 operation、route、权限、状态边或 source target。
- **验证：** 失败 retry 202、成功 APPLIED 200、真实决定不变/FAILED→APPLIED/零重复资料和历史，校核原信封结构并运行官方生成/check；Step 19 OpenAPI lint/validate 和真实 Step 18 重试闭环再次验证。
- **授权依据及成本：** 用户允许必要自主计划修订；成本是同一既有契约的响应声明修正，不扩大业务行为。

### Adjustment 17 — 逐号真实验收的原始判据与正式入口校正（自主修订）

- **原计划：** 附录 A 将 BUG-0119 写为 plan_id 等五字段必须真实更新；若干准备 registry 将管理 payslip/compensation/settlement 误写旧 SELF 或不存在入口，并把 BUG-0060 的 as_of 语义误当任意 query clock。
- **新发现：** 原报告 §26.279 明示“未主张必须支持更新 plan_id，缺陷点是静默忽略而非显式拒绝”（原报告约9140行）；当前 TrainingController::updateCourse 对原五 raw keys 明确422 TRAINING_COURSE_IMMUTABLE_FIELD，TrainingLifecycleWritesTest 覆盖字段错误和零变更。BUG-0060 原触发为未来生效参保被固定标“有效版本”，未证明下游日期错误。当前管理入口为 payroll/employee-plans、payroll/management/payslips?run_id、overtime/records/{id}/settlements。
- **最小调整：** 校正119验收文字，实际分别验证支持字段成功与五不可变字段明确拒绝；0060使用当前公司业务日的未生效/起点/有效/已结束合成 cohort，不注入 HTTP 时钟；按当前正式管理入口执行原目标并记录映射。原源报告、状态/权限/不可变历史、原缺陷定义均保留。
- **修改范围：** 本计划、既有逐号证据/registry、Step18两个已批准 probe/spec 的真实执行与证据；无业务/route/schema/旧spec代码改动。
- **验证：** 119五键逐项422/字段原因/ownerDB与business audit零增量，支持字段200实际更新与审计；0060三个date cohort真实UI标签/原日期/Payroll输入边界；管理入口身份和scope负向均独立验证，不接受原spec skip/宽松403or201作为关闭证据。

### Adjustment 18 — 当前源码验证镜像的固定运行时基底（自主修订）

- 原计划：沿原 Dockerfile/Compose 全新重建 PHP 与 SPA 并验证同源。
- 新发现：直接依赖下载失败；已有代理重试成功完成原 vendor/frontend stages，但 PECL redis 6.4.0 REST xml 不可用导致原 runtime 构建 exit 1。相同 Playwright 1.62.1 的 Chromium 151.0.7922.34 主程序已完整安装并真实启动；headless-shell 下载超时，不能称安装命令通过。
- 最小调整：只在临时验证配方将 runtime FROM 固定为现有已验证 PHP8.4 image digest sha256:7c73148ebf12a38b8c624252ef20b0de8f80480e3f76c9f0d33b894a679e0c54，省略重装扩展和重复创建 app 用户；保留原 vendor/frontend stages、当前 backend/deploy COPY、php.ini、运行用户、ENTRYPOINT/CMD 和 Compose 环境。原部署 Dockerfile 不修改。
- 修改范围：本计划及已有 runtime-source-parity/验证证据；私有临时 Dockerfile/Compose 配方摘要和全文作为来源证据。Playwright 外部本轮 config/native launch 指定已安装同一 Chromium 的 executablePath，仅改变可执行程序定位。无权限、APP_KEY、MFA、业务配置或依赖版本变更。
- 风险：固定基底复用当前已安装 PHP扩展，不能宣称原 PECL fresh build 成功；保持失败日志和基底扩展清单。当前业务验收必须以完整 backend path/hash union、原 vendor lock、构建/服务 SPA 全量 asset hashes、四进程 image IDs 和迁移/回填为依据。
- 验证：核验原 vendor/frontend 配方逐字保留；PHP8.4/extensions 与旧基底一致；当前源码 before/after freeze 零差异；app/worker/scheduler 全集一致且 nginx 与构建/浏览器全资产一致；本轮正式 real specs 无 mock/trace/sessionfile。

### Adjustment 19 — 固定运行时基底的旧 SPA 资产清理（自主修订）

- 原计划：Adjustment 18 使用已验证运行时基底，并要求当前构建与服务资产全集一致。
- 新发现：当前后端 1246 个文件全部匹配；固定基底保留旧 frontend/dist，原 COPY 覆盖同名文件后仍残留旧哈希文件，导致 app 的 261 个资产与 nginx 的当前构建集合不一致。此结果不能作为 source parity PASS。
- 最小调整：仅私有验证 Dockerfile 在当前 frontend/dist COPY 前清空该明确目录，再恢复原 app 用户；使用已核验当前生产路径/哈希全集的私有构建上下文重建 runtime。保留原 vendor/frontend stages、依赖、应用源码、Compose/security 配置，不修改永久 Dockerfile。
- 修改范围：本计划与已有 runtime-source-parity/构建来源证据；私有临时配方和构建上下文。不扩大业务修改范围。
- 风险与验证：保留旧资产差异及前次构建日志；重建后 app/worker/scheduler 与 nginx 当前构建集合逐文件相同，nginx 基础镜像自带 50x.html 单独登记，全部应用资产再逐个核对实际 HTTP 字节。原报告前缀和当前 backend/frontend 源码指纹必须保持。

### Adjustment 20 — BUG-0180 真实 RED 后的实施与重验（Adjustment 5 落地）

- 实际 RED：隔离数据集两个真实独立会话与 MySQL 连接（管理员发布版本 2，HR 发布版本 1）；连接 2036 持 `contract_templates` 的 X 记录锁提交，连接 2038 的真实 lock wait 结束后仍返回 200。观察连接先看到版本 2 PUBLISHED、版本 1 DRAFT；回滚低版本事务，失败证据保留于临时 `step-18-bug0180-race-target-lock.json`。
- 实施：仅修改 `ContractLifecycleService.php::publishTemplate`，从已通过原有锁序取得的 `$versions` 集合（含当前 committed 行）筛选 `published_at !== null` 并取最高版本，替换可能沿用旧 RR snapshot 的普通聚合查询；保留原 `TEMPLATE_VERSION_REGRESSION`、事务、锁序、审计与归档逻辑。
- 重验范围：同一独立账号/连接/真实锁等待竞态改为 409 `TEMPLATE_VERSION_REGRESSION`，高版本仍为唯一 PUBLISHED，低版本保持 DRAFT，零新增归档/发布业务审计；既有模板发布、幂等、回滚、排序及审计测试回归。重建同源验证镜像后，旧指纹的探索证据只保留为 RED/诊断，最终 PASS 必须来自新指纹。

## 4. Changed Files Tracking

这里只登记已经实际修改的文件，不把 Step 的预计范围当作已完成。

| File | Action | Reason |
| ---- | ------ | ------ |
| docs/plans/2026-12-29-full-audit-defect-remediation-implementation-plan.md | Add | 正式计划与自主执行调整：230逐号判据、必要缺陷范围、真实入口/Contracts/锁协议/结果投影和验证；最终 tracking/log 在 Step 19 依据实际变更填写。 |

Action 使用 Add / Modify / Delete。遵循用户最新 Coding Execution 规则，先完成代码、功能验证与必要修复，不逐文件切换更新文档；Step 19 根据实际 diff 一次汇总本表，注明具体 Step 与真实改动。证据文件同样逐个登记，不以目录行代替源文件追踪；未修改文件不登记。用户预存报告与 R32/deploy 目录的既有内容不算本轮产出，报告只登记本轮追加。

按用户后续 Coding Execution 规则，最终在 Step 19 依据实际 Git 差异统一更新 tracking 与 Execution Log；上述早期逐文件实时记录约定已被取代。

## 5. Verification Checklist

### 5.1 主流程

- [ ] BUG-0230：默认与现存 HR_SPECIALIST 四页正常；无 read 有说明；写操作仍拒绝。
- [ ] BUG-0104：审计页lazy access-review/auth/events实际展示，缺UI/cap及原MFA反例；不加控制面。
- [ ] BUG-0105：新/现存HR_ADMIN、HR_SPECIALIST员工import可见，平台preview零写→commit成功，无自动IAM开户。
- [ ] BUG-0121：HR_ADMIN91对静态UI预设与SYSTEM_ADMIN audit/export、新通知template/dispatch/retry实际可达；真实API capability/scope反例保持。
- [ ] BUG-0231：三个原视口及移动视口几何无交叠/溢出，checkbox 两态、工资/错误/帮助节点可见。
- [ ] P1 四项真实正负与 downstream 断言，不将 guard 存在当关闭。
- [ ] Payroll 普通 review / 双人 reopen 分离；Contract future status、重复激活、模板审计、完整导出通过。
- [ ] Time 双向冲突、policy admission、future task、override 理由、withdraw/cancel 收尾、leave reverse 净额通过。
- [ ] Notice 自然过期、Notification unread、audit business-date、document legacy scope 通过。
- [ ] Employee change 实际审批/应用结果即时可见、持久同步、历史兼容与合法 retry 通过。

### 5.2 关联流程

- [ ] Payroll immutable snapshots、published payslips、税务/YTD 与钱整数规则保持。
- [ ] 福利同月跨版本只一次 Payroll 输入；Time 账本、余额、attendance link、月结/工资不双计。
- [ ] Workflow tasks/instances/decisions/effects/queue与Time/People owner facts一致，无假APPLIED；root终止与dependent outcome按真实持久source收尾，无用户身份仿造。
- [ ] 原HR/LINE_MANAGER/MANAGED/PAYROLL_RUN scopes、AUDITOR export拒绝与field ceilings无泄露。
- [ ] 已有catalog的新notification候选经原page snapshot激活，再原role snapshot修复；409 merge、显式撤权/自定义保留，会话刷新后原普通inbox标记已读仍可用。
- [ ] 员工创建/import/转正不自动新增 IAM 账号；管理 actor 无需默认 employee subject。
- [ ] Contract signed-download、版本历史、模板单调；Notice/Training/Recruitment/Reports 既有终态路径回归。
- [ ] BUG-0225 和全部 BUG-0216–0229 逐号验证，保持已关闭历史。

### 5.3 边界情况

- [ ] 同/新 Idempotency-Key、空结果、分页边界、非法参数、范围外/不存在对象及重复终态命令。
- [ ] 月份/期间交界、公司本地午夜、次日边界、微秒、DST、future effective/retirement date。
- [ ] 同期申请并发、approve/cancel、change/cancel、双合同激活/模板发布、role version 409 merge。
- [ ] 初案+变更同时待审、approved trip+pending change、失效 policy、提交后目标失效、FAILED→retry→APPLIED。
- [ ] 旧employee APPROVED/null、旧卡住申请、缺失/mismatched case、stale FAILED snapshot、重复同步零副作用；多节点中间决定不冒充最终Decision，无决定时actor/time=null。
- [ ] CSV 0/20/21/100/101+、读取/写流失败与并发插入/归档，完整准备后才200/一审计，不记部分成功。
- [ ] 所有case→月份mutex→Time rows顺序一致，old∪new月份排序；审批/取消交错、范围变化409整事务重试，无preview持久锁或写。
- [ ] 无/少权限角色、无 employee link actor、delegation、SOD、停用/休假审批人、explicit UI 撤权。

### 5.4 Test / Build / Lint / Typecheck

| Gate | 当前状态 | 完成后要求 |
| --- | --- | --- |
| 受影响 PHPUnit unit/feature/contract | NOT RUN | RED 原因正确，最小实现后 GREEN；已有修复不回退制造 RED。 |
| 受影响 Vitest | NOT RUN | 真实行为断言通过，不用 implementation mirror test。 |
| 当前部署 real API/DB/browser 闭环 | NOT RUN | 实际执行、同源、零失败/零未执行；独立于 mock/gate summaries。 |
| OpenAPI lint/validate/check、actions/UI audit | NOT RUN | 合同、路由、action/catalog 保持一致，无旁路或 stub。 |
| Pint / PHPStan / capability:audit / arch:test | NOT RUN | 实际运行全部通过。 |
| Typecheck / Lint / Unit | NOT RUN | 受影响前端完整检查通过。 |
| HTTP mode Build | NOT RUN | Vue/TS 编译与产物构建通过。 |
| root pnpm gate:all | NOT RUN | 仓库 22 项 fail-fast 矩阵实际运行；stored-summary 能力边界单独说明。 |
| 230编号最新disposition审核 | NOT RUN | §2.5冻结52 + 附录A178均有独立结果；真缺陷有对应关闭证据，设计项有明确原依据；NOT RUN/BLOCKED/FAIL不计关闭。 |

---

## Plan Adjustment

### Draft Self-review — 初稿阶段记录（后续已批准执行）

**Original Plan:** 初稿19 Steps，以“早期历史整体复测”概述0001–164，明确源码缺口22项加0121预设策略；通知后台有API但没有真正页面控件，0104/0105遗漏，Time case/month/row锁和合同ledger区间存在调查假设。

**New Finding:** 230编号必须逐个判据而非共享一条“历史复测”；0104仍缺实际audit入口、0105缺employee/import、0121还缺template/delivery/dispatch/retry消费者。新notification UI候选会改变inbox generic gate行为，存量catalog不会自动配置新候选。合同history没有effective_to；月份mutex是公司/月，不是员工/月；多case决定、parent outcome、EffectExecutor反向锁及People finalDecision/time会造成失败或错误闭环。

**Reason for Adjustment:** 本轮用户明确授权“研究后，自行修正计划文档”。这些问题会让初稿漏修真实缺陷，或在真实集成时失败；修订严格服务原“全部缺陷”范围，保持单owner/Contracts、单IAM、独立UI权限、原状态图/金额算法和已有原生页面。

**Added / Corrected Scope:**

- 0104既有SystemAuditPage/audit wrapper只读区域；0105原RolePageAssignmentCatalog员工import；0121既有NotificationsPage/通知API wrapper、两项编译UI资源/五对operations、两个已有POST PAGE_ACTION及官方生成物、两个对应历史action-gap项。原HR_ADMIN86对加5为91；原inbox两处仅保留同一session.canAction判断。
- Step7合同activation比较真实latest ACTIVATION snapshot，Step9同RR集合预先完整生成CSV；不增contract公共ledger字段或导出平台。
- Step10–12既有Workflow/Time Contracts、owners/adapters/fake、EffectExecutor锁序、decideMany/withdrawMany、真实outcome源约束；不加grant/route/worker/状态edge。
- Step17People-owned持久effect projection、真正finalDecision、owner同步/模型/forward migration及稳定目标失效code；不伪造决定、不引入跨域writer或容器循环。
- §2.8需求方案对应、§2.9 Impact Map、冻结52逐号定位/验证状态、附录A其余178逐号源码/真实测试/判据，以及每个行为Step同批Contracts/生成物。

**Approval Status（历史记录）：** 初稿自审时文档修订已授权，应用执行尚待批准；当时 Step 1–19、迁移、测试、业务写入和部署尚未开始。随后用户已明确批准 Coding、必要自主修订，以及全部验收后合并主分支并推送；当前状态以文件开头 Latest execution authority 和下方实际 Execution Log 为准。

### Coding 中新增调整的必需流程

实施时发现新增必要目标文件、影响范围扩大或原逻辑与调查不符，先核对根因，追加如下信息并修正对应 Step 后继续执行；无需再次请求用户确认。现有架构、权限和业务算法的边界仍需遵守：

1. **Original Plan:** 原Step、文件与预期逻辑。
2. **New Finding:** 实际代码/失败证据与具体差异。
3. **Reason for Adjustment:** 为什么在原范围内不能完成原需求，包含真实二阶影响。
4. **Added Scope:** 新增/移除的文件、Contracts、行为、数据迁移与验证。
5. **Execution Authority:** 用户已授权自主修订；记录调查证据、必要最小范围与验证后继续实施，不重复等待确认。

新增改动必须服务本次全部原编号缺陷闭环，先调查并修订计划；授权不扩大到无关功能、额外重构或权限/架构绕过。

## Execution Log

### Preparation — Implementation Plan Created

Modified:

- docs/plans/2026-12-29-full-audit-defect-remediation-implementation-plan.md（仅此新增文档）。

Changes:

- 初稿记录：将当时调查的调用链、230编号概述、22项明确源码缺口、0121策略、19 Steps与追踪规则写入。该范围与数字现已被下方Self-review修订条目替代。

Reason:

- 遵循用户 Phase 1/2：文档可审阅后暂停，确认前不 Coding。

Verification:

- 初稿当时文档静态检查记录：19 Steps必需小节、报告230唯一编号、冻结52覆盖及原HR_ADMIN86对既有注册检查；它不是本修订稿的验证结果，也不作为任何软件测试/缺陷关闭证据。
- 应用代码、报告和既有证据未在本阶段修改；软件测试/迁移/业务写入/部署均 NOT RUN。

### Self-review — Implementation Plan Revised

Modified:

- `docs/plans/2026-12-29-full-audit-defect-remediation-implementation-plan.md`（仅修改该已有未跟踪草案；Git Action仍为Add）。

Changes:

- 230个实际编号拆成互斥52+178表，每条独立源码/原触发/测试/验收与NOT RUN状态；25编号具体应用修复，补0104/0105/0121实际消费者。
- 修正通知UI/action编译与存量page/role发布顺序、普通inbox权限回归、合同snapshot幂等/全量CSV、Time锁序和真实因果收尾、People最终决定/持久生效投影。
- 补需求/方案对应、Impact Map、Plan Adjustment及每Step同批合同；19Steps仍未执行。

Reason:

- 用户本轮授权自主自检并修订计划，确保可以按实际代码执行并逐号证明完整关闭。

Verification:

- 文档静态校验：PASS（已实际执行Node只读审计，exit=0）。报告230个实际编号与52+178两表完全一致，无漏项/重复/不存在编号；冻结20新增修复加5项共25；19Steps均具备六个必需小节；HR_ADMIN91对=86既有+5明确新编译项，无未知/重复operation；396个源码/文档/测试路径存在或已在Target明确Add；Markdown106个代码围栏配对、无占位/控制字符/尾随空白。该结果只证明文档静态一致性，不证明软件门禁或缺陷关闭。
- 软件Test/Build/Lint/Typecheck、迁移、实机API/DB/browser及部署全部NOT RUN。
- 应用代码、报告及用户预存证据未修改；报告SHA-256与基线必须一致。

执行阶段每完成 Step N，追加用户要求的 `### Step N Completed`，包含 Modified、Changes、Reason、Verification，写实际结果。当前 Step 1–19 均未开始执行。

---

## Appendix A — 其余 178 个编号的独立验收矩阵

本附录与 §2.5 的冻结52表是两份互斥的完整编号表，共230行。此处162个早期编号 + 14个0216–0229 + 0230/0231两个；仅0104/0105/0121/0230/0231在对应Step有新应用修改，其余复用已落源码并真实复测。**本轮所有验证均NOT RUN，不能由表中“复用”推导已关闭。**

### A.1 源码索引与测试引用规则

- 报告定位 L 指本计划基线报告中的行；实施时保存原注册文本与后续复测记录，报告追加导致行变时以章节/bug_id同步定位。
- 下列源码索引用于说明已调查的调用方、owner、消费者；它们是只读调查范围，不是额外修改授权。已有测试路径同样只运行；新增/修改测试必须在相应Step Target内。
- 下表 B 引用均位于 `backend/tests/Feature/`，F 引用均位于 `frontend/tests/unit/`；文件名逐个核对当前真实路径。BUG0230的 `peoplePageReadGates.spec.ts`是Step3明确Add；“-”表示无该层专项，须使用该号其他真实断言，不能算PASS。
- 每行独立expected/observed/ID分别写入Step1账本；同一现有测试文件或闭环setup只能复用执行资源，不能代替本行触发。当前部署API/DB/browser证据由Step18新增执行器/spec按该号产生。
- 0097仅按既有Accepted ADR-0012与已批准Step42边界处置，0133仅按报告明确“设计确认（非缺陷）”与版本实现处置；均保留原未闭环历史和本轮真实行为证据，不新造豁免。102的原“未复现”也必须执行其标量/嵌套变量断言。
- BUG0231几何主验收还必须执行 `frontend/tests/e2e/real/form-search-conformance.spec.ts`；unit只验证结构和行为，不代替视口测量。

| 索引 | 实际源码 / 消费者（只读，修改依Step Target） |
| --- | --- |
| DASH | `backend/app/Modules/Reporting/Services/DashboardService.php`；`frontend/src/modules/reporting/pages/DashboardPage.vue` |
| REPORT | `backend/app/Modules/Reporting/Services/ReportService.php`；`backend/app/Modules/Reporting/Services/ExportService.php`；`backend/app/Modules/Reporting/Services/ExportJobRunner.php`；`frontend/src/modules/reporting/pages/ReportsPage.vue` |
| PEOPLE | `backend/app/Modules/People/Queries/AsOfEmployeeQuery.php`；`backend/app/Modules/People/Services/CreateEmployeeService.php`；`frontend/src/modules/people/employees/pages/EmployeeListPage.vue`；`frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue`；`frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue` |
| PROFILE | `backend/app/Modules/People/Services/EmployeeProfileService.php`；`backend/app/Modules/People/Services/DocumentService.php`；`frontend/src/modules/people/employees/pages/EmployeeDetailPage.vue` |
| LIFECYCLE | `backend/app/Modules/Lifecycle/Services/LifecycleService.php`；`backend/app/Modules/Lifecycle/Services/LifecycleProjectionService.php`；`backend/app/Modules/Lifecycle/Services/ChecklistService.php`；`frontend/src/modules/people/lifecycle/pages/MovementWorkspacePage.vue` |
| WORKFLOW | `backend/app/Modules/Workflow/Services/CaseService.php`；`backend/app/Modules/Workflow/Services/DecisionService.php`；`backend/app/Modules/Workflow/Services/EffectExecutor.php`；`backend/app/Modules/Workflow/Services/DelegationService.php` |
| CONTRACT | `backend/app/Modules/People/Http/Controllers/ContractLifecycleController.php`；`backend/app/Modules/People/Services/ContractLifecycleService.php`；`backend/app/Modules/Lifecycle/Services/EmploymentContractVersionLedgerService.php`；`frontend/src/modules/people/contracts/pages/ContractWorkspacePage.vue`；`frontend/src/modules/people/contracts/pages/ContractDetailPage.vue` |
| IAM | `backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php`；`backend/app/Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php`；`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`；`backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`；`backend/app/Modules/IAM/Services/RoleAuthorizationService.php`；`backend/app/Modules/IAM/Services/PageAdminService.php`；`frontend/src/stores/session.ts` |
| ORG | `backend/app/Modules/Organization/Services/PositionService.php`；`backend/app/Modules/Organization/Services/OrgUnitService.php`；`backend/app/Modules/People/Services/DepartmentMembershipService.php`；`frontend/src/modules/people/positions/pages/PositionWorkspacePage.vue`；`frontend/src/modules/people/departments/pages/DepartmentWorkspacePage.vue` |
| PAYROLL | `backend/app/Modules/Payroll/Services/ApprovalService.php`；`backend/app/Modules/Payroll/Services/ReopenService.php`；`backend/app/Modules/Payroll/Services/CompensationService.php`；`frontend/src/modules/payroll/pages/PayrollRunDetailPage.vue` |
| BENEFIT | `backend/app/Modules/Payroll/Services/BenefitService.php`；`backend/app/Modules/Payroll/Services/BenefitPayrollInputService.php`；`frontend/src/modules/platform/pages/BenefitsPage.vue` |
| TIME | `backend/app/Modules/Time/Services/PayrollFreezeGuard.php`；`backend/app/Modules/Time/Services/AttendanceOpsService.php`；`backend/app/Modules/Time/Services/AttendanceRecalculationService.php`；`backend/app/Modules/Time/Services/AttendanceCorrectionService.php`；`frontend/src/modules/time/attendance/pages/AttendanceWorkspacePage.vue` |
| LEAVE | `backend/app/Modules/Time/Services/LeaveRequestService.php`；`backend/app/Modules/Time/Services/LeaveApprovalService.php`；`backend/app/Modules/Time/Services/LeaveLedgerService.php`；`backend/app/Modules/Time/Services/LeaveBalanceService.php`；`frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue` |
| OVERTIME | `backend/app/Modules/Time/Services/OvertimeRequestService.php`；`backend/app/Modules/Time/Services/OvertimeSettlementService.php`；`frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue` |
| TRAVEL | `backend/app/Modules/Time/Services/TravelService.php`；`backend/app/Modules/Time/EffectHandlers/TravelApprovalEffectHandler.php`；`frontend/src/modules/time/travel/pages/TravelWorkspacePage.vue` |
| RECRUIT | `backend/app/Modules/Talent/Services/RecruitmentService.php`；`backend/app/Modules/Talent/Services/RequisitionOpeningService.php`；`backend/app/Modules/Talent/Services/CandidateApplicationService.php`；`frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue` |
| TRAINING | `backend/app/Modules/Talent/Services/TrainingService.php`；`backend/app/Modules/Talent/Services/TrainingLifecycleService.php`；`backend/app/Modules/Talent/Services/TrainingExamService.php`；`frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue` |
| PERFORM | `backend/app/Modules/Talent/Services/PerformanceService.php`；`backend/app/Modules/Talent/Services/PerformanceCycleService.php`；`frontend/src/modules/talent/performance/pages/PerformanceWorkspacePage.vue` |
| NOTICE | `backend/app/Modules/Engagement/Services/NoticeGovernanceService.php`；`backend/app/Modules/Engagement/Services/NoticeAccessPolicy.php`；`frontend/src/modules/reporting/pages/NoticesPage.vue` |
| NOTIFICATION | `backend/app/Modules/Platform/Http/Controllers/NotificationAdminController.php`；`backend/app/Modules/Engagement/Http/Controllers/NotificationController.php`；`frontend/src/modules/platform/pages/NotificationsPage.vue` |
| AUDIT | `backend/app/Modules/IAM/Http/Controllers/AccessReviewController.php`；`backend/app/Modules/IAM/Http/Controllers/AuthorizationAdminController.php`；`backend/app/Modules/IAM/Services/EloquentSecurityAuditReader.php`；`frontend/src/modules/platform/pages/SystemAuditPage.vue` |
| IMPORT | `backend/app/Modules/Platform/Imports/Support/ImportFileParser.php`；`backend/app/Modules/Platform/Imports/Support/ImportTemplateWriter.php`；`backend/app/Modules/People/Imports/EmployeeImportHandler.php`；`frontend/src/shared/ui/ImportWizard.vue`；`frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue` |
| UI | `frontend/src/components/UiPermissionGate.vue`；`frontend/src/components/ActionGate.vue`；`frontend/src/shared/ui/BusinessForm.vue`；`frontend/src/shared/ui/BusinessField.vue`；`frontend/src/shared/ui/FormDrawer.vue`；`frontend/src/shared/ui/pickers/EmployeePicker.vue`；`frontend/src/layouts/AppShell.vue`；`frontend/src/stores/tabs.ts` |
| SPEC | `docs/openapi/openapi.yaml`；`docs/openapi/iam.yaml`；`backend/routes/api.php`；`frontend/src/generated/api.ts`；`frontend/src/router/registry.ts`；`docs/generated/action-input.json` |
| TOOL | `scripts/audit_ui_business_permission_manifest.mjs`；`scripts/audit_action_manifest.mjs`；`scripts/audit_route_coverage.mjs`；`package.json`；`backend/phpstan.neon` |
| LOGIN | `frontend/src/views/LoginView.vue`；`backend/app/Modules/IAM/Http/Controllers/AuthController.php`；`backend/app/Modules/IAM/Http/Middleware/AuthenticateSession.php` |

### A.2 BUG-0001–0024（0013见冻结表）

| BUG | 报告定位 / 执行 Step | 代码索引与已有专项 | 本编号独立验收条件 | 本轮验证 |
| --- | --- | --- | --- | --- |
| BUG-0001 | L2883；18 | REPORT+IAM；B: `Reporting/V25ManagementScopeTest.php`；F: `ReportingWorkspace.spec.ts` | 主管已有页面/能力时报表正文与范围内目录可见；缺 UI read 有明确拒绝，组织树403不清空合法报表。 | NOT RUN |
| BUG-0002 | L2998；18 | LEAVE；B: `Time/LeavePolicyAndOnBehalfTest.php`；F: `LeaveWorkspace.spec.ts` | MANAGED读取者用原生员工选择器选择主体，余额/流水同一employment；未选时不发错误请求，范围外404且零写。 | NOT RUN |
| BUG-0003 | L3109；18 | DASH；B: `Reporting/DashboardConsistencyTest.php`；F: `dashboard.spec.ts` | 每次显式日期查询只请求一次dated dashboard，shell仅轻量计数；返回日期与界面一致。 | NOT RUN |
| BUG-0004 | L3211；18 | NOTICE；B: `Engagement/NoticeRevisionIntegrityTest.php`；F: `NoticeLifecycle.spec.ts` | 中文正文创建/历史/提交均合法UTF-8且无500；失败事务零版本/成功审计，重放不重复。 | NOT RUN |
| BUG-0005 | L3327；18 | LEAVE；B: `Time/LeaveLedgerBalanceTest.php`；F: `metricFormat.spec.ts` | 负余额显示负号，预留与账户起始日期按业务日生效；今天/未来pending/used与账本净额一致。 | NOT RUN |
| BUG-0006 | L3440；18 | UI+REPORT+NOTICE；B: `IAM/RoleUiPermissionAuthorizationApiTest.php`；F: `NotificationAuditWorkspace.spec.ts` | 原三个页面权限门组件均有效注册；只read角色不显示写控件，实际写API仍拒绝。 | NOT RUN |
| BUG-0007 | L3561；18 | LOGIN；B: `Authorization/LoginSecurityTest.php`；F: `LoginView.spec.ts` | 错误合成密码显示统一中文契约错误及request_id，不暴露Axios英文；限流/成功登录原行为保持。 | NOT RUN |
| BUG-0008 | L3581；18 | IAM；B: `Authorization/BindingValidityHttpTest.php`；F: `roleScopeEditor.spec.ts` | 绑定选择器以真实授权可授期限预填/提示；超过操作者上限字段级拒绝，伪造截止日零绑定。 | NOT RUN |
| BUG-0009 | L3601；18 | REPORT；B: `Reporting/ExportWorkerReliabilityTest.php`；F: `ReportingWorkspace.spec.ts` | 真实export命令→queue worker→COMPLETED→CSV下载；失败可诊断，无failed_jobs无序堆积，scope与字段重验。 | NOT RUN |
| BUG-0010 | L3621；18 | TIME；B: `Time/AttendanceRecalculationTest.php`；F: `attendanceRecalculationPanel.spec.ts` | 202带真实job引用，worker实际生成目标月份考勤facts；冻结/无授权零job，幂等不重复任务。 | NOT RUN |
| BUG-0011 | L3641；18 | DASH；B: `Reporting/DashboardConsistencyTest.php`；F: `dashboardSections.spec.ts` | headcount和probation分别统计，合成在编总数不被后一个metric覆盖；同谓词下钻总数相等。 | NOT RUN |
| BUG-0012 | L3661；18 | DASH+ORG；B: `Organization/PositionStaffProjectionTest.php`；F: `PositionWorkspace.spec.ts` | 归档员工从当日部门/岗位在编数排除，历史as_of仍按归档区间可回看，恢复后计数一致。 | NOT RUN |
| BUG-0014 | L3699；18 | LIFECYCLE+IAM+WORKFLOW；B: `Workflow/AssigneeEligibilityDecisionTest.php`；F: `employeeOnboardingManager.spec.ts` | 经理解析唯一且排除申请人；多账号/无合格候选稳定409，自审批拒绝，独立合格经理可完成。 | NOT RUN |
| BUG-0015 | L3719；18 | IAM+IMPORT；B: `Authorization/CsrfTest.php`、`People/IdempotencyHttpTest.php`；F: `resourceClientPath.spec.ts` | unsafe真实session缺CSRF419、缺命令key拒绝；同key重放零业务/audit/outbox增量，换payload冲突，权限在缓存返回前重验。 | NOT RUN |
| BUG-0016 | L3739；18 | SPEC+REPORT；B: `Reporting/ReportDefinitionTest.php`；F: `ReportingWorkspace.spec.ts` | export请求definition_code与后端/生成类型一致；合法提交和结构化重放都符合声明，无旧错误字段。 | NOT RUN |
| BUG-0017 | L3759；18 | IAM；B: `IAM/MePermissionsPageGrantTest.php`；F: `sessionPageGuard.spec.ts` | 官方初始化不留下不存在的角色绑定；account-only EMPLOYEE只能工作台/账号，历史链接保留，不恢复业务SELF。 | NOT RUN |
| BUG-0018 | L3779；18 | NOTICE；B: `Engagement/NoticeDraftLifecycleTest.php`；F: `NoticeLifecycle.spec.ts` | 作者display字段与真实合成actor一致；草稿计划时间不冒充实际发布时间，已发布/撤回历史可读。 | NOT RUN |
| BUG-0019 | L3799；18 | PROFILE；B: `People/EmployeeDocumentTest.php`；F: `EmployeeDetailPage.spec.ts` | 设置的员工文件链接到真实employee详情文件Tab并发合法API；scope外404，下载需既有签名，不造失效路由。 | NOT RUN |
| BUG-0020 | L3818；18 | PAYROLL+IAM；B: `Payroll/WorkflowPayrollApprovalTest.php`；F: `payrollAllowedActions.spec.ts` | 准备人/审批人职责分离同时控制allowed_actions和命令；自审批409，独立审批成功，不靠隐藏按钮代替后端。 | NOT RUN |
| BUG-0021 | L3838；18 | PAYROLL；B: `Payroll/MarkPaidEvidenceTest.php`；F: `payrollDetail.spec.ts` | PUBLISHED合法标记发放、REGISTERED合法关闭可见并执行，不能被通用readOnly禁用；非法旧状态仍拒绝。 | NOT RUN |
| BUG-0022 | L3858；18 | PAYROLL；B: `Payroll/ClosedExportReceiptTest.php`；F: `payrollDetail.spec.ts` | CLOSED银行/税务导出读取不可变已发布快照成功，不重新算钱；重复下载/receipt按原契约，历史hash不变。 | NOT RUN |
| BUG-0023 | L3878；18 | TRAINING；B: `Talent/TrainingEnrollmentLifecycleTest.php`；F: `TrainingWorkspaceTabs.spec.ts` | 员工picker布尔参数按契约序列化，成功选择明确主体并报名；无效/范围外员工拒绝且零报名。 | NOT RUN |
| BUG-0024 | L3898；18 | TRAINING+ORG；B: `Talent/TrainingAsOfTest.php`；F: `format.spec.ts` | 培训输入公司本地09:00以UTC储存、回显仍09:00；浏览器时区不同与DST边界独立验证，不擅改历史时间。 | NOT RUN |

### A.3 BUG-0025–0069（0029见冻结表）

| BUG | 报告定位 / 执行 Step | 代码索引与已有专项 | 本编号独立验收条件 | 本轮验证 |
| --- | --- | --- | --- | --- |
| BUG-0025 | L4477；18 | DASH+PEOPLE；B: `Reporting/DashboardConsistencyTest.php`；F: `dashboard.spec.ts` | 员工指标下钻保留所选as_of和指标谓词，列表total/集合与卡片一致，未来入职/归档边界分别验证。 | NOT RUN |
| BUG-0026 | L4535；18 | PEOPLE；B: `People/EmploymentHistoryLockTest.php`；F: `EmployeeDetailPage.spec.ts` | 归档能力只沿已批准People/Archive Contracts；既有冻结签名/architecture gate符合当前批准方案，无第二reader。 | NOT RUN |
| BUG-0027 | L4562；18 | PEOPLE+IAM；B: `People/MultiRoleAdminEmployeeDetailTest.php`；F: `EmployeeDetailPage.spec.ts` | 名册可见范围内员工详情200，ORG与MANAGED授权不生成非法employment.org_unit_id SQL；范围外404。 | NOT RUN |
| BUG-0028 | L4592；18 | ORG；B: `Organization/PositionApiTest.php`；F: `PositionWorkspace.spec.ts` | 新岗位响应与创建审计均含真实初始status；创建失败零岗位/成功审计，重放保留原响应。 | NOT RUN |
| BUG-0030 | L4667；18 | IAM；B: `IAM/V27UserAdminApiTest.php`；F: `systemUsersPage.spec.ts` | 用户列表第2页reset清除已提交query并回第1页；URL/请求/显示同一新投影，无旧行残留。 | NOT RUN |
| BUG-0031 | L4674；18 | TRAINING；B: `Talent/TrainingWorkspaceTest.php`；F: `TrainingWorkspaceTabs.spec.ts` | 普通首次进入培训计划仅一次相同GET；Tab/显式查询不触发重复挂载请求，失败状态可恢复。 | NOT RUN |
| BUG-0032 | L4746；18 | TOOL+UI；B: `IAM/V27PageUiPermissionApiTest.php`；F: `pageModel.spec.ts` | ui-permissions:check读取消费者清单不崩溃，正确发现missing key/action；对真实生产目录运行而非只fixture。 | NOT RUN |
| BUG-0033 | L4777；18 | NOTICE+SPEC；B: `Engagement/NoticeAudienceTest.php`；F: `NoticesAudience.spec.ts` | 公告受众实际字段required与信封一致，草稿preview成功状态按真实接口声明；strict生成客户端可解析。 | NOT RUN |
| BUG-0034 | L4855；18 | ORG+SPEC；B: `Organization/DepartmentIntegrationContractTest.php`；F: `departmentApiContract.spec.ts` | 已退役组织创建返回410/replacement且零写，契约不声称仍创建闭包；现正式部门命令成功。 | NOT RUN |
| BUG-0035 | L4861；18 | ORG+SPEC；B: `Organization/DepartmentApiTest.php`；F: `departmentApiContract.spec.ts` | 部门创建/岗位要求首次201与同key200重放都有完整结构化data，客户端不丢字段，零重复事实。 | NOT RUN |
| BUG-0036 | L4930；18 | DASH+CONTRACT；B: `People/ContractLedgerFilterTest.php`；F: `contractLedgerFilter.spec.ts` | 合同到期下钻URL的as_of用于首次真实GET，非空样本与指标窗口一致；无query保留公司今天。 | NOT RUN |
| BUG-0037 | L5121；18 | IAM+UI；B: `IAM/V27PageAdminApiTest.php`；F: `systemPagesPage.spec.ts` | 所属目录通过紧凑lazy目录picker按显示名找对象，提交合法page_code；不需用户背裸FK，空/未知项真实显示。 | NOT RUN |
| BUG-0038 | L5331；18 | PEOPLE+IAM；B: `People/FieldProfileProjectionTest.php`；F: `EmployeeDetailPage.spec.ts` | P0/P1/P2/P3员工字段遮蔽与字段ceilings逐项断言，未授权email/terms不出API/DOM，授权字段合法可读。 | NOT RUN |
| BUG-0039 | L5478；18 | CONTRACT+SPEC；B: `People/ContractVersionAppendTest.php`；F: `ContractWorkspace.spec.ts` | 真实CREATION/ACTIVATION/AMENDMENT/TERMINATION/RENEWAL都在change_type契约与生成类型，客户端合法解析。 | NOT RUN |
| BUG-0040 | L5479；18 | CONTRACT+SPEC；B: `People/EmploymentContractApiTest.php`；F: `ContractWorkspace.spec.ts` | 合同创建reason在契约可表达且落CREATION snapshot/audit；200重放与201值一致，空/超长reason按规则拒绝。 | NOT RUN |
| BUG-0041 | L5522；18 | PERFORM+SPEC；B: `Talent/PerformanceCycleTest.php`；F: `PerformanceWorkspace.spec.ts` | 绩效周期POST requestBody包含实际name/period字段，strict客户端可提交；非法区间422且零周期。 | NOT RUN |
| BUG-0042 | L5538；18 | LEAVE+SPEC；B: `Time/LeavePolicyAndOnBehalfTest.php`；F: `LeaveWorkspace.spec.ts` | on-behalf首次201与同key200均有真实schema；管理actor与明确subject分离，缺主体422零case。 | NOT RUN |
| BUG-0043 | L5539；18 | LEAVE+SPEC；B: `Time/LeaveRevokeFreezeTest.php`；F: `LeaveWorkspace.spec.ts` | revoke reason required/min/max与后端一致，空/短原因422且零账本；合法撤销真实净额反转。 | NOT RUN |
| BUG-0044 | L6229；18 | RECRUIT；B: `Talent/Step42RecruitmentScopeBoundaryTest.php`；F: `RecruitmentWorkspace.spec.ts` | COMPANY合法招聘创建不被二次ORG_UNIT误拒，窄ORG/Subtree仅范围内成功；范围外零需求/Case。 | NOT RUN |
| BUG-0045 | L6769；18 | TIME；B: `Time/AttendanceOperationsTest.php`；F: `resourceClientPath.spec.ts` | UI导出请求保留/v1前缀，真实文件text/csv/BOM/列/行数正确，不能下载SPA HTML当成功。 | NOT RUN |
| BUG-0046 | L6770；18 | TIME；B: `Time/AttendanceRecordFilterTest.php`；F: `AttendanceWorkspace.spec.ts` | 第2页reset后清投影/page/total与URL；未选业务月份无旧30行/旧punches残留，重新查询可恢复。 | NOT RUN |
| BUG-0047 | L6771；18 | LEAVE+SPEC；B: `Time/LeaveLedgerBalanceTest.php`；F: `LeaveWorkspace.spec.ts` | 管理ledger契约明确employment_id或scope=all；合法两条已存在路径source_hash一致，无默认自身管理subject。 | NOT RUN |
| BUG-0048 | L6803；18 | ORG；B: `Organization/PositionQualificationVersionTest.php`；F: `positionRequirementsPanel.spec.ts` | 只改skills的新要求版本合并未修改qualifications，当前读/冷加载保持，旧version不可变。 | NOT RUN |
| BUG-0049 | L6819；18 | IMPORT+UI；B: `Imports/ImportPlatformTest.php`；F: `importWizard.spec.ts` | INVALID预览正文和唯一drawer footer都禁commit且有说明，零请求；READY只有一个有效确认入口。 | NOT RUN |
| BUG-0050 | L6820；18 | IMPORT；B: `Imports/ImportPlatformTest.php`；F: `importWizard.spec.ts` | 官方CSV模板说明不被解析成业务行；原样模板追加1合法岗位仅1有效行，说明/空行/错误行有真实行号。 | NOT RUN |
| BUG-0051 | L6837；18 | PROFILE；B: `People/EmployeeDocumentTest.php`；F: `EmployeeDetailPage.spec.ts` | 真实PNG下载保留原文件名/扩展名与Content-Disposition/MIME，字节未损；跨employee与无签名仍拒绝。 | NOT RUN |
| BUG-0052 | L6853；18 | NOTICE+UI；B: `Engagement/NoticeReadPublicationTest.php`；F: `NoticeReadSchedule.spec.ts` | 合法接收经理有ack action即可确认，不要求公告编辑UI；一次真实回执，非接收人拒绝且零回执。 | NOT RUN |
| BUG-0053 | L6854；18 | NOTICE；B: `Engagement/NoticeLifecycleAuthorizationTest.php`；F: `NoticeDetailTabs.spec.ts` | 接收人读正文不自动请求管理history/不显示误导404；管理者独立history合法，撤回正文仍按原保护。 | NOT RUN |
| BUG-0054 | L6871；18 | TRAVEL+LIFECYCLE；B: `Time/TimeApprovalEffectTest.php`；F: `TravelWorkspace.spec.ts` | 通用Case同意触发真实time.travel.apply、trip/attendance_link同步；case APPLIED不能仅workflow.noop。 | NOT RUN |
| BUG-0055 | L6872；18 | TRAVEL；B: `Time/TravelAttendanceLinkTest.php`；F: `TravelWorkspace.spec.ts` | 台账详情发真实单笔GET并显示已持久ACTIVE link，与统计下钻一致，不能用列表null冒充不存在。 | NOT RUN |
| BUG-0056 | L6873；18 | TRAVEL；B: `Time/TravelProjectionQueueTest.php`；F: `TravelWorkspace.spec.ts` | APPROVED父trip下PENDING变更进入真实assignee队列与专用审批，处理后消失，范围外不可见。 | NOT RUN |
| BUG-0057 | L6874；18 | TRAVEL；B: `Time/TravelRequestTest.php`；F: `TravelWorkspace.spec.ts` | 新建与变更成功反馈分别准确，唯一POST和实际trip/change状态匹配，失败不显示成功。 | NOT RUN |
| BUG-0058 | L6875；18 | TRAVEL+UI；B: `Time/TravelRequestTest.php`；F: `TravelWorkspace.spec.ts` | 员工字段及combobox accessible名称显示中文员工标签，非原始Vue表达式；选中标签/ID与提交同主体。 | NOT RUN |
| BUG-0059 | L6893；18 | BENEFIT+UI；B: `Payroll/BenefitPayrollInputTest.php`；F: `BenefitsWorkspace.spec.ts` | benefits.plan/read角色不显示登记参保/缴费；分别授create/update才显示，实际API capability/scope仍决定执行。 | NOT RUN |
| BUG-0060 | L6894；18 | BENEFIT；B: `Payroll/BenefitVersionHistoryTest.php`；F: `BenefitsWorkspace.spec.ts` | 未来参保as_of前显示待生效，起点当天有效、结束后失效；日期/Payroll消费事实不被UI标签改写。 | NOT RUN |
| BUG-0061 | L6895；18 | BENEFIT；B: `Payroll/BenefitReferencePickerTest.php`；F: `BenefitsWorkspace.spec.ts` | 方案picker带employee和表单effective_date，过期版本不作为合法候选；后端对伪造无效方案拒绝零参保。 | NOT RUN |
| BUG-0062 | L6896；18 | BENEFIT+PAYROLL；B: `Payroll/BenefitReferencePickerTest.php`；F: `payrollReferencePickers.spec.ts` | 缴费可选payroll_run使用紧凑lazy picker和真实显示名，不要求裸run编号；冻结/范围外提交保持拒绝。 | NOT RUN |
| BUG-0063 | L6913；18 | REPORT；B: `Reporting/ExportScopeTest.php`；F: `ReportingWorkspace.spec.ts` | 每次真实下载后任务卡刷新download_count，1..5与DB/history一致，完成后停止轮询不冻结计数。 | NOT RUN |
| BUG-0064 | L6914；18 | REPORT；B: `Reporting/ExportScopeTest.php`；F: `reportErrorState.spec.ts` | 第6次下载解析JSON错误信封并显示已达上限，不说任务未创建；file/失效/拒绝错误分别映射。 | NOT RUN |
| BUG-0065 | L6915；18 | REPORT+SPEC；B: `Reporting/ExportScopeTest.php`；F: `ReportingWorkspace.spec.ts` | download limit实际409/EXPORT_DOWNLOAD_LIMIT_REACHED契约可表达；过期关联分支独立409/EXPORT_EXPIRED，不混两种原因，不以无效token冒充到期。 | NOT RUN |
| BUG-0066 | L6916；18 | REPORT；B: `Reporting/ExportScopeTest.php`；F: `ReportingWorkspace.spec.ts` | 刷新后主动加载既有export history，完成/排队任务可回看并保持下载次数，非所有者不能查看。 | NOT RUN |
| BUG-0067 | L6934；18 | LIFECYCLE；B: `Lifecycle/LifecycleOrgScopeTest.php`；F: `MovementWorkspace.spec.ts` | 详情is_mine以当前真实viewer推导，非发起人不得显示submit/withdraw；实际API负例不借投影误放行。 | NOT RUN |
| BUG-0068 | L6935；18 | LIFECYCLE+UI+WORKFLOW；B: `Workflow/DecisionAssignmentNegativesTest.php`；F: `MovementWorkspace.spec.ts` | 动态CASE task只授权动作，不自动授people.movement/approve UI；缺approve不显按钮，合法交集可决定。 | NOT RUN |
| BUG-0069 | L6936；18 | LIFECYCLE；B: `Lifecycle/OnboardingCaseCommandTest.php`；F: `MovementWorkspace.spec.ts` | 撤回入职释放旧draft占号，合法同工号新申请可提交；旧case/draft历史保留，重放不双provision。 | NOT RUN |

### A.4 BUG-0070–0110

| BUG | 报告定位 / 执行 Step | 代码索引与已有专项 | 本编号独立验收条件 | 本轮验证 |
| --- | --- | --- | --- | --- |
| BUG-0070 | L6937；18 | LIFECYCLE；B: `Lifecycle/LifecycleOrgScopeTest.php`；F: `MovementWorkspace.spec.ts` | WITHDRAWN/DRAFT/REJECTED的lane/tag/calendar按真实terminal分类，不仍待审批，任务/待办已经关闭。 | NOT RUN |
| BUG-0071 | L6956；18 | PAYROLL；B: `Payroll/ManagementPayslipTest.php`；F: `payrollReferencePickers.spec.ts` | 已发布工资条picker包含PUBLISHED/REGISTERED/CLOSED相应run，closed历史可选/read/export，未发布不假装历史。 | NOT RUN |
| BUG-0072 | L6957；18 | PAYROLL+SPEC；B: `Payroll/ManagementPayslipTest.php`；F: `payrollReferencePickers.spec.ts` | 工资条管理明确实际run锚点必填并在请求/契约一致，只期间未选run不发必失败GET；跨run拒绝。 | NOT RUN |
| BUG-0073 | L6958；18 | PAYROLL+IAM；B: `Payroll/ManagementPayslipTest.php`；F: `payrollDetail.spec.ts` | 成员读取payslip所属run而非payslip.id作PAYROLL_RUN锚点，ID刻意不同仍200，其他run403。 | NOT RUN |
| BUG-0074 | L6979；18 | IMPORT+RECRUIT；B: `Imports/CandidateImportHandlerTest.php`；F: `importWizard.spec.ts` | 稀疏XLSX按单元格坐标保留B2/E2等后列，preview/commit/API/DB来源一致，不越界截断。 | NOT RUN |
| BUG-0075 | L6980；18 | RECRUIT+SPEC；B: `Talent/RecruitmentClosureContractTest.php`；F: `recruitmentApplications.spec.ts` | 候选应聘GET真实存在且契约登记，申请/面试/Offer三个面板均正常；失败依赖不伪装空集合。 | NOT RUN |
| BUG-0076 | L7000；18 | CONTRACT；B: `People/ContractLedgerFilterTest.php`；F: `ContractWorkspace.spec.ts` | 空start_date员工picker采用公司当前业务日或已选as_of，不截UTC今天；填日期后使用表单日期。 | NOT RUN |
| BUG-0077 | L7001；18 | CONTRACT；B: `People/ContractVersionAppendTest.php`；F: `ContractWorkspace.spec.ts` | timeline从snapshot.after读合同号/地点/签署日，并兼容CREATION顶层，刷新与原记录一致无数据丢失。 | NOT RUN |
| BUG-0078 | L7002；18 | CONTRACT+UI；B: `IAM/RoleUiPermissionAuthorizationApiTest.php`；F: `ContractWorkspace.spec.ts` | 只有people.contract/read即使有manage也不显新建，create UI+action/cap交集合法成功，scope外拒绝。 | NOT RUN |
| BUG-0079 | L7021；18 | OVERTIME+SPEC；B: `Time/OvertimePolicyVersionTest.php`；F: `timePayrollPages.spec.ts` | 政策GET实际as_of/current/items/source/total信封与生成类型一致，current按生效日选择，旧单条schema不再误判。 | NOT RUN |
| BUG-0080 | L7037；18 | IMPORT；B: `Imports/PositionUpdateImportTest.php`；F: `importWizard.spec.ts` | 岗位update preview逐字段展示旧/新值与明确清空字段，确认操作者可核对，commit只应用批准diff。 | NOT RUN |
| BUG-0081 | L7038；18 | IMPORT+AUDIT；B: `People/EmployeeImportListTest.php`；F: `systemAuditImportResume.spec.ts` | 成功/失败import深链与冷刷新真实取详情/逐行结果，当前按钮由job状态控制；未知job404不伪装空态。 | NOT RUN |
| BUG-0082 | L7057；18 | RECRUIT+SPEC；B: `Talent/RequisitionCreateResponseTest.php`；F: `RecruitmentWorkspace.spec.ts` | 需求POST201含客户端必需title/org，UI关闭并刷新，不因parse报假失败；同key200零重复。 | NOT RUN |
| BUG-0083 | L7058；18 | RECRUIT；B: `Talent/RequisitionOwnerCloseTest.php`；F: `requisitionOwner.spec.ts` | 选择ownerEmploymentId进入请求、owning需求与case payload并回显；负责人不冒充审批人/权限锚点。 | NOT RUN |
| BUG-0084 | L7059；18 | RECRUIT；B: `Talent/RequisitionOwnerCloseTest.php`；F: `RecruitmentWorkspace.spec.ts` | PENDING_APPROVAL与已发布招聘显示不同状态，审批前发布不可执行，终态与服务器一致。 | NOT RUN |
| BUG-0085 | L7060；18 | RECRUIT；B: `Talent/RequisitionOwnerCloseTest.php`；F: `RecruitmentWorkspace.spec.ts` | 关闭需求同事务关闭/停止开放opening，published列表不再开放，关单后新应聘被原guard拒绝。 | NOT RUN |
| BUG-0086 | L7080；18 | RECRUIT+REPORT；B: `Talent/RecruitmentFunnelTest.php`；F: `ReportingWorkspace.spec.ts` | 漏斗下钻用ReportsPage真实report参数定位RECRUITMENT_FUNNEL，不误选合同定义，不擅自动执行。 | NOT RUN |
| BUG-0087 | L7081；18 | REPORT+SPEC；B: `Reporting/DashboardContractTest.php`；F: `ReportingWorkspace.spec.ts` | reporting/run真实200的rows/items/subtitle及严格类型与OpenAPI一致，空结果也完整、不靠前端兼容掩盖契约。 | NOT RUN |
| BUG-0088 | L7103；18 | LOGIN+UI；B: `Authorization/LoginSecurityTest.php`；F: `LoginView.spec.ts` | 密码显隐控件可Tab、Enter/Space，有正确role/名称，显隐保留值且零POST；短密码关联错误节点。 | NOT RUN |
| BUG-0089 | L9912；18 | CONTRACT+UI；B: `People/ContractWorkspaceTest.php`；F: `appTabs.spec.ts` | 恢复已打开合同标签保留完整query/subject；detail首次GET正确，路由key仍按approved稳定身份不按query重建。 | NOT RUN |
| BUG-0090 | L7442；18 | OVERTIME；B: `Time/TimeApprovalEffectTest.php`；F: `OvertimeTravelWorkspace.spec.ts` | 通用Case批准真实推进OT APPROVED，之后confirm/settle实际生成record/settlement，不停在SUBMITTED/noop。 | NOT RUN |
| BUG-0091 | L7126；18 | OVERTIME+SPEC；B: `Time/OvertimeRequestTest.php`；F: `OvertimeTravelWorkspace.spec.ts` | 管理显式employment查询采用合法view，零view=self422；未选主体不默认actor，自身需显式管理选择。 | NOT RUN |
| BUG-0092 | L7212；18 | PEOPLE；B: `People/AsOfQueryTest.php`；F: `EmployeeListPage.spec.ts` | 未来as_of名册到详情/时间线/子档案保持同一业务日，范围内未来入职可读，冷刷新/Tab恢复不掉日期。 | NOT RUN |
| BUG-0093 | L7484；18 | LIFECYCLE+UI；B: `Lifecycle/MovementWorkspaceTest.php`；F: `objectPickers.spec.ts` | 首次选择员工立即显示真实label、employee_no，搜索/过期响应不替换选中名称，提交ID始终正确。 | NOT RUN |
| BUG-0094 | L7488；18 | LIFECYCLE+IAM+WORKFLOW；B: `Workflow/DecisionAssignmentNegativesTest.php`；F: `MovementWorkspace.spec.ts` | 调岗/调薪实际task actor可合法决定，动态CASE投影与核心一致；非任务/范围外/自审批拒绝。 | NOT RUN |
| BUG-0095 | L1996；18 | PROFILE；B: `People/EmployeeProfileRetireTest.php`；F: `EmployeeDetailPage.spec.ts` | 四类子档案原生retire实际带CSRF且成功；手工无CSRF419，非法状态零新版本，原历史不改。 | NOT RUN |
| BUG-0096 | L7646；18 | PERFORM；B: `Lifecycle/PerformanceAppealTest.php`；F: `PerformanceWorkspace.spec.ts` | 提交申诉使用真实review/cycle ID，不能请求undefined，Case/appeal真实关联；未选对象零请求。 | NOT RUN |
| BUG-0097 | L10775；18 | IAM+TOOL；B: -；F: `step42GovernanceBoundary.spec.ts` | 按ADR-0012与已批准Step42 reference-only策略记录设计边界；flag false不宣称会阻真实域路由，管理UI明确披露，不加新kill-switch。 | NOT RUN |
| BUG-0098 | L7746；18 | ORG+UI；B: `Organization/DepartmentApiTest.php`；F: `DepartmentWorkspace.spec.ts` | 编辑上级picker首次回显真实部门显示名而非裸ID，历史/unknown诚实标记，搜索/保存保留真实关联。 | NOT RUN |
| BUG-0099 | L7897；18 | LIFECYCLE+WORKFLOW；B: `Workflow/ApprovedNotEffectiveTest.php`；F: `WorkflowEffectRetry.spec.ts` | APPROVED/FAILED明确不同，领域PROBATION不被假改；合法retry、第五次升级与failure可见，原批准Decision保留。 | NOT RUN |
| BUG-0100 | L8061；18 | PAYROLL+IAM；B: `Payroll/ManagementPayslipTest.php`；F: `managementPayslips.spec.ts` | payslip ID与run ID不相等时同run成员仍200，其他run403；父锚点由owning记录推导不信任client。 | NOT RUN |
| BUG-0101 | L8184；18 | LIFECYCLE+IAM+WORKFLOW；B: `Workflow/DelegationTest.php`；F: `WorkflowCenter.spec.ts` | 代理审批创建/撤销都有真实actor/request/reason审计；期限与scope校验、重放零审计增量，撤销后不能代理决定。 | NOT RUN |
| BUG-0102 | L1997；18 | NOTIFICATION；B: `Platform/NotificationAuditWorkspaceTest.php`；F: `NotificationAuditWorkspace.spec.ts` | dispatch标量variables真实201，嵌套对象422且零outbox/delivery；按当前报告“未复现”保留编号重新验证。 | NOT RUN |
| BUG-0103 | L8243；18 | PAYROLL+IAM；B: `Payroll/Step42PayrollConfigurationBoundaryTest.php`；F: `step42GovernanceBoundary.spec.ts` | 配置写用已存在configuration.manage/publish COMPANY，run.prepare仅动态run职责；合法配置角色成功、单run成员拒绝配置写。 | NOT RUN |
| BUG-0104 | L8263；3、18 | AUDIT+IAM；B: `IAM/AccessReviewEndpointTest.php`；F: `NotificationAuditWorkspace.spec.ts` | 既有审计页真实lazy读取access-review与auth/events，风险/事件/分页可见；缺audit UI/cap或MFA不发隐藏请求/明确拒绝。 | NOT RUN |
| BUG-0105 | L8288；3、18 | IMPORT+PEOPLE+IAM；B: `IAM/RoleUiPermissionAuthorizationApiTest.php`、`Imports/EmployeeUpdateImportTest.php`；F: `employeeImportExportActions.spec.ts` | 新/现存HR_ADMIN与HR_SPECIALIST employee/import显式grant可达，preview零写、commit owning handler成功；无自动IAM用户与scope越权。 | NOT RUN |
| BUG-0106 | L8313；18 | IMPORT+PEOPLE；B: `People/EmployeeImportListTest.php`；F: `V25ImportHistoryAndExport.spec.ts` | 生产员工import/history沿唯一平台job+owning handler；旧专用读取投影有真实结果，不请求不存在employees/{id}/imports，不造第二writer。 | NOT RUN |
| BUG-0107 | L8334；18 | CONTRACT；B: `People/ContractVersionAppendTest.php`；F: `ContractWorkspace.spec.ts` | ACTIVATION有明确中文标签并显示正确snapshot，未知新枚举诚实显示，version原事实不变。 | NOT RUN |
| BUG-0108 | L8358；18 | LIFECYCLE+IAM+WORKFLOW；B: `Workflow/SingleHrIndependentApprovalTest.php`；F: `MovementWorkspace.spec.ts` | 续签ROLE HR_ADMIN候选排除requester，独立真实审批人可完成；仅本人/停用/资格撤销时稳定409不造永久待审。 | NOT RUN |
| BUG-0109 | L8401；18 | PAYROLL；B: `Payroll/CompensationTest.php`；F: `PayrollWorkspace.spec.ts` | 薪酬版本接续关闭旧有效期，同日/未来版本无双ACTIVE重叠，后续Payroll锁输入/算薪不因伪重叠阻断。 | NOT RUN |
| BUG-0110 | L8469；18 | TRAVEL；B: `Time/TimeApprovalEffectTest.php`；F: `TravelWorkspace.spec.ts` | 通用审批使用真实time.travel.apply，case effect/行程/ACTIVE link与后续费用入口一致，拒绝路径零领域事实。 | NOT RUN |

### A.5 BUG-0111–0141

| BUG | 报告定位 / 执行 Step | 代码索引与已有专项 | 本编号独立验收条件 | 本轮验证 |
| --- | --- | --- | --- | --- |
| BUG-0111 | L8516；18 | OVERTIME；B: `Time/TimeApprovalEffectTest.php`、`Time/OvertimeApprovalAuthorizationTest.php`；F: `OvertimeTravelWorkspace.spec.ts` | 通用与专用OT审批均推进真正APPROVED→CONFIRMED→record，独立角色可达，不靠第二次跨入口补救。 | NOT RUN |
| BUG-0112 | L8540；18 | TIME；B: `Time/AttendanceCorrectionTest.php`；F: `AttendanceWorkspace.spec.ts` | 考勤更正真实handler写applied_at与目标attendance事实、audit；拒绝/重放/冻结无重复或误写。 | NOT RUN |
| BUG-0113 | L8662；18 | REPORT；B: `Reporting/ReportDefinitionTest.php`；F: `ReportingWorkspace.spec.ts` | 合法自定义报表定义创建写一次真实业务audit actor/request/action；未知投影禁止，空/失败无成功审计。 | NOT RUN |
| BUG-0114 | L8860；18 | ORG；B: `People/OrgClosureTest.php`；F: `orgMove.spec.ts` | 有重叠祖先路径的合法move去重闭包不500，祖先/后代路径完整；循环/跨scope拒绝且零闭包变动。 | NOT RUN |
| BUG-0115 | L8926；18 | BENEFIT+IAM；B: `Payroll/BenefitSelfScopeTest.php`；F: `BenefitsWorkspace.spec.ts` | 现管理接口按明确employee+真实ORG/MANAGED范围过滤，旧SELF不恢复；scope外记录不泄露，mixed角色不升级COMPANY。 | NOT RUN |
| BUG-0116 | L8994；18 | LIFECYCLE+WORKFLOW；B: `Workflow/ApprovedNotEffectiveTest.php`；F: `WorkflowEffectRetry.spec.ts` | 已批准字段级失败显示允许的稳定reason，不泄露exception/PII；五次升级、合法重试与原Decision可追溯，覆盖新目标失效code。 | NOT RUN |
| BUG-0117 | L9023；18 | LIFECYCLE；B: `Lifecycle/OnboardingCaseCommandTest.php`；F: `MovementWorkspace.spec.ts` | 原生入职详情真正加载/更新checklist，required未完成阻效、完成后生效；缺写权限与终态item拒绝。 | NOT RUN |
| BUG-0118 | L9094；18 | TRAINING；B: `Talent/TrainingLifecycleWritesTest.php`；F: `TrainingWorkspaceTabs.spec.ts` | 场次表单有真实plan lazy picker，创建带plan_id并回读，错误/范围外关联拒绝零场次。 | NOT RUN |
| BUG-0119 | L9141；18 | TRAINING；B: `Talent/TrainingLifecycleWritesTest.php`；F: `TrainingWorkspaceTabs.spec.ts` | course PATCH 支持的 title/instructor/duration_minutes/materials/status 真实写入并审计；原五字段 plan_id/code/delivery_mode/cost_cents/currency 明确422与字段原因、DB/业务审计零增量，禁止200静默忽略；不增加报告未要求的不可变字段更新。 | NOT RUN |
| BUG-0120 | L9190；18 | ORG；B: `Organization/PositionApiTest.php`；F: `PositionWorkspace.spec.ts` | 岗位code不可变则字段级拒绝，合法字段变更真实before/after，empty/no-op不造空成功审计。 | NOT RUN |
| BUG-0121 | L9237；3、18 | IAM+NOTIFICATION；B: `IAM/RoleUiPermissionAuthorizationApiTest.php`、`Platform/NotificationAuditWorkspaceTest.php`；F: `NotificationAuditWorkspace.spec.ts` | HR_ADMIN明确91对UI预设、SYSTEM_ADMIN audit/export可见；通知template/dispatch/retry真实入口有效，普通inbox标记已读不被新管理资源误挡。 | NOT RUN |
| BUG-0122 | L9332；18 | CONTRACT；B: `People/EmploymentContractApiTest.php`；F: `ContractWorkspace.spec.ts` | 原生合同创建template_id经lazy picker提交并持久，scope/有效模板校验，首次201/同key200完整回读。 | NOT RUN |
| BUG-0123 | L9356；18 | TRAINING；B: `Talent/TrainingLifecycleWritesTest.php`；F: `TrainingWorkspaceTabs.spec.ts` | 已签到后checked_out_at真实更新/审计且幂等，签退早于签到与非法报名终态拒绝零写。 | NOT RUN |
| BUG-0124 | L9438；18 | NOTICE；B: `Engagement/NoticePublicationSchedulerTest.php`；F: `NoticeReadSchedule.spec.ts` | 原生创建/详情schedule控件→future queue→真实worker发布，cancel关闭intent；字段有入口，非仅API mock。 | NOT RUN |
| BUG-0125 | L9466；18 | IMPORT；B: `Imports/ImportUpdateSafetyTest.php`；F: `systemAuditImportResume.spec.ts` | 失败行retry-failed真实控件只对可重试job可见，原key/权限执行并回读逐行结果，成功行不重复写。 | NOT RUN |
| BUG-0126 | L9490；18 | ORG+PEOPLE；B: `Organization/DepartmentPatchAndManagerTest.php`；F: `departmentMove.spec.ts` | 同日起点move/remove不生成空有效区间或CHECK500，按原明确409/合法分支处理；历史assignment与范围无误。 | NOT RUN |
| BUG-0127 | L9589；18 | PERFORM；B: `Talent/PerformanceResultSnapshotTest.php`；F: `PerformanceSnapshotWorkspace.spec.ts` | 缺主管评分发布被拒且零snapshot；完整评分合法发布，发布后不可变、无评分不固化为假0分。 | NOT RUN |
| BUG-0128 | L9691；18 | PERFORM；B: `Lifecycle/PerformanceAppealTest.php`；F: `PerformanceWorkspace.spec.ts` | 申诉Case真实effect关闭appeal并更新review终态，决定/应用分别展示，失败/重放不重复修正发布快照。 | NOT RUN |
| BUG-0129 | L10092；18 | PEOPLE+IAM；B: `People/MultiRoleAdminEmployeeDetailTest.php`；F: `EmployeeDetailPage.spec.ts` | COMPANY+ORG混合角色员工详情/时间线/归档/四类资料均正常，无org_unit_id非法SQL；真正窄scope仍拒绝。 | NOT RUN |
| BUG-0130 | L10093；18 | CONTRACT+IAM；B: `People/MultiRoleContractAuthorityTest.php`；F: `ContractWorkspace.spec.ts` | 同cap多绑定取合法范围/field交集而非覆盖丢COMPANY；创建权限失败零合同/ledger，响应与实际落库一致。 | NOT RUN |
| BUG-0131 | L10094；18 | PEOPLE；B: `People/EmploymentWriteTest.php`；F: `EmployeeDetailPage.spec.ts` | 同日archive→restore→archive复用合法历史区间不500/重复键，恢复边界与历史as_of正确。 | NOT RUN |
| BUG-0132 | L10095；18 | PEOPLE+UI；B: `People/EmployeeFieldProjectionAuthorizationTest.php`；F: `EmployeeDetailPage.spec.ts` | HR detail编辑/异动/archive/restore同时需精确UI+action/cap，read-only不显示，scope外写拒绝。 | NOT RUN |
| BUG-0133 | L10096；18 | CONTRACT；B: `People/ContractLifecycleTest.php`；F: `ContractWorkspace.spec.ts` | 同code模板创建递增version是明确非缺陷设计；高版publish归档旧版，旧case/snapshot不随模板改动。 | NOT RUN |
| BUG-0134 | L10097；18 | LIFECYCLE+IAM；B: `People/SeedDemoApproversCommandTest.php`；F: `employeeOnboardingManager.spec.ts` | 隔离demo通过官方独立approver初始化后真实四类流程可审；无候选409零case，创建employee不顺带开户。 | NOT RUN |
| BUG-0135 | L10098；18 | LEAVE；B: `Time/SeedDemoLeaveAccountsCommandTest.php`；F: `LeaveWorkspace.spec.ts` | 官方显式开户/合成demo初始化覆盖测试员工，余额为真实ledger；无账户空集合诚实显示，不隐式造账户。 | NOT RUN |
| BUG-0136 | L10099；18 | LEAVE+PAYROLL；B: `Time/TimeFactVersionTest.php`、`Payroll/PayrollInputsApiTest.php`；F: `PayrollWorkspace.spec.ts` | REVOKED leave账本净0不被旧CONSUME存在永久阻Payroll，重新合法月结/锁输入成功，真实其他blocker仍阻。 | NOT RUN |
| BUG-0137 | L10100；18 | IAM+AUDIT；B: `Platform/AuthenticatedAuditActorTest.php`；F: `platformPages.spec.ts` | authenticated请求审计actor/request_id真实非null，后台actor诚实SYSTEM，失败拒绝记录与业务audit分开。 | NOT RUN |
| BUG-0138 | L10101；18 | PAYROLL；B: `Payroll/SeedPayrollParametersCommandTest.php`；F: `PayrollWorkspace.spec.ts` | 干净隔离安装显式payroll_year/approved_by经官方参数命令生成合成法定版本后可锁输入；缺参数明示BLOCKED不假pass。 | NOT RUN |
| BUG-0139 | L10102；18 | LIFECYCLE+IAM+WORKFLOW；B: `Workflow/V27RoleAssigneeTest.php`；F: `MovementWorkspace.spec.ts` | 真实HR_ADMIN task续签/再入职的动态CASE授权可决定，缺task/自审批拒绝，最终真实effect不noop。 | NOT RUN |
| BUG-0140 | L10103；18 | PAYROLL+IAM；B: `Payroll/PayrollRunLifecycleTest.php`；F: `payrollAllowedActions.spec.ts` | CALCULATED_WITH_BLOCKERS合法cancel在allowed_actions/UI/command一致，CLOSED/PUBLISHED不可非法cancel，历史hash不变。 | NOT RUN |
| BUG-0141 | L10104；18 | TRAVEL+SPEC；B: `Time/TravelRequestFilterTest.php`；F: `TravelWorkspace.spec.ts` | 管理未传view的explicit employee按当前team语义返回真实集合，不与actor employment=0交成空；未知view422。 | NOT RUN |

### A.6 BUG-0142–0164

| BUG | 报告定位 / 执行 Step | 代码索引与已有专项 | 本编号独立验收条件 | 本轮验证 |
| --- | --- | --- | --- | --- |
| BUG-0142 | L10309；18 | CONTRACT+LIFECYCLE；B: `Lifecycle/ContractRenewalTest.php`；F: `ContractWorkspace.spec.ts` | 续签effect同contract分配唯一递增document_version不冲突，旧版本不改；失败reason可诊断，重放零重复。 | NOT RUN |
| BUG-0143 | L10327；18 | PEOPLE+IAM；B: `People/EmployeeFieldProjectionAuthorizationTest.php`、`Authorization/FeatureAccessVersusRowScopeTest.php`；F: `EmployeeDetailPage.spec.ts` | MANAGED实际anchor仅真实下属，读取本人/无关员工拒绝，scope_union不被feature-level allow放大。 | NOT RUN |
| BUG-0144 | L10344；18 | RECRUIT；B: `Talent/RecruitmentWorkspaceTest.php`；F: `RecruitmentWorkspace.spec.ts` | 重复requisition_no首次201、不同key重复409稳定code、同key200，零重复需求/case/成功audit，不返回500。 | NOT RUN |
| BUG-0145 | L10356；18 | OVERTIME+IAM；B: `Time/OvertimeApprovalAuthorizationTest.php`；F: `OvertimeTravelWorkspace.spec.ts` | 普通task assignee与合法管理override的专用审批可达，scope/理由/SOD负向拒绝，通用效果一致。 | NOT RUN |
| BUG-0146 | L10376；18 | NOTICE+IAM；B: `Engagement/NoticeAdminOverrideTest.php`；F: `NoticeOverrideApi.spec.ts` | 非assignee管理员显式有效override reason完整传核心，长理由可批、短/无理由拒绝，自审批仍拒。 | NOT RUN |
| BUG-0147 | L10588；18 | TOOL+UI；B: `IAM/V27PageUiPermissionApiTest.php`；F: `pageModel.spec.ts` | 同文件多page/key audit逐一归属，第二key漏导入/漏消费均被检出，真实ui-permissions:check绿而非只首键。 | NOT RUN |
| BUG-0148 | L10797；18 | IAM；B: `IAM/V27UserRoleBindingApiTest.php`；F: `v27UserRoleBindings.spec.ts` | role binding replace/revoke后ACTIVE恰一组，新idempotent重放零行；无真实引用角色可删、在用拒绝，history不删除。 | NOT RUN |
| BUG-0149 | L10815；18 | CONTRACT；B: `People/ContractLifecycleTest.php`；F: `ContractWorkspace.spec.ts` | 管理员future amend/terminate/activate按真实有效期合法落版本，不因today回读404/半成功；scope外仍零写。 | NOT RUN |
| BUG-0150 | L10833；18 | NOTICE+IAM；B: `Engagement/NoticePublicationSchedulerTest.php`；F: `NoticeReadSchedule.spec.ts` | IAM_MFA_ENABLED=false时合法schedule/cancel仍可达，原MFA启用拒绝规则保持；cancel/worker独立复测BUG0160。 | NOT RUN |
| BUG-0151 | L10851；18 | RECRUIT；B: `Talent/RecruitmentOrgUnitScopeTest.php`；F: `RecruitmentWorkspace.spec.ts` | RECRUITER ORG_UNIT实际组织创建/导出可用，COMPANY无需伪ORG能力；跨组织拒绝，默认模板scope验证0163。 | NOT RUN |
| BUG-0152 | L10869；18 | TRAINING；B: `Talent/TrainingManagerScopeTest.php`；F: `TrainingWorkspaceTabs.spec.ts` | 经理training report仅真实下属，合法feedback可写，非下属/非报名拒绝；不新增业务SELF。 | NOT RUN |
| BUG-0153 | L10887；18 | PERFORM；B: `Talent/PerformanceManagerScopeTest.php`；F: `PerformanceWorkspace.spec.ts` | goal/feedback只读投影按当前MANAGED真实anchor过滤，范围外不计total/返回DOM，合法写仍原权限。 | NOT RUN |
| BUG-0154 | L10905；18 | TRAVEL+IAM；B: `Time/TravelApprovalAuthorizationTest.php`；F: `TravelWorkspace.spec.ts` | COMPANY HR与MANAGED经理各合法审批，路由不硬定MANAGED；长reason/task身份完整，残余0162独立复测。 | NOT RUN |
| BUG-0155 | L10923；18 | TIME+IAM；B: `Time/TimeOrgUnitScopeTest.php`；F: `timePayrollPages.spec.ts` | TimeActorBridge的ORG_UNIT/SUBTREE保留实际anchor，attendance/leave只本scope，不能因为任意ORG grant升级COMPANY。 | NOT RUN |
| BUG-0156 | L10941；18 | PERFORM+TRAINING；B: `Talent/PerformanceWorkspaceTest.php`、`Talent/TrainingLifecycleWritesTest.php`；F: `PerformanceWorkspace.spec.ts` | 两个MySQL并发同code metric/template/plan一成一409或合法同keyreplay，无500/重复事实；不同code正常。 | NOT RUN |
| BUG-0157 | L10959；18 | PEOPLE+CONTRACT；B: `People/EmployeeExportTest.php`、`People/ContractWorkspaceTest.php`；F: `employeeImportExportActions.spec.ts` | HR_SPECIALIST窄ORG员工/lifecycle/合同导出合法范围可用，非COMPANY不被误403；实际模板scope与0163一致。 | NOT RUN |
| BUG-0158 | L10977；18 | BENEFIT；B: `Payroll/BenefitOrgUnitScopeTest.php`；F: `BenefitsWorkspace.spec.ts` | benefit.read窄ORG参保/交易200且仅本scope，不把employment.org_unit_id错列加到无列模型；范围外无泄露。 | NOT RUN |
| BUG-0159 | L10995；18 | PAYROLL；B: `Payroll/PayrollRunConcurrencyTest.php`、`Payroll/PayrollReopenApproverAuthorizationTest.php`；F: `payrollDetail.spec.ts` | 并发同期间/type仅一active run，其他409无500；reopen approver IDs必须真实且独立有权、伪ID拒绝零快照。 | NOT RUN |
| BUG-0160 | L11140；18 | NOTICE+IAM；B: `Engagement/NoticePublicationSchedulerTest.php`；F: `NoticeReadSchedule.spec.ts` | cancel证据规范比较一致，future真实Redis worker到点publish/intent EXECUTED；唯一任务不重复，取消后重排409。 | NOT RUN |
| BUG-0161 | L11165；18 | PAYROLL；B: `Payroll/PayrollRunConcurrencyTest.php`；F: `payrollDetail.spec.ts` | 真实双连接同期间/type并发创建一成一稳定409，无偶发死锁500，唯一索引/history与不同期间不冲突。 | NOT RUN |
| BUG-0162 | L11186；18 | TRAVEL+IAM；B: `Time/TravelApprovalRealTemplateMatrixTest.php`；F: `TravelWorkspace.spec.ts` | HR_ADMIN合法override可决定主管已派travel case，理由/eligibility/SOD保留，不能wildcard遮蔽BUG0202。 | NOT RUN |
| BUG-0163 | L11204；18 | IAM；B: `IAM/OrganizationTemplateScopeTest.php`；F: `roleScopeEditor.spec.ts` | 默认ORG_UNIT/SUBTREE模板scope是批准实际公司组织，不硬编码根ID1；窄自定义角色保留、正负对象都测。 | NOT RUN |
| BUG-0164 | L11222；18 | TIME+IAM+SPEC；B: `Time/AttendanceOperationsTest.php`；F: `AttendanceWorkspace.spec.ts` | attendance.export真实page action/catalog与role grant可独立授权，普通合法role下载CSV，缺grant403/零文件任务。 | NOT RUN |

### A.7 BUG-0216–0229 与新 BUG-0230/0231

| BUG | 报告定位 / 执行 Step | 代码索引与已有专项 | 本编号独立验收条件 | 本轮验证 |
| --- | --- | --- | --- | --- |
| BUG-0216 | L1632；18 | CONTRACT+SPEC；B: `People/RequirementGapsTest.php`；F: `ContractWorkspace.spec.ts` | 旧雇佣transfer契约/route状态明确410及正式替代路径，合法管理请求不再进入不存在方法，零旧路径写入。 | NOT RUN |
| BUG-0217 | L1614；18 | IAM+PAYROLL；B: `IAM/MePermissionsPageGrantTest.php`、`Payroll/ManagementPayslipTest.php`；F: `sessionUiPermission.spec.ts` | 动态PAYROLL_RUN/CASE只有具体对象权限，不污染全局capabilities或授其他run/case；真实scope负例HTTP拒绝。 | NOT RUN |
| BUG-0218 | L1650；18 | ORG；B: `Organization/PositionApiTest.php`；F: `PositionWorkspace.spec.ts` | 不存在org的岗位创建422/404且零岗位、closure/audit，合法ACTIVE有效期组织创建成功，无孤儿。 | NOT RUN |
| BUG-0219 | L1668；18 | TOOL+SPEC；B: `Console/CapabilityCoverageAuditTest.php`；F: `routeRegistry.spec.ts` | route coverage ledger包含新管理报表真实GET并同OpenAPI/action/manifest一致，旧unsupported stub不补造，官方检查无漏项。 | NOT RUN |
| BUG-0220 | L1758；18 | LEAVE+SPEC；B: `Time/LeavePolicyAndOnBehalfTest.php`；F: `LeaveWorkspace.spec.ts` | Leave汇总不使用未编译capability，契约/route/页面各用现有真实cap；合法角色summary成功，窄范围仍约束。 | NOT RUN |
| BUG-0221 | L1776；18 | TRAVEL；B: `Time/TravelReportTest.php`；F: `TravelWorkspace.spec.ts` | 统计reset清row/total/as_of/source_hash与URL，旧成功结果不挂新空条件；重新查询meta/结果完全同源。 | NOT RUN |
| BUG-0222 | L1794；18 | UI；B: `Organization/CompanyProfileApiTest.php`；F: `sharedUiPrimitives.spec.ts` | BusinessDatePicker真实modelValue双向更新，查询使用选值/reset默认，内部input与上层值一致，无自动重复请求。 | NOT RUN |
| BUG-0223 | L1812；18 | TIME+UI；B: `Time/ShiftAdminTest.php`；F: `attendanceShiftAdmin.spec.ts` | 班次drawer只一个footer/确认按钮，loading/disabled/validation同一命令，不重复提交，焦点与关闭契约保持。 | NOT RUN |
| BUG-0224 | L1249；18 | REPORT+SPEC；B: `Reporting/V25ManagementScopeTest.php`；F: `ReportingWorkspace.spec.ts` | 四管理report GET日期参数required/顺序/schema与真实请求一致，缺日期422、合法非空成功，生成客户端不漏必填。 | NOT RUN |
| BUG-0225 | L460；18 | UI；B: `People/CreateEmployeeCommandTest.php`；F: `formDialogBusinessFormActions.spec.ts` | 保留CLOSED；多字段错误与help各在所属field，非重叠/串字段/遮挡，抽屉宽度/滚动/重复错误无回退。 | NOT RUN |
| BUG-0226 | L1285；18 | PEOPLE+ORG；B: `People/CreateEmployeeCommandTest.php`；F: `employeeOnboardingManager.spec.ts` | 建档默认部门由真实compact picker解析，未初始化时明确未选而非裸ID；选择正确org/position提交并回显。 | NOT RUN |
| BUG-0227 | L1303；18 | IAM；B: `IAM/V27RoleAdminApiTest.php`；F: `systemRolesPage.spec.ts` | role list分页/过滤结果无N+1且符合现既有query budget，新增测试数据数量变大查询数稳定，自定义角色无漏。 | NOT RUN |
| BUG-0228 | L1321；18 | TOOL；B: -；F: `productionGateScript.spec.ts` | 原14处PHPStan错误在当前源码全分析不再出现，不能用focused/mock代替；类型/架构/Contracts仍严守，旧门禁不继承。 | NOT RUN |
| BUG-0229 | L1339；18 | TRAVEL；B: `Time/TravelReportTest.php`；F: `TravelWorkspace.spec.ts` | 统计错误/重置/旧inflight回复顺序处理，不显示旧error/request_id/旧meta；新的查询成功与empty/失败互不混淆。 | NOT RUN |
| BUG-0230 | L220；3、18 | IAM+CONTRACT+LIFECYCLE+ORG；B: `IAM/RoleUiPermissionAuthorizationApiTest.php`、`IAM/RolePagesTest.php`；F: `peoplePageReadGates.spec.ts` | 新/现存HR_SPECIALIST岗位/异动/合同/详情四页真实内容可见，缺read有fallback，page/UI/action/对象权限独立，写操作不自动获权。 | NOT RUN |
| BUG-0231 | L334；4、18 | PEOPLE+UI；B: `People/CreateEmployeeCommandTest.php`；F: `formDialogBusinessFormActions.spec.ts` | 1920/1440/640与移动实际drawer中长薪酬标签两态可换行、边界在field内且不遮挡基本工资；error/help/required无重叠。 | NOT RUN |

### A.8 关闭记录完整性

- 原报告当前待修/待复测状态与本轮结果分列记录；表中每个编号都必须有current-source+current-runtime+原触发断言或明确适用的静态contract/tool证据，不能把R32广度矩阵当逐号结论。
- BUG0148–159的近邻残余0150→0160、0154→0162、0151/0157→0163仍各保留独立原触发；0202的reason透传和真实task成功不能冒充0154/0162的真实范围结果。
- 通知inbox权限回归、原0225字段error/help、合同snapshot工资历史、Time取消并发/retry、People真实final Decision各分别写downstream断言，不只断HTTP状态。
- 任何新源码缺口标该原编号FAIL，附真实差异，调查并修正Plan Adjustment后继续；不从既有“源码修复”直接改报告CLOSED，不临时加新能力/SELF/状态edge完成fixture。

