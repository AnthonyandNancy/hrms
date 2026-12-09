// Capture only allowlisted metadata. Local synthetic deployment and normal UI session only.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

delete process.env.PWDEBUG
delete process.env.DEBUG
process.env.PLAYWRIGHT_BROWSERS_PATH = 'D:/Develop/playwright-browsers'
const { chromium } = createRequire(resolve('frontend/package.json'))('@playwright/test')
const origin = 'http://localhost:5180'
const sha = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391'
const zone = 'Asia/Singapore' // explicit browser setting; not the source of business dates
const auditSearch = 'zzzauditf75f088e'
const auditMonth = '2026-12' // fixed audit input, matches server month when captured
const doc = {
  schema: 1, startedAtUTC: new Date().toISOString(), browserTimezone: zone, auditMonth, auditSearch,
  deployment: null, auth: {}, views: [], cleanup: {}, guardBlocked: [], console: [],
}
const resultFile = new URL('./live-workspaces-observed.json', import.meta.url)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const symbol = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(value) ? value : null
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null
const requestId = value => typeof value === 'string' && /^[a-zA-Z0-9-]{16,64}$/.test(value) ? value : null
const need = (cond, name) => { if (!cond) throw new Error(name) }
const errorType = err => ['TimeoutError', 'Error', 'TypeError'].includes(err?.name) ? err.name : 'Other'
const id = value => '[data-testid="' + value + '"]'
const row = value => id(value) + ' .el-table__body tbody > tr.el-table__row'
const prefix = value => '[data-testid^="' + value + '"]'
const rows = Object.freeze({
  'attendance-summary': {},
  'attendance-punches': { records: row('attendance-record-table'), punches: row('attendance-punch-table') },
  'leave-requests': { requests: '.leave-requests__table .el-table__body tbody > tr.el-table__row' },
  'leave-types': { types: row('leave-types-table') },
  'overtime-requests': { requests: row('overtime-ledger-table') },
  'overtime-policies': { policies: row('overtime-policy-table') },
  'travel-requests': { requests: row('travel-request-table') },
  'travel-policies': { policies: row('travel-policy-table') },
  'requisition-default': { requests: row('requisition-table') },
  'requisition-filter': { requests: row('requisition-table') },
  'candidate-pipeline': { candidates: '.candidate-pipeline .pipeline-card' },
  'candidate-filter': { candidates: '.candidate-pipeline .pipeline-card' },
  'training-plans': { plans: row('training-plans-table') },
  'training-courses': { courses: row('training-courses-table') },
  'performance-default': { cycles: row('performance-cycle-table') },
  'performance-filter': { cycles: row('performance-cycle-table') },
  'benefit-plans': { plans: row('benefit-plan-table') },
  'benefit-transactions': { transactions: row('benefit-transaction-table') },
  'payroll-default': { runs: row('payroll-run-table') },
  'payroll-filter': { runs: row('payroll-run-table') },
})
const projects = [
  ['/attendance','attendance-summary','attendance-punches','[data-page="attendance"]'],
  ['/leave','leave-requests','leave-types','[data-page="leave"]'],
  ['/overtime','overtime-requests','overtime-policies','[data-testid="overtime-tabs"]'],
  ['/travel','travel-requests','travel-policies',id('travel-workspace')],
  ['/recruitment/requests','requisition-default','requisition-filter',id('requisition-create') + ', ' + id('requisition-filters') + ', ' + id('requisitions-forbidden')],
  ['/recruitment/candidates','candidate-pipeline','candidate-filter',id('candidate-view-pipeline')],
  ['/training','training-plans','training-courses',id('training-workspace-tabs') + ', ' + id('training-program-create') + ', ' + id('training-forbidden')],
  ['/performance','performance-default','performance-filter','[data-page="performance-workspace"]'],
  ['/benefits','benefit-plans','benefit-transactions',id('benefits-page')],
  ['/payroll','payroll-default','payroll-filter','[data-page="payroll-workspace"]'],
]
const actions = [
  'open-correction','attendance-export','attendance-record-correct-{row}',
  'open-leave-request','open-leave-on-behalf','leave-on-behalf-open','leave-on-behalf','leave-cancel-{row}','leave-revoke-{row}','leave-type-create','leave-type-edit-{row}',
  'open-overtime-request','overtime-policy-create','overtime-policy-retire-{row}',
  'travel-request-open','travel-detail-{row}','travel-change-{row}','travel-cancel-{row}','travel-policy-publish',
  'requisition-create','requisition-detail-{row}','requisition-edit-{row}','requisition-close-{row}',
  'candidate-import-open','candidate-move-{row}','training-program-create','training-plan-create','training-course-create','training-course-edit-{row}',
  'performance-bonus-mapping-open','performance-cycle-create','performance-open-cycle',
  'benefit-plan-create','benefit-transaction-create','benefit-transaction-reverse-{row}','payroll-run-create',
]
const views = [
  'attendance-tabs','attendance-records-tab','attendance-tab-devices','attendance-calendar',
  'leave-tab-requests','leave-tab-types','leave-requests-empty',
  'overtime-panel-requests','overtime-panel-policies','overtime-unconfigured','overtime-policy-unconfigured',
  'travel-requests-panel','travel-policies-panel','travel-requests-empty','travel-policies-unconfigured',
  'requisition-filters','candidate-view-pipeline','candidate-view-list',
  'training-plans-panel','training-courses-panel','training-workspace-tabs','performance-filters',
  'benefit-plans-panel','benefit-transactions-panel','benefits-tabs','benefit-empty','benefit-transaction-empty','payroll-batches-panel',
]
const displayedTotals = {
  attendanceRecords: '.attendance-records__header .attendance-records__count',
  attendancePunches: '.attendance-punches .attendance-records__count',
  leaveRequests: id('leave-filter-ALL') + ' .leave-requests__filter-count',
  overtimeRequests: '.overtime-workspace__panel-header .overtime-workspace__badge',
  requisition: id('requisition-table') + ' .data-table__count',
  candidatePipeline: '.candidate-pipeline .pipeline-column__count',
  performance: id('performance-cycle-table') + ' .data-table__count',
  payrollRuns: id('payroll-run-table') + ' .data-table__count',
  payrollFilter: '.payroll-batches__filter-note',
  travelRequests: id('travel-request-table') + ' .data-table__count',
  travelPolicies: id('travel-policy-table') + ' .data-table__count',
  benefitPlans: id('benefit-plan-table') + ' .data-table__count',
  benefitTransactions: id('benefit-transaction-table') + ' .data-table__count',
}
const markers = {
  loading: '.loading-state,[data-testid="data-table-loading"],[data-testid="benefit-loading"],[data-testid="benefit-transaction-loading"]',
  error: '.error-state,.boundary,.attendance-records__error,.attendance-workspace__error,[data-testid="benefit-error"],[data-testid="overtime-error"]',
  partial: '[data-testid$="-partial"],[data-testid="benefit-enrollment-count-truncated"]',
  empty: '.empty-state,.overtime-workspace__empty,.leave-requests__empty,[data-testid$="-unconfigured"],[data-testid="leave-types-empty"],[data-testid="benefit-empty"],[data-testid="benefit-transaction-empty"]',
  forbidden: '[data-testid$="-forbidden"]',
}
const manifest = new Set(projects.map(([path]) => path).concat(['/login','/account']))
const getOnly = new Set([
  '/v1/me','/v1/auth/csrf','/v1/me/permissions','/v1/meta','/v1/tasks/my','/v1/engagement/notices',
  '/v1/time/attendance/devices','/v1/time/attendance/records','/v1/time/punches',
  '/v1/time/leave/types','/v1/time/leave/policies','/v1/time/leave/requests','/v1/time/leave/balances',
  '/v1/time/overtime/policies','/v1/time/overtime/requests','/v1/travel/requests','/v1/travel/policies',
  '/v1/recruitment/requisitions','/v1/recruitment/candidates','/v1/org-units/tree',
  '/v1/training/plans','/v1/training/programs','/v1/training/sessions','/v1/training/courses',
  '/v1/performance/cycles','/v1/benefits/plans','/v1/benefits/enrollments','/v1/benefits/transactions',
  '/v1/payroll/runs',
])
// Only the app receives the CSRF/identity/session payloads; the evidence collector never reads them.
const statusOnlyAuth = new Set(['/v1/me','/v1/auth/csrf','/v1/auth/login','/v1/auth/logout'])
const jobs = new Set()
let browser, context, page, authAttempted = false, loggedOut = false, stageName = 'preflight'
let nowView = null
const bucketByRequest = new WeakMap()
const safePath = raw => {
  if (!raw) return null
  try {
    const url = new URL(raw, origin)
    if (url.origin !== origin) return '(external)'
    if (getOnly.has(url.pathname) || statusOnlyAuth.has(url.pathname) || manifest.has(url.pathname)) return url.pathname
    if (/^\/assets\/[a-zA-Z0-9_./-]+$/.test(url.pathname)) return url.pathname
    return url.pathname.startsWith('/v1/') ? '(out-of-scope API)' : '(out-of-scope path)'
  } catch { return null }
}
function requestParams(url) {
  const result = {}
  for (const [key, value] of url.searchParams) {
    if (['page','page_size','per_page','limit'].includes(key) && /^\d{1,4}$/.test(value)) result[key] = value
    else if (['as_of','from','to','month','period'].includes(key) && /^\d{4}-\d{2}(-\d{2})?$/.test(value)) result[key] = value
    else if (['active','view','scope','filter','status','tab'].includes(key) && /^[A-Za-z_]{1,30}$/.test(value)) result[key] = value
    else if (['q','search'].includes(key) && value === auditSearch) result[key] = value
    else if (key === 'program_id') result[key] = '{id redacted}'
    else result['(other param)'] = '{redacted}'
  }
  return result
}
function responseMeta(http, rid, body, url) {
  const data = body?.data
  const list = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : null)
  const out = {
    path: url.pathname, http, code: symbol(body?.code ?? body?.error?.code), status: symbol(body?.status ?? data?.status),
    request_id: requestId(body?.request_id ?? rid),
  }
  if (out.code === 'OK' && list !== null) out.items = list.length
  const total = number(data?.total ?? data?.pagination?.total ?? data?.meta?.total ?? body?.meta?.total)
  if (out.code === 'OK' && total !== null) out.total = total
  const partial = data?.partial ?? data?.meta?.partial
  if (typeof partial === 'boolean') out.partial = partial
  if (['LIVE','STALE','MATERIALIZED'].includes(data?.freshness)) out.freshness = data.freshness
  const asOf = data?.as_of
  if (typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asOf)) out.as_of = asOf
  if (url.pathname === '/v1/time/leave/types' && out.code === 'OK' && list !== null) {
    out.activeItems = list.filter(item => item.status === 'ACTIVE').length
  }
  const p = requestParams(url)
  if (Object.keys(p).length) out.params = p
  return out
}
const handled = req => {
  const url = new URL(req.url())
  return url.origin === origin && (getOnly.has(url.pathname) || statusOnlyAuth.has(url.pathname))
}
async function settle(view) {
  const start = Date.now()
  while (Date.now() - start < 10000) {
    if (view.pending === 0 && Date.now() - view.lastActivity > 750
      && !(await page.locator('#main-content').locator(markers.loading).filter({ visible: true }).count().catch(() => 0))) return true
    await sleep(110)
  }
  return false
}
async function snapshot(view, root) {
  const fields = await page.evaluate(({ root, table, actions, views, markers, displayedTotals }) => {
    const main = document.querySelector('#main-content') ?? document.body
    const visible = e => !!(e?.getClientRects().length && getComputedStyle(e).visibility === 'visible' && !e.closest('[aria-hidden="true"]'))
    const active = selector => [...main.querySelectorAll(selector)].filter(visible)
    const states = Object.fromEntries(Object.entries(markers).map(([k, sel]) => [k, active(sel).length]))
    const shownRows = Object.fromEntries(Object.entries(table).map(([k, sel]) => [k, active(sel).length]))
    const uiTotals = {}
    for (const [name, sel] of Object.entries(displayedTotals)) {
      const counts = active(sel).map(node => {
        const m = node.textContent.match(/^\s*(?:筛选结果共\s*|共\s*)?(\d+)(?:\s*(?:条|批|$))/)
        return m ? Number(m[1]) : null
      }).filter(Number.isSafeInteger)
      if (counts.length) uiTotals[name] = counts.reduce((a,b) => a+b, 0)
    }
    const ids = [...main.querySelectorAll('[data-testid]')]
    const controlMeta = (key, dynamic) => {
      const keyPrefix = dynamic ? key.slice(0,-5) : key
      const present = ids.filter(node => {
        const t = node.getAttribute('data-testid')
        return dynamic ? t.startsWith(keyPrefix) && /^\d+(?:-\d{4}-\d{2}-\d{2})?$/.test(t.slice(keyPrefix.length)) : t === key
      })
      const seen = present.filter(visible)
      const disabled = seen.filter(e => e.matches(':disabled,[aria-disabled="true"],[disabled],.is-disabled')).length
      return { present: present.length, visible: seen.length, disabled }
    }
    const stateTitles = {
      needsEmployee: '请选择员工', needsMonth: '请选择业务月份',
      emptyAttendanceRecords: '当前条件下没有考勤明细', emptyAttendancePunches: '当前条件下没有原始打卡',
      emptyLeave: '暂无请假数据', overtimeUnconfigured: '尚未配置公司加班规则',
      emptyTravelRequests: '暂无出差申请', emptyTravelPolicies: '差旅政策尚未配置',
      emptyRequisition: '还没有招聘需求', emptyCandidates: '还没有候选人',
      emptyTrainingPlans: '还没有培训计划', emptyTrainingCourses: '还没有课程',
      emptyPerformance: '还没有绩效周期', emptyPerformanceFilter: '当前筛选没有绩效周期',
      emptyBenefitPlans: '尚未配置福利方案', emptyBenefitTransactions: '尚无缴费台账',
      emptyPayroll: '还没有工资批次', emptyPayrollFilter: '当前筛选没有工资批次',
    }
    const stateLabels = Object.fromEntries(Object.entries(stateTitles).map(([k, title]) =>
      [k, active('.state-panel__title,.panel__title').some(e => e.textContent.trim() === title)]))
    stateLabels.emptyOvertimeRequests = active('.overtime-workspace__empty').some(e =>
      e.textContent.trim() === '当前授权范围内暂无可显示的加班申请。')
    const uiErrorRequestIds = active('[data-testid="request-id"] .mono')
      .map(e => e.textContent.trim()).filter(x => /^[a-zA-Z0-9-]{16,64}$/.test(x))
    return {
      rootVisible: active(root).length > 0, states, stateLabels, shownRows, uiTotals, uiErrorRequestIds,
      visibleViewMarkers: views.filter(key => ids.some(node => node.getAttribute('data-testid') === key && visible(node))),
      actionControls: Object.fromEntries(actions.map(key => [key, controlMeta(key,key.endsWith('{row}'))])
        .filter(([,p]) => p.present !== 0)),
      loadingSeen: window.__fhrLocalAudit?.loadingSeen === true,
      buildMatches: document.querySelector('[data-testid="build-sha"]')?.textContent.includes('f75f088e') ?? null,
    }
  }, { root, table: rows[view.name], actions, views, markers, displayedTotals })
  return {
    ...fields, finalPath: safePath(page.url()),
    uiQuery: Object.fromEntries([...new URL(page.url()).searchParams].map(([k,v]) => {
      return ['tab','month','view'].includes(k) && /^[A-Za-z0-9_-]{1,23}$/.test(v) ? [k,v] :
        ['program','session'].includes(k) ? [k,'{id redacted}'] : ['(other param)','{redacted}']
    })),
  }
}
function viewOf(name, requestedPath) {
  const view = { name, requestedPath, api: [], attemptErrors: [], pending: 0, lastActivity: Date.now() }
  doc.views.push(view)
  nowView = view
  stageName = name
  return view
}
async function runView(name,path,root,op) {
  const view = viewOf(name, path)
  try {
    await page.evaluate(() => { if (window.__fhrLocalAudit) window.__fhrLocalAudit.loadingSeen = false }).catch(() => {})
    await op()
    await page.locator(root).filter({ visible: true }).first().waitFor({state:'visible',timeout:3500}).catch(() => {})
    view.settled = await settle(view)
  } catch (err) { view.toolError = errorType(err) }
  try { view.ui = await snapshot(view,root) }
  catch (err) { view.snapshotError = errorType(err) }
  delete view.pending
  delete view.lastActivity
}
const role = (name, aRole) => page.getByRole(aRole || 'button', { name, exact:true })
const click = node => node.filter({ visible: true }).click({ timeout:4500 })
const nav = path => page.goto(origin+path,{waitUntil:'domcontentloaded',timeout:11000})
const waitApi = (path,method) => page.waitForResponse(r => new URL(r.url()).origin === origin &&
  new URL(r.url()).pathname === path && r.request().method() === method,{timeout:8500})
