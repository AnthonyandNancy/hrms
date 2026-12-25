// Node >=24, existing root dependency yaml. Audit only: no PHP execution, DB, network or command invocation.
// From repository root: node docs/testing/evidence/R25/api/inventory.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { parseDocument, LineCounter } from 'yaml';
import { createHash } from 'node:crypto';
const out = import.meta.dirname, root = path.resolve(out,'../../../../..');
const read = f => fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const unique = a => [...new Set(a)].sort();
const group = (a,k) => Object.groupBy(a,k);
const tally = (a,k) => Object.fromEntries(Object.entries(group(a,k)).map(([key,v])=>[key,v.length]));
const line = (s,i) => s.slice(0,i).split('\n').length;
const strings = s => [...s.matchAll(/['"]([\w.-]+)['"]/g)].map(m=>m[1]);
const nth = (prefix,n) => 'R25-'+prefix+'-'+String(n).padStart(5,'0');
const add = (list,prefix,row) => {const item={id:nth(prefix,list.length+1),...row};list.push(item);return item};
const files=[], classes=new Map(), methods=new Map(), bindings=[], jobs=[], schedules=[], commands=[], asyncSites=[], modelMap=[], tables=new Map(), migrations=[], declarations=[], rawDDL=[];
const routes=[], pages=[], links=[], permissions=[], fragment=[], diffs=[], unlinked=[], contract=[], warnings=[];
function walk(dir){return fs.readdirSync(path.join(root,dir),{withFileTypes:true}).flatMap(e=>{
  const f=dir+'/'+e.name;
  if(e.isDirectory())return ['.git','vendor','node_modules','storage','cache','build','.ai','.agents','.claude'].includes(e.name)?[]:walk(f);
  return e.isFile() && (/\.(php|js|ts|css|vue|mjs|sql|yaml)$/.test(f)||f==='backend/artisan'||dir==='docs/generated'&&f.endsWith('.json'))?[f]:[];
}).sort()}
const inputs=[...walk('backend'),...walk('docs/openapi'),...walk('docs/generated')];
const digest=createHash('sha256');
const text=new Map();
for(const file of inputs){
  const s=read(file); text.set(file,s);digest.update(file+'\0'+s+'\0');
  add(files,'SRC',{file,lines:s.split('\n').length,area:file.split('/').slice(0,2).join('/')});
}
const js=n=>JSON.parse(text.get(`docs/generated/${n}.json`));
const strip=s=>s.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,v=>v.startsWith('/')?v.replace(/[^\n]/g,' '):v);
function close(s,start){let depth=0;for(let i=start;i<s.length;i++){
  if(s[i]==='"'||s[i]==="'"){let quote=s[i];while(++i<s.length&&s[i]!==quote)if(s[i]==='\\')i++;continue}
  if(s[i]==='{')depth++;if(s[i]==='}'&&--depth===0)return i;
}throw Error('Unbalanced block at line '+line(s,start))}
function functions(s){return [...s.matchAll(/^\s*(?:(?:abstract|final|static|public|protected|private)\s+)*function\s+(\w+)\s*\([^;{}]*?\)\s*(?::\s*[^;{}]+)?\s*([;{])/gm)].map(m=>{
  const start=m.index+m[0].indexOf('function'), open=m.index+m[0].length-1,end=m[2]===';'?open:close(s,open);
  return {name:m[1],visibility:m[0].match(/\b(public|private|protected)\b/)?.[1]??'public',line:line(s,start),endLine:line(s,end),start,open,end,signature:s.slice(start,open),body:s.slice(open+1,end)};
})}
const imports=s=>Object.fromEntries([...s.matchAll(/^use ([\w\\]+)(?: as (\w+))?;/gm)].map(m=>[m[2]||m[1].split('\\').at(-1),m[1]]));
const fq=(c,n)=>n==='self'||n==='static'?c.name:n.startsWith('\\')?n.slice(1):c.imports[n]||c.ns+'\\'+n;
const types=(s,c)=>Object.fromEntries([...s.matchAll(/([\\\w]+)\s+\$(\w+)/g)].map(m=>[m[2],fq(c,m[1])]));
const source=inputs.filter(f=>/^backend\/(?:app|backend\/app|routes|bootstrap)\/.*\.php$/.test(f));
const table=t=>{if(!tables.has(t))tables.set(t,{id:nth('TBL',tables.size+1),table:t,owners:[],models:[],createAt:[],dropAt:[]});return tables.get(t)};
const scanner='backend/app/Shared/Architecture/ModuleBoundaryScanner.php';
for(const m of text.get(scanner).matchAll(/^        '(\w+)' => \[([^\]]*)\],/gm))for(const t of strings(m[2]))table(t).owners.push({module:m[1],at:scanner+':'+line(text.get(scanner),m.index)});
for(const file of source){
  const s=strip(text.get(file));const ns=s.match(/^namespace ([\w\\]+);/m)?.[1];
  const def=s.match(/^(?:(?:abstract|readonly|final) )*(class|interface|trait|enum) (\w+)\b([^\{]*)\{/m);
  if(!def||!ns)continue;
  const name=ns+'\\'+def[2], module=name.split('\\')[1]==='Modules'?name.split('\\')[2]:name.split('\\')[1];
  const c={name,ns,module,file,imports:imports(s),s,kind:def[1],line:line(s,def.index)};
  if(classes.has(name)){
    warnings.push('duplicate FQCN '+name+' '+file);
    const sig=s.match(/\$signature\s*=\s*['"]([\w:-]+)/);
    if(/extends Command\b/.test(def[3])&&sig)add(commands,'CMD',{command:sig[1],class:name,file,line:line(s,sig.index),handle:null,registration:'OUTSIDE_APP_TREE_DUPLICATE_FQCN'});
    continue;
  }
  classes.set(name,c);
  const fns=functions(s);
  for(const fn of fns){
    const nested=fns.find(n=>n.start<fn.start&&n.end>fn.end);
    const key=name+(nested?'::nested@'+nested.line:'')+'::'+fn.name;
    if(nested&&fn.name==='__construct'){warnings.push('nested constructor excluded '+file+':'+fn.line);continue}
    if(methods.has(key)){warnings.push(`secondary declaration ignored ${file}:${fn.line} ${key}`);continue}
    methods.set(key,{...fn,key,c,id:nth('FN',methods.size+1),calls:[],refs:[],markers:[]});
  }
  c.props=types(methods.get(name+'::__construct')?.signature??'',c);
  const mt=s.match(/(?:protected|public)\s+(?:string\s+)?\$table\s*=\s*'(\w+)'/);
  if(mt){c.table=mt[1];const model=add(modelMap,'MODEL',{class:name,table:c.table,file,line:line(s,mt.index)});table(c.table).models.push(model.id)}
  for(const b of s.matchAll(/->(bind|singleton|scoped)\(\s*([\w\\]+)::class,\s*([\w\\]+)::class/g))add(bindings,'BIND',{from:fq(c,b[2]),to:fq(c,b[3]),file,line:line(s,b.index)});
  if(/\bShouldQueue\b/.test(def[3])||file.includes('/Jobs/'))add(jobs,'JOB',{class:name,file,line:c.line,shouldQueue:/\bShouldQueue\b/.test(def[3]),handle:methods.get(name+'::handle')?.id??null});
  if(/extends Command\b/.test(def[3])||/protected\s+(?:string\s+)?\$signature\s*=/.test(s)){
    const sig=s.match(/\$signature\s*=\s*['"]([\w:-]+)/);
    add(commands,'CMD',{command:sig?.[1]??null,class:name,file,line:sig?line(s,sig.index):c.line,handle:methods.get(name+'::handle')?.id??null,registration:file.startsWith('backend/backend/')?'OUTSIDE_APP_TREE':'NOT_VERIFIED'});
  }
}
for(const file of source){
  const s=strip(text.get(file));
  for(const m of s.matchAll(/\bSchedule::(\w+)\(['"]([\w:-]+)['"]\)([^;]+);/g))add(schedules,'SCH',{type:m[1],command:m[2],chain:[...m[3].matchAll(/->(\w+)\(/g)].map(x=>x[1]),file,line:line(s,m.index),commandIds:commands.filter(c=>c.command===m[2]).map(c=>c.id)});
  for(const m of s.matchAll(/\bArtisan::command\('([\w:-]+)'/g))add(commands,'CMD',{command:m[1],file,line:line(s,m.index),registration:'CLOSURE'});
  for(const m of s.matchAll(/\b(?:Queue::(?:push|later|bulk)|DB::afterCommit|[\w]+::dispatch(?:Sync|AfterResponse)?|Bus::(?:batch|chain)|\w+->dispatch|(?<!function )dispatch)\s*\(/g)){
    const ln=line(s,m.index);const op=m[0].split('(')[0];const names=unique([...s.matchAll(/\b(?:new\s+)?(\w+Job)(?=\(|::dispatch)/g)].map(x=>x[1]));
    add(asyncSites,'ASYNC',{file,line:ln,op,jobCandidatesInFile:jobs.filter(x=>names.includes(x.class.split('\\').at(-1))).map(x=>x.id)});
  }
}
const bindingIndex=group(bindings,x=>x.from);
for(const f of methods.values()){
  const {c,body}=f, locals=types(f.signature,c);
  const ln=m=>line(c.s,f.open+1+m.index);
  function edge(type,method,m){
    const target=type+'::'+method;
    if(!classes.has(type))return;
    const direct=methods.get(target);const via=(bindingIndex[type]||[]).filter(b=>methods.has(b.to+'::'+method));
    if(direct||via.length)f.calls.push({line:ln(m),target:direct?.id??null,via:via.map(b=>({binding:b.id,target:methods.get(b.to+'::'+method).id}))});
    const t=classes.get(type).table;
    if(t)f.refs.push({table:t,line:ln(m),source:type+'::'+method});
  }
  for(const m of body.matchAll(/\$(\w+)(?:->(\w+))?\??->(\w+)\s*\(/g))edge(m[1]==='this'?m[2]?c.props[m[2]]:c.name:m[2]?null:locals[m[1]],m[3],m);
  for(const m of body.matchAll(/([\w\\]+)::(\w+)\s*\(/g))edge(fq(c,m[1]),m[2],m);
  for(const m of body.matchAll(/\bapp\(([\w\\]+)::class\)->(\w+)\s*\(/g))edge(fq(c,m[1]),m[2],m);
  for(const m of body.matchAll(/(?:DB::(?:connection\([^)]*\)->)?table|->(?:from|join|leftJoin|rightJoin|table))\(\s*['"](\w+)(?: (?:as )?\w+)?['"]/gi))f.refs.push({table:m[1],line:ln(m),source:m[0].split('(')[0]});
  for(const m of body.matchAll(/(?:->|::)(transaction|lockForUpdate|validate|authorize|allows|require|record|dispatch|create|insert|update|delete|save|upsert|updateOrCreate|forceDelete|restore|increment|decrement)\(/g))f.markers.push({op:m[1],line:ln(m)});
}
const fnById=new Map([...methods.values()].map(f=>[f.id,f]));
function trace(start){
  const seen=new Set(), queue=start?[start]:[], business=new Set(), evidence=new Set();
  for(const id of queue){
    if(seen.has(id))continue;seen.add(id);const f=fnById.get(id);
    if(f.refs.length)evidence.add(id);
    if(!f.c.file.includes('/Controllers/')&&f.c.file.includes('/Modules/')&&!f.c.file.includes('/Models/'))business.add(id);
    for(const call of f.calls)for(const child of [call.target,...call.via.map(v=>v.target)])if(child&&!seen.has(child))queue.push(child);
  }
  return {business:[...business],tableEvidence:[...evidence],tables:unique([...evidence].flatMap(id=>fnById.get(id).refs.map(ref=>ref.table)))};
}
for(const cmd of [...commands,...jobs])Object.assign(cmd,trace(cmd.handle));
// Parse migration declarations, not a simulated schema. Include down/helper evidence separately.
for(const file of inputs.filter(f=>f.startsWith('backend/database/migrations/')&&f.endsWith('.php'))){
  const s=strip(text.get(file)), fns=functions(s);
  const mig=add(migrations,'MIG',{file,up:fns.find(fn=>fn.name==='up')?.line??null,down:fns.find(fn=>fn.name==='down')?.line??null});
  const up=new Set(['up']);
  for(const name of up)for(const call of (fns.find(fn=>fn.name===name)?.body??'').matchAll(/\$this->(\w+)\(/g))up.add(call[1]);
  function context(pos){const fn=fns.find(fn=>fn.open<pos&&fn.end>pos)?.name??null;return {migration:mig.id,fn,direction:up.has(fn)?'up':fn==='down'?'down':'helper_unknown',line:line(s,pos)}}
  for(const m of s.matchAll(/Schema::(create|table)\(\s*([^,]+),\s*(?:static )?function\s*\(Blueprint \$(\w+)\)[^{]*\{/g)){
    const open=m.index+m[0].length-1,body=s.slice(open+1,close(s,open));
    const ctx=context(m.index);let names=strings(m[2]);
    if(!names.length&&ctx.fn==='createStagingTable')names=[...s.matchAll(/\$this->createStagingTable\('(\w+)'/g)].map(x=>x[1]);
    if(!names.length&&s.includes('foreach (self::TABLES as $table)'))names=strings(s.match(/const TABLES = \[([^\]]+)\]/)?.[1]||'');
    if(!names.length)names=[null];
    for(const t of names){
      const block=add(declarations,'DDL',{...ctx,table:t,kind:m[1],resolvedBy:/\$/.test(m[2])?t?'literal_expansion':'unknown':'literal'});
      if(t&&ctx.direction==='up'&&m[1]==='create')table(t).createAt.push(block.id);
      if(t)table(t);
      for(const d of body.matchAll(new RegExp('\\$'+m[3]+'->(\\w+)\\(([^)]*)\\)([^;]*);','g'))){
        const type=d[1], args=d[2], modifiers=d[3];
        const at={block:block.id,line:line(s,open+1+d.index),table:t,direction:ctx.direction};
        if(/^(?:index|unique|foreign|primary|drop\w+|getTable)$/.test(type)){
          const fields=strings(args.includes(']')?args.split(']')[0]:args.split(',')[0]);
          add(declarations,'DDL',{...at,kind:type,arguments:fields,explicitName:args.includes(']')?strings(args.split(']')[1])[0]??null:strings(args)[1]??null,reference:modifiers.match(/->references\('(\w+)'/)?.[1]??null,onTable:modifiers.match(/->on\('(\w+)'/)?.[1]??null,actions:[...modifiers.matchAll(/->(\w+)\(/g)].map(x=>x[1])});continue;
        }
        const cols=type==='timestamps'?['created_at','updated_at']:[strings(args)[0]??({id:'id',softDeletes:'deleted_at'}[type]??null)];
        for(const column of cols){
          const flags=[...modifiers.matchAll(/->(\w+)\(/g)].map(x=>x[1]);
          const nullable=/->nullable\(false\)/.test(modifiers)?false:flags.includes('nullable')||['timestamps','softDeletes'].includes(type);
          add(declarations,'DDL',{...at,kind:flags.includes('change')?'change':'column',column,type,numericArgs:[...args.matchAll(/(?:^|,\s*)(\d+)\b/g)].map(n=>Number(n[1])),nullable,defaultDeclared:flags.includes('default')||flags.includes('useCurrent'),flags,primary:type==='id'||flags.includes('primary'),unsigned:type.startsWith('unsigned')||['foreignId','id'].includes(type)||flags.includes('unsigned'),constrained:modifiers.match(/->constrained\('(\w+)'/)?.[1]??null});
        }
      }
    }
  }
  for(const m of s.matchAll(/Schema::(dropIfExists|drop)\(([^)]*)\)/g)){
    const ctx=context(m.index),t=strings(m[2])[0]??null;
    const row=add(declarations,'DDL',{...ctx,table:t,kind:m[1]});
    if(t&&ctx.direction==='up')table(t).dropAt.push(row.id);
  }
  for(const m of s.matchAll(/(?:DB::(?:statement|unprepared)|->statement)\(\s*['"]?\s*(CREATE UNIQUE INDEX|CREATE TRIGGER|DROP TRIGGER|CREATE INDEX|DROP INDEX|ALTER TABLE|CREATE TABLE|DROP TABLE)?([^\n;]*)/gi)){
    const kind=m[1]?.toUpperCase()??'SQL_OR_DYNAMIC';const st=m[2].replaceAll('`','').trim();
    const name=st.replace(/^IF (?:NOT )?EXISTS /i,'').match(/^(\w+)\b/)?.[1]??null;
    add(rawDDL,'SQL',{...context(m.index),kind,object:kind==='SQL_OR_DYNAMIC'?null:name,table:/TABLE/.test(kind)?name:st.match(/\bON (\w+)\b/i)?.[1]??null});
  }
}
for(const file of inputs.filter(f=>f.startsWith('docs/openapi/'))){
  const s=text.get(file), counter=new LineCounter(), doc=parseDocument(s,{lineCounter:counter});
  assert.equal(doc.errors.length,0,`YAML parse failed: ${file}`);
  const spec=doc.toJS(), canonical=file.endsWith('/openapi.yaml');
  for(const [p,obj] of Object.entries(spec.paths))for(const [verb,op] of Object.entries(obj)){
    if(!/^(get|put|patch|delete|post|head|options|trace)$/.test(verb))continue;
    const path=canonical?p:spec.servers[0].url+p,method=verb.toUpperCase(),api=method+' '+path;
    const node=doc.getIn(['paths',p,verb],true), ln=counter.linePos(node.range[0]).line;
    const params=[...(obj.parameters??[]),...(op.parameters??[])].map(x=>x.name??x.$ref?.split('/').at(-1)??null);
    add(canonical?contract:fragment,canonical?'OAS':'IAMFRAG',{api,method,path,operationId:op.operationId??null,capabilities:unique(String(op['x-capability']??'').split(',').map(c=>c.trim()).filter(Boolean)),file,line:ln,tags:op.tags??[],parameters:params,body:!!op.requestBody,bodyRequired:op.requestBody?.required??null,responses:Object.keys(op.responses??{}),security:op.security?.length===0?'explicit_public':op.security?'explicit':'inherited'});
  }
}
const resources=js('registered-resources');
const pointer=(name,p)=>`docs/generated/${name}.json#/${p}`;
for(const [code,page] of Object.entries(resources.pages)){
  const at=pointer('registered-resources','pages/'+code);
  const pg=add(pages,'PAGE',{code,path:page.path,componentKey:page.component_key,routeKey:page.route_key,readCapability:page.required_read_code,at});
  page.required_apis.forEach((api,i)=>add(links,'LINK',{api,page:code,kind:'required',at:at+'/required_apis/'+i}));
  page.actions.forEach((x,i)=>add(links,'LINK',{api:x.api,page:code,kind:'registeredAction',action:x.action_key,capability:x.capability_code,at:at+'/actions/'+i}));
}
for(const [k,a] of Object.entries(js('page-actions').pages))a.forEach((x,i)=>add(links,'LINK',{api:x.api,page:x.pageCode,kind:'pageAction',action:x.key,capability:x.capability,disposition:x.disposition,at:pointer('page-actions',`pages/${k}/${i}`)}));
js('action-input').actions.forEach((x,i)=>add(links,'LINK',{api:x.api,page:x.pageCode,kind:'input',action:x.key,capability:x.capability,disposition:x.disposition,at:pointer('action-input',`actions/${i}`)}));
js('ui-business-permissions').rows.forEach((x,i)=>add(permissions,'UIB',{page:x.page_code,permission:x.permission_key,operation:x.operation_key,at:pointer('ui-business-permissions',`rows/${i}`)}));
for(const kind of ['api_capabilities','service_apis','service_actions'])resources[kind].forEach((x,i)=>add(links,'LINK',{api:x.api,kind,action:x.action_key,capability:x.capability_code,capabilities:x.capability_codes,at:pointer('registered-resources',`${kind}/${i}`)}));
const linksByApi=group(links,l=>l.api),oas=group(contract,o=>o.api);
const auditFile='backend/app/Console/Commands/CapabilityAuditCommand.php',audit=text.get(auditFile);
const allowlist=[...audit.match(/PUBLIC_ALLOWLIST\s*=\s*\[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m=>'/'+m[1]);
const bootstrap='backend/bootstrap/app.php',prefix=text.get(bootstrap).match(/apiPrefix:\s*'([^']+)'/)[1];
const authFile='backend/tests/Authorization/endpoint_matrix.php',auth=text.get(authFile);
const matrix=new Map([...auth.matchAll(/'(\w+ \/v1\/[^']+)'\s*=>\s*\[\s*'capability'\s*=>\s*'([^']+)'/g)].map(m=>[m[1],{file:authFile,line:line(auth,m.index),capability:m[2]}]));
const middleware=s=>[...s.matchAll(/->middleware\(([^)]*)\)/g)].flatMap(m=>[...m[1].matchAll(/'([^']+)'|([\w\\]+)::class/g)].map(x=>x[1]??x[2]));
function diff(kind,ref,detail={}){return add(diffs,'DIFF',{kind,ref,...detail})}
for(const file of source){
  const s=strip(text.get(file));if(!s.includes('Route::'))continue;
  const uses=imports(s), groups=[];
  for(const g of s.matchAll(/Route::(?:middleware|prefix)\([^;\n]*?->group\(function[^\n]*\{/g)){
    groups.push({start:g.index,end:close(s,g.index+g[0].length-1),prefix:g[0].match(/prefix\('([^']+)'/)?.[1]??'',middleware:middleware(g[0].replace('Route::','->')),line:line(s,g.index)});
  }
  const loops=[...s.matchAll(/foreach \(\[([^\]]+)\] as \$(\w+)\) \{/g)].map(m=>({start:m.index,end:close(s,m.index+m[0].length-1),values:strings(m[1]),variable:m[2]}));
  for(const m of s.matchAll(/Route::(get|post|delete|put|patch|options|head|any|match)\(([^,]+),\s*\[?([\w\\]+)::class(?:,\s*'(\w+)')?[^;]*;/g)){
    const groupsHere=groups.filter(g=>g.start<m.index&&m.index<g.end),loop=loops.find(g=>g.start<m.index&&m.index<g.end);
    const mw=[...groupsHere.flatMap(g=>g.middleware),...middleware(m[0])];
    const guards=mw.filter(x=>x.startsWith('capability:')).map(x=>{const [code,...args]=x.slice(11).split(',');return {code,args}});
    for(const value of loop?.values??[null]){
      const suffix=m[2].replace(/'\s*\.\s*\$(\w+)(?:\s*\.\s*')?/g,(_,k)=>{assert.equal(k,loop?.variable);return value}).replaceAll("'",'');
      const path='/'+[file==='backend/routes/api.php'?prefix:'',...groupsHere.map(g=>g.prefix),suffix].join('/').split('/').filter(Boolean).join('/');
      const method=m[1].toUpperCase(),api=method+' '+path,cls=uses[m[3]]??m[3],action=m[4]??'__invoke',fn=methods.get(cls+'::'+action);
      const related=linksByApi[api]??[], op=oas[api]?.[0], facts=trace(fn?.id);
      const cap=unique(guards.map(x=>x.code)), generated=related.find(l=>l.kind==='api_capabilities');
      const pageCodes=unique(related.filter(l=>l.page&&l.kind!=='input').map(l=>l.page));
      const row=add(routes,'API',{api,method,path,file,line:line(s,m.index),groupLines:groupsHere.map(g=>g.line),loopValue:value,module:fn?.c.module??null,controller:cls,action,controllerFile:fn?.c.file??null,controllerLine:fn?.line??null,handler:fn?.id??null,middleware:mw,guards,capabilities:cap,publicAllowlist:allowlist.includes(path),operationId:op?.operationId??null,contract:op?.id??null,contractLine:op?.line??null,contractCapabilities:op?.capabilities??null,generatedCapabilities:generated?.capabilities??null,authMatrix:matrix.get(api)??null,pages:pageCodes,links:related.map(l=>l.id),serviceApi:related.some(l=>l.kind==='service_apis'),...facts,execution:'NOT RUN'});
      row.controllerClassLine=classes.get(cls)?.line??null;
      if(!fn){
        row.module=classes.get(cls)?.module??null;
        row.controllerFile=classes.get(cls)?.file??null;
        diff('UNKNOWN_CONTROLLER',row.id,{reason:row.controllerFile?'METHOD_NOT_FOUND':'CLASS_NOT_FOUND',file:row.controllerFile,classLine:row.controllerClassLine,action});
      }
      if(!path.startsWith('/v1/'))continue;
      if(!op)diff('ROUTE_NOT_IN_OPENAPI',row.id);
      if(!cap.length&&!row.publicAllowlist)diff('NO_CAPABILITY_OR_ALLOWLIST',row.id);
      if(row.publicAllowlist&&!['/v1/health','/v1/meta'].includes(path))diff('ALLOWLIST_WIDER_THAN_ARCHITECTURE',row.id,{code:auditFile+':28',rule:'docs/01-architecture.md §5; AGENTS.md §2'});
      if(op&&cap.join()!==op.capabilities.join())diff('ROUTE_OAS_CAPABILITY_SET',row.id,{route:cap,contract:op.capabilities});
      if(!row.publicAllowlist&&(!generated||cap.join()!==unique(generated.capabilities).join()))diff('ROUTE_REGISTRY_CAPABILITY_SET',row.id,{route:cap,registry:generated?.capabilities??null});
      if(cap.length&&!row.authMatrix)diff('NO_LITERAL_AUTH_MATRIX_ENTRY',row.id);
      else if(row.authMatrix&&!cap.includes(row.authMatrix.capability))diff('MATRIX_CAPABILITY_NOT_ON_ROUTE',row.id,{matrix:row.authMatrix.capability});
      for(const rel of related)if(rel.capability&&!cap.includes(rel.capability))diff('ACTION_CAPABILITY_NOT_ON_ROUTE',row.id,{link:rel.id,capability:rel.capability});
      if(!pageCodes.length)add(unlinked,'GAP',{kind:row.serviceApi?'SERVICE_WITHOUT_PAGE':'NO_PAGE_IN_MANIFEST',ref:row.id,api});
      if(!facts.tables.length)add(unlinked,'GAP',{kind:'TABLE_TRACE_UNKNOWN_OR_NONE',ref:row.id,api});
    }
  }
  const literalCount=[...s.matchAll(/Route::(?!middleware|prefix)\w+\(/g)].length;
  assert.equal(unique(routes.filter(x=>x.file===file).map(x=>x.line)).length,literalCount,'Unhandled route form in '+file);
}
const byKey=group(routes,r=>r.api), apiRoutes=routes.filter(r=>r.path.startsWith('/v1/'));
for(const [api,all] of Object.entries(byKey))if(all.length>1)diff('DUPLICATE_ROUTE',all[0].id,{api,refs:all.map(x=>x.id)});
for(const op of contract){
  if(!byKey[op.api])diff('OPENAPI_NOT_IN_ROUTES',op.id,{api:op.api});
  if(!op.operationId)diff('MISSING_OPERATION_ID',op.id);
}
for(const [operationId,all] of Object.entries(group(contract,x=>x.operationId)))if(all.length>1)diff('DUPLICATE_OPERATION_ID',all[0].id,{operationId,refs:all.map(x=>x.id)});
for(const l of links)if(!byKey[l.api])diff('GENERATED_NOT_IN_ROUTES',l.id,{api:l.api});
for(const op of fragment){
  const main=oas[op.api]?.[0];op.canonical=main?.id??null;
  if(!main||main.operationId!==op.operationId)diff('NONCANONICAL_FRAGMENT_PATH_OR_ID',op.id,{canonical:op.canonical,api:op.api});
}
const mapped=new Set(routes.map(x=>x.handler));
for(const f of methods.values())if(f.c.file.includes('/Controllers/')&&f.visibility==='public'&&f.name!=='__construct'&&!mapped.has(f.id))add(unlinked,'GAP',{kind:'PUBLIC_CONTROLLER_WITHOUT_LITERAL_ROUTE',ref:f.id,method:f.key,file:f.c.file,line:f.line});
const methodsOut=[...methods.values()].map(f=>({id:f.id,method:f.key,file:f.c.file,module:f.c.module,line:f.line,endLine:f.endLine,visibility:f.visibility,calls:f.calls,refs:f.refs,markers:f.markers}));
const tableList=[...tables.values()];
for(const t of tableList){
  if(t.createAt.length&&!t.owners.length)add(unlinked,'GAP',{kind:'CREATE_WITHOUT_SCANNER_OWNER',ref:t.id,table:t.table});
  if(t.owners.length&&!t.createAt.length)add(unlinked,'GAP',{kind:'SCANNER_OWNER_WITHOUT_CREATE',ref:t.id,table:t.table});
}
const collections={routes,contract,fragment,diffs,unlinked,pages,permissions,links,methods:methodsOut,bindings,modelMap,tables:tableList,migrations,declarations,rawDDL,schedules,commands,jobs,asyncSites,files};
const ids=Object.values(collections).flatMap(rows=>rows.map(row=>row.id));
assert.equal(new Set(ids).size,ids.length);
const upDDL=declarations.filter(x=>x.direction==='up');
const distinct=predicate=>unique(apiRoutes.filter(predicate).map(x=>x.api)).length;
const distinctV1={
  operations:distinct(()=>true),contractMatches:distinct(x=>x.contract),handlers:distinct(x=>x.handler),
  guarded:distinct(x=>x.guards.length),public:distinct(x=>x.publicAllowlist),
  pageLinked:distinct(x=>x.pages.length),serviceApis:distinct(x=>x.serviceApi),
  tableCandidates:distinct(x=>x.tables.length),duplicateKeys:Object.values(byKey).filter(g=>g.length>1).length,
};
const commandSources=tally(commands,c=>c.registration);
const idSet=new Set(ids);
for(const row of routes){
  for(const id of [row.contract,row.handler,...row.links,...row.business,...row.tableEvidence])if(id)assert(idSet.has(id),`Unresolved ${id}`);
  for(const t of row.tables)assert(tables.has(t),`Unresolved table ${t}`);
  if(row.handler)assert(text.get(row.controllerFile).split('\n')[row.controllerLine-1].includes(`function ${row.action}(`),row.id);
}
for(const ddl of declarations)assert(idSet.has(ddl.migration??ddl.block),`Unresolved parent ${ddl.id}`);
const summary={version:1,command:'node docs/testing/evidence/R25/api/inventory.mjs',verify:'append --check for byte comparison without writes',scope:'STATIC_SOURCE_ONLY',runtime:'NOT RUN',inputSha256:digest.digest('hex'),counts:Object.fromEntries(Object.entries(collections).map(([k,a])=>[k,a.length])),
  v1:{routes:apiRoutes.length,contractMatches:apiRoutes.filter(x=>x.contract).length,handlers:apiRoutes.filter(x=>x.handler).length,guarded:apiRoutes.filter(x=>x.guards.length).length,public:apiRoutes.filter(x=>x.publicAllowlist).length,pageLinked:apiRoutes.filter(x=>x.pages.length).length,serviceApis:apiRoutes.filter(x=>x.serviceApi).length,tableCandidates:apiRoutes.filter(x=>x.tables.length).length,byModule:tally(apiRoutes,x=>x.module),byMethod:tally(apiRoutes,x=>x.method)},
  distinctV1,commandSources,byArea:tally(files,x=>x.area),diffs:tally(diffs,x=>x.kind),gaps:tally(unlinked,x=>x.kind),upDDL:tally(upDDL,x=>x.kind),tablesWithCreate:tableList.filter(t=>t.createAt.length).length,unknownTableBlocks:upDDL.filter(x=>x.resolvedBy==='unknown').length,warnings,
  schema:{identity:'Arrays in <name>.json; id unique across collections, snapshot-local. Join across reruns on api = METHOD + space + exact path; sources 1-based. Null/empty = unknown or no literal evidence, never runtime proof.',routes:'file:line + groupLines -> controllerFile:controllerLine + handler (methods.id); guards includes anchor args. contract -> contract.id. links -> links.id; pages -> pages.code; serviceApi is registry metadata.',business:'business and tableEvidence -> methods.id; calls[].target and via[].target -> methods.id; via[].binding -> bindings.id. refs source and line identify table candidates. tables -> tables.table, models -> modelMap.id. markers are lexical method names only.',database:'declarations block -> declarations.id -> migration -> migrations.id; table createAt/dropAt -> declarations.id. direction up includes named helpers; evidence is chronological migration history, NOT current DB. rawDDL stores statement types and locations only; nullable and primary include timestamps/softDeletes/id conventions. Default values not recorded.',async:'schedules.commandIds -> commands.id; handle -> methods.id; asyncSites.jobCandidatesInFile -> jobs.id; queue/dispatch/afterCommit tokens are not proof of async execution.',generated:'links.at, permissions.at and pages.at use JSON pointer; permissions join by page only. Fragment is noncanonical iam.yaml. diffs.ref/unlinked.ref -> item id; gaps are investigation candidates.'},
  limitations:['No PHP, DB, API, UI, worker or tests executed. Only static inventory; not a gate or permission verdict.','Owned source files scanned by extension; backend tests indexed, not executed. vendor, storage, build, caches and secrets excluded. Runtime methods indexed from application, bootstrap and routes only. Framework implicit routes excluded; bootstrap health and explicit /up may overlap.','Conservative PHP lexical extraction, not AST or resolved DI. Explicit class bindings, typed calls, static model and literal table references only; dynamic maps, closures, traits, reflection, inherited methods, indirect SQL, implicit model names, middleware effects and runtime branch selection may be missed. Call graph includes alternative paths and infrastructure tables.','Manifest links are not Vue invocation evidence; service-only and login routes may intentionally lack page actions. Compare exact method/path/capability sets, not schema equivalence. Auth matrix literal presence does not prove coverage.','Migration helper and condition expansion partial; driver-dependent triggers, runtime alterations/drops and backfills not reconstructed. Ownership is scanner metadata only. No data, defaults, credentials, samples or raw SQL copied.']};
for(const [name,data] of Object.entries({...collections,summary})){
  const file=path.join(out,name+'.json'), serialized=Array.isArray(data)?'[\n'+data.map(row=>'  '+JSON.stringify(row)).join(',\n')+'\n]\n':JSON.stringify(data,null,2)+'\n';
  if(process.argv.includes('--check'))assert(fs.readFileSync(file,'utf8')===serialized,'Stale: '+name);
  else fs.writeFileSync(file,serialized);
}
console.log(JSON.stringify({...summary,schema:undefined,limitations:undefined},null,2));
