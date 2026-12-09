# Implementation Plan

> Superpowers：本计划使用 `writing-plans`。获批后用 `executing-plans` 按步骤执行，先写失败回归，再做最小修改。Coding 和下述测试夹具调整已获批准。

**主题：** 用户管理「分配角色」的职责分离风险确认误报
**基线：** `main@f75f088e`；2026-12-09（Asia/Singapore）
**状态：** 已实现；主流程真实验收通过，未运行的扩展边界见执行记录
**技术栈：** Vue 3、TypeScript、Element Plus、Axios、Vitest、Playwright；现有 Laravel / MySQL 8.4 写入链路不变。

## 1. Goal

- **目标：** 「用户管理 → 分配角色 → 保存」收到待确认的 SoD（职责分离）响应时，只显示现有中文确认弹窗和风险清单，不先弹英文失败 Toast。
- **不包含：** 改变 422、自动确认、重算 SoD、修改授权或有效期规则、后端写入/版本/审计/会话/幂等机制、API 契约、共享弹窗、角色成员入口、数据迁移或其他页面错误提示。
- **成功标准：** 无风险时一次 PUT 成功；有风险时首次提交 `false`、收到 `422 + VALIDATION_FAILED + SOD_RISK_NOT_ACKNOWLEDGED`，不写入且不弹失败 Toast。取消保留草稿且不重发；明确确认后同一目标、草稿、版本和 `Idempotency-Key` 只重发一次，只改 `acknowledge_sod_risk` 为 `true`。成功后回显并仅记一次风险确认审计。其他错误依旧可见。

**执行约束：** 遵守 `AGENTS.md` 及所触及目录规则；只改第 4 节允许的文件；不顺手重构、提交、推送或部署。用合成数据和隔离实例验证，不回放用户提供的会话凭证。用户已授权在既有文件范围内调查验收阻塞、更新计划并继续；不得借此变更生产行为、放宽断言或增加范围外文件。需要扩范围时另行确认。

## 2. Current Understanding

1. `frontend/src/modules/platform/pages/SystemUsersPage.vue` 用 `GET /v1/users`、`GET /v1/roles` 读取用户和角色目录；「分配角色」经既有权限门控打开 `UserRoleDrawer.vue`。抽屉用 `GET /v1/users/{id}/role-bindings` 读取当前/历史绑定、授予期限、用户及目录版本，在本地维护绑定草稿、版本和原因。
2. `UserRoleDrawer.vue` 的 `save()` 校验日期、重叠、原因和版本后，将完整可写角色集合通过 `resourcePut` 提交到 `PUT /v1/users/{id}/role-bindings`，首次 `acknowledge_sod_risk: false`。`UserAdminController::replaceRoleBindings()` 从认证上下文取操作者；`UserRoleBindingService::applyReplacement()` 在事务中校验版本、授予上限和最后一位超管，依据完整生效权限集合计算累积 SoD 风险。未确认的风险在写入前产生领域 422，不等于角色或日期格式有误；不能仅凭请求断言由某个新增角色引起。
3. `frontend/src/api/resourceClient.ts` 的 `resourcePut()` 调用 `frontend/src/api/errors.ts` 的 `translateHttpError()`，后者从错误信封构建 `ApiError`，先经 `errorCopy()` 取首条字段文案并发 Toast，再抛出异常。抽屉拿到同一异常才用 `data.risks` 打开 `FormDialog`。这解释了截图中确认弹窗与英文错误 Toast 同时出现；尚未抓取现场响应或重放现场业务请求。
4. 抽屉保存 `pendingRetry`，确认后才将标记改为 `true` 并重发。后端成功后重建授权、撤销目标旧会话、记录审计；抽屉发 `saved`，父页面刷新他人角色列表和当前权限；自身角色变更则使会话过期、跳回登录。权限预览使用独立的只读接口。
5. **边界：** `RoleMembersDrawer.vue` 的 `POST /v1/roles/{id}/member-changes` 共用后端替换逻辑，但没有接管该错误的 SoD 确认弹窗；不能全局按原因静默。`api/http.ts`、其他资源请求及 `errorToast.ts` 的默认提示/去重保持不变。`docs/openapi/iam.yaml` 和 `docs/openapi/openapi.yaml` 的操作级 422 引用通用校验响应，IAM 分册另有专用 SoD 响应说明；本次不调整规范或生成物。

## 3. Implementation Steps

### Step 1

#### Target

