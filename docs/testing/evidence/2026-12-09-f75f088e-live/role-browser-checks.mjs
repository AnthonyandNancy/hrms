// Audit evidence reproduction only. Synthetic local Docker deployment; do not enable tracing or storage-state logging.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium } = createRequire(resolve('frontend/package.json'))('@playwright/test');
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) process.env.PLAYWRIGHT_BROWSERS_PATH = 'D:/Develop/playwright-browsers';
const execute = async page => {
  let credential;
  try {
    const cp = await import('node:child_process');
    credential=cp.execFileSync('docker',['exec','factoryhr-php-app-1','sh','-c','if [ "$APP_ENV" = local ]; then printf "%s" "$DEMO_SEED_PASSWORD"; fi'],{stdio:['ignore','pipe','ignore'],timeout:5000,encoding:'utf8'});
  } catch { return {blockedAt:'protected_demo_configuration',noCredentialPrinted:true}; }
  if(typeof credential!=='string'||credential.length<12) return {blockedAt:'synthetic_credential_unavailable',noCredentialPrinted:true};
  const origin='http://localhost:5180'; const browser=page; const results=[];
  if(!browser) return {blockedAt:'independent_browser_contexts_unavailable'};
  const specs=[{actor:'demo.hr',business:true,role:'HR_ADMIN',deny:'/system/roles'},{actor:'demo.manager',business:true,role:'LINE_MANAGER',deny:'/system/roles'},{actor:'demo.employee',business:false,role:null,deny:'/hr/employees'}];
  for(const spec of specs){
    const o={actor:spec.actor,errors:[],networkErrors:[]};results.push(o);let stage='new_context',ctx,p,successfulLogin=false;
    try{
      ctx=await browser.newContext({timezoneId:'Asia/Singapore'});
      p=await ctx.newPage();
      const apiPath=r=>new URL(r.url()).pathname;
      const waiter=(path,verb='GET',timeout=10000)=>p.waitForResponse(r=>apiPath(r)===path&&r.request().method()===verb,{timeout});
      const summary=async rr=>{const j=await rr.json().catch(()=>({}));return {http:rr.status(),code:j.code??j.error?.code??null,requestId:j.request_id??rr.headers()['x-request-id']??null,elapsedMs:Math.round(rr.request().timing().responseEnd)};};
      let permissions=null;
      p.on('pageerror',e=>o.errors.push(e.name));
      p.on('response',rr=>{const path=apiPath(rr);if(path.startsWith('/v1/')&&rr.status()>=400){o.networkErrors.push({path:path.replace(/\/\d+(?=\/|$)/g,'/{id}'),http:rr.status()});}});
      stage='navigate_login';await p.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:12000});await p.locator('#login-username').waitFor({timeout:5000});
      stage='fill_login';await p.locator('#login-username').fill(spec.actor,{timeout:5000});await p.locator('#login-password').fill(credential,{timeout:5000});
      stage='submit_login';
      const pendingPerm=waiter('/v1/me/permissions').catch(()=>null);
      const [login]=await Promise.all([waiter('/v1/auth/login','POST'),p.getByRole('button',{name:'登录',exact:true}).click({timeout:5000})]);
      o.login=await summary(login); if(!login.ok()){o.blockedAt='login_rejected';continue;}
      successfulLogin=true;stage='permission_projection';const perm=await pendingPerm;
      if(!perm){o.blockedAt=new URL(p.url()).searchParams.has('mfa')?'explicit_mfa_required':'no_permissions_response';continue;}
      const j=(await perm.json()).data??{};const active=j.accessible_pages??[];
      const appPaths=['/hr/employees','/hr/positions','/system/roles','/system/users','/account','/payroll','/notices'];
      const codes=Array.isArray(j.action_codes)?j.action_codes:[];
      const menuTargets=new Set();
      const projectMenus=(node)=>{if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(projectMenus);return;}for (const k of ['path','to','route','href']) if(typeof node[k]==='string'&&appPaths.includes(node[k]))menuTargets.add(node[k]); for (const k of ['children','items','nodes']) if(node[k])projectMenus(node[k]);};
      projectMenus(j.menus??[]);
      permissions={...await summary(perm),roles:j.roles??[],wildcard:j.wildcard===true,activeCount:active.length,access:Object.fromEntries(appPaths.map(path=>{const v=active.find(x=>x.path===path);return [path,v?{state:v.state,menuVisible:v.menu_visible??null}:null];})),menuTargets:[...menuTargets],actions:Object.fromEntries(['people.employee.read','people.employee.manage','people.employee.archive','people.employee.restore','people.employee.export','lifecycle.onboarding.manage','iam.role.read','iam.user.read','iam.session.manage','org.position.manage'].map(k=>[k,codes.includes(k)])),employeeGrantKinds:[...new Set((j.grants??[]).filter(g=>g.capability_code==='people.employee.read').map(g=>[g.anchor_type,g.field_profile].join(':')))]};
      o.permissions=permissions;
      stage='initial_shell';const nav=p.getByRole('navigation',{name:'主导航',exact:true});await nav.waitFor({timeout:8000});o.landing=new URL(p.url()).pathname;
      o.navigation={employeeGroup:await nav.getByRole('button',{name:'员工档案',exact:true}).isVisible(),systemGroup:await nav.getByRole('button',{name:'系统管理',exact:true}).isVisible()};
      stage='normal_employee_read';
      if(spec.business) {
        const grp=nav.getByRole('button',{name:'员工档案',exact:true});
        if(await grp.isVisible()&&await grp.getAttribute('aria-expanded')==='false') await grp.click({timeout:4000});
        const emp=nav.getByRole('link',{name:'员工列表',exact:true});
        o.navigation.employeeLink=await emp.isVisible();
        const [rr]=await Promise.all([waiter('/v1/employees'),o.landing!=='/hr/employees'&&o.navigation.employeeLink?emp.click({timeout:4000}):p.goto(origin+'/hr/employees',{waitUntil:'domcontentloaded',timeout:10000})]);
        const d=(await rr.json()).data??{};const rows=d.items??[];
        if(rr.ok()&&rows.length)await p.waitForFunction(n=>document.querySelectorAll('[data-testid="employee-table"] tbody tr.employee-row').length===n,rows.length,{timeout:5500});
        else if(rr.ok())await p.getByRole('heading',{name:'暂无员工',exact:true}).waitFor({timeout:5000});
        else await p.getByTestId('employee-forbidden').waitFor({timeout:5000}).catch(()=>null);
        o.employeeList={...await summary(rr),total:d.total??null,items:rows.length,shown:await p.locator('[data-testid="employee-table"] tbody tr.employee-row').count(),businessDate:new URL(rr.url()).searchParams.get('as_of'),buttons:{create:await p.getByTestId('employee-create').isVisible(),import:await p.getByTestId('employee-import').isVisible(),export:await p.getByTestId('employee-export').isVisible(),archive:await p.getByRole('button',{name:'归档',exact:true}).count()}};
        if(rr.ok()&&rows.length){
          stage='allowed_detail';const rowLink=p.locator('[data-testid="employee-table"] tbody tr.employee-row').first().getByRole('link',{name:'查看',exact:true});
          const href=await rowLink.getAttribute('href',{timeout:3500});
          const [detail]=await Promise.all([waiter('/v1/employees/'+href.split('/').at(-1)),rowLink.click({timeout:4000})]);
          const dd=(await detail.json()).data??{};
          o.employeeDetail={...await summary(detail),sameAsVisibleRow:dd.employment_id===rows[0].employment_id,pathnameMatches:new URL(p.url()).pathname===href,fieldPresence:{personEmail:typeof dd.person?.email==='string'&&dd.person.email!=='',baseSalary:Object.hasOwn(dd,'base_salary_cents'),identityNumber:dd.person!=null&&Object.hasOwn(dd.person,'national_id'),rowContactField:Object.hasOwn(rows[0],'email')||Object.hasOwn(rows[0],'mobile')}};
        }
      }
      stage='normal_denied_page';const deniedCount={count:0};const countDenied=r=>{const u=new URL(r.url());if(u.pathname===(spec.business?'/v1/roles':'/v1/employees'))deniedCount.count++;};
      p.on('request',countDenied);
      try {await p.goto(origin+spec.deny,{waitUntil:'domcontentloaded',timeout:11000});
         await p.waitForURL(u=>u.pathname==='/forbidden',{timeout:5500}).catch(()=>null);
         const u=new URL(p.url());o.deniedPage={intended:spec.deny,path:u.pathname,from:u.searchParams.get('from'),reason:u.searchParams.get('reason'),protectedPageApiCount:deniedCount.count};
      } finally{p.off('request',countDenied);}
      stage='account_page';
      const mePromise=waiter('/v1/me').catch(()=>null);
      await p.goto(origin+'/account',{waitUntil:'domcontentloaded',timeout:11000});
      await p.getByTestId('account-profile-facts').waitFor({timeout:7500});
      const mr=await mePromise;const m=mr?(await mr.json()).data??{}:{};
      o.account={path:new URL(p.url()).pathname,profileShown:await p.getByTestId('account-profile-facts').isVisible(),passwordControl:await p.getByTestId('open-change-password').isEnabled(),expectedActor:mr?.ok()&&m.username===spec.actor,expectedRole:spec.role===null?Array.isArray(m.roles)&&m.roles.length===0:Array.isArray(m.roles)&&m.roles.includes(spec.role),linkedEmployment:m.employment_id!=null};
      stage='logout';await p.getByRole('button',{name:'打开账户菜单',exact:true}).click({timeout:5000});
      await p.getByText('退出登录',{exact:true}).filter({visible:true}).click({timeout:4500});
      const [logout]=await Promise.all([waiter('/v1/auth/logout','POST'),p.getByRole('button',{name:'退出',exact:true}).click({timeout:5000})]);
      await p.waitForURL(u=>u.pathname==='/login',{timeout:5500});
      o.logout={...await summary(logout),redirect:new URL(p.url()).pathname};
      stage='verify_anonymous_after_logout';const protectedPath=spec.business?'/hr/employees':'/account';const [after]=await Promise.all([waiter('/v1/me'),p.goto(origin+protectedPath,{waitUntil:'domcontentloaded',timeout:11000})]);
      await p.waitForURL(u=>u.pathname==='/login',{timeout:5000});o.afterLogout={...await summary(after),redirect:new URL(p.url()).pathname,returnPath:new URL(p.url()).searchParams.get('redirect')};
    } catch(e) {o.toolStage=stage;o.toolErrorType=e.name;}
    finally{
      if(successfulLogin&&p&&!o.logout){
        try{
          await p.goto(origin+'/account',{waitUntil:'domcontentloaded',timeout:6000});
          await p.getByRole('button',{name:'打开账户菜单',exact:true}).click({timeout:3000});
          await p.getByText('退出登录',{exact:true}).filter({visible:true}).click({timeout:3000});
          const [r]=await Promise.all([p.waitForResponse(r=>new URL(r.url()).pathname==='/v1/auth/logout'&&r.request().method()==='POST',{timeout:5000}),p.getByRole('button',{name:'退出',exact:true}).click({timeout:3500})]);o.fallbackLogout={http:r.status(),requestId:r.headers()['x-request-id']??null};
        }catch(e){o.fallbackLogout={error:e.name};}
      }
      if(ctx){await ctx.close();o.contextClosed=true;}
    }
  }
  return {source:'Local Playwright Chromium, same live deployment, normal form/navigation, fresh per-role contexts; no storage state or trace',results};
};
try {
 const browser = await chromium.launch({headless:true});
 try {const result=await execute(browser);process.stdout.write(JSON.stringify(result,null,2)+'\n');if(result.blockedAt)process.exitCode=2;}
 finally {await browser.close();}
} catch(e) {process.stdout.write(JSON.stringify({blockedAt:'local_browser_launch',errorType:e.name})+'\n');process.exitCode=2;}
