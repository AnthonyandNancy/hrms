# V2.7 前端业务权限与系统管理工作台解决方案设计

- **状态：** Proposed，已按用户要求提交，待用户确认后实施
- **日期：** 2026-12-05
- **范围：** FactoryHR V2.7 前端业务权限清单、页面管理、角色授权、用户角色分配反馈
- **基线：** 当前提交 ba52aaaf；实际实现必须重新扫描代码、路由、OpenAPI、数据库索引和现有权限数据
- **关联决策：** [ADR-0042](../../adr/0042-v27-iam-resource-catalog-and-role-governance.md)、[ADR-0033](../../adr/0033-page-authorization-and-page-module-boundaries.md)、[ADR-0045](../../adr/0045-iam-catalog-publication-transaction-lock.md)、[V2.7 系统管理工作台旧计划](../plans/2026-12-04-v27-system-management-workbench-implementation-plan.md)

## 1. 结论先行

本次整改的本质不是把现有权限树重新画一遍，而是把“管理员给角色授权什么”与“接口是否允许执行什么”分成两个层次，并让两者通过同一个 IAM 投影进入前端。页面入口与页面内业务操作仍是不同授权对象，但业务操作授权会推导出它所属页面的前端入口；这种推导只解决“操作所在页面能否被看到”，不会扩大操作集合。

最终采用四个分别表达、由同一权限快照提供的数据维度：

1. **页面准入**：角色是否可以进入一个已发布的业务页面。显式勾选页面只授予这个页面的入口，不授予页面内的任何业务操作；勾选某个页面内 UI 业务操作时，会使该操作所属页面获得前端入口，但不会授予同页其他操作。有效页面集合由显式页面授权与已授予 UI 操作所属页面的并集得到，再叠加页面生命周期；页面注册中的 required_read_code 继续作为后端接口与服务能力的技术元数据，不作为前端页面入口的隐式授权条件。
2. **菜单显示**：目录和菜单是否出现在导航中。目录是展示结构，目录的选中状态由后代页面推导，不作为可执行权限写入。
3. **前端业务权限**：页面内的业务资源、Tab、内容区块和动作是否显示。权限由代码登记可用操作集合，管理员按角色逐项勾选 read、create、update、delete 或自定义动作。
4. **后端接口能力**：请求到达 /v1 后，服务端是否允许执行。现有 capability、范围、字段档位、MFA、SoD 和对象授权全部保留；本次不把这些技术授权项暴露给普通前端角色授权界面，也不让前端标记绕过服务端判断。

前端页面的业务内容显示遵循：

~~~text
页面入口可进入  ←  (role_pages ∪ UI 操作所属页面) / 已发布页面
业务内容可见    ←  ui_business_permissions 中对应 operation
请求可执行      ←  现有后端 capability、对象范围、字段档位和接口策略
~~~

如果按钮因前端业务权限而显示，但请求被现有后端授权拒绝，前端显示 Element Plus Toast，说明操作没有完成，并保留服务端 request_id。这个结果是前端显隐与后端执行分层后的可诊断结果，不通过把按钮永远隐藏来掩盖后端授权配置问题。

## 2. 问题与根因

### 2.1 页面管理树的问题不是单纯 CSS 问题

当前树节点把展开图标、复选框、标题、技术码、路径、查看能力、风险标签和范围字段放在同一行内容流中，同时允许节点内容换行。长标题一旦和 el-tree 的 expand icon 争夺宽度，就会出现标题与展开图标错位、标题换行、标签挤压和点击区域不稳定。

根因是“树节点同时承担结构、授权语义、技术诊断和编辑表单”四种职责。视觉修复必须先收敛节点内容：第一行只放结构图标、选择控件、业务名称和必要状态；技术值、风险解释和编辑器放到第二层或详情区；页面树的标题区域使用单行省略和完整值 tooltip。这样页面管理与角色授权都能使用相同的 Element Plus 树节点布局规则。

视觉目标参考 SoybeanJS 菜单管理页面的紧凑树形结构：展开/关闭图标与标题保持同一基线，节点高度稳定，长标题省略，层级通过缩进表达，选中和半选状态清晰。项目仍只使用 Element Plus，不引入 Naive UI 或第二套组件库。

### 2.2 当前模型把四种不同问题混在一起

现有实现主要以 page_actions 和 capability 为中心。它能表达“某页面关联了哪些后端 API 动作”，但不能完整表达：

- 一个创建按钮只需要 create；
- 一个编辑 Tab 只需要显示/隐藏；
- 一个内容区块只需要 read；
- 一个审批动作需要 approve；
- 一个发布动作需要 publish；
- 一个导入面板需要 import，导出面板需要 export；
- 同一个页面存在多个互相独立的业务操作，授予其中一个不能顺带授予其余操作。

