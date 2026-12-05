# 菁禾 Docker 正式首装实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 交付佛山市菁禾包装科技有限公司的简体中文 Docker 正式首装包。部署人员能完成安装，按交接表开通首批实名账号，在独立培训实例切换不同角色练习，并用 SQL 和实测证据核对种子与业务结果。

**Architecture:** `hrms:install` 编排已有领域初始化命令。Organization 持有公司资料，IAM 发布编译目录及角色授权，所属模块各自写入业务参考数据。正式账号经现有 IAM 页面开通。SQL 随版本和运行镜像发行，MySQL 8.4 隔离环境验证实际种入和对账。

**Tech Stack:** Docker Compose，MySQL 8.4，Redis，MinIO，PHP 8.4，Laravel 13，OpenAPI 3.1，Vue 3，TypeScript，Pinia，Element Plus，Vitest，Playwright。

**Spec:** [菁禾 Docker 正式首装解决方案](../specs/2026-12-05-qinghe-production-bootstrap-design.md)

**基线**　2026 年 12 月 5 日，工作树 HEAD 为 `badb3652`。现有权限 SQL 已存在。方案中的公司与参考数据 SQL、首装打包与业务演练是本计划的实施交付物。早期首装计划中的 `HR_APPROVER` 提议有自己的范围。本计划依据现行 ADR-0046 为普通人事审批账号配置 `HR_ADMIN` 按当前待办授权。

## Global Constraints

- 每表一个业务写入模块。普通 `db:seed` 保持空操作。所有变更使用前向迁移，保留业务记录、历史账号关系、审计和授权历史。
- 沿用单公司、现有 IAM、角色写入路径和授权评估器。页面进入、菜单显示、界面操作、API 能力、对象范围和字段档位分别验证。所有合约变更同步 OpenAPI、生成物与对应测试。
- 员工档案和 IAM 账号独立。管理行为使用服务端登录主体。员工自助业务入口保持关闭。MFA 沿用生产实例现有选择。
- 数据库存储 UTC。业务日期使用公司时区与工作日历，IAM 有效期保持 UTC 半开区间。
- 保留审批及薪资状态机、规则与快照语义、整数金额和已发布薪资历史。生产使用获批制度、薪资规则与参数。
- 使用共享 Vue 3、Element Plus 和 V2.6 表单与选择器。稳定代码和标识保持契约值，面向使用者的文案使用简体中文。
- 仓库只存空白表、合成例子和参考数据。生产实名名单、凭据、敏感数据和密钥从受控现场配置输入。
- 按 `AGENTS.md` 执行提交前门禁和 V2.7 影响范围门禁。以当前候选版本的真实证据记录 `PASS`、`FAIL`、`NOT RUN` 或 `BLOCKED`。每个任务完成红、绿和差异审查后单独提交其明确文件。

## 文件与依赖

| 任务 | 改动位置 | 主要产出 | 依赖 |
|---|---|---|---|
| 1 公司种子 | `backend/database/seeders/production/qinghe-company.json`、Organization、安装器和安装用例 | 唯一公司与根组织，正式配置入口 | 起点 |
| 2 权限与业务基线 | IAM 预置、Payroll 生产校验、Reporting 同步入口、领域测试 | 首装数据覆盖明确，普通账号有最小必要权限 | 1 |
| 3 SQL 发行 | `backend/database/seeders/sql/`、`scripts/`、MySQL 验证脚本 | 三份实际 SQL、发行清单、MySQL 对账证据 | 1–2 |
| 4 品牌与中文 | OpenAPI、Meta/Me、前端布局与词汇、共享异常、下载出口 | 前后端一致的数据库品牌及中文文本 | 1 |
| 5 培训与账号交接 | Platform、IAM、各领域配置、`docs/runbooks/` | 多角色培训账号与正式岗位交接表 | 2、4 |
| 6 Docker 首装与续装 | `deploy/compose/`、`deploy/scripts/`、运维手册 | 发行镜像安装、错误处理、续装、恢复步骤 | 3–5 |
| 7 交付验收 | Playwright、真实 Docker 验证及交付证据 | 人事闭环、启用模块闭环、SQL/续装/恢复签收 | 6 |

---

## 任务 1　把菁禾公司资料写入正式种子

