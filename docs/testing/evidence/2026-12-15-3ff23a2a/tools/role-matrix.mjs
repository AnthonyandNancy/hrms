import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://localhost:5180';
const OUT = 'docs/testing/evidence/2026-12-15-3ff23a2a';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const DEMO_PASSWORD = process.env.DEMO_SEED_PASSWORD;
if (!ADMIN_PASSWORD || !DEMO_PASSWORD) { console.error('missing password env'); process.exit(2); }
const accounts = [
  ['demo.admin', ADMIN_PASSWORD],
  ['demo.hr', DEMO_PASSWORD],
  ['demo.manager', DEMO_PASSWORD],
  ['demo.employee', DEMO_PASSWORD],
  ['demo.payroll', DEMO_PASSWORD],
  ['demo.payroll.approver', DEMO_PASSWORD],
  ['demo.payroll.publisher', DEMO_PASSWORD],
];
const executable = process.env.CHROMIUM_PATH || undefined;
const browser = await chromium.launch({ headless: true, executablePath: executable });
const results = [];
for (const [username, password] of accounts) {
  const ctx = await browser.newContext({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const consoleErrors = [];
  const badResponses = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push({ text: m.text().slice(0, 300), url: page.url() }); });
  page.on('response', r => { if (r.url().includes('/v1/') && r.status() >= 400) badResponses.push({ status: r.status(), method: r.request().method(), url: r.url().replace(BASE, '') }); });
  const loginResp = await page.request.post(BASE + '/v1/auth/login', { data: { username, password }, headers: { Accept: 'application/json' } });
  const loginJson = await loginResp.json().catch(() => null);
  let rec = { username, loginStatus: loginResp.status(), loginCode: loginJson?.code, mfa: loginJson?.data?.status === 'MFA_REQUIRED' };
  if (loginResp.status() === 200 && loginJson?.data?.status !== 'MFA_REQUIRED') {
    await page.goto(BASE + '/dashboard', { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(600);
    const get = async (u) => { const r = await ctx.request.get(BASE + u, { headers: { Accept: 'application/json' } }); let b = null; try { b = await r.json(); } catch {} return { status: r.status(), body: b }; };
    const me = await get('/v1/me');
    const perms = await get('/v1/me/permissions');
    const dash = await get('/v1/reporting/dashboard?as_of=2026-12-15');
    const users = await get('/v1/users?page=1&page_size=20');
    const roles = await get('/v1/roles?page=1&page_size=20');
    const emp = await get('/v1/employees?page=1&page_size=20&as_of=2026-12-15');
    const d = perms.body?.data ?? {};
    rec = {
      ...rec,
      urlAfterLogin: page.url(), titleAfterLogin: await page.title(),
      meStatus: me.status, me: me.body?.data ? { id: me.body.data.id, username: me.body.data.username, roles: me.body.data.roles, is_privileged: me.body.data.is_privileged, company_name: me.body.data.company_name } : null,
      permsStatus: perms.status,
      perms: {
        action_codes: d.action_codes?.length ?? null,
        accessible_pages: d.accessible_pages?.length ?? null,
        page_codes: d.accessible_pages?.map(p => p.page_code) ?? [],
        menus: d.menus?.length ?? null,
        page_actions_keys: d.page_actions ? Object.keys(d.page_actions).length : null,
        action_count_total: d.page_actions ? Object.values(d.page_actions).reduce((a, v) => a + (Array.isArray(v) ? v.length : 0), 0) : null,
        grants: d.grants?.map(g => ({ capability: g.capability, anchor_type: g.anchor_type, anchor_id: g.anchor_id, field_profile: g.field_profile })) ?? [],
        ui_business_permissions: d.ui_business_permissions ?? [],
      },
      probes: {
        dashboard: { status: dash.status, code: dash.body?.code, headcount: dash.body?.data?.metrics?.find?.(m => (m.key ?? m.code) === 'headcount')?.value ?? dash.body?.data?.metrics?.[0]?.value },
        users: { status: users.status, total: users.body?.data?.total ?? null, count: users.body?.data?.items?.length ?? null },
        roles: { status: roles.status, count: roles.body?.data?.items?.length ?? roles.body?.data?.length ?? null },
        employees: { status: emp.status, total: emp.body?.data?.total ?? null, count: emp.body?.data?.items?.length ?? null },
      },
      navLinks: await page.locator('nav[aria-label="主导航"] a').evaluateAll(as => as.map(a => ({ text: a.textContent?.trim(), href: a.getAttribute('href') }))).catch(() => []),
      consoleErrors, badResponses,
    };
  } else {
    rec.consoleErrors = consoleErrors;
  }
  results.push(rec);
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'role-matrix.json'), JSON.stringify({ generatedAt: new Date().toISOString(), base: BASE, accounts: results }, null, 2));
for (const r of results) {
  console.log(JSON.stringify({ username: r.username, login: r.loginStatus, mfa: r.mfa, pages: r.perms?.accessible_pages, actions: r.perms?.action_count_total, uiPerms: r.perms?.ui_business_permissions?.length, nav: r.navLinks?.length, probes: r.probes, bad: r.badResponses?.filter(x=>!x.url.includes('/v1/me')) }));
}