当前角色授权树又把页面、动作、查看 capability、范围和字段档位放在一起，导致管理员看到的是内部实现，而不是“这个角色在页面上能看到哪些业务内容”。

### 2.3 页面查看、资源 read 与后端 read capability 被重复表达

“页面入口可以打开”与“页面内部的某个业务资源或 Tab 可以显示”是不同语义。后端 required_read_code 又是接口与数据访问的技术约束。把三者都叫“查看权限”，会产生重复勾选和错误的继承关系：

- 页面勾选不应自动勾选页面所有 CRUD；
- people.employee + read 可以控制员工资源区块是否出现，同时因为它属于 hr-employees 页面而使该页面进入有效页面集合；它不等于页面显式入口授权，也不等于该页面的其他操作；
- 后端 capability 仍由服务端保护，不应作为前端业务权限树的技术叶子；
- 页面管理中的“查看权限”重复项应移除，不能继续让管理员在两个入口配置同一件事。

### 2.4 用户角色分配失败的已确认缺口与待验证根因

当前用户角色抽屉的替换请求没有显式发送 acknowledge_sod_risk。OpenAPI 和服务端都允许该字段缺省并按 false 处理，因此这个缺口可以解释“请求触发 SoD 风险时没有进入确认流程”，但不能单独证明所有“表单完整仍失败”的请求都由它造成。服务端会把角色停用、范围缺失、日期区间、版本冲突、最后一个 SUPER_ADMIN 保护和 SoD 风险都映射为验证或冲突响应，而前端目前主要把结果留在抽屉内部，管理员容易错过真正的 reason 和 fields。

因此本次方案把根因处理拆成两层：先以真实 HTTP 请求、OpenAPI、控制器验证规则和服务端 reason/fields 建立失败分类，再修复已确认的请求字段、SoD 二次确认、Toast 反馈、错误文案和重复提交保护。不能只把英文错误替换成中文，也不能在没有重现证据时把某一个校验路径写成唯一根因。

## 3. 第一性原理

### 3.1 权限回答的是“谁在什么界面看到什么业务内容”

前端业务权限的原子问题是一个布尔判断：

~~~text
UI 可见 = 当前用户的有效角色集合
       ∩ 代码登记的 permission_key
       ∩ 代码登记的 operation_key
       ∩ 当前页面上下文
~~~

它不需要知道 API URL、数据库表、对象范围或字段档位。相同的 create 语义可以映射到多个实现细节，但它的 UI 授权键应保持稳定。

后端接口执行是另一个判断：

~~~text
API 可执行 = 已认证会话
          ∩ /v1 capability 守卫
          ∩ MFA / step-up 要求
          ∩ 对象范围
          ∩ 字段档位
          ∩ SoD / 业务策略
~~~

两条判断都必须存在。前端权限不能代替后端能力，后端拒绝也不能反过来修改角色的前端显隐状态。

### 3.2 默认不继承，只有页面入口可以由操作所属页面推导

授权系统最容易产生风险的地方是隐式继承。为了让管理员的每次勾选都可预测，采用以下规则：

- 目录不产生授权；目录节点只显示后代页面的全选、半选或未选状态。
- 页面只产生页面入口授权；页面不产生任何 read/create/update/delete 或自定义动作。
- 业务操作只产生自身操作授权；操作不产生同页面其他操作。
- 勾选业务操作会把该操作所属页面加入有效页面集合，因此该角色可以进入对应菜单/页面；这是一条只向上推导页面入口的显示链路，不是把页面节点或同页面其他操作写入角色授权。祖先目录仍不成为独立授权记录，同级页面和详情页不会被补齐。
- read 只在代码登记的资源、Tab 或区块上有意义。它不再作为页面入口的重复 capability 选项。
- 同一权限项没有登记的操作不能由管理员临时创建；管理员只能从代码发布的操作集合中选择。

### 3.3 代码定义可执行边界，数据库只保存选择结果

管理员需要灵活配置角色，但不能用数据库创造一个前端从未实现过的操作，也不能让数据库指定任意组件、脚本、路由或 API。因此：

- 开发代码登记页面归属、权限项、可用操作、中文名称、职责说明和排序。
- 生成器检查页面存在、权限键唯一、操作键唯一、每个权限项有职责说明、每个权限项有页面归属。
- 数据库只保存已编译白名单中的发布行和角色选择关系。
- 运行时只从统一 PermissionProjection 读取有效 UI 权限；客户端不能把本地标记当作授权真相。

## 4. 范围与边界

### 4.1 覆盖范围

全前端业务页面都必须纳入盘点。覆盖对象包括：

