import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
import path from 'node:path'
const BASE='http://localhost:5180'
const OUT='docs/testing/evidence/2026-12-16-51264229-live'
const routes=JSON.parse(fs.readFileSync(path.join(OUT,'routes.json'),'utf8'))
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}})
const out={generatedAt:new Date().toISOString(),checks:[]}
const v1=routes.filter(r=>r.uri==='v1'||r.uri.startsWith('v1/'))
const publicAllow=new Set(['v1/health','v1/health/live','v1/health/ready','v1/meta'])
const getV1=v1.filter(r=>String(r.method).startsWith('GET'))
const writeV1=v1.filter(r=>!String(r.method).startsWith('GET')&&!['v1/auth/login','v1/auth/mfa/challenge'].includes(r.uri))
const rows=[]
for(const r of getV1){
  let uri=r.uri
  const param=uri.includes('{')
  let url='/'+uri.replace(/\{[^}]+\}/g,'1')
  const resp=await ctx.request.get(BASE+url,{headers:{Accept:'application/json'}})
  const status=resp.status(); let b=null; try{b=await resp.json()}catch{}
  rows.push({uri:r.uri,param,status,code:b?.code??null})
}
const v1Leaks=rows.filter(x=>x.status>=200&&x.status<300&&!publicAllow.has(x.uri))
const non2xx=rows.filter(x=>!(x.status===401||(publicAllow.has(x.uri)&&x.status===200)))
const writeRows=[]
for(const r of writeV1){
  let url='/'+r.uri.replace(/\{[^}]+\}/g,'1')
  const method=String(r.method).split('|')[0]
  const resp=await ctx.request.fetch(BASE+url,{method,headers:{Accept:'application/json','Content-Type':'application/json'},data:'{}'})
  const status=resp.status(); let b=null; try{b=await resp.json()}catch{}
  writeRows.push({uri:r.uri,method,status,code:b?.code??null})
}
const writeLeaks=writeRows.filter(x=>x.status>=200&&x.status<300)
const writeWeird=writeRows.filter(x=>![401,404,405,419,422].includes(x.status))
out.checks.push({id:'ANON-V1-GET',ok:v1Leaks.length===0&&rows.length===getV1.length,total:getV1.length,publicAllow:[...publicAllow],leaks:v1Leaks.length,non401NonPublic:rows.filter(x=>x.status!==401&&!publicAllow.has(x.uri)&&x.status!==404).slice(0,30),byStatus:Object.entries(rows.reduce((a,x)=>{a[x.status]=(a[x.status]||0)+1;return a},{})),sample:rows.slice(0,10)})
out.checks.push({id:'ANON-V1-WRITE',ok:writeLeaks.length===0,total:writeRows.length,leaks:writeLeaks.length,byStatus:Object.entries(writeRows.reduce((a,x)=>{a[x.status]=(a[x.status]||0)+1;return a},{})),weird:writeWeird.slice(0,20)})
fs.writeFileSync(path.join(OUT,'batch1b-anon-v1.json'),JSON.stringify(out,null,2))
console.log(JSON.stringify(out.checks.map(c=>({id:c.id,ok:c.ok,total:c.total,leaks:c.leaks,byStatus:c.byStatus})),null,2))
await ctx.close(); await browser.close()
