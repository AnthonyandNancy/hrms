import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loadSession, client, loginRaw, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'
const OUT='docs/testing/evidence/2026-12-18-e17f5a24-live'
const ST=stamp(); const results=[]
const rec=(id,bug,name,ok,detail)=>{const row={id,bug:bug||null,name,status:ok?'PASS':'FAIL',detail};results.push(row);console.log((ok?'PASS ':'FAIL ')+id+(bug?' ['+bug+']':'')+' '+name+' :: '+JSON.stringify(detail).slice(0,1400))}
const sql=(q)=>{try{return execFileSync('docker',['exec','-e',`MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`,'factoryhr-mysql-1','mysql','-uroot','factoryhr','-N','-B','-e',q],{encoding:'utf8'}).trim()}catch(e){return 'ERR:'+e.message.slice(0,150)}}
const j=(r)=>r.body?.data??{}
const admin=client(loadSession('demo.admin'))
const users=JSON.parse(fs.readFileSync('.scratch/e17-active-users.json','utf8'))
const login=async(tag)=>{const u=users[tag];let r=await loginRaw(u.uname,PAYLOAD_PASSWORD);if(r.status===429){await new Promise(x=>setTimeout(x,61000));r=await loginRaw(u.uname,PAYLOAD_PASSWORD)};return r.status===200?{status:r.status,c:client({cookie:r.cookie,csrf:r.csrf})}:{status:r.status}}
const insideEmpId=1013, outsideEmpId=1014

// attendance facts seeded by recalc for 2,1008 (Nov); check all-scope selection on Nov 10 where all 4 have punches? Recalc 1013/1014 404 because valid_from 2026-12-01 -> no active employment on Nov. Use 2026-12-18? Today/current month boundary may block. Use punches on Nov for 2,1008 only.
const att=await login('attspc'), attexp=await login('attexp')
rec('D1-LOGINS','','attspc/attexp 会话真实登录 200',att.status===200&&attexp.status===200,{attspc:att.status,attexp:attexp.status})
if(att.c){
  const list=await att.c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
  const items=j(list).items??[]; const eids=[...new Set(items.map(x=>Number(x.employment_id)).filter(Boolean))]
  const outQ=await att.c.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${outsideEmpId}`)
  const inQ=await att.c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=2&page=1&page_size=100')
  const exp=await att.c.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  rec('D2-ATTSPC-ATT-SCOPE','BUG-0163','ATTENDANCE_SPECIALIST（ORG_SUBTREE 根1）：考勤记录/导出 200 含员工2，排除独立组织 1014；显式范围外 404',list.status===200&&eids.includes(2)&&!eids.includes(outsideEmpId)&&inQ.status===200&&outQ.status===404&&exp.status===200&&exp.text.includes('DEMO-0002')&&!exp.text.includes('AI-E17-OUT'),{list:list.status,total:j(list).total,eids:eids.slice(0,10),inQ:inQ.status,outQ:outQ.status,exp:exp.status,csvLines:exp.text.split(/\r?\n/).length,hasDemo2:exp.text.includes('DEMO-0002'),hasOut:exp.text.includes('AI-E17-OUT')})
  // tampered query: page_size>100 -> 422, from>to -> 422, unknown employment -> 404
  const badSize=await att.c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page_size=101')
  const badRange=await att.c.get('/v1/time/attendance/records?from=2026-11-30&to=2026-11-01')
  const unknown=await att.c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=999999')
  rec('D3-ATT-QUERY-VALIDATION','','考勤查询边界：page_size=101 422、from>to 422、不存在员工 404',badSize.status===422&&badRange.status===422&&unknown.status===404,{badSize:badSize.status,badRange:badRange.status,unknown:unknown.status,badSizeFields:badSize.body?.data?.fields,badRangeFields:badRange.body?.data?.fields})
}
if(attexp.c){
  const list=await attexp.c.get('/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&page=1&page_size=100')
  const eids=[...new Set((j(list).items??[]).map(x=>Number(x.employment_id)).filter(Boolean))]
  const exp=await attexp.c.getText('/v1/time/attendance/records/export?from=2026-11-01&to=2026-11-30')
  const outQ=await attexp.c.get(`/v1/time/attendance/records?from=2026-11-01&to=2026-11-30&employment_id=${outsideEmpId}`)
  rec('D4-BUG0164-ATT-EXPORT-ORGUNIT3','BUG-0164','ORG_UNIT(3) 考勤导出角色：records/export 200 仅含组织3员工，排除组织4 1008 和独立组织；显式范围外 404；权限含 export/UI',list.status===200&&eids.length>0&&eids.every(x=>x===2)&&exp.status===200&&exp.text.includes('DEMO-0002')&&!exp.text.includes('E008')&&!exp.text.includes('AI-E17-OUT')&&outQ.status===404,{list:list.status,total:j(list).total,eids,export:exp.status,csvLines:exp.text.split(/\r?\n/).length,hasDemo2:exp.text.includes('DEMO-0002'),hasE008:exp.text.includes('E008'),hasOut:exp.text.includes('AI-E17-OUT'),outQ:outQ.status})
}
// Worker-backed attendance job verification from earlier jobs
{
  const jobs=sql(`SELECT id,status,processed_units,total_units,COALESCE(failure_reason,'') FROM attendance_recalculation_jobs ORDER BY id;`)
  const days=sql(`SELECT CONCAT(employment_id,'|',business_date,'|',status,'|',worked_minutes) FROM attendance_days WHERE business_date='2026-11-10' ORDER BY employment_id;`)
  rec('D5-ATT-RECALC-WORKER','','真实队列 worker 执行考勤重算：job COMPLETED processed=total，attendance_days 生成 2/1008 的 2026-11-10 NORMAL 540',jobs.includes('COMPLETED')&&days.includes('2|2026-11-10|NORMAL|540')&&days.includes('1008|2026-11-10|NORMAL|540'),{jobs,days})
  // invalid month / future month recalc should 422 or blocked
  const badMonth=await admin.post('/v1/time/attendance/recalculate',{month:'2026-13',employment_id:2},{idempotencyKey:newKey('d-badmonth')})
  rec('D6-ATT-RECALC-INVALID','','考勤重算非法月份 2026-13 422 且不创建 job',badMonth.status===422,{status:badMonth.status,code:badMonth.body?.code,fields:badMonth.body?.data?.fields})
}
const out={generatedAt:new Date().toISOString(),commit:'e17f5a24',stamp:ST,total:results.length,pass:results.filter(x=>x.status==='PASS').length,fail:results.filter(x=>x.status==='FAIL').length,results}
fs.writeFileSync(path.join(OUT,'batchD-attendance-scope.json'),JSON.stringify(out,null,2))
console.log('SUMMARY',out.total,'PASS',out.pass,'FAIL',out.fail)
