// Runs @playwright/mcp via stdio. No browser state file, raw traces, unfiltered responses or screenshots.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process'),rl=require('node:readline')
const root=path.resolve(__dirname,'../../../..'), base='http://localhost:5180',dir=__dirname
const accounts={A:'admin',H:'hr',E:'employee',M:'manager',P:'payroll',Q:'payroll.approver',R:'payroll.publisher'}
const cli='D:/Develop/playwright-mcp/node_modules/@playwright/mcp/cli.js'
const chrome='D:/Develop/playwright-browsers/chromium_headless_shell-1254/chrome-headless-shell-win64/chrome-headless-shell.exe'
const log=(f,data)=>fs.appendFileSync(path.join(dir,f+'.jsonl'),JSON.stringify(data)+'\n')
async function connect(){
 const p=spawn(process.execPath,[cli,'--isolated','--headless','--no-webmcp','--codegen','none','--snapshot-mode','none','--caps','devtools','--executable-path',chrome,'--viewport-size','1440x960','--allowed-origins',base,'--timeout-action','4500','--timeout-navigation','18000'],{cwd:root,stdio:['pipe','pipe','ignore']})
 const active=new Map();let id=0
 rl.createInterface({input:p.stdout}).on('line',line=>{let msg;try{msg=JSON.parse(line)}catch{return}const entry=active.get(msg.id);if(entry){active.delete(msg.id);entry(msg)}})
 const send=(m)=>p.stdin.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n')
 function rpc(method,params){return new Promise((yes,no)=>{const key=++id;const t=setTimeout(()=>{active.delete(key);no(Error('timeout:'+method))},90000);active.set(key,r=>{clearTimeout(t);if(r.error)return no(Error('MCP '+r.error.code));yes(r.result)});send({id:key,method,params})})}
 const init=await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'R25',version:'1.0'}});send({method:'notifications/initialized'})
 const tools=(await rpc('tools/list',{})).tools;const list=tools.map(t=>t.name);if(!fs.existsSync(path.join(dir,'mcp-tools.json')))fs.writeFileSync(path.join(dir,'mcp-tools.json'),JSON.stringify({server:init.serverInfo,tools:tools.map(t=>({name:t.name,inputSchema:t.inputSchema}))},null,1)+'\n')
 const runTool=list.find(t=>t.startsWith('browser_run_code'));if(!runTool)throw Error('no runner')
 const call=async(name,args)=>{const result=await rpc('tools/call',{name,arguments:args});const str=result.content.filter(c=>c.type==='text').map(i=>i.text).join('\n');if(result.isError)throw Error('MCP '+name+' '+(str.match(/(TimeoutError|ReferenceError|TypeError|SyntaxError|Error: [A-Za-z.]+ is not [a-z ]+|net::\w+)/)?.[0]||'call error'));return str}
 const run=async(fn,args={})=>{const str=await call(runTool,{code:`async page=>{const f=(${fn.toString()});return await f(page,${JSON.stringify(args)})}`});const body=str.split('### Result\n')[1]?.split('\n###')[0].trim();try{return JSON.parse(body)}catch{throw Error('MCP result format '+(str.match(/^### [^\n]+/gm)||[]).join(','))}}
 return {p,call,run,runTool,close:async()=>{try{await call('browser_close',{})}finally{p.stdin.end()}}}
}
async function exercise(page,{input,fnName}){
 const network=[],errors=[],jobs=[],responses=[];const t=Date.now(),at=new Date().toISOString();const clean=s=>String(s).replace(/demo\.[\w.]+/ig,'[actor]').replace(/\b\S+@\S+\b/g,'[masked]').replace(/\d{10,}/g,'[n]');
 const before=new URL(page.url()).pathname;const start=new Map();const onReq=req=>start.set(req,Date.now());
 const onRes=resp=>{let u=new URL(resp.url());if(!u.pathname.startsWith('/v1/'))return;const req=resp.request(),v={url:u.pathname,method:req.method(),http:resp.status(),query:{},ms:Date.now()-(start.get(req)??t)};for(const [k,x] of u.searchParams)v.query[k]=/^(as_of|status|page|page_size|per_page|limit|offset|state|include_archived|sort|order|active|org_unit_id|from|to|start_date|end_date|date|year|month|period|type|tab|scope)$/.test(k)&&/^[a-z0-9_:.\-]+$/i.test(x)?x:/^AI_TEST_[\w-]+$/.test(x)?x:`[len:${x.length}]`;
 if(req.method()!=='GET'){v.body='[redacted]';try{v.fields=Object.keys(req.postDataJSON()||{}).filter(k=>!/password|secret|token|cookie/i.test(k))}catch{}}
 network.push(v);jobs.push((async()=>{const j=await resp.json().catch(()=>null),d=j?.data;v.code=j?.code;v.requestId=j?.request_id;v.ms=req.timing().responseEnd>0?Math.round(req.timing().responseEnd):v.ms;v.arrays={};if(Array.isArray(d))v.array=d.length;else if(d&&typeof d==='object'){for(const [k,value]of Object.entries(d)){if(Array.isArray(value)&&/^[a-z_]+$/.test(k))v.arrays[k]=value.length;else if(typeof value==='number'&&/^(total|page|page_size|count|per_page|last_page|unread_count)$/.test(k))v[k]=value}}responses.push({d,j,v,req})})())}
 const err=e=>errors.push({kind:'runtime',text:clean(e.name),stack:clean(String(e.stack).split('\n').slice(1,7).join('\n')).slice(0,720)});
 const con=m=>{if(!['error','warning'].includes(m.type()))return;errors.push({kind:m.type(),text:/^(Failed to load resource|\[Vue warn\]|\[ElementPlus)/.test(m.text())?clean(m.text().split('\n')[0]).slice(0,158):'[other]',file:new URL(m.location().url||page.url()).pathname,line:m.location().lineNumber})};
 const fail=r=>{if(r.url().includes('/v1/'))network.push({url:new URL(r.url()).pathname,method:r.method(),failure:r.failure()?.errorText})}
 page.on('request',onReq);page.on('response',onRes);page.on('console',con);page.on('pageerror',err);page.on('requestfailed',fail)
 const idle=async()=>{await page.waitForLoadState('networkidle',{timeout:13500});await Promise.all(jobs);await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))))};const root='http://localhost:5180';let observed
 try{ observed=await action(page,input,{root,idle,responses,network,errors,jobs});await Promise.all(jobs) }
 catch(e){observed={problem:e.name,point:String(e.stack).split('\n').filter(l=>l.includes(' at action')).map(l=>l.match(/:\d+:\d+/)?.[0]),hint:String(e.message).match(/^(?:[\w.]+: )?(?:Timeout \d+ms exceeded|[a-zA-Z.]+ is not (?:defined|a function)|Cannot read properties of (?:undefined|null)|strict mode violation|net::[A-Z_]+)/)?.[0]||'check selector or precondition'}}
 finally{page.off('request',onReq);page.off('response',onRes);page.off('console',con);page.off('pageerror',err);page.off('requestfailed',fail)}
 return {at,before,after:new URL(page.url()).pathname,elapsed:Date.now()-t,network,errors,observed}
}
async function login(page,{name,credential},ctx){
 if(page.url()!==ctx.root+'/login')throw Error('wrong page');const u=page.locator('#login-username');await u.waitFor();await u.fill(name);await page.locator('#login-password').fill(credential);
 const promise=page.waitForResponse(r=>r.url().endsWith('/v1/auth/login'));await page.locator('.login-form__submit').click();let res=await promise;
 if(!res.ok())return {loginHttp:res.status()};await page.waitForURL(url=>url.pathname!=='/login',{timeout:11500});await page.locator('button.account').waitFor();await ctx.idle();const pr=ctx.responses.find(t=>t.v.url==='/v1/me/permissions')?.d;const me=ctx.responses.find(t=>t.v.url==='/v1/me'&&t.v.http===200)?.d;return {pages:pr?.accessible_pages?.map(p=>p.page_code),caps:pr?.action_codes,roles:pr?.roles?.map(r=>typeof r==='string'?r:r.code),ui:pr?.ui_business_permissions?.map(p=>[p.permission_key,p.operations]),actions:pr?.page_actions,version:page.context().browser().version(),tz:await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),principalMatch:me?.username===name,privileged:!!me?.is_privileged,title:await page.title(),account:await page.locator('.account__name').innerText()===name,projection:Object.keys(pr||{}),nav:await page.locator('a.nav-link').evaluateAll(a=>a.map(i=>i.getAttribute('href'))),groups:await page.locator('button.nav-link--group').count()}
}
async function logout(page,_,ctx){await page.locator('button.account').click();await page.getByRole('menuitem',{name:'退出登录'}).click();await page.locator('.el-message-box').getByRole('button',{name:'退出',exact:true}).click();await page.locator('#login-username').waitFor({timeout:9000});await ctx.idle();return {empty:(await page.locator('#login-password').inputValue())==='',shell:await page.locator('button.account').count()}}
async function session(role,task,tag='live'){
 const ver=await (await fetch(base+'/v1/meta')).json();if(ver.data.environment!=='local'||ver.data.commit!==require('./before.json').head||!accounts[role])throw Error('wrong environment')
 const cred=process.env.HRMS_DEMO_PASSWORD||fs.readFileSync(path.join(root,'deploy/compose/.env'),'utf8').match(/^DEMO_SEED_PASSWORD=(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g,'');if(!cred)throw Error('missing configured demo seed')
 const client=await connect();let entered=false
 const exec=async (id,p,expected,fn,input,verify)=>{
  let row={role,id,page:p,at:new Date().toISOString(),expected,tool:client.runTool};try{const body=exercise.toString().replace('observed=await action(',()=>`observed=await (${fn.toString()})(`);const r=await client.run(body,{input});Object.assign(row,r);row.status=(!r.observed?.problem&&verify(r))?'PASS':'UNVERIFIED'}catch(e){row.observed={problem:/^(MCP|timeout:)/.test(e.message)?e.message:'assertion exception'};row.status='UNVERIFIED'}
  const s=JSON.stringify(row);if(s.includes(cred)||/demo\.|[\w.-]+@[\w-]+\.|bearer |"(?:token|secret|password|cookie|session_id|email|authorization)"\s*:/i.test(s))throw Error('unsafe log rejected')
  log(tag,row);console.log(id,row.status,row.after,row.network?.map(n=>`${n.http||'-'}:${n.url}`).join(','),row.observed?.problem||'');return row
 }
 try{
  await client.call('browser_navigate',{url:base+'/login'});const a=await exec('AUTH-'+role,'login','独立账号登录后返回本身份、权限投影和工作区',login,{name:'demo.'+accounts[role],credential:cred},r=>r.observed.account&&r.observed.principalMatch&&r.network.some(x=>x.url==='/v1/me/permissions'&&x.code==='OK')&&r.network.some(x=>x.url==='/v1/auth/login'&&x.http===200));entered=a.after&&a.after!=='/login';if(a.status!=='PASS'){console.log(JSON.stringify(a.observed));return}
  await task({client,exec,role,auth:a})
 }finally{if(entered)await exec('LOGOUT-'+role,'account','确认退出，本会话关闭、登录页为空且不再有壳',logout,{},r=>r.after==='/login'&&r.observed.empty&&!r.observed.shell&&r.network.some(v=>v.url==='/v1/auth/logout'&&v.http===200));await client.close()}
}
module.exports={connect,session,log,base,dir,root}
if(require.main===module)session('A',async({auth})=>console.log(auth.observed)).catch(e=>{console.log(e.message);process.exitCode=1})
