# V2.5 Step 3 — UI audit and design-system shell evidence

Status: Step 3 implementation complete; full-page visual migration is intentionally deferred to
Steps 4–13 after the sample is approved.

## What changed

- `scripts/audit_ui_primitives.mjs` now parses all **212** Vue SFCs with the official Vue 3.5.46
  compiler and walks the template AST. It detects raw controls, tables, forms, native dates,
  manual foreign keys and direct overlays. It is comment-aware and has a small explicit exception
  registry for shared primitives, the current DataTable and the native login form.
- The new gate scans global/shared style sources; page-scoped style literals remain with the
  module migration steps.
- `frontend/src/shared/theme/{tokens,element-theme,motion}.css` is the single V2.5 token source and
  Element Plus mapping. Vendor CSS loads first; no CDN or remote font is used.
- The old teal `:root` block and global `--el-drawer-padding-primary: 0` reset were removed.
- Login, AppShell and the PageShell/Dashboard sample now use V2.5 tokens and Element Plus controls.
  The shell is 224/64 px wide with a 56 px topbar, white surface navigation and the approved violet
  primary.
- The four shell native buttons were replaced with `el-button`; dashboard native `input[type=date]`
  became `el-date-picker`.

## Verification

| Check | Result | Evidence |
|---|---|---|
| AST audit fixtures | PASS — 6/6 | `node --test scripts/tests/audit_ui_primitives.test.mjs` |
| AST scan coverage | 212 SFCs parsed | `ui-audit-baseline.json` |
| Token contract tests | PASS — 4/4 | `theme-tests.log` |
| Focused unit tests | PASS — 27/27 | `unit-focused.log` |
| Typecheck | PASS | `typecheck.log` |
| Production build | PASS (`VITE_API_MODE=http`) | `build.log` |
| Login axe smoke | PASS | `login-a11y.log` |
| Login screenshots | 1440×900 and 1024×768 | `login-1440.png`, `login-1024.png` |

## Recorded FAIL / BLOCKED baseline items

- `mock-smoke-baseline-fail.log`: the mock smoke suite expects the removed “林若桐，下午好”
  workspace heading and lands on `/forbidden` after mock login. This is a baseline fixture/routing
  issue, not a Step 3 visual defect. It is not reported as PASS and is deferred to the workspace/UI
  ownership step.
- `a11y-full-baseline-fail.log`: dashboard/case/payroll axe checks failed because the mock server
  was not serving the expected data and the test could not reach the expected headings. These are
  NOT counted as browser evidence for those pages.
- The full UI audit still reports **1,760** pre-existing violations in page-scoped components
  (raw controls/tables/overlays). They are deliberately not all rewritten in Step 3. Each module
  must remove its own violations in Steps 4–13 before sign-off. The audit gate will be flipped to
  full blocking only when the full migration is complete.
- 200% zoom, keyboard traversal, reduced-motion screenshots and drawer computed-padding evidence
  for all 37 routes are NOT yet executed; they belong to Step 4/13 acceptance and are `BLOCKED`
  until then.

The sample is the visual reference for the remaining modules; token values are frozen by
`themeTokens.spec.ts`.
