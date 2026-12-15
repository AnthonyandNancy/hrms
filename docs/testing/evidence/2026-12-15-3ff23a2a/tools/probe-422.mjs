import pkg from './imports.cjs'; const { chromium } = pkg;
const BASE='http://localhost:5180';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});
const urls=['/v1/leave/ledger/1','/v1/org-units/1/impact','/v1/payroll/rules','/v1/time/attendance/records?employment_id=1','/v1/time/calendars','/v1/time/leave/reports/summary','/v1/time/punches?employment_id=1','/v1/training/records/export','/v1/travel/reports/summary','/v1/travel/requests','/v1/time/leave/ledger?employment_id=1'];
for(const u of urls){const r=await ctx.request.get(BASE+u);const b=await r.json().catch(()=>null);console.log('\n'+r.status(),u);console.log(JSON.stringify(b).slice(0,700));}
await browser.close();
