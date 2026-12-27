import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'

const out = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/'
const load = name => JSON.parse(readFileSync(out+name,'utf8'))
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex')
const summary=load('summary.json'),units=load('units.json').units,cases=load('cases.json').cases,files=load('source-files.json').files,slots=load('semantic-slots.json').slots,validation=load('slot-mapping-validation.json'),human=load('human-review.json'),baseline=load('human-append-order-baseline.json'),append=load('human-append-integrity.json'),disposition=load('source-only-disposition.json')
const count=(items,key)=>items.reduce((result,item)=>(result[item[key]??'MISSING']=(result[item[key]??'MISSING']??0)+1,result),{})
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),'190ee518fa6a6a109241bcc2c8033b7f05e0a0c4')
const productDiff=execFileSync('git',['diff','--name-only','--','frontend','backend','contracts','deploy','packages'],{encoding:'utf8'}).trim()
assert.equal(productDiff,'','No product/source changes are permitted')
assert.equal(files.length,307);assert.equal(units.length,5938);assert.equal(cases.length,15703);assert.equal(slots.length,1906);assert.equal(summary.unverified_source_risks.length,190)
assert.deepEqual(count(files,'reading_status'),{FULL_SOURCE_READ:304,MAPPING_ONLY_GENERATED_EXCLUDED:3})
assert.deepEqual(count(units,'status'),{NOT_TESTED:5938});assert.deepEqual(count(cases,'status'),{NOT_TESTED:15703});assert.deepEqual(count(slots,'status'),{NOT_TESTED:1906})
const byLocal=new Map(units.map(unit=>[unit.local_id,unit])),caseIds=new Set(cases.map(item=>item.local_id)),caseOwners=new Set(cases.map(item=>item.unit_local_id))
assert.equal(byLocal.size,5938);assert.equal(caseIds.size,15703);assert(cases.every(item=>byLocal.has(item.unit_local_id)));assert(units.every(item=>caseOwners.has(item.local_id)))
for(const key of ['unresolved_case_unit_references','duplicate_local_unit_ids','handwritten_read_pending','ast_parse_errors','duplicate_exact_slot_mapping_tuples','unmatched_slot_mapping_tuples'])assert.deepEqual(summary.integrity[key],[])
assert.deepEqual(validation.duplicate_exact_tuples,[]);assert.deepEqual(validation.unmatched_tuples,[])
assert.equal(summary.integrity.semantic_slots_without_explicit_review,2);assert.equal(summary.integrity.semantic_slots_without_independent_binding_units,2)
const matrix='frontend/src/modules/platform/components/RoleActionMatrix.vue'
const exceptions=slots.filter(slot=>slot.semantic_review_status!=='HUMAN_SEMANTICALLY_REVIEWED')
assert.equal(exceptions.length,2);assert(exceptions.every(slot=>slot.source_path===matrix&&(slot.line===50||slot.line===52)))
assert.equal(slots.filter(slot=>slot.independent_binding_review_status==='EVERY_MODEL_AND_EVENT_HAS_INDEPENDENT_UNIT').length,1904)
assert.equal(summary.integrity.slot_mapping_validation_errors.length,2)
assert(summary.integrity.slot_mapping_validation_errors.every(item=>item.tuple.startsWith(matrix+'|')&&isDeepStrictEqual(item.errors,['DECLARED_CALLER_CHAIN_NOT_CLOSED'])&&item.invalid_refs.length===0))
assert.deepEqual(summary.effective_execution_case_status_counts,{NOT_TESTED:15699,NOT_APPLICABLE:4,PASS:0,FAIL:0})
assert.equal(summary.source_only_disposition.sha256,sha(out+'source-only-disposition.json'));assert.equal(summary.source_only_disposition.scope,'EXACT_TWO_LEGACY_CONTROLS_ONLY');assert.equal(summary.source_only_disposition.actual_related_cases,4)
const localLegacyCases=['PLATUI-TC-0286','PLATUI-TC-0287','PLATUI-TC-0288','PLATUI-TC-0289']
const actualLegacy=cases.filter(item=>localLegacyCases.includes(item.local_id))
assert.equal(actualLegacy.length,4);assert.deepEqual(new Set(actualLegacy.map(item=>item.id)),new Set(summary.source_only_disposition.case_ids));assert(actualLegacy.every(item=>item.status==='NOT_TESTED'))
for(const key of ['units','cases','risks']){const original=new Set(baseline.local_order[key]);assert.deepEqual(human[key].filter(item=>original.has(item.local_id)).map(item=>item.local_id),baseline.local_order[key])}
assert.equal(human.files.length,129);assert.equal(human.units.length,2075);assert.equal(human.cases.length,4251);assert.equal(human.risks.length,60);assert.equal(sha(out+'human-review.json'),append.human_sha256)
assert.equal(append.appended.required_native_primitives,203);assert.equal(append.appended.source_property_callbacks,10)
const tuple=item=>`${item.source_path}|${item.line}|${item.column}|${item.tag}`
const rawByTuple=new Map(slots.map(item=>[tuple(item),item])),newIds=new Set(human.units.slice(1862).map(item=>item.local_id))
let newPrimary=0,newProperties=0
const independent=new Set(),mapNames=['reviewed-slot-mappings-platform-pages.json','reviewed-slot-mappings-native-completion.json','reviewed-slot-mappings-shared-native.json']
for(const name of mapNames){const document=load(name);assert(Array.isArray(document.slots)&&document.mappings===undefined,'The real root loader only accepts canonical slots');assert.equal(append.input_sha256[name],sha(out+name))
  for(const row of document.slots)for(const binding of row.bindings_reviewed??[]){if(!newIds.has(binding.unit_local_id))continue;const raw=rawByTuple.get(tuple(row));assert(raw,'Actual raw tuple exists');const local=binding.unit_local_id;assert(!independent.has(local),'Each required primitive owns a distinct primary');independent.add(local)
    if(binding.binding.startsWith('model:'))assert(raw.models.some(item=>item.expression===binding.binding.slice(6)))
    else if(binding.binding.startsWith('event:'))assert(raw.events.some(item=>item.event===binding.binding.slice(6)))
    else assert(binding.binding.startsWith('control')&&raw.models.length===0&&raw.events.length===0)
    assert(raw.reviewed_unit_ids.includes(byLocal.get(local).id),'Fresh root actually consumed this exact primary mapping');newPrimary++
  }
  for(const property of document.source_property_bindings??[]){if(!newIds.has(property.unit_local_id))continue;assert(!independent.has(property.unit_local_id),'Properties are not invented as AST events/models/control');independent.add(property.unit_local_id);const line=property.property_line??property.line,key=property.property_name??property.property,source=readFileSync(property.source_path,'utf8').split(/\r?\n/)[line-1];assert(source.includes(':'+key),'Actual literal property line');if(property.property_syntax)assert(source.includes(property.property_syntax));newProperties++}
}
assert.equal(newPrimary,203);assert.equal(newProperties,10);assert.equal(independent.size,213)
const logicalLines=new Map();let references=0
function inspectRefs(value){if(!value||typeof value!=='object')return;if(Array.isArray(value)){value.forEach(inspectRefs);return}
  if(typeof value.path==='string'&&value.start_line!==undefined&&value.end_line!==undefined){if(!logicalLines.has(value.path)){const source=readFileSync(value.path,'utf8').split(/\r?\n/);if(source.at(-1)==='')source.pop();logicalLines.set(value.path,source.length)}assert(Number.isSafeInteger(value.start_line)&&Number.isSafeInteger(value.end_line)&&value.start_line>=1&&value.end_line>=value.start_line&&value.end_line<=logicalLines.get(value.path),'Strict logical source bounds '+JSON.stringify(value));references++}
  Object.values(value).forEach(inspectRefs)
}
inspectRefs(units);inspectRefs(cases);inspectRefs(summary.unverified_source_risks);mapNames.forEach(name=>inspectRefs(load(name)))
const rootMap=load('reviewed-slot-mappings-lead.json').slots,rootBindings=rootMap.flatMap(item=>(item.bindings_reviewed??[]).map(binding=>({...binding,tuple:tuple(item)})))
const modelEventRoot=rootBindings.filter(item=>item.binding.startsWith('model:')||item.binding.startsWith('event:'))
const pureRoot=rootBindings.filter(item=>item.binding.startsWith('control')&&rawByTuple.get(item.tuple).models.length===0&&rawByTuple.get(item.tuple).events.length===0)
const optionalRoot=rootBindings.filter(item=>!modelEventRoot.includes(item)&&!pureRoot.includes(item))
assert.equal(rootMap.length,40);assert.equal(rootBindings.length,56);assert.equal(modelEventRoot.length,42);assert.equal(new Set(modelEventRoot.map(item=>item.unit_local_id)).size,42)
assert.equal(pureRoot.length,5);assert.equal(new Set([...modelEventRoot,...pureRoot].map(item=>item.unit_local_id)).size,47);assert.equal(optionalRoot.length,9)
assert.deepEqual(optionalRoot.map(item=>item.unit_local_id).sort(),['R26-FE-LEAD-0035','R26-FE-LEAD-0059','R26-FE-LEAD-0060','R26-FE-LEAD-0061','R26-FE-LEAD-0062','R26-FE-LEAD-0063','R26-FE-LEAD-0064','R26-FE-LEAD-0065','R26-FE-LEAD-0066'].sort())
assert(optionalRoot.every(item=>item.binding.startsWith('control')&&(rawByTuple.get(item.tuple).models.length||rawByTuple.get(item.tuple).events.length)),'Exact old source projections are not required native owners')
const lead=JSON.parse(readFileSync('docs/testing/evidence/R26_20261225_feeb236f/inventory/lead-semantic-review.json','utf8'))
for(const source of lead.sources)for(const unit of source.units??[]){assert.equal(byLocal.get(unit.id).static_expectation,unit.expect,'Fresh root must match latest parent input')}
for(const source of lead.sources)for(const risk of source.static_candidates??[]){assert.equal(summary.unverified_source_risks.find(item=>item.local_id===risk.id).description,risk.finding,'Fresh root risk input')}
const risks=summary.unverified_source_risks,legacyRisks=risks.filter(item=>item.status!=='UNVERIFIED'||item.classification!=='UNVERIFIED_SOURCE_RISK')
// Preserve the preexisting helper's hardcoded legacy category, never edit the helper or call it confirmed.
assert.equal(legacyRisks.length,1);assert.equal(legacyRisks[0].local_id,'LEAD-STATIC-001');assert.equal(legacyRisks[0].status,'UNVERIFIED_SOURCE_RISK');assert.equal(legacyRisks[0].classification,undefined)
assert(risks.every(item=>item.status==='UNVERIFIED'||item.status==='UNVERIFIED_SOURCE_RISK'))
const sealedNames=['summary.json','source-files.json','units.json','cases.json','semantic-slots.json','slot-mapping-validation.json','source-only-disposition.json','human-review.json','human-append-integrity.json','human-append-order-baseline.json','child-people-payroll.json','reviewed-slot-mappings-people.json','child-platform-extra-people.json','reviewed-slot-mappings-platform-extra-people.json','child-shared-native.json','reviewed-slot-mappings-shared-native.json','reviewed-slot-mappings-native-completion.json','reviewed-slot-mappings-platform-pages.json','reviewed-slot-mappings-lead.json']
const result={status:'IN_PROGRESS',mechanical_only:true,source_head:summary.source_head,deployed_commit:summary.deployed_commit,denominator:{source_files:307,FULL:304,generated_mapping_excluded:3,registered_pages:38,nested_internal_routes:1,units:5938,cases:15703,risks:190,raw_semantic_hosts:1906,human_independently_qualified_hosts:1904,raw_source_only_exceptions:2},raw_unit_status_counts:count(units,'status'),raw_case_status_counts:count(cases,'status'),effective_case_status_counts:summary.effective_execution_case_status_counts,raw_risk_status_counts:count(risks,'status'),raw_risk_classification_counts:count(risks,'classification'),legacy_risk_schema_exception:{local_id:'LEAD-STATIC-001',raw_status:'UNVERIFIED_SOURCE_RISK',raw_classification:'MISSING',reason:'Original unchanged lead-normalize.mjs23 hardcodes the category as status. All190 remain unverified; do not claim raw190 fields uniformly UNVERIFIED/classified.',effective_semantics:{status:'UNVERIFIED',classification:'UNVERIFIED_SOURCE_RISK'},raw_artifact_preserved:true},semantic_status_counts:count(slots,'semantic_review_status'),independent_binding_status_counts:count(slots,'independent_binding_review_status'),source_only:summary.source_only_disposition,appended_native:{primary_required:203,primary_distinct:203,property_callbacks:10,property_distinct:10,new_units:213,new_cases:426},retained_original_human_local_order:{units:1862,cases:3825,risks:60},old_source_corrections:{units:255,cases:[{local_id:'MOCKREF-TC-0617',field:'expected_results',reason:'Correct default HEADCOUNT_BY_ORG fixture branch; not a result'}],risks:0},root_map:{hosts:40,models:7,events:35,pure_controls:5,required_bindings:47,distinct_required_primary_owners:47,model_event_bindings:42,model_event_distinct_primary_owners:42,additional_nonpure_control_source_projections:9,total_reviewed_bindings:56,root_units:69,root_cases:69,distinct_case_owners:69},all_units_have_case:true,strict_source_reference_count:references,strict_source_reference_paths:logicalLines.size,source_diff:productDiff,issues:[],expected_raw_validation_exceptions:summary.integrity.slot_mapping_validation_errors,browser_runs:0,MCP_calls:0,real_HTTP_requests:0,DB_operations:0,product_gates:'NOT_RUN',risk_verification:'ALL_UNVERIFIED_CANDIDATES',api_metadata_caveat:'People PayrollDetail605 bridge inherits a GET reader descriptor; actual performAction POST+GET remains in source rule/refs and original action units. Metadata is not execution/owner authorization proof.',sha256:Object.fromEntries(sealedNames.map(name=>[name,sha(out+name)]))}
writeFileSync(out+'frontend-final-selfcheck.json',JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify({denominator:result.denominator,strict_source_reference_count:references,root_map:result.root_map,raw_risk_status_counts:result.raw_risk_status_counts,raw_risk_classification_counts:result.raw_risk_classification_counts,source_only_case_ids:summary.source_only_disposition.case_ids,issues:[],sha256:{'summary.json':result.sha256['summary.json'],'units.json':result.sha256['units.json'],'cases.json':result.sha256['cases.json'],'semantic-slots.json':result.sha256['semantic-slots.json'],'reviewed-slot-mappings-lead.json':result.sha256['reviewed-slot-mappings-lead.json']}},null,2))
