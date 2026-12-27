# R26 后端非 IAM 源码盘点：最终交接

## 结论与边界

- 冻结 MAIN：`2026-12-25T20:11:04.113Z`，即上海业务日 `2026-12-26 04:11:04.113+08:00`。
- 最后独立 metadata checker：`2026-12-25T20:19:35.680Z`；实际 `node --check` 与完整 checker exit 0；`VALIDATED_METADATA_ONLY`，errors/warnings/planning_warnings 均为空。
- 这是源码审读与证据元数据核验，**不是业务测试 PASS、对象授权闭环或动态调用图证明**。
- 本次没有 PHP/API/DB/browser/业务 CLI/tests/gate 执行，没有 production/schema/permission 变更。实际 executed IDs 均 `[]`，正式 BUG 为 0。
- 当前源码 HEAD：`190ee518fa6a6a109241bcc2c8033b7f05e0a0c4`；部署提交：`feeb236fe23cd2d9601058e716d24a3aef5d48b2`。未来合成 fixture 前缀为 `R26_20261226`；证据目录日期不改。

## 独立核验后的精确分母

| 项目 | 精确结果 |
| --- | --- |
| CORE PHP app/config/routes/bootstrap | 1082，每 path 当前 SHA/字节/实际行数已核验 |
| 非 IAM FULL semantic source | 934/934，114173 行，partial/pending 0 |
| IAM CORE source | 148，MAIN 始终 DELEGATED/HASH_ONLY，不借本代理个人 FULL |
| CORE 与 Data migrations | 1082 + 137，交集 0，unique 1219；旧 1218 先验已被 lead/Data 撤回 |
| 注册记录与 canonical method/path | 453 条记录，650 个全局 ID |
| 非 IAM operations | 531 = 366 explicit + 165 HEAD alias |
| Units / raw lexical methods | 1471 / 3704；实际边界、exact lexical method 与原件 FULL 覆盖全部通过 metadata 核验 |
| Static service edges | 14531，仅静态边界有效，不是运行调用链或授权证明 |
| Jobs / schedules | 65 / 1；65 个 job source 当前 SHA/实际行数全部 join |
| Cases | 2969，全部 NOT_TESTED/NOT_STARTED |
| Source risks | 86，全部 UNVERIFIED，confirmed defect 0 |

独立显式 ID 数组 join：19463 arrays；API refs 26542、unit refs 51050、case refs 44279；unknown/malformed 0。

Case readiness 精确 partition：2279 `PREREQUISITES_TO_DISCOVER`，468 `PREREQUISITES_TO_DISCOVER_ISOLATED_SEMANTIC_SEAM`，197 `ISOLATED_TEST_SEAM_TO_DISCOVER`，20 concrete real-company-population safety，5 concrete whole-company-config safety。没有将缺 fixture 或未启动检查当审批 BLOCKED。

## 原件 note 缺口的真实修复

IAM 原件有 12 条非 IAM supplementary source 的 human_semantic_note/semantic_review/collaborator_review 为 null；原 merger 的 generic fallback 不是真实 owner note。已在合并 range 前拒绝无实际 note 的 provenance，12 条明确列于 MAIN semantic_reading.warnings 的 exclusion disposition，不删除或改造 IAM 原件。

7 条 sole IAM provenance 已由本代理实际分段、无 prune、至 EOF 全文重读，新增 797 行的具体本人 FULL notes：

- `backend/app/Shared/Authorization/Authorizer.php`：34 行。
- `backend/app/Shared/Authorization/BindingValidity.php`：87 行。
- `backend/app/Shared/Authorization/FieldProfile.php`：47 行。
- `backend/app/Shared/Authorization/FieldSet.php`：257 行。
- `backend/app/Shared/Authorization/RoleAuthorityPlanner.php`：265 行。
- `backend/app/Shared/Authorization/RoleAuthoritySource.php`：32 行。
- `backend/app/Shared/Authorization/SodRules.php`：75 行。

