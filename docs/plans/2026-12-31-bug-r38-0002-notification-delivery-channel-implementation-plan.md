# Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` after approval. Steps use checkbox (`- [ ]`) syntax for tracking. Coding has not started.

**Feature:** BUG-R38-0002 通知投递台账的 `UNCONFIGURED` 渠道契约与重试语义。

**Goal:** 让投递管理如实展示默认 provider 产生的 `UNCONFIGURED / FAILED / NO_PROVIDER_CONFIGURED` 台账，并允许这类“尚未绑定渠道”的失败记录在 provider 配置后安全重试，同时保持模板渠道只有 `IN_APP / EMAIL / WECHAT_WORK`。

**Architecture:** 把“模板可选择的渠道”和“投递台账记录的最新尝试渠道”建模为两个契约概念。OpenAPI 与生成类型保持单一来源；Engagement 只通过 Platform 的投递账本契约更新记录，不直接写表。已绑定具体渠道的记录继续禁止跨渠道重试，只有 `UNCONFIGURED` 哨兵可在真实 provider 出现后重新解析渠道。

**Tech Stack:** Laravel 13、PHP 8.4、PHPUnit、OpenAPI 3.1、Vue 3、TypeScript、Pinia、Element Plus、Vitest、Playwright。

**Baseline:** 源码 `41e84e4d`。调查阶段未修改业务代码；工作树已有审计报告修改和 `.scratch-deploy-41e84e4d/` 未跟踪目录，执行时不得覆盖或清理它们。

**Spec:** `docs/testing/后台管理系统全量测试与缺陷审计报告.md` 中 BUG-R38-0002、本轮 Impact Map 与 Mini Plan、仓库 `AGENTS.md`。

**Status:** IMPLEMENTED — focused and real-browser verification passed; real external provider delivery remains `NOT RUN`.

## Global Constraints

- 只修复 BUG-R38-0002 及其直接重试链路，不扩展到其他审计遗留项。
- TDD where practical：先写会因旧解码器、旧 OpenAPI 枚举和旧渠道匹配规则失败的测试，再实施最小修改。
- OpenAPI 3.1 是 API 事实源；契约、生成类型、前端解码器和测试必须在同一变更中同步。
- `notification_deliveries` 仍只有 Platform 一个写方；Engagement 只能调用 `NotificationDeliveryLedger` 契约。
- 不修改数据库表结构，不重写 49 条历史记录，不删除或伪造失败事实。
- `UNCONFIGURED` 只能进入投递台账契约，不能成为模板可创建渠道。
- 已绑定 `IN_APP / EMAIL / WECHAT_WORK` 的记录不得静默改投到另一渠道。
- 不改变授权、路由、能力码、页面动作、菜单或数据范围。
- 不修改全局 `errorCopy()`、通知生成、收件箱已读、公告审批发布或 Reporting 的 `UNCONFIGURED` 状态；仅允许通知管理页对本地契约错误提供安全诊断，并修正 `DataTable` 在 `error` 存在时仍展示“0 条/无匹配”的错误态。
- 不新增通用运行时 OpenAPI 验证框架，不为未来渠道提前抽象。
- 测试仅使用合成数据和明确标记的测试 provider；真实 provider 未配置时必须记为 `NOT RUN`。
- 执行过程中若发现影响范围扩大或计划不准确，停止 Coding，新增 Plan Adjustment 并等待确认。
- 每完成一个 Step，更新 Changed Files Tracking 和 Execution Log；未执行的检查不得写成 PASS。

---

## 1. Goal

### 1.1 本次修改目标

1. 投递管理 API 的 `channel` 契约明确允许 `UNCONFIGURED`，同时模板 API 仍只允许三种可创建渠道。
2. 前端投递列表接受并展示 `UNCONFIGURED`，显示为“未配置渠道”；模板创建、模板解码和模板表单仍不接受该值。
3. 默认 provider 产生的 `UNCONFIGURED / FAILED / NO_PROVIDER_CONFIGURED` 记录可在投递管理列表、状态筛选、查询和分页中正常显示。
4. 当 provider 仍是默认不可用实现时，重试继续如实返回 `FAILED / UNCONFIGURED / NO_PROVIDER_CONFIGURED`，不伪造成功。
5. 当 provider 从 `UNCONFIGURED` 变为具体渠道后，旧失败记录可以重试；首次真实尝试完成后，由 Platform 账本把最新渠道更新为实际渠道。
6. 同一幂等键重放不再次调用 provider；已发送记录或已绑定具体渠道的跨渠道重试仍被拒绝。
7. 契约错误不能再被压成无诊断信息的通用系统错误；请求失败时表格不得同时把未知数据量显示成“0 条”或“没有匹配”。

### 1.2 不包含的内容