- 页面内的业务按钮：新增、编辑、删除/归档、恢复、提交、撤回、审批、驳回、发布、作废、分配、导入、导出、下载、复制、批量处理等；
- 业务 Tab：薪资明细、审批历史、合同、附件、时间线、授权明细等业务区域；
- 业务内容区块：统计卡片、敏感字段区、审批操作区、导入预览区、导出选项区、发布信息区等；
- 业务资源的 CRUD：read、create、update、delete，只有代码登记了某个操作时，管理员才可以配置该操作；
- 领域动作：approve、reject、publish、archive、restore、assign、import、export 等自定义操作；
- 页面入口和导航中与业务页面对应的 role_pages 选择关系。

### 4.2 不纳入前端业务权限清单的通用控件

以下控件不会被拆成角色授权项，避免权限目录膨胀和授权噪声：

- 搜索、筛选、分页、刷新、关闭、取消、重置；
- 普通展开/折叠、排序、列宽、布局切换、主题切换；
- 通用弹层关闭和表单放弃；
- 纯导航回退、面包屑、帮助提示和无业务后果的复制技术编号。

这些控件仍需要无障碍和错误反馈，但不进入业务授权树。

### 4.3 后端边界

本方案不会：

- 删除、注释或放松任何 /v1 capability 守卫；
- 把 API 权限下沉到浏览器或接受客户端提交的 capability 标记；
- 新建第二套 IAM、第二个权限评估器、第二条角色写入路径或第二个页面目录；
- 改动 payroll、workflow、审批状态机、金额处理、员工与账号关系或业务数据算法；
- 把范围与字段档位从后端移除。它们继续由服务端用于接口执行和字段投影，只是不在本次前端角色授权界面中呈现。

## 5. 目标权限模型

### 5.1 权限项与操作

每个前端业务权限项由一个稳定的 permission_key 表示，操作由 operation_key 表示。权限项只能归属一个页面，跨页面复用时分别登记页面级权限项，避免给一个页面的角色授权意外打开另一个页面。

建议的代码类型如下：

~~~ts
export type UiBusinessPermissionKind = 'RESOURCE' | 'TAB' | 'SECTION'

export type UiBusinessOperationDefinition = {
  key: string
  label: string
}

export type UiBusinessPermissionDefinition = {
  key: string
  pageCode: string
  kind: UiBusinessPermissionKind
  label: string
  responsibility: string
  sortOrder: number
  operations: UiBusinessOperationDefinition[]
}
~~~

示例：

~~~ts
{
  key: 'people.employee',
  pageCode: 'hr-employees',
  kind: 'RESOURCE',
  label: '员工信息',
  responsibility: '控制员工列表和员工详情中的业务内容与操作按钮显示。',
  sortOrder: 10,
  operations: [
    { key: 'read', label: '查看' },
    { key: 'create', label: '新增' },
    { key: 'update', label: '编辑' },
    { key: 'delete', label: '删除' },
    { key: 'archive', label: '归档' },
    { key: 'restore', label: '恢复' },
    { key: 'import', label: '导入' },
    { key: 'export', label: '导出' },
  ],
}
~~~

页面组件中的创建按钮只声明自己需要的业务权限：

~~~vue
<UiPermissionGate permission-key="people.employee" operation="create">
  <el-button type="primary">新增员工</el-button>
</UiPermissionGate>
~~~

管理员界面显示“员工信息 / 新增 / 控制员工列表和员工详情中的业务内容与操作按钮显示”，不显示 people.employee、time.attendance.correct.request、API 地址、capability、范围或字段档位。内部 key 只用于稳定匹配、审计和前端渲染，不作为普通授权界面的文案。

### 5.2 页面、目录、权限项和操作的选择规则

| 操作 | 持久化结果 | 不会自动产生 |
| --- | --- | --- |
| 勾选目录 | 不写目录授权；目录显示为后代页面的全选/半选状态 | 同级页面、子页面、业务操作 |
| 勾选页面 | 写入该 page_code 的页面入口授权 | 页面内 read、CRUD、自定义动作、详情页 |
| 勾选 read | 写入该权限项的 read 操作；该操作所属页面进入有效页面集合 | 同一权限项的 create、update、delete 和其他自定义动作 |
| 勾选 create | 只写入该权限项的 create 操作；该操作所属页面进入有效页面集合 | read、update、delete、其他动作、同级页面 |
| 勾选自定义动作 | 只写入该动作；该动作所属页面进入有效页面集合 | 同页面所有其他动作、同级页面 |
| 取消一个操作 | 只删除该操作；如果该页面没有显式页面授权且没有其他已授予操作，页面随有效页面集合重新计算而退出 | 其他操作、同级页面 |
| 取消页面 | 只删除该页面的显式入口授权；该页面已登记的 UI 操作选择保留，并可继续通过操作所属页面推导入口 | 其他页面、目录状态、其他 UI 操作 |