**新建**　`backend/database/seeders/production/qinghe-company.json`、`backend/app/Modules/Organization/Services/ProductionCompanySeed.php`、`backend/database/migrations/2026_12_05_000200_add_company_profile_short_name.php`。若该时间戳已有占用，使用实施时下一个空闲时间戳。

**修改**　`backend/app/Modules/Organization/Contracts/OrganizationBootstrap.php`、`backend/app/Modules/Organization/Services/OrganizationBootstrapService.php`、`backend/app/Modules/Organization/Models/CompanyProfile.php`、`backend/app/Modules/Organization/Contracts/CompanyProfileInfo.php`、`backend/app/Modules/Organization/Services/EloquentCompanyProfileReader.php`、`backend/app/Modules/IAM/Console/Commands/InstallCommand.php`。

**接口**　公司种子字段由 Organization 校验并解析。安装器沿用 `--company-code`、`--company-name`、`--country`、`--timezone`、`--currency`，为字段缺省值解析菁禾种子。建议补 `--company-short-name`、`--root-org-name`、`--root-valid-from`。显式公司覆盖必须使用成套归属字段，避免其他公司继承「菁禾总部」。后续 Logo 或工商字段另走公司设置，当前只处理已列字段。

```json
{
  "version": 1,
  "company_code": "QINGHE",
  "name": "佛山市菁禾包装科技有限公司",
  "short_name": "菁禾包装",
  "root_org_name": "菁禾总部",
  "country_code": "CN",
  "timezone": "Asia/Shanghai",
  "currency_code": "CNY"
}
```

- [ ] 在 `backend/tests/Feature/Install/InstallCommandTest.php` 增加缺省菁禾、成套覆盖、同配置重试、已有公司拒绝覆盖用例。检查 `company_profile` 一行、根节点 `QINGHE-HQ` 一行、同根的深度 0 关系一行、唯一安装管理员绑定受保护的 `SUPER_ADMIN`、无员工和业务案例。首次根组织有效期以明确输入为准，缺省使用经公司时区计算并持久记录的首装业务日期，续装沿用原值。
- [ ] 在内存 SQLite 执行 `vendor/bin/phpunit tests/Feature/Install/InstallCommandTest.php`。先确认缺省菁禾断言失败，再实现种子、前向迁移和受控初始化。已有已安装公司从现有资料维护入口更名。历史迁移占位行的替换发生在合法首装。根已存在但不匹配、多个根、缺字段或非预期初始化状态均在继续写入前给出可处理的中文错误。
- [ ] 复跑安装用例及 `tests/Feature/Organization/CompanyProfileApiTest.php`，核对管理员不变、续装不会覆盖用户修改。依据单公司 ADR 及安装 ADR 补部署资料数据源的受控变更记录。

## 任务 2　补首装参考数据及岗位权限

**修改**　`backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`、`backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`、`backend/app/Modules/IAM/Console/Commands/SeedRolePresetsCommand.php`、`backend/app/Modules/IAM/Console/Commands/InstallCommand.php`、`backend/app/Modules/Payroll/Console/SeedPayrollParametersCommand.php`、`backend/app/Modules/Payroll/Services/PayrollRunService.php`。新增 Reporting 自有 CLI `reporting:sync-system-definitions`，直接调用已有 `ReportDefinitionCatalog::syncSystemDefinitions()`。

