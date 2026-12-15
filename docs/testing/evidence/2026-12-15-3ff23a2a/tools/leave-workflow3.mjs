import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const results=[]; const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,380))};
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});const r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});const j=await r.json();if(r.status()!==200)throw new Error(u+' login '+r.status());const t=j.data.csrf_token;return{ctx,raw:async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const rr=await ctx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}},get:async(url)=>{const rr=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}}}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD);
const hr=await login('demo.hr',process.env.DEMO_SEED_PASSWORD);
const mgr=await login('demo.manager',process.env.DEMO_SEED_PASSWORD);
const S='AI_TEST_20261215';
// Corrected balance read for 1002
const bal=await admin.get('/v1/time/leave/balances?employment_id=1002&as_of=2026-12-15');
const b=Array.isArray(bal.body?.data)?bal.body.data[0]:bal.body?.data?.items?.[0];
rec('LEAVE-BAL-1','员工1002年假余额可读且可用10天',bal.status===200&&(b?.available??-1)===10,{status:bal.status,item:b});
// Use employment 4 (DEMO-0005, linked user demo.hr) whose manager is employment 1 -> user 3 demo.manager
const emp=4;
const payload={employment_id:emp,leaveTypeCode:'PERSONAL',startDate:'2026-12-16',endDate:'2026-12-16',halfDay:false,reason:'AI审计测试事假申请'};
const prev=await hr.raw('POST','/v1/time/leave/preview',payload);
rec('LEAVE-PREV-2','HR 预览员工4事假（允许负余额）',prev.status===200,{status:prev.status,workingDays:prev.body?.data?.workingDays,availableBefore:prev.body?.data?.availableBefore,availableAfter:prev.body?.data?.availableAfter,conflicts:prev.body?.data?.conflicts,fields:prev.body?.data?.fields});
const req=await hr.raw('POST','/v1/time/leave/requests/on-behalf',payload,`leave-onbehalf-${S}-3`);
const caseId=req.body?.data?.caseId??req.body?.data?.case_id;
rec('LEAVE-REQ-C2','HR 代申请员工4事假成功并创建 Case',[200,201].includes(req.status)&&caseId>0,{status:req.status,code:req.body?.code,caseId,requestedMinutes:req.body?.data?.requestedMinutes,data:req.body?.data});
if(caseId){
 const mt=await mgr.get('/v1/tasks/my');
 const myTask=Array.isArray(mt.body?.data?.items)?mt.body.data.items.find(t=>(t.case_id??t.case?.id)===caseId):null;
 rec('LEAVE-TASK-2','经理待办包含该请假审批任务',mt.status===200&&!!myTask,{status:mt.status,total:mt.body?.data?.total,myTask:myTask??null});
 // Manager approves
 const dec=await mgr.raw('POST',`/v1/cases/${caseId}/decisions`,{action:'APPROVE',comment:'AI审计测试经理审批通过'},`leave-decide-${S}-3`);
 rec('LEAVE-APPROVE-2','经理审批按当前待办授权通过请假 Case',[200,201].includes(dec.status),{status:dec.status,code:dec.body?.code,data:dec.body?.data,fields:dec.body?.data?.fields,reason:dec.body?.data?.reason});
 // Check leave projection and balance after approval
 const list=await admin.get(`/v1/time/leave/requests?scope=all&as_of=2026-12-15&employment_id=${emp}&leave_type_id=3`);
 rec('LEAVE-LIST-2','请假管理列表包含新事假申请',list.status===200&&(list.body?.data?.items??[]).some(x=>(x.case_id??x.caseId)===caseId),{status:list.status,total:list.body?.data?.total,items:list.body?.data?.items?.slice(0,2)});
 const balAfter=await admin.get(`/v1/time/leave/balances?employment_id=${emp}&as_of=2026-12-15`);
 rec('LEAVE-BAL-3','审批后员工4假期余额/台账联动可读',balAfter.status===200,{status:balAfter.status,data:balAfter.body?.data});
 // Manager lacks time.leave.admin (check revoke denied)
 const revMgr=await mgr.raw('POST',`/v1/time/leave/requests/${caseId}/revoke`,{reason:'AI审计测试经理越权撤销'},`leave-revoke-mgr-${S}`);
 rec('LEAVE-PERM-3','经理无假勤管理权限撤销被拒绝',[403,404].includes(revMgr.status),{status:revMgr.status,code:revMgr.body?.code});
 // Admin lacks PERSONAL account? admin time.leave.admin capability -> revoke
 const rev=await admin.raw('POST',`/v1/time/leave/requests/${caseId}/revoke`,{reason:'AI审计测试管理员撤销'},`leave-revoke-${S}-3`);
 rec('LEAVE-REVOKE-2','管理员撤销已批准请假请求',[200,201].includes(rev.status),{status:rev.status,code:rev.body?.code,data:rev.body?.data,fields:rev.body?.data?.fields,reason:rev.body?.data?.reason});
}
// Cross-role: self request as demo.hr (employment 4) - HR has time.leave.request? Check by attempting
const self=await hr.raw('POST','/v1/time/leave/requests',{leaveTypeCode:'PERSONAL',startDate:'2026-12-21',endDate:'2026-12-21',reason:'AI审计测试本人请假'},`leave-self-${S}`);
rec('LEAVE-SELF-1','HR 本人提交请假请求',[200,201].includes(self.status),{status:self.status,code:self.body?.code,caseId:self.body?.data?.caseId??self.body?.data?.case_id,fields:self.body?.data?.fields,reason:self.body?.data?.reason,data:self.body?.data?.data});
await admin.ctx.close(); await hr.ctx.close(); await mgr.ctx.close();
fs.writeFileSync(OUT+'/module-leave-workflow3.json',JSON.stringify({generatedAt:new Date().toISOString(),results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,700));
await browser.close();