“分配菜单一代表有对应目录权限，不代表菜单二权限”在系统中实现为：菜单一对应的页面记录单独存在，目录只是显示其父层级；菜单二没有页面记录就不能进入，目录的可见状态由菜单一或其他已授权子页面推导。目录不会把菜单二批量授予角色。

### 5.3 运行时判断

- 路由守卫只判断有效页面入口授权和页面生命周期；有效页面入口来自显式 role_pages 与已授予 UI 操作所属页面的并集，menu_visible 只控制导航是否提供入口。页面入口投影不再因为缺少页面的后端 required_read_code 而消失，页面内部请求仍分别接受其 /v1 capability 守卫。
- UiPermissionGate 只判断业务内容显示和隐藏。
- 后端接口继续使用现有 capability、范围、字段档位、SoD 和业务策略。
- 前端收到 401/403/409/422/5xx 时使用统一 useApiFeedback + Element Plus Toast；错误反馈不向管理员暴露 capability、SQL、字段档位或内部请求参数。

## 6. 代码登记、生成物和审计

### 6.1 源文件

新增 frontend/src/authorization/uiBusinessPermissionCatalog.ts，作为唯一前端业务权限登记源。登记内容必须覆盖 frontend/src/router/registry.ts 中所有业务页面，以及通过组件扫描发现的业务按钮、Tab 和区块。

登记规则：

- pageCode 必须来自页面注册表；不能使用未注册页面；
- key 全局唯一，格式为稳定业务名，不使用 API URL；
- 一个权限项至少有一个操作；
- CRUD 不是强制四项全有，页面按实际业务登记；
- 自定义操作使用短的业务动词，不把后端方法名、数据库字段名或技术异常码当作操作名；
- 每个权限项必须有职责说明，说明它控制哪一类业务内容；
- TAB 和 SECTION 必须明确其页面归属，不能以目录名称代替页面；
- 通用控件不得登记；
- 未被任何组件消费的登记项会让审计失败，避免目录出现无法验证的“空权限”；
- 组件引用了未登记的 UI 权限也会让审计失败，避免绕过权限清单。

### 6.2 生成物

生成器 scripts/generate_ui_business_permission_manifest.mjs 读取登记源和页面注册表，生成：

- frontend/src/generated/uiBusinessPermissions.ts：前端类型和只读目录；
- backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php：后端白名单；
- docs/generated/ui-business-permissions.json：审计和评审用机器清单；
- backend/database/seeders/sql/iam_ui_permissions.sql：当前目录发布输入。

新增 scripts/audit_ui_business_permission_manifest.mjs，至少阻止以下情况：

- 权限键、操作键或同一权限项内的操作重复；
- 页面不存在、页面归属不唯一、操作没有职责说明；
- 组件消费未登记权限；
- 登记权限没有任何消费点；
- 业务按钮继续以 capability 作为唯一显隐来源；
- 页面操作没有页面归属；
- 生成物与源文件不一致；
- SQL 发布行与生成 JSON 的 hash 或目录版本不一致。

根目录 package.json 增加 ui-permissions:generate 和 ui-permissions:check，并把 ui-permissions:check 纳入 V2.7 受影响门禁。

## 7. 数据模型与唯一写入者

### 7.1 iam_ui_permissions

IAM 模块拥有该表的全部写入。每行表示一个“权限项 + 操作”组合，建议字段：

| 字段 | 语义 |
| --- | --- |
| permission_key | 代码登记的稳定业务权限项 |
| operation_key | read/create/update/delete 或代码登记的自定义动作 |
| page_code | 唯一所属业务页面 |
| kind | RESOURCE、TAB 或 SECTION |
| label_zh | 管理员可读的业务名称 |
| operation_label_zh | 管理员可读的操作名称 |
| responsibility | 操作职责说明 |
| sort_order | 页面内展示顺序 |
| state | ACTIVE 或 RETIRED |
| catalog_version | 发布该登记项的 IAM 目录版本 |
| source_hash | 代码登记来源指纹 |
| created_at / updated_at | UTC 时间 |

唯一键为 (permission_key, operation_key)。表中不能存储 API、capability、scope、field profile、组件路径、任意条件表达式或管理员自定义脚本。

### 7.2 role_ui_permissions

IAM 模块拥有该表的写入。每行表示一个角色明确拥有的 UI 权限操作：

| 字段 | 语义 |
| --- | --- |
| role_code | 角色代码 |
| permission_key | 代码登记权限项 |
| operation_key | 代码登记操作 |
| created_at | UTC 写入时间 |

唯一键为 (role_code, permission_key, operation_key)，并通过外键或同步校验保证引用仍属于已发布白名单。

