# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` after approval. Steps use checkbox (`- [ ]`) syntax for tracking. Coding has not started.

**Feature:** BUG-0235 消息中心单条与全部标记已读缺少幂等键。

**Goal:** 让消息中心所有“标记通知已读”请求携带稳定、合法的 `Idempotency-Key`，使单条、批量、重试和并发入口保持同一业务命令身份，并恢复通知已读闭环。

**Architecture:** 由拥有业务语义的通知 API 根据不可变通知编号推导命令键，复用现有 `resourcePost` 和平台幂等账本。页面继续负责展示与错误状态，只补充单条和批量入口的互斥；不在传输层自动生成键，不修改后端幂等协议。

**Tech Stack:** Vue 3、TypeScript、Pinia、Vitest、Playwright、Laravel 13、PHP 8.4、OpenAPI 3.1。

**Baseline:** 源码 `6ab54d11`。计划调查阶段工作树干净；开始 Coding 前重新检查工作树，不得覆盖其他人的修改。

**Spec:** `docs/testing/后台管理系统全量测试与缺陷审计报告.md` 中 R37/BUG-0235、本轮源码调查与已确认 Mini Plan、仓库 `AGENTS.md`。

**Status:** IMPLEMENTED — focused verification passed; real runtime evidence BLOCKED by missing execution environment.

## Global Constraints

- 只修复 BUG-0235，不重新讨论需求，不扩展到其他历史缺陷。
- TDD where practical：先加入会因缺少请求键或缺少入口互斥而失败的测试，再实施最小修改。
- 不在 `resourceClient`、Axios 拦截器或旧 `http.ts` 中自动生成新的物理请求键。
- 不放宽后端 `IdempotentCommand`，不新增批量接口、隐藏管理员路径或客户端可信能力。
- 不修改业务算法、权限模型、通知生成、外部投递、公告确认阅读或历史事实。
- 不修改已正确的 OpenAPI、生成 API、路由、能力、页面动作、迁移或数据库结构。
- 不顺手删除 `platform/api/index.ts` 中当前未使用的重复通知 API；它是独立技术债。
- 测试只使用合成账号、合成公告和明确标记的测试数据，不写入真实个人信息。
- 执行过程中发现范围扩大或计划不准确时，停止修改，记录 Plan Adjustment，并等待确认。
- 每完成一个 Step，更新 Changed Files Tracking 和 Execution Log；未执行的检查必须记为 `NOT RUN`。

---

## 1. Goal

### 1.1 本次修改目标

1. 为 `markInboxNotificationRead(id)` 发出的命令提供稳定键 `notification-read-<id>`。
2. 确保单条“标记已读”和“全部标记已读”都经过同一个带键 API，不再发送缺少 `Idempotency-Key` 的请求。
3. 防止同一页面中的单条请求尚未结束时又启动“全部标记已读”，避免两个 UI 入口并发提交同一通知命令。
4. 保留现有行为：404 移除失效项并继续批量；403、5xx、422 和网络错误停止批量并显示真实部分状态。
5. 通过单元、组件和真实浏览器证据证明页面状态、数据库 `notifications.read_at`、审计记录与幂等重放一致。

### 1.2 不包含的内容

- 不改变 `resourceClient` 或 `http.ts` 的通用请求策略。
- 不修改后端中间件、控制器、服务、账本表、路由或通知列表的授权规则。
- 不新增服务端批量已读接口。
- 不修复 BUG-0234、BUG-0188、BUG-0168 或 BUG-0184。
- 不清理通知页面中所有历史 API 重复定义或无关状态管理。
- 不处理其他 `resourceClient` 写操作是否缺少幂等键；本次只保证 BUG-0235 的直接调用链正确。
- 不改变公告确认阅读与通知阅读相互独立的业务语义。

### 1.3 成功标准

