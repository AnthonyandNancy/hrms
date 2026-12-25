// Execute from root: node docs/testing/evidence/R25/time.cjs
// Only UI reads. The shared helper owns session entry / exit and per-case logging.
// No personal labels, row contents or selected employee IDs leave the browser.
const {session} = require('./browser.cjs')

async function action(page, x, ctx) {
  const tid = id => page.getByTestId(id)
  const shown = async id => page.locator(`[data-testid="${id}"]:visible`).count().then(n=>n>0)
  const get = key => key.startsWith('.') || key.startsWith('[') ? page.locator(key) : tid(key)
  const visible = async loc => await loc.filter({visible:true}).count()>0
  const realInput = key => key.startsWith('summary:') ? page.locator('[role=tabpanel]:visible').getByPlaceholder(key.slice(8),{exact:true}) : page.locator(`input[data-testid="${key}"]:visible,[data-testid="${key}"] input:visible`).first()
  const exact = (root,name) => root.getByRole('button',{name,exact:true}).filter({visible:true})
  const delay = ms => page.waitForTimeout(ms)
  const q = () => new URL(page.url()).searchParams
  const result = {source:x.source, steps:[], checks:{}}
  const check = (key,value) => {result.checks[key] = value===true}
  async function wait(test,ms=4000){const end=Date.now()+ms; do{if(await test())return true; await delay(90)}while(Date.now()<end);return false}
  const loaded = url => ctx.network.some(v=>v.url===url && v.method==='GET')
  const data = url => ctx.responses.filter(r=>r.v.url===url).at(-1)?.d
  const count = url => {
    const v=data(url)
    if(Array.isArray(v))return v.length
    for(const k of ['items','rows','records','requests','data','punches'])if(Array.isArray(v?.[k]))return v[k].length
    return null
  }
  const stable = async () => {
    if(x.get?.length)await wait(()=>x.get.every(url=>loaded(url)),7000)
    await ctx.idle()
    const done=await wait(async()=>await page.locator('main:visible').count()>0 && !await page.locator('main .el-skeleton:visible,main .el-loading-mask:visible,main .route-loading:visible,main .v25-rise-enter-active:visible').count())
    await delay(150)
    await Promise.all(ctx.jobs)
    check('stable',done)
  }
  const click = async (locator) => {await locator.click({timeout:3500})}
  const write = async (key,value) => {
    const input=realInput(key)
    await click(input)
    await input.fill(value,{timeout:2500})
    // Tab commits the picker draft without a native form submission.
    await input.press('Tab',{timeout:2500})
    await delay(180)
    check('control:'+key,await wait(async()=>await input.inputValue({timeout:1200})===value,1300))
  }
  try {
    if(x.goto){
      result.steps.push('open workspace')
      await page.goto(ctx.root+'/'+x.workspace+(x.bookmark||''),{waitUntil:'domcontentloaded',timeout:15000})
      await tid(x.ready).first().waitFor({state:'visible',timeout:12000})
    }
    if(x.tab){
      result.steps.push('select '+x.tab)
      const target=x.workspace==='travel'?tid('travel-tabs').getByRole('tab',{name:x.label,exact:true}):tid(x.workspace+'-tab-'+x.tab)
      if(!await visible(target)){result.unavailableTab=x.tab;check('tabAvailable',false);return result}
      await click(target)
      check('selectedTab',await wait(async()=>q().get('tab')===x.tab&&((await target.getAttribute('aria-selected'))==='true'||(await target.getAttribute('aria-current'))==='page')))
    }
    if(x.picker){
      result.steps.push('expand lazy employee picker')
      const root=tid(x.picker)
      await click(root.locator('.el-select__wrapper'))
      const opts=page.locator('[data-testid^="employee-option-"]:visible:not(.is-disabled)')
      if(!await wait(async()=>await opts.count()>0,5500)){await page.keyboard.press('Escape');check('pickerOptions',false);return result}
      result.optionCount=await opts.count()
      await click(opts.first())
      check('draftSelected',await wait(()=>visible(root.locator('.object-picker__selection'))))
    }
    if(x.filter){
      result.steps.push('change filter '+x.filter)
      const b=tid('leave-filter-'+x.filter)
      if(!await visible(b)){result.emptyLedger=await visible(page.getByText('暂无请假数据',{exact:true}));check('hasFilter',false);return result}
      await click(b)
      check('pressed',await b.getAttribute('aria-pressed')==='true')
      result.filterCount=Number(await b.locator('.leave-requests__filter-count').innerText())
    }
    if(x.toggle){
      result.steps.push('toggle '+x.toggle+' and restore')
      const b=tid(x.toggle),old=(await b.innerText({timeout:2000})).trim()
      await click(b)
      check('labelChanged',await wait(async()=>old!==(await b.innerText()).trim()))
      await click(b)
      check('restored',await wait(async()=>old===(await b.innerText()).trim()))
    }
    if(x.open){
      result.steps.push('open '+x.open)
      if(!await shown(x.open)||!await tid(x.open).isEnabled()){result.unavailableControl=x.open;check('available',false);return result}
      await click(tid(x.open))
      await tid(x.form).first().waitFor({state:'visible',timeout:3000})
      check('formVisible',await shown(x.form))
    }
    if(x.status){
      result.steps.push('choose travel status')
      await click(tid('travel-status-filter'))
      await click(page.getByRole('option',{name:x.status,exact:true}).filter({visible:true}))
      check('statusSelected',await tid('travel-status-filter').getByText(x.status,{exact:true}).isVisible())
    }
    for(const [id,value] of Object.entries(x.inputs||{})){
      result.steps.push('set '+id+' '+value)
      await write(id,value)
    }
    if(x.pickDay){
      result.steps.push('select day 15 from visible month grid')
      const input=realInput('leave-request-as-of')
      await click(input)
      await click(page.locator('.el-picker-panel:visible td.available:not(.prev-month):not(.next-month)').filter({hasText:/^15$/}).first())
      await wait(()=>loaded('/v1/time/leave/requests'),3000)
      const selected=await input.inputValue()
      result.calendarValue=/^\d{4}-\d{2}-15$/.test(selected)?selected:null
      check('selectedDateMatchesQuery',!!result.calendarValue&&ctx.network.some(v=>v.url==='/v1/time/leave/requests'&&v.query.as_of===result.calendarValue))
    }
    if(x.summaryPanel){
      result.steps.push('open visible summary from balance panel')
      await click(exact(page.locator('[role=tabpanel]:visible'),'假期汇总'))
      check('summaryPanel',await wait(()=>visible(realInput('summary:开始日期'))))
    }
    if(x.clearDate){
      result.steps.push('clear leave date via clear icon')
      const input=realInput('leave-request-as-of')
      const previous=await input.inputValue()
      check('previousDateSelected',/^\d{4}-\d{2}-\d{2}$/.test(previous))
      const wrap=input.locator('xpath=ancestor::*[contains(@class,"business-date-picker")][1]')
      await wrap.hover({timeout:2000})
      await click(wrap.locator('.el-input__clear,.el-input__clear-icon').first())
    }
    if(x.search){
      if(x.blurPicker)await click(tid('travel-reports-panel').locator('h2'))
      result.steps.push(x.reset?'reset':'query')
      const button=x.search==='leave-summary'?exact(page.locator('[role=tabpanel]:visible'),'汇总'):exact(tid(x.search),x.reset?'重置':'查询')
      await click(button)
    }
    if(x.refresh){result.steps.push('refresh');await click(tid(x.refresh))}
    if(x.minutes){
      const out=tid('overtime-planned-minutes').locator('strong')
      check('initial120',(await out.innerText()).trim()==='120')
      for(const [key,value,expected] of [['overtime-end','18:00','—'],['overtime-start','23:30','1110'],['overtime-end','00:30','60']]){
        result.steps.push('time '+key+' '+value)
        await write(key,value)
        check('minutes:'+expected,await wait(async()=> (await out.innerText()).trim()===expected,1200))
      }
    }
    if(x.fill){
      const el=realInput(x.fill)
      await el.fill('1234',{timeout:2000})
      check('draftValue',await el.inputValue()==='1234')
    }
    if(x.open){
      if(x.editorDates){
        const edits=tid(x.form).locator('.el-date-editor input:visible')
        result.dateControls=await edits.count();check('twoDateInputs',result.dateControls===2)
        check('dateLabels',await visible(tid(x.form).getByText('生效开始',{exact:true}))&&await visible(tid(x.form).getByText('生效结束',{exact:true})))
      }
      for(const id of x.fields||[])check('field:'+id,await shown(id))
      for(const id of x.locked||[])check('disabled:'+id,await shown(id)&&await tid(id).isDisabled())
      result.steps.push('cancel unsaved draft')
      const cancel=exact(page.locator('[role=dialog]:visible'),'取消')
      result.cancelButtons=await cancel.count()
      if(x.checkFooter){
        result.bodyCreate=await shown('attendance-shift-submit')
        result.footerSaveCount=await exact(page.locator('.form-drawer__footer:visible'),'保存').count()
        check('singleSaveAction',result.bodyCreate&&result.footerSaveCount===0)
        check('singleCancel',result.cancelButtons===1)
      }
      const inForm=exact(tid(x.form),'取消')
      await click(await inForm.count()===1?inForm:cancel)
      check('formClosed',await wait(async()=>!await shown(x.form)))
    }
    await stable()
    for(const id of x.visible||[])check('visible:'+id,await visible(get(id)))
    for(const id of x.hidden||[])check('hidden:'+id,!await visible(get(id)))
    for(const id of x.disabled||[])check('disabled:'+id,await shown(id)&&await tid(id).isDisabled())
    for(const id of x.enabled||[])check('enabled:'+id,await shown(id)&&await tid(id).isEnabled())
    for(const id of x.blank||[])check('cleared:'+id,await realInput(id).inputValue({timeout:1500})==='')
    if(x.message)check('feedback',await visible(page.getByText(x.message,{exact:true})))
    if(x.any)check('appropriateState',(await Promise.all(x.any.map(async id=>await visible(get(id))))).some(Boolean))
    if(x.urlMonth!==undefined)check('urlMonth',q().get('month')===x.urlMonth)
    if(x.disabledLedger)check('ledgerDisabled',await exact(page.locator('[role=tabpanel]:visible'),'查看流水').isDisabled({timeout:1500}))
    if(x.calendar){result.days=await page.locator('.leave-calendar__day:visible').count();check('calendarDays',result.days>=28&&result.days<=31)}
    if(x.noDevices){
      result.deviceRows=count('/v1/time/attendance/devices')
      check('devicesCondition',result.deviceRows!==null&&(await shown('attendance-tab-devices'))===(result.deviceRows>0))
    }
    if(x.noRule){
      result.policyRows=count('/v1/time/overtime/policies')
      check('unconfigured',result.policyRows===0&&await shown('overtime-unconfigured')&&!await shown('open-overtime-request'))
    }
    if(x.noRequests){
      result.requestRows=count('/v1/time/leave/requests')
      check('emptyScopedLedger',result.requestRows===0&&await visible(page.getByText('暂无请假数据',{exact:true}))&&!await shown('leave-filter-ALL'))
    }
    if(x.filter){
      result.visibleRows=await page.locator('.leave-requests__table .el-table__body tr:visible').count()
      check('filterMatchesRows',result.visibleRows===result.filterCount&&(result.filterCount!==0||await visible(page.locator('.leave-requests__empty'))))
    }
    if(x.scope){
      const r=ctx.responses.filter(r=>r.v.url===x.scope.url)
      check('queryScope',r.length>0&&r.every(({req})=>new URL(req.url()).searchParams.has('employment_id')===x.scope.subject))
      if(x.scope.view)check('view',r.some(({req})=>new URL(req.url()).searchParams.get('view')===x.scope.view))
      if(x.workspace==='overtime'){
        const d=r.find(({req})=>new URL(req.url()).searchParams.get('view')==='team')?.d
        const n=Array.isArray(d)?d.length:d?.items?.length
        result.teamRows=n??null
        check('teamBadge',Number.isInteger(n)&&await tid('overtime-panel-requests').locator('.overtime-workspace__badge').innerText({timeout:1000})===n+' 条')
      }
    }
    for(const [url,positive,empty] of x.projections||[]){
      const n=count(url)
      result.counts??={};result.counts[url]=n
      const emptyVisible=empty.startsWith('#')?await shown(empty.slice(1)):await visible(page.getByText(empty,{exact:true}))
      check('responseToUI:'+url,n!==null&&(n===0?emptyVisible:await shown(positive)&&!emptyVisible))
    }
    if(x.clearDate){
      result.blankControl=await realInput('leave-request-as-of').inputValue()===''
      result.refetched=loaded('/v1/time/leave/requests')
      check('dateResetRefetched',result.blankControl&&result.refetched)
    }
    if(x.reportReset){
      result.previousMetadataVisible=await shown('travel-report-as-of')
      result.errorVisible=await shown('travel-report-error')
      check('metadataCleared',!result.previousMetadataVisible)
    }
    check('noRuntimeBoundary',!await visible(page.locator('main .error-boundary,main .el-message--error')))
    return result
  }catch(e){
    result.problem=e.name;result.step=result.steps.at(-1);return result
  }finally{
    // If a harmless editor check failed, leave the page via its cancellation control only.
    if(x.open&&await shown(x.form)){
      const cancel=exact(page.locator('[role=dialog]:visible'),'取消')
      if(await cancel.count()>=1)await cancel.first().click({timeout:1800}).catch(()=>{})
    }
    await Promise.all(ctx.jobs)
    // The common logger already masks employment_id queries. Also mask path-based picker hydration.
    for(const v of ctx.network)v.url=v.url.replace(/(\/employees\/)\d+\b/g,'$1{employee}')
  }
}

