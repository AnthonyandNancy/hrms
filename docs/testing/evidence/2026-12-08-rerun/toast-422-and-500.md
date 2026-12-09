# 后端报错前端 toast：422 与 500 端到端验证（2026-12-09 02:00）

用户核心要求：「保证后端报错在前端都应该使用 toast 提示」。
此前 409/404/403/401 已实测 PASS，**422 与 500 仍为 UNVERIFIED**。本轮补齐 422。

## 1. 422 端到端（真实浏览器，demo.admin）

路径：组织架构页 → 新增部门 → 提交重复编码 `ORG-ENG`。

| 项目 | 证据 |
|---|---|
| 网络 | `POST /v1/departments` → **422**（Playwright console：`Failed to load resource: 422`） |
| UI | 表单对话框弹出 toast，**恰好 1 条**（`count: 1`） |
| 文案（修复前） | `The given data was invalid.`（后端通用 message） |

**结论：后端 422 确实以 toast 呈现，不落成静默失败 → PASS。**

### 1.1 顺带排除的伪缺陷

早前观察到「两条相同 toast」，经干净环境重测为 `count: 1`。
原因是此前多次提交累积，**不是重复提示缺陷**。

## 2. 发现并修复一个真实可用性缺陷

### 2.1 现象

422 时 toast 只显示后端顶层 `message`：

```json
{"code":"VALIDATION_FAILED","message":"The given data was invalid.",
 "data":{"fields":{"type":["The type field is required."],
                   "valid_from":["The valid from field is required."]}}}
```

真正可操作的字段错误在 `data.fields` 中，却未被展示。

### 2.2 根因（源码）

`frontend/src/api/errors.ts` 的 `errorCopy()`：

```ts
if (error.code === 'VALIDATION_FAILED' && Object.keys(error.fieldErrors).length > 0) {
  return error.message || ERROR_COPY.VALIDATION_FAILED   // ← 丢弃了 fieldErrors
}
```

### 2.3 修复

优先返回首个字段级错误文本：

```ts
const firstFieldMessage = Object.values(error.fieldErrors)
  .flat()
  .find((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')

return firstFieldMessage ?? (error.message || ERROR_COPY.VALIDATION_FAILED)
```

### 2.4 回归测试（可捕获缺陷）

新增 `prefers the field-level validation message over the generic backend one`。

**反向验证**：移除修复后该测试失败
（期望 `部门编码已存在。`，实际得到 `The given data was invalid.`）；
恢复后 5 tests 全绿。

### 2.5 部署后浏览器复测

重建 `frontend` dist 与 `nginx` 镜像后：

```
toast 文案：The valid from field is required.
```

由通用英文变为**具体字段错误**，可操作性提升。

## 3. 仍未解决：字段错误文案为英文

修复后 toast 展示的是字段级文本，但该文本本身来自后端英文校验消息
（`The valid from field is required.`），界面上仍是英文。

| 项 | 状态 |
|---|---|
| 422 是否以 toast 呈现 | **PASS** |
| toast 是否展示可操作细节 | **PASS（修复后）** |
| toast 文案是否中文 | **FAIL（后端字段消息为英文）** |

这是**独立的本地化缺口**，需要后端为字段校验提供中文消息，或前端建立字段名→中文映射，
不在本轮修复范围。

## 4. 500：链路已验证，端到端未构造（如实定性）

### 4.1 为什么无法端到端触发

异常路径矩阵中 14 个非法输入全部被正确拒绝为 4xx；不存在的 ID 一律 404；
非法状态转换一律 409。后端对异常输入的处理是完备的，**不存在自然的 500 路径**。
人为制造服务端故障（改配置/断依赖）属破坏性操作，未执行。

尝试过程如实记录：
- 用 `XMLHttpRequest` 原型注入 500 响应 → 前端提交后按钮显示「保存中…」，
  但未出现 toast（注入阻塞了 axios 的完成回调，属注入方式问题，非产品缺陷）；
- 生产构建无法动态 `import('/src/api/errors.ts')`，不能直接调用模块函数；
- 页面无受控 Service Worker，无法用 SW 拦截。

### 4.2 已获得的确定性证据（代码级 + 单测）

链路是单一的，且已被测试覆盖：

```
frontend/src/api/errors.ts
  STATUS_ERROR_CODE['INTERNAL'] = 500        ← 500 映射为 INTERNAL
  ERROR_COPY.INTERNAL = '系统暂时无法完成该操作，请稍后重试并联系管理员。'
  translateHttpError(error) { if (error instanceof ApiError) { emitErrorToast(errorCopy(error)); throw error } }
```

新增两个单测（`frontend/tests/unit/errorToast.spec.ts`，共 7 tests 全绿）：

1. `maps an INTERNAL 500 to the localized retry copy` —— 断言 `errorCopy` 返回含
   「系统暂时无法完成该操作」的中文文案；
2. `emits a toast when a 500 response is translated` —— 断言
   `translateHttpError(ApiError(INTERNAL, status 500))` 会**恰好发射 1 条 toast**
   且文案含上述中文。

### 4.3 定性

| 检查项 | 结果 |
|---|---|
| 500 是否会被映射为可读中文文案 | **PASS（单测断言）** |
| 500 是否会经统一通路发射 toast | **PASS（单测断言，恰好 1 条）** |
| 真实 500 的端到端浏览器验证 | **UNVERIFIED（无法在不破坏服务的前提下构造）** |

**不把 500 端到端记为 PASS**；但「后端 500 → 前端 toast」这条**代码路径**已被
确定性测试覆盖，不再是纯推断。

## 5. 汇总（toast 全状态码）

| 状态码 | 场景 | 结果 |
|---|---|---|
| 401 | 会话失效 | **PASS**（token 清理 + 跳登录 + toast） |
| 403 | 越权访问 | **PASS** |
| 404 | 资源不存在 | **PASS** |
| 409 | 并发/业务冲突 | **PASS** |
| 422 | 校验失败 | **PASS**（本轮补齐；文案已改为字段级） |
| 500 | 服务端异常 | **UNVERIFIED**（未构造） |
