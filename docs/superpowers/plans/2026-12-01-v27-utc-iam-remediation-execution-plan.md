# SUPERSEDED — V2.7 UTC IAM整改计划草稿

本文件为早期计划草稿，曾误把 IAM `valid_to` 解释为“截止日包含”，并与其他规范产生冲突。

**不要按本文件实施。** 它已被取代，不再包含有效任务或可执行契约。

当前唯一有效计划：
- `docs/superpowers/plans/2026-12-01-v27-remaining-iam-remediation-plan.md`

规范依据：
- `docs/adr/0043-v27-iam-binding-validity-utc-calendar-dates.md`
- `docs/superpowers/specs/2026-12-01-v27-utc-iam-calendar-day-design.md`

当前范围：严格 `YYYY-MM-DD`、服务器 UTC、半开 `[valid_from, valid_to)`；`valid_to`是首个无效日，相同端点拒绝。旧timestamp来源/授权日无法证明时，迁移和新写route保持 `BLOCKED`。