- 单条标记已读实际发送 `Idempotency-Key: notification-read-<id>`，后端返回 200。
- 全部标记已读对每个通知分别发送对应编号的稳定键，后端逐项返回 200。
- 同一通知因 5xx、网络错误或“正在处理”而重试时仍使用原键；请求成功后不产生第二条阅读审计。
- 相同键和相同请求的重放不改变 `read_at`，不新增审计记录，并返回幂等重放标记。
- 页面在成功后更新对应行，使未读计数、未读筛选和按钮状态归零；刷新后从数据库读取仍为已读。
- 404 仍移除当前失效项并继续；403、5xx、422 和网络错误仍停止并保留未处理项。
- 单条请求进行中不能启动全部已读；全部已读进行中仍不能启动单条已读。
- 相关测试、类型检查、Lint、构建、真实闭环和适用门禁均有实际执行结果。

---

## 2. Current Understanding

### 2.1 当前实现方式

1. 用户通过服务端会话进入 `/notifications`。
2. `NotificationsPage.vue` 调用 `listInboxNotifications()`，经 `resourceGet` 请求 `GET /v1/engagement/notifications`。
3. 后端从服务端会话取得主体，只投影当前账号的通知，并在列表阶段重新校验关联对象。
4. 页面把返回数组保存在局部 `notifications` 状态中；未读数量、筛选结果、未读标签和按钮都从该数组派生，没有全局未读 store。
5. 单条 `markRead(item)` 和 `markAllRead()` 都调用 `markInboxNotificationRead(item.id)`。批量操作是前端顺序循环，不是服务端批量命令。
6. `markInboxNotificationRead` 当前只向 `resourcePost` 传入路径和空请求体，没有传 `idempotencyKey`。
7. `resourcePost` 已支持 `ResourceRequestOptions.idempotencyKey`，但只在调用方提供时设置请求头。
8. 后端路由已经挂载 `IdempotentCommand`。缺少请求头时，中间件在进入通知服务前返回 `422 VALIDATION_FAILED`，`reason=IDEMPOTENCY_KEY_REQUIRED`。
9. 带键成功后，平台账本以账号、方法、路由模板、路由参数和请求体识别命令。相同键和相同请求会重放成功响应；错误响应不缓存。
10. `NotificationService.markRead` 重新校验通知所有者和关联对象。首次未读转已读时写 `read_at` 并记录 `engagement.notification.read` 审计；后续顺序调用只返回当前状态。

### 2.2 涉及模块

- 页面与状态：[NotificationsPage.vue](D:/code/ai/factoryHR/frontend/src/modules/platform/pages/NotificationsPage.vue)
- 通知领域 API：[notifications.ts](D:/code/ai/factoryHR/frontend/src/modules/platform/api/notifications.ts)
- 资源客户端：[resourceClient.ts](D:/code/ai/factoryHR/frontend/src/api/resourceClient.ts)
- 单元与组件测试：[NotificationAuditWorkspace.spec.ts](D:/code/ai/factoryHR/frontend/tests/unit/NotificationAuditWorkspace.spec.ts)
- 真实浏览器、数据库和审计证据：`frontend/tests/e2e/real/full-audit-defect-closure.spec.ts`
- 后端契约与实现：`backend/routes/api.php`、`IdempotentCommand.php`、`NotificationController.php`、`NotificationService.php`
- 契约来源：`docs/openapi/openapi.yaml` 中 `engagementNotificationsRead`

### 2.3 调用链

```text
session principal
  -> GET /v1/engagement/notifications
  -> NotificationService.listForUser()
  -> NotificationsPage.notifications[]
  -> 单条 markRead() 或批量 markAllRead()
  -> markInboxNotificationRead(id)
  -> resourcePost()
  -> POST /v1/engagement/notifications/{notification}/read
  -> capability:notification.read
  -> IdempotentCommand
  -> NotificationService.markRead()
  -> notifications.read_at + audit
  -> 页面替换已更新通知并重新计算未读状态
```

### 2.4 已确认的影响范围

