import pkg from './imports.cjs'
const { chromium } = pkg
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-15-13b11149-live', S='20261215LIVE7'
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const out=[]; const rec=(id,n,ok,d)=>{out.push({id,name:n,status:ok?'PASS':'FAIL',detail:d});console.log((ok?'PASS ':'FAIL ')+id+' '+n+' :: '+JSON.stringify(d).slice(0,440))}
const sql=q=>{try{return execFileSync('docker',['exec','factoryhr-mysql-1','sh','-c','MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot factoryhr -N -B -e "$1"','--',q],{encoding:'utf8'}).trim()}catch{return 'ERR'}}
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'},locale:'zh-CN',timezoneId:'Asia/Shanghai'})
let r=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});let j=await r.json();const csrf=j.data.csrf_token
const raw=async(m,u,d,k)=>{const h={Accept:'application/json','X-CSRF-Token':csrf};if(d!==undefined)h['Content-Type']='application/json';if(k)h['Idempotency-Key']=k;const x=await ctx.request.fetch(BASE+u,{method:m,headers:h,data:d!==undefined?JSON.stringify(d):undefined});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body}}
const multipart=async(u,mp,k)=>{const h={Accept:'application/json','X-CSRF-Token':csrf,'Idempotency-Key':k};const x=await ctx.request.post(BASE+u,{headers:h,multipart:mp});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body}}
const get=async u=>{const x=await ctx.request.get(BASE+u,{headers:{Accept:'application/json'}});let body=null;try{body=await x.json()}catch{}return{status:x.status(),body}}
const text=async(u,accept='*/*')=>{const x=await ctx.request.get(BASE+u,{headers:{Accept:accept}});return{status:x.status(),text:await x.text().catch(()=>''),ct:x.headers()['content-type']||''}}
// 1. all-valid positions import -> READY -> commit -> SUCCEEDED
const csv='\ufeff岗位编码,岗位名称,部门编码,职级,编制上限,生效日期,失效日期\n'+`AI_IMP4_${S},AI导入岗位4,ORG-PLATFORM,,2,2026-12-15,\n`
const up=await multipart('/v1/imports/jobs',{type:'positions',mode:'create',file:{name:`AI_IMP4_${S}.csv`,mimeType:'text/csv',buffer:Buffer.from(csv)}},`imp4-up-${S}`); const jid=up.body?.data?.id
rec('IMP4-UPLOAD','上传全有效岗位 CSV 201',up.status===201&&jid>0,{status:up.status,id:jid})
if(jid){
 const v=await raw('POST',`/v1/imports/jobs/${jid}/validate`,{},`imp4-val-${S}`); const vd=v.body?.data??{}; const ph=vd.preview_hash??vd.previewHash
 rec('IMP4-VAL','校验全有效：status=READY valid=1 invalid=0',v.status===200&&vd.valid_rows===1&&vd.invalid_rows===0&&vd.status==='READY',{status:v.status,jobStatus:vd.status,valid:vd.valid_rows,invalid:vd.invalid_rows,total:vd.total_rows,ph:!!ph})
 const c=await raw('POST',`/v1/imports/jobs/${jid}/commit`,{preview_hash:ph},`imp4-commit-${S}`); const cd=c.body?.data??{}
 rec('IMP4-COMMIT','提交导入：job SUCCEEDED committed_rows=1',c.status===200&&cd.status==='SUCCEEDED'&&cd.committed_rows===1,{status:c.status,jobStatus:cd.status,committed:cd.committed_rows,failed:cd.failed_rows,rows:(cd.rows??[]).map(x=>({n:x.source_row,st:x.validation_status,result:x.result_status??x.status})),db:sql(`SELECT CONCAT(code,':',title,':',org_unit_id,':',headcount_limit) FROM positions WHERE code='AI_IMP4_${S}';`),reason:cd.reason})
 const errs=await get(`/v1/imports/jobs/${jid}/errors`); rec('IMP4-ERRORS','成功导入任务错误列表为空',errs.status===200&&(errs.body?.data?.items??[]).length===0,{status:errs.status,total:errs.body?.data?.total})
}
// 2. document multipart upload to document-files route
const doc=await multipart('/v1/employments/1014/document-files',{category:'OTHER',retention_class:'STANDARD',file:{name:`AI_DOC_${S}.txt`,mimeType:'text/plain',buffer:Buffer.from(`AI全量测试附件内容_${S}\n`)}},`doc4-up-${S}`); const did=doc.body?.data?.id
rec('DOC4-UPLOAD','POST /document-files 上传员工附件 201',doc.status===201&&did>0,{status:doc.status,code:doc.body?.code,id:did,data:JSON.stringify(doc.body?.data??{}).slice(0,220),fields:doc.body?.data?.fields})
if(did){
 const list=await get('/v1/employments/1014/document-files?page=1&page_size=20'); rec('DOC4-LIST','附件列表包含新文档',list.status===200&&JSON.stringify(list.body?.data??{}).includes(String(did)),{status:list.status,data:JSON.stringify(list.body?.data??{}).slice(0,220)})
 const c=await text(`/v1/documents/${did}/content`,'*/*'); rec('DOC4-CONTENT','附件内容与上传原文一致',c.status===200&&c.text.includes(`AI全量测试附件内容_${S}`),{status:c.status,ct:c.ct,len:c.text.length})
 const sg=await get(`/v1/documents/${did}/signed-download`); rec('DOC4-SIGNED','签名下载端点返回可解释结果',[200,201].includes(sg.status),{status:sg.status,code:sg.body?.code,data:JSON.stringify(sg.body?.data??{}).slice(0,260)})
 const dl=await get(`/v1/documents/${did}/download`); rec('DOC4-DOWNLOAD','下载信息端点返回受控元数据',dl.status===200,{status:dl.status,data:JSON.stringify(dl.body?.data??{}).slice(0,200)})
 // employee role must be denied
 const empCtx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}}); await empCtx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.employee',password:process.env.DEMO_SEED_PASSWORD}}); const ec=await empCtx.request.get(BASE+`/v1/documents/${did}/content`); rec('DOC4-PERM','无业务角色员工读取附件被 403 拒绝',ec.status()===403,{status:ec.status()}); await empCtx.close()
 const del=await raw('DELETE',`/v1/documents/${did}`,{reason:'AI全量测试清理附件'},`doc4-del-${S}`); rec('DOC4-DELETE','删除附件成功且 DB 有记录',[200,204].includes(del.status),{status:del.status,code:del.body?.code,dbDocuments:sql(`SELECT COUNT(*) FROM documents WHERE id=${Number(did)};`),dbFiles:sql(`SELECT COUNT(*) FROM file_objects WHERE id=(SELECT file_object_id FROM documents WHERE id=${Number(did)});`)})
}
fs.writeFileSync(`${OUT}/batch13-valid-import-doc.json`,JSON.stringify({generatedAt:new Date().toISOString(),results:out},null,2))
await ctx.close(); await browser.close()
console.log(`SUMMARY total=${out.length} pass=${out.filter(x=>x.status==='PASS').length} fail=${out.filter(x=>x.status==='FAIL').length}`)