async function fillAndQuery(input, value) {
  // SearchPanel renders a native submit button; Element Plus may put the
  // test id on the input wrapper or on the input itself.
  const test = id(input)
  const textbox = page.locator('input' + test + ', ' + test + ' input').filter({visible: true})
  const submit = page.locator('form.search-panel:has(' + test + ') button[type="submit"]').filter({visible: true})
  nowView.filterControl = { inputTestId: input, textboxCount: await textbox.count(), submitCount: await submit.count(), stage: 'fill' }
  await textbox.fill(value,{timeout:4500})
  nowView.filterControl.valueMatches = await textbox.inputValue({timeout:4500}) === value
  nowView.filterControl.stage = 'submit'
  await submit.click({timeout:4500})
  nowView.filterControl.stage = 'submitted'
}
const follow = {
  'attendance-punches': () => nav('/attendance?tab=punches&month='+auditMonth),
  'leave-types': () => click(page.getByTestId('leave-tab-types')),
  'overtime-policies': () => click(page.getByTestId('overtime-tab-policies')),
  'travel-policies': () => click(role('差旅政策','tab')),
  'requisition-filter': () => fillAndQuery('requisition-search',auditSearch),
  'candidate-filter': () => fillAndQuery('candidate-search',auditSearch),
  'training-courses': () => click(role('课程','tab')),
  'performance-filter': () => fillAndQuery('performance-name-filter',auditSearch),
  'benefit-transactions': () => click(page.getByTestId('benefits-tab-transactions')),
  'payroll-filter': () => fillAndQuery('payroll-period-filter',auditMonth),
}

