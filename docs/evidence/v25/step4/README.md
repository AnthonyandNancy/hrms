# V2.5 Step 4 — shared UI primitive evidence

Status: complete.

## Implemented

- `FormDrawer` and `FormDialog`: sm/md/lg widths, responsive max width, fixed header/footer,
  scrollable body, 24 px body padding, busy locking, dirty-close request, discard confirmation,
  server field-error mapping, submit error, focus-on-open, backward-compatible `confirm` event.
- `PageShell`: breadcrumb, actions/body slots, `loading|empty|error|forbidden|partial` states,
  retry/back events and request-id disclosure.
- `BusinessForm`: Element Plus model/rules, 1/2-column layout, top or 120 px labels, server field
  errors and action slot.
- `SearchPanel`: inline filters, whitelist serialization, query/reset events and query summary.
- `DataTable`: Element Plus columns/pagination with preserved `columns`, `rows`, `total`, `page`,
  `pageSize`, `rowKey`, cell/toolbar/empty/search slots, pagination events, loading/error/empty
  states, object-safe display and accessible caption summary.

## Verification

| Check | Result |
|---|---|
| RED before implementation | 5 failed / 10 (recorded) |
| Shared primitive tests | PASS — 14/14 |
| DataTable contract tests | PASS — 5/5 |
| Affected consumer suites | PASS — 7 files / 76 tests |
| Typecheck | PASS |
| Lint | PASS |
| Production build (`VITE_API_MODE=http`) | PASS |
| AST audit still parses | 214 SFCs; 1,765 remaining page-owned violations |

## Explicitly not claimed

- `pnpm test:unit` full suite and `pnpm gate:all` are not yet rerun after Step 4; they run before the
  Step 4 commit and again in final acceptance.
- Browser checks for drawer padding at 200% zoom, dirty-close/Esc, focus restore and teleported
  poppers are **BLOCKED** until the Step 13 visual/E2E pass. Unit tests cover the event contract,
  not the rendered geometry.
- The page-level violations reported by the AST gate belong to each module's migration step and
  are not represented as fixed.
