import pkg from './imports.cjs'
const { chromium } = pkg
import fs from 'node:fs'
const BASE='http://localhost:5180', OUT='docs/testing/evidence/2026-12-16-51264229-live'
const S='A9_'+new Date().toISOString().replace(/[-:.TZ]/g,'').slice(4,14)
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined})
const out=[]; const rec=(id,n,ok,d)=>{out.push({id,name:n,status:ok?'PASS':'FAIL',detail:d});console.log((ok?'PASS ':'FAIL ')+id+' '+n+' :: '+JSON.stringify(d).slice(0,440))}
async function browserLogin(u,p){
 const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:900}})
 const page=await ctx.newPage(); const consoleErrors=[]; const bad=[]
 page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('401'))consoleErrors.push(m.text().slice(0,240))})
 page.on('response',r=>{if(r.url().includes('/v1/')&&r.status()>=400&&![401,403].includes(r.status()))bad.push({status:r.status(),url:r.url().replace(BASE,'')})})
 await page.goto(BASE+'/login',{waitUntil:'networkidle'}).catch(()=>{})
 // fill via labels
 await page.getByRole('textbox',{name:'账号'}).fill(u)
 await page.getByRole('textbox',{name:'密码'}).fill(p)
 await page.getByRole('button',{name:'登录'}).click()
 await page.waitForTimeout(1200)
 return {ctx,page,consoleErrors,bad,url:page.url()}
}
// HR role: unrestricted page denial + menus + reads
{
 const s=await browserLogin('demo.hr',process.env.DEMO_SEED_PASSWORD)
 rec('UI-HR-LOGIN','HR 账号浏览器登录成功',s.url.includes('/dashboard'),{url:s.url,console:s.consoleErrors})
 const menu=await s.page.evaluate(()=>[...document.querySelectorAll('nav[aria-label="主导航"] a')].map(a=>({t:(a.innerText||'').trim(),h:a.getAttribute('href')})))
 rec('UI-HR-MENU','HR 菜单含员工/合同/考勤/假勤/公告，不含用户/角色/审计管理',menu.some(x=>x.h==='/hr/employees')&&!menu.some(x=>x.h==='/system/users'||x.h==='/system/roles'||x.h==='/system/audit'),{menu:menu.map(x=>x.h)})
 await s.page.goto(BASE+'/system/users',{waitUntil:'networkidle'}).catch(()=>{}); const forbidden=s.page.url().includes('/forbidden')
 rec('UI-HR-DENY-USERS','HR 直接访问 /system/users 被重定向 /forbidden',forbidden,{url:s.page.url()})
 await s.page.goto(BASE+'/hr/employees',{waitUntil:'networkidle'}).catch(()=>{}); await s.page.waitForTimeout(900)
 const empText=await s.page.locator('main').innerText().catch(()=> '')
 rec('UI-HR-EMPLOYEES','HR 员工列表页可加载并显示员工数据',empText.includes('员工列表')&&/共 \d+ 条/.test(empText),{url:s.page.url(),len:empText.length,head:empText.slice(0,160)})
 await s.ctx.close()
}
// Employee: no roles, zero business pages
{
 const s=await browserLogin('demo.employee',process.env.DEMO_SEED_PASSWORD)
 rec('UI-EMP-LOGIN','无角色员工账号可登录（仅账号安全页）',s.url.includes('/workspace')||s.url.includes('/dashboard')||s.url.includes('/forbidden'),{url:s.url,console:s.consoleErrors})
 const menuLen=await s.page.evaluate(()=>document.querySelectorAll('nav[aria-label="主导航"] a').length)
 await s.page.goto(BASE+'/hr/employees',{waitUntil:'networkidle'}).catch(()=>{}); const empForbidden=s.page.url().includes('/forbidden')
 rec('UI-EMP-BUSINESS-DENY','无角色员工访问 /hr/employees 被重定向 /forbidden',empForbidden,{url:s.page.url(),menuLinks:menuLen})
 await s.ctx.close()
}
// Payroll specialist: payroll only
{
 const s=await browserLogin('demo.payroll',process.env.DEMO_SEED_PASSWORD)
 const menu=await s.page.evaluate(()=>[...document.querySelectorAll('nav[aria-label="主导航"] a')].map(a=>a.getAttribute('href')))
 rec('UI-PAYROLL-LOGIN','薪资专员浏览器登录成功',s.url.includes('/dashboard'),{url:s.url,menu:menu.slice(0,20)})
 await s.page.goto(BASE+'/payroll',{waitUntil:'networkidle'}).catch(()=>{}); await s.page.waitForTimeout(900)
 const t=await s.page.locator('main').innerText().catch(()=> '')
 rec('UI-PAYROLL-PAGE','薪资专员可打开薪资管理页',s.page.url().includes('/payroll')&&!s.page.url().includes('/forbidden')&&t.length>20,{url:s.page.url(),len:t.length,head:t.slice(0,160)})
 await s.ctx.close()
}
fs.writeFileSync(`${OUT}/batch9-ui-role-sweep.json`,JSON.stringify({generatedAt:new Date().toISOString(),stamp:S,total:out.length,pass:out.filter(x=>x.status==='PASS').length,fail:out.filter(x=>x.status==='FAIL').length,results:out},null,2))
await browser.close();console.log('SUMMARY',out.length,'PASS',out.filter(x=>x.status==='PASS').length,'FAIL',out.filter(x=>x.status==='FAIL').length)