- 不把 `UNCONFIGURED` 加入模板渠道联合类型、模板表单选项或模板请求体。
- 不改变后端默认 provider 的失败语义，不把未发送记录改成 `SENT`。
- 不把历史 `UNCONFIGURED` 行迁移成 NULL、邮件或站内渠道。
- 不新增逐次投递尝试表，不重构现有最新状态账本。
- 不改变模板派发使用模板渠道的规则。
- 不调整投递列表的权限、数据范围、筛选字段或分页协议。
- 不改变页面现有 per-row 重试幂等键策略。
- 不把任意未知渠道字符串透传为合法值。
- 不改变全局 `errorCopy()` 的文案策略，也不为其他页面增加领域特定诊断；`DataTable` 只修正“有 error 时不展示虚假空态和总数”的通用事实边界。
- 不验证真实邮件或企业微信外发；环境没有真实 provider 时该部分保持 `NOT RUN`。

### 1.3 成功标准

- `NotificationTemplate.channel` 的 OpenAPI 与前端类型仍为 `IN_APP | EMAIL | WECHAT_WORK`。
- `NotificationDelivery.channel` 的 OpenAPI 与前端类型为 `IN_APP | EMAIL | WECHAT_WORK | UNCONFIGURED`。
- 真实默认失败台账在投递管理中显示“未配置渠道”“失败”和 `NO_PROVIDER_CONFIGURED`，不再触发契约异常或显示虚假空列表。
- `demo.admin` 与 `demo.hr` 可执行投递状态筛选、查询、分页和重试入口；无权限角色仍不可访问。
- 默认 provider 下重试只增加一次真实尝试；同键重放不增加 `attempts`、不新增投递行、不再次调用 provider。
- provider 切换为具体渠道后，旧 `UNCONFIGURED` 记录可重试，响应与数据库中的最新渠道一致。
- 已绑定具体渠道的记录不能通过重试静默切换渠道。
- 若响应仍违反契约，页面显示安全的字段级诊断，而不是通用系统错误；表格只显示错误和重试，不再同时宣称“共 0 条”或“没有匹配”。
- 相关后端测试、前端单元测试、OpenAPI 生成/检查、TypeScript、Lint、构建和真实浏览器闭环均有实际结果。

---

## 2. Current Understanding

### 2.1 当前实现方式

1. `NotificationsPage.vue` 的“投递管理”调用 `listNotificationDeliveries()`，请求 `GET /v1/notifications/deliveries`。
2. Platform 的 `NotificationAdminController::deliveries()` 直接投影 `notification_deliveries`，状态筛选和分页由服务端完成。
3. 投递台账有两条生产路径：
   - 模板派发和模板重试把 `notification_templates.channel` 写入台账，值只能是 `IN_APP / EMAIL / WECHAT_WORK`。
   - 公告、工资条、报表等业务通知通过 `NotificationService` 和 `ExternalNotificationChannel` 写入台账；默认 `UnavailableExternalNotificationChannel::channel()` 返回 `UNCONFIGURED`。
4. 前端 `notifications.ts` 当前用同一个 `NotificationChannel` 表示模板渠道和投递渠道，`channel()` 解码器只接受三种模板渠道。
5. `deliveryOf()` 对每条投递调用 `channel(row.channel)`。默认失败记录第一行就抛出 `ApiError`，`loadDeliveries()` 捕获后清空 `deliveries` 并显示通用错误。
6. OpenAPI 的 `NotificationDelivery.channel` 同样只声明三种值，因此当前不一致同时存在于后端运行时输出、OpenAPI 和前端解码器。
7. 页面已有稳定的逐行重试键：第一次失败或响应异常时保留原键，成功解码后删除；相同键重放由后端幂等命令账本处理。
8. 重试路由由 `NotificationAdminController::retryThroughOwningModule()` 委托给 Engagement。它和 `NotificationService::retryDelivery()` 都调用 `supportsChannel()`。
9. `supportsChannel()` 当前只比较已存渠道与当前 provider 渠道是否完全相等。默认实现下 `UNCONFIGURED` 可重试；provider 改成具体渠道后，旧 `UNCONFIGURED` 记录会得到 `409 NOTIFICATION_CHANNEL_MISMATCH`。
10. `NotificationDeliveryLedger::complete()` 当前只更新状态、次数、receipt 和错误信息，不更新最新渠道。`UNCONFIGURED` 记录即使改用具体 provider 重试，记录也不会反映本次实际渠道。
11. `loadDeliveries()` 捕获契约错误后调用 `platformErrorCopy()`；后者把本地 `INTERNAL/502` 契约错误统一映射为通用文案。`DataTable` 同时仍渲染 `共 0 条`、分页和无匹配空态，导致失败请求被误读成“查询成功但没有数据”。

### 2.2 涉及模块

- OpenAPI：`docs/openapi/openapi.yaml`
- 生成类型：`frontend/src/generated/api.ts`
- 前端通知 API：`frontend/src/modules/platform/api/notifications.ts`
- 投递管理页面：`frontend/src/modules/platform/pages/NotificationsPage.vue`
- 共享错误态展示：`frontend/src/components/DataTable.vue`
- Engagement 通知与重试：`backend/app/Modules/Engagement/Services/NotificationService.php`
- Platform 投递账本契约与实现：
  - `backend/app/Modules/Platform/Contracts/NotificationDeliveryLedger.php`
  - `backend/app/Modules/Platform/Services/EloquentNotificationDeliveryLedger.php`