`frontend/tests/unit/resourceClientPath.spec.ts`：Axios mock、`resourcePut` 错误转换回归。

#### Current Behavior

测试已有 GET/POST/PATCH/DELETE 路径覆盖，但没有真实 `resourcePut → translateHttpError → emitErrorToast` 回归。抽屉单测直接 mock 资源客户端，捕捉不到提前发出的全局 Toast。

#### Change

- [x] 给现有 Axios mock 增加 `const put = vi.fn()` 及返回实例的 `put`。导入 `resourcePut`、`ApiError`、`registerErrorToast`、`resetErrorToastForTests` 和 `afterEach`。现有 `beforeEach` 增加 `put.mockReset()` 和 `resetErrorToastForTests()`；追加 `afterEach(resetErrorToastForTests)`。将常量放在 `describe` 之前，测试放在现有 `describe` 内。

```ts
const sodReason = 'SOD_RISK_NOT_ACKNOWLEDGED'
const sodMessage = 'This replacement creates a separation-of-duties risk. Confirm to proceed.'
const sodRisks = [{ pair: ['iam.audit.read', 'iam.binding.manage'], kind: 'CUMULATIVE' }]
const shouldSuppressSodToast = (error: ApiError) => error.status === 422
  && error.code === 'VALIDATION_FAILED' && error.serverReason === sodReason
const roleBindingPath = '/v1/users/12/role-bindings'
```

```ts
it('skips an opted-in SoD Toast without swallowing or changing the ApiError', async () => {
  const toast = vi.fn()
  registerErrorToast(toast)
  const fields = { acknowledge_sod_risk: [sodMessage] }
  const details = { reason: sodReason, risks: sodRisks, fields }
  put.mockRejectedValueOnce({ response: { status: 422, data: {
    code: 'VALIDATION_FAILED', message: 'The given data was invalid.',
    request_id: 'req-synthetic-sod', data: details,
  } } })

  const result = resourcePut(roleBindingPath, { acknowledge_sod_risk: false }, {
    idempotencyKey: 'synthetic-role-bindings', suppressErrorToast: shouldSuppressSodToast,
  })
  await expect(result).rejects.toBeInstanceOf(ApiError)
  await expect(result).rejects.toMatchObject({
    code: 'VALIDATION_FAILED', status: 422, serverReason: sodReason,
    requestId: 'req-synthetic-sod', fieldErrors: fields, details,
  })
  expect(toast).not.toHaveBeenCalled()
  expect(put).toHaveBeenCalledWith('/users/12/role-bindings', { acknowledge_sod_risk: false }, {
    headers: { 'Idempotency-Key': 'synthetic-role-bindings' },
  })
})

it.each([
  { name: 'default SoD', status: 422, code: 'VALIDATION_FAILED', reason: sodReason, optIn: false },
  { name: 'field validation', status: 422, code: 'VALIDATION_FAILED', reason: null, optIn: true },
  { name: 'forbidden', status: 403, code: 'FORBIDDEN', reason: sodReason, optIn: true },
  { name: 'version conflict', status: 409, code: 'CONFLICT', reason: 'USER_VERSION_CONFLICT', optIn: true },
  { name: 'wrong error code', status: 422, code: 'INTERNAL', reason: sodReason, optIn: true },
  { name: 'server failure', status: 500, code: 'INTERNAL', reason: null, optIn: true },
  { name: 'network failure', status: 0, code: 'NETWORK_ERROR', reason: null, optIn: true },
])('keeps the error Toast for $name', async ({ status, code, reason, optIn }) => {
  const toast = vi.fn()
  registerErrorToast(toast)
  const fields = reason === sodReason ? { acknowledge_sod_risk: [sodMessage] } : { reason: ['请输入变更原因。'] }
  put.mockRejectedValueOnce(status === 0 ? new Error('offline') : {
    response: { status, data: { code, request_id: 'req-synthetic-other', data: { reason, fields } } },
  })
  await expect(resourcePut(roleBindingPath, {}, optIn ? { suppressErrorToast: shouldSuppressSodToast } : {}))
    .rejects.toMatchObject({ status, code })
  expect(toast).toHaveBeenCalledTimes(1)
})
```

#### Reason

从 `resourcePut` 测试真实转换，锁定「抑制展示而不吞异常」，同时回归原有提示与真实失败。

#### Risk

不要 mock `translateHttpError`；必须重置测试间的 Toast collector 与去重状态，否则容易出现假绿。

#### Verification