- [ ] 增加首装预置和投影用例。断言普通 `ONBOARDING_CLERK` 的权限投影含员工档案 `read`、`create`，不含审批、导入及归档等非本职责操作。断言 `HR_ADMIN` 正确识别入职和转正当前待办，未分派、空锚点无标记、撤销、停用及到期时拒绝实际决定。保持已发布目录的合法自定义授权。
- [ ] 给各启用模块建立检查表，每行列编译页面、操作、后端能力、作用域、字段档位及模板分派。入职按上述两人闭环。薪资准备席核对 `payroll.run.prepare,COMPANY` 的批次创建和 `PAYROLL_RUN` 锁定、计算、成员分派。复核、批准、发布各用独立账号，只授本岗位步骤和所需读取。发放与关账按现有 `payroll.run.close` 配置。检查 `payroll.run/read` 与 `payroll.run.detail/read` 的界面门禁。角色与批次成员均按现有写路径建立。
- [ ] 将 `PAYROLL_APPROVER` 的基础查看操作纳入新装预置。交付岗位矩阵明确如何经现有 IAM 编辑或创建细分岗位角色，应用已编译能力；对同一批次绑定错误或缺实际能力的用户执行反例。保留原角色与已生效的配置，由管理员显式确认既有实例的补授。
- [ ] 给 `InstallCommandTest.php`、`InstallAndDemoGuardTest.php` 和 Payroll 批次用例补生产反例。生产下携带旧演示参数选项和直接运行 `payroll:seed-parameters` 均应在任何业务写入前失败。生产批次以既有获批版本解析与校验路径选规则，验证缺版本和 `DEMO-V1` 被拒。培训允许合成版本。核对 `ApprovalService` 的四人职责分离、登记发放和关账断言。
- [ ] 从现有 Workflow、Lifecycle、People、Engagement、Talent、Time 和 Reporting 入口初始化已存在的参考数据。Reporting 种子含代码目录里的系统报表。有明确消费端的字典由所属模块按已支持的键初始化，发布清单逐项写明消费端，员工类型和工作流状态这类协议枚举使用代码映射。入职任务中的账号开通按管理登录需求交接。企业加班、差旅、工作日历、合同和录用模板使用菁禾确认的数据并走所属模块。
- [ ] 执行受影响的安装、IAM 投影、工作流分派、薪资角色及批次测试。运行 `capability:audit`、`arch:test`。若仍复现 `PayrollApprovalWorkflowService.php` 查询 Payroll 模型的基线违规，在本任务用 Payroll 现有 Contracts 或新增的单一只读 Contracts 入口提供期间值，补适配器回归，保持期间解析结果及审批状态机。再跑审计和适配测试。

## 任务 3　生成、打包并实跑三份 SQL

**新建**　`backend/database/seeders/sql/qinghe_company_profile.sql`、`backend/database/seeders/sql/qinghe_reference_data.sql`、`backend/database/seeders/sql/production-seeds.manifest.json`、`scripts/generate_qinghe_seed_sql.mjs`、`scripts/audit_qinghe_seed_sql.mjs`、`scripts/tests/audit_qinghe_seed_sql.test.mjs`、`deploy/scripts/verify_qinghe_seed_sql.sh`。

**保留并引用**　`backend/database/seeders/sql/iam_ui_permissions.sql` 及 `scripts/generate_ui_business_permission_manifest.mjs`。在根 `package.json` 添加 `seed:qinghe:generate`、`seed:qinghe:check`。

| SQL 文件 | 实际执行与比对 |
|---|---|
| `iam_ui_permissions.sql` | 现有生成文件，基线 120 条。验证器为隔离连接建同名临时表，使用文件现有的列名和主键结构加载操作定义。按权限键与操作键匹配安装器发布表，另外核对正式投影的已发布版本、`source_hash` 和关联页面 |
| `qinghe_company_profile.sql` | 依据公司 JSON、显式测试生效日和任务 1 的迁移生成。用真实的 UPDATE 和 INSERT 更新空库迁移占位行，写入根组织与闭包。验证器先确认连接来自本次新建的隔离库，事务内复核安装状态及目标基线，加载后与安装器创建的独立实例对账 |
| `qinghe_reference_data.sql` | 从同版本安装后的隔离基线导出数据，使用 UTF-8 `CREATE TEMPORARY TABLE` 与 `INSERT`。按角色、能力、页面、界面操作、数据范围、字段档位、模板/节点、任务、假别、标准班次、内置报表、已支持字典和开关分组，比对每组稳定键及业务字段 |