- 重试委托入口：`backend/app/Modules/Platform/Http/Controllers/NotificationAdminController.php`
- 前端测试：`frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- 共享表格契约测试：`frontend/tests/unit/dataTableContract.spec.ts`
- 后端特性测试：`backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php`
- OpenAPI 契约测试：`backend/tests/Contract/OpenApiSchemaContractTest.php`

### 2.3 数据流与调用链

```text
公告/工资条/报表业务事件
  -> Engagement NotificationService.notify()
  -> ExternalNotificationChannel.channel()
  -> 默认返回 UNCONFIGURED
  -> Platform NotificationDeliveryLedger.reserve()
  -> notification_deliveries

模板派发
  -> NotificationAdminController.dispatch()
  -> notification_templates.channel
  -> notification_deliveries

投递管理
  -> GET /v1/notifications/deliveries
  -> NotificationAdminController.deliveries()
  -> frontend listNotificationDeliveries()
  -> deliveryOf() / channel()
  -> NotificationsPage.deliveries[]

重试
  -> POST /v1/notifications/deliveries/{id}/retry
  -> NotificationAdminController.retryThroughOwningModule()
  -> NotificationDeliveryRetry.supportsChannel()
  -> Engagement NotificationService.retryDelivery()
  -> ExternalNotificationChannel.send()
  -> Platform NotificationDeliveryLedger.complete()
```

### 2.4 已确认的影响范围

- 直接影响投递管理列表的解码、渠道标签和 `UNCONFIGURED` 的 OpenAPI 契约。
- 直接影响契约错误的页面诊断和共享表格在错误态下的总数/空态展示。
- 直接影响 Engagement 业务通知从“无 provider”切换到“具体 provider”后的重试路由和账本渠道更新。
- 模板管理只受影响于类型边界：必须证明 `UNCONFIGURED` 不会泄漏到模板创建和模板解码。
- 通知生成、收件箱、已读、公告审批、路由权限和数据库结构不受影响。

### 2.5 报告覆盖与处置边界

- **BUG-R38-0002：** 本次完整覆盖，包括 OpenAPI/后端/前端契约、真实台账展示、筛选/查询/分页、重试、provider 切换、幂等和可诊断错误态。
- **R37 BUG-0235：** 报告已确认在部署 `41e84e4d` 修复；本次只保留其现有通知已读测试，不重复修改或重算为缺陷。
- **`pint --test` 与 `AccessReviewEndpointTest`：** 报告归类为仓库既有工作树状态问题，不是 BUG-R38-0002 的因果链；本次不修改，执行验证时单独记录实际状态。
- **三个详情路由 `UNVERIFIED`、报表订阅软删除语义 `UNVERIFIED`：** 不是本轮确认缺陷，也没有证据指向通知投递契约；本次不扩围。
- **大量 `NOT_TESTED / NOT_RUN`：** 不能由本次聚焦验证推断为通过；只有本计划明确列出的闭环可以记 PASS，其余保持原状态。

---

## 3. Implementation Steps

### Step 1

#### Target

修改目标：

- 测试：`frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- 测试：`frontend/tests/unit/dataTableContract.spec.ts`
- 测试：`backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php`
- 测试：`backend/tests/Contract/OpenApiSchemaContractTest.php`

#### Current Behavior

- 前端测试只覆盖 `IN_APP` 投递；`UNCONFIGURED` 会触发契约错误。
- 当前错误态测试只断言通用错误出现，没有断言未知总数不会被显示为 0，也没有证明契约错误带有可诊断字段。
- 后端默认 provider 测试只断言 `FAILED / NO_PROVIDER_CONFIGURED`，没有断言投递渠道和重试后的渠道切换。
- 没有测试保证 `UNCONFIGURED` 只属于投递台账而不属于模板渠道。

#### Change

- [ ] 在前端 API 解码测试中加入真实失败记录，断言 `listNotificationDeliveries()` 保留 `UNCONFIGURED / FAILED / NO_PROVIDER_CONFIGURED`。
- [ ] 在页面组件测试中加载一条 `UNCONFIGURED` 记录，断言渠道列显示“未配置渠道”、状态显示“失败”、错误原因可见且不再显示通用错误。
- [ ] 在页面组件测试中返回一个真正未声明的渠道，断言错误包含安全的字段诊断“通知渠道”，且表格不同时显示“共 0 条”“没有匹配的投递记录”。
- [ ] 在 `dataTableContract.spec.ts` 中挂载 `error` 非空、`total=49`、空行的表格，断言仍显示错误与重试，但不显示总数、分页和空态标题。
- [ ] 在模板解码测试中明确断言 `listNotificationTemplates()` 拒绝 `UNCONFIGURED`，防止两个契约再次合并。
- [ ] 在 Engagement 默认 provider 测试中断言数据库与列表 API 的渠道都是 `UNCONFIGURED`。
- [ ] 新增“默认 provider 失败 → 替换为返回 `EMAIL` 的测试 provider → 带键重试”的特性测试，断言：
  - 首次响应为 200、`status=SENT`、`attempts=2`、`channel=EMAIL`；
  - 数据库同一行更新为 `EMAIL`，没有新增投递行；
  - 相同幂等键重放返回原响应且 provider 调用次数不增加；
  - 已发送记录使用新键重试返回 `409 DELIVERY_ALREADY_SENT`。
