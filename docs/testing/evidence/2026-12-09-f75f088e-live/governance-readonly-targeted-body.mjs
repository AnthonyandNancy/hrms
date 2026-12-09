// Read-only governance checks; let the ordinary UI generate every product request.
export async function run({page,t,inp,vis,go,wait,take,extract,invoke,ok,mList,noMoreWrites,syncNetwork,loginRequestId}) {
  const timeout=5500;
  async function query(endpoint,click,expected,keys) {
    const [r]=await Promise.all([wait(endpoint),click()]);
    const params=new URL(r.url()).searchParams;
    const x=await extract(r,keys);
    // Compare raw query in memory. Only approved names and equality booleans enter evidence.
    x.info.queryChecks=Object.fromEntries(Object.entries(expected).map(([k,v])=>[k,params.get(k)===v]));
    syncNetwork([x.info]);
    return x;
  }
  const qOk=x=>Object.values(x.info.queryChecks).every(Boolean);
  const users='/v1/users', userRows=page.locator('[data-testid="user-display-name"]:visible');
  async function expectUserCount(n) {
    if(n===0) await vis(t('system-users-page').getByText('当前筛选下没有用户',{exact:true}));
    else {
      await page.waitForFunction(n=>document.querySelectorAll('[data-testid="user-display-name"]').length===n,n,{timeout});
    }
    return await userRows.count();
  }
  const selectStatus=async label=>{
    await t('filter-status').locator('.el-select__wrapper').click({timeout});
    await page.getByRole('option',{name:label,exact:true}).filter({visible:true}).click({timeout});
  };
  const submit=()=>t('user-filter-submit').click({timeout});
  await invoke('LIVE-ADM-008','/system/users',async()=>{
    const start=await take(users,()=>go('/system/users'));
    const baseline=await expectUserCount(start.rows.length);
    if(!mList(start)||baseline===0) return {status:'BLOCKED',reason:'positive baseline sample unavailable'};
    await selectStatus('在职');
    const active=await query(users,submit,{status:'ACTIVE'});
    const activeShown=await expectUserCount(active.rows.length);
    await selectStatus('已锁定');
    const locked=await query(users,submit,{status:'LOCKED'});
    const lockedShown=await expectUserCount(locked.rows.length);
    const allActive=active.rows.length>0&&active.rows.every(o=>o.status==='ACTIVE');
    const allLocked=locked.rows.every(o=>o.status==='LOCKED');
    return {pass:mList(active)&&qOk(active)&&allActive&&activeShown===active.rows.length&&mList(locked)&&qOk(locked)&&allLocked&&lockedShown===locked.rows.length&&activeShown!==lockedShown,
      baseline,activeShown,lockedShown,allActive,allLocked,lockedPositiveSample:locked.rows.length>0};
  });
  await invoke('LIVE-ADM-011','/system/users',async()=>{
    const start=await take(users,()=>go('/system/users'));
    const baseline=await expectUserCount(start.rows.length);
    await selectStatus('已锁定');
    const locked=await query(users,submit,{status:'LOCKED'});
    const lockedShown=await expectUserCount(locked.rows.length);
    if(!mList(locked)||!qOk(locked)||baseline===0||baseline===lockedShown)return {status:'UNVERIFIED',reason:'distinct filtered status control missing'};
    const reset=await query(users,()=>t('user-filter-reset').click({timeout}),{status:null});
    const resetShown=await expectUserCount(reset.rows.length);
    const stillLocked=await t('filter-status').getByText('已锁定',{exact:true}).isVisible();
    await selectStatus('全部状态');
    const manual=await query(users,submit,{status:null});
    const manualShown=await expectUserCount(manual.rows.length);
    if(!mList(manual)||!qOk(manual)||manualShown!==baseline)return {status:'UNVERIFIED',reason:'manual control not confirmed',baseline,lockedShown,resetShown,stillLocked,manualShown};
    return {pass:mList(reset)&&qOk(reset)&&resetShown===baseline&&!stillLocked,baseline,lockedShown,resetShown,stillLocked,manualShown};
  });
  await invoke('LIVE-ADM-009','/system/pages/:pageCode/permissions',async()=>{
    const list='/v1/system/pages', name='员工列表', pageCode='hr-employees';
    await take(list,()=>go('/system/pages'),['pages']);
    const table=t('system-pages-table');
    await vis(table.locator('tbody tr.el-table__row').first());
    await inp('system-pages-filter-name').fill(name);
    const filtered=await query(list,()=>t('system-pages-search-submit').click({timeout}),{name},['pages']);
    const selected=filtered.rows.find(x=>x.page_code===pageCode&&x.name_zh===name);
    if(!selected||!qOk(filtered))return {status:'UNVERIFIED',reason:'page catalog filtered target not confirmed'};
    const button=t('page-ui-permissions-hr-employees');
    let expanded=0;
    // Search results can retain collapsed locator parents. Expand via real UI, not internal state.
    while(!await button.isVisible()&&expanded<5) {
      const icon=table.locator('.el-table__expand-icon:not(.el-table__expand-icon--expanded)').filter({visible:true}).first();
      if(!await icon.isVisible())break;
      await icon.click({timeout});expanded++;
    }
    if(!await button.isVisible())return {status:'UNVERIFIED',reason:'matched catalog record not visible in rendered tree',expanded};
    const x=await take('/v1/system/pages/hr-employees/ui-permissions',()=>button.click({timeout}),['permissions']);
    await vis(t('system-page-ui-permissions-view'));
    const candidate=x.rows.find(o=>o.permission_key==='people.employee');
    if(!candidate)return {status:'UNVERIFIED',reason:'expected published permission not returned',expanded};
    const entry=t('page-ui-permission-detail-people.employee');
    await vis(entry);
    const entryLabel=(await entry.innerText()).trim()===String(candidate.label).trim();
    const renderedCount=await t('system-page-ui-permissions-table').locator('tbody tr.el-table__row:visible').count();
    await entry.click({timeout});
    const dialog=t('page-ui-permission-view-dialog');
    await vis(dialog);
    const key=dialog.locator('input[data-testid="page-ui-permission-key"], [data-testid="page-ui-permission-key"] input');
    const keyMatches=await key.inputValue()==='people.employee';
    const readonly=await key.isDisabled();
    const disabledLabel=await dialog.locator('input[data-testid="page-ui-permission-label"], [data-testid="page-ui-permission-label"] input').isDisabled();
    await dialog.getByRole('button',{name:'关闭',exact:true}).first().click({timeout});
    await dialog.waitFor({state:'hidden',timeout});
    const stayed=new URL(page.url()).pathname==='/system/pages/hr-employees/permissions';
    return {pass:mList(x)&&Number(x.data.catalog_version)>0&&entryLabel&&renderedCount===x.rows.length&&keyMatches&&readonly&&disabledLabel&&stayed&&noMoreWrites(),
      expanded,renderedCount,entryLabel,keyMatches,readonly,disabledLabel,stayed};
  });
  await invoke('LIVE-ADM-010','/system/audit',async()=>{
    const list='/v1/audit/events', action='login.succeeded';
    if(!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(loginRequestId??''))return {status:'UNVERIFIED',reason:'missing correlation ID from this browser login'};
    await take(list,()=>go('/system/audit'),['events']);
    await inp('audit-filter-action').fill(action);
    const x=await query(list,()=>t('audit-filter-apply').click({timeout}),{action},['events']);
    const hasOwn=x.rows.some(r=>r.request_id===loginRequestId&&r.event_type===action&&r.result==='SUCCESS');
    const allSelected=x.rows.length>0&&x.rows.every(r=>r.event_type===action);
    if(!hasOwn)return {status:'UNVERIFIED',reason:'own login not present in sampled results',allSelected};
    const row=t('audit-table').locator('tbody tr.el-table__row').filter({hasText:loginRequestId});
    await vis(row);
    await row.getByRole('button',{name:'查看明细',exact:true}).click({timeout});
    await vis(t('audit-detail-request-id'));
    const sameRequest=(await t('audit-detail-request-id').innerText()).trim()===loginRequestId;
    const sameType=(await t('audit-detail-event-code').innerText()).trim()===action;
    return {pass:mList(x)&&qOk(x)&&hasOwn&&allSelected&&sameRequest&&sameType&&noMoreWrites(),hasOwn,allSelected,sameRequest,sameType,correlatedLoginRequestId:loginRequestId};
  });
}