const inventory = []
function plan(workspace,group,source) {
  return (index,expect,steps={})=>inventory.push({id:`R25-TIME-${group}${String(index).padStart(2,'0')}`,workspace,expect,steps:{source,workspace,...steps}})
}
const att=plan('attendance','A','attendance/pages/AttendanceWorkspacePage.vue:228-264,340-401,492-555,699-818')
const leave=plan('leave','L','leave/pages/LeaveWorkspacePage.vue:88-91,184-225,269-279,346-396,428-505')
const over=plan('overtime','O','overtime/pages/OvertimeWorkspacePage.vue:107-162,176-210,276-297,413-536')
const trip=plan('travel','T','travel/pages/TravelWorkspacePage.vue:37-84,136-156; travel/components/TravelRequestsPanel.vue:128-164,268-297')
const rec='/v1/time/attendance/records',punch='/v1/time/punches',logs=[rec,punch]
const attResults=[[rec,'attendance-record-table','当前条件下没有考勤明细'],[punch,'attendance-punch-table','当前条件下没有原始打卡']]
const attendanceSearch='attendance-filters'
const range=(month,day)=>({from:month+'-01',to:month+'-'+day})
const attQuery=(month,last)=>({inputs:{'attendance-month':month},search:attendanceSearch,urlMonth:month,get:logs,query:range(month,last),projections:attResults})
att(1,'考勤入口：汇总页、空月份和筛选区可用；未指定员工不调用月投影',{goto:true,ready:'attendance-tabs',visible:[attendanceSearch,'attendance-tab-summary'],blank:['attendance-month'],absent:['/v1/time/attendance']})
att(2,'切换考勤日历；无员工时不请求月投影，显示选择员工或选择月份提示',{tab:'calendar',any:['.attendance-workspace .el-empty','.attendance-workspace .empty-state','.attendance-workspace .state-panel'],absent:['/v1/time/attendance']})
att(3,'补卡清单缺员工时有明确提示，不默认当前账号',{tab:'corrections',message:'请选择员工任职 ID',absent:['/v1/time/attendance']})
att(4,'打开补卡，核对日期、类型、原因后取消',{open:'open-correction',form:'correction-form',fields:['correction-date','correction-type','correction-reason'],source:'attendance/components/AttendanceCorrectionDrawer.vue:137-202'})
att(5,'明细缺业务月份时提示先选择月份；不发空区间请求',{tab:'punches',message:'请先选择业务月份；日期范围必须使用服务端业务月份。',absent:logs,visible:['attendance-records-tab']})
att(6,'2024-02 闰月：明细与打卡同时按 01 至 29 日查询，数据或空态与两响应一致',attQuery('2024-02','29'))
att(7,'2025-02 平月：月末为 28 日，两个投影联动',attQuery('2025-02','28'))
att(8,'2026-12 跨年末边界不越至下一年；明细和原始打卡联动',attQuery('2026-12','31'))
att(9,'规则页以应用月份首日读取',{tab:'rules',get:['/v1/time/attendance/rules'],query:{as_of:'2026-12-01'},visible:['attendance-rules-tab']})
att(10,'班次按应用月份首日读取',{tab:'shifts',get:['/v1/time/shifts'],query:{as_of:'2026-12-01'},visible:['attendance-shifts-tab']})
att(11,'新增班次控件齐备，编辑草稿后取消',{open:'attendance-shift-create',form:'attendance-shift-form',fields:['attendance-shift-start','attendance-shift-end','attendance-shift-crosses'],fill:'attendance-shift-code'})
att(12,'排班同时读班次及整月排班，边界随应用月份',{tab:'schedules',get:['/v1/time/shifts','/v1/time/shift-schedules'],queryUrl:'/v1/time/shift-schedules',query:range('2026-12','31'),visible:['attendance-schedules-tab']})
att(13,'新增排班员工/日期/班次控件可见，取消关闭',{open:'attendance-schedule-create',form:'attendance-schedule-form',fields:['attendance-schedule-employee-picker','attendance-schedule-date','attendance-schedule-template']})
att(14,'月结按所选月查询；仅查看重算对象提示',{tab:'closing',get:['/v1/time/attendance/closings'],query:{month:'2026-12'},visible:['attendance-closing-tab','attendance-recalculation-subject']})
att(15,'设备页仅在存在有效设备时展示并读取',{tab:'devices',visible:['attendance-devices-tab'],get:['/v1/time/attendance/devices'],query:{active:'true'}})
att(16,'明细切回后保留应用月份并重新查询',{tab:'punches',get:logs,query:range('2026-12','31'),projections:attResults})
att(17,'重置清空月份和 URL，清除旧明细、打卡，无新范围查询',{search:attendanceSearch,reset:true,blank:['attendance-month'],urlMonth:null,hidden:['attendance-record-table','attendance-punch-table'],absent:logs})
att(18,'汇总返回后月份保持清空，不默认管理主体',{tab:'summary',visible:[attendanceSearch],blank:['attendance-month'],absent:['/v1/time/attendance']})

