# f75f088e：10 个工作台本地 Chromium 只读观察

**范围**：本地演示部署，指定合成管理账号。正式采集于 `2026-12-09T02:52:01.656Z–02:52:37.911Z`。新启动 Chromium 158.0.8127.18、独立 context，浏览器时区显式设为 `Asia/Singapore`；涉及的业务日期以观察到的 API 投影为据。后端和 SPA 均匹配完整提交 `f75f088e43251a6ac4fbe4cf64c8c599081c5391`，`GET /v1/meta` 为 `200 / OK`，request_id `01M9CBE3RMXAQ09B230TXMDM82`。

## 局部结论

- **10/10** 目标路径在真实权限投影中为 `ACTIVE`，且实际工作台可见；权限投影 request_id `01M9CBE5EPFRX5PYAX7DWD6QA2`。
- **20/20** 视图检查（10 个默认视图、6 个只读页签或月份视图、4 个筛选）达到下表的局部断言；其中 **20/20** 个列表/看板数量比较匹配（19 个零行结果、1 个非空结果：假期类型 3 行）。考勤默认概览不是列表比较；考勤明细视图有两个独立列表比较。
- **4/4** 查询控件发送了指定只读 GET 参数，并呈现与零行响应匹配的状态。**0/4** 验证了对非空数据的筛选准确性，记为 **UNVERIFIED**，不是 4 项功能通过。
- 最终 20 个视图均未见未结束的业务 loading、error、partial 或 forbidden 标记。瞬态 loading **18/20** 可见；另外 2 个页签重用默认读取，未发起新 API。没有注入响应或制造故障，异常/降级分支 **NOT_TESTED**。
- 最终观察到 **31 次工作台业务 GET、22 个不同路径**（不计登录、会话、外壳计数器及元信息），均为真实响应 `200 / OK`；没有观察到被拦的请求或业务变更请求。HTTP/code 不是业务通过标准；“status”是响应信封另有的业务状态字段，本轮工作台响应未出现该字段，JSON 记为 `null`。

## 发现：培训计划一次进入发出三次相同查询

**FAIL（局部去重断言：单次进入、同参数应不重复查询；0/2 次满足）。** 两次独立正常进入 `/training`，没有点击刷新，默认计划视图每次都发出 **3** 次 `GET /v1/training/plans?as_of=2026-12-09`，各自有不同 request_id，均为 `200 / OK / status 未提供`，列表均为 0/0。最终一次的三个 request_id：

- `01M9CBETSQRP9RN0GKBQM5SXF6`
- `01M9CBETTSM3VJ9P68J03EVCSP`
- `01M9CBETZ0BFQHFQH7TZ9NP5AA`

部署源码通过 `git show` 核对：`frontend/src/modules/talent/training/pages/TrainingWorkspacePage.vue:78,189–210,334–339,367–416` 显示父页挂载时读计划、改变 loading，计划面板只在非 loading 分支渲染；`frontend/src/modules/talent/training/components/TrainingPlansPanel.vue:65–79,126` 显示计划面板自己也在挂载时读取。两处独立读点有源码证据；面板因 loading 分支切换而再挂载，是第三次调用的源码解释，未用组件生命周期跟踪验证。Playwright 路由只放行/阻止真实请求，不合成响应，但启用路由拦截会关闭浏览器 HTTP 缓存；普通会话性能影响 **UNVERIFIED**，不要据此给出耗时或容量结论。此发现与“最终界面和返回的计划数量一致”是两个独立断言。

## 逐视图 API/UI 断言

API 均为 GET，路径含 `/v1`；带参数者只列关注参数，完整参数和 request_id 见 [结构化证据](./live-workspaces-observed.json)。计数格式是 **API items/total → UI 真实行或卡片数**；如果显示总计，另行标出。控件示例仅观察，`可见` 不等于已执行或后端授权已验证，`{row}` 是脱敏动态 testid。