- 缺键同时影响单条和全部已读，因为两条路径共用 `markInboxNotificationRead`。
- 修复点应在领域 API，而不是页面分别补头或通用客户端自动补头。
- 通知编号不可变，通知已读是现有代码中的单向状态；由编号推导 `notification-read-<id>` 能让同一命令在同页重试、跨入口和跨标签页时使用同一身份。
- 后端账本按账号隔离，因此不同账号使用相同编号格式不会冲突。
- 账本成功记录过期后再次调用，仍会因 `read_at` 已存在而不会再次写状态或审计。
- 当前页面 `markRead` 已检查 `marking` 和 `markingAll`；`markAllRead` 只检查 `markingAll`，没有检查单条请求中的 `marking`。按钮也未在单条请求期间禁用。
- 当前测试只断言 `resourcePost` 的前两个参数，因此即使缺少请求选项也会通过。

### 2.5 方案选择与需求对齐

权威报告给出的建议包括“在 `resourceClient` 的写请求拦截器中统一生成键”，或“至少为通知已读显式传入稳定键”。本计划选择后者，理由如下：

1. 幂等键标识一次业务命令，而不是一次物理网络请求。传输层只看得到方法、路径和请求体，无法判断两个相同请求是重试，还是用户确实想创建两个相同业务对象。
2. 如果拦截器为每个实际请求生成新键，响应丢失后的重试会得到新键，不能重放第一次成功结果；如果对相同方法和路径复用同一个键，又可能错误合并两次独立创建命令。
3. 通用拦截器会同时改变所有 `resourceClient` 写路由，其中并非每条路由都使用命令账本；这超出 BUG-0235 的最小范围。
4. “标记某条通知已读”的目标由不可变通知编号唯一确定，且现有业务没有恢复未读的路径。因此领域 API 可以安全地把它转换为 `notification-read-<id>`，同时覆盖单条、批量、重试和跨标签页。
5. 后端账本已经按账号、方法、路由模板、路由参数和请求体隔离。无需修改或放宽 `IdempotentCommand`，也无需在前端保存第二套命令状态。

该选择满足报告中“单条与全部已读均带合法键、重复操作幂等、不得放宽后端守卫”的验收要求，同时避免把局部缺陷修复扩大成全局传输行为变化。

---

## 3. Implementation Steps

### Step 1

#### Target

- 文件：`frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- 模块：通知页单元与组件测试
- 测试：单条已读、批量已读、422 契约拒绝、失败后重试

#### Current Behavior

- 现有单条测试只断言：

  ```ts
  expect(resource.post).toHaveBeenCalledWith('/v1/engagement/notifications/9/read', {})
  ```

- 批量测试也只断言路径和空请求体。
- 没有断言第三参数中的 `idempotencyKey`。
- 没有证明同一通知重试时使用同一个键。
- 没有证明不同通知使用不同键。
- 现有组件测试覆盖 404、403 和 500，但没有显式覆盖 BUG-0235 实际出现的 422 契约错误。

#### Change

- [ ] 将单条测试改为断言精确命令键：

  ```ts
  expect(resource.post).toHaveBeenCalledWith(
    '/v1/engagement/notifications/9/read',
    {},
    { idempotencyKey: 'notification-read-9' },
  )
  ```

- [ ] 将批量测试改为断言通知 9 和通知 10 分别携带：

  ```ts
  { idempotencyKey: 'notification-read-9' }
  { idempotencyKey: 'notification-read-10' }
  ```

- [ ] 新增“5xx 后再次点击复用同一键”的组件测试：

  ```ts
  resource.get.mockResolvedValue([inboxNotification({ id: 9 })])
  resource.post
    .mockRejectedValueOnce(new ApiError('INTERNAL', 'Internal error.', { status: 500 }))
    .mockResolvedValueOnce(inboxNotification({ id: 9, read: true }))
  ```

  第一次点击后断言通知 9 仍为未读；第二次点击成功后，断言两次调用的第三参数完全相同，并都等于：

  ```ts
  { idempotencyKey: 'notification-read-9' }
  ```

- [ ] 保留并运行现有 404、403 和 5xx 控制流断言，确认新键没有改变既有错误处理。
- [ ] 新增单条 422 契约错误测试：让 `resource.post` 拒绝为 `ApiError('VALIDATION_FAILED', ..., { status: 422 })`，点击单条已读后断言通知仍为未读、显示错误且没有伪造成功状态。
- [ ] 新增批量 422 契约错误测试：让第一条命令返回 422，断言页面只调用一次、该通知和后续通知均保持未读、显示“全部标记已读未完成”的真实部分状态，且页面不自动换键重试或吞掉错误。

#### Reason

精确键断言直接对应 BUG-0235 的直接原因。当前实现缺少第三参数，这些断言必须在实现前失败，避免测试继续只证明“发出了 POST”却没有证明请求满足契约。新增 422 用例是行为保护：当前页面已会停止并保留未读，因此它可以在实现前保持绿色，但实现后必须继续绿色，防止为了补键而吞掉契约错误或自动循环重试。

#### Risk

- 断言精确字符串会锁定当前命令身份规则。该规则由不可变编号和不可逆已读状态支持，属于本次有意固定的领域语义。
- 仅断言字符串不足以证明真实后端接受请求，因此后续仍需真实闭环。

#### Verification

运行：

```bash
pnpm --dir frontend exec vitest run tests/unit/NotificationAuditWorkspace.spec.ts
```

预期：单条、批量和重试的精确键断言失败，实际调用只有两个参数，缺少：

```ts
{ idempotencyKey: 'notification-read-9' }
```

现有其他用例不应因环境问题失败。

新增 422 控制流用例预计在当前代码上通过；它用于锁定“不吞错、不换键循环、不伪造成功”的既有行为。

---

### Step 2

#### Target

- 文件：`frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- 模块：通知页并发入口控制
- Component：`NotificationsPage`
- 函数：`markRead`、`markAllRead`