const emp='/v1/employees',lr='/v1/time/leave/requests',lb='/v1/time/leave/balances',lt='/v1/time/leave/types',ls='/v1/time/leave/reports/summary'
const leaveSearch='leave-subject-search',registration=['open-leave-on-behalf','leave-on-behalf-open']
leave(1,'请假台账：读授权范围和假别，无显式员工时不查个人余额，两个登记入口禁用',{goto:true,ready:leaveSearch,get:[lr,lt],queryUrl:lr,query:{scope:'all',page_size:'100'},absent:[lb],disabled:registration,visible:['leave-as-of'],scope:{url:lr,subject:false}})
for(const [i,filter] of ['PENDING','APPROVED','REJECTED','ALL'].entries())leave(2+i,'台账审批状态 '+filter+'：筛选计数与实际行数/空态一致；不重发请求',{filter,absent:[lr],source:'leave/components/LeaveRequestList.vue:54-81,266-293'})
leave(6,'展开员工选择器读目录并选择合成选项；未查询之前仍不可登记，不触发余额读取',{picker:'leave-on-behalf-subject',get:[emp],query:{include_archived:'1'},absent:[lb,lr],disabled:registration})
leave(7,'查询应用员工后，台账和余额联动；允许为该员工打开登记',{search:leaveSearch,get:[lr,lb],scope:{url:lr,subject:true},enabled:registration})
leave(8,'代员工请假只打开并取消；未填日期，预览处于等待且提交禁用，无 POST 预览',{open:'leave-on-behalf-open',form:'leave-form',fields:['leave-start','leave-end','leave-preview-stale'],locked:['leave-submit'],absent:['/v1/time/leave/preview'],source:'leave/components/LeaveRequestDrawer.vue:43-48,150-158,317-329,418-424,492-499'})
leave(9,'员工筛选重置恢复授权范围；无余额预取，双登记入口禁用',{search:leaveSearch,reset:true,get:[lr,lt],scope:{url:lr,subject:false},absent:[lb],disabled:registration,hidden:['.leave-workspace .object-picker__selection']})
leave(10,'业务日期输入闰日，台账按 as_of 重新加载',{inputs:{'leave-request-as-of':'2024-02-29'},get:[lr],query:{as_of:'2024-02-29'},visible:['leave-as-of']})
leave(11,'清除业务日期后返回未指定日期的台账，不保留隐藏的历史条件',{clearDate:true,withoutQuery:['as_of'],queryUrl:lr})
leave(12,'日期清空后再次查询，台账不应再携带上一次 as_of',{search:leaveSearch,get:[lr],queryUrl:lr,withoutQuery:['as_of'],blank:['leave-request-as-of']})
leave(13,'假期类型页签切换；显示停用项开关文案双向变化',{tab:'types',toggle:'leave-type-toggle-inactive',any:['leave-types-table','leave-types-empty']})
leave(14,'新增假期类型显示编码、名称和单位，编辑编码草稿后取消',{open:'leave-type-create',form:'leave-type-form',fields:['leave-type-name','leave-type-unit'],fill:'leave-type-code'})
leave(15,'规则页签查看历史规则并恢复默认视图',{tab:'policies',toggle:'leave-policy-toggle-retired',any:['leave-policies-table','leave-policies-empty']})
leave(16,'新规则选择假别和生效起止控件，无发布操作，取消关闭',{open:'leave-policy-create',form:'leave-policy-form',fields:['leave-policy-type','leave-policy-effective-from','leave-policy-effective-to']})
leave(17,'无员工余额面板禁止打开流水，不发员工余额查询',{tab:'balances',visible:['.leave-account'],disabledLedger:true,absent:[lb]})
leave(18,'假期日历页签：月历网格包含 28 至 31 个日期单元',{tab:'calendar',visible:['.leave-calendar__grid'],calendar:true})
leave(19,'汇总页签显示统计范围筛选控件',{tab:'reports',visible:['.leave-account__toolbar']})
leave(20,'假期汇总同日闰日查询，报告有返回行或明确空态',{inputs:{'summary:开始日期':'2024-02-29','summary:结束日期':'2024-02-29'},search:'leave-summary',get:[ls],query:{from:'2024-02-29',to:'2024-02-29'},projections:[[ls,'leave-summary-table','所选范围内没有请假记录或流水。']],source:'leave/components/LeaveBalancePanel.vue:170-197,311-329'})
leave(21,'切回请假台账仍保留未选择员工约束',{tab:'requests',visible:['leave-as-of'],disabled:registration})

