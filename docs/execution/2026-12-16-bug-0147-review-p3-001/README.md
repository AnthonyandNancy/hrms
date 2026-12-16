# 执行任务：§29 BUG-0147 与 REVIEW-P3-001 修复

- 任务标识：`2026-12-16-bug-0147-review-p3-001`
- 开始时间：2026-12-16 08:55（Asia/Singapore）
- 源码基线：`911dfd7f`（`main`，开始时工作树干净；部署基线 `51264229`）
- 权威报告：`docs/testing/后台管理系统全量测试与缺陷审计报告.md` §29、`docs/testing/evidence/2026-12-16-51264229-live/SECTION-29.md`
- 当前状态：`VERIFIED（受影响范围）`
- 约束：直接在当前 `main` 工作树修复，不开 worktree；不修改业务算法、薪资状态机或历史事实；不删除/重建数据库卷；不泄露凭据。

## 系统中心思想核查

- 解决方案《HRMS V1.0 第一性原理重构》及 ADR：时间化关系事实（Person–Employment–Assignment）、Capability × Anchor 授权、Case–Decision–Effect 审批与生效分离、账本与关账、单一代码目录/单一 IAM/单一权限投影。
- ADR-0047：页面准入、菜单显示、前端业务权限、后端能力执行是相互独立维度；`ui_business_permissions` 与 `role_ui_permissions` 只能由 IAM 写入，前端只能读取统一投影；业务 UI 权限目录由代码编译，数据库只保存白名单选择。
- ADR-0011：公开健康面为 `/v1/health` 与 `/v1/meta`；本观察项 `/up` 是 Laravel 框架默认健康页。

## 当前缺陷

1. BUG-0147（P2，审计工具）：`ui-permissions:check` 在单文件多权限键（`EmployeeDetailPage.vue` 同时消费 `people.employee.detail` 与 `people.employee`）时，取首键页面归属比对全部键，产生 3 条 `PAGE_OWNERSHIP_MISMATCH`；同时 `UI_BUSINESS_CONSUMERS` 漏声明第二消费键，扫描器也不反向校验未声明消费键/消费文件，存在漏检。
2. REVIEW-P3-001（观察项）：`GET /up` 200 返回 Laravel 默认健康 HTML，引用 `cdn.jsdelivr.net`、`fonts.bunny.net` 外链；Compose nginx 健康检查依赖 `/up`。

## 文档索引

- [01-需求理解与范围确认.md](01-需求理解与范围确认.md)
- [02-技术研究与现状分析.md](02-技术研究与现状分析.md)
- [03-技术方案与决策记录.md](03-技术方案与决策记录.md)
- [04-实施计划与任务清单.md](04-实施计划与任务清单.md)
- [05-执行进度与变更记录.md](05-执行进度与变更记录.md)
- [06-集成验证与测试记录.md](06-集成验证与测试记录.md)
- [07-问题追踪与修复记录.md](07-问题追踪与修复记录.md)
- [08-独立审查记录.md](08-独立审查记录.md)
- [09-最终验收与交付.md](09-最终验收与交付.md)

## 下一步

1. 建立 BUG-0147 RED 单测并修复审计器与消费方声明。
2. 建立 `/up` 行为测试并改为无外链最小响应，同时核对 Compose 探针兼容性。
3. 运行节点单测、`ui-permissions:check`、前端单测/typecheck/lint、后端相关测试与门禁；真实栈复测并落证据。
4. 独立审查、更新报告与最终交付。

## 最终结果摘要

- BUG-0147：`VERIFIED`。`pnpm ui-permissions:check` exit 0（rows=124，hash 未变）；脚本单测 26/26；32 扫描文件 = 32 声明文件；跨页多键、单键错配、未声明文件/键、声明失效均有回归覆盖。
- REVIEW-P3-001：`VERIFIED（受影响范围）`。`/up` 返回 `text/plain` 3 字节 `OK\n` 或 JSON `{"status":"up"}`；无 CDN/HTML/诊断泄露；保留维护模式例外与 Compose 探针；`UpHealthProbeTest` 5/5。
- 回归：后端全量 PHPUnit 3182 tests / 79965 assertions / 1 skipped；前端全量 152 files / 1575 tests；Pint 1759 files；PHPStan 0 errors；capability/arch/OpenAPI/actions/产品审计 PASS；真实栈镜像重建 + parity + 浏览器只读 4/4 PASS。
- 未运行：完整 `pnpm gate:all`、E01–E32、452 路由逐条浏览器矩阵、并发/异常注入/生产矩阵，均 `NOT RUN`。