#### Current Behavior

- 单条入口在 `marking !== null` 或 `markingAll` 时拒绝重复提交。
- 批量入口只检查 `markingAll`，不检查 `marking`。
- “全部标记已读”按钮在单条请求进行中仍可点击。
- 当前可能出现两个入口同时为同一条未读通知发请求。

#### Change

- [ ] 新增组件测试，使用未完成的 Promise 模拟通知 9 的单条请求：

  ```ts
  let resolveRead!: (value: unknown) => void
  resource.post.mockReturnValue(new Promise((resolve) => {
    resolveRead = resolve
  }))
  ```

- [ ] 点击 `notification-mark-read-9` 后，在请求完成前点击 `notification-mark-all-read`。
- [ ] 断言 `resource.post` 只调用一次，路径为通知 9；批量入口没有发出通知 9 或通知 10 的第二次请求。
- [ ] 完成单条 Promise 后断言页面正常进入已读状态，测试不遗留挂起 Promise。

#### Reason

稳定键能让后端阻止重复业务执行，但相同键并发时，后到请求可能收到 `409 IDEMPOTENCY_IN_PROGRESS`。页面应在进入网络层前阻止已知的同一页面并发，避免用户看到由重复点击造成的伪失败。

#### Risk

- 这只控制同一页面实例；跨标签页仍可能并发。后端账本负责防止重复状态和审计，本次不增加跨标签页协调。
- 不改变单条与批量对 403、404、5xx 的现有错误处理。

#### Verification

重新运行同一 Vitest 文件。预期：新增并发用例在当前代码上失败，`resource.post` 调用次数为 2，而不是期望的 1。

---

### Step 3

#### Target

- 文件：`frontend/src/modules/platform/api/notifications.ts`
- 函数：`markInboxNotificationRead(id: number)`
- 复用接口：`resourcePost<T>(path, body, { idempotencyKey })`

#### Current Behavior

```ts
export async function markInboxNotificationRead(id: number): Promise<InboxNotification> {
  return notificationOf(await resourcePost<unknown>(`/v1/engagement/notifications/${id}/read`, {}))
}
```

请求没有 `Idempotency-Key`，后端固定返回 422。

#### Change