- [ ] 在同一特性测试中覆盖“`UNCONFIGURED → EMAIL` 的首次真实尝试失败”：确认行渠道更新为 `EMAIL`；随后当前 provider 切为 `WECHAT_WORK` 时必须返回 `409 NOTIFICATION_CHANNEL_MISMATCH`，证明失败尝试也完成渠道绑定，不能反复漂移。
- [ ] 在 OpenAPI 契约测试中断言：
  - `NotificationDelivery.channel` 包含 `UNCONFIGURED`；
  - `NotificationTemplate.channel` 不包含 `UNCONFIGURED`。

核心测试形状：

```ts
const delivery = {
  id: 49,
  template_code: 'IN_APP_UNCONFIGURED',
  recipient_user_id: 7,
  channel: 'UNCONFIGURED',
  status: 'FAILED',
  attempts: 1,
  last_error: 'NO_PROVIDER_CONFIGURED',
  sent_at: null,
}

await expect(listNotificationDeliveries({ page: 1, pageSize: 20 }))
  .resolves.toEqual(expect.objectContaining({
    items: [expect.objectContaining({
      channel: 'UNCONFIGURED',
      status: 'FAILED',
      lastError: 'NO_PROVIDER_CONFIGURED',
    })],
  }))
```

```php
$channel = new ReceiptNotificationChannel(
    [NotificationReceipt::delivered('email-retry-receipt')],
    'EMAIL',
);
$this->app->instance(ExternalNotificationChannel::class, $channel);

$this->postJson('/v1/notifications/deliveries/'.$deliveryId.'/retry', [], [
    'Idempotency-Key' => 'notification-unconfigured-retry',
])
    ->assertOk()
    ->assertJsonPath('data.channel', 'EMAIL')
    ->assertJsonPath('data.status', 'SENT')
    ->assertJsonPath('data.attempts', 2);
```

测试文件中的现有 `ReceiptNotificationChannel` 增加可选的构造参数
`string $channel = 'LOG_STUB'`，并让 `channel()` 返回该参数；既有调用不传第二参数时行为不变。不要引入未定义的测试类。

#### Reason

测试必须分别固定生产者、契约和消费者行为。只测试一个“允许 UNCONFIGURED”的解码分支，无法证明默认 provider 的真实写入、模板边界、账本渠道更新和幂等重放都正确。

#### Risk

- 新测试在实施前应当失败；不要为了先变绿而提前放宽类型或解码器。
- 测试 provider 只能使用明确合成实现，不能写成生产配置或伪造真实送达证据。

#### Verification

执行：

```powershell
cd frontend
pnpm exec vitest run tests/unit/NotificationAuditWorkspace.spec.ts
```

预期：

- `UNCONFIGURED` API/页面测试因当前 `channel()` 拒绝该值而 FAIL。
- 未声明渠道的诊断与 `DataTable` 错误态测试因当前仍显示通用文案和虚假空态而 FAIL。
- 模板拒绝测试和已有回归可能保持 PASS。

执行：

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor\bin\phpunit tests\Feature\Engagement\NotificationDeliveryAndRevocationTest.php
..\.tools\php\php.exe -d memory_limit=1G vendor\bin\phpunit tests\Contract\OpenApiSchemaContractTest.php
```

预期：

- 默认 provider 到 `EMAIL` 的重试测试因当前 `NOTIFICATION_CHANNEL_MISMATCH` 或渠道未更新而 FAIL。
- OpenAPI 投递渠道断言因 schema 缺少 `UNCONFIGURED` 而 FAIL。

---

### Step 2

#### Target

修改目标：

- `docs/openapi/openapi.yaml`
- `frontend/src/generated/api.ts`（由生成器修改，不手工编辑）

#### Current Behavior

- `NotificationTemplate.channel` 与 `NotificationDelivery.channel` 都使用相同的三值枚举。
- 生成的前端类型也把投递渠道限制为三值，无法为穷尽标签和运行时白名单提供正确依据。

#### Change

- [ ] 只修改 `NotificationDelivery.channel`：

```yaml
channel:
  type: string
  enum: [IN_APP, EMAIL, WECHAT_WORK, UNCONFIGURED]
  description: >
    Latest delivery route recorded for this ledger row. UNCONFIGURED means no
    provider could be resolved for the attempt and is not a creatable template
    channel; last_error carries the stable failure reason.
