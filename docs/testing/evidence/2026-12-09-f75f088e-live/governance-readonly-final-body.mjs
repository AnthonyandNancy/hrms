// Current build: gated ordinary read-only UI; no calls crafted outside the UI.
export async function run({page,t,inp,vis,go,wait,take,extract,invoke,ok,mList,safeQ,noMoreWrites,syncNetwork}) {
  const loc=(s)=>page.locator(s);
  const userRows='[data-testid="user-display-name"]';
  const users='/v1/users';
  const baselineUsers=()=>take(users,()=>go('/system/users'));
  const queryUsers=()=>t('user-filter-submit').click({timeout:5000});
  const count=async (selector,n) => {
    await page.waitForFunction(({selector,n})=>document.querySelectorAll(selector).length===n,{selector,n},{timeout:5500});
    return await loc(selector).count();
  };
  const awaitUsers=async(n)=>{
    if (n===0) await vis(t('system-users-page').getByText('当前筛选下没有用户',{exact:true}));
    else await count(userRows,n);
    return await loc(userRows).count();
  };
  const safeDate=(v)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
  const cnDate=(v)=>safeDate(v)?`${v.slice(0,4)}年${Number(v.slice(5,7))}月${Number(v.slice(8,10))}日`:'—';
  const has=(o,k)=>Object.hasOwn(o,k);
  await invoke('LIVE-ADM-002','/system/users',async()=>{
    const start=await baselineUsers(), field=inp('user-search');
    const initial=await awaitUsers(start.rows.length);
    await field.fill(' '+safeQ+' ');
    const filtered=await take(users,queryUsers);
    const filteredRows=await awaitUsers(filtered.rows.length);
    const reset=await take(users,()=>t('user-filter-reset').click({timeout:5000}));
    const resetRows=await awaitUsers(reset.rows.length);
    const keywordRetained=(await field.inputValue()).trim()===safeQ;
    await field.fill('');
    const manual=await take(users,queryUsers);
    const manualRows=await awaitUsers(manual.rows.length);
    const resetCleared=!has(reset.info.query,'q')&&!keywordRetained;
    const manualCleared=!has(manual.info.query,'q')&&(await field.inputValue())==='';
    return {pass:mList(start)&&mList(filtered)&&mList(reset)&&mList(manual)&&initial>0&&
      filtered.info.query.q===safeQ&&filteredRows===0&&resetCleared&&resetRows===initial&&manualCleared&&manualRows===initial,
      initial,filteredRows,resetRows,keywordRetained,resetCleared,manualCleared,manualRows,noBusinessWrite:noMoreWrites()};
  });
  await invoke('LIVE-ADM-008','/system/users',async()=>{
    const start=await baselineUsers();
    await awaitUsers(start.rows.length);
    await t('filter-status').locator('.el-select__wrapper').click({timeout:4500});
    await page.getByRole('option',{name:'在职',exact:true}).filter({visible:true}).click({timeout:4500});
    const active=await take(users,queryUsers);
    const shown=await awaitUsers(active.rows.length);
    const allExpected=active.rows.length>0&&active.rows.every(row=>row.status==='ACTIVE');
    return {pass:mList(active)&&active.info.query.status==='ACTIVE'&&allExpected&&shown===active.rows.length,expected:'ACTIVE',allExpected,baseline:start.info.total,shown};
  });
  await invoke('LIVE-ADM-009','/system/pages/:pageCode/permissions',async()=>{
    const list='/v1/system/pages';
    await take(list,()=>go('/system/pages'),['pages']);
    await vis(t('system-pages-table').locator('tbody tr.el-table__row').first());
    await inp('system-pages-filter-name').fill('员工列表');
    const filtered=await take(list,()=>t('system-pages-search-submit').click({timeout:4500}),['pages']);
    const selected=filtered.rows.find(x=>x.page_code==='hr-employees');
    if(!selected)return {status:'BLOCKED',reason:'requested page name is not in selected catalog sample'};
    const button=t('page-ui-permissions-hr-employees');
    await vis(button);
    const perms=await take('/v1/system/pages/hr-employees/ui-permissions',()=>button.click({timeout:4500}),['permissions']);
    const root=t('system-page-ui-permissions-view');
    await vis(root);
    if(perms.rows.length===0)return {status:'BLOCKED',reason:'no business permission row in selected published page'};
    const rows=await count('[data-testid^="page-ui-permission-row-"]',perms.rows.length);
    const candidate=perms.rows.find(row=>row.permission_key==='people.employee');
    let dialog=false,formReadOnly=null;
    if(candidate){
      await t('page-ui-permission-detail-people.employee').click({timeout:4500});
      const view=page.getByRole('dialog',{name:'查看业务权限',exact:true});
      await vis(view);
      dialog=true;
      formReadOnly=await view.locator('input').first().isDisabled();
      await view.getByRole('button',{name:'关闭',exact:true}).last().click({timeout:4500});
      await view.waitFor({state:'hidden',timeout:4500});
    }
    return {pass:mList(filtered)&&mList(perms)&&Number(perms.data.catalog_version)>0&&!!candidate&&dialog&&formReadOnly&&rows===perms.rows.length&&noMoreWrites(),
      filteredTotal:filtered.info.total,rows,recognizedExpectedPermission:!!candidate,dialog,formReadOnly,readOnlyReturn:new URL(page.url()).pathname.endsWith('/hr-employees/permissions')};
  });
  await invoke('LIVE-ADM-010','/system/audit',async()=>{
    const list='/v1/audit/events';
    await take(list,()=>go('/system/audit'),['events']);
    const action='org.position.created', requestId='01M9C9J4PYMS5YN0FKY7K5N4YW';
    await inp('audit-filter-action').fill(action);
    const x=await take(list,()=>t('audit-filter-apply').click({timeout:4500}),['events']);
    const hasSynthetic=x.rows.some(row=>row.request_id===requestId&&row.event_type===action);
    const noOtherAction=x.rows.length>0&&x.rows.every(row=>row.event_type===action);
    if(x.rows.length===0){
      await vis(t('audit-empty'));
      return {status:'UNVERIFIED',reason:'business audit stream may differ from security audit list; expected record not observed',returned:0};
    }
    const table=t('audit-table'), row=table.locator('tbody tr.el-table__row').filter({hasText:requestId});
    if(!hasSynthetic||await row.count()!==1)return {status:'UNVERIFIED',reason:'created-position request id not present in this UI projection',hasSynthetic,noOtherAction};
    await row.getByRole('button',{name:'查看明细',exact:true}).click({timeout:4500});
    const match=(await t('audit-detail-request-id').innerText()).trim()===requestId;
    const showAction=(await t('audit-detail-event-code').innerText()).trim()===action;
    return {pass:mList(x)&&hasSynthetic&&noOtherAction&&match&&showAction&&noMoreWrites(),returned:x.rows.length,hasSynthetic,noOtherAction,match,showAction};
  });
  await invoke('LIVE-MOVE-004','/hr/movements/:id',async()=>{
    const list=await take('/v1/lifecycle/cases',()=>go('/hr/movements'));
    if(!list.rows.length)return {status:'BLOCKED',reason:'no visible case in current authorized ledger'};
    const button=t('movement-table').locator('button[data-testid^="movement-open-"]').first();
    await vis(button);
    const kind=await button.innerText();
    if(kind.trim()==='查看借调任职'){
      const data=await take('/v1/lifecycle/secondments',()=>button.click({timeout:6000}));
      const uri=new URL(page.url()), numeric=Number(uri.pathname.split('/').at(-1));
      const secondment=data.rows.find(x=>x.assignment_id===numeric);
      const sameAssignment=list.rows.some(row=>row.assignment_id===numeric);
      await vis(t('movement-effective-banner'));await vis(t('movement-snapshots'));
      const uiDate=(await t('movement-effective-banner').locator('.movement-detail__effective-date').innerText()).trim();
      const matchedDate=!!secondment&&safeDate(secondment.valid_from)&&cnDate(secondment.valid_from)===uiDate;
      const routeCorrect=uri.searchParams.get('type')==='secondment'&&/^\/hr\/movements\/\d+$/.test(uri.pathname);
      const partial=await t('movement-detail-partial').isVisible();
      return {pass:mList(data)&&routeCorrect&&sameAssignment&&matchedDate&&!partial&&noMoreWrites(),branch:'SECONDMENT_ASSIGNMENT',routeCorrect,sameAssignment,matchedDate,partial};
    }
    if(kind.trim()!=='查看详情')return {status:'UNVERIFIED',reason:'ordinary link not recognized'};
    const [lr,wr,tr]=await Promise.all([wait(/^\/v1\/lifecycle\/cases\/\d+$/),wait(/^\/v1\/cases\/\d+$/),wait(/^\/v1\/cases\/\d+\/timeline$/),button.click({timeout:6000})]);
    const [l,w,tl]=await Promise.all([extract(lr),extract(wr),extract(tr)]);
    syncNetwork([l.info,w.info,tl.info]);
    const id=l.data.case_id;
    const pathMatches=new URL(page.url()).pathname==='/hr/movements/'+id;
    const sameCase=Number.isInteger(id)&&list.rows.some(x=>x.case_id===id)&&w.data.id===id&&tl.data.case_id===id;
    await vis(t('movement-effective-banner'));await vis(t('movement-snapshots'));await vis(t('movement-timeline'));
    const uiDate=(await t('movement-effective-banner').locator('.movement-detail__effective-date').innerText()).trim();
    const expected=l.data.kind==='onboarding'?l.data.payload?.hire_date:l.data.kind==='offboarding'?l.data.payload?.last_working_date:
      l.data.payload?.effective_date??l.data.payload?.effective_from;
    const sameDate=safeDate(expected)&&cnDate(expected)===uiDate;
    const partial=await t('movement-detail-partial').isVisible();
    const timelineRows=await t('movement-timeline').locator('ol > li').count();
    return {pass:ok(l)&&ok(w)&&mList(tl)&&pathMatches&&sameCase&&sameDate&&timelineRows===tl.rows.length&&!partial&&noMoreWrites(),
      branch:'LIFECYCLE_CASE',pathMatches,sameCase,sameDate,timelineRows,partial};
  });
}