- [x] `pnpm --dir frontend exec vitest run tests/unit/resourceClientPath.spec.ts`。预期 RED：目标用例仍收到英文 Toast，其他路径正常；不能以夹具或 mock 装配失败代替预期 RED。记录首个失败断言，再进入 Step 2。

### Step 2

#### Target

`frontend/src/api/errors.ts` 的 `translateHttpError`；`frontend/src/api/resourceClient.ts` 的 `resourcePut`。

#### Current Behavior

`translateHttpError` 在已转换 `ApiError`、无 HTTP 响应、Axios 错误信封三条路径直接发 Toast；登录请求已有例外。`resourcePut` 不传入展示策略。

#### Change

- [x] 给 `translateHttpError` 增加可选参数 `suppressErrorToast?: (error: ApiError) => boolean`。对已归一化的错误统一使用以下条件；保留其余转换、文案及 `throw`。

```ts
// 三处分别替换提示条件，转换和抛出逻辑不变。
if (suppressErrorToast?.(error) !== true) emitErrorToast(errorCopy(error)) // instanceof ApiError 分支
if (suppressErrorToast?.(network) !== true) emitErrorToast(errorCopy(network)) // 无响应分支
if (!loginAttempt && suppressErrorToast?.(translated) !== true) {
  emitErrorToast(errorCopy(translated))
}
```

- [x] `resourceClient.ts` 仅修改错误导入及 `resourcePut`，不将谓词传入 HTTP 配置，不改变 GET/POST/PATCH/DELETE。

```ts
import { translateHttpError, type ApiError } from '@/api/errors'
```

```ts
export async function resourcePut<T = unknown>(
  path: string,
  body?: Record<string, unknown>,
  options: ResourceRequestOptions & { suppressErrorToast?: (error: ApiError) => boolean } = {},
): Promise<T> {
  try {
    const headers: Record<string, string> = { ...(options.headers ?? {}) }
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

    const response = await http().put<ApiEnvelope<T>>(apiPath(path), body ?? {}, { headers })
    return response.data.data
  } catch (error) {
    translateHttpError(error, options.suppressErrorToast)
  }
}
```

#### Reason

只有调用方知道它是否接管此错误；传输层依旧抛出完整错误。没有谓词或谓词不返回 `true` 时，保持原来全局提示。

#### Risk

该转换还服务登录及其他模块。不能依赖英文文案、在全局按 SoD 原因静默、改变请求头或把 422 当成成功返回。

#### Verification

- [x] `pnpm --dir frontend exec vitest run tests/unit/resourceClientPath.spec.ts tests/unit/errorToast.spec.ts`。预期 GREEN：指定响应不弹 Toast，但仍抛原结构；普通 422/403/409/网络/5xx 和默认 SoD 仍提示；现有字段文案与去重回归通过。

### Step 3

#### Target

`frontend/tests/unit/v27UserRoleBindings.spec.ts` 的 SoD 回归；`frontend/src/modules/platform/components/UserRoleDrawer.vue` 的 `save()`、`submitReplacement()` 与现有确认路径。

#### Current Behavior

抽屉只按 `serverReason` 打开中文弹窗，首次 PUT 没有抑制条件；取消弹窗只切换可见性，不发送请求；保存成功才发 `saved`。

#### Change

- [x] 将现有 `asks for acknowledgement ...` 用例改为 `it.each(['confirm', 'cancel'] as const)('handles an SoD warning on %s', async (decision) => {`，保留已有夹具、`mountDrawer`、角色选择和原因输入，用以下代码替换已有 mock 及后续断言。

