// Compare UI, real GET response, and an independently filtered business-date roster. Save no row identifiers or names.
const {session}=require('./browser.cjs'),{select}=require('./baseline.cjs');
const roster=select(`SELECT e.id, e.employee_no AS no,e.status,a.org_unit_id AS org FROM employments e JOIN assignments a ON a.employment_id=e.id AND a.valid_from<=CURRENT_DATE AND a.valid_to>CURRENT_DATE WHERE e.valid_from<=CURRENT_DATE AND e.valid_to>CURRENT_DATE AND e.archived_at IS NULL ORDER BY e.id`)
if(roster.length!==18||new Set(roster.map(i=>i.id)).size!==18)throw Error('Recheck fresh roster')
async function query(page,input,c){
 const {mode,term,status,org,archive,expectIds,reset,asOf}=input;const panel=page.getByTestId('employee-filter');const q=panel.getByLabel('搜索员工');const btn=panel.getByRole('button',{name:'查询'});const start=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/employees',{timeout:8500});let outcome
 if(mode==='open'){const p=start();await page.goto(c.root+'/hr/employees');outcome=await p}
 else{
  if(term!==undefined)await q.fill(term);
  if(status){await panel.locator('.el-select').last().click();await page.getByRole('option',{name:status,exact:true}).click()}
  if(org){await panel.locator('.el-select').first().click();await page.getByRole('option').nth(1).click()}
  if(archive)await panel.locator('.el-checkbox').click()
  if(asOf){const field=panel.locator('.el-date-editor input').first();await field.fill(asOf);await field.press('Enter');await field.press('Tab')}
  if(mode==='draft'){await c.idle();return {draft:(await q.inputValue())===term,rows:await page.locator('tr.employee-row').count()}}
  if(mode==='size')await page.locator('.employee-table__footer .el-select').click()
  const p=start();if(mode==='size')await page.getByRole('option',{name:/^10\s*条/}).click();else if(mode==='next')await page.locator('.employee-table__footer .btn-next').click();else if(mode==='prev')await page.locator('.employee-table__footer .btn-prev').click();else if(mode==='enter')await q.press('Enter');else if(mode==='refresh')await page.getByRole('button',{name:'刷新',exact:true}).first().click();else if(reset)await panel.getByRole('button',{name:'重置'}).click();else await btn.click();outcome=await p
 }
 const result=await outcome.json();const params=new URL(outcome.url()).searchParams;await c.idle();await page.locator('[data-testid="employee-table-loading"]').waitFor({state:'hidden'});const rows=page.locator('tr.employee-row');const elements=await rows.evaluateAll(a=>a.map(tr=>[tr.className.match(/employee-row-(\d+)/)?.[1],tr.querySelector('.mono')?.innerText,tr.innerText]));const items=result.data?.items||[],ids=items.map(r=>String(r.employment_id));
 return {qMatch:(params.get('q')||'')===(input.expectedTerm||'').trim(),visibleClear:reset?await q.inputValue()==='':null,org:params.get('org_unit_id'),idsMatch:JSON.stringify(expectIds)===JSON.stringify(ids),uiMatch:elements.length===items.length&&items.every((r,i)=>elements[i][0]===String(r.employment_id)&&elements[i][1]===r.employee_no&&elements[i][2].includes(r.person_name)),count:items.length,rows:elements.length,total:result.data?.total,empty:await page.getByText('暂无员工',{exact:true}).isVisible(),invalid:await page.getByText('员工列表暂时无法加载',{exact:true}).isVisible(),prevDisabled:items.length?await page.locator('.employee-table__footer .btn-prev').isDisabled():null,nextDisabled:items.length?await page.locator('.employee-table__footer .btn-next').isDisabled():null}
}
async function task({exec,role}){
 const day='2026-12-25';let state={};async function run(k,name,opts={},filter={}){
 const expected=roster.filter(i=>!filter.empty&&(!filter.term||i.no.toLowerCase().includes(filter.term.trim().toLowerCase()))&&(!filter.status||i.status===filter.status)&&(!filter.org||i.org===filter.org));let p=filter.page||1,size=filter.size||20,expectIds=expected.slice((p-1)*size,p*size).map(x=>x.id);
 const row=await exec('EMP-'+role+'-'+k,'hr-employees',name+`；应命中 ${expected.length} 行，第 ${p} 页 ${expectIds.length} 行，顺序标识与库、页显编号姓名与响应逐行一致`,query,{...opts,expectIds,expectedTerm:filter.term},r=>{const n=r.network.filter(x=>x.url==='/v1/employees'),a=n[0],o=r.observed;if(opts.mode==='draft')return n.length===0&&o.rows===18&&o.draft;if(filter.invalid)return n.length===1&&a.http===422&&o.invalid&&!o.rows;return n.length===1&&a.code==='OK'&&a.http===200&&a.query.as_of===(filter.day||day)&&a.query.status===filter.status&&a.query.org_unit_id===filter.org&&Number(a.query.page)===p&&Number(a.query.page_size)===size&&a.query.include_archived===(filter.archived?'1':'0')&&o.qMatch&&o.idsMatch&&o.uiMatch&&o.total===expected.length&&o.empty===!expected.length&&(!expectIds.length||o.prevDisabled===(p===1)&&o.nextDisabled===(p*size>=expected.length))&&(!opts.reset||o.visibleClear)})
 if(row.status!=='PASS')console.log('CHECK',k,row.observed,row.network?.find(x=>x.url==='/v1/employees')?.query);return row
 }
 const base=await run('INIT','默认日期有效任职及分页',{mode:'open'});if(base.observed.problem)return;
 const seed=roster.find(x=>x.no.startsWith('DEMO-')),fuzzy='DEMO-';
 await run('DRAFT','只编辑关键字不查询、保留初始集合',{mode:'draft',term:seed.no});
 await run('EXACT','回车查询首个合成员工完整编号',{mode:'enter'},{term:seed.no});
 for(const [k,q] of [['PART',fuzzy],['TRIM','  '+fuzzy+'  '],['CASE','demo-'],['BLANK','    '],['NONE','AI_TEST_20261225_R25'],['PERCENT','%'],['UNDERSCORE','_'],['SPECIAL','测&+#'],['MAX','A'.repeat(120)]])await run(k,`关键词 ${k}，长度 ${q.length}`,{term:q},{term:q});
 await exec('EMP-'+role+'-OVER','hr-employees','121 字符：后端应 422 且界面显示错误，不应显示旧行',query,{term:'A'.repeat(121),expectedTerm:'A'.repeat(121),expectIds:[]},r=>r.observed.invalid&&r.observed.qMatch&&!r.observed.rows&&r.network.some(n=>n.url==='/v1/employees'&&n.http===422));
 await run('RESET','校验错误后重置应恢复默认结果',{reset:true});
 await run('STATUS','试用期筛选',{status:'试用期'},{status:'PROBATION'});
 await run('AND','试用期与编号前缀取交集',{term:fuzzy},{term:fuzzy,status:'PROBATION'});
 await run('CLEAR','清空关键字保留试用期',{term:''},{status:'PROBATION'});
 await run('ACTIVE','切换在职',{status:'在职'},{status:'ACTIVE'});
 await run('LEAVE','休假中',{status:'休假中'},{status:'LEAVE'});
 await run('SUSPEND','停职',{status:'停职'},{status:'SUSPENDED'});
 await run('TERMINATED','已离职',{status:'已离职'},{status:'TERMINATED'});
 await run('RESET2','恢复所有状态',{reset:true});
 await run('ARCHIVE','含归档参数 1，当前无历史归档，集合不应变化',{archive:true},{archived:true});
 await run('ORG','首个部门选择与有效任职交集',{org:true},{org:'1',archived:true});
 await run('RESET3','重置部门及归档开关',{reset:true});
 await run('SIZE','每页10条、初页边界',{mode:'size'},{size:10});
 await run('NEXT','第二页剩余8条、末页边界',{mode:'next'},{size:10,page:2});
 await run('PREV','回到第一页',{mode:'prev'},{size:10});
 await run('NEXT2','再次到第二页',{mode:'next'},{size:10,page:2});
 await run('PAGEFILTER','第二页修改条件，分页回到1',{term:fuzzy},{size:10,term:fuzzy});
 await run('REFRESH','刷新保留筛选，编号一致',{mode:'refresh'},{size:10,term:fuzzy});
 await run('PAST','早于所有生效日期，不应取当前记录',{asOf:'2019-12-31',term:''},{size:10,day:'2019-12-31',empty:true});
 await run('TODAY','切回公司业务日',{asOf:day},{size:10});
}
session('A',task,'people').catch(e=>{console.log(e.message);process.exitCode=1})