const ot='/v1/time/overtime/',op=ot+'policies',or=ot+'requests',off=ot+'timeoff-balances',settle=ot+'settlements',os='overtime-subject-search'
over(1,'加班台账按 team 获取，条数等于响应；无员工不预取个人调休结算',{goto:true,ready:os,get:[op,or],scope:{url:or,view:'team',subject:false},absent:[off,settle],visible:['.overtime-workspace__policy-summary']})
over(2,'登记加班：默认 120 分钟、同刻无效、23:30 至次日 00:30 为 60 分钟，取消不提交',{open:'open-overtime-request',form:'overtime-request-form',fields:['overtime-request-employee','overtime-policy','overtime-planned-minutes'],minutes:true,source:'overtime/components/OvertimeRequestDrawer.vue:74-82,107-113,284-306,348-355'})
over(3,'选择员工仅改变查询草稿；不提前读取个人记录或余额',{picker:'overtime-subject',get:[emp],query:{include_archived:'0'},absent:[off,settle,or]})
over(4,'应用员工查询；个人和团队请求均指定主体，调休、结算随之加载',{search:os,get:[op,or,off,settle],scope:{url:or,subject:true,view:'team'},minRequests:{[or]:2}})
over(5,'已应用员工的调休面板可见余额与台账或空态',{tab:'timeoff',visible:['overtime-panel-timeoff','overtime-timeoff-available'],any:['overtime-timeoff-empty','overtime-timeoff-table']})
over(6,'加班结算页签存在结算记录或明确无记录提示',{tab:'settlement',visible:['overtime-panel-settlement'],any:['overtime-settlement-table','[data-testid=overtime-panel-settlement] .overtime-workspace__empty']})
over(7,'加班确认展示待确认表、空态或规则未配置状态，不点击确认',{tab:'confirm',visible:['overtime-panel-confirm'],any:['overtime-confirm-empty','overtime-confirm-table','overtime-confirm-unconfigured']})
over(8,'加班规则页签有版本表或未配置状态',{tab:'policies',visible:['overtime-panel-policies'],any:['overtime-policy-table','overtime-policy-unconfigured']})
over(9,'打开新规则版本检查生效起止，取消后关闭',{open:'overtime-policy-create',form:'overtime-policy-editor',fields:['overtime-policy-effective-from','overtime-policy-effective-to']})
over(10,'切回台账重置员工筛选，恢复 team 口径；无个人余额或结算请求',{tab:'requests',search:os,reset:true,get:[or,op],scope:{url:or,subject:false,view:'team'},hidden:['.overtime-workspace .object-picker__selection'],absent:[off,settle]})
over(11,'重置后调休页清除旧流水并且没有个人明细请求',{tab:'timeoff',visible:['overtime-timeoff-empty'],hidden:['overtime-timeoff-table'],absent:[off]})

