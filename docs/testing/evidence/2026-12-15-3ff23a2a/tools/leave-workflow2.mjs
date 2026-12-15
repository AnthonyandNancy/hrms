import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const results=[]; const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,350))};
async function login(u,p){const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});const r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}});const j=await r.json();if(r.status()!==200)throw new Error(u+' login '+r.status());const t=j.data.csrf_token;return{ctx,raw:async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const rr=await ctx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}},get:async(url)=>{const rr=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}});let b=null;try{b=await rr.json()}catch{}return{status:rr.status(),body:b}}}}
const admin=await login('demo.admin',process.env.ADMIN_PASSWORD);
const hr=await login('demo.hr',process.env.DEMO_SEED_PASSWORD);
const S='AI_TEST_20261215';
const emp=1002;
const bal0=await admin.get(`/v1/time/leave/balances?employment_id=${emp}&as_of=2026-12-15`);
const b0=bal0.body?.data?.items?.[0]??bal0.body?.data?.[0];
rec('LEAVE-BAL-1','有账户员工年假余额可读且大于0',bal0.status===200&&b0&&(b0.balance??b0.balance_minutes??0)>0,{status:bal0.status,balance:b0?.balance,available:b0?.available,leaveTypeCode:b0?.leaveTypeCode??b0?.leave_type_code});
const payload={employment_id:emp,leaveTypeCode:'ANNUAL',startDate:'2026-12-16',endDate:'2026-12-17',halfDay:false,reason:'AI审计测试年假申请'};
const prev=await hr.raw('POST','/v1/time/leave/preview',payload);
rec('LEAVE-PREV-1','HR 预览有余额员工年假申请',prev.status===200&&(prev.body?.data?.availableBefore??0)>0,{status:prev.status,workingDays:prev.body?.data?.workingDays,requestedDays:prev.body?.data?.requestedDays,availableBefore:prev.body?.data?.availableBefore,availableAfter:prev.body?.data?.availableAfter,conflicts:prev.body?.data?.conflicts});
const req=await hr.raw('POST','/v1/time/leave/requests/on-behalf',payload,`leave-onbehalf-${S}-2`);
const caseId=req.body?.data?.caseId??req.body?.data?.case_id;
rec('LEAVE-REQ-C1','HR 代申请年假成功且创建审批 Case',[200,201].includes(req.status)&&caseId>0,{status:req.status,code:req.body?.code,caseId,requestedMinutes:req.body?.data?.requestedMinutes,applicationStatus:req.body?.data?.applicationStatus,fields:req.body?.data?.fields,reason:req.body?.data?.reason});
if(caseId){
 const c1=await admin.get(`/v1/cases/${caseId}`);
 rec('LEAVE-CASE-1','请假审批 Case 可读取且为待审批',c1.status===200&&['SUBMITTED','IN_REVIEW'].includes(c1.body?.data?.application_status),{status:c1.status,application_status:c1.body?.data?.application_status,case_no:c1.body?.data?.case_no,fields:c1.body?.data?.fields});
 const tasks=await admin.get('/v1/tasks/my');
 const has=Array.isArray(tasks.body?.data?.items)&&tasks.body.data.items.some(t=>(t.case_id??t.case?.id)===caseId);
 rec('LEAVE-TASK-1','请假审批任务出现在待办或以管理员按权限可办',tasks.status===200&&has,{status:tasks.status,total:tasks.body?.data?.total,caseId});
 // Approve as admin
 const dec=await admin.raw('POST',`/v1/cases/${caseId}/decisions`,{action:'APPROVE',comment:'AI审计测试请假审批通过'},`leave-decide-${S}-2`);
 rec('LEAVE-APPROVE-1','管理员审批请假 Case',[200,201].includes(dec.status),{status:dec.status,code:dec.body?.code,application_status:dec.body?.data?.application_status,effect_status:dec.body?.data?.effect_status,effects:dec.body?.data?.effects,fields:dec.body?.data?.fields,reason:dec.body?.data?.reason});
 const bal1=await admin.get(`/v1/time/leave/balances?employment_id=${emp}&as_of=2026-12-15`);
 const b1=bal1.body?.data?.items?.[0]??bal1.body?.data?.[0];
 rec('LEAVE-BAL-2','审批后余额/预留/消耗发生联动',bal1.status===200&&JSON.stringify(b1)!==JSON.stringify(b0),{before:{balance:b0?.balance,reserved:b0?.reserved,consumed:b0?.consumed},after:{balance:b1?.balance,reserved:b1?.reserved,consumed:b1?.consumed}});
 const ledger=await admin.get(`/v1/time/leave/ledger?employment_id=${emp}&leave_type=ANNUAL&as_of=2026-12-15`);
 rec('LEAVE-LEDGER-1','请假台账可读且含新流水',ledger.status===200&&(ledger.body?.data?.entries?.length??ledger.body?.data?.items?.length??0)>=1,{status:ledger.status,count:ledger.body?.data?.entries?.length??ledger.body?.data?.items?.length,summary:ledger.body?.data?.summary});
 const list=await admin.get(`/v1/time/leave/requests?scope=all&as_of=2026-12-15&employment_id=${emp}`);
 rec('LEAVE-LIST-1','请假管理列表包含新申请',list.status===200&&(list.body?.data?.items??[]).some(x=>x.case_id===caseId||x.caseId===caseId),{status:list.status,total:list.body?.data?.total,item:(list.body?.data?.items??[]).find(x=>x.case_id===caseId||x.caseId===caseId)});
 // Revoke as admin (time.leave.admin)
 const rev=await admin.raw('POST',`/v1/time/leave/requests/${caseId}/revoke`,{reason:'AI审计测试撤销已批准请假'},`leave-revoke-${S}-2`);
 rec('LEAVE-REVOKE-1','管理员撤销已批准请假',[200,201].includes(rev.status),{status:rev.status,code:rev.body?.code,data:rev.body?.data,fields:rev.body?.data?.fields,reason:rev.body?.data?.reason});
 const bal2=await admin.get(`/v1/time/leave/balances?employment_id=${emp}&as_of=2026-12-15`);
 const b2=bal2.body?.data?.items?.[0]??bal2.body?.data?.[0];
 rec('LEAVE-BAL-3','撤销后余额恢复',bal2.status===200&&(b2?.balance===b0?.balance||b2?.reserved===(b0?.reserved??0)),{before:{balance:b0?.balance,reserved:b0?.reserved},after:{balance:b2?.balance,reserved:b2?.reserved,reversed:b2?.reversed}});
}
// HR without admin capability tries revoke? use manager negative already done. Test admin leave admin capability present.
await admin.ctx.close(); await hr.ctx.close();
fs.writeFileSync(OUT+'/module-leave-workflow2.json',JSON.stringify({generatedAt:new Date().toISOString(),results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,700));
await browser.close();