- [ ] 在该领域 API 内由通知编号推导命令键，并传给现有资源客户端：

  ```ts
  export async function markInboxNotificationRead(id: number): Promise<InboxNotification> {
    return notificationOf(await resourcePost<unknown>(
      `/v1/engagement/notifications/${id}/read`,
      {},
      { idempotencyKey: `notification-read-${id}` },
    ))
  }
  ```

- [ ] 不新增通用幂等键工具，不增加可选覆盖参数，不在页面重复拼接该键。
- [ ] 不修改函数返回类型、错误转换或调用方签名。

#### Reason

- “把通知 `<id>` 设为已读”的目标完全由不可变编号决定，而且现有业务没有把通知重新设为未读的路径。
- 在唯一领域 API 中推导键，能同时覆盖单条、批量、重试、页面重新挂载和其他标签页。
- `resourcePost` 已支持该选项，最小修改即可恢复契约。

#### Risk

- 如果未来增加“重新设为未读”或同一通知上的新命令，必须重新定义命令身份；届时不能无条件复用本键。
- 若后端接受请求但响应丢失，同一标签页或刷新后的重试会使用相同键，得到原成功结果；这是期望行为。
- 不验证 `id` 的业务合法性，所有权和存在性仍由后端 404 负责。

#### Verification

运行 Step 1 的 Vitest 命令。预期：单条、批量和重试键断言全部通过；请求第三参数分别为 `notification-read-9`、`notification-read-10`。

---

### Step 4

#### Target

- 文件：`frontend/src/modules/platform/pages/NotificationsPage.vue`
- 函数：`markAllRead()`
- 模板：`notification-mark-all-read` 按钮

#### Current Behavior

```ts
async function markAllRead(): Promise<void> {
  if (!canMarkInboxRead.value) return
```

批量按钮只有加载状态，没有在单条请求期间禁用：

```vue
:loading="markingAll"
```

#### Change

- [ ] 让批量入口与单条入口使用对称的前置互斥：

  ```ts
  async function markAllRead(): Promise<void> {
    if (!canMarkInboxRead.value || marking.value !== null) return
  ```

- [ ] 在“全部标记已读”按钮上增加禁用状态：

  ```vue
  :disabled="marking !== null"
  ```

- [ ] 保留按钮现有 `:loading="markingAll"`、权限条件、文案和测试标识。
- [ ] 不修改 `markRead`、批量循环、404 移除、错误文案或状态归零逻辑。

#### Reason

函数守卫覆盖键盘触发、重复事件和按钮状态滞后；按钮禁用提供即时反馈。两者与现有单条按钮的实现方式一致，不需要新状态或抽象。

#### Risk

- 用户在一次单条请求结束后仍可继续点击“全部标记已读”，剩余未读会正常处理。
- 批量开始后，单条按钮已由现有 `markingAll` 禁用，两个入口形成完整互斥。

#### Verification

运行同一 Vitest 文件。预期：

- 单条请求未完成时批量入口不发出请求；
- 单条完成后仍可执行批量；
- 原有批量成功、404 继续、403 停止和部分成功测试继续通过。

---

### Step 5

#### Target

- 文件：`frontend/tests/e2e/real/full-audit-defect-closure.spec.ts`
- 文件：`scripts/audit/run-api-db-probes.cjs`
- 复用能力：真实浏览器、真实 API、`context.db`、`context.auditCount`、现有合成通知发布夹具
- 新增配方：`BUG-0235` 的静态需求登记、API/数据库准备和浏览器闭环

#### Current Behavior

- 现有普通通知 E2E 只在恰好存在未读通知时验证单条已读，没有未读时会直接返回。
- 它不检查 `Idempotency-Key`。
- 它没有在真实浏览器中同时验证单条和全部已读。
- 现有完整审计夹具具备真实数据库和审计计数能力，但尚无 BUG-0235 专用闭环。
- 运行器的静态 `registry` 也尚无 BUG-0235 条目；只注册执行函数不能形成完整证据。

#### Change