try {
  const metaUrl = new URL('/v1/meta',origin)
  const api = await fetch(metaUrl,{redirect:'error',signal:AbortSignal.timeout(6500)})
  const meta = await api.json()
  doc.deployment = {
    ...responseMeta(api.status,api.headers.get('x-request-id'),meta,metaUrl),
    local: meta.data?.environment === 'local', backendMatches: meta.data?.commit === sha, spaMatches: meta.data?.spa_build_sha === sha,
  }
  need(doc.deployment.local && doc.deployment.backendMatches && doc.deployment.spaMatches, 'pin')
  stageName = 'launch'
  // The factoryHR package expects 1234, while this local browser cache contains 1254.
  browser = await chromium.launch({headless:true, executablePath:'D:/Develop/playwright-browsers/chromium-1254/chrome-win64/chrome.exe'})
  doc.chromiumVersion = browser.version()
  context = await browser.newContext({ timezoneId: zone, acceptDownloads:false, serviceWorkers:'block', viewport:{width:1440,height:1000} })
  await context.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const method = req.method()
    const same = url.origin === origin
    const asset = /^\/(?:assets\/[a-zA-Z0-9_./-]+|favicon\.(?:ico|svg)|manifest\.webmanifest)$/.test(url.pathname)
    const reads = getOnly.has(url.pathname) || (req.isNavigationRequest() && manifest.has(url.pathname)) || asset
    const auth = (stageName === 'attendance-summary' && authAttempted && url.pathname === '/v1/auth/login') ||
      (stageName === 'logout' && url.pathname === '/v1/auth/logout')
    if (same && (method === 'GET' && reads || method === 'POST' && auth)) return route.continue()
    doc.guardBlocked.push({ stage:stageName, path:safePath(req.url()), method })
    return route.abort('blockedbyclient')
  })
  await context.addInitScript(loadingSelector => {
    const store = { loadingSeen:false }
    Object.defineProperty(window,'__fhrLocalAudit',{value:store})
    const probe = () => {
      if ([...(document.querySelector('#main-content')?.querySelectorAll(loadingSelector) ?? [])]
        .some(el => el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible')) store.loadingSeen = true
    }
    new MutationObserver(probe).observe(document,{ childList:true,subtree:true,attributes:true,attributeFilter:['class','style'] })
  }, markers.loading)
  stageName = 'login-page'
  page = await context.newPage()
  page.on('console', event => {
    if (!['warning','error','assert'].includes(event.type())) return
    doc.console.push({ type:event.type(), source:safePath(event.location().url), path:safePath(page.url()) })
  })
  page.on('pageerror',() => doc.console.push({type:'pageerror',source:null,path:safePath(page.url())}))
  page.on('request', req => {
    if (!handled(req)) return
    const view = nowView
    if (view) {
      bucketByRequest.set(req,view)
      view.pending++
      view.lastActivity = Date.now()
    }
  })
  page.on('requestfailed', req => {
    const view = bucketByRequest.get(req)
    if (!view) return
    view.pending--
    view.lastActivity = Date.now()
    view.attemptErrors.push({method:req.method(),path:safePath(req.url())})
  })
  page.on('response', resp => {
    const req = resp.request()
    if (!handled(req)) return
    const url = new URL(resp.url())
    const view = bucketByRequest.get(req)
    const noBody = statusOnlyAuth.has(url.pathname)
    const work = (async () => {
      const body = noBody ? null : await resp.json().catch(() => null)
      const entry = { method:req.method(), ...responseMeta(resp.status(),resp.headers()['x-request-id'],body,url) }
      if (url.pathname === '/v1/me/permissions' && Array.isArray(body?.data?.accessible_pages)) {
        entry.targetPageProjection = Object.fromEntries(projects.map(([p]) => {
          const found = body.data.accessible_pages.find(item => item.path === p)
          return [p,found ? { present:true, state:symbol(found.state) } : {present:false}]
        }))
      }
      if (view) view.api.push(entry)
      else if (url.pathname.startsWith('/v1/auth/') || url.pathname === '/v1/me')
        (doc.auth.bootstrap ??= []).push(entry)
    })().catch(() => { if (view) view.attemptErrors.push({method:req.method(),path:safePath(req.url())}) })
    jobs.add(work)
    void work.finally(() => {
      jobs.delete(work)
      if (view) { view.pending--; view.lastActivity = Date.now() }
    })
  })
  await nav('/login?redirect=%2Fattendance')
  await page.locator('#login-username').fill('demo.admin',{timeout:5000})
  {
    stageName = 'protected-local-demo-configuration'
    let credential = execFileSync('docker',['exec','factoryhr-php-app-1','sh','-c',
      'if [ "$APP_ENV" = local ]; then printf "%s" "$DEMO_SEED_PASSWORD"; fi'],
      {stdio:['ignore','pipe','ignore'], timeout:5000, encoding:'utf8'})
    try {
      need(credential.length >= 12, 'local-demo-unavailable')
      await page.locator('#login-password').fill(credential,{timeout:5000})
    } finally { credential = null }
  }
  for (const [path, base, secondary, root] of projects) {
    if (base === 'attendance-summary') {
      await runView(base,path,root,async () => {
        authAttempted=true
        const [login] = await Promise.all([waitApi('/v1/auth/login','POST'),click(role('登录'))])
        doc.auth.login = { http:login.status(), path:'/v1/auth/login', request_id:requestId(login.headers()['x-request-id']), bodyRead:false }
        need(login.ok(), 'login-rejected')
        await page.waitForURL(u => u.pathname === path,{timeout:7500})
      })
      if (doc.auth.login?.http !== 200 || new URL(page.url()).pathname === '/login') {
        doc.blockedAt = 'normal-ui-login'
        break
      }
    } else {
      await runView(base,path,root,() => nav(path))
    }
    await runView(secondary,path,root,follow[secondary])
  }
} catch (err) {
  doc.blockedAt = stageName
  doc.blockedType = errorType(err)
} finally {
  nowView = null
  if (page && authAttempted) {
    stageName = 'logout'
    try {
      doc.cleanup.phase = 'shell';
      if (!(await role('打开账户菜单').isVisible())) await nav('/attendance')
      await click(role('打开账户菜单'))
      doc.cleanup.phase = 'logout_menu';
      await click(page.getByText('退出登录',{exact:true}))
      doc.cleanup.phase = 'confirm_logout';
      const [logout] = await Promise.all([waitApi('/v1/auth/logout','POST'),click(role('退出'))])
      loggedOut = logout.ok()
      doc.cleanup.logout = { method:'POST', path:'/v1/auth/logout', http:logout.status(), request_id:requestId(logout.headers()['x-request-id']), bodyRead:false, redirect:null }
      await page.waitForURL(u => u.pathname === '/login',{timeout:5500})
      doc.cleanup.logout.redirect = '/login'
      if (loggedOut) {
        stageName = 'post-logout-bootstrap'
        doc.cleanup.phase = 'post_logout_bootstrap';
        const [me] = await Promise.all([waitApi('/v1/me','GET'),nav('/account')])
        await page.waitForURL(u => u.pathname === '/login',{timeout:5000})
        doc.cleanup.afterLogout = { method:'GET', path:'/v1/me', http:me.status(), request_id:requestId(me.headers()['x-request-id']), bodyRead:false, redirect:'/login' }
        doc.cleanup.phase = 'finished';
      }
    } catch (err) { doc.cleanup.toolStage = stageName; doc.cleanup.toolError = errorType(err) }
  }
  await Promise.race([Promise.allSettled([...jobs]),sleep(1500)])
  if (context) { await context.close().then(() => { doc.cleanup.contextClosed = true },() => {doc.cleanup.contextClosed=false}) }
  if (browser) { await browser.close().then(() => { doc.cleanup.browserClosed = true },() => {doc.cleanup.browserClosed=false}) }
  doc.endedAtUTC = new Date().toISOString()
  writeFileSync(resultFile, JSON.stringify(doc, null, 2) + '\n')
  process.stdout.write(JSON.stringify({ views:doc.views.length, blockedAt:doc.blockedAt ?? null, cleanup:doc.cleanup, guardBlocked:doc.guardBlocked.length })+'\n')
}