```ts
const sod = new ApiError('VALIDATION_FAILED', 'Validation failed.', {
  status: 422, requestId: 'req-sod',
  details: { reason: 'SOD_RISK_NOT_ACKNOWLEDGED', risks: [{ pair: ['A', 'B'], kind: 'CUMULATIVE' }] },
})
resourcePut.mockRejectedValueOnce(sod)
await wrapper.get('[data-testid="save"]').trigger('click')
await flushPromises()

const first = resourcePut.mock.calls[0]
const options = first?.[2] as { idempotencyKey: string; suppressErrorToast?: (cause: ApiError) => boolean }
const dialog = wrapper.get('[data-testid="user-role-sod-confirmation"]')
expect(resourcePut).toHaveBeenCalledTimes(1)
expect(first?.[0]).toBe('/v1/users/12/role-bindings')
expect(first?.[1]).toMatchObject({ expected_version: 7, catalog_version: 14, acknowledge_sod_risk: false })
expect(options.suppressErrorToast?.(sod)).toBe(true)
expect(options.suppressErrorToast?.(new ApiError('VALIDATION_FAILED', 'Invalid dates'))).toBe(false)
expect(options.suppressErrorToast?.(new ApiError('CONFLICT', 'Stale', { details: sod.details }))).toBe(false)
expect(dialog.text()).toContain('累积职责冲突')
expect(wrapper.emitted('saved')).toBeUndefined()

if (decision === 'cancel') {
  const cancel = dialog.findAll('button').find((button) => button.text() === '取消')
  expect(cancel).toBeDefined()
  await cancel?.trigger('click')
  await flushPromises()
  expect(resourcePut).toHaveBeenCalledTimes(1)
  expect(wrapper.emitted('saved')).toBeUndefined()
  expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  expect(wrapper.find('[data-testid="user-role-sod-confirmation"]').exists()).toBe(false)
  expect(wrapper.findAll('[data-testid="role-binding-table"] tbody tr')).toHaveLength(1)
  expect(wrapper.get<HTMLInputElement>('[data-testid="role-reason"] input').element.value).toBe('添加高风险合成授权')
  wrapper.unmount()
  return
}

resourcePut.mockResolvedValueOnce({})
await wrapper.get('[data-testid="confirm-user-role-sod"]').trigger('click')
await flushPromises()
expect(resourcePut).toHaveBeenCalledTimes(2)
expect(resourcePut.mock.calls[1]).toEqual([
  first?.[0], { ...first?.[1], acknowledge_sod_risk: true }, { idempotencyKey: options.idempotencyKey },
])
expect(wrapper.emitted('saved')).toHaveLength(1)
wrapper.unmount()
```

- [x] 运行 `pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts -t "handles an SoD warning"`。预期 RED：抽屉未为首次 PUT 传谓词。
- [x] 新增下列组件局部函数并替换 `submitReplacement()`。在 `save()` 中将首次调用改为 `await submitReplacement(payload, idempotencyKey, true)`，对应 catch 换成 `if (requiresSodConfirmation(cause))`。`confirmSodRisk()` 保持原调用，不传第三参；保留现有风险清单、取消、草稿和事件处理。

```ts
function requiresSodConfirmation(cause: unknown): cause is ApiError {
  return cause instanceof ApiError
    && cause.status === 422
    && cause.code === 'VALIDATION_FAILED'
    && cause.serverReason === 'SOD_RISK_NOT_ACKNOWLEDGED'
}

async function submitReplacement(
  payload: Record<string, unknown>,
  idempotencyKey: string,
  offerSodConfirmation = false,
): Promise<void> {
  await resourcePut(`/v1/users/${props.userId}/role-bindings`, payload, offerSodConfirmation
    ? { idempotencyKey, suppressErrorToast: requiresSodConfirmation }
    : { idempotencyKey })
  emit('saved')
  emit('update:modelValue', false)
}
```

#### Reason

Toast 抑制和弹窗触发共用同一谓词，避免只抑制、不接管。二次请求的错误不是预期的待确认响应，继续正常反馈。

#### Risk

不得抑制全部 422，不得默认确认。保留原有版本冲突处理、草稿和会话刷新，不新增其他入口的确认流程。

#### Verification

- [x] `pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts tests/unit/v27RoleMembersDrawer.spec.ts`。预期保存、确认、取消、真实错误及自身/他人刷新用例通过；角色成员入口仍有失败提示。

### Step 4

#### Target

`frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` 的 SoD 和直接相关验收前置步骤；`backend/tests/Support/MySql84/iam_browser_fixture.php` 的 `V27_BROWSER_TOAST_ROLE` 合成夹具及第一处重名账号；现有前端、契约、后端和真实环境门禁（只执行，不改其他文件）。

#### Current Behavior

现有真实用例校验 422、中文确认弹窗及重发 200；没有监测首发是否出现短暂的错误 Toast，也只校验重发的确认值，没有比对整份请求。现有非 SoD 负例所用合成角色没有权限，授予期限投影返回 `ROLE_HAS_NO_GRANTS`，抽屉不能将其加入草稿。

#### Change