```

- [ ] 保持 `NotificationTemplate.channel` 为：

```yaml
channel: { type: string, enum: [IN_APP, EMAIL, WECHAT_WORK] }
```

- [ ] 不新增 operation、权限、查询参数或 schema 文件。
- [ ] 从仓库根目录运行既有生成器更新 `frontend/src/generated/api.ts`。

#### Reason

OpenAPI 当前也描述了服务端不会遵守的契约。只修改手写 TypeScript 联合类型会继续留下第二事实源；通过生成类型可以复用现有契约链路，并让后续枚举变化进入编译期检查。

#### Risk

- 生成器可能重排或格式化其他内容；若差异超出通知渠道类型，停止并检查生成器版本与工作树，不得顺手提交无关生成差异。
- 不把 `UNCONFIGURED` 写入模板 schema，否则会扩大非法输入面。

#### Verification

执行：

```powershell
pnpm openapi:generate
pnpm openapi:check
pnpm openapi:lint
pnpm openapi:validate
```

预期：

- 生成命令成功。
- `openapi:check` PASS，生成文件与规范一致。
- Lint/Validate 无新增错误；原有 warning 数量按执行前基线比较，不将既有 warning 误报为本次引入。
- OpenAPI 契约测试中“投递包含、模板不包含”的断言转为 PASS。

---

### Step 3

#### Target

修改目标：

- `backend/app/Modules/Engagement/Services/NotificationService.php`
- `backend/app/Modules/Platform/Contracts/NotificationDeliveryLedger.php`
- `backend/app/Modules/Platform/Services/EloquentNotificationDeliveryLedger.php`
- 关联检查：`backend/app/Modules/Platform/Http/Controllers/NotificationAdminController.php`

#### Current Behavior

- `NotificationService::supportsChannel()` 只允许已存渠道与当前 provider 渠道完全相等。
- `NotificationDeliveryLedger::complete()` 不接收本次实际渠道，重试不会更新台账中的 `channel`。
- Platform 控制器已经统一通过 `NotificationDeliveryRetry.supportsChannel()` 判断，不需要新增第二套规则。

#### Change

- [ ] 在 `NotificationService` 中把 `UNCONFIGURED` 定义为“尚未绑定具体渠道”的哨兵：

```php
private const UNCONFIGURED = 'UNCONFIGURED';

public function supportsChannel(string $channel): bool
{
    return $channel === self::UNCONFIGURED
        || hash_equals($this->external->channel(), $channel);
}
```

- [ ] 保持具体渠道的严格匹配：例如台账为 `EMAIL`、当前 provider 为 `WECHAT_WORK` 时仍返回 false，并由 Platform 控制器返回 `NOTIFICATION_CHANNEL_MISMATCH`。
- [ ] 扩展 Platform 账本契约：

```php
public function complete(
    int $deliveryId,
    string $claimToken,
    NotificationReceipt $receipt,
    string $channel,
): ?NotificationDeliveryRecord;
```

- [ ] 在 `EloquentNotificationDeliveryLedger::complete()` 的同一原子更新中写入 `'channel' => $channel`。这仍由 Platform 唯一写方执行。
- [ ] `NotificationService::attempt()` 在 provider 调用完成后，把 `$this->external->channel()` 传给 `complete()`：

```php
return $ledger->complete(
    $claimed->id,
    $claimToken,
    $receipt,
    $this->external->channel(),
);
```

- [ ] 不修改 `NotificationAdminController::retryThroughOwningModule()` 的委托边界，只确认它通过统一契约获得新语义。
- [ ] 不新增数据库迁移，不回填历史行；历史 `UNCONFIGURED` 只在真实重试完成时自然进入最新状态。

#### Reason

`UNCONFIGURED` 不代表某个可切换的具体渠道，而表示首次尝试时没有 provider。允许它重新解析渠道，才能满足“配置 provider 后处理旧失败记录”；具体渠道仍必须锁定，避免把已向邮件通道尝试过的记录静默改投到企业微信并产生重复或隐私风险。

#### Risk

- `notification_deliveries` 行表示最新投递状态，不是逐次尝试历史。更新 `channel` 与现有覆盖 `status / attempts / last_error` 的语义一致；不能借此扩建第二张历史表。
- 如果 provider 在 check 与 send 之间动态变化，可能出现渠道不一致；当前 provider 是进程级稳定绑定，不新增动态配置机制。
- `complete()` 签名变化必须同步所有调用点；当前生产调用点只有 `NotificationService::attempt()`，由 PHPStan 和全仓引用检查确认。

#### Verification

执行：

```powershell
cd backend
..\.tools\php\php.exe -d memory_limit=1G vendor\bin\phpunit tests\Feature\Engagement\NotificationDeliveryAndRevocationTest.php
..\.tools\php\php.exe -d memory_limit=1G vendor\bin\phpunit tests\Feature\Platform\NotificationDeliveryTest.php
```

预期：

- 默认 provider 仍记录 `FAILED / UNCONFIGURED / NO_PROVIDER_CONFIGURED`。
- `UNCONFIGURED → EMAIL` 重试成功并把同一行更新为 `EMAIL`。
- 同键重放不再次调用 provider。
- 具体渠道不匹配的既有 `NOTIFICATION_CHANNEL_MISMATCH` 测试继续 PASS。
- 模板派发的幂等、失败重试和已发送保护测试继续 PASS。

---

### Step 4

#### Target

修改目标：

- `frontend/src/modules/platform/api/notifications.ts`
- `frontend/src/modules/platform/pages/NotificationsPage.vue`
- `frontend/src/components/DataTable.vue`

#### Current Behavior

- 一个 `NotificationChannel` 同时用于模板、模板创建请求、投递记录和页面标签。
- `channel()` 解码器拒绝 `UNCONFIGURED`。
- 页面用一个 `channelLabel()` 同时渲染模板行和投递行，无法表达“模板不允许、投递允许”的差异。
- 本地 `contractError()` 只有通用 `INTERNAL/502` 身份；页面把它映射成通用系统错误。`DataTable` 在 `error` 存在时仍渲染总数、分页和空态标题。

#### Change

- [ ] 从已生成的 OpenAPI 类型取得两个渠道类型，不继续手工复制枚举：

```ts
import type { components } from '@/generated/api'