两张表使用新的前向迁移，绝不编辑已经合并的 migration。iam_ui_permissions 的同步只能由 IAM 目录同步命令在目录发布锁事务内执行；role_ui_permissions 只能由角色授权原子写入流程更新。其他模块不得直接写表，也不得使用跨模块 DB::table 绕过 IAM 服务。

### 7.3 首装和存量角色

项目尚未上线，不建立复杂的旧角色授权迁移。首装流程由 IAM 安装命令：

1. 发布代码登记的 UI 权限目录；
2. 为受保护的 SUPER_ADMIN 写入完整的页面入口和 UI 操作基线；
3. 为普通预置角色写入明确的页面和 UI 操作集合；
4. 运行一致性检查，禁止用 wildcard 代替 UI 权限；
5. 对现有非超管角色没有登记基线的情况保持空集合，由管理员显式授权。

该过程不创建用户、不创建员工、不改变账号/任职关系、不改变历史审计。任何需要改变现有角色默认授权的行为都必须有独立的迁移说明和审计证据。

## 8. API 与统一权限投影

### 8.1 /v1/pages/catalog

保留现有页面、目录和动作兼容字段，增加代码登记的 UI 业务权限目录。响应中的内部 key 只供前端渲染和匹配使用，管理员页面不直接渲染这些 key。

新增信息至少包含：

~~~json
{
  "ui_business_permissions": [
    {
      "permission_key": "people.employee",
      "page_code": "hr-employees",
      "kind": "RESOURCE",
      "label": "员工信息",
      "responsibility": "控制员工列表和员工详情中的业务内容与操作按钮显示。",
      "operations": [
        { "key": "read", "label": "查看" },
        { "key": "create", "label": "新增" },
        { "key": "update", "label": "编辑" }
      ]
    }
  ]
}
~~~

该目录接口仍是 capability-guarded 的 /v1 路由。它返回“可配置的代码目录”，不是当前登录用户的有效权限。required_read_code 可以在兼容响应中保留给后端审计和接口关联，但不作为普通管理员的前端授权文案，也不参与普通用户页面入口投影。

### 8.2 页面管理接口

新增或扩展：

- GET /v1/system/pages/{page_code}/ui-permissions：读取该页面已发布的 UI 业务权限项和可用操作；
- PUT /v1/system/pages/{page_code}/ui-permissions：只允许在编译白名单中发布、停用、排序和更新中文展示元数据，不允许创建未知权限或自定义脚本；
- 页面管理原有 GET /v1/system/pages/{page_code}/permissions 继续服务后端 capability 兼容查询，但页面工作台不再把它当作前端业务授权树；“查看权限”重复项从管理界面移除。

这些路由必须在 docs/openapi/iam.yaml 先定义 x-capability、请求、响应、错误和版本字段，再生成 docs/openapi/openapi.yaml。任何新路由都必须有负向测试和 capability audit 记录。

### 8.3 角色授权接口

继续使用唯一角色授权写路径：

~~~http
PUT /v1/roles/{role_code}/authorization
~~~

在请求中增加：

~~~json
{
  "expected_version": 7,
  "catalog_version": 42,
  "pages": ["hr-employees"],
  "ui_permissions": [
    {
      "permission_key": "people.employee",
      "operations": ["read", "create"]
    }
  ],
  "reason": "岗位调整"
}
~~~

ui_permissions 必须经过服务端白名单校验。服务端只保存请求明确列出的操作，不自动展开同权限项的其他 CRUD，也不因操作选择写入同页其他操作。每条操作记录始终带有代码登记的 page_code；有效页面集合由显式 pages 与这些操作的所属 page_code 并集计算，因此勾选操作即可进入对应页面。祖先目录通过投影推导，不写目录授权。

现有 capabilities 输入作为兼容字段保留时，必须区分两种情况：

- 新的管理工作台不发送、也不显示 capabilities、API、范围和字段档位；缺省时服务端保留现有角色 capability 集合，不能把缺省解释为清空；
- 旧的受控内部调用若仍发送完整 capabilities，继续通过现有 RoleAuthorizationService 的能力、范围、字段和 AdminProtectionGuard 校验；不能因为新增 ui_permissions 而削弱后端授权。

整个请求仍在 CatalogPublicationLock、角色锁、角色版本、目录版本和审计事务内完成。页面、UI 权限和兼容 capability 的更新要么全部成功，要么全部回滚。

### 8.4 /v1/me/permissions

统一投影增加：

~~~json
{
  "ui_pages": [
    { "page_code": "hr-employees", "state": "ACTIVE", "menu_visible": true }
  ],
  "ui_business_permissions": [
    {
      "permission_key": "people.employee",
      "page_code": "hr-employees",
      "operations": ["read", "create"]
    }
  ]
}
~~~

