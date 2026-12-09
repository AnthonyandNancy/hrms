// Loaded by governance-readonly.mjs with its existing isolated-browser guards.
export async function run({page, t, inp, vis, go, wait, take, extract, invoke, ok, mList, observeRows, safeQ, noMoreWrites, syncNetwork}) {
 const waitCount = (selector, count) => page.waitForFunction(
   ({selector,count}) => document.querySelectorAll(selector).length === count, {selector,count}, {timeout:4500});
 const userCount='[data-testid="user-display-name"]';
 const userList='/v1/users';
 const errorEvent=/^\/v1\/lifecycle\/cases\/\d+$/;
 const noUsers=page.getByText('当前筛选下没有用户',{exact:true});
 const userSearch=inp('user-search');
 const submit=()=>t('user-filter-submit').click({timeout:4500});
 const reset=()=>t('user-filter-reset').click({timeout:4500});
 const equalDate=(raw,shown)=> typeof raw==='string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) && shown.replaceAll('/','-')===raw;

 await invoke('LIVE-ADM-002','/system/users',async()=>{
   const start=await take(userList,()=>go('/system/users'));
   const baseline=start.info.total;
   await waitCount(userCount,baseline);
   await userSearch.fill(' '+safeQ+' ');
   const matched=await take(userList,submit);
   await vis(noUsers);
   // Wait for the actual table and the reset control; not an arbitrary delay or early race.
   const resetCount=before=>page.waitForFunction(({before})=>document.querySelectorAll('[data-testid="user-display-name"]').length===before ||
     (!document.querySelector('[data-testid="user-filter-submit"]')?.classList.contains('is-loading') &&
       [...document.querySelectorAll('h2,h3')].some(h=>h.textContent.trim()==='当前筛选下没有用户')),{before},{timeout:4500});
   const afterReset=await take(userList,reset);
   await resetCount(baseline);
   const afterResetUi={rows:await page.locator(userCount).count(),keywordRetained:(await userSearch.inputValue()).trim()===safeQ};
   if(afterResetUi.rows===0) await vis(noUsers);
   await userSearch.fill('');
   const afterManual=await take(userList,submit);
   await waitCount(userCount,baseline);
   const pass=mList(start)&&mList(matched)&&matched.info.query.q===safeQ&&matched.info.total===0&&
     baseline>0&&mList(afterReset)&&!Object.hasOwn(afterReset.info.query,'q')&&afterReset.info.total===baseline&&
     afterResetUi.rows===baseline&&!afterResetUi.keywordRetained&&mList(afterManual)&&afterManual.info.total===baseline&&
     !Object.hasOwn(afterManual.info.query,'q');
   return {pass,baseline,afterResetUi,clearedManually:(await userSearch.inputValue())==='',manualRows:await page.locator(userCount).count()};
 });

 await invoke('LIVE-ADM-008','/system/users',async()=>{
   const status=t('filter-status');
   const pick=async () => {
     await status.locator('.el-select__wrapper').click({timeout:4500});
     await page.getByRole('option',{name:'启用',exact:true}).filter({visible:true}).click({timeout:4500});
   };
   await pick();
   const x=await take(userList,submit);
   if(x.rows.length>0)await waitCount(userCount,x.rows.length);else await vis(noUsers);
   const wanted='ACTIVE';
   const statusesMatch=x.rows.length>0 && x.rows.every(r=>r.status===wanted);
   return {pass:mList(x)&&x.info.query.status===wanted&&statusesMatch&&await page.locator(userCount).count()===x.rows.length,expectedStatus:wanted,statusesMatch,shown:await page.locator(userCount).count()};
 });

 await invoke('LIVE-ADM-005','/system/pages/:pageCode/permissions',async()=>{
   await take('/v1/system/pages',()=>go('/system/pages'),['pages']);
   const table=t('system-pages-table');
   await vis(table.locator('tbody tr.el-table__row').first());
   const candidates=table.locator('button[data-testid^="page-ui-permissions-"]:not([data-testid^="page-ui-permissions-menu-group-"])').filter({visible:true});
   const control=candidates.first();
   if(!await control.isVisible()) return {status:'BLOCKED',reason:'no visible non-directory permission entry on first page'};
   const code=(await control.getAttribute('data-testid')).slice('page-ui-permissions-'.length);
   const x=await take('/v1/system/pages/'+encodeURIComponent(code)+'/ui-permissions',()=>control.click({timeout:4500}),['permissions']);
   const root=t('system-page-ui-permissions-view');
   await vis(root);
   const ready=await page.waitForFunction(()=>{const root=document.querySelector('[data-testid="system-page-ui-permissions-view"]');return root&&root.getAttribute('aria-busy')!=='true';},null,{timeout:5500}).then(()=>true,()=>false);
   if(!ready)return {status:'UNVERIFIED',reason:'child view did not settle'};
   const rendered=t('system-page-ui-permissions-table').locator('tbody tr.el-table__row').filter({visible:true});
   const recognized=x.rows.filter(row=>typeof row.permission_key==='string'&&row.permission_key.trim()!=='').length;
   const shown=await rendered.count(), empty=await t('page-ui-permission-empty').isVisible();
   const childMatches=decodeURIComponent(new URL(page.url()).pathname)==='/system/pages/'+code+'/permissions';
   const version=Number(x.data.catalog_version??0);
   const partial=await root.getByRole('alert').count();
   const headings=await root.locator('h1').count();
   const pass=mList(x)&&childMatches&&version>0&&recognized===x.rows.length&&((shown===recognized&&shown>0)||(shown===0&&recognized===0&&empty))&&partial===0;
   return {pass,selectedBusinessPage:true,recognized,shown,empty,childMatches,version,partial,headings};
 });

 await invoke('LIVE-ACC-001','/account',async()=>{
   const [m,s,f]=await Promise.all([wait('/v1/me'),wait('/v1/auth/sessions'),wait('/v1/auth/mfa/status'),go('/account')]);
   // In-memory inspection only; no emitted session identifiers, hints or row values.
   const [actor,sessions,mfa]=await Promise.all([extract(m),extract(s,['sessions']),extract(f)]);
   actor.info.bodyList=false;actor.info.count=null;
   syncNetwork([actor.info,sessions.info,mfa.info]);
   const profile=t('account-profile-facts'), list=t('session-list');
   await vis(profile);
   await vis(list.getByTestId('current-session-marker'));
   const actorMatches=actor.data.username==='demo.admin' &&
     (await profile.locator('dd').nth(1).innerText()).trim()===actor.data.username;
   const current=sessions.rows.filter(s=>s.current===true).length;
   const onlyCurrent=await list.locator('[data-testid^="session-row-"]').count()===current;
   const toggle=t('toggle-other-sessions');
   let expandedMatches=null, collapsedMatches=null;
   if(sessions.rows.length>current) {
     await toggle.click({timeout:4500});
     await waitCount('[data-testid^="session-row-"]',sessions.rows.length);
     expandedMatches=await toggle.getAttribute('aria-expanded')==='true';
     await toggle.click({timeout:4500});await waitCount('[data-testid^="session-row-"]',current);
     collapsedMatches=await toggle.getAttribute('aria-expanded')==='false';
   }
   const enabled=mfa.data.enabled;
   const expectedMfa=enabled===true?t('mfa-section'):t('account-mfa').getByText('当前部署未启用多因素认证',{exact:true});
   await vis(expectedMfa);
   const passwordEntry=await t('open-change-password').isEnabled();
   return {pass:ok(actor)&&mList(sessions)&&ok(mfa)&&actorMatches&&onlyCurrent&&current===1&&typeof(enabled)==='boolean'&&passwordEntry&&
       (sessions.rows.length===current||expandedMatches&&collapsedMatches),actorMatches,sessionCount:sessions.rows.length,current,onlyCurrent,expandedMatches,collapsedMatches,mfaEnabled:enabled,passwordEntry};
 });

 await invoke('LIVE-MOVE-004','/hr/movements/:id',async()=>{
   const listing=await take('/v1/lifecycle/cases',()=>go('/hr/movements'));
   const open=t('movement-table').getByRole('button',{name:'查看详情',exact:true}).first();
   if(listing.rows.length===0) return {status:'BLOCKED',reason:'no case in authorized current movement listing'};
   await vis(open);
   const detailPath=/^\/v1\/cases\/\d+$/;const timelinePath=/^\/v1\/cases\/\d+\/timeline$/;
   const [lr,wr,tr]=await Promise.all([wait(errorEvent),wait(detailPath),wait(timelinePath),open.click({timeout:4500})]);
   const [l,w,timeline]=await Promise.all([extract(lr),extract(wr),extract(tr)]);
   const caseId=l.data.case_id;
   const pathMatches=new URL(page.url()).pathname==='/hr/movements/'+caseId;
   const matchedListing=listing.rows.some(x=>x.case_id===caseId||x.id===caseId);
   const caseLink=caseId===w.data.id&&caseId===timeline.data.case_id;
   await vis(t('movement-effective-banner'));
   await vis(t('movement-snapshots'));
   const tl=t('movement-timeline');await vis(tl);
   const partial=await t('movement-detail-partial').isVisible();
   const effectiveText=(await t('movement-effective-banner').locator('.movement-detail__effective-date').innerText()).trim();
   const effectDateMatches=equalDate(l.data.effective_date??l.data.planned_effective_on,effectiveText);
   const timelineCount=await tl.locator('ol > li').count();
   syncNetwork([l.info,w.info,timeline.info]);
   const pass=ok(l)&&ok(w)&&mList(timeline)&&pathMatches&&matchedListing&&caseLink&&!partial&&
     timeline.rows.length===timelineCount&&effectDateMatches&&noMoreWrites();
   return {pass,pathMatches,matchedListing,caseLink,partial,timelineCount,effectDateMatches};
 });
}
