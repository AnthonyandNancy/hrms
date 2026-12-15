import pkg from './imports.cjs'; const { chromium } = pkg;
const BASE='http://localhost:5180';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
for(const [u,p] of [['demo.hr',process.env.DEMO_SEED_PASSWORD],['demo.manager',process.env.DEMO_SEED_PASSWORD],['demo.payroll',process.env.DEMO_SEED_PASSWORD]]){
 const ctx=await browser.newContext({extraHTTPHeaders:{Accept:'application/json'}});
 const lr=await ctx.request.post(BASE+'/v1/auth/login',{data:{username:u,password:p}}); const lj=await lr.json();
 if(lr.status()!==200){console.log(u,'login',lr.status());await ctx.close();continue;}
 // check permission projection shape and archive action
 const pr=await ctx.request.get(BASE+'/v1/me/permissions',{headers:{Accept:'application/json'} }); const pj=await pr.json();
 const d=pj.data;
 const actions=d.page_actions?.['hr-employees']??d.page_actions?.['employee-detail']??[];
 const codes=d.action_codes??[];
 // only one request each to archive would mutate; instead check capability via /v1/me/permissions and do not archive again for hr (already archived); check HR restore permission later
 console.log(u,'pages',d.accessible_pages?.length,'action_codes',codes.length,'has people.employee.archive',codes.includes('people.employee.archive'),'has restore',codes.includes('people.employee.restore'),'has manage',codes.includes('people.employee.manage'),'hr-employees page_actions',JSON.stringify(actions));
 console.log(u,'ui',JSON.stringify((d.ui_business_permissions||[]).filter(x=>x.permission_key.startsWith('people.employee'))));
 // probe manager/payroll read on archived employee; they should not see it in normal list
 const el=await ctx.request.get(BASE+'/v1/employees?q=AI_EMP_AI_TEST_20261215&as_of=2026-12-15&include_archived=1',{headers:{Accept:'application/json'}}); const elj=await el.json().catch(()=>null);
 console.log(u,'archived search include=1 status',el.status(),'total',elj?.data?.total);
 await ctx.close();
}
await browser.close();
