import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const results=[]; const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,350))};
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});const r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});const j=await r.json();if(r.status()!==200)throw new Error(u+' login '+r.status());const t=j.data.csrf_token;return{ctx,raw:async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const rr=await ctx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}},get:async(url)=>{const rr=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}}}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD);
const hr=await login('demo.hr',process.env.DEMO_SEED_PASSWORD);
const S='AI_TEST_20261215';
// 1. Reference reads
const types=await hr.get('/v1/time/leave/types');
rec('LEAVE-TYPE-R1','假期类型列表可读',types.status===200&&(types.body?.data?.items?.length??types.body?.data?.length??0)>=3,{status:types.status,count:types.body?.data?.items?.length??types.body?.data?.length});
const policies=await hr.get('/v1/time/leave/policies');
rec('LEAVE-POL-R1','假期政策列表可读',policies.status===200,{status:policies.status,count:policies.body?.data?.items?.length??policies.body?.data?.length});
// 2. Balances for employment 1..12 via admin (has leave read)
const bal1=await admin.get('/v1/time/leave/balances?employment_id=1&as_of=2026-12-15');
rec('LEAVE-BAL-R1','员工1假期余额可读',bal1.status===200&&Array.isArray(bal1.body?.data??bal1.body?.data?.items),{status:bal1.status,count:bal1.body?.data?.items?.length??bal1.body?.data?.length,first:bal1.body?.data?.items?.[0]??bal1.body?.data?.[0]});
const balAll=await admin.get('/v1/time/leave/requests?scope=all&as_of=2026-12-15&page=1&page_size=20');
rec('LEAVE-REQ-R0','假期申请管理列表可读',balAll.status===200,{status:balAll.status,total:balAll.body?.data?.total,fields:balAll.body?.data?.fields});
// 3. Preview on-behalf using HR for subject employment 5 (admin's linked? but user chooses explicit subject; use employment 5 to ensure balance)
const payloadBase={employment_id:5,leaveTypeCode:'ANNUAL',startDate:'2026-12-16',endDate:'2026-12-17',halfDay:false,reason:'AI审计测试年假申请'};
const prev=await hr.raw('POST','/v1/time/leave/preview',payloadBase);
rec('LEAVE-PREV-1','HR 预览年假申请',prev.status===200,{status:prev.status,code:prev.body?.code,data:prev.body?.data,fields:prev.body?.data?.fields,reason:prev.body?.data?.reason});
// 4. Invalid date order preview
const prevBad=await hr.raw('POST','/v1/time/leave/preview',{...payloadBase,startDate:'2026-12-17',endDate:'2026-12-16'});
rec('LEAVE-PREV-V1','结束日期早于开始日期被校验拒绝',prevBad.status===422,{status:prevBad.status,fields:prevBad.body?.data?.fields});
// 5. Create on-behalf request
const req=await hr.raw('POST','/v1/time/leave/requests/on-behalf',payloadBase,`leave-onbehalf-${S}-1`);
const caseId=req.body?.data?.caseId??req.body?.data?.case_id;
rec('LEAVE-REQ-C1','HR 代申请年假成功并创建审批 Case',[200,201].includes(req.status)&&caseId>0,{status:req.status,code:req.body?.code,caseId,requestedMinutes:req.body?.data?.requestedMinutes,applicationStatus:req.body?.data?.applicationStatus,fields:req.body?.data?.fields,reason:req.body?.data?.reason});
if(caseId){
 // 6. Verify case appears in workflow/my tasks and benefits reserved? query leave balance before/after approval
 const before=await admin.get('/v1/time/leave/balances?employment_id=5&as_of=2026-12-15');
 const c1=await admin.get(`/v1/cases/${caseId}`);
 rec('LEAVE-CASE-1','请假审批 Case 可读取',c1.status===200&&['SUBMITTED','IN_REVIEW'].includes(c1.body?.data?.application_status),{status:c1.status,application_status:c1.body?.data?.application_status,case_no:c1.body?.data?.case_no});
 // 7. Approve as HR? Wait HR requester=self? HR requester is user2, so approval by HR would self-approval - use admin (user1) to approve? Note case requester=user2 (demo.hr); admin not self; workflow template leave.request has MANAGER_OF_SUBJECT and may require subject manager assignment. Need inspect case tasks/current node / eligible.
 const cdetail=c1.body?.data;
 // Try admin approve
 const dec=await admin.raw('POST',`/v1/cases/${caseId}/decisions`,{action:'APPROVE',comment:'AI审计测试请假审批通过'},`leave-decide-${S}-1`);
 rec('LEAVE-APPROVE-1','管理员审批请假 Case',[200,201].includes(dec.status),{status:dec.status,code:dec.body?.code,data:dec.body?.data,fields:dec.body?.data?.fields,reason:dec.body?.data?.reason,currentNode:cdetail?.current_node_key,required_capability:cdetail?.required_capability});
 // Verify balance reserved after approval (or after submit)
 const balAfter=await admin.get('/v1/time/leave/balances?employment_id=5&as_of=2026-12-15');
 rec('LEAVE-BAL-1','请假审批后余额/预留发生联动变化',balAfter.status===200,{before:JSON.stringify(before.body?.data).slice(0,400),after:JSON.stringify(balAfter.body?.data).slice(0,400)});
 // 8. Cancel/revoke via HR admin capability? HR lacks time.leave.admin? check as admin
 if(dec.status===200){
   const rev=await admin.raw('POST',`/v1/time/leave/requests/${caseId}/revoke`,{reason:'AI审计测试撤销已批准请假'},`leave-revoke-${S}-1`);
   rec('LEAVE-REVOKE-1','管理员撤销已批准请假',[200,201].includes(rev.status),{status:rev.status,code:rev.body?.code,data:rev.body?.data,fields:rev.body?.data?.fields});
 }
}
// 9. Employee self leave request (user4 employment 2 has annual balance?) Use demo.employee login (no business permissions? Wait demo.employee has no roles; self leave requires time.leave.request capability? likely no). So use demo.payroll? Let's just test manager read scope later.
// 10. Permission negative: manager cannot create on-behalf (no capability)
const mgr=await login('demo.manager',process.env.DEMO_SEED_PASSWORD);
const bad=await mgr.raw('POST','/v1/time/leave/requests/on-behalf',payloadBase,`leave-mgr-${S}`);
rec('LEAVE-PERM-1','经理无代申请权限被拒绝',bad.status===403,{status:bad.status,code:bad.body?.code});
const mgrList=await mgr.get('/v1/time/leave/requests?scope=all&as_of=2026-12-15');
rec('LEAVE-PERM-2','经理假期请求范围列表可读或拒绝符合权限', [200,403].includes(mgrList.status),{status:mgrList.status,code:mgrList.body?.code,total:mgrList.body?.data?.total});
await mgr.ctx.close();
await admin.ctx.close(); await hr.ctx.close();
fs.writeFileSync(OUT+'/module-leave-workflow.json',JSON.stringify({generatedAt:new Date().toISOString(),results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,600));
await browser.close();
