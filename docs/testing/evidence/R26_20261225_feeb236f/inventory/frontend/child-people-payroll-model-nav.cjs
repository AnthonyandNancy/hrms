'use strict';
// Navigation only. Candidate output does not mark any semantic review status.
const fs=require('fs');
const BASE='docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/';
const child=JSON.parse(fs.readFileSync(BASE+'child-people-payroll.json','utf8'));
const reviewed=JSON.parse(fs.readFileSync(BASE+'reviewed-slot-mappings-people.json','utf8'));
const catalog=JSON.parse(fs.readFileSync(BASE+'semantic-slots.json','utf8'));
const seen=new Map(reviewed.slots.map(s=>[[s.source_path,s.line,s.column,s.tag].join('|'),s]));
const used=new Set(reviewed.slots.flatMap(s=>s.bindings_reviewed.filter(b=>b.binding.startsWith('model:')).map(b=>b.unit_local_id)));
const mode=process.argv[2];
for(const basename of process.argv.slice(3)){
 const files=child.files.filter(f=>f.path.endsWith('/'+basename));if(files.length!==1)throw Error('One original FULL file required '+basename);
 const p=files[0].path;console.log('\n'+p);
 if(mode==='models'||mode==='all')for(const s of catalog.slots.filter(s=>s.source_path===p))for(const [directive,model]of Object.entries(s.props).filter(([k])=>k.startsWith('model:'))){const key=[s.source_path,s.line,s.column,s.tag].join('|');if(!seen.get(key)?.bindings_reviewed.some(b=>b.binding==='model:'+model))console.log('MODEL '+s.line+' '+s.tag+' '+model);}
 if(mode==='units'||mode==='all')for(const u of child.units.filter(u=>u.source.some(r=>r.path===p)&&['FIELD','QUERY','INTERACTION'].includes(u.kind)&&!used.has(u.local_id)))console.log('UNIT '+u.local_id+' '+u.kind+' '+u.functionality);
 if(mode==='functions'||mode==='all'){const a=fs.readFileSync(p,'utf8').split(/\r?\n/);for(let i=0;i<a.length;i++)if(/^(async )?function /.test(a[i]))console.log('FUNCTION '+(i+1)+' '+a[i]);}
}
