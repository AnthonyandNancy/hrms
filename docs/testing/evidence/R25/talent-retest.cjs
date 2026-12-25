// Local synthetic demo only. Via existing isolated MCP helper; no business writes,
// form submits, row text, file transfers, screenshots or raw response logging.
const { session } = require('./browser.cjs')

const workspaces = {
  R: { page:'recruitment-requests', path:'/recruitment/requests', api:'/v1/recruitment/requisitions', field:'requisition-search', empty:'还没有招聘需求', table:'requisition-table', key:'search' },
  C: { page:'recruitment-candidates', path:'/recruitment/candidates', api:'/v1/recruitment/candidates', field:'candidate-search', empty:'还没有候选人', table:'candidate-list-table', key:'search' },
  P: { page:'performance', path:'/performance', api:'/v1/performance/cycles', field:'performance-name-filter', empty:'当前筛选没有绩效周期', table:'performance-cycle-table', key:'q' },
  T: { page:'training', path:'/training', api:'/v1/training/programs', field:'training-program-filter', table:'training-plans-panel' },
}

// This function is serialized by exec. Return booleans and counts only.
async function action(page, p, {root, idle, network}) {
  const id = key => page.getByTestId(key)
  const seen = key => id(key).first().isVisible()
  const field = key => page.locator(`input[data-testid="${key}"], [data-testid="${key}"] input`).first()
  const dialog = page.locator('[role="dialog"]:visible').last()
  const button = (locator, name) => locator.getByRole('button',{name,exact:true})
  const panel = page.locator('.search-panel:visible').first()
  const opts = page.locator('.el-select-dropdown__item:visible:not(.is-disabled)')
  const selected = key => page.locator(`[id="tab-${key}"]:visible`).first()
  const path = () => new URL(page.url()).pathname
  const has = key => new URL(page.url()).searchParams.has(key)
  const get = url => network.filter(n => n.method==='GET' && n.url===url)
  const wait = async () => {await page.waitForTimeout(250); await idle()}
  const withGet = async (api,fn) => {
    const res = page.waitForResponse(r=>r.request().method()==='GET' && new URL(r.url()).pathname===api, {timeout:9000}).catch(()=>null)
    await fn();const got=await res;if(got)await got.finished();await wait();return got?.status()===200
  }
  const visible = async loc => loc.first().waitFor({state:'visible',timeout:6500}).then(()=>true,()=>false)
  const rows = async () => id(p.table).locator('.el-table__body .el-table__row:visible').count()
  const close = async (name='取消') => {
    const loc = dialog.locator('button:visible').filter({hasText:new RegExp('^\\s*'+name+'\\s*$')}).last()
    if(await loc.isVisible()) await loc.click(); else await page.keyboard.press('Escape')
    await page.locator('[role="dialog"]:visible').first().waitFor({state:'hidden',timeout:4000}).catch(()=>{})
    await wait();return !(await dialog.isVisible())
  }
  if(p.type==='open') {
    const got=await withGet(p.api,()=>page.goto(root+p.path,{waitUntil:'domcontentloaded'}))
    const ready=await visible(id(p.field)); await wait()
    return {got,correctRoute:path()===p.path,ready,search:await panel.isVisible(),rows:await rows(),pipeline:await page.locator('[data-testid^="pipeline-card-"]').count(),empty:await page.locator('.empty-state:visible').count(),mainTable:await seen(p.table),approvalRows:p.area==='R'?await id(p.table).getByText('已批准',{exact:true}).count():undefined,
      programQuery:p.area==='T'?has('program'):undefined,disabledPlan:p.area==='T'?await panel.locator('.el-select__wrapper.is-disabled:visible').count():undefined}
  }
  if(p.type==='status') {
    await panel.locator('.el-select__wrapper').first().click(); await visible(opts)
    const count=await opts.count(),pending=await opts.filter({hasText:/^审批中$/}).count(),approved=await opts.filter({hasText:/^已批准$/}).count()
    await page.keyboard.press('Escape'); await wait(); return {count,pending,approved,noAuto:get(p.api).length===0}
  }
  if(p.type==='query'||p.type==='reset') {
    const reset=p.type==='reset', value='AI_TEST_R25_NOMATCH_ZX91'
    if(!reset){
      await field(p.field).fill(value)
      if(p.area==='C') await panel.getByText('仅看人才库',{exact:true}).click()
      else {
        await panel.locator('.el-select__wrapper').first().click(); await visible(opts)
        if(p.area==='R')await opts.filter({hasText:/^审批中$/}).click();else await opts.nth(1).click()
      }
      await wait()
    }
    const before=get(p.api).length
    const got=await withGet(p.api,()=>button(panel,reset?'重置':'查询').click())
    await visible(id(p.field));const calls=get(p.api),q=calls.at(-1)?.query??{}
    const model=await field(p.field).inputValue()
    const empty=await page.getByText(p.empty,{exact:true}).first().isVisible()
    const check=p.area==='C'?await panel.getByRole('checkbox').isChecked():undefined
    const other=reset?!('status' in q||'talent_pool' in q):p.area==='C'?('talent_pool' in q&&check):p.area==='R'?q.status==='PENDING_APPROVAL':q.status==='DRAFT'
    return {got,before,calls:calls.length,modelMatches:model===(reset?'':value),paramsMatch:(reset?!(p.key in q):q[p.key]===value)&&other,check,empty,rows:await rows(),pipeline:await page.locator('[data-testid^="pipeline-card-"]').count(),orgReload:get('/v1/org-units/tree').length}
  }
  if(p.type==='form') {
    const trigger=p.prefix?page.locator(`[data-testid^="${p.trigger}"]:visible`).first():id(p.trigger)
    if(!await trigger.isVisible()||!await trigger.isEnabled())return {available:false}
    await trigger.click();const opened=await visible(dialog);await wait()
    if(!opened)return {opened}
    const result={opened,available:true}
    try {
      result.fields=await dialog.locator('.el-form-item:visible').count()
      result.present=[];for(const key of p.fields)result.present.push(await seen(key))
      if(p.text){const control=field(p.text);await control.fill('AI_TEST_R25_CANCEL');await control.blur();result.draft=await control.inputValue()==='AI_TEST_R25_CANCEL';result.maxlength=await control.getAttribute('maxlength')}
      if(p.numeric){const control=field(p.numeric);await control.fill(p.invalid);await control.blur();result.outOfRange=await control.evaluate(el=>el.validity.rangeUnderflow||el.validity.rangeOverflow);await control.fill('2');result.restored=await control.evaluate(el=>el.validity.valid)}
      if(p.readonly){result.immutable=[];for(const key of p.readonly)result.immutable.push(await field(key).evaluate(i=>i.readOnly))}
      if(p.owner){const picker=id('requisition-owner');result.lazy=get('/v1/employees').length===0;await picker.locator('.el-select__wrapper').click();await wait();result.openedPicker=await opts.count()>0;await page.keyboard.press('Escape');await wait()}
      if(p.wizard){result.initial=await seen('import-next-upload');if(result.initial){await id('import-next-upload').click();await wait();result.upload=await seen('import-file-upload');result.disabled=await id('import-upload-validate').isDisabled()}}
    } finally {result.closed=await close(p.cancel)}
    return result
  }
  if(p.type==='detail') {
    const trigger=page.locator(p.selector).first(); if(!await trigger.isVisible())return {available:false}
    await trigger.click();const opened=await visible(id(p.target));await wait()
    return {available:true,opened,routeChanged:path()!==p.path,partial:await seen('candidate-detail-partial')||await seen('performance-partial'),tabCount:await id(p.scope).getByRole('tab').count()}
  }
  if(p.type==='tab') {
    const tab=p.area==='P'?id('performance-tab-'+p.key):selected(p.key)
    if(!await tab.isVisible())return {available:false}
    const initial=await tab.getAttribute('aria-selected')==='true'
    if(!initial)await tab.click()
    const target=p.selector?page.locator(p.selector):p.message?page.getByText(p.message,{exact:true}):id(p.target)
    const switched=await visible(target);await wait()
    const result={available:true,initial,selected:await tab.getAttribute('aria-selected')==='true',switched,stable:await target.first().isVisible(),alerts:await page.locator('main [role="alert"]:visible,[role="dialog"] [role="alert"]:visible').count(),empty:await page.locator('.empty-state:visible,.data-table__empty:visible').count()}
    if(p.area==='R'&&p.key==='reports')result.funnel=await id('requisition-reports-link').getAttribute('href')==='/reports?report=RECRUITMENT_FUNNEL'
    if(p.area==='P'&&p.key==='results'){
      result.stateCount=await page.locator('[data-testid="performance-result-published"]:visible,[data-testid="performance-result-pending"]:visible').count()
      result.appeals=await page.locator('[data-testid^="performance-result-appeal-"]:visible').count()
      result.noUndefined=await page.locator('[data-testid$="-undefined"]').count()===0
    }
    return result
  }
  if(p.type==='close')return {present:await dialog.isVisible(),closed:await close(p.cancel)}
  if(p.type==='view'){
    await id('candidate-view-'+p.key).click();await wait()
    return {list:await seen('candidate-list-view'),rows:await rows(),pipeline:await page.locator('[data-testid^="pipeline-card-"]:visible').count(),queryList:new URL(page.url()).searchParams.get('view')==='list'}
  }
  if(p.type==='trainingFilter'){
    const reset=p.reset,record=p.record,search=record?id('training-records-panel').locator('.search-panel'):panel
    const api=record?'/v1/training/records':'/v1/training/sessions',param=record?'employment_id':'program_id'
    if(!reset){
      const picker=search.locator('.el-select__wrapper').first();await picker.click();await visible(opts);await wait()
      const choices=await opts.count();if(choices<(record?1:2)){await page.keyboard.press('Escape');return {choices,available:false}}
      await opts.nth(record?0:1).click();await wait()
    }
    const before=get(api).length
    const got=record?await withGet(api,()=>button(search,reset?'重置':'查询').click()):await button(search,reset?'重置':'查询').click().then(wait)
    const queries=get(api)
    return {available:true,before,got,calls:queries.length,hasFilter:record?param in (queries.at(-1)?.query??{}):has('program'),empty:await page.getByText('请选择培训项目',{exact:true}).isVisible(),drawer:await dialog.isVisible(),recordEmpty:await id('training-records-panel').locator('.empty-state:visible').count(),recordTable:await seen('training-records-table')}
  }
  return {unsupported:true}
}

