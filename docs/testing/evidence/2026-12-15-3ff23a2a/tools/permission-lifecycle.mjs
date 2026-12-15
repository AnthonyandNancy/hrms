import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const adminCtx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lj=await (await adminCtx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})).json();
const csrf=lj.data.csrf_token;
async function raw(method,url,data){const headers={Accept:'application/json','X-CSRF-Token':csrf};if(data!==undefined)headers['Content-Type']='application/json';const r=await adminCtx.request.fetch(BASE+url,{method,headers,data:data!==undefined?JSON.stringify(data):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}}
const get=async(u)=>{const r=await adminCtx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const results=[];const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,300))};
const S='AI_TEST_20261215';
const ul=await get(`/v1/users?q=ai_test_user_${S.toLowerCase()}`); const user=ul.body?.data?.items?.[0]; const uid=user?.id;
const rb=await get(`/v1/users/${uid}/role-bindings`);
const rj=rb.body?.data ?? {};
console.log('bindings payload', JSON.stringify(rj).slice(0,600));
const expectedVersion=rj.expected_version ?? rj.user_version ?? rj.row_version ?? user?.row_version ?? 1;
const catalogVersion=rj.catalog_version ?? (await get('/v1/me/permissions')).body?.data?.catalog_version ?? 1;
// Un-disable user first if disabled
let status=user?.status;
if(status!=='ACTIVE'){ const en=await raw('POST',`/v1/users/${uid}/enable`,{reason:'AI权限生命周期重测启用'}); status=en.body?.data?.status; }
const assign=await raw('PUT',`/v1/users/${uid}/role-bindings`,{expected_version:expectedVersion,catalog_version:catalogVersion,bindings:[{role_code:'AUDITOR',valid_from:'2026-12-15',valid_to:'2027-01-14'}],reason:'AI审计测试角色绑定'});
rec('IAM-RB-1','带版本为用户绑定 AUDITOR', [200,201].includes(assign.status),{status:assign.status,code:assign.body?.code,fields:assign.body?.data?.fields,data:assign.body?.data});
if([200,201].includes(assign.status)){
  const aData=assign.body?.data??{};
  const newExpected=aData.expected_version??aData.row_version??expectedVersion+1;
  // fresh login as user in new context (avoid throttle: only 1 login)
  const uctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
  const lu=await uctx.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
  let luj=await lu.json().catch(()=>null);
  if(lu.status()===429){ await new Promise(r=>setTimeout(r,61000)); const lu2=await uctx.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}}); luj=await lu2.json().catch(()=>null); }
  rec('IAM-RB-2','绑定角色后用户登录成功且页面投影非空',luj?.code==='OK',{code:luj?.code,status:lu.status(),mfa:luj?.data?.status});
  if(luj?.code==='OK'){
    const rp=await uctx.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'}});const p=await rp.json();
    rec('IAM-RB-3','绑定 AUDITOR 后权限投影包含页面',rp.status()===200&&(p?.data?.accessible_pages?.length??0)>0,{status:rp.status(),pages:p?.data?.accessible_pages?.map(x=>x.page_code),actions:p?.data?.action_codes?.length});
    // revoke through admin
    const rev=await raw('PUT',`/v1/users/${uid}/role-bindings`,{expected_version:newExpected,catalog_version:catalogVersion,bindings:[],reason:'AI审计测试撤销角色'});
    rec('IAM-RB-4','撤销用户角色绑定', [200,201].includes(rev.status),{status:rev.status,code:rev.body?.code,fields:rev.body?.data?.fields});
    // Same logged-in session must reflect revocation (next request)
    const rp2=await uctx.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'}}); const p2=await rp2.json().catch(()=>null);
    rec('IAM-RB-5','撤销权限后已有会话立即失效/投影归零',rp2.status()===200&&(p2?.data?.accessible_pages?.length??-1)===0,{status:rp2.status(),code:p2?.code,pages:p2?.data?.accessible_pages?.length});
    const remp=await uctx.request.get(BASE+'/v1/employees?as_of=2026-12-15',{headers:{Accept:'application/json'}});
    rec('IAM-RB-6','撤销权限后已有会话业务接口被拒绝',remp.status()===403||remp.status()===401,{status:remp.status()});
  }
  await uctx.close();
}
// disable and test failed login after throttle window
const dis=await raw('POST',`/v1/users/${uid}/disable`,{reason:'AI审计测试最终停用'});
await new Promise(r=>setTimeout(r,61000));
const dctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const dl=await dctx.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
rec('IAM-DIS-1','停用账号登录被拒绝',dis.status===200&&dl.status()===401,{dis:dis.status,login:dl.status()});
await dctx.close();
fs.writeFileSync(OUT+'/module-permission-lifecycle.json',JSON.stringify({generatedAt:new Date().toISOString(),uid,results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,500));
await browser.close();