现有 accessible_pages、menus、page_actions、grants 和后端 capability 字段按兼容契约保留。accessible_pages 的页面准入来自已发布页面与（role_pages ∪ UI 操作所属页面）；page_actions 和 grants 继续表达后端 capability 的有效结果。前端 session 一次加载同一个投影，不能通过本地角色、URL 或手工 capability 字符串推断 UI 权限。

## 9. 前端运行时和组件改造

### 9.1 Session Store

在 frontend/src/stores/session.ts 增加：

~~~ts
session.uiCan(permissionKey, operation): boolean
session.uiCanPage(pageCode): boolean
~~~

uiCanPage 只表示页面入口或页面 UI 容器是否可用；页面入口由显式页面授权或该页面所属 UI 操作授权推导，不等于某个资源的 read。uiCan 对不存在、未发布或不在当前快照的权限返回 false。权限投影加载失败时继续保持明确失败状态，不降级为空授权。

### 9.2 Gate 组件

新增 frontend/src/components/UiPermissionGate.vue，提供：

- permission-key；
- operation；
- 默认隐藏模式；
- 可选禁用/说明模式，但不把内部 key 渲染给普通用户；
- 对 Tab、section 和按钮使用同一判断路径。

ActionGate.vue 和 Can.vue 保持兼容接口，但业务组件迁移到 UiPermissionGate 或 session.uiCan()。它们不能形成第二套权限评估器：所有结果都来自 session 当前的 /v1/me/permissions 快照。只涉及基础设施动作、路由准入或现有技术兼容路径的调用可以暂时保留，但 ui-permissions:check 必须明确列出未迁移项。

### 9.3 业务页面盘点

从 frontend/src/router/registry.ts 的约 38 个注册页面开始，结合 rg 检查以下来源：

- ActionGate、Can、session.can()、session.canAction()；
- el-button、el-tabs、Tab pane、导入/导出组件、审批操作区；
- v-if 或 computed 中直接控制业务区块的权限判断；
- 页面模块的 pages/index.ts 和共享工作区组件。

每个消费点必须有：

1. 一个代码登记的 permission_key + operation_key；
2. 一句职责说明；
3. 一个能在单测或浏览器测试中观察的显隐结果；
4. 在服务端 API 失败时的 Toast 反馈路径。

## 10. 系统管理界面

### 10.1 页面管理树

SystemPagesPage.vue 和相关树组件使用 Element Plus el-tree 的自定义节点，但将节点信息分层：

- 第一行：expand icon、页面/目录选择状态、业务标题、生命周期标签；
- 第二行：描述、关联权限数量、受影响角色数量等业务摘要；
- 技术 key、capability、API、范围、字段信息不作为普通管理员节点内容；必要的诊断信息只放在受控审计详情中。

布局规则：

- 标题与 expand icon 同行，节点主行 display: flex; align-items: center; min-width: 0；
- 主标题 white-space: nowrap; overflow: hidden; text-overflow: ellipsis，完整标题通过 title 或 tooltip 提供；
- el-tree-node__expand-icon 不参与换行，保留 aria-expanded 和 aria-controls；
- 不用全局覆盖 .el-*，只在组件作用域内调整节点布局；
- 桌面端保证宽树可读，窄屏进入内部横向滚动或降为单栏，不让标题、图标和复选框重叠。

### 10.2 页面权限配置

页面管理中的“配置权限”只显示：

- 权限业务名称；
- 权限类型（资源、Tab、区块）；
- 可配置操作（查看、新增、编辑、删除、自定义动作）；
- 操作职责；
- 当前发布状态和角色使用数量。

移除：

- 与配置权限重复的页面“查看权限”功能；
- time.attendance.correct.request 等技术值；
- capability、API 地址、范围与字段；
- 让管理员修改任意 capability 或字段档位的控件。

这里的“查看”只在业务资源、Tab 或区块的操作集合中出现；它不再作为页面入口的后端 capability 行。

### 10.3 角色分配权限

RoleAuthorizationDrawer.vue 和 RolePageTree.vue 使用目录 → 页面 → UI 业务权限项 → 操作的树结构：

- 目录节点只能显示后代状态，不可批量勾选；
- 页面节点单独控制显式页面入口；页面的有效入口还会由已勾选的 UI 操作所属页面推导；
- 权限项展开后显示代码登记的中文操作；
- 点击一个操作只改变该操作；
- 角色授权界面不显示技术 key、API、capability、范围与字段；
- 角色保存使用一次版本化 PUT；冲突时保留本地草稿并 Toast 提示刷新复核；
- 高风险后端 capability 继续由服务端校验，但不在本次前端 UI 权限分配中暴露。

### 10.4 用户管理分配角色

UserRoleDrawer.vue 的保存行为：

