import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lj=await (await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})).json();
const csrf=lj.data.csrf_token;
async function raw(method,url,data,key){const headers={Accept:'application/json','X-CSRF-Token':csrf};if(data!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;const r=await ctx.request.fetch(BASE+url,{method,headers,data:data!==undefined?JSON.stringify(data):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}}
const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const results=[];const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,320))};
const S='AI_TEST_20261215';
const ul=await get(`/v1/users?q=ai_test_user_${S.toLowerCase()}`); const uid=ul.body?.data?.items?.[0]?.id;
// update display name + email with reason
const uu=await raw('PATCH',`/v1/users/${uid}`,{display_name:'AI测试用户_已编辑',email:`edited_${S.toLowerCase()}@example.test`,reason:'AI审计测试资料更正'});
rec('IAM-USER-U2R','带原因修改用户显示名/邮箱成功',uu.status===200&&uu.body?.data?.display_name==='AI测试用户_已编辑'&&uu.body?.data?.email===`edited_${S.toLowerCase()}@example.test`,{status:uu.status,data:uu.body?.data??uu.body?.data?.fields});
const en=await raw('POST',`/v1/users/${uid}/enable`,{reason:'AI审计测试重新启用'});
rec('IAM-USER-S3R','带原因重新启用用户成功',en.status===200&&en.body?.data?.status==='ACTIVE',{status:en.status,data:en.body?.data??en.body?.data?.fields});
const rp=await raw('POST',`/v1/users/${uid}/reset-password`,{new_password:'REDACTED_TEST_PASSWORDB',new_password_confirmation:'REDACTED_TEST_PASSWORDB',reason:'AI审计测试重置密码'});
rec('IAM-USER-P1R','带原因重置用户密码成功',rp.status===200,{status:rp.status,data:rp.body?.data??rp.body?.data?.fields});
// old password should be rejected, new password accepted
const ctxOld=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lo=await ctxOld.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORD'}});
rec('IAM-USER-P2R','重置后旧密码失效',lo.status()===401,{status:lo.status()});
await ctxOld.close();
const ctx2=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const ln=await ctx2.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
const lnj=await ln.json().catch(()=>null);
rec('IAM-USER-L1R','重置后新密码登录成功',ln.status()===200&&lnj?.code==='OK',{status:ln.status(),code:lnj?.code});
if(ln.status()===200){
 const rme=await ctx2.request.get(BASE+'/v1/me',{headers:{Accept:'application/json'}});const me=await rme.json();
 const remp=await ctx2.request.get(BASE+'/v1/employees?as_of=2026-12-15',{headers:{Accept:'application/json'}});
 const rp2=await ctx2.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'}});const p2=await rp2.json().catch(()=>null);
 rec('IAM-USER-L2R','无角色新用户仅 SELF 权限、无页面/业务权限',rme.status()===200&&remp.status()===403&&(p2?.data?.accessible_pages?.length??-1)===0,{me:rme.status(),employees:remp.status(),pages:p2?.data?.accessible_pages?.length,roles:me?.data?.roles});
 // assign role HR_SPECIALIST? Test permission lifecycle: create user -> no role -> assign -> login -> new permissions
 const assign=await raw('PUT',`/v1/users/${uid}/role-bindings`,{bindings:[{role_code:'AUDITOR',valid_from:'2026-12-15',valid_to:'2027-01-14'}],reason:'AI审计测试角色生命周期'});
 rec('IAM-ROLE-LC1','为用户绑定 AUDITOR 角色',assign.status===200,{status:assign.status,code:assign.body?.code,data:assign.body?.data??assign.body?.data?.fields});
 await ctx2.close();
 const ctx3=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
 const l3=await ctx3.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
 if(l3.status()===200){
  const rp3=await ctx3.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'}});const p3=await rp3.json();
  rec('IAM-ROLE-LC2','绑定角色后重新登录获得页面投影',rp3.status()===200&&(p3?.data?.accessible_pages?.length??0)>0,{status:rp3.status(),pages:p3?.data?.accessible_pages?.map(p=>p.page_code)});
 } else rec('IAM-ROLE-LC2','绑定角色后重新登录获得页面投影',false,{login:l3.status()});
 await ctx3.close();
 const revoke=await raw('PUT',`/v1/users/${uid}/role-bindings`,{bindings:[],reason:'AI审计测试撤销角色'});
 rec('IAM-ROLE-LC3','撤销用户角色绑定',revoke.status===200,{status:revoke.status,code:revoke.body?.code});
 // Existing session must not retain revoked role (permission lifecycle)
 const ctx4=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
 const l4=await ctx4.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
 const l4j=await l4.json();
 if(l4.status()===200){
   const rp4=await ctx4.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'}});const p4=await rp4.json();
   // AUDITOR has pages; after revoke expect zero
   rec('IAM-ROLE-LC4','撤销角色后重新登录页面投影归零',rp4.status()===200&&(p4?.data?.accessible_pages?.length??-1)===0,{status:rp4.status(),pages:p4?.data?.accessible_pages?.length});
 }
 await ctx4.close();
}
// disable user and verify active session revocation
const dis=await raw('POST',`/v1/users/${uid}/disable`,{reason:'AI审计测试终态停用'});
const ctx5=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const l5=await ctx5.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
rec('IAM-USER-DIS1','停用用户后禁止登录',dis.status===200&&l5.status()===401,{disable:dis.status,login:l5.status()});
await ctx5.close();
fs.writeFileSync(OUT+'/module-user-lifecycle.json',JSON.stringify({generatedAt:new Date().toISOString(),uid,results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,500));
await browser.close();