- [ ] 在 `scripts/audit/run-api-db-probes.cjs` 的静态 registry 中加入 BUG-0235 的触发条件、预期、所属端点、数据库事实、浏览器事实和测试来源。
- [ ] 在完整审计 Playwright 文件中注册 BUG-0235 的 acceptance、准备步骤和浏览器步骤。
- [ ] 通过真实公告发布流程为一个全新合成收件账号创建至少三条有效未读通知；不得用 SQL 直接插入通知。三条数据是必要的：一条用于单条闭环，剩余两条用于证明批量会对多个通知分别发送对应键。
- [ ] 在浏览器步骤中打开该收件账号的 `/notifications`，先点击一条“标记已读”，捕获对应 POST 请求并断言：

  ```text
  Idempotency-Key = notification-read-<被点击的通知编号>
  HTTP status = 200
  ```

- [ ] 断言该行变为已读、未读数量减少，并查询数据库确认仅该通知的 `read_at` 非空。
- [ ] 使用同一个已读通知编号再次提交相同键和空请求体，断言：

  ```text
  HTTP status = 200
  Idempotency-Replayed = true
  read_at 保持第一次的值
  engagement.notification.read 成功审计仍只有一条
  ```

- [ ] 对剩余两条未读通知点击“全部标记已读”，逐个捕获 POST 请求，断言两个请求分别携带与通知编号对应的键且全部返回 200。
- [ ] 断言剩余通知的 `read_at` 已写入、每条成功审计恰好一条、页面未读数量为零，并在选择“未读”筛选后得到空列表。
- [ ] 该真实用例不得使用“找不到未读就 return”的分支；夹具不足必须显式失败。
- [ ] 404、403、422 和 5xx 的确定性控制流继续由 Step 1 的组件测试覆盖，不在真实用例中通过修改数据库制造非业务状态。

#### Reason

只有真实浏览器能证明页面确实发送了请求头并消费响应；只有真实数据库和审计断言能证明 `read_at`、未读派生状态和幂等重放形成完整闭环。现有夹具能完成这些断言，无需新增测试框架。

#### Risk

- 合成公告发布和审批步骤较长，必须复用已有夹具，不能复制另一套业务写入逻辑。
- registry 是完整审计运行器识别配方和检查证据层级的来源；执行函数和 registry 必须使用同一个 BUG 编号、端点和断言口径。
- 真实测试依赖本地后端、前端、数据库和合成账号；环境未就绪时必须记为 `BLOCKED`，不能记为 `PASS`。
- 浏览器与后端使用系统时钟时，只比较重放前后 `read_at` 是否相等，不比较固定时间字符串。

#### Verification

通过现有完整审计运行器只执行 `BUG-0235` 配方，确认证据记录包含：

- 浏览器发出的单条和批量请求头；
- HTTP 200 响应；
- 数据库 `read_at` 前后值；
- 幂等重放响应头；
- 每条通知的唯一成功审计计数；
- 页面未读计数和未读筛选结果。

任一夹具创建失败、请求没有发出、请求头不匹配或数据库断言失败，都必须使该配方失败或阻塞。

---

### Step 6

#### Target

- 文件：本实施计划
- 模块：Changed Files Tracking、Execution Log、验证记录

#### Current Behavior

- 计划处于待批准状态。
- 只有计划文档被新增；生产代码和测试尚未修改。

#### Change

- [ ] 每实际修改一个文件后立即更新 Changed Files Tracking。
- [ ] 每完成一个 Step 后追加 Execution Log，记录实际文件、改动、原因和验证结果。
- [ ] 执行过程中若需要新增生产文件、改变方案或修改范围外模块，先添加 Plan Adjustment 并暂停。
- [ ] 最终只把实际执行过的命令写为结果；未执行项写 `NOT RUN`，环境不足写 `BLOCKED`。

#### Reason

保证计划、修改记录和验证证据一致，避免把计划项或历史结果写成当前执行结果。

#### Risk

- 文档更新不能替代真实测试结果。
- 不得在计划批准前把本 Step 标为完成。

#### Verification