export type NotificationTemplateChannel =
  components['schemas']['NotificationTemplate']['channel']
export type NotificationDeliveryChannel =
  components['schemas']['NotificationDelivery']['channel']
```

- [ ] 分别建立穷尽白名单：

```ts
const templateChannels: Record<NotificationTemplateChannel, true> = {
  IN_APP: true,
  EMAIL: true,
  WECHAT_WORK: true,
}

const deliveryChannels: Record<NotificationDeliveryChannel, true> = {
  IN_APP: true,
  EMAIL: true,
  WECHAT_WORK: true,
  UNCONFIGURED: true,
}
```

- [ ] 提供 `templateChannel()` 与 `deliveryChannel()` 两个解码函数，并通过 `Object.prototype.hasOwnProperty.call()` 检查白名单。
- [ ] 让通知 API 的本地 `contractError(field)` 保留安全诊断元数据：

```ts
function contractError(field: string): never {
  throw new ApiError('INTERNAL', `服务端返回的数据不符合契约：${field}。`, {
    status: 502,
    details: { reason: 'RESPONSE_CONTRACT_MISMATCH', field },
  })
}
```

- [ ] 在通知页面增加仅供通知管理命令使用的错误转换；未知服务错误仍复用 `platformErrorCopy()`：

```ts
function notificationErrorCopy(error: unknown): string {
  if (error instanceof ApiError && error.serverReason === 'RESPONSE_CONTRACT_MISMATCH') {
    const field = typeof error.details.field === 'string' ? error.details.field : '通知数据'
    return `通知数据格式与当前页面版本不一致（${field}），请刷新页面后重试。`
  }
  return platformErrorCopy(error)
}
```

- [ ] 把 `loadDeliveries()`、`loadTemplates()`、`retryDelivery()`、模板/派发保存和两个管理 picker 的 catch 从 `platformErrorCopy()` 改为 `notificationErrorCopy()`；收件箱自己的错误处理保持不变。
- [ ] `NotificationTemplate.channel` 与 `createNotificationTemplate()` 请求体使用 `NotificationTemplateChannel`。
- [ ] `NotificationDelivery.channel` 与 `deliveryOf()` 使用 `NotificationDeliveryChannel`。
- [ ] 页面模板草稿和模板表单继续使用 `NotificationTemplateChannel`，选项仍只有站内、邮件、企业微信。
- [ ] 页面把渠道标签拆为：

```ts
const templateChannelLabel = (value: NotificationTemplateChannel) => ({
  IN_APP: '站内',
  EMAIL: '邮件',
  WECHAT_WORK: '企业微信',
})[value]

