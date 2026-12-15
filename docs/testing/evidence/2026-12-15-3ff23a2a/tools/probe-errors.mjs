import pkg from './imports.cjs'; const { chromium } = pkg;
const BASE='http://localhost:5180';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
await ctx.request.post(BASE+'/v1/auth/login',{data:{username:'demo.admin',password:process.env.ADMIN_PASSWORD}});
const urls=['/v1/payroll/management/payslips','/v1/payroll/management/payslips/export','/v1/leave/ledger/1','/v1/org-units/1/impact?as_of=2026-12-15','/v1/payroll/rules?as_of=2026-12-15','/v1/time/attendance/records?employment_id=1&month=2026-12','/v1/time/calendars?as_of=2026-12-15','/v1/time/leave/reports/summary?employment_id=1&as_of=2026-12-15','/v1/time/overtime/requests?employment_id=1','/v1/time/punches?employment_id=1&month=2026-12','/v1/training/records/export?employment_id=1&as_of=2026-12-15','/v1/travel/requests?employment_id=1','/v1/travel/reports/summary?employment_id=1','/v1/time/leave/ledger?employment_id=1&as_of=2026-12-15','/v1/positions?as_of=2026-12-15'];
for(const u of urls){const r=await ctx.request.get(BASE+u);let b=null;try{b=await r.json()}catch{};const s=JSON.stringify(b?.error??b?.code);console.log(r.status(),u,'code='+(b?.code??''),'err='+s.slice(0,320));}
await browser.close();
