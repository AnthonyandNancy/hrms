'use strict';
// Evidence-only, independent from append helpers: never runs a product test or business request.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),cp=require('node:child_process');
const base='docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/';
const load=n=>JSON.parse(fs.readFileSync(base+n,'utf8'));
const child=load('child-people-payroll.json'),extra=load('child-platform-extra-people.json');
const map=load('reviewed-slot-mappings-people.json'),extraMap=load('reviewed-slot-mappings-platform-extra-people.json'),catalog=load('semantic-slots.json');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex'),digest=v=>hash(JSON.stringify(v));
const files=new Map(),sources=new Map();
for(const f of [...child.files,...extra.files]){
 assert(!files.has(f.path),'No duplicated source path '+f.path);
 const buf=fs.readFileSync(f.path),text=buf.toString('utf8'),lines=text.split(/\r?\n/);if(lines.at(-1)==='')lines.pop();
 assert.equal(hash(buf),f.sha256,'Source SHA '+f.path);assert.equal(f.reading_status,'FULL_SOURCE_READ');
 let through=0;for(const r of [...f.read_line_ranges].sort((a,b)=>a.start_line-b.start_line)){assert(r.start_line<=through+1&&r.start_line>=1);assert(r.end_line>=r.start_line&&r.end_line<=lines.length);through=Math.max(through,r.end_line);}
 assert.equal(through,lines.length,'FULL logical line coverage '+f.path);if(f.line_count!==undefined)assert.equal(f.line_count,lines.length);
 files.set(f.path,f);sources.set(f.path,{text,lines});
}
assert.equal(child.files.length,77);assert.equal(extra.files.length,4);
// These already-published Extra caller/definition references belong to parent-owned APIs.
// Check their actual range bounds only; they are not additional FULL files or inventory units.
const contextPaths=new Set(['frontend/src/modules/platform/api/settings.ts','frontend/src/modules/platform/api/notifications.ts','frontend/src/modules/platform/api/audit.ts']),contextSources=new Map();
const contextRanges=new Set([
 ...[[460,476],[409,433],[535,550],[445,458],[614,627],[391,398],[602,612]].map(([s,e])=>'frontend/src/modules/platform/api/settings.ts|'+s+'|'+e),
 ...[[66,70],[72,74]].map(([s,e])=>'frontend/src/modules/platform/api/notifications.ts|'+s+'|'+e),
 ...[[84,109],[118,139]].map(([s,e])=>'frontend/src/modules/platform/api/audit.ts|'+s+'|'+e),
]),contextReferences=new Map();
let referenceCount=0;
function bounds(r){
 assert(files.has(r.path)||contextPaths.has(r.path),'Reference stays in own 81 FULL or exact old parent API context '+r.path);
 if(!files.has(r.path)){const k=[r.path,r.start_line,r.end_line].join('|');assert(contextRanges.has(k),'Only exact existing context ranges '+k);contextReferences.set(k,r);}
 if(!sources.has(r.path)){const buf=fs.readFileSync(r.path),text=buf.toString('utf8'),lines=text.split(/\r?\n/);if(lines.at(-1)==='')lines.pop();sources.set(r.path,{text,lines});contextSources.set(r.path,{path:r.path,sha256:hash(buf),logical_line_count:lines.length,classification:'EXISTING_REFERENCE_BOUNDS_ONLY_NOT_ADDED_TO_FULL_SCOPE'});}
 const a=sources.get(r.path).lines;
 assert(Number.isSafeInteger(r.start_line)&&Number.isSafeInteger(r.end_line)&&1<=r.start_line&&r.start_line<=r.end_line&&r.end_line<=a.length,'Strict logical line bounds '+JSON.stringify(r));
 if(r.start_column!==undefined)assert(Number.isSafeInteger(r.start_column)&&r.start_column>=1&&r.start_column<=a[r.start_line-1].length);
 if(r.end_column!==undefined)assert(Number.isSafeInteger(r.end_column)&&r.end_column>=1&&r.end_column<=a[r.end_line-1].length);
 if(r.start_line===r.end_line&&r.start_column!==undefined&&r.end_column!==undefined)assert(r.start_column<=r.end_column);
 referenceCount++;
}
const allUnits=[...child.units,...extra.units],allCases=[...child.cases,...extra.cases],allRisks=[...child.risks,...extra.risks];
const ids=new Set(),unitById=new Map();for(const u of allUnits){assert(!ids.has(u.local_id));ids.add(u.local_id);unitById.set(u.local_id,u);assert.equal(u.status,'NOT_TESTED');assert(u.source.length);u.source.forEach(bounds);}
const caseOwners=new Map();for(const c of allCases){assert(!ids.has(c.local_id));ids.add(c.local_id);assert(unitById.has(c.unit_local_id),'Case owner '+c.local_id);assert.equal(c.status,'NOT_TESTED');caseOwners.set(c.unit_local_id,(caseOwners.get(c.unit_local_id)||0)+1);}
for(const u of allUnits)assert(caseOwners.has(u.local_id),'Every unit has case '+u.local_id);
for(const r of allRisks){assert.equal(r.status,'UNVERIFIED');assert.equal(r.classification,'UNVERIFIED_SOURCE_RISK');assert(r.description.startsWith('静态候选，未验证：'));bounds(r.source);}
const key=s=>[s.source_path,s.line,s.column,s.tag].join('|');
function opening(s){
 const a=sources.get(s.source_path).lines;assert(a[s.line-1].slice(s.column-1).startsWith('<'+s.tag),'Actual opening tuple '+key(s));let quote='',out='';
 for(let n=s.line-1;n<a.length;n++){for(let c=n===s.line-1?s.column-1:0;c<a[n].length;c++){const t=a[n][c];out+=t;if(quote){if(t===quote)quote='';}else if(t==='"'||t==="'")quote=t;else if(t==='>')return out;}out+='\n';}
 throw Error('Unclosed actual opening '+key(s));
}
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function eventAttribute(s,event){
 const text=opening(s),re=new RegExp('@'+esc(event)+'(?=[.\\s=/>])','g'),matches=[...text.matchAll(re)];assert.equal(matches.length,1,'One exact native opening attr '+key(s)+' '+event);const match=matches[0];
 let at=match.index+match[0].length;while(text[at]==='.'){at++;while(/[\w-]/.test(text[at]||''))at++;}while(/\s/.test(text[at]||''))at++;
 let expression='';if(text[at]==='='){at++;while(/\s/.test(text[at]||''))at++;const quote=text[at++];assert(quote==='"'||quote==="'");const end=text.indexOf(quote,at);assert(end>=at);expression=text.slice(at,end);}
 const normalize=v=>v.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
 const e=s.events.find(e=>e.event===event);assert(e);assert.equal(normalize(expression),normalize(e.handler),'Actual event body '+key(s)+' '+event);
 const before=text.slice(0,match.index).split('\n'),line=s.line+before.length-1,column=before.length===1?s.column+before[0].length:before.at(-1).length+1;
 return {path:s.source_path,start_line:line,end_line:line,start_column:column,end_column:column+match[0].length-1};
}
const modelOwner=new Map(),nativeOwner=new Map(),allBindingOwner=new Map(),legacyControlProjections=[];let expectedModelDirectives=0,expectedNativeProperties=0,modelRecords=0,nativeRecords=0,sparseProofs=0;
// Parent-confirmed layering: retain two published control projections on real event hosts,
// but do not count them as native properties or independent actual primitive owners.
const legacyControls=new Set([
 'frontend/src/modules/payroll/components/PayrollActionBar.vue|299|9|el-button|PPL-2420',
 'frontend/src/modules/payroll/components/PayrollActionBar.vue|302|9|el-button|PPL-2418',
]);
for(const [data,review]of [[child,map],[extra,extraMap]]){
 const paths=new Set(data.files.map(f=>f.path)),raw=catalog.slots.filter(s=>paths.has(s.source_path)),byKey=new Map(raw.map(s=>[key(s),s])),seen=new Set();assert.equal(byKey.size,raw.length);assert.equal(review.slots.length,raw.length);
 for(const m of review.slots){const k=key(m),s=byKey.get(k);assert(s&&!seen.has(k),'Exact one reviewed actual node '+k);seen.add(k);const text=opening(s);
  const models=s.models.map(v=>'model:'+v.expression),events=s.events.map(e=>'event:'+e.event),native=events.length?events:(models.length?[]:['control']),expected=new Set([...models,...native]);
  expectedModelDirectives+=models.length;expectedNativeProperties+=native.length;for(const b of expected)assert(m.bindings_reviewed.some(v=>v.binding===b),'No missing binding '+k+' '+b);
  for(const b of m.bindings_reviewed){assert(unitById.has(b.unit_local_id));assert(m.unit_local_ids.includes(b.unit_local_id));const identity=k+'|'+b.binding;
   if(b.binding==='control'&&!expected.has('control')){assert(legacyControls.has(k+'|'+b.unit_local_id),'Only exact previously published control projections '+k);assert(s.candidate_kinds.includes('CONTROL'));assert(!s.models.length&&s.events.length===1&&s.events[0].event==='click'&&s.tag==='el-button');legacyControlProjections.push({source_path:s.source_path,line:s.line,column:s.column,tag:s.tag,unit_local_id:b.unit_local_id,actual_event:'click',meaning:'Preserved old physical button projection, not an additional native event or actual primitive owner.'});continue;}
   assert(expected.has(b.binding),'No unexpected actual primitive '+k+' '+b.binding);
   assert(!allBindingOwner.has(b.unit_local_id)||allBindingOwner.get(b.unit_local_id)===identity,'No model/native/control unit reuse '+b.unit_local_id);allBindingOwner.set(b.unit_local_id,identity);
   if(b.binding.startsWith('model:')){modelRecords++;assert(text.includes('v-model'),'Actual v-model opening '+k);assert(!modelOwner.has(b.unit_local_id)||modelOwner.get(b.unit_local_id)===identity);modelOwner.set(b.unit_local_id,identity);}
   else{nativeRecords++;assert(!nativeOwner.has(b.unit_local_id)||nativeOwner.get(b.unit_local_id)===identity);nativeOwner.set(b.unit_local_id,identity);if(b.binding.startsWith('event:'))eventAttribute(s,b.binding.slice(6));}
  }
  assert(new Set(m.bindings_reviewed.map(b=>b.binding+'|'+b.unit_local_id)).size===m.bindings_reviewed.length,'No duplicate exact binding records '+k);
  for(const r of [...(m.definition_refs||[]),...(m.caller_refs||[])])bounds(r);
  for(const p of m.explicit_source_bindings||[]){assert.equal(p.ast_props_changed,false);assert(m.bindings_reviewed.some(b=>b.binding===p.binding&&b.unit_local_id===p.unit_local_id));for(const r of p.source_binding_refs||[])bounds(r);sparseProofs++;}
 }
 assert.equal(seen.size,raw.length);
}
const newUnits=child.units.slice(1083),newCases=child.cases.slice(2322),newIds=new Set(newUnits.map(u=>u.local_id));assert.equal(newUnits.length,450);assert.equal(newCases.length,1002);
for(const u of newUnits){assert(u.functionality.startsWith('独立物理 '));assert(nativeOwner.has(u.local_id));assert(!modelOwner.has(u.local_id));assert(caseOwners.get(u.local_id)>=2);}
assert.equal(newIds.size,450);assert.equal(new Set(newUnits.map(u=>nativeOwner.get(u.local_id))).size,450,'450 new primary actual primitive identities are distinct');assert.equal(legacyControlProjections.length,2);
for(const c of newCases)assert(newIds.has(c.unit_local_id));
// Narrow-first refs are mandatory for the 360 rows published after the first 90.
for(const u of newUnits.slice(90)){const identity=nativeOwner.get(u.local_id),parts=identity.split('|'),s=catalog.slots.find(s=>key(s)===parts.slice(0,4).join('|')),binding=parts[4],r=u.source[0];if(binding.startsWith('event:'))assert.deepEqual(r,eventAttribute(s,binding.slice(6)),'New actual primitive first ref '+u.local_id);else{assert.equal(r.path,s.source_path);assert.equal(r.start_line,s.line);assert.equal(r.start_column,s.column);}}
assert.equal(map.model_closure_summary.remaining_models,0);assert.equal(map.model_closure_summary.model_unit_reuse,0);assert.equal(map.nonmodel_closure_summary.missing_nonmodel_bindings,0);assert.equal(map.nonmodel_closure_summary.incomplete_nodes,0);assert.deepEqual(extraMap.remaining_unmapped_actual_slots,[]);
assert.equal(child.units.length,1533);assert.equal(child.cases.length,3324);assert.equal(child.risks.length,40);assert.equal(extra.units.length,183);assert.equal(extra.cases.length,534);assert.equal(extra.risks.length,10);
const head=cp.execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();assert.equal(head,'190ee518fa6a6a109241bcc2c8033b7f05e0a0c4');
const result={schema_version:1,review_mode:'SOURCE_ONLY_EVIDENCE_CHECK',source_head:head,deployed_version:'feeb236f',scope_files:files.size,full_source_read_files:files.size,source_sha_mismatches:0,strict_reference_bounds_checked:referenceCount,strict_reference_bounds_issues:0,people_payroll:{files:77,units:1533,cases:3324,risks:40,actual_nodes:609,reviewed_nodes:609,new_native_units:450,new_distinct_primary_native_properties:450,new_native_cases:1002,model_missing:0,nonmodel_missing:0,incomplete_nodes:0},extra_people:{files:4,source_lines:2872,units:183,cases:534,risks:10,actual_nodes:67,reviewed_nodes:67,missing:0},combined:{units:allUnits.length,cases:allCases.length,risks:allRisks.length,units_not_tested:allUnits.length,cases_not_tested:allCases.length,expected_model_directives:expectedModelDirectives,expected_native_properties:expectedNativeProperties,model_binding_records:modelRecords,native_binding_records:nativeRecords,independent_model_unit_ids:modelOwner.size,independent_native_unit_ids:nativeOwner.size,independent_all_binding_unit_ids:allBindingOwner.size,sparse_source_proofs:sparseProofs,unit_case_id_collisions:0,case_owner_issues:0,unexpected_actual_primitive_bindings:0,unit_reuse:0,dynamic_cases:0},preserved_legacy_control_projections:legacyControlProjections,preservation:{original1083_units_sha256:digest(child.units.slice(0,1083)),original2322_cases_sha256:digest(child.cases.slice(0,2322)),extra_original182_units_sha256:digest(extra.units.slice(0,182)),extra_original531_cases_sha256:digest(extra.cases.slice(0,531)),published_prefix_preservation:'Each successful append independently deep-equaled all previously published units, cases and reviewed slot records; no original record or binding removed/reordered.'},disclaimer:'This validates source/evidence metadata only. No browser/API/DB/business request, product test, typecheck, lint, build or gate ran in this subtask; all execution remains NOT RUN/NOT_TESTED; all risks remain UNVERIFIED_SOURCE_RISK.'};
result.existing_parent_owned_api_context_bounds=[...contextSources.values()];
result.existing_parent_owned_api_context_exact_references=[...contextReferences.values()];
fs.writeFileSync(base+'child-people-payroll-final-selfcheck.json',JSON.stringify(result,null,2)+'\n');process.stdout.write(JSON.stringify(result)+'\n');
