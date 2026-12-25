// Support evidence only. No raw logs, no credentials, no browser state.
const fs=require('node:fs'), {spawnSync}=require('node:child_process'), path=require('node:path')
const root=path.resolve(__dirname,'../../../..');process.chdir(root)
const run=(name,cmd,args,dir,env={})=>{
 const start=new Date(), result=spawnSync(cmd,args,{cwd:dir,encoding:'utf8',maxBuffer:128*1024*1024,env:{...process.env,...env,NO_COLOR:'1'}})
 let out={name,start,end:new Date(),exit:result.status,signal:result.signal,error:result.error?.code}; const text=result.stdout||''
 if(name==='phpunit'){
  out.events=[...text.matchAll(/^Test (Passed|Failed|Skipped|Errored|Marked Incomplete|Considered Risky) \((Tests\\[\w\\]+::\w+)/gm)].map(([,event,id],index)=>({i:index+1,event,id}))
  out.counts=Object.fromEntries(Object.entries(Object.groupBy(out.events,x=>x.event)).map(([k,v])=>[k,v.length]))
  out.lines=text.split('\n').length
 }else if(name==='vitest'){
  try{const res=JSON.parse(text);out.counts={total:res.numTotalTests,passed:res.numPassedTests,failed:res.numFailedTests,skipped:res.numPendingTests};out.suites=res.testResults.map(r=>({file:path.relative(root,r.name).replaceAll('\\','/'),status:r.status,n:r.assertionResults.length,fail:r.assertionResults.filter(x=>x.status==='failed').map(x=>r.assertionResults.indexOf(x)+1)}))}catch{out.json='unavailable'}
 }else out.summary=text.split(/\r?\n/).filter(s=>s.length<200&&!/password|secret|cookie|token|@|bearer/i.test(s)&&/\b(?:passed|OK|warning|errors?|paths|operations|entries|validated|pages|failed|warnings|routes|clean|covered)\b/i.test(s)).slice(-4)
 fs.writeFileSync(path.join(__dirname,'gate-'+name+'.json'),JSON.stringify(out,null,1)+'\n');console.log(name,out.exit,out.counts,out.summary,out.error)
}
const php=path.resolve('.tools/php/php.exe'), env={APP_ENV:'testing',DB_CONNECTION:'sqlite',DB_DATABASE:':memory:',DB_URL:'',MAIL_MAILER:'array',QUEUE_CONNECTION:'sync',BROADCAST_CONNECTION:'null',SESSION_DRIVER:'array',CACHE_STORE:'array',LOG_CHANNEL:'null'}
if(fs.existsSync('backend/bootstrap/cache/config.php'))throw Error('Do not run against cached config')
if(process.argv[2]==='php')run('phpunit',php,['-d','memory_limit=1G','vendor/bin/phpunit','--configuration','phpunit.xml','--debug','--no-logging','--do-not-cache-result'],'backend',env)
else if(process.argv[2]==='vue')run('vitest',process.execPath,['node_modules/vitest/vitest.mjs','run','--reporter=json','--maxWorkers=2'],'frontend')
else{
 for(const name of ['capability:audit','arch:test'])run(name.replace(':','-'),php,['artisan',name,'--no-ansi'],'backend',env)
 for(const f of ['deploy/scripts/openapi-lint','scripts/audit_route_coverage','scripts/audit_page_components','scripts/audit_page_model','scripts/audit_action_manifest','scripts/audit_ui_primitives','scripts/audit_ui_business_permission_manifest'])run(path.basename(f),process.execPath,[f+'.mjs'],root)
}
