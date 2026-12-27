# R26-NATIVE-1+2 — root amendments to the frozen brief

The frozen brief remains unchanged for baseline integrity. This amendment supersedes only its concrete core-module path:

- Brief originally pinned `D:/Develop/playwright-mcp/node_modules/playwright-core/lib/coreBundle.js`.
- Independent spec review and Root read-only package inspection showed `lib/coreBundle.js` exports 13 non-browser internals and `chromium` is `undefined`.
- The installed package entry `require('D:/Develop/playwright-mcp/node_modules/playwright-core')` (package export `./index.js`) exposes `chromium` with `launch` as a function. The approved plan's `const core = 'D:/Develop/playwright-mcp/node_modules/playwright-core'` path is therefore used.
- Implementation remains lazy: no top-level require of the package; the package entry is requested only inside `resolveBrowserType()` during `connect()` when no `browserType` is injected. Unit tests inject a fake browser type and intercept `Module._load` to prove the deferred path without loading the real package.
- The one-time Root export inspection log is `installed-core-entry-readonly-check.log` (414B, SHA256 `749fa801d7bf8442ccf3149bb4a54a894fbd214d00c31b4c4c05a193c173ead2`). It required the installed package and inspected the export table only: `browser_launched=false`, `connect_called=false`, `fetch_called=false`.
