import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lj=await (await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}})).json();
const csrf=lj.data.csrf_token;
async function raw(method,url,data,key){const headers={Accept:'application/json','X-CSRF-Token':csrf};if(data!==undefined)headers['Content-Type']='application/json';if(key)headers['Idempotency-Key']=key;const r=await ctx.request.fetch(BASE+url,{method,headers,data:data!==undefined?JSON.stringify(data):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}}
const get=async(u)=>{const r=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const results=[]; const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,350))};
const S='AI_TEST_20261215';
// 1. Department update with idempotency key
const deptId=108;
const du=await raw('PATCH',`/v1/departments/${deptId}`,{name:`AI测试部门_已编辑_${S}`},`dept-update-${S}-1`);
rec('ORG-DEPT-U2R','带幂等键部门名称编辑成功',du.status===200&&du.body?.data?.org_unit?.name===`AI测试部门_已编辑_${S}`,{status:du.status,body:du.body?.data?.org_unit??du.body?.data});
const dq=await get(`/v1/departments?q=${encodeURIComponent('已编辑_'+S)}`);
rec('ORG-DEPT-Q3R','编辑后按新名称可检索',dq.status===200&&dq.body?.data?.items?.some(i=>i.id===deptId),{status:dq.status,total:dq.body?.data?.total});
// 2. Position update with idempotency key
const posId=1;
const pu=await raw('PATCH',`/v1/positions/${posId}`,{title:`AI测试岗位_已编辑_${S}`,status:'DISABLED',headcount_limit:3},`pos-update-${S}-1`);
rec('ORG-POS-U2R','带幂等键岗位编辑成功', [200,201].includes(pu.status)&&JSON.stringify(pu.body).includes(`AI测试岗位_已编辑_${S}`),{status:pu.status,code:pu.body?.code,data:pu.body?.data});
const pq=await get(`/v1/positions?status=DISABLED&as_of=2026-12-15&page_size=100`);
rec('ORG-POS-Q3R','岗位状态筛选 DISABLED 包含已停用岗位',pq.status===200&&pq.body?.data?.items?.some(i=>i.id===posId),{status:pq.status,total:pq.body?.data?.total});
const pr=await raw('PATCH',`/v1/positions/${posId}`,{status:'ACTIVE'},`pos-update-${S}-2`);
rec('ORG-POS-U3R','岗位重新启用 ACTIVE', [200,201].includes(pr.status),{status:pr.status,code:pr.body?.code,fields:pr.body?.data?.fields});
// 3. User lifecycle - use existing ai_test_user created by previous run
const userList=await get(`/v1/users?q=ai_test_user_${S.toLowerCase()}`);
rec('IAM-USER-Q1','已创建合成用户可按用户名检索',userList.status===200&&(userList.body?.data?.items?.length??0)>=1,{status:userList.status,total:userList.body?.data?.total,item:userList.body?.data?.items?.[0]});
const existing=userList.body?.data?.items?.[0]; const uid=existing?.id;
if(uid){
  const uu=await raw('PATCH',`/v1/users/${uid}`,{display_name:'AI测试用户_已编辑'});
  rec('IAM-USER-U2','用户显示名称编辑成功',uu.status===200&&JSON.stringify(uu.body).includes('AI测试用户_已编辑'),{status:uu.status,code:uu.body?.code,fields:uu.body?.data?.fields,data:uu.body?.data});
  // duplicate username using valid payload (no is_privileged)
  const dup=await raw('POST','/v1/users',{username:`AI_TEST_USER_${S}`,display_name:'重复',email:`dup_${S.toLowerCase()}@example.test`,password:'REDACTED_TEST_PASSWORD'},`user-dup2-${S}`);
  rec('IAM-USER-U1R','重复用户名创建被拒绝',dup.status===409||dup.status===422,{status:dup.status,code:dup.body?.code,fields:dup.body?.data?.fields,reason:dup.body?.data?.reason});
  const dis=await raw('POST',`/v1/users/${uid}/disable`,{reason:'AI测试停用验证'});
  rec('IAM-USER-S1','用户停用成功',dis.status===200,{status:dis.status,code:dis.body?.code,data:dis.body?.data,fields:dis.body?.data?.fields});
  const ul2=await get(`/v1/users?q=ai_test_user_${S.toLowerCase()}`);
  const row=ul2.body?.data?.items?.find(x=>x.id===uid);
  rec('IAM-USER-S2','停用后列表状态为 DISABLED',ul2.status===200&&row?.status==='DISABLED',{status:ul2.status,rowStatus:row?.status});
  const en=await raw('POST',`/v1/users/${uid}/enable`);
  rec('IAM-USER-S3','用户重新启用成功',en.status===200,{status:en.status,code:en.body?.code,fields:en.body?.data?.fields});
  const rp=await raw('POST',`/v1/users/${uid}/reset-password`,{new_password:'REDACTED_TEST_PASSWORDB',new_password_confirmation:'REDACTED_TEST_PASSWORDB'});
  rec('IAM-USER-P1','重置用户密码成功',rp.status===200,{status:rp.status,code:rp.body?.code,fields:rp.body?.data?.fields,reason:rp.body?.data?.reason});
  // login with new password (different context)
  const ctx2=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
  const l2=await ctx2.request.post(BASE+'/v1/auth/login',{data:{username:`AI_TEST_USER_${S}`,password:'REDACTED_TEST_PASSWORDB'}});
  const l2j=await l2.json().catch(()=>null);
  rec('IAM-USER-L1','重置密码后新密码登录成功',l2.status()===200&&l2j?.code==='OK',{status:l2.status(),code:l2j?.code,mfa:l2j?.data?.status});
  if(l2.status()===200){
    const rme=await ctx2.request.get(BASE+'/v1/me',{headers:{Accept:'application/json'}}); const me=await rme.json();
    const remp=await ctx2.request.get(BASE+'/v1/employees?as_of=2026-12-15',{headers:{Accept:'application/json'}});
    rec('IAM-USER-L2','无角色新用户 SELF 可读写但无业务权限',rme.status()===200&&remp.status()===403,{me:rme.status(),employees:remp.status(),roles:me?.data?.roles});
    const rp2=await ctx2.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'}}); const p2=await rp2.json().catch(()=>null);
    rec('IAM-USER-L3','无角色新用户页面投影为空',rp2.status()===200&&(p2?.data?.accessible_pages?.length??-1)===0,{status:rp2.status(),pages:p2?.data?.accessible_pages?.length});
  }
  await ctx2.close();
}
fs.writeFileSync(OUT+'/module-org-iam-retest.json',JSON.stringify({generatedAt:new Date().toISOString(),results},null,2));
const fails=results.filter(r=>r.status==='FAIL'); console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails) console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,500));
await browser.close();