- [ ] 编写校验器测试，逐个覆盖三份文件缺失、只有注释、非法 UTF-8、摘要不符、重复稳定键、额外权限及 SQL 导出内容漂移。实际 MySQL 验证补表不存在、引用失效、行少/行多/值不同的反例。先执行 `node --test scripts/tests/audit_qinghe_seed_sql.test.mjs` 取得红灯。
- [ ] 定义可复跑的导出协议。清单包含 `format_version`、`seed_version`、`sources` 和 `files[]`，每个文件项含相对 `path`、`sha256`、`kind`、按类别 `row_counts`。来源包含公司 JSON、权限生成目录与规范化参考投影摘要。固定测试业务时钟和模块基线，行按业务键排序，JSON 字段规范化，文件 UTF-8 LF 保存。参考 SQL 每组至少一行，确因关闭开关或未设可用字典导致为零的组要在清单注明来源和原因。管理员、密码、实名信息、生产制度和业务事实不进入 SQL 或发行清单。
- [ ] 生成并提交实际 SQL 和清单。公司 SQL 的写入主体是验证脚本创建的隔离 MySQL 数据库，真实生产仍由已有安装命令编排。临时参考表由同一 MySQL 会话加载和对账。测试角色授权按编译键逐项断言，不能仅比较文件字节、总行数或样例标签。
- [ ] 必跑 `pnpm ui-permissions:check`、`pnpm seed:qinghe:check` 和上述 Node 单测。再跑 `bash deploy/scripts/verify_qinghe_seed_sql.sh`，由脚本创建两套隔离安装目标并记录 schema、版本、SQL 摘要和各组差异。重新导出两次，摘要相同。最后在任务 6 的 PHP 镜像中核对 `/var/www/html/backend/database/seeders/sql/` 的文件和 SHA-256。任一失败阻断候选包。

## 任务 4　让品牌和操作反馈使用统一中文来源

**修改**　`backend/app/Modules/Platform/Http/Controllers/MetaController.php`、`backend/app/Modules/IAM/Http/Controllers/MeController.php`、`backend/app/Modules/Organization/Http/Controllers/CompanyProfileController.php`、`backend/app/Modules/Organization/Services/CompanyProfileWriterService.php`、`docs/openapi/openapi.yaml`、`frontend/src/api/http.ts`、`frontend/src/views/LoginView.vue`、`frontend/src/layouts/AppShell.vue`、`frontend/src/router/index.ts`、`backend/app/Shared/ErrorCode.php`、`backend/app/Shared/Exceptions/ExceptionRenderer.php`、`backend/lang/zh_CN/validation.php`、`backend/app/Modules/Platform/Imports/Http/Controllers/ImportController.php`、`backend/app/Modules/People/Http/Controllers/EmployeeController.php`、`scripts/audit_user_copy.mjs`。按扫描证据补各启用模块视图、下载和报表。

- [ ] 在 `backend/tests/Feature/MetaTest.php` 与 `CompanyProfileApiTest.php` 写缺省与改名断言。公开 `MetaData.company_name` 和 `company_short_name` 为可空显示值，只在安装完成且可读时返回。会话 `MeData.company_name` 保持原字段并增加可空的 `company_short_name`。授权公司设置增加 `short_name`。公开元数据保持默认无个人、组织和授权详情，迁移未完成时仍能返回中性品牌所需的响应。
- [ ] 通过现有 OpenAPI 生产流程重新生成客户端。前端登录前读 `/v1/meta`，登录后使用 `/v1/me`。测试桌面、移动、数据库改名后刷新和未安装回退。清除生产组件里的公司品牌字面量，报表读同一公司数据来源。Mock 场景可继续使用合成资料。
- [ ] 在隔离 HTTP 环境先测 401、403、409（含缺审批人）、422、429、500、503，核对状态、稳定错误码、字段键、请求编号与中文说明。设置生产 `APP_LOCALE=zh_CN`，实际翻译框架校验和领域原因。API 错误本地化以稳定原因和安全的参数为键，可定位字段，遇到未知原因返回中文通用提示。扩展中文静态检查覆盖动态状态的展示映射，人工核对中文、数字、符号及技术能力码在授权诊断中的合理呈现。
- [ ] 验证人用导入模板、错误文件、导出表头/中文文件名可被部署方使用。以实际导入作业覆盖上传、预览无业务写入、提交及错误行再处理。对机器格式运行旧契约回归。保留原业务枚举编码并确认「已通过/待生效」与「已通过/已生效」区别。
- [ ] 跑 `pnpm openapi:generate`，随后跑 `pnpm openapi:check`、`pnpm openapi:lint`、`pnpm openapi:validate`、`pnpm actions:check`、`pnpm copy:check`、受影响 PHP/Vitest 用例、`pnpm typecheck`、前端 lint 与 HTTP 构建。涉及共享 UI 或导航时，对照 V2.6 实施计划、UI 指南及 ADR-0041。