- [x] 按已批准调整，仅给 `V27_BROWSER_TOAST_ROLE` 增加一条 `people.employee.read`（`COMPANY`、`P0_PUBLIC`），与相邻合成角色使用相同格式。仍在草稿选中后删除角色，再提交，预期后端 `422/ROLE_INACTIVE`。
- [x] 按 Adjustment 2，仅将 `$fixtureUsers` 中的 `v27-browser-business` 改名为 `v27-browser-page-operator`，保持原角色与后续 `business` 分支不变。
- [x] 按 Adjustment 3 对齐真实级联树：点击操作节点的可见标签，断言实际复选框状态；检查页面半选并显示「入口由下级带入」。保留同级未授权、请求 `pages: []` 和仅 `read` 的断言。
- [x] 按 Adjustment 4 等待角色选择框在真实授权读回后启用，再点击可见的精确角色选项，并断言角色已经进入草稿。
- [x] 在 SoD 场景填写原因后、首次点击保存前开始记录新插入的错误 Toast。替换该小段从 `const sodFirst` 到 `evidence.sod` 的代码；保持无风险成功与真实失败 Toast 用例不动。复用 `response`、`browserFetch`、`scene`。

```ts
const toastProbe = await page.evaluateHandle(() => {
  const messages: string[] = []
  const selector = '.el-message--error'
  const observer = new MutationObserver((records) => {
    for (const { addedNodes } of records) {
      for (const node of addedNodes) {
        if (!(node instanceof Element)) continue
        if (node.matches(selector)) messages.push(node.textContent ?? '')
        node.querySelectorAll(selector).forEach((message) => messages.push(message.textContent ?? ''))
      }
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
  return { messages, observer }
})
try {
  const sodFirst = page.waitForResponse((entry) => new URL(entry.url()).pathname.endsWith('/role-bindings')
    && entry.request().method() === 'PUT', { timeout: 20_000 })
  await page.getByRole('button', { name: '保存', exact: true }).click()
  const sodFirstResponse = await sodFirst
  expect(sodFirstResponse.status()).toBe(422)
  expect((await sodFirstResponse.json()).data.reason).toBe('SOD_RISK_NOT_ACKNOWLEDGED')
  const sodPath = new URL(sodFirstResponse.url()).pathname
  const firstPayload = sodFirstResponse.request().postDataJSON() as Record<string, unknown>
  const firstKey = sodFirstResponse.request().headers()['idempotency-key']
  expect(firstPayload.acknowledge_sod_risk).toBe(false)
  expect(firstKey).toMatch(/^user-role-bindings-/)

  const sodDialog = page.getByTestId('user-role-sod-confirmation')
  await expect(sodDialog).toBeVisible()
  await expect(sodDialog).toContainText('职责分离')
  await expect(sodDialog).toContainText('iam.audit.read')
  const readBeforeConfirm = await browserFetch(page, 'GET', sodPath)
  expect(readBeforeConfirm.status).toBe(200)
  expect(readBeforeConfirm.body.data).toMatchObject({ expected_version: firstPayload.expected_version })
  await scene(page, testInfo, 'user-role-sod-confirmation')
  expect(await toastProbe.evaluate(({ messages }) => messages)).toEqual([])

  const sodSecond = response(page, sodPath, 'PUT')
  await page.getByTestId('confirm-user-role-sod').click()
  const sodSecondResponse = await sodSecond
  const saved = await sodSecondResponse.json()
  expect(sodSecondResponse.status(), JSON.stringify(saved)).toBe(200)
  expect(sodSecondResponse.request().postDataJSON()).toEqual({ ...firstPayload, acknowledge_sod_risk: true })
  expect(sodSecondResponse.request().headers()['idempotency-key']).toBe(firstKey)
  await expect(page.getByTestId('user-role-drawer')).toBeHidden()

  const readAfterConfirm = await browserFetch(page, 'GET', sodPath)
  expect(readAfterConfirm.status).toBe(200)
  expect(readAfterConfirm.body.data).toMatchObject({
    current: expect.arrayContaining([expect.objectContaining({ role_code: 'SYSTEM_ADMIN' })]),
  })
  const audit = await browserFetch(page, 'GET', '/v1/auth/events?page_size=100')
  expect(audit.status).toBe(200)
  const events = audit.body.data as { items: Array<{ event_type: string; metadata?: { target_user_id?: number } }> }
  expect(events.items.filter((event) => event.event_type === 'security.sod_risk_accepted'
    && event.metadata?.target_user_id === saved.data.user_id)).toHaveLength(1)
  evidence.sod = { first: sodFirstResponse.status(), second: sodSecondResponse.status(), firstErrorToasts: 0 }
} finally {
  await toastProbe.evaluate(({ observer }) => observer.disconnect())
  await toastProbe.dispose()
}
```