const deliveryChannelLabel = (value: NotificationDeliveryChannel) => ({
  IN_APP: '站内',
  EMAIL: '邮件',
  WECHAT_WORK: '企业微信',
  UNCONFIGURED: '未配置渠道',
})[value]
```

- [ ] `deliveryRows` 使用 `deliveryChannelLabel()`，`templateRows` 使用 `templateChannelLabel()`。
- [ ] 保留现有 `loadDeliveries()` 的 generation、错误和重试键逻辑，只替换管理错误的本地转换。
- [ ] 在 `DataTable` 中，当 `error` 非空时隐藏视觉隐藏分页说明、空态标题和底部分页；保留错误提示与重试按钮。没有 `error` 时现有加载、空态和分页行为不变。

#### Reason

这两个值集合具有不同的业务约束。拆分类型可以从源头阻止 `UNCONFIGURED` 进入模板表单和模板写请求；使用生成类型与穷尽映射可以让未来 OpenAPI 渠道变化在编译期暴露。安全字段诊断与无虚假空态的表格则保证即使发生下一次契约漂移，管理员仍能判断是数据为空还是页面/服务契约不一致。

#### Risk

- 页面仍保留严格解码；未知字符串必须继续触发契约错误，不能改成宽松展示。
- 生成类型若未先更新，前端编译会失败；因此本 Step 必须在 Step 2 后执行。
- 不把标签映射移到通用 UI 工具或全局字典，避免超出本次范围。
- `DataTable` 是所有页面共用原语，修改只限 `error` 存在时的展示事实，不改变请求、分页事件、加载态或无错误时的空态。
- 诊断只暴露页面定义的字段名，不透传服务端 message、请求体或敏感值。

#### Verification

执行：

```powershell
cd frontend
pnpm exec vitest run tests/unit/NotificationAuditWorkspace.spec.ts
pnpm exec vitest run tests/unit/dataTableContract.spec.ts
pnpm run typecheck
pnpm run lint
```

预期：

- `UNCONFIGURED` API 与页面测试 PASS。
- 未声明渠道显示安全诊断，且错误态不再显示“0 条/无匹配”。
- 模板解码仍拒绝 `UNCONFIGURED`。
- 模板表单仍只能提交三种渠道。
- 类型检查与 Lint PASS。

---

## 4. Changed Files Tracking

| File | Action | Reason |
| ---- | ------ | ------ |
| `docs/plans/2026-12-31-bug-r38-0002-notification-delivery-channel-implementation-plan.md` | Add | 创建并更新正式执行计划、实际变更记录和验证结果 |
| `docs/openapi/openapi.yaml` | Modify | 仅扩展 `NotificationDelivery.channel` 为四值并说明哨兵语义 |
| `frontend/src/generated/api.ts` | Modify | 由现有生成器同步投递渠道联合类型 |
| `backend/app/Modules/Engagement/Services/NotificationService.php` | Modify | 允许 `UNCONFIGURED` 重绑，提交实际尝试渠道 |
| `backend/app/Modules/Platform/Contracts/NotificationDeliveryLedger.php` | Modify | 为 `complete()` 增加实际渠道参数 |
| `backend/app/Modules/Platform/Services/EloquentNotificationDeliveryLedger.php` | Modify | 在原子完成更新中写入实际渠道 |
| `frontend/src/modules/platform/api/notifications.ts` | Modify | 分离模板/投递生成类型与严格解码，附带安全契约元数据 |
| `frontend/src/modules/platform/pages/NotificationsPage.vue` | Modify | 显示“未配置渠道”，管理错误使用安全字段诊断 |
| `frontend/src/components/DataTable.vue` | Modify | 有错误时隐藏未知总数、分页和空态文案 |
| `backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php` | Modify | 增加默认列表、provider 重绑、幂等和失败渠道锁定回归 |
| `backend/tests/Contract/OpenApiSchemaContractTest.php` | Modify | 锁定投递四值、模板三值契约 |
| `frontend/tests/unit/NotificationAuditWorkspace.spec.ts` | Modify | 锁定投递解码/展示、模板拒绝和安全契约诊断 |
| `frontend/tests/unit/dataTableContract.spec.ts` | Modify | 锁定错误态不冒充零数据 |

执行过程中只更新实际修改的文件；任何未列出的文件出现变更时，先暂停并记录 Plan Adjustment。

---

## 5. Verification Checklist

### 主流程

- [x] 默认 provider 创建的业务通知仍产生 `FAILED / UNCONFIGURED / NO_PROVIDER_CONFIGURED`。
- [x] `GET /v1/notifications/deliveries` 返回这些记录，不再违反 OpenAPI。
- [x] 投递管理展示“未配置渠道”“失败”和 `NO_PROVIDER_CONFIGURED`。
- [x] 真正违反契约的响应显示安全的字段级诊断，不再只显示通用系统错误。
- [x] 错误态只显示错误和重试，不显示“共 0 条”、分页或“没有匹配的投递记录”。
- [x] 真实浏览器中 `demo.admin` 与 `demo.hr` 均能看到数据库当前总数和正确分页。

### 关联流程

- [x] 投递状态筛选、查询和分页继续调用同一 API 并正确刷新。
- [x] 默认 provider 下重试只增加一次真实尝试，状态仍为失败。
- [x] 同幂等键重放不增加 `attempts`、不新增投递行、不再次调用 provider。
- [x] provider 从 `UNCONFIGURED` 切换为具体渠道后，旧失败记录可重试并更新最新渠道。
- [x] 已绑定具体渠道的记录跨渠道重试仍返回 `409 NOTIFICATION_CHANNEL_MISMATCH`。
- [x] 已发送记录的新键重试仍返回 `409 DELIVERY_ALREADY_SENT`。
- [x] 模板表单、模板创建请求和模板解码均不接受 `UNCONFIGURED`。
- [x] 无权限角色仍返回 403，页面不发起管理列表请求。

### 边界情况

- [x] `channel` 缺失、为空或为未声明字符串时仍拒绝解码。
- [x] `last_error` 为 `NO_PROVIDER_CONFIGURED` 时原样展示，不改写成成功或普通网络错误。
- [x] provider 仍返回 `UNCONFIGURED` 时，重试记录保持 `UNCONFIGURED`，不能产生虚假的具体渠道。
- [x] 旧 `UNCONFIGURED` 记录首次真实重试失败时，也更新为本次实际尝试渠道，后续不得静默切到第三渠道。
- [x] 历史行不迁移；没有真实重试前数据库值保持 `UNCONFIGURED`。

### Test

- [x] `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- [x] `frontend/tests/unit/dataTableContract.spec.ts`
- [x] `backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php`
- [x] `backend/tests/Feature/Platform/NotificationDeliveryTest.php`
- [x] `backend/tests/Contract/OpenApiSchemaContractTest.php`
- [x] 真实浏览器投递管理闭环和必要的数据库前后断言。

### Build

- [x] `VITE_API_MODE=http pnpm run build` PASS；首次未设置该必需环境变量时按配置保护拒绝构建，设置后成功。
- [x] 无额外构建问题需要记录；保留既有 chunk-size 警告。

### Lint

- [x] `pnpm lint`
- [x] `pnpm openapi:lint`
- [x] `pnpm openapi:validate` PASS，保持既有 19 条 warning。

### Typecheck

