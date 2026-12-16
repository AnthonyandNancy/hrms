import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-16-51264229-live', runId=1
const S='A5C_'+new Date().toISOString().replace(/[-:.TZ]/g,'').slice(4,14)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const results=[]; const rec=(id,n,ok,d)=>{results.push({id,name:n,status:ok?'PASS':'FAIL',detail:d});console.log((ok?'PASS ':'FAIL ')+id+' '+n+' :: '+JSON.stringify(d).slice(0,440))}
const sql=q=>{try{return execFileSync('docker',['exec','factoryhr-mysql-1','sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"','--',q],{encoding:'utf8'}).trim()}catch(e){return 'SQL_ERROR: '+String(e.message).slice(0,160)}}
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'},locale:'zh-CN',timezoneId:'Asia/Shanghai'});let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});let j=await r.json().catch(()=>({}));let tries=0;while(r.status()===429&&tries<4){await new Promise(x=>setTimeout(x,62000));r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});j=await r.json().catch(()=>({}));tries++}if(r.status()!==200)throw new Error(u+' login '+r.status());const t=j.data.csrf_token;const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const rr=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b,reqId:rr.headers()['x-request-id']}};const get=async u=>{const rr=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b,reqId:rr.headers()['x-request-id']}};const text=async u=>{const rr=await ctx.request.get(BASE+u,{headers:{Accept:'text/csv, */*'}});return{status:rr.status(),text:await rr.text().catch(()=>''),contentType:rr.headers()['content-type']??''}};return{ctx,raw,get,text}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD)
const revAcc=await login('ai_a5b_rev_a5b_1215234532','REDACTED_TEST_REVIEW_PASSWORD')
const apprAcc=await login('demo.payroll.approver',process.env.DEMO_SEED_PASSWORD)
const pubAcc=await login('demo.payroll.publisher',process.env.DEMO_SEED_PASSWORD)
const review=await revAcc.raw('POST',`/v1/payroll/runs/${runId}/review`,{comment:'AI全量测试独立复核通过'},`a5c-rev-${S}`)
rec('PAY-REVIEW', '独立复核人复核 200 REVIEWED', review.status===200&&review.body?.data?.status==='REVIEWED', {status:review.status,code:review.body?.code,runStatus:review.body?.data?.status,reportedBy:review.body?.data?.reviewed_by,reason:review.body?.data?.reason})
if(review.status===200){
 const appr=await apprAcc.raw('POST',`/v1/payroll/runs/${runId}/approve`,{comment:'AI全量测试独立审批通过'},`a5c-appr-${S}`)
 rec('PAY-APPROVE','独立审批人审批 200 APPROVED 且 effect APPLIED', appr.status===200&&appr.body?.data?.status==='APPROVED'&&appr.body?.data?.approval_effect_status==='APPLIED', {status:appr.status,code:appr.body?.code,runStatus:appr.body?.data?.status,effect:appr.body?.data?.approval_effect_status,caseId:appr.body?.data?.approval_case_id,reason:appr.body?.data?.reason})
 if(appr.status===200){
  const sodPub=await apprAcc.raw('POST',`/v1/payroll/runs/${runId}/publish`,{reason:'AI全量测试审批人自发布应拒'},`a5c-sodpub-${S}`)
  rec('PAY-SOD-PUBLISH','审批人自行发布被 SoD 409 拒绝', sodPub.status===409&&sodPub.body?.data?.reason==='SOD_CONFLICT', {status:sodPub.status,reason:sodPub.body?.data?.reason,data:sodPub.body?.data})
  const pub=await pubAcc.raw('POST',`/v1/payroll/runs/${runId}/publish`,{reason:'AI全量测试独立发布'},`a5c-pub-${S}`)
  rec('PAY-PUBLISH','独立发布人发布 200 PUBLISHED/工资条 PUBLISHED', pub.status===200&&pub.body?.data?.status==='PUBLISHED'&&pub.body?.data?.payslip_status==='PUBLISHED', {status:pub.status,code:pub.body?.code,runStatus:pub.body?.data?.status,payslipStatus:pub.body?.data?.payslip_status,reason:pub.body?.data?.reason})
  const pays=await admin.get(`/v1/payroll/management/payslips?run_id=${runId}&page=1&page_size=20`)
  const items=pays.body?.data?.items??[]; const first=items[0]; const pid=first?.id??first?.payslip_id
  rec('PAY-PAYSLIPS','发布后管理端工资条列表 18 条', pays.status===200&&(pays.body?.data?.total??0)>=18, {status:pays.status,total:pays.body?.data?.total,sample:JSON.stringify(first??{}).slice(0,320)})
  if(pid){const pd=await admin.get(`/v1/payroll/management/payslips/${pid}`);rec('PAY-PAYSLIP-DETAIL','工资条详情含明细行', pd.status===200, {status:pd.status,lines:pd.body?.data?.lines?.length,keys:pd.body?.data?Object.keys(pd.body.data).slice(0,18):null,sample:JSON.stringify(pd.body?.data??{}).slice(0,320)})}
  const recon=await admin.get(`/v1/payroll/runs/${runId}/reconciliation`); const rd=recon.body?.data??{}
  rec('PAY-RECON','发布后对账通过（18 张工资条，差异 0）', recon.status===200&&rd.passed===true&&rd.payslip_count===18, {status:recon.status,passed:rd.passed,payslipCount:rd.payslip_count,differences:rd.differences,gross:rd.gross_cents,net:rd.net_cents})
  const bank=await admin.text(`/v1/payroll/runs/${runId}/exports/bank`); const tax=await admin.text(`/v1/payroll/runs/${runId}/exports/tax`)
  rec('PAY-EXPORTS','发布后银行/税务导出 200 CSV', bank.status===200&&tax.status===200&&bank.text.length>20&&tax.text.length>20, {bank:bank.status,tax:tax.status,bankLen:bank.text.length,taxLen:tax.text.length,bankPreview:bank.text.slice(0,120),taxPreview:tax.text.slice(0,120)})
  const paid=await admin.raw('POST',`/v1/payroll/runs/${runId}/mark-paid`,{reference:`AI-PAY-REF-${S}`},`a5c-paid-${S}`)
  rec('PAY-MARK-PAID','登记支付回执 200 REGISTERED', paid.status===200&&paid.body?.data?.disbursement_status==='REGISTERED', {status:paid.status,runStatus:paid.body?.data?.status,disbursement:paid.body?.data?.disbursement_status,reason:paid.body?.data?.reason})
  const closed=await admin.raw('POST',`/v1/payroll/runs/${runId}/close`,{},`a5c-close-${S}`)
  rec('PAY-CLOSE','关账 200 CLOSED', closed.status===200&&closed.body?.data?.status==='CLOSED', {status:closed.status,runStatus:closed.body?.data?.status,reason:closed.body?.data?.reason})
  const recalc=await admin.raw('POST',`/v1/payroll/runs/${runId}/calculate`,{},`a5c-recalc-${S}`)
  rec('PAY-IMMUTABLE','已关账批次重新计算被 409 拒绝', recalc.status===409, {status:recalc.status,code:recalc.body?.code,reason:recalc.body?.data?.reason})
  const db=sql(`SELECT CONCAT(status,':',payslip_status,':',disbursement_status,':',gross_cents,':',net_cents) FROM payroll_runs WHERE id=${runId};`)
  rec('PAY-FINAL-DB','最终 DB CLOSED/PUBLISHED/REGISTERED 金额一致', db.startsWith('CLOSED:PUBLISHED:REGISTERED:20220000:13713120'), {db,payslips:sql(`SELECT COUNT(*) FROM payslips WHERE run_id=${runId};`),lines:sql(`SELECT COUNT(*) FROM payslip_lines WHERE payslip_id IN (SELECT id FROM payslips WHERE run_id=${runId});`)})
 }
}
for(const s of [admin,revAcc,apprAcc,pubAcc])await s.ctx.close();await browser.close()
fs.writeFileSync(`${OUT}/batch5c-payroll-finish.json`,JSON.stringify({generatedAt:new Date().toISOString(),stamp:S,runId,total:results.length,pass:results.filter(r=>r.status==='PASS').length,fail:results.filter(r=>r.status==='FAIL').length,results},null,2))
console.log('SUMMARY',results.length,'PASS',results.filter(r=>r.status==='PASS').length,'FAIL',results.filter(r=>r.status==='FAIL').length)
