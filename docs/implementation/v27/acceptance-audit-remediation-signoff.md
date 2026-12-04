# V2.7 后台验收审计整改签核

- 审计日期为 2026-12-04，代码基线为 main@daf0e711。整改来源是《[FactoryHR 全量后台验收审计记录](../../audit/2026-12-04-acceptance-audit.md)》。
- 首装验收使用隔离的 MySQL 8.4.13、Redis 7.4.12 和 Chromium，API 为 127.0.0.1:18087。使用合成账号和显式业务种子，初始有 1 个安装管理员、0 个员工和 0 个案例。
- 授权范围见 [ADR-0046](../../adr/0046-first-install-assigned-case-approval.md)。七步变更、验证和文件清单见[执行计划](../../superpowers/plans/2026-12-04-v27-acceptance-audit-remediation-implementation-plan.md)。
- 浏览器截图、脱敏响应与查询记录保存在本地工作树的 .scratch/v27accept/evidence 和 .scratch/v27accept/production-evidence。记录以请求编号关联响应、业务记录与审计。验证日志位于 .scratch/v27accept。
- 最终 HTTP 构建复验的公告 5 和案例 18 记录在 .scratch/v27accept/review-evidence/notice-late-assignment.json。普通审批人 6 登录时无审批授权，在同一会话收到待办后打开详情并完成审批。MySQL 核对 PUBLISHED、APPROVED、APPROVE 和决定请求 01M8ZW3F4RYYCHYRRYX5YBZK4F。

## 审计逐项处置

| ID | 状态 | 证据 |
| --- | --- | --- |
| S2-1 | PASS | 零员工首装后，未配置时快建员工返回 409。显式配置后原键重试返回 202。普通审批人从网站提交决定，案例 11 达到 APPROVED/APPLIED。MySQL 确认员工、人员、任职、DRAFT 合同、CONSUMED 草稿和审批审计。显式创建的 IAM 账号总数为 3，审批前后数量一致。决定请求 01M8ZQV98Z97E8RANHBVC274HE。 |
| S2-2 | PASS | 四个提交入口实测返回 409 WORKFLOW_ASSIGNEE_UNRESOLVED，并包含请求编号。失败时未创建正式人员、案例、任务、决定及招聘记录。已经保留的两份 People 草稿用原键继续处理。后续节点事务回滚由 Workflow 命令回归覆盖。 |
| S2-3 | PASS | 浏览器异动详情使用提交动作的单条中文提示。相关 API 返回原始 reason 和请求编号。撤回和决定动作单独消费错误。 |
| S2-4 | PASS | 真实招聘表单缺配置提示只显示一次，保留表单数据。配置后原键重试返回 201。 |
| S2-5 | PASS | 真实公告管理界面的提交提示包含中文说明和请求编号。配置后原键重试返回 201。 |
| S2-6 | PASS | 真实用户角色抽屉编辑 AUDITOR 后可重开两个抽屉。数据库保留代次 1–5，API 以绑定 ID 和 auth_version 区分历史行。 |
| S2-7 | PASS | 真实浏览器填写入职字段并保存案例 10，返回 201 DRAFT。MovementWorkspace 测试覆盖字段对应和嵌套服务端错误。 |
| S2-8 | PASS | 最终 HTTP 构建的列表和详情显示合成草稿姓名及中文标题。MySQL 记录相同 case_id 的加密草稿。后端回归验证跨草稿与字段授权。 |
| S2-9 | PASS | payrollDetail 单测验证真实零金额、缺失金额和不同字段独立投影。 |
| S2-10 | PASS | adminSnapshot 单测验证服务端角色、独立特权布尔值和缺失状态。 |
| S2-11 | PASS | 旧适配器单测验证有合同和合同未知两种状态。 |
| S3-1 | PASS | 页面管理父级标签沿用已加载的页面目录。治理 API、生成器和浏览器据编译目录展示名称。 |
| S3-2 | PASS | 编译目录详情页使用中文名称。PageCatalogApiTest 验证同步时匹配旧默认值并保留自定义名称。 |
| S3-3 | PASS | 角色类型和初始预置角色用途有中文显示。角色初次安装输出与治理页面核对。 |
| S3-4 | PASS | 权限管理将治理动作、来源和其他已知枚举映射成中文，动作代码仍可供有权限的配置人员定位。 |
| S3-5 | PASS | 权限预览按能力合并摘要，展开保留每个授权来源、范围、字段档位和有效期，Vitest 覆盖不同授权来源。 |
| S3-6 | PASS | 真实公告保存后切到管理视图并打开保存的草稿。全员视图保留既有可见性。 |
| S3-7 | PASS | 表单层统一显示摘要，保留输入字段旁的反馈。公告单测覆盖保存失败、保持抽屉以及提交路径。 |
| S3-8 | PASS | 员工、异动、工资批次和审批详情使用编译目录的中文页面名称和浏览器标题。 |
| S3-9 | PASS | 最终 HTTP 构建从 /not-found 和未知路径显示 404 正文。真实 Chromium 在 360px 通过键盘操作返回首页。 |
| S3-10 | PASS | 权限页的分页控件换行后，由 460px 恢复至 360px。真实 Chromium 复验四个治理页面在 360px 和 1440px 视口的整页宽度。 |
| S3-11 | PASS | 会话单测验证当前设备直接显示，其他设备默认收起，展开后保留单个撤销操作。 |
| S3-12 | PASS | 两个 HTTP 客户端用一致的状态回退区分 403、404、422、409、500 和 503，保留请求编号。已在真实浮层验证 409。 |
| S3-13 | PASS | 本批受影响动作按稳定错误 reason 映射中文。其他模块的通用后端本地化超出本次计划。 |
| S3-14 | PASS | 真实公告 3 经草稿、待审批、普通审批人决定、发布。最后 GET 请求 01M8ZSMRAZR0MESH91JTYEBBGX 同时返回 APPROVED 和 PUBLISHED，网页显示两条状态。 |
| S3-15 | PASS | 招聘聚焦测试确认以主单位填写，整数分请求精确，真实 API 重试存储零金额。 |
| S3-16 | PASS | 当前 HTTP 构建的培训、出差和福利页面在 360px 的整页 scrollWidth 均为 360px。保留现有工作区页签。 |
| S4-1 | PASS | README 安装参数来自 hrms:install 签名，隔离环境实际使用。 |
| S4-2 | PASS | 盘点当前安装流程使用安全安装命令，历史记录保留原时间点。 |
| S4-3 | PASS | 公告计划和签核按各自日期记录已执行范围与剩余事项。本次真实闭环单列。 |
| S4-4 | PASS | 09、11、12 三份文档标明历史签核范围，并引用本次审计状态。 |
| S4-5 | PASS | 旧测试数字保留为历史数据。本次契约实测 347 paths / 445 operations。测试结果见下表。 |
| S4-6 | PASS | README 记录 Vue 工作区和已提供的人才页面。 |
| S4-7 | PASS | Workflow 文档同时记录通用 onboarding.request 和管理入口 lifecycle.onboarding。 |