## 任务 5　形成多账号培训和正式人员交接

**新建**　`backend/database/seeders/training/qinghe-training.json`、`backend/app/Modules/Platform/Demo/Commands/SeedQingheTrainingCommand.php`、`backend/tests/Feature/Install/QingheTrainingSeedTest.php`、`docs/runbooks/qinghe-role-handoff.md`。

- [ ] 在训练种子测试中明确断言六个基础登录身份和四个可选薪资岗位。核对每个身份的页面、可执行动作、部门和待办。训练公司具备合成部门、岗位、真实可解析的主管任职关系及下属样本。合成身份使用 `example.test` 与清晰的训练前缀。
- [ ] 实现 `training:seed-qinghe` 作为培训环境显式入口，使用已安装的 `training.admin`，按方案定义开通 `training.iam`、`training.hr.clerk`、`training.hr.approver`、`training.manager`、`training.attendance`，启用薪资培训时按四个岗位追加账号。调用各领域接口准备组织、任职、IAM 和练习所需业务数据。生成独立密码，经一次性交付文件输出到受控路径，有效凭据不进入标准输出、数据库快照或 Git。重复调用可核对现有角色关系，避免重复实例数据和无意重置密码。
- [ ] 测试 `APP_ENV=production`、目标未被标记为培训、错库及重复命令。正式 Compose 拒绝培训入口。培训和正式采用同版镜像，使用独立 Compose 项目、网络、数据库、Redis、MinIO、域名或端口及 `APP_KEY`。
- [ ] 岗位交接表提供实名空表和合成示例。写清每个身份的登录入口、处理步骤、部门/批次、字段权限、有效期和接手人。部署管理员通过现有「用户管理 → 角色绑定 → 权限预览」开通正式账号。训练操作卡用不同账号实际跑通入职及一个主管审批。启用薪资培训时追加四人交接、发放和关账。列出业务导入顺序、预览、commit、对账和失败续办入口。

## 任务 6　发布生产镜像、续装方案和部署手册

**新建**　`deploy/compose/qinghe.production.yml`、`deploy/scripts/lib/qinghe_install_checkpoint.sh`、`docs/runbooks/qinghe-production-install.md`。**修改**　`deploy/scripts/docker_up.sh`、`deploy/scripts/lib/database_gate.sh`、`deploy/scripts/tests/docker_up_guard_test.sh`、`deploy/compose/.env.example`、`deploy/docker/php.Dockerfile`。

- [ ] 扩展脚本测试，覆盖无密钥、占位配置、错误域名/连接、文件缺失、摘要不符、已有库拒绝、迁移后失败、同库续装及错误 UUID/配置摘要拒绝。菁禾生产配置中 `COMPANY_CODE` 和 `COMPANY_NAME` 可同时省略，使 `hrms:install` 读取任务 1 种子。成套覆盖的环境变量缺项时，脚本在迁移前拒绝。已有应用容器或正在运行的 writer 时，提示停止并核验现场状态。保留现有 SQL 与 Laravel 写连接交叉验证。
- [ ] 用生产 Compose 运行固定镜像摘要，配置 HTTPS、同源应用 URL、生产 HTTP SPA、健康检查、私有对象存储和运行配置。部署包包含已构建镜像、Compose 模板、三份 SQL 及摘要。现场按镜像清单导入或拉取已批准候选版本，预检要求外部注入真密钥。挂载与压缩包中排除本机源码、开发环境配置和凭据。
- [ ] 在锁内记录项目名、MySQL UUID/库名、应用镜像摘要、种子摘要、非敏感安装参数摘要、安装管理员身份及迁移快照。为 `docker_up.sh --resume` 定义仅允许验证过的阶段恢复。迁移已完成时从安装命令继续。迁移执行中断且无法确认 DDL 和迁移记录一致时保留现场，按手册核对再续装。全程重复验证安装状态、数据库身份和停写。成功后继续依赖、应用服务和 `/v1/health/ready` 验证。
- [ ] 把秘密从命令日志中剥离。中文手册列出首装、已装库更新、续装、首登配置、模块状态、退出码、负责人、证据目录、持久卷与备份边界。覆盖 MySQL 与 MinIO 同一恢复点、受控恢复 `APP_KEY`、所需持久件和镜像配置。恢复后核对登入、加密草稿、附件、队列和计划任务。
- [ ] 跑 `bash -n deploy/scripts/docker_up.sh`、`bash deploy/scripts/tests/docker_up_guard_test.sh` 和 `docker compose` 候选配置校验。使用一次真实 MySQL 8.4 失败注入及同目标恢复。取证包括首装前后行数、卷和镜像身份，以及已有库被拒的退出状态。

