# BUG-0024 升级为确证缺陷：培训场次 UI 无法创建（2026-12-09 05:00）

此前该缺陷记为「接口 PASS，UI UNVERIFIED」。本轮通过源码 + 真实请求确证为**真实前端缺陷**。

## 1. 源码证据：前端只发送纯时刻

`frontend/src/modules/talent/training/components/TrainingSessionsPanel.vue`：

```vue
<el-time-picker
  v-model="draft.startsAt"
  format="HH:mm"
  value-format="HH:mm"          <!-- 只产出 "09:00"，不含日期与时区 -->
  data-testid="training-session-starts-at" />
```

`frontend/src/modules/talent/training/api.ts`：

```ts
starts_at: draft.startsAt,   // 原样透传 "09:00"，没有任何时区转换
```

## 2. 后端契约要求 RFC3339 instant

`TrainingController::store`：

```php
'starts_at' => ['required', new CanonicalInstantRule],
'ends_at'   => ['required', new CanonicalInstantRule],
```

## 3. 真实请求验证（决定性）

### 3.1 用 UI 实际载荷（HH:mm）

```
POST /v1/training/sessions
{program_id:1, starts_on:"2027-02-10", ends_on:"2027-02-10",
 starts_at:"09:00", ends_at:"11:00", capacity:10, location:"TZ probe"}

→ 422 VALIDATION_FAILED
{"fields":{
  "starts_at":["开始时间 field must be an RFC3339 instant with an explicit UTC offset or Z."],
  "ends_at":  ["结束时间 field must be an RFC3339 instant with an explicit UTC offset or Z."]}}
```

### 3.2 用契约要求的载荷（RFC3339 + 公司时区）

```
POST /v1/training/sessions
{... starts_at:"2027-02-10T09:00:00+08:00", ends_at:"2027-02-10T11:00:00+08:00" ...}

→ 201 CREATED
{"session_id":5, "starts_at":"2027-02-10T01:00:00Z", "ends_at":"2027-02-10T03:00:00Z"}
```

**时区换算正确**：本地 09:00（Asia/Shanghai, +08:00）→ 存储 01:00Z。

## 4. 结论

| 检查项 | 结果 |
|---|---|
| 后端时区换算正确性 | **PASS**（09:00+08:00 → 01:00Z） |
| 后端契约校验（拒绝无时区时刻） | **PASS**（明确报错） |
| **前端表单能否创建培训场次** | **FAIL：100% 被 422 拒绝** |
| 缺陷等级 | **P1**：该功能在 UI 上完全不可用 |

## 5. 根因与修复方向

前端 `el-time-picker` 只产出 `HH:mm`，缺少「与 `starts_on` 组合成 RFC3339 并按公司时区加偏移」的步骤。
修复应在 `createSession`/`updateSession` 中把 `starts_on + startsAt` 组合为
`YYYY-MM-DDTHH:mm:00+08:00`（偏移取自公司业务时区），而非直接透传。

## 6. 边界

- 只验证了培训场次的创建；更新（PATCH）走同一 `startsAt` 字段，应同样受影响，本轮未单独复测。
- 未验证浏览器实际点击流程（培训计划为空，需先建计划）；
  但「UI 载荷 → 422」已用真实请求复现，且前端代码确证载荷来源，证据链完整。
- 未修改代码：本轮仅审计取证。修复需前端改动 + 回归测试，属独立变更。