| 编号 / 页面 | 期待并观察到的只读结果 | 代表控件元数据 | 局部结果 |
| --- | --- | --- | --- |
| W01 `/attendance` 概览 | 未选员工，显示“请选择员工”；未发出员工考勤日、考勤明细或打卡请求。独立设备读取 `/v1/time/attendance/devices?page=1&page_size=100&active=true` 返回 0/0，设备页签不可见。 | `open-correction` 可见 1、禁用 0 | PASS |
| W02 `/attendance?tab=punches&month=2026-12` | `/v1/time/attendance/records` 和 `/v1/time/punches` 均为 12-01 至 12-31、页 1、每页 20、不带员工筛选。两者各 0/0 → 0 行，两个可见计数均 0，各有空态。 | `attendance-export` 可见 1、禁用 0；未点击 | PASS |
| W03 `/leave` 台账 | `/v1/time/leave/requests?scope=all&page_size=100` 为 0/0 → 0 行，显示“暂无请假数据”；未选择员工、未读取个人余额。 | `open-leave-on-behalf`、`leave-on-behalf-open` 各可见 1、禁用 1 | PASS |
| W04 `/leave?tab=types` | 重用 W03 的 `/v1/time/leave/types`（3/3，活动项 3）→ 3 行，无新 API。 | `leave-type-create` 可见 1；`leave-type-edit-{row}` 可见 3；可见控件禁用 0 | PASS |
| W05 `/overtime` 台账 | `/v1/time/overtime/requests?view=team` 为 0/0 → 0 行，台账计数 0，显示授权范围空态及规则未配置。 | `open-overtime-request` 不在 DOM；未验证授权因果 | PASS |
| W06 `/overtime?tab=policies` | 重用 W05 的 `/v1/time/overtime/policies`（0/0 → 0 行），显示规则未配置，无新 API。 | `overtime-policy-create` 可见 1、禁用 0 | PASS |
| W07 `/travel` 台账 | `/v1/travel/requests?view=team&page=1&page_size=20` 为 0/0 → 0 行，显示申请空态。 | `travel-request-open` 可见 1、禁用 0 | PASS |
| W08 `/travel?tab=policies` | `/v1/travel/policies?page=1&page_size=20` 为 0/0 → 0 行，显示差旅政策未配置。 | `travel-policy-publish` 可见 1、禁用 0 | PASS |
| W09 `/recruitment/requests` 默认 | `/v1/recruitment/requisitions?page=1&page_size=50` 为 0/0 → 0 行，显示需求空态。 | `requisition-create` 可见 1、禁用 0 | PASS |
| W10 `/recruitment/requests` 搜索 | 同路径发送 `search=zzzauditf75f088e`、页 1、每页 50；0/0 → 0 行。空态沿用“还没有招聘需求”。 | `requisition-search` 和其表单提交控件各 1 个；`requisition-create` 只观察 | PASS（请求与零结果） |
| W11 `/recruitment/candidates` 看板 | `/v1/recruitment/candidates?page=1&page_size=100` 为 0/0 → 0 张卡片，显示候选人空态。 | `candidate-import-open` 可见 1、禁用 0 | PASS |
| W12 `/recruitment/candidates` 搜索 | 同路径发送 `search=zzzauditf75f088e`、页 1、每页 100；0/0 → 0 张卡片。空态沿用“还没有候选人”。 | `candidate-search` 和其表单提交控件各 1 个；未点击导入 | PASS（请求与零结果） |
| W13 `/training` 计划 | `/v1/training/plans?as_of=2026-12-09` 的三个响应都为 0/0 → 0 行，显示计划空态。重复读另记 FAIL。 | `training-program-create`、`training-plan-create` 各可见 1、禁用 0 | PASS（数量与空态） |
| W14 `/training?tab=courses` 课程 | `/v1/training/courses?as_of=2026-12-09` 为 0/0 → 0 行，显示课程空态。 | `training-course-create` 可见 1、禁用 0 | PASS |
| W15 `/performance` 默认 | `/v1/performance/cycles?page=1&page_size=20` 为 0/0 → 0 行，显示默认空态。 | `performance-cycle-create`、`performance-bonus-mapping-open` 各可见 1、禁用 0 | PASS |
| W16 `/performance` 名称筛选 | 同路径发送 `q=zzzauditf75f088e`、页 1、每页 20；0/0 → 0 行，显示筛选专用空态。 | `performance-name-filter` 和其表单提交控件各 1 个 | PASS（请求与零结果） |
| W17 `/benefits` 方案 | `/v1/benefits/plans?page=1&page_size=100` 为 0/0 → 0 行，显示方案未配置。 | `benefit-plan-create` 可见 1、禁用 0 | PASS |
| W18 `/benefits?tab=transactions` 缴费台账 | `/v1/benefits/transactions?page=1&page_size=100` 为 0/0 → 0 行，显示台账空态。 | `benefit-transaction-create` 可见 1、禁用 0 | PASS |
| W19 `/payroll` 批次 | `/v1/payroll/runs?page=1&page_size=20` 为 0/0 → 0 行，显示默认空态。 | `payroll-run-create` 可见 1、禁用 0 | PASS |
| W20 `/payroll` 期间筛选 | 同路径发送 `period=2026-12`、页 1、每页 20；0/0 → 0 行，明确显示筛选空态及“0 批”。 | `payroll-period-filter` 和其表单提交控件各 1 个 | PASS（请求与零结果） |