async function suite({exec}) {
  for(const [area,w] of Object.entries(workspaces)) {
    let currentPage=w.page
    const test=async (suffix,expected,input,verify)=>{
      const row=await exec(`TAL-${area}-${suffix}`,currentPage,expected,action,{area,...w,...input},r=>
        r.network.every(n=>n.method==='GET'&&n.http===200&&!n.failure) && !r.errors.length && verify(r.observed,r.network))
      if(row.network?.some(n=>n.method!=='GET'||n.http===429)||row.after==='/login')throw Error('stopped')
      return row.observed??{}
    }
    const opened=await test('OPEN','工作区 GET 200 并挂载筛选区和数据或空态',{type:'open'},x=>x.got&&x.correctRoute&&x.ready&&x.search&&(x.mainTable||x.pipeline>0||x.empty>0))
    if(!opened.ready||!opened.correctRoute)continue
    if(area==='R')await test('STATUS','状态下拉可明确选择审批中和已批准；仅展开不查询',{type:'status'},x=>x.pending===1&&x.approved===1&&x.noAuto)
    if(area!=='T'){
      await test('SEARCH','录入无自动取数，组合条件显式查询仅请求一次；无匹配显示空态',{type:'query'},x=>x.got&&!x.before&&x.calls===1&&x.modelMatches&&x.paramsMatch&&x.empty&&!x.rows&&!x.pipeline&&!x.orgReload)
      await test('RESET','一次查询清除条件并恢复首屏行数，组织树不重复请求',{type:'reset'},x=>x.got&&x.calls===1&&x.modelMatches&&x.paramsMatch&&!x.check&&!x.orgReload&&x.rows===opened.rows&&x.pipeline===opened.pipeline&&(x.rows>0||x.pipeline>0))
    }
    const form=(key,trigger,fields,extra={})=>test(key,'打开并检查 '+trigger+' 字段、声明约束或只读状态，取消关闭，无写请求',{type:'form',trigger,fields,...extra},x=>x.opened&&x.closed&&x.present.every(Boolean)&&(!extra.text||(x.draft&&x.maxlength===extra.max))&&(!extra.numeric||(x.outOfRange&&x.restored))&&(!extra.readonly||x.immutable.every(Boolean))&&(!extra.owner||(x.lazy&&x.openedPicker))&&(!extra.wizard||(x.initial&&x.upload&&x.disabled)))
    const tab=(key,target,reads=[],extra={})=>test('TAB-'+key.toUpperCase(),'切换 '+key+'，选中态和实际面板一致，无告警，等待预期读取 '+reads.join(','),{type:'tab',key,target,...extra},(x,network)=>x.selected&&x.switched&&x.stable&&!x.alerts&&reads.every(part=>network.some(n=>n.url.endsWith('/'+part)))&&(area!=='R'||key!=='reports'||x.funnel)&&(area!=='P'||key!=='results'||(x.stateCount===1&&x.noUndefined)))
    const detail=(selector,target,scope,api)=>test('DETAIL','从首个可见业务条目打开详情，确认详情内容和关联 GET',{type:'detail',selector,target,scope},(x,net)=>x.opened&&x.tabCount>0&&!x.partial&&net.some(n=>n.url.endsWith('/'+api)))
    if(area==='R'){
      await form('CREATE','requisition-create',['requisition-title','requisition-owner','requisition-position','requisition-org-unit','requisition-headcount','requisition-budget-currency'],{text:'requisition-title',max:'160',numeric:'requisition-headcount',invalid:'0',owner:true})
      const d=await detail('button[data-testid^="requisition-detail-"]:visible','requisition-tab-overview','requisition-detail-tabs','openings')
      if(d.opened){
        for(const key of ['approval','openings','budget','board','reports','overview'])await tab(key,'requisition-tab-'+key,['budget','board','reports'].includes(key)?['recruitment/'+key]:[])
        await test('CLOSE','关闭招聘需求详情抽屉',{type:'close',cancel:'关闭'},x=>x.present&&x.closed)
      }
    }
    if(area==='C'){
      await form('IMPORT','candidate-import-open',['import-next-upload'],{wizard:true})
      for(const [i,key] of ['list','pipeline','list'].entries()){
        const suffix=i===2?'LIST-RETURN':key.toUpperCase()
        await test(suffix,'候选人视图切换 '+key+' 并保留首屏数量',{type:'view',key},x=>key==='list'?x.list&&x.queryList&&x.rows===opened.pipeline&&x.rows>0:!x.list&&!x.queryList&&x.pipeline===opened.pipeline&&x.pipeline>0)
      }
      currentPage='recruitment-candidates-by-id'
      const d=await detail('[data-testid="candidate-list-view"] a[href^="/recruitment/candidates/"]:visible','candidate-tab-overview','candidate-detail-tabs','interviews')
      if(d.opened)for(const [key,reads] of Object.entries({applications:['applications','requisitions'],interviews:['applications','interviews'],evaluations:['evaluations','interviews'],offers:['applications','offers'],communications:['communications'],'talent-pool':['talent-pool'],conversion:['offers'],overview:[]}))await tab(key,'candidate-tab-'+key,reads)
    }
    if(area==='P'){
      await form('CYCLE','performance-cycle-create',['performance-cycle-name','performance-cycle-from','performance-cycle-to'],{text:'performance-cycle-name',max:'120'})
      await form('BONUS','performance-bonus-mapping-open',['bonus-mapping-snapshot','bonus-mapping-item','bonus-mapping-period','bonus-mapping-amount','bonus-mapping-version'],{text:'bonus-mapping-item',max:'64',cancel:'关闭'})
      currentPage='performance-cycle-detail'
      const d=await detail('[data-testid="performance-open-cycle"]:visible','performance-tabs','performance-tabs','reviews')
      if(d.opened){
        for(const key of ['templates','indicators','goals','feedback','calibration','results','reports'])await tab(key,'performance-tab-panel-'+key,['performance/'+key])
        await tab('reviews',null,[],{selector:'section[aria-label="评估参与者"]'})
        await tab('appeals',null,[],{selector:'section[aria-label="绩效申诉"],[data-testid="performance-appeals-unavailable"]'})
        await tab('overview',null,[],{selector:'section[aria-label="绩效周期基本信息"]'})
      }
    }
    if(area==='T'){
      await form('PROGRAM','training-program-create',['training-program-code','training-program-title','training-program-capacity'],{text:'training-program-code',max:'64',numeric:'training-program-capacity',invalid:'10001'})
      await form('PLAN','training-plan-create',['training-plan-title','training-plan-year','training-plan-budget','training-plan-currency'],{text:'training-plan-code',max:'64'})
      await tab('courses','training-courses-panel',['training/courses'])
      await form('COURSE','training-course-create',['training-course-plan','training-course-cost','training-course-duration','training-course-materials'],{text:'training-course-code',max:'64'})
      await form('IMMUTABLE','training-course-edit-',['training-course-plan-readonly'],{prefix:true,readonly:['training-course-code','training-course-delivery-mode','training-course-cost','training-course-currency']})
      for(const k of ['enrollments','checkins','exams','feedback'])await tab(k,null,[],{message:'请选择培训场次'})
      await tab('reports','training-reports-panel',['training/reports'])
      await tab('records','training-records-panel',['training/records'])
      for(const reset of [false,true])await test('RECORD-'+(reset?'RESET':'SEARCH'),'档案员工懒选筛选或重置；只取一次档案数据，参数及表格/空态一致',{type:'trainingFilter',record:true,reset},x=>x.available&&!x.before&&x.got&&x.calls===1&&x.hasFilter===!reset&&(x.recordTable||x.recordEmpty===1))
      await tab('plans','training-plans-panel')
      for(const [i,reset] of [false,true,false].entries()){
        const key=reset?'RESET':i===0?'SEARCH':'RESELECT'
        await test('PROJECT-'+key,'项目查询/重置更新路由 program，不自动发起场次请求',{type:'trainingFilter',reset},x=>x.available&&!x.before&&x.calls===0&&x.hasFilter===!reset&&!x.drawer)
      }
      currentPage=w.page
      await tab('sessions','training-sessions-panel',['training/sessions'])
      await form('SESSION','training-session-create',['training-session-plan','training-session-course','training-session-capacity','training-session-starts-at','training-session-ends-at'],{text:'training-session-location',max:'160'})
      const d=await detail('button[data-testid^="training-session-open-"]:visible','training-session-tabs','training-session-tabs','enrollments')
      if(d.opened)await test('SESSION-CLOSE','场次操作中心关闭，不写业务数据',{type:'close',cancel:'取消'},x=>x.present&&x.closed)
    }
  }
}
if(require.main===module)session('A',suite,'talent-retest').catch(()=>{console.error('Talent suite stopped; inspect sanitized exec evidence');process.exitCode=1})