const tr='/v1/travel/requests',tp='/v1/travel/policies',te='/v1/travel/expenses',ts='/v1/travel/reports/summary',tf='travel-requests-filters',rf='travel-report-filters'
const travelResults=[[tr,'travel-request-table','#travel-requests-empty']]
trip(1,'团队出差台账显示首屏，表或空态匹配响应',{goto:true,ready:tf,get:[tr],scope:{url:tr,subject:false,view:'team'},query:{page:'1',page_size:'20'},projections:travelResults})
trip(2,'出差审批状态筛选为已批准，按首屏重查',{status:'已批准',search:tf,get:[tr],query:{page:'1',status:'APPROVED'},projections:travelResults})
trip(3,'出差日期倒置：本地明确提示，不发无效请求',{inputs:{'travel-from-filter':'2026-12-31','travel-to-filter':'2026-12-01'},search:tf,message:'结束日期不能早于开始日期。',absent:[tr]})
trip(4,'出差修正至同日，保留已批准状态，原错误消失',{inputs:{'travel-from-filter':'2026-12-01'},search:tf,get:[tr],query:{from:'2026-12-01',to:'2026-12-01',status:'APPROVED'},hidden:['travel-requests-action-error'],projections:travelResults})
trip(5,'出差重置清空日期、状态筛选，按团队首页重读',{search:tf,reset:true,get:[tr],query:{page:'1'},withoutQuery:['from','to','status','employment_id','department_id'],blank:['travel-from-filter','travel-to-filter'],projections:travelResults})
trip(6,'登记出差显示员工、目的地、费用提示，填写草稿后取消',{open:'travel-request-open',form:'travel-request-form',fields:['travel-request-employee','travel-destination','travel-expense-disclosure'],fill:'travel-destination'})
trip(7,'差旅政策页签按首屏读取政策或配置空态',{tab:'policies',label:'差旅政策',get:[tp],visible:['travel-policies-panel'],any:['travel-policy-table','travel-policies-unconfigured']})
trip(8,'差旅政策新版本仅打开检查城市等级、金额上限再取消',{open:'travel-policy-publish',form:'travel-policy-form',fields:['travel-policy-city-tier','travel-policy-hotel-cents','travel-policy-transport-cents']})
trip(9,'出差审批按我的待办读取并展示列表或空态，不点决策',{tab:'approval',label:'出差审批',get:[tr],scope:{url:tr,subject:false,view:'my_approvals'},any:['travel-approval-table','travel-approval-empty']})
trip(10,'出差审批刷新保留待审批视角',{refresh:'travel-approval-refresh',get:[tr],scope:{url:tr,subject:false,view:'my_approvals'},any:['travel-approval-table','travel-approval-empty']})
trip(11,'费用交接同时加载费用和团队出差可选项',{tab:'expenses',label:'费用交接',get:[tr,te],scope:{url:tr,subject:false,view:'team'},visible:['travel-expenses-panel'],any:['travel-expenses-empty','travel-expense-table']})
trip(12,'登记费用显示来源、类别和分单位金额字段，草稿填写后取消',{open:'travel-expense-open',form:'travel-expense-form',fields:['travel-expense-request','travel-expense-category','travel-expense-amount-cents'],fill:'travel-expense-amount-cents'})
trip(13,'统计页签未填日期不自动查询',{tab:'reports',label:'出差统计',visible:[rf],blank:['travel-report-from','travel-report-to'],absent:[ts]})
trip(14,'统计缺失结束日期在本地提示，不发送请求',{inputs:{'travel-report-from':'2024-02-29'},search:rf,visible:['travel-report-error'],message:'请选择统计开始日期与结束日期。',absent:[ts]})
trip(15,'统计单日闰日：服务端查询、截至信息与统计结果同时更新',{inputs:{'travel-report-to':'2024-02-29'},search:rf,get:[ts],query:{from:'2024-02-29',to:'2024-02-29'},visible:['travel-report-as-of'],hidden:['travel-report-error'],projections:[[ts,'travel-report-table','#travel-report-empty']]})
trip(16,'统计跨年边界查询，展示最新数据或空态',{inputs:{'travel-report-from':'2025-12-31','travel-report-to':'2026-01-01'},search:rf,get:[ts],query:{from:'2025-12-31',to:'2026-01-01'},visible:['travel-report-as-of'],projections:[[ts,'travel-report-table','#travel-report-empty']]})
trip(17,'统计重置不查询，清除日期、结果和上次截至信息',{search:rf,reset:true,reportReset:true,blank:['travel-report-from','travel-report-to'],hidden:['travel-report-table'],absent:[ts],source:'travel/components/TravelReportPanel.vue:68-104,149-170'})
trip(18,'返回出差台账恢复首次团队查询',{tab:'requests',label:'出差台账',get:[tr],scope:{url:tr,subject:false,view:'team'},visible:[tf],projections:travelResults})