伴随 GET 在 JSON 中单列。请假规则返回 3/3，组织目录返回 8/8，候选人视图的招聘需求目录返回 0/0，培训项目返回 1/1、自动选中项目的场次投影 0/0，福利方案的参保辅助投影 0/0；各自未做单独 UI 行数对账，**UNVERIFIED**，不计入 20 个列表比较。培训场次参数中的业务 ID 已脱敏；没有打开项目关联的员工详情、候选人详情或任何存量记录明细。招聘两项筛选沿用默认空文案；默认列表也为空，因此未验证在确有存量数据时该提示是否误导。

## 安全边界与清理

- 以固定提交的入口组件、只读 handler 与 mount/watch 调用链确定放行集合。真实 UI 表单登录；除正常登录/退出 POST，浏览器仅允许同源已审阅的 GET（静态资源、外壳、会话 bootstrap 和目标 API），不主动构造权限请求。不点击业务操作，不触发导出或第三方，不修改业务数据、数据库配置、代码、测试或种子。
- 仅采集允许的响应元数据、总数、状态标记及控件元数据。没有截图、trace、storage state、记录内容、登录 body 或会话凭证输出。Console 仅保留 type/source/path；本轮只有两条匿名 `GET /v1/me` 401 对应记录（登录前和退出后），未见未预期 Console error/pageerror。
- **最终运行**：正常 UI 退出 `POST /v1/auth/logout` 200（request_id `01M9CBF6PJHZC3AK2KG3M0XJ33`），回到 `/login`；用同一 context 正常访问受保护页面，bootstrap `GET /v1/me` 401（request_id `01M9CBF6WMM7PRN1B2X9PA8SME`），回到 `/login`；context 和本地 browser 均关闭。不读取登录/退出/会话凭证响应体，业务 code 不作推断。
- **前序采集的例外**：一轮护栏误拦了源码所示的正常 `GET /v1/auth/csrf`，导致后续页面和退出无法通过该会话执行。该 context/browser 已关闭，服务端退出 **UNVERIFIED**；未保留会话资料，也不通过共享会话或全局变更补清理。另一次筛选定位器超时未发出查询；该轮正常退出，最终使用 native submit 控件复测 4/4。两段脱敏记录分别在 [bootstrap 护栏](./live-workspaces-bootstrap-guard.json) 和 [筛选复测前记录](./live-workspaces-query-locator-retest.json)，不计入正式矩阵分母。

## 交接：待主代理 MCP 复核

1. 按正常 UI 单次进入 `/training` 默认计划，核对计划 GET 次数与 params；不点刷新，独立判断 MCP 环境是否同样重复。
2. 优先复核唯一非空映射：`/leave` → 假期类型页签复用已读投影、行数一致；再抽核考勤概览不代选员工，以及考勤明细两个空态。
3. 抽核 4 个实际查询发送的参数；若有现成的授权合成非空记录，可另验能排除不匹配记录。当前不建数据、不打开详情，实际筛选区分、非空分页、数据范围边界、字段一致性 **UNVERIFIED**。
4. 动作执行、角色负向、网络故障/partial、异常恢复、导出、写操作及下游业务结果 **NOT_TESTED**。共享 MCP 浏览器及既有 context 未被本观察访问，MCP 复核 **未执行**。

[最终结构化记录](./live-workspaces-observed.json) · [只读采集脚本](./live-workspaces-observe.mjs)