1. 普通保存明确提交 acknowledge_sod_risk: false；
2. 服务端只返回 SoD warning 时，弹出确认对话框，展示业务角色和风险说明；
3. 管理员确认后，用同一草稿、版本和幂等键重试并提交 acknowledge_sod_risk: true；
4. 422、403、409、网络错误和 5xx 都调用 Element Plus Toast；
5. Toast 文案使用中文业务错误，不直接显示 The given data was invalid.；字段校验仍在字段旁保留可访问错误，但不能只靠抽屉内的错误区域；
6. 保存成功显示“角色已分配”及受影响会话刷新提示；保存中禁用重复提交；失败不清空草稿。

## 11. 二阶、三阶影响与控制措施

| 变化 | 二阶影响 | 三阶风险 | 控制措施 |
| --- | --- | --- | --- |
| UI 权限与 API capability 分开 | 某按钮可见但 API 返回 403 | 用户可能认为权限系统不一致，支持成本上升 | 统一错误 Toast、request_id、角色预览和正负向测试；不显示技术码 |
| 操作不再隐式全选，但会推导所属页面入口 | 授权次数增加，管理员需要更明确地选择 | 角色可能漏授业务动作，导致业务人员看不到按钮，或误以为页面入口与操作必须分开配置 | 页面权限配置显示操作职责；角色树明确展示“操作带来所属页面入口”；预置角色有明确基线；保存前显示具体增撤项 |
| 目录不作为授权 | 树状态来自后代推导 | 旧代码若把目录节点当权限可能出现菜单空壳 | ui-permissions:check 和角色树单测固定目录只展示不写入 |
| 代码登记白名单 | 新按钮必须同步登记 | 开发人员可能绕过 Gate，权限目录和界面漂移 | 生成器检查未登记消费、未消费登记和 capability-only 业务按钮 |
| 隐藏技术字段 | 管理员更易理解 | 诊断问题时缺少定位信息 | 审计详情保留受控技术信息，普通授权界面只显示业务文案 |
| 统一投影增加字段 | /me/permissions 负载变大 | 老前端/旧接口类型可能丢字段 | 向后兼容新增字段，更新 OpenAPI 生成物和契约测试 |
| 角色授权继续原子保存 | 请求结构变复杂 | 新旧客户端对缺省 capabilities 的理解不一致 | 服务端明确区分缺省与空数组；旧调用保留完整能力校验；版本冲突不静默覆盖 |
| 用户角色采用 Toast | 错误更容易被注意到 | 高风险操作可能被快速重复点击 | 保存中锁定按钮、幂等键、SoD 独立确认、成功后重新读取 |

## 12. 跨领域方案对照

### 12.1 云 IAM 的资源-动作模型

云 IAM 通常把资源和动作分开，策略只授予明确动作，不因为授予一个资源就自动拥有资源的所有操作。本方案采用同样的“资源项 + 操作项”思想，但把作用域限制在前端业务内容显隐；对象范围和真实执行权仍由后端 IAM 管理。

### 12.2 Feature Flag 与权限的边界

Feature flag 解决“功能是否发布”，角色 UI 权限解决“已发布功能对谁显示”。页面生命周期和 state 继续由目录发布控制，角色 UI 权限不能把未发布功能变成可见功能。这样不会把发布开关和授权开关混成一个字段。

### 12.3 编译器与数据库投影

代码登记相当于编译期接口，数据库记录相当于部署后的选择结果。数据库只能选择已编译符号，不能创造未知组件和逻辑。这比让管理员输入任意 permission string 或条件表达式更容易审计，也更容易在 CI 中发现遗漏。

### 12.4 设计系统中的信息层级

页面管理树采用“结构行、业务摘要、受控详情”三层信息。管理员首先看到能做什么和影响什么，只有在审计或故障定位时才进入技术细节。这与表格、表单和弹层采用统一信息层级的 V2.6 设计规则一致。

## 13. 备选方案与选择理由

### 方案 A：继续复用后端 capability 作为前端按钮权限

不采用。它不能覆盖 Tab、区块和纯前端逻辑，也会把 API、范围和字段技术细节带入管理员界面；同时一个 capability 可能对应多个 UI 业务动作，无法满足逐项 CRUD。

### 方案 B：让管理员在数据库中自由创建权限字符串和条件

不采用。数据库会成为第二个代码执行面，无法验证按钮是否真的存在，容易形成死权限、拼写漂移和隐藏授权绕过；也违反 ADR-0042 的代码白名单边界。

### 方案 C：每个页面组件内部写本地布尔变量

不采用。权限逻辑会分散在组件，角色配置没有统一目录，无法覆盖全前端，也无法做生成、审计和角色预览。

### 方案 D：代码登记 UI 业务权限，角色只选择白名单操作，统一投影同时保留后端 capability

