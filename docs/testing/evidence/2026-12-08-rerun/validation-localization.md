# 字段校验文案本地化（2026-12-09 03:20）

这是报告 NO-GO 清单中的「字段校验文案为英文」项。本轮完成本地化并端到端验证。

## 1. 问题

422 toast 在修复字段优先级后已能展示**具体字段错误**，但文本仍是后端英文：

```
The valid from field is required.
```

根因：`config/app.php` 的 `locale` 默认 `en`，且仓库内没有任何 `lang/` 目录，
Laravel 因此只能用框架自带的英文 `validation.php`。

## 2. 修复

### 2.1 新增中文语言包

新建 `backend/lang/zh_CN/validation.php`：

- 覆盖 **38** 条常用校验规则（`required`、`email`、`max`、`min`、`unique`、`date_format`、
  `required_if`、`in`、`integer`、`regex` 等，含 `max/min` 的 array/file/numeric/string 变体）
- 提供 **38** 个业务字段的中文 `attributes` 映射
  （`name`→名称、`valid_from`→生效日期、`org_unit_id`→组织部门、`employment_id`→员工 等）
- 显式 `declare(strict_types=1)`，`php -l` 通过

### 2.2 默认值改为 zh_CN

```php
// backend/config/app.php
- 'locale' => env('APP_LOCALE', 'en'),
+ 'locale' => env('APP_LOCALE', 'zh_CN'),
```

`fallback_locale` 保持 `en`：未翻译的规则会回退为可读英文，
而不是暴露未翻译的 key（如 `validation.foo`）。

### 2.3 本地环境

`backend/.env`（gitignored，不入库）同步改为 `APP_LOCALE=zh_CN` 以便本地复测。

## 3. 验证（三层）

### 3.1 容器内 Validator

```
php artisan tinker
$v = Validator::make([], ["name" => "required", "email" => "required|email"]);
→ 名称 字段是必填项。
→ 邮箱 字段是必填项。
locale=zh_CN
```

### 3.2 API 响应（真实请求）

```
POST /v1/departments  body={}
→ {"code":"VALIDATION_FAILED",
   "data":{"fields":{
     "code":["编码 字段是必填项。"],
     "name":["名称 字段是必填项。"],
     "type":["类型 字段是必填项。"],
     "valid_from":["生效日期 字段是必填项。"]}}}
```

码点校验：`name` 消息 10 个字符，全部落在 CJK 区间，**不含任何 ASCII 字母**。

### 3.3 浏览器端到端 toast（Playwright）

组织架构页 → 新增部门 → 填名称与编码、留空生效日期 → 保存：

```
toast 数量：1
消息码点：751f,6548,65e5,671f,20,5b57,6bb5,662f,5fc5,586b,9879,3002
解码：    生效日期 字段是必填项。
全中文判定：true（无 ASCII 字母）
```

## 4. 结论

| 项 | 状态 |
|---|---|
| 后端校验文案本地化 | **PASS**（38 规则 + 38 字段名） |
| API 返回中文 | **PASS**（码点验证无 ASCII 字母） |
| 浏览器 toast 显示中文 | **PASS**（1 条，纯中文） |
| 422 仍以 toast 呈现 | **PASS**（未回退） |
| 未翻译项的回退行为 | 回退英文（可读），非未翻译 key |

## 5. 边界

- 语言包覆盖 38 条常用规则，不是框架全部 ~108 条。
  未覆盖规则会回退英文——这是**有意的渐进策略**，不阻塞验收，但应记为已知限制。
- 只新增 `zh_CN`；未做多语言切换（`Accept-Language` 协商）。
- 业务自定义消息（`ValidationException` 中显式传入的英文串，如
  `EXPORT_FIELD_NOT_ALLOWED` 的提示）**不在本次范围**，仍为英文。
