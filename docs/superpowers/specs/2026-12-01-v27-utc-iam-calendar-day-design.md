# V2.7 IAM 授权有效期采用服务器 UTC 日历日

## 目标

统一 IAM 角色与用户绑定的有效期判定。当前日期由部署服务器经 NTP 同步的时钟换算为 UTC `YYYY-MM-DD` 得到；不读公司 profile timezone，不按日内时分秒切换角色权限，除非将来有单独批准的业务规则。IAM授予主体是账号 `user_id`；账号关联任职记录仍用 `employment_user_links.employment_id`，员工编号仅用于查找/显示。

## 语义

1. 新的 IAM `valid_from`、`valid_to`、`roles.expires_at` HTTP/UI字段只接受真实 `YYYY-MM-DD`，拒绝time/offset。内部API与存储时态区间采用左闭右开 `[valid_from, valid_to)`：`valid_from`当天有效；`valid_to`是第一天不再有效。绑定 `valid_from=valid_to` 为无效空范围并拒绝；null `valid_to`/`expires_at` 表示无边界。这样保持现有 `valid_to` 午夜边界的排除规则。
2. 权限当前日由 `Clock::now()->utc()->toDateString()` 计算。用户绑定 current/history/writable集合、重叠检测、SoD/最后超管、planner/replay、materializer、runtime/projection/middleware、preview、access-review、CLI、IAM audience/assignee必须使用同一UTC日期谓词。
3. 现有IAM数据库列为UTC `TIMESTAMP`，有2038上限，不适合作为长期日期授权范围存储。目标schema新增SQL `DATE`影子列：`user_roles.valid_from_date DATE NOT NULL`, `valid_to_date DATE NULL`; `authority_bindings.valid_from_date DATE NOT NULL`, `valid_to_date DATE NULL`; `roles.expires_at_date DATE NULL`。原timestamp列在迁移/回滚窗口保留为只读审计值；受控写入冻结期间完成预检、backfill、逐行UTC授权日差异和唯一键验证，再切换到单一DATE读写/evaluator。切换后不dual-write或dual-read；open-end用NULL，authority projection不再用有限2038哨兵。只允许新增forward-only migrations。
4. `roles.expires_at` 是右开角色权限截止日，新的API值使用UTC日期并存入`roles.expires_at_date` DATE列；role在`expires_at`对应UTC日期已失效。Planner、角色/成员查询、SoD、projection/materializer、runtime必须统一到同一UTC日边界。旧非午夜expiry迁移先用权限日差异报表判断，不能直接改变其已有有效日期集合。
5. Session idle/absolute、MFA challenge、token expiry、audit event等技术TTL/事件时刻继续用精确UTC instant，不改为日期。
6. People/Organization/Payroll/Workflow/Engagement原生DATE列与各自范围端点不改。当People employment/contract DATE决定“当前员工/合同有效”并影响IAM账号员工关联或IAM audience/assignee资格时，as-of today用服务器UTC日；明确的精确合同截止时刻用同步服务器UTC instant。显式report `as_of`等其他合同保持不变。
7. 不引入未来授权scheduler；存储未来binding不代表到日期自动materialize，除非新增另一个批准设计和运维证据。

## 现有问题及范围

- `BindingValidity`当前把timestamp区间与UTC自然日窗口相交判断；若direct reader按精确`$now`比较则可能给出不同结果。Step10 dirty branch的list/writable检查曾按CompanyBusinessDate，与UTC planner/runtime分叉；该实现不能接入。
- 旧day-predicate映射工具必须是纯函数：输入有限UTC检查窗口，逐日调用旧BindingValidity语义，比较候选DATE半开范围；不连接数据库、不写migration、不自动批准。简单映射公式只适用于`f<t`候选；同刻/倒置端点、NULL来源不明和2038 sentinel无open-end provenance必须返回`REVIEW_REQUIRED`。
- IAM `user_roles`, `authority_bindings`, `roles.expires_at`列为MySQL TIMESTAMP。`user_roles.valid_to`已nullable；`authority_bindings.valid_to`仍NOT NULL。`RoleAuthorityPlanner`将NULL源绑定的物化结束投影成`2038-01-19 03:14:06`。`2026_11_30...evolve_v27_iam_authorization.php`的down方向也把NULL写成同一哨兵；该值并没有来源标记。MySQL TIMESTAMP上限导致哨兵策略不适合代表open-end。
- IAM精确`BindingValidity` helper有34处/17个PHP文件调用；另有多处直接timestamp-vs-now reader/writer（见requirements-breakdown文件）。不能只改helper。
- MySQL 8.4 Compose default timezone是+00:00，但实际每连接 `@@session.time_zone`需盘点。
- 原Step10 contracts包含含timezone offset的date-time示例；新日历日契约要改为date-only，同步OpenAPI、validators、serializers、前端与生成客户端。

