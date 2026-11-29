# V2.5 M01 — 登录、个人中心与管理账号安全 sign-off

- **Status:** PASS (with the global plan conflict noted in `docs/implementation/v25/21-final-acceptance.md`)
- **HEAD:** `2fe5963d`
- **Executed:** 2026-11-29
- **Step owner:** Step 7
- **Clean stack:** `node scripts/run_v25_real_gate.mjs` against `http://127.0.0.1:5181` — PASS 58/58
- **Upgrade stack:** `node scripts/run_v25_real_gate.mjs` against `http://127.0.0.1:5182` — PASS 58/58
- **Full gate:** `pnpm gate:all` — PASS 22/22 on `2fe5963d`
- **Real browser evidence:** `evidence/v25/release-browser-final-clean/`, `evidence/v25/release-browser-final-upgrade/`
- **Route evidence:** 37/37 routes have screenshots at 1024/1280/1440/1920; zoom evidence for `/hr/employees`, `/system/users`, `/payroll`; overlay evidence for requisition drawer and user create dialog.
- **Scope proved:** management workbench; no business SELF; account security retained
- **E2E references:** journeys.spec.ts, self-service.spec.ts, role-matrix.spec.ts
- **Negative / permission evidence:** role-matrix, export denial, workflow decision denial, contract validation, performance read-only, payroll field masking and published read-only.
- **Import / history evidence:** M04/M13/M14/M16/M21 real browser and backend tests (Step 6 + Step 12).
- **Known limitation:** the plan's `E01–E28 from V2.5 05` reference is not resolvable from the repository. This is recorded as `BLOCKED`/Plan Conflict, not claimed as PASS.
