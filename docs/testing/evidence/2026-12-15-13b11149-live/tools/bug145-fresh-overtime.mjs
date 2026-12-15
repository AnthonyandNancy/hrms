import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-13b11149-live', S='20261215LIVE10'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const sql=q=>{try{return execFileSync('docker',['exec','factoryhr-mysql-1','sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"','--',q],{encoding:'utf8'}).trim()}catch{return 'SQL_ERROR'}}
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});let j=await r.json();if(r.status()===429){await new Promise(x=>setTimeout(x,62000));r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});j=await r.json()}const t=j.data.csrf_token;const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const x=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body,requestId:x.headers()['x-request-id']}};return{ctx,raw}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD), hr=await login('demo.hr',process.env.DEMO_SEED_PASSWORD), mgr=await login('demo.manager',process.env.DEMO_SEED_PASSWORD)
const created=await admin.raw('POST','/v1/time/overtime/requests',{employment_id:2,business_date:'2026-12-21',declared_minutes:90,reason:'AI证据复测加班专用审批入口'},`evi-ot2-create-${S}`)
const oid=created.body?.data?.id, cid=created.body?.data?.case_id
const rowsBefore=sql(`SELECT CONCAT(id,':',status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${Number(oid||0)};`)
const hrResp=oid?await hr.raw('POST',`/v1/time/overtime/requests/${oid}/approve`,{decision:'APPROVE',comment:'AI证据HR专用审批'},`evi-ot2-hr-${S}`):null
const mgrResp=oid?await mgr.raw('POST',`/v1/time/overtime/requests/${oid}/approve`,{decision:'APPROVE',comment:'AI证据经理专用审批'},`evi-ot2-mgr-${S}`):null
const admResp=oid?await admin.raw('POST',`/v1/time/overtime/requests/${oid}/approve`,{decision:'APPROVE',comment:'AI证据管理员专用审批',reason:'AI证据管理员代审批加班原因超过十字'},`evi-ot2-adm-${S}`):null
const rowsAfter=sql(`SELECT CONCAT(id,':',status,':',COALESCE(confirmed_minutes,'NULL'),':',COALESCE(overtime_record_id,'NULL')) FROM overtime_requests WHERE id=${Number(oid||0)};`)
const ev={generatedAt:new Date().toISOString(),bug:'BUG-0145',severity:'P2',module:'Time/Overtime',endpoint:'POST /v1/time/overtime/requests/{id}/approve',
 created:{status:created.status,requestId:created.requestId,overtimeRequestId:oid,caseId:cid,body:created.body},
 responses:{hr:hrResp&&{status:hrResp.status,requestId:hrResp.requestId,body:hrResp.body},manager:mgrResp&&{status:mgrResp.status,requestId:mgrResp.requestId,body:mgrResp.body},admin:admResp&&{status:admResp.status,requestId:admResp.requestId,body:admResp.body}},
 dbBefore:rowsBefore,dbAfter:rowsAfter,
 caseRow:sql(`SELECT CONCAT(id,':',type,':',status,':',effect_status) FROM cases WHERE id=${Number(cid||0)};`),
 sourceRefs:['backend/routes/api.php:835-838','backend/app/Modules/Time/Http/Controllers/OvertimeRequestController.php:163-190','docs/openapi/openapi.yaml timeOvertimeRequestsApprove requestBody decision/comment only'],
}
fs.writeFileSync(`${OUT}/BUG-0145-overtime-approve-unreachable.json`,JSON.stringify(ev,null,2))
console.log(JSON.stringify({created:created.status,oid,cid,hr:hrResp?.status,mgr:mgrResp?.status,adm:admResp?.status,dbAfter:rowsAfter},null,2))
await admin.ctx.close();await hr.ctx.close();await mgr.ctx.close();await browser.close()