## 历史兼容

1. 不改已经合并的migration，不直接改历史timestamp列，也不从应用本地TZ解释源值。
2. 先获得受保护的MySQL副本及可恢复证据；每连接核实UTC session timezone。分桶统计user_roles/authority_bindings/roles expiry的NULL、午夜/非午夜、2038 sentinel、auth_version/state/revocation/role状态/source_binding_key/anchors，检查目标归一化key碰撞。
3. 对已有IAM binding：UTC `BindingValidity`原predicate的active-day set是本次对比基线。对于已证明同一读写语义且timestamp有限有效的源范围 `f<t`，候选映射为 date half-open `[UTC_DATE(f), ceilUTCDate(t))`，并与旧predicate逐个UTC日的实际结果比较。同刻或倒置端点不得套该公式：必须直接执行旧predicate枚举其活跃UTC日；同刻午夜在旧规则下可能命中当天，若该日集合已批准则映射为那一日的半开范围，否则REVIEW_REQUIRED。新输入中`valid_from=valid_to`是空集且拒绝；若旧timestamp同刻端点被当前整日重叠规则判为一个有效UTC日，不能用新值对象直接拒绝/丢失该历史授权，必须拆成原UTC day-set等价日期范围或标REVIEW_REQUIRED。此映射保持旧日predicate集合，不保证不扩展任何历史raw instant reader；全部差异须审计并获业务/安全审批。未知来源、权限日差异、转换空集、唯一键碰撞进入REVIEW_REQUIRED，并阻止DATE NOT NULL、runtime cutover和新写PUT。本设计没有隔离表/第二evaluator，不能把未迁移行留在原表后假定其绕过唯一DATE读取。
4. `valid_to=NULL`保持开放。2038 sentinel不得按数值自动转NULL；只有经迁移日志/backup/source link逐行证明来自open-end转换时才可识别。未知行保持现状并BLOCKED。
5. Role expiry非午夜旧timestamp按同一旧/新授权日期集合方法单独审计；无法证明无风险或未获批准的临时role不得自动截取为新date。
6. 要使物化权限支持空结束，`authority_bindings.valid_to`需nullable、AuthorityBinding/BindingGrant/repository/cache/row signature/Materializer统一支持NULL；迁移必须先测MySQL8.4和唯一键/缓存重建。新runtime只有一套canonical UTC-day evaluator，legacy列只作迁移审计，不能双读。
7. 历史公告受众缺失不从当前members猜测；不改已合并snapshot migration。未知历史快照、未来binding激活、MySQL并发证据缺失都如实标BLOCKED。

## 非目标

- 不变更员工/任职身份主键，不新增employee self-service或tenant控制面。
- 不改变非IAM业务日期字段的schema与owner状态机。
- 不创建second IAM、second evaluator或second permission write path。
- 不宣称SQLite证明MySQL RR/行锁/cross-connection/cache TTL/Fiber安全。
- 不运行`gate:all`、E01–E32、21-module真实数据矩阵、全视觉基线或production `iam:migrate-v27 --apply`。

## 验收/阻塞条件

1. UTC日 `D`：canonical start at D为active；exclusive valid_to D当日inactive；前一日仍active；同一UTC date各消费者一致；空范围/坏日期拒绝。
2. HTTP date输入严格为YYYY-MM-DD；serializers返回date，不返回offset；role expiry为同一右开UTC日边界。
3. UTC日期驱动列表/可写集/SoD/last-admin/planner/replay/materializer/runtime/audience/assignee/preview/access review/CLI；显式非IAM report-as-of不变。
4. 新 `/users/{id}/role-bindings` route只在历史审计通过、SoD确认/审计闭环、旧writer410/统一锁、route/OpenAPI/actions/generated同批完成后注册。
5. MySQL 8.4双连接证明 RR/idempotency/role assignment更新/notice audience freshness/锁序/last-admin；没有证据保持P1/P2 BLOCKED。
6. Unknown legacy rows保持REVIEW_REQUIRED；无生产source copy/backup/reconciliation证据不跑数据写迁移。