## 验证与限制

| 检查 | 结果 |
| --- | --- |
| 后端聚焦 PHPUnit | PASS，影响模块及契约前期聚焦 186 项 / 17,216 断言，夹具更新后 76 项 / 5,274 断言。审批审查调整后，最终聚焦 Feature/Contract 152 项 / 5,846 断言。 |
| 前端聚焦 Vitest | PASS，12 文件 / 129 项。审批审查调整后，Workflow、异动和公告 5 文件 / 38 项。 |
| 前端全量 Vitest | FAIL，最终复跑 920 通过、16 失败。未改动的 main 基线 897 通过，同一 16 项失败。 |
| OpenAPI lint、validate、generate、check | PASS，347 paths / 445 operations。Redocly 有 16 条警告。 |
| capability:audit、arch:test | PASS。分别报告 47 条缺少负测清单条目的警告和 7 条模块扫描警告。 |
| PHPStan | FAIL，5 条诊断与 main 基线一致，位于 EloquentRecruitmentFunnelDirectory 和 TravelService。 |
| Pint | FAIL，CapabilityCatalogCoverageTest 的格式问题在 main 同样复现。 |
| actions、page model、page components、route coverage、copy、single company | PASS。生成器 Node 单测 49 项通过。 |
| UI primitives、frontend modules | FAIL。UI primitives 的 15 处和 modules 的 2 处基线问题仍在。 |
| Typecheck、lint、HTTP build | PASS。HTTP 构建有既有 chunk 体积警告。 |
| 注册 Playwright | FAIL，五个真实规格 10 项通过（含登录准备）、4 项失败，干净 main 基线在同四项断言失败。日志为 .scratch/v27accept/evidence/seeded-playwright.log 和 baseline-playwright.log。 |
| 后端全量 PHPUnit | FAIL，2,290 通过、102 失败、28 错误。main 基线 2,225 通过、155 失败、30 错误。逐项按完整用例名比较，最终失败和错误均在基线出现。日志为 .scratch/v27accept/phpunit-final-review.log 和 phpunit-baseline.log。 |
| 生产发布、完整 gate:all、MySQL 并发矩阵 | NOT RUN。当前验收针对 V2.7 审计变更及独立环境。 |

合入本地 `main@cafc843c` 前，在隔离工作树复验了 200 项 PHPUnit / 7,580 断言、96 项 Vitest、HTTP 构建、Typecheck、Lint 及受影响门禁。后端应用了主线的四个增量迁移，并发布目录版本 2。普通审批人 7 登录后收到首个待办，完成案例 19 的审批，再由安装管理员发布公告 6。数据库核对决定请求 01M8ZWXAKZC61YCEZ3N6P5VQ8C。证据位于 .scratch/v27accept/merged-evidence/notice-late-assignment.json。全量结果对应前述 `daf0e711` 基线的验收分支。
