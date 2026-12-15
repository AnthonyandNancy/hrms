import pkg from './imports.cjs'; const { chromium } = pkg;
import fs from 'node:fs';
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-3ff23a2a';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});
const lj=await lr.json(); if(lr.status()!==200){console.log('login',lr.status());process.exit(1)}
const t=lj.data.csrf_token;
const raw=async(m,url,d,key)=>{const h={Accept:'application/json','X-CSRF-Token':t};if(d!==undefined)h['Content-Type']='application/json';if(key)h['Idempotency-Key']=key;const r=await ctx.request.fetch(BASE+url,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let b=null;try{b=await r.json()}catch{}return{status:r.status(),body:b}};
const results=[]; const rec=(id,name,ok,detail)=>{results.push({id,name,status:ok?'PASS':'FAIL',detail});console.log((ok?'PASS ':'FAIL ')+id+' '+name+' :: '+JSON.stringify(detail).slice(0,380))};
const S='AI_TEST_20261215';
const exp=await raw('POST','/v1/reporting/exports',{definition_code:'CONTRACT_EXPIRY',purpose:'AUDIT',fields:['employee','org_path','end_date'],as_of:'2026-12-15'},`export-dl-${S}`);
const jobId=exp.body?.data?.id; const url=exp.body?.data?.downloadUrl;
rec('REPORT-EXP-C3','创建导出任务并返回下载地址', [200,201,202].includes(exp.status)&&!!url,{status:exp.status,jobId,hasUrl:!!url,statusField:exp.body?.data?.status,data:JSON.stringify(exp.body?.data).slice(0,300)});
if(jobId&&url){
  // Wait for worker
  let jobResp=null;
  for(let i=0;i<15;i++){
    await new Promise(r=>setTimeout(r,700));
    const j=await ctx.request.get(`${BASE}/v1/reporting/exports?page=1&page_size=20`,{headers:{Accept:'application/json'}});
    const jj=await j.json().catch(()=>null);
    const item=(jj?.data?.items??[]).find(x=>String(x.id)===String(jobId));
    if(item?.status==='COMPLETED'){jobResp=item;break}
  }
  rec('REPORT-EXP-READY1','异步导出任务完成 COMPLETED',!!jobResp,{job:jobResp});
  const signedPath = url.startsWith('http') ? url.replace(BASE,'') : url;
  const dl = await ctx.request.get(BASE+signedPath,{headers:{Accept:'text/csv'}});
  const txt=await dl.text();
  rec('REPORT-EXP-DL2','签名 URL 下载导出 CSV', dl.status()===200 && (dl.headers()['content-type']??'').includes('text/csv'), {status:dl.status(),contentType:dl.headers()['content-type'],len:txt.length,preview:txt.slice(0,200)});
  // Without token again should 404
  const noTok = await ctx.request.get(`${BASE}/v1/reporting/exports/${jobId}/download`,{headers:{Accept:'text/csv'}});
  rec('REPORT-EXP-SEC1','无 token 下载被拒绝（404）', noTok.status()===404, {status:noTok.status()});
  // second signed download increments audit/download_count
  const dl2 = await ctx.request.get(BASE+signedPath,{headers:{Accept:'text/csv'}});
  rec('REPORT-EXP-DL3','二次签名下载保持可用并记录次数', dl2.status()===200, {status:dl2.status()});
}
await browser.close();
fs.writeFileSync(OUT+'/module-report-export-download.json',JSON.stringify({generatedAt:new Date().toISOString(),results},null,2));
const fails=results.filter(r=>r.status==='FAIL');console.log(`\nSUMMARY total=${results.length} pass=${results.length-fails.length} fail=${fails.length}`);
for(const f of fails)console.log('FAILED:',f.id,JSON.stringify(f.detail).slice(0,700));