#### Reason

临时 Toast 可能在普通 DOM 断言前消失；从点击前监听插入才能验证没有出现误报。以真实 API 回读版本、绑定和审计，不把 mock 或用例收集当成真实闭环。

#### Risk

真实套件依赖 Laravel、UTC 的隔离 MySQL 8.4、MFA 合成账号和独立测试数据。用现有 `SYSTEM_ADMIN` 预置能力触发 SoD，不假定浏览器夹具已给目标绑定 `AUDITOR`（夹具当前跳过它）。若夹具或其他场景先失败，区分基线与本次失败；如需改其他文件，停下申请调整，不放宽断言或改变真实环境安全策略。

#### Verification

- [x] 执行第 5 节门禁与真实链路。浏览器必须观察首次无错误 Toast、确认后保存、真实异常仍提示。记录命令、结果及脱敏证据引用；未执行项标记 `NOT RUN`，不能标 `PASS`。

## 4. Changed Files Tracking

**实际改动，也是本计划的文件范围。** 已有的审计报告与部署证据不归本计划。

| File | Action | Change |
| ---- | ------ | ------ |
| `docs/superpowers/plans/2026-12-09-user-role-sod-toast-implementation-plan.md` | Add | 执行计划、验收调整和结果 |
| `frontend/tests/unit/resourceClientPath.spec.ts` | Modify | Step 1：断言错误元数据透传、Toast 抑制范围及幂等键发送 |
| `frontend/src/api/errors.ts` | Modify | Step 2：可选谓词仅控制 Toast，保留错误转换和抛出 |
| `frontend/src/api/resourceClient.ts` | Modify | Step 2：仅 PUT 在异常处理时透传谓词，不改变 HTTP 选项 |
| `frontend/tests/unit/v27UserRoleBindings.spec.ts` | Modify | Step 3：锁定确认重发和取消；使用原因字段的实际 input |
| `frontend/src/modules/platform/components/UserRoleDrawer.vue` | Modify | Step 3：仅初次保存使用同一谓词匹配精确 SoD 挑战并接管提示 |
| `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts` | Modify | Step 4：校正级联树与角色选择定位；验证 SoD 首次无错误 Toast、确认重发和绑定/审计读回 |
| `backend/tests/Support/MySql84/iam_browser_fixture.php` | Modify | Step 4：使合成负例角色可选；消除两个合成账号的用户名碰撞 |

## 5. Verification Checklist

- [x] **主流程：** 真实浏览器验证无风险一次 PUT `200` 并回读权限；有风险首次 `422`/指定 `reason`，仅显示确认弹窗及风险清单、版本未变；显式确认后重发只改标记，绑定生效并读到一次风险审计。首次不发 `saved` 由组件单测、未确认不写绑定由后端测试覆盖。
- [x] **关联：** 真实浏览器保存他人角色后重新读取用户列表和当前管理员权限，目标用户首次登录可见仅获授的页面/动作；角色成员入口的回归及资源调用的默认反馈由定向单测覆盖。
- [x] **错误与取消：** 取消不重发、原因和草稿保留由组件单测覆盖；真实首发 `422` 到确认前未观察到额外 PUT。普通字段 422、403、409、网络和 5xx 的提示由资源/组件单测覆盖；真实服务端角色停用 422 仍显示错误提示。
- [ ] **扩展浏览器边界（NOT RUN）：** 实际点击取消、慢请求双击、另一会话写入后确认原草稿得到 409、修改自己后旧会话失效并重新登录。组件单测的取消、自身会话过期和普通 409 处理不替代这些真实浏览器路径。
- [x] **Test — 前端（仓库根）：** `pnpm --dir frontend exec vitest run tests/unit/resourceClientPath.spec.ts tests/unit/errorToast.spec.ts tests/unit/v27UserRoleBindings.spec.ts tests/unit/systemUsersPage.spec.ts tests/unit/v27RoleMembersDrawer.spec.ts tests/unit/roleUiPermissionSelection.spec.ts`。
- [x] **Test — 后端（Git Bash 仓库根）：** `(cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Feature/IAM/V27UserRoleBindingApiTest.php tests/Contract/IamOpenApiContractTest.php)`。检查未确认零写入、确认持久化及风险审计。
- [x] **契约：** `pnpm openapi:lint`、`pnpm openapi:validate`、`pnpm openapi:check`。无契约改动，不重新生成。
- [x] **Typecheck / Lint / Build：** `pnpm typecheck`、`pnpm lint`、`VITE_API_MODE=http pnpm --dir frontend run build`。
- [x] **真实浏览器：** 使用真实 Laravel 和独立 `v27_iam_browser_<run-id>` MySQL 8.4 库、UTC 会话和临时合成凭证，验证后端及前端代理 `/v1/health`。执行 `pnpm --dir frontend exec playwright test --config=playwright.real.config.ts --project=real-chromium --no-deps tests/e2e/real/v27-frontend-business-permission.spec.ts` 的等价 CLI，断言持久化绑定及审计读回。
- [x] **最终范围核对：** `git status --short`、`git diff --stat`、`git -c core.whitespace=cr-at-eol diff --check`（E2E 文件保留现有 CRLF）。按 V2.7 范围未运行全量 `gate:all`。