采用。它将业务显隐与接口执行分开，保留现有安全边界，支持自定义 CRUD 和全前端覆盖，并且只有一个 IAM、一个角色原子写路径和一个会话权限快照。

## 14. 验收标准

### 14.1 语义验收

- 只勾选页面一：页面一可进入，页面一所有业务操作默认不显示；页面二不可进入；
- 只勾选页面一的 create：只保存创建操作；页面一因该操作所属页面进入有效页面集合；只有创建按钮显示；同页面 read/update/delete 和其他自定义动作不显示；页面二不受影响；
- 只勾选目录：目录不产生可进入页面；目录的视觉状态由后代页面推导；
- 只勾选 Tab 的 read：只显示该 Tab，其他 Tab 和操作不改变；
- 移除页面的显式页面入口：只影响该页面的显式授权；如果该页面仍有已授予 UI 操作，页面仍通过操作所属页面保持有效入口；无关页面和同级页面不被撤销；
- 后端 capability 缺失时，UI 权限仍按角色快照显隐，接口拒绝通过 Toast 告知，服务端拒绝不会被绕过。

### 14.2 界面验收

- 页面树标题与展开/关闭 icon 同行，长标题省略且可查看完整值；
- 页面管理不显示重复的页面查看权限、技术 permission value、API、capability、范围与字段；
- 角色授权页面只显示页面、业务权限项和中文操作；单项操作不全选其他操作；
- 用户角色分配的失败、冲突、SoD 和校验错误均有 Toast，表单完整时可正常提交新角色；
- 1440×900、1024×768、390×844 和 360px 宽度下没有标题/icon 重叠，树和表格在允许的内部滚动容器内保持可操作。

### 14.3 工程验收

- OpenAPI 3.1、路由、capability、动作/权限清单、生成物和测试同步；
- capability:audit、arch:test、UI 权限清单审计和前端门禁通过；
- 后端 capability 守卫、AdminProtectionGuard、SoD、版本冲突、审计和 UTC 规则没有削弱；
- 真实 HTTP + MySQL + Playwright 至少闭环验证一个页面、一个操作、一个角色和一次用户角色分配；
- 未执行的证据写为 NOT RUN，失败写为 FAIL，不能用静态代码存在代替运行证据。

## 15. 实施边界和前置 ADR

这是一个跨前端注册、IAM 投影、数据库发布和角色授权事务的架构变更，不能只修改页面样式。实施前必须：

1. 新增或修订 Accepted ADR，记录 UI 业务权限与后端 capability 分层、UI 操作推导所属页面入口但不继承同页其他操作、代码白名单、目录仅展示、缺省 capability 的兼容语义和复审触发条件；
2. 以本方案为 spec 生成实施计划，所有 migration 使用匿名类且前向新增；
3. 先完成代码盘点和失败测试，再实现生成器、数据层、投影、前端 Gate 和管理界面；
4. 任何涉及 payroll、workflow、审批、员工自助或业务算法的请求都从本计划拆出，不在本次实现中处理。

本方案只定义目标和约束，不代表已经批准进入代码实现。用户确认后，按配套实施计划推进；在确认之前不修改业务代码、数据库或 OpenAPI。

## 16. 解决方案文档自审记录

自审日期：2026-12-05。

- **占位符检查：** 文档没有未完成标记、空泛步骤或未定义的开放项；状态明确为 Proposed/待确认。
- **内部一致性：** 页面入口、菜单显示、UI 业务权限和后端 capability 的边界在第 1、3、5、8、9、10 节保持一致；目录只展示不写入，页面不自动授予操作，操作只推导所属页面入口且不授予同页其他操作；页面入口由 role_pages 与操作所属页面并集计算，后端能力仍只保护接口，前端业务操作与页面准入分别判断。
- **范围检查：** 方案覆盖页面管理树、重复查看权限、代码登记的自定义 CRUD、角色单页/单操作选择、技术值隐藏、用户角色 Toast/SoD 和全前端业务盘点；没有纳入 payroll、workflow 或第二套 IAM。
- **架构检查：** 两张新表均由 IAM 模块唯一写入；统一角色授权 PUT、统一 PermissionProjection、现有 /v1 capability 守卫和 CatalogPublicationLock 均被保留。
- **契约检查：** 新增 API 都要求先修改 docs/openapi/iam.yaml，再生成根 OpenAPI，并要求负向测试和 capability audit。
- **可执行性检查：** 文件名、类名、字段名、请求字段和生成物路径已给出，职责说明采用权限项级别并覆盖该权限项的全部操作，后续计划可以逐任务落实。
- **残余决策：** Accepted ADR 需要在用户确认、代码实现前落地；这不是隐藏的实现缺口，而是由 AGENTS.md 第 6 条要求的前置治理动作。

**自审结论：通过。**

