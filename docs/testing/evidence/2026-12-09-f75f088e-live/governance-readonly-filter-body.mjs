// Read-only: ordinary system user filters; keep only aggregate/equality evidence.
export async function run({page,t,inp,vis,go,wait,extract,invoke,mList,noMoreWrites,syncNetwork,safeQ}) {
  const endpoint='/v1/users', uiPath='/system/users', timeout=6500;
  const roleCode='LINE_MANAGER', roleLabel='直属主管';
  const names=['q','status','role_code'];
  const rows=page.getByTestId('user-display-name').filter({visible:true});
  const roleCells=page.getByTestId('user-roles').filter({visible:true});
  const empty=t('system-users-page').getByText('当前筛选下没有用户',{exact:true});
  const submit=()=>t('user-filter-submit').click({timeout});
  const reset=()=>t('user-filter-reset').click({timeout});
  const option=async (selector,label)=>{
    await t(selector).locator('.el-select__wrapper').click({timeout});
    await page.getByRole('option',{name:label,exact:true}).filter({visible:true}).click({timeout});
  };
  // Element Plus can render a blank-value option as its generic placeholder.
  // Compare the visible selected label to that same page's observed initial label.
  async function snapshot() {
    const get=async key=>{
      const label=t(key).locator('.el-select__placeholder:visible');
      await vis(label);
      return (await label.innerText({timeout})).trim();
    };
    return {keyword:await inp('user-search').inputValue(),role:await get('filter-role'),status:await get('filter-status')};
  }
  function selected(actual,initial){
    return {
      keywordUnchanged:actual.keyword.trim()===safeQ,
      keywordEmpty:actual.keyword==='',
      roleStillSelected:actual.role===roleLabel,
      roleDefault:actual.role===initial.role,
      activeStillSelected:actual.status==='在职',
      statusDefault:actual.status===initial.status,
    };
  }
  async function query(action, wanted, {roleRows=false}={}) {
    const [r]=await Promise.all([wait(endpoint),action()]);
    const params=new URL(r.url()).searchParams;
    const x=await extract(r);
    // A parameter counts only through its allowlisted name or an in-memory equality check.
    x.info.queryKeys=[...names,'page','page_size'].filter(k=>params.has(k));
    x.info.queryChecks=Object.fromEntries(names.map(k=>[k,params.get(k)===(wanted[k]??null)]));
    const known={q:safeQ,status:'ACTIVE',role_code:roleCode};
    x.info.knownFilterValueChecks=Object.fromEntries(names.map(k=>[k,params.get(k)===known[k]]));
    x.info.requestPageOne=params.get('page')==='1';
    x.info.responsePageOne=x.data.page===1;
    syncNetwork([x.info]);
    if(!mList(x)||!Number.isInteger(x.info.total)||!x.info.requestPageOne) {
      return {info:x.info,uiCount:null,usable:false,expectedKeys:false};
    }
    if(x.rows.length===0) {
      await vis(empty);
    } else {
      await vis(rows.first());
      await page.waitForFunction(n=>document.querySelectorAll('[data-testid="user-display-name"]').length===n,x.rows.length,{timeout});
    }
    const uiCount=await rows.count();
    const displayMatchesAPI=uiCount===x.rows.length;
    const positiveRoleAssert=roleRows&&x.rows.length>0?{
      roleRowsOnAPI:x.rows.every(o=>Array.isArray(o.roles)&&o.roles.some(v=>v.role_code===roleCode)),
      roleRowsOnUI:await roleCells.evaluateAll((nodes,code)=>nodes.length>0&&nodes.every(
        n=>(n.getAttribute('title')??'').split('、').includes(code)),roleCode),
    }:{};
    return {info:x.info,uiCount,displayMatchesAPI,
      usable:displayMatchesAPI&&x.info.total===x.rows.length&&x.info.responsePageOne,
      expectedKeys:Object.values(x.info.queryChecks).every(Boolean),...positiveRoleAssert};
  }
  let roleControl=null, roleStart=null;
  await invoke('LIVE-ADM-012',uiPath,async()=>{
    const baseline=await query(()=>go(uiPath),{});
    if(!baseline.usable||!baseline.expectedKeys||!baseline.uiCount)
      return {status:'UNVERIFIED',reason:'nonempty default baseline not confirmed'};
    roleStart=await snapshot();
    await option('filter-role',roleLabel);
    const filtered=await query(submit,{role_code:roleCode},{roleRows:true});
    if(!filtered.usable||!filtered.expectedKeys||!filtered.uiCount||!noMoreWrites())
      return {status:'UNVERIFIED',reason:'role control not confirmed',baseline:baseline.uiCount,filtered:filtered.uiCount};
    const selection=selected(await snapshot(),roleStart);
    if(!selection.roleStillSelected||selection.roleDefault||
       !filtered.roleRowsOnAPI||!filtered.roleRowsOnUI||filtered.uiCount>=baseline.uiCount)
      return {status:'UNVERIFIED',reason:'role member assertion or distinct count not confirmed',baseline:baseline.uiCount,filtered:filtered.uiCount,
        roleRowsOnAPI:filtered.roleRowsOnAPI,roleRowsOnUI:filtered.roleRowsOnUI};
    roleControl={baseline:baseline.uiCount,filtered:filtered.uiCount,requestId:filtered.info.requestId};
    return {pass:true,...roleControl,roleRowsOnAPI:filtered.roleRowsOnAPI,roleRowsOnUI:filtered.roleRowsOnUI};
  });
  await invoke('LIVE-ADM-013',uiPath,async()=>{
    if(!roleControl)return {status:'UNVERIFIED',reason:'same-page role positive control unavailable'};
    const after=await query(reset,{},{roleRows:true});
    const afterSelection=selected(await snapshot(),roleStart);
    await option('filter-role','全部角色');
    const manual=await query(submit,{});
    const manualSelection=selected(await snapshot(),roleStart);
    if(!after.usable||!manual.usable||!manual.expectedKeys||manual.uiCount!==roleControl.baseline||
       !manualSelection.roleDefault||!noMoreWrites())
      return {status:'UNVERIFIED',reason:'cannot adjudicate role reset from response and manual control'};
    return {pass:after.expectedKeys&&afterSelection.roleDefault&&after.uiCount===roleControl.baseline,
      ...roleControl,afterReset:after.uiCount,afterManual:manual.uiCount,resetSelection:afterSelection,
      manualSelection,resetStillOnlyRoleMembers:after.roleRowsOnAPI&&after.roleRowsOnUI};
  });
  await invoke('LIVE-ADM-014',uiPath,async()=>{
    const baseline=await query(()=>go(uiPath),{});
    if(!baseline.usable||!baseline.expectedKeys||!baseline.uiCount)
      return {status:'UNVERIFIED',reason:'nonempty default baseline not confirmed'};
    const start=await snapshot();
    await inp('user-search').fill(' '+safeQ+' ');
    await option('filter-status','在职');
    await option('filter-role',roleLabel);
    const applied=await query(submit,{q:safeQ,status:'ACTIVE',role_code:roleCode});
    const appliedSelection=selected(await snapshot(),start);
    if(!applied.usable||!applied.expectedKeys||applied.uiCount!==0||
       !appliedSelection.keywordUnchanged||!appliedSelection.roleStillSelected||!appliedSelection.activeStillSelected)
      return {status:'UNVERIFIED',reason:'three-filter zero-result control not confirmed',appliedSelection};
    const after=await query(reset,{});
    const resetSelection=selected(await snapshot(),start);
    await inp('user-search').fill('');
    await option('filter-status','全部状态');
    await option('filter-role','全部角色');
    const manual=await query(submit,{});
    const manualSelection=selected(await snapshot(),start);
    if(!after.usable||!manual.usable||!manual.expectedKeys||manual.uiCount!==baseline.uiCount||
       !manualSelection.keywordEmpty||!manualSelection.statusDefault||!manualSelection.roleDefault||!noMoreWrites())
      return {status:'UNVERIFIED',reason:'manual combination control or response not confirmed'};
    return {pass:after.expectedKeys&&after.uiCount===baseline.uiCount&&resetSelection.keywordEmpty&&
      resetSelection.statusDefault&&resetSelection.roleDefault,
      baseline:baseline.uiCount,applied:applied.uiCount,afterReset:after.uiCount,afterManual:manual.uiCount,
      resetSelection,manualSelection,paginationLimit:'all requests on page 1; no second-page fixture'};
  });
}
