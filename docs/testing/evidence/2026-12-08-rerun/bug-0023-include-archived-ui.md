# BUG-0023 UI 验证：`include_archived` 数值参数（2026-12-09 05:10）

此前记为「接口 PASS，UI UNVERIFIED」。本轮用真实浏览器捕获 UI 实际请求，闭环。

## 1. 源码层

`frontend/src/modules/people/employees/api.ts:158`

```ts
include_archived: query.include_archived ? 1 : 0,
```

生成契约 `frontend/src/generated/api.ts` 声明该参数为 `0 | 1`（数值）。
控件为员工筛选面板内的「包含已归档」复选框。

## 2. 浏览器实测（Playwright，demo.admin，`/hr/employees`）

勾选「包含已归档」→ 点击「查询」，捕获实际 XHR：

```
GET /v1/employees?as_of=2026-12-09&page=1&page_size=20&include_archived=1
```

取消勾选 → 点击「查询」：

```
GET /v1/employees?as_of=2026-12-09&page=1&page_size=20&include_archived=0
```

## 3. 结论

| 检查项 | 结果 |
|---|---|
| UI 是否发送数值 `include_archived`（而非布尔） | **PASS**（`1` / `0`） |
| 勾选/取消是否双向正确 | **PASS** |
| 是否与后端契约一致 | **PASS**（`0|1`） |
| BUG-0023 状态 | **接口 PASS + UI PASS（已闭环）** |

## 4. 边界

- 只验证了参数是否正确发送；未验证「包含归档」结果集与库中归档记录数的一致性
  （当前 18 名员工全部 `archived_at IS NULL`，无归档记录可供对比）。
- 未覆盖该筛选与其他筛选条件的组合。