function verify(x,r){
  if(r.after!=='/'+x.workspace||!Object.keys(r.observed.checks||{}).length||!Object.values(r.observed.checks).every(Boolean))return false
  if(r.errors.some(e=>e.kind==='runtime')||r.network.some(n=>n.method!=='GET'||n.failure||n.http>=400))return false
  for(const url of x.get||[]){
    const response=r.network.filter(n=>n.url===url&&n.http===200&&n.code==='OK')
    if(response.length<(x.minRequests?.[url]||1))return false
    if(x.queryUrl&&x.queryUrl!==url)continue
    if(response.some(n=>Object.entries(x.query||{}).some(([k,v])=>n.query[k]!==v)))return false
    if(response.some(n=>(x.withoutQuery||[]).some(k=>k in n.query)))return false
  }
  return !(x.absent||[]).some(url=>r.network.some(n=>n.url===url))
}

// --followup adds separately numbered evidence to the existing log; no result is overwritten.
if(process.argv.includes('--followup')){
  const prior=Object.fromEntries(inventory.map(x=>[x.id.slice(-3),x]))
  const revisit=(id,extra={})=>{const row=prior[id];inventory.push({...row,id:'R25-TIME-R'+id,steps:{...row.steps,...extra}})}
  inventory.length=0
  att(21,'班次月份书签；设备数与设备页签显示条件一致',{goto:true,bookmark:'?tab=shifts&month=2026-12',ready:'attendance-shifts-tab',get:['/v1/time/attendance/devices','/v1/time/shifts'],urlMonth:'2026-12',noDevices:true})
  att(22,'新建班次应仅一组创建/取消，不显示另一组默认保存；只点内层取消关闭',{...prior.A11.steps,checkFooter:true,source:'attendance/components/AttendanceShiftAdmin.vue:258-295; shared/ui/FormDrawer.vue:147-155'})
  for(const id of ['A12','A13','A14','A16','A17','A18'])revisit(id)
  leave(22,'空请假台账返回零行，页面显示明确空态且不展示状态计数器',{...prior.L01.steps,noRequests:true})
  leave(23,'日历点击当前月 15 日，输入值应与台账 as_of 一致',{pickDay:true,get:[lr]})
  leave(24,'清除已选业务日期应不再使用既有 as_of 并按默认范围重读',{clearDate:true,get:[lr],withoutQuery:['as_of']})
  leave(25,'执行员工查询，空的日期控件不应仍携带隐藏 as_of',{...prior.L12.steps})
  leave(26,'假期余额内的汇总按钮：展示起止日期；没填日期时不发查询',{tab:'balances',summaryPanel:true,blank:['summary:开始日期','summary:结束日期'],absent:[ls]})
  leave(27,'经假期余额→汇总查询闰日，服务端与页面结果一致',{...prior.L20.steps})
  over(12,'加班政策无版本时显示未配置，登记入口不出现',{...prior.O01.steps,noRule:true})
  over(13,'规则页打开新版本，按可见控件确认起止日期后取消',{...prior.O09.steps,tab:'policies',fields:[],editorDates:true,source:'overtime/components/OvertimePolicyPanel.vue:271-299,341'})
  trip(19,'统计入口书签，缺少范围不请求',{goto:true,bookmark:'?tab=reports',ready:rf,visible:[rf],absent:[ts]})
  trip(20,'开始日期为闰日，缺少结束日期的本地校验提示且不发请求',{...prior.T14.steps,blurPicker:true})
  revisit('T15',{blurPicker:true})
  revisit('T17')
}
if(require.main===module)session('A',async({exec})=>{
  for(const {id,workspace,expect,steps} of inventory){
    const row=await exec(id,workspace,expect,action,steps,r=>verify(steps,r))
    if(row.network?.some(n=>n.http===429))throw Error('429')
    if(row.network?.some(n=>n.method!=='GET')||row.after==='/login')throw Error('stopped')
  }
},'time-retest').catch(e=>{console.error(e.message==='429'?'429: stop':'Session stopped; check sanitized evidence');process.exitCode=1})