- [x] `pnpm typecheck`

### Contract and Backend Gates

- [x] `pnpm openapi:check`
- [x] `contract:openapi-check` 对应门禁 PASS。
- [x] `frontend:typecheck` 对应门禁 PASS。
- [x] `frontend:lint` 对应门禁 PASS。
- [x] 后端 PHPStan PASS，0 errors。
- [x] `php artisan capability:audit` PASS；既有 negative-test-manifest warning 未因本次新增。
- [x] `php artisan arch:test` PASS，7 条既有 non-blocking warning，未越过 Platform 唯一写方边界。

### Evidence Rules

- [x] 真实外部邮件或企业微信送达没有 provider，保持 `NOT RUN`；未由测试 provider 结果推断为 PASS。
- [x] 本计划要求的构建、浏览器和门禁均已实际执行；`pnpm gate:all` 保持 `NOT RUN`。
- [x] 首次构建因缺少 `VITE_API_MODE=http` 被配置保护拒绝；按项目规定设置后 PASS，未把首次失败写成通过。
- [x] 本任务未扩展为完整 `pnpm gate:all`。

---

## 6. Execution Log

### Step 1 Completed

Modified:

- `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`
- `frontend/tests/unit/dataTableContract.spec.ts`
- `backend/tests/Feature/Engagement/NotificationDeliveryAndRevocationTest.php`
- `backend/tests/Contract/OpenApiSchemaContractTest.php`

Changes:

- 增加 `UNCONFIGURED` 解码/展示、模板拒绝、安全错误诊断、错误态真实性、provider 重绑和失败渠道锁定测试。

Reason:

- 先固定生产者、契约、消费者和重试边界。

Verification:

- 前端 4 个目标断言先按预期失败；后端重试测试返回 409、OpenAPI 渠道断言失败。

### Step 2 Completed

Modified:

- `docs/openapi/openapi.yaml`
- `frontend/src/generated/api.ts`

Changes:

- 投递渠道扩展为 `IN_APP / EMAIL / WECHAT_WORK / UNCONFIGURED`，模板渠道保持三值。

Reason:

- 使 OpenAPI、运行时输出和生成类型一致，并保持模板写入边界。

Verification:

- OpenAPI generate/check/lint/validate PASS；OpenAPI schema contract 33/33 PASS。

### Step 3 Completed

Modified:

- `backend/app/Modules/Engagement/Services/NotificationService.php`
- `backend/app/Modules/Platform/Contracts/NotificationDeliveryLedger.php`
- `backend/app/Modules/Platform/Services/EloquentNotificationDeliveryLedger.php`

Changes:

- `UNCONFIGURED` 可重新解析；具体渠道保持严格匹配；真实尝试完成后由 Platform 账本写入实际渠道。

Reason:

- 让旧失败记录可在 provider 配置后重试，同时阻止已绑定渠道静默切换。

Verification:

- Engagement + Platform 投递测试 20/20 PASS；PHPStan 0 errors。

### Step 4 Completed

Modified:

- `frontend/src/modules/platform/api/notifications.ts`
- `frontend/src/modules/platform/pages/NotificationsPage.vue`
- `frontend/src/components/DataTable.vue`
- `frontend/tests/unit/NotificationAuditWorkspace.spec.ts`

Changes:

- 使用生成类型拆分模板/投递渠道；投递显示“未配置渠道”；契约异常提供安全字段诊断；错误态不再显示虚假总数或空态。

Reason:

- 修复显示与状态真实性，并避免下一次契约漂移再次被表现成成功空数据。

Verification:

- 目标 Vitest 37/37 PASS；完整前端单测 154 files / 1682 tests PASS；typecheck、lint、build PASS。

### Final Verification

- 真实浏览器：`demo.admin` 与 `demo.hr` 均可读取真实台账；`demo.admin` 执行失败状态筛选、重置、第二页和重试。
- 浏览器结果：`total=49`、每页 20、首个失败记录重试后 `attempts` 从 1 增至 2，仍为 `UNCONFIGURED / FAILED / NO_PROVIDER_CONFIGURED`。
- 后端 PHPStan、capability audit、architecture test、目标 PHPUnit、OpenAPI 门禁全部 PASS。
- 真实外部邮件/企业微信送达：`NOT RUN`。
- 完整 `pnpm gate:all`：`NOT RUN`，本任务未要求。

## 7. Plan Adjustments

### Pre-execution Self-review

- **原计划：** 只修复 `UNCONFIGURED` 契约和重试，不修改错误文案及 `DataTable`。
- **新发现：** 报告把“契约错误被吞成通用文案”和“HTTP 200 但页面显示 0 条”列为实际结果与建议修复方向；只允许已知枚举通过，无法阻止下一次契约漂移再次伪装成空数据。
- **调整：** 为通知管理页的本地契约错误保留字段级安全诊断，并让共享 `DataTable` 在 `error` 存在时隐藏未知总数、分页和空态。全局 `errorCopy()` 不变。
- **补充验证：** 增加未声明渠道诊断、错误态无虚假空态，以及首次真实重试失败后渠道锁定的测试。
- **状态：** 仅更新计划文档，尚未修改业务代码；仍等待批准。