## Plan Adjustment

### Adjustment 1 — 已批准（2026-12-09）

- **原计划：** Step 4 保留现有非 SoD 真实 422 场景，不改浏览器夹具。
- **新发现：** `V27_BROWSER_TOAST_ROLE` 以空权限创建，`RoleValidityLimitService::forRoles()` 返回 `ROLE_HAS_NO_GRANTS`，抽屉不让该角色进入草稿，因而不能通过删除后再提交来验证服务端错误。
- **为什么必须调整：** 先允许合成测试角色进入草稿，再由后端在角色删除后拒绝保存，才能验证普通 `422` 的可见反馈，而不是只验证前端拦截。
- **新增修改范围：** `backend/tests/Support/MySql84/iam_browser_fixture.php`，只为该合成角色增加现有只读 `people.employee.read`，不变更生产角色、IAM 规则、验收标准或其他文件。

### Adjustment 2 — 已批准（2026-12-09）

- **原计划：** 使用已增加只读授权的夹具初始化隔离数据库，直接运行真实浏览器用例。
- **新发现：** 在独立 MySQL 8.4.13、UTC 的新库初始化时，`$fixtureUsers` 和后续 `business` 分支都创建 `v27-browser-business`，第二次插入触发 `users.users_username_unique`（SQLSTATE 23000/1062），浏览器未启动。两处在基线已存在。
- **为什么必须调整：** 两个用于不同角色的合成账号需要唯一用户名；不跳过夹具初始化或修改生产数据。
- **新增修改范围：** 同一夹具中仅将第一处账号改为 `v27-browser-page-operator`；保留其角色、后续 `v27-browser-business` 及权限不变。使用新的隔离库重跑。

### Adjustment 3 — 用户授权自行调查并继续（2026-12-09）

- **原计划：** 不改 SoD 段之前的角色树准备步骤。
- **证据：** 真实已发布目录走级联树，操作测试 ID 在容器上，内部 checkbox input 为零尺寸；点击可见标签后，操作选中和同级未选中已通过，但旧的 `role-ui-page-toggle-hr-employees` 只存在于非级联视图。现有级联单测证明子操作选中时页面呈半选，不是显式授权。
- **调整：** 在同一真实浏览器 spec 点击实际可见标签、断言真实复选框状态，用现有页面树节点半选与「入口由下级带入」替代旧测试 ID；保留 `pages: []`、仅 `read` 的请求断言。只修测试，不改生产授权。
- **后续处理：** 如同一真实验收另有基线阻塞，先定位根因，修正已允许的合成夹具或测试定位/场景，不删断言、不变更生产逻辑；如果完整的上游场景仍阻塞，可在同一文件拆出独立的用户角色真实闭环并分别记录结果。

### Adjustment 4 — 真实角色选择等待（2026-12-09）

- **证据：** 隔离运行已通过级联树、精确 payload 和角色权限 PUT 200，但选择角色时命中的 option 已挂载且不可见、一开始带 `aria-disabled=true`。抽屉先显示外壳，再等待角色目录及绑定接口；Element Plus 禁用内部 input 并忽略此期间对外层容器的点击。完成加载也不会重放点击。
- **调整：** 同一 spec 的选角色助手等待实际 combobox 启用，点击外层可见控件，按角色代码选择当前可访问的 option，再检查草稿已出现该角色。保留真实授权、可授予期限及失败路径，不使用强制点击。

## Execution Log

Phase 1：用户批准在当前 `main` 执行，单独批准 Adjustment 1、2 及操作复选框定位；随后授权在现有范围内调查和更新验收计划后继续。

### Step 1 Completed

