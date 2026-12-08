# 105 例执行矩阵（历史 + 本次修复证据）

本表由原 `_test_case_register.csv` 103 行生成并追加 ATT-001、SYS-009；不覆写历史 PASS/FAIL。凡涉及 24 缺陷的行，只说明实现和模块测试已验证；未在本次最终范围执行真实 browser/MySQL/worker 闭环的行保持 `NOT RUN`，不以模块测试替代真实验收。

| Case | Family | Feature | Historical | Remediation evidence | Defect | Step |
| --- | --- | --- | --- | --- | --- | --- |
| AUTH-001 | AUTH | 未登录直接访问受保护页面跳转登录 | PASS | historical result retained; not rerun in final module scope | — | — |
| AUTH-002 | AUTH | 未登录调用受保护 API 返回 401 | PASS | historical result retained; not rerun in final module scope | — | — |
| AUTH-003 | AUTH | 空账号/空密码前端校验 | PASS | historical result retained; not rerun in final module scope | — | — |
| AUTH-004 | AUTH | 错误凭据提示可读性 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0007 | 8 |
| AUTH-005 | AUTH | demo.admin 正确登录 | PASS | historical result retained; not rerun in final module scope | — | — |
| AUTH-006 | AUTH | 会话 Cookie 属性 HttpOnly+SameSite=Lax | PASS | historical result retained; not rerun in final module scope | — | — |
| AUTH-007 | AUTH | 二次确认退出登录 | PASS | historical result retained; not rerun in final module scope | — | — |
| AUTH-008 | AUTH | 退出后直接访问受保护页面 | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-001 | NAV | 管理员页面/菜单投影盘点 | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-002 | NAV | 管理员 30 条主路由页面就绪巡检 | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-003 | NAV | HR_ADMIN 22 条可见路由巡检 | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-004 | NAV | LINE_MANAGER 13 条路由巡检 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0001/BUG-0002 | 4,5 |
| NAV-005 | NAV | 薪资专员 7 条允许/拒绝路由巡检 | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-006 | NAV | 薪资审批人 7 条允许/拒绝路由巡检 | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-007 | NAV | 未知 URL 进入 not-found | PASS | historical result retained; not rerun in final module scope | — | — |
| NAV-008 | NAV | 五个无数据详情/子权限路由错误态 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-001 | PERM | 主管仅看到 2 名下属员工 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-002 | PERM | 主管访问非授权员工详情被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-003 | PERM | 主管访问非授权员工假期余额被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-004 | PERM | 主管访问工资/用户/角色/审计 API 被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-005 | PERM | 薪资审批人创建工资批次被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-006 | PERM | 无业务角色员工业务 API 全拒绝 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-007 | PERM | HR_SPECIALIST 写部门被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-008 | PERM | 主管归档公告 API 被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| PERM-009 | PERM | 主管公告页面未授权操作按钮仍可见 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0006 | 4 |
| PERM-010 | PERM | 主管报表页面因 UI 权限缺失空白 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0001 | 4,5 |
| PERM-011 | PERM | 写接口缺少 CSRF 头未返回 419 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0015 | 8,14-17,22 |
| PERM-012 | PERM | 角色撤权后旧会话下一次请求 401 | PASS | historical result retained; not rerun in final module scope | — | — |
| DASH-001 | DASH | 仪表盘指标、分区与授权提示加载 | PASS | historical result retained; not rerun in final module scope | — | — |
| DASH-002 | DASH | 指定 as_of 查询仪表盘 | PASS | historical result retained; not rerun in final module scope | — | — |
| DASH-003 | DASH | 仪表盘页面触发重复快照请求 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0003 | 7 |
| DASH-004 | DASH | headcount 投影漏掉试用期员工 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0011 | 18 |
| REP-001 | REP | 报表目录 7 个定义加载 | PASS | historical result retained; not rerun in final module scope | — | — |
| REP-002 | REP | 执行合同到期报表 | PASS | historical result retained; not rerun in final module scope | — | — |
| REP-003 | REP | 异步导出任务完成与下载 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0009 | 17 |
| REP-004 | REP | 按 OpenAPI definition_code 创建导出 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0016 | 17 |
| PEOPLE-001 | PEOPLE | 员工列表默认排除归档记录 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-002 | PEOPLE | 员工搜索无结果 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-003 | PEOPLE | 员工搜索重置恢复列表 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-004 | PEOPLE | 包含已归档查询返回归档记录 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-005 | PEOPLE | 员工归档需原因并成功 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-006 | PEOPLE | 归档员工仍计入部门/岗位在编 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0012 | 18 |
| PEOPLE-007 | PEOPLE | 有效员工入职表单提交 202 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-008 | PEOPLE | 入职审批案例指派 HR | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-009 | PEOPLE | HR 审批后生成员工及主任职 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-010 | PEOPLE | 入职生效后岗位在编增加 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-011 | PEOPLE | 新员工无直属主管导致请假 409 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0013 | 20 |
| PEOPLE-012 | PEOPLE | 岗位表单空值阻断 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-013 | PEOPLE | 岗位创建、查询、重置 | PASS | historical result retained; not rerun in final module scope | — | — |
| PEOPLE-014 | PEOPLE | 员工详情跨范围返回明确 404 | PASS | historical result retained; not rerun in final module scope | — | — |
| LEAVE-001 | LEAVE | 假期类型与规则加载 | PASS | historical result retained; not rerun in final module scope | — | — |
| LEAVE-002 | LEAVE | 缺少显式员工主体时页面发起 422/404 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0002 | 6 |
| LEAVE-003 | LEAVE | 员工选择器可列出员工 | PASS | historical result retained; not rerun in final module scope | — | — |
| LEAVE-004 | LEAVE | 选中后显示未知选项 #2 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0002 | 6 |
| LEAVE-005 | LEAVE | 请假预览由服务端计算 | PASS | historical result retained; not rerun in final module scope | — | — |
| LEAVE-006 | LEAVE | 代申请提交成功并生成案例 | PASS | historical result retained; not rerun in final module scope | — | — |
| LEAVE-007 | LEAVE | 请假案例指派给直属主管 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0014 | 21 |
| LEAVE-008 | LEAVE | 申请人自审批被阻止 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0014 | 21 |
| LEAVE-009 | LEAVE | 效果 APPLIED 且台账写入 | PASS | historical result retained; not rerun in final module scope | — | — |
| LEAVE-010 | LEAVE | 余额截止日与负余额显示一致 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0005 | 11 |
| NOTICE-001 | NOTICE | 公告空标题/空正文校验 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTICE-002 | NOTICE | 公告草稿创建 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTICE-003 | NOTICE | 公告版本历史加载 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0004 | 9 |
| NOTICE-004 | NOTICE | 中文正文提交审批 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0004 | 9 |
| NOTICE-005 | NOTICE | 安全正文提交审批 201 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTICE-006 | NOTICE | HR 公告复核任务与审批 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTICE-007 | NOTICE | 公告发布并生成 7 条通知 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTICE-008 | NOTICE | 经理阅读确认并标记通知已读 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTICE-009 | NOTICE | 公告作者与发布时间语义完整 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0018 | 10 |
| IAM-001 | IAM | 用户空表单字段校验 | PASS | historical result retained; not rerun in final module scope | — | — |
| IAM-002 | IAM | 创建临时用户 | PASS | historical result retained; not rerun in final module scope | — | — |
| IAM-003 | IAM | 角色分配默认无截止日可保存 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0008 | 12 |
| IAM-004 | IAM | 填写受限截止日后角色分配成功 | PASS | historical result retained; not rerun in final module scope | — | — |
| IAM-005 | IAM | 新用户登录并获得 HR_SPECIALIST 页面集 | PASS | historical result retained; not rerun in final module scope | — | — |
| IAM-006 | IAM | 撤角色后旧会话立即失效 | PASS | historical result retained; not rerun in final module scope | — | — |
| IAM-007 | IAM | demo.employee 角色悬空仍可登录但无页面 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0017 | 13 |
| SYS-001 | SYS | 公司设置五个页签可切换 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-002 | SYS | 公司名称空值阻断且数据库不变 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-003 | SYS | 页面/权限目录 55 节点与 204 能力 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-004 | SYS | 页面业务权限子路由可直达 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-005 | SYS | 安全审计事件列表可读 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-006 | SYS | 健康检查与版本元数据 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-007 | SYS | 未认证业务 API 401 | PASS | historical result retained; not rerun in final module scope | — | — |
| SYS-008 | SYS | 停用账号再次登录被拒 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTIF-001 | NOTIF | 管理员站内通知标记已读 | PASS | historical result retained; not rerun in final module scope | — | — |
| NOTIF-002 | NOTIF | 经理站内通知标记已读 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-001 | PAYROLL | 薪资专员仅能看到所属薪资批次 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-002 | PAYROLL | 批次详情人数/金额/对账一致 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-003 | PAYROLL | 预填人页面提交复核是否符合职责分离 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0020 | 23 |
| PAY-004 | PAYROLL | 独立复核人提交复核 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-005 | PAYROLL | 复核人页面批准是否符合职责分离 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0020 | 23 |
| PAY-006 | PAYROLL | 独立批准人批准批次 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-007 | PAYROLL | 独立发布人发布批次 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-008 | PAYROLL | 发布后标记发放/关闭按钮是否可用 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0021 | 24 |
| PAY-009 | PAYROLL | API登记发放并关闭批次 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-010 | PAYROLL | 薪资报表按期间聚合已关闭批次 | PASS | historical result retained; not rerun in final module scope | — | — |
| PAY-011 | PAYROLL | 已关闭批次银行/税务导出 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0022 | 25 |
| TAL-001 | TALENT | 创建培训年度计划 | PASS | historical result retained; not rerun in final module scope | — | — |
| TAL-002 | TALENT | 创建培训课程 | PASS | historical result retained; not rerun in final module scope | — | — |
| TAL-003 | TALENT | 创建培训场次 | PASS | historical result retained; not rerun in final module scope | — | — |
| TAL-004 | TALENT | 培训场次本地时间往返 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0024 | 27 |
| TAL-005 | TALENT | 培训报名员工目录加载 | FAIL | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0023 | 26 |
| TAL-006 | TALENT | 培训报名/完成 API（绕过前端员工目录） | PASS | historical result retained; not rerun in final module scope | — | — |
| ATT-001 | TIME | 考勤重算HTTP→worker→事实闭环 | NOT RUN | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0010 | 19 |
| SYS-009 | SYS | 设置页员工文件真实Tab及对象范围 | NOT RUN | IMPLEMENTATION VERIFIED (module); REAL ACCEPTANCE NOT RUN | BUG-0019 | 22 |