另 5 条冗余坏 IAM provenance 被剔除，但保留真实 PT/Time/root/Platform FULL：Payroll/Authorization/EloquentPayrollRunMembershipDirectory、Time/AttendanceClosingController、TimeFactVersionService、Workflow/Authorization/EloquentCaseMembershipDirectory、bootstrap/app.php。

最终 977 条保留 provenance-note 逐字 flatten 等于原 raw note，generic fallback 接受 0。MAIN 的 12 个排除记录与独立 checker 的 0 warnings 不矛盾：前者是明确已处理的原件缺口，后者验证最终被接受的证据。

本代理 narrow original `semantic-review.json` 是 220 FULL + 1 partial PayrollRunController、3 flows、11 UV、10 recommendations；其 `complete:false` 保留本人局部口径。PayrollRunController 的合并 FULL 来自真实 PT 原件，绝不冒充本代理个人 FULL。外方 IAM 原件 144 literal FULL metadata 可独立核验，4 definition/caller 不当 literal FULL；业务 caller 证明不能从 file FULL 或 static edge 自动推出。

## 关键计划 disposition

- `R26-API-0517 POST /v1/org-units` 已退休。`TC26-BE-1379` 为 REJECT_RETIRED_SURFACE，准确 404/NOT_FOUND；NORMAL selectors 为 0。创建部门 fixture 使用 `R26-API-0462`，不使用 0517。旧 schema 观察明确未封 checksum，只是已修复的计划 metadata，不是业务结果。
- People 新增的 contract-version field ceiling、profile write scope、contract-expiry UTC-day 都是 conditional UNVERIFIED；合法发行/编译/binding/明确 subject 与真实 fixture 尚待发现。expiry 案例仅 isolated seam，planned/actual API IDs 都为空。
- 旧 raw employment missing-org-column 推测被当前 `IAM/Auth/CapabilityAuthorizer.php` source counterproof 撤回，不转 BUG，也不冒充本代理 IAM FULL。
- Org FINAL 原件 39 FULL/5837 行、11 flows、31 NOT_TESTED cases、8 UV；0426 singleton 正向与 Bootstrap/Demo/Migration/Retention/rebuild 等 whole-company 危险动作仍受安全排除，不以 dry/preflight/validate 规避。
- Source FULL 不闭合 Data 的 IAM caller-boundary 或独立 human-note 缺口；这些仍由其 owner 如实列示。

## 主要交付物与最终 SHA-256

| 文件（同目录） | SHA-256 |
| --- | --- |
| `source-files.json` | `1df93958f04e12a94e770e29eb2b2a172334f21465640b40590742ad70fa0326` |
| `summary.json` | `ced223d62ebf7c10f9fe465fc32e9a8ea65ead5deff9b400664c83687675cc3e` |
| `cases.json` | `3e3efafa25eb9895c011f64175fd1951cde0dc285e9d0989e7ec3988f53ad132` |
| `operations.json` | `287c29c1de6018befdd628f3af9de2a28ab6b70675afc67c0000ddf8c849ce42` |
| `units.json` | `46dbb3346e8d3d50bac3a701a0f42804d9931c3dab79d582c2dab92239c72b05` |
| `jobs.json` | `cb11b393cf46fd3bc2e667ad03dc840df61dedb89d76b5c7a2c81c15683cf847` |
| `semantic-review.json` | `429e7e991d2a0b954d9af2439fdb4a7f0a60104a44b7f5eee9978c2f13671e52` |
| `organization-semantic.json` | `ad9f2c5b440e3dbd782b2239aab896ed5a20129cd490b147ae37de54e8ca21c2` |
| `independent-metadata-verification.mjs` | `236483c10fa5ae7c691790db88ce8e26862421911ba70dc882dea6a50a9ed5b4` |
| `independent-metadata-verification.json` | `fb71cf6370da526e3b01af532a610a8dfc0de3745b337630d6a466d51d8d3940` |

独立 report 含 input_manifest、1082 逐 path source audit、934 原件 provenance joins、exact pathsets、历史先验撤回与未执行声明。原件 PT/People/Org/Time/Platform/Shared 未为通过 checker 而改写。
