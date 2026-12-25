const {session,log}=require('./browser.cjs'),routes=require('./ui/routes.json'),matrix=require('./iam/matrix.json')
const model={A:'SUPER_ADMIN',H:'HR_ADMIN',M:'LINE_MANAGER',E:'EMPLOYEE',P:'PAYROLL_SPECIALIST',Q:'PAYROLL_APPROVER',R:'PAYROLL_APPROVER'}
const menu=routes.filter(p=>p.menu&&p.path&&!p.path.includes(':'))
async function expand(page){
 const groups=page.locator('button.nav-link--group');let result=[],unions=[]
 for(let i=0;i<await groups.count();i++){const b=groups.nth(i);if((await b.getAttribute('aria-expanded'))!=='true')await b.click();const links=await b.locator('..').locator('a.nav-link').evaluateAll(a=>a.map(l=>l.getAttribute('href')));unions.push(links);result.push(...links)}
 return {groups:unions,links:[...new Set(result)],duplicates:result.length-new Set(result).size}
}
async function visit(page,{url,kind,name},c){
 if(kind==='link'){
 const previous=await page.locator('main > *').first().elementHandle({timeout:4500});const changed=new URL(page.url()).pathname!==url
 const target=page.locator(`a.nav-link[href="${url}"]`);if(!await target.count()){
 const buttons=page.locator('button.nav-link--group');for(let i=0;i<await buttons.count();i++){let b=buttons.nth(i);if(await b.getAttribute('aria-expanded')!=='true')await b.click();if(await target.count())break}}
 if(!await target.count())return {missing:true};await target.first().click();
 if(changed)await previous.waitForElementState('hidden',{timeout:7500});await page.waitForFunction(()=>{const root=document.querySelector('main');return root?.innerText.trim().length>4&&!root.querySelector('.route-loading,.v25-rise-enter-active,.v25-rise-leave-active,.el-skeleton,.el-loading-mask')},{},{timeout:13000});await page.waitForLoadState('networkidle');await Promise.all(c.jobs)
 }else if(kind==='reload')await page.reload();else if(kind==='back')await page.goBack();else if(kind==='forward')await page.goForward();else await page.goto(c.root+url)
 await page.waitForLoadState('networkidle');await c.idle();const view=await page.evaluate(()=>{const root=document.querySelector('main')||document.body;const vis=q=>[...root.querySelectorAll(q)].filter(x=>x.getClientRects().length);return {title:document.title,content:root.innerText.trim().length,boundary:/界面错误边界|页面暂时无法渲染|应用启动失败|页面加载失败/.test(root.innerText),warnings:vis('.el-alert--error,.el-message--error,.error-state').length,overflow:document.documentElement.scrollWidth>innerWidth+2,loading:vis('.el-loading-mask,.el-skeleton').length,inputs:vis('input,textarea,select').length,buttons:vis('button,a').length,tables:vis('.el-table').length,rows:vis('.el-table__body tr').length,empty:vis('.el-empty,.el-table__empty-block').length,tabs:vis('[role=tab]').length,nav:document.querySelector('.nav-link[aria-current=page]')?.getAttribute('href'),labels:vis('button').map(x=>x.textContent.trim()).filter(x=>/^(新增|创建|查询|重置|导入|导出|批量|编辑|查看|删除|维护|配置|保存|刷新|新建|登录|重新|发起)[\u4e00-\u9fa5]{0,10}$/.test(x)).filter((v,i,a)=>i===a.indexOf(v)).slice(0,20)}})
 const all=c.responses.filter(t=>t.v.url!=='/v1/me/permissions'&&t.v.url!=='/v1/auth/csrf'&&t.v.url!=='/v1/me');view.data=all.map(t=>[t.v.url,t.v.code,Array.isArray(t.d)?t.d.length:t.d?.items?.length??t.d?.metrics?.length??null]);return view
}
 const ok=(r,p)=>r.after===p.path&&r.observed.title===p.title+' · HRMS'&&r.observed.content>4&&!r.observed.boundary&&!r.observed.loading&&!r.errors.some(t=>t.kind==='runtime')
async function task({exec,role,auth}){
 const prefix=role+'-',want=role==='E'?{menu:Object.fromEntries(menu.map(p=>[p.name,p.name==='account'?'REVIEW':'HIDDEN']))}:matrix[model[role]],expected=menu.filter(p=>want.menu[p.name]==='VISIBLE').map(p=>p.path).sort();const seen=await exec('MENU-'+role,'shell','逐个展开全部目录，唯一链接与角色可见菜单集合相符',expand,{},r=>!r.observed.duplicates&&JSON.stringify([...r.observed.links].sort())===JSON.stringify(expected));
 if(!seen.observed.links)return;
 for(const p of menu){let a=seen.observed.links.includes(p.path);log('menus',{id:`MENU-${prefix}${p.name}`,role,page:p.name,at:seen.at,expected:want.menu[p.name],observed:{visible:a,path:p.path},status:want.menu[p.name]!=='REVIEW'&&a===expected.includes(p.path)?'PASS':'UNVERIFIED',evidence:seen.id})}
 console.log(role,auth.observed.roles,'missing',expected.filter(s=>!seen.observed.links.includes(s)),'extra',seen.observed.links.filter(x=>!expected.includes(x)))
 for(const p of menu.filter(p=>seen.observed.links.includes(p.path))){const key=prefix+p.name.toUpperCase();await exec('LINK-'+key,p.name,'实际侧栏点击→'+p.path+'，标题 '+p.title+'、主区域非空、无边界态和未结束加载',visit,{url:p.path,kind:'link'},r=>ok(r,p))}
 const more=role==='A'?routes.filter(p=>p.kind==='base'&&p.name!=='login'||p.name==='system-permissions'||p.name==='system-page-ui-permissions').map(p=>p.name==='system-page-ui-permissions'?{...p,path:'/system/pages/hr-employees/permissions',title:'页面业务权限'}:p):[]
 if(role==='A'&&!process.env.LINK_ONLY)for(const p of [...menu.filter(p=>seen.observed.links.includes(p.path)),...more]){
 const key=prefix+p.name.toUpperCase();for(const kind of ['direct','reload']){const r=await exec(kind.toUpperCase()+'-'+key,p.name,'直达/刷新 '+p.path+' → '+p.title+'；身份回读和页面投影、非空主区域，无错误边界',visit,{url:p.path,kind},r=>ok(r,p)&&r.network.some(n=>n.url==='/v1/me/permissions'&&n.code==='OK'));if(r.after!==p.path)break}}
}
;(async()=>{for(const role of process.argv.slice(2))await session(role,task,process.env.LINK_ONLY?'settled':'nav')})().catch(e=>{console.log(e.message);process.exitCode=1})