## 任务 7　用最终 Docker 候选包验收

**新建**　`frontend/playwright.qinghe.config.ts`、`frontend/tests/e2e/real/qinghe-production-install.spec.ts`、`deploy/scripts/verify_qinghe_production_install.sh`、`docs/implementation/v27/qinghe-production-bootstrap-signoff.md`。

- [ ] Playwright 配置直接访问候选 Docker 实例 HTTP/HTTPS 地址。每个角色使用独立浏览器 context。在运行前检查前端构建 SHA 和后端版本，使用环境注入的一次性训练凭据。训练实例与正式候选隔离。正式候选的内测账号通过实际用户管理创建，证据采集使用合成身份。
- [ ] 对全新候选实例验证唯一菁禾公司、根组织和安装管理员，初始业务表空。复验三个 SQL、现场安装入口和三份 SQL 在候选镜像内的摘要。分别验证首装、安装后重启、续装、已有库拒绝和独立恢复。用恢复实例读取一份加密草稿及私有附件并完成一条后台任务。
- [ ] 浏览器以安装管理员开通普通经办和审批账号。经办角色能进入「员工档案 → 新建员工」并提交。无审批人时显示中文配置提示，配置后可重试。审批前无正式任职，经办人直接调决定 API 被拒；审批人只办自己的待办。完成审批后核对案例、业务生效、员工、任职、相关草稿或合同及审计，用户数量不因入职变化。补主管的真实任职链、待办分派及跨部门拒绝。
- [ ] 按启用模块名单逐条记录管理员配置、普通角色正向闭环、相邻权限反例、下游数据库事实和中文界面。薪资启用时使用同一受控合成批次，四个不同主体完成准备、复核、批准、发布，指定人员登记发放及关账。记录规则版本、金额字段边界、重复职责拒绝、批次成员范围及发布后不可修改。
- [ ] 验证中文登录品牌、列表、状态、错误及下载。记录镜像摘要、MySQL 和安装/目录版本、种子摘要、API 请求编号、关键 DB 对账及浏览器步骤。受影响的 PHP 测试、Pint、PHPStan、架构和 capability、OpenAPI、生成物、前端 typecheck/lint/unit/build 和真实 E2E 逐项列结果。候选放行由首装证据和启用模块业务证据决定。旧库 V2.7 升级按独立放行记录处理。

## 方案追踪与自检

| 方案要求 | 实施任务 | 完成判据 |
|---|---|---|
| R1 公司资料和中文显示 | 1、4、7 | 运行时取公司资料，UI 改名实测，中文提示与下载验收 |
| R2 正式首装数据和必交 SQL | 1、2、3、6、7 | **三份实际 SQL 都存在**，源版本和 SHA-256 对齐，MySQL 实跑，镜像内可读取 |
| R3 正式多账号和审批关系 | 2、5、7 | 正式角色模板及交接表，安装、经办、审批、主管独立验收 |
| R4 培训实例 | 5、7 | 至少六个基础登录，启用薪资时加四个，独立数据与真实业务演练 |
| R5 企业配置和旧库 | 2、5、7 | 真实制度走已有入口，拦截生产演示薪资，保留历史和对账 |
| R6 Docker、续装和恢复 | 3、6、7 | 固定镜像、校验目标、续装证据、整套恢复证据和中文手册 |
| R7 放行证据 | 7 | API、MySQL、浏览器与下游断言，逐模块记录可复核结果 |

2026 年 12 月 5 日编制核对。当前 `iam_ui_permissions.sql` 已存在，目录审计校验通过，共 120 条操作定义。现有安装、元数据与公司资料 API 用例用内存 SQLite 实跑，13 项、120 条断言通过。任务 3 的两个新增 SQL、候选镜像、Docker 首装、业务闭环与恢复均为 `NOT RUN`。正式签收使用任务 7 的实际证据。