- **Modified：** `frontend/tests/unit/resourceClientPath.spec.ts`。
- **Changes：** 对真实错误转换链路增加 PUT/Toast 回归，覆盖精确挑战、默认提示及幂等键。
- **Reason：** 抽屉测试替换了资源客户端，单靠它不能复现全局 Toast 先发。
- **Verification：** `pnpm --dir frontend exec vitest run tests/unit/resourceClientPath.spec.ts`，RED：12 项中目标用例因实际收到 `This replacement creates a separation-of-duties risk. Confirm to proceed.` 失败，其余 11 项通过。

### Step 2 Completed

- **Modified：** `frontend/src/api/errors.ts`、`frontend/src/api/resourceClient.ts`。
- **Changes：** PUT 在错误转换阶段可按谓词跳过 Toast；匹配时仍抛出同一结构的 `ApiError`。
- **Reason：** 只改变该入口对待确认响应的呈现，不修改请求、API 或其他调用的默认反馈。
- **Verification：** `pnpm --dir frontend exec vitest run tests/unit/resourceClientPath.spec.ts tests/unit/errorToast.spec.ts`，GREEN：19 项通过。

### Step 3 Completed

- **Modified：** `frontend/tests/unit/v27UserRoleBindings.spec.ts`、`frontend/src/modules/platform/components/UserRoleDrawer.vue`。
- **Changes：** 首次 PUT 和确认弹窗共用精确匹配谓词；确认重发不抑制错误，取消不重发。
- **Reason：** 只有能被现有弹窗接管的挑战才应静默全局 Toast，且不能更改人工确认和重试请求。
- **Verification：** `pnpm --dir frontend exec vitest run tests/unit/v27UserRoleBindings.spec.ts -t 'handles an SoD warning'`，RED：2 项因首次调用缺少谓词而失败；随后执行该 spec、`systemUsersPage.spec.ts` 和 `v27RoleMembersDrawer.spec.ts`，GREEN：55 项通过。

### Step 4 Completed

- **Modified：** `frontend/tests/e2e/real/v27-frontend-business-permission.spec.ts`、`backend/tests/Support/MySql84/iam_browser_fixture.php`。
- **Changes：** 开始保存前捕获瞬时错误 Toast；比对确认重发、绑定读回和单条风险确认审计。按 Adjustment 1–4 修复合成角色/重名账号、真实树复选框与角色选择器的等待，未修改生产权限或后端。
- **Reason：** 用真实浏览器验证用户可见反馈和服务端结果，不用模拟请求、强制点击或放宽授权断言来通过验收。
- **Verification — 真实主链路（PASS）：** 隔离库 `v27_iam_browser_8a78644382174290`，MySQL `8.4.13` / `+00:00`，两条 `/v1/health` 通过，`real-chromium` 1/1 通过，容器已停止。本机证据位于临时目录 `factoryhr-sod-verify-GPrNGr`：`browser/…/evidence.json`、同目录 `user-role-sod-confirmation.png` 及 `laravel.log`。角色树只提交 `read`（`pages: []`、无 `capabilities`），无风险保存一次 `200`，目标账号登录后只有员工查看。风险首次 `422/SOD_RISK_NOT_ACKNOWLEDGED`，中文确认和风险清单可见，错误 Toast 为 0，绑定版本未变；手动确认后仅改确认标记、原幂等键不变，响应 `200`、读到 `SYSTEM_ADMIN` 和一次风险确认审计。删掉已选合成角色后保存返回 `422`，实际显示「所选角色已停用或已过期，请刷新角色列表」。
- **Verification — 其他门禁（PASS）：** 6 个定向 Vitest 文件 87 项；IAM Feature + 契约 PHPUnit 50 项、873 个断言；合成夹具 PHP 语法检查与 Pint 通过。`pnpm typecheck`、`pnpm lint`、HTTP build、`pnpm openapi:lint`、`pnpm openapi:validate`、`pnpm openapi:check` 均退出 0。OpenAPI 17 条警告、Vite 大于 1,200 kB 的分包警告未阻断；无契约/生成文件改动。
- **Verification — NOT RUN：** 未在真实浏览器执行取消、慢请求重复点击、第二授权会话制造过期 409、自身授权后旧会话失效并重新登录。取消无额外 PUT、他人/自身刷新分支、一般 409 提示有单测证据；不当作这些真实浏览器边界的通过结果。未执行全量 `gate:all`。
- **范围：** 保留工作区在 `main@f75f088e`，没有暂存、提交、推送或部署；已有 `docs/testing` 审计修改和部署证据保持原样。