对照 `git diff --name-only`、Changed Files Tracking 和最终报告，确认三者一致。

---

## 4. Changed Files Tracking

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/plans/2026-12-30-bug-0235-notification-read-idempotency-implementation-plan.md` | Add | 记录正式实施计划、批准后的范围调整、实际修改文件和验证结果 |
| `frontend/src/modules/platform/api/notifications.ts` | Modify | 由通知编号推导稳定键并传给现有 `resourcePost` |
| `frontend/src/modules/platform/pages/NotificationsPage.vue` | Modify | 在单条已读请求进行中阻止并禁用“全部标记已读”入口 |
| `frontend/tests/unit/NotificationAuditWorkspace.spec.ts` | Modify | 覆盖单条/批量稳定键、失败重试同键、422 契约错误和入口互斥 |
| `frontend/tests/unit/platformWorkspaces.spec.ts` | Modify | 同步旧通知组件测试中的已读请求第三参数 |
| `frontend/tests/e2e/real/full-audit-defect-closure.spec.ts` | Modify | 增加 BUG-0235 的真实浏览器、数据库、审计和重放配方 |
| `scripts/audit/run-api-db-probes.cjs` | Modify | 在真实证据运行器的静态 registry 中登记 BUG-0235 |

Action:

- Add
- Modify
- Delete

执行过程中只在实际修改后加入或更新生产代码和测试文件。

---

## 5. Verification Checklist

### 主流程验证

- [ ] 单条“标记已读”发送合法 `notification-read-<id>`，返回 200，页面、数据库和审计状态一致。
- [ ] “全部标记已读”为每个未读通知发送各自稳定键，全部成功后未读数量归零。
- [ ] 选择未读筛选后，已读通知不再出现；刷新页面后仍保持已读。

### 关联流程验证

- [ ] 相同键顺序重放返回 `Idempotency-Replayed`，不改变 `read_at`，不新增成功审计。
- [ ] 通知 A 和通知 B 使用不同键，一个成功不会重放成另一个通知的响应。
- [ ] 另一账号即使拥有相同编号格式的键，也受后端 principal scope 隔离。
- [ ] 公告确认阅读、通知投递管理和通知生成流程不因本修改改变。

### 边界情况验证

- [ ] 5xx 后再次点击复用同一个键；成功后不产生重复审计。
- [ ] 404 移除当前失效通知并继续处理后续项。
- [ ] 403、5xx、422 和网络错误停止批量，保留未处理项并显示真实部分状态。
- [ ] 单条请求未结束时批量入口不提交；批量请求进行时单条入口不提交。
- [ ] 页面卸载或重新进入后，同一通知仍推导出同一键。

### Test

- [x] 聚焦运行：

  ```bash
  pnpm --dir frontend exec vitest run tests/unit/NotificationAuditWorkspace.spec.ts
  ```

- [x] 运行受影响的前端单元测试集合：

  ```bash
  pnpm test:unit
  ```

- [ ] 运行 `BUG-0235` 真实浏览器、数据库和审计闭环，并保存当前运行证据。当前为 `BLOCKED`：缺少 `HRMS_RUNTIME_READY=1`、夹具清单、安装员账号和合成测试密码。
- [x] 运行现有后端通知与幂等聚焦回归，确认契约和重放语义没有变化。

### Build

- [x] 运行：

  ```bash
  pnpm --dir frontend build
  ```

### Lint

- [x] 运行：

  ```bash
  pnpm lint
  ```

### Typecheck

- [x] 运行：

  ```bash
  pnpm typecheck
  ```

### Contract and architecture

- [x] 运行 `node deploy/scripts/openapi-lint.mjs`。
- [x] 运行 `pnpm openapi:validate`。
- [x] 运行 `pnpm openapi:check`。
- [x] 运行 `pnpm actions:check`。
- [x] 在 `backend` 目录使用仓库根目录 PHP 运行 `capability:audit`。
- [x] 在 `backend` 目录使用仓库根目录 PHP 运行 `arch:test`。
- [ ] 若进入提交阶段，按仓库规则 9 运行 `pnpm gate:all`，不继承历史通过结论。

---

## Execution Log

### Step 1 Completed

Modified:

- `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`

Changes:

- 单条和批量测试改为断言 `notification-read-<id>` 稳定键。
- 增加 5xx 后同键重试测试。
- 增加单条和批量 422 契约错误保护测试。

Verification:

- RED：3 个稳定键断言因调用缺少第三参数而失败；422 保护测试保持通过。

### Step 2 Completed

Modified:

- `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`

Changes:

- 增加单条请求未完成时点击“全部标记已读”的并发入口测试。

Verification:

- RED：实际发出 2 个 POST，而期望只发出 1 个。

### Step 3 Completed

Modified:

- `frontend/src/modules/platform/api/notifications.ts`

Changes:

- 由不可变通知编号生成 `notification-read-<id>` 并传给 `resourcePost`。

Verification:

- 稳定键、批量不同键、重试同键和 422 测试均通过；仅 Step 2 的入口互斥测试仍按预期失败。

### Step 4 Completed

Modified:

- `frontend/src/modules/platform/pages/NotificationsPage.vue`

Changes:

- 批量入口检查 `marking`，并在单条请求进行中禁用批量按钮。

Verification:

- `NotificationAuditWorkspace.spec.ts`：29 tests passed。

### Step 5 Completed

Modified:

- `frontend/tests/e2e/real/full-audit-defect-closure.spec.ts`
- `scripts/audit/run-api-db-probes.cjs`

Changes:

- 登记 BUG-0235 acceptance、真实 API/数据库准备、单条已读、批量两条、同键重放、审计唯一性和未读筛选闭环。
- 静态 registry 已能加载 BUG-0235。

Verification:

- `node --check scripts/audit/run-api-db-probes.cjs`：通过。
- `vue-tsc -b`：通过。
- Playwright real 配置 collection：成功列出 `BUG-0235 branch1 notification-read-idempotency`。
- 真实运行：`BLOCKED`，当前环境未提供运行标志、夹具清单和合成安装员凭据。

### Step 6 Completed

Modified:

- `docs/plans/2026-12-30-bug-0235-notification-read-idempotency-implementation-plan.md`
- `frontend/tests/unit/platformWorkspaces.spec.ts`

Changes:

- 按用户确认加入 Plan Adjustment，并同步旧组件测试的第三参数。
- 按实际结果更新 Changed Files Tracking、验证清单和本执行日志。

Verification:

- `platformWorkspaces.spec.ts`：8 tests passed。
- 完整 `pnpm test:unit`：154 files / 1679 tests passed。
- `pnpm lint`：通过。
- `pnpm typecheck`：通过。
- `VITE_API_MODE=http pnpm --dir frontend build`：通过。
- `openapi-lint`、`openapi:validate`、`openapi:check`、`actions:check`：通过。
- `capability:audit`、`arch:test`：通过；仅有仓库既有非阻断警告。
- 后端 `NotificationAuditWorkspaceTest.php` 与 `IdempotentCommandHttpTest.php`：14 tests / 104 assertions passed。
- `pnpm gate:all`：`NOT RUN`，本任务未进入提交阶段。

---

## Plan Adjustment

### Adjustment 1：同步旧通知组件测试

- 原计划：只更新 `frontend/tests/unit/NotificationAuditWorkspace.spec.ts` 中对通知已读请求的组件断言。
- 新发现：`frontend/tests/unit/platformWorkspaces.spec.ts` 还有一份旧通知页面测试，同样断言 `resourcePost` 只收到路径和请求体；生产代码正确增加稳定键后，该断言导致完整前端单测失败。
- 为什么需要调整：该测试描述的是同一页面行为，必须与当前契约一致；否则全量单测无法通过。
- 新增修改范围：只修改 `frontend/tests/unit/platformWorkspaces.spec.ts` 的期望参数，加入 `{ idempotencyKey: 'notification-read-9' }`。不修改生产代码、不改变实现方案。
- 状态：用户已确认，继续执行。
