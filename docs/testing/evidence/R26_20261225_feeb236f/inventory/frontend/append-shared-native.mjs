import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

const out = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/'
const read = name => JSON.parse(readFileSync(out + name, 'utf8'))
const hash = name => createHash('sha256').update(readFileSync(out + name)).digest('hex')
const save = (name, value) => writeFileSync(out + name, JSON.stringify(value, null, 2) + '\n')
const human = read('human-review.json')
const child = read('child-shared-native.json')
const expected = { 'child-shared-native.json': '49571b7e8bfa12ad78746d777d7c95d1e01ace2bb1befee93e15cfef7c955451', 'reviewed-slot-mappings-shared-native.json': 'a6193c893ccfe16418179b23eeffd242717e27ff4131c19a313dea9194aedb0f' }
for (const [name, sha] of Object.entries(expected)) if (hash(name) !== sha) throw new Error(`Sealed shared input changed:${name}`)
if (child.files.length !== 18 || child.units.length !== 62 || child.cases.length !== 124 || child.risks.length !== 0) throw new Error('Shared sealed cardinality changed')
const baselineName = 'human-append-order-baseline.json'
let baseline
let initialDifferences = null
if (existsSync(out + baselineName)) baseline = read(baselineName)
else {
  const oldUnits = read('units.json').units
  const oldCases = read('cases.json').cases
  const oldRisks = read('summary.json').unverified_source_risks
  if (oldUnits.length !== 5545 || oldCases.length !== 14900) throw new Error('Expected pre-native root must be pinned before final fresh')
  const own = Object.fromEntries(['units','cases','risks'].map(key => [key, new Map(human[key].map(item => [item.local_id,item]))]))
  const old = { units: oldUnits.filter(item => own.units.has(item.local_id)), cases: oldCases.filter(item => own.cases.has(item.local_id)), risks: oldRisks.filter(item => own.risks.has(item.local_id)) }
  if (old.units.length !== 1862 || old.cases.length !== 3825 || old.risks.length !== 60) throw new Error('Original human local denominator changed')
  baseline = { status:'STATIC_ORDER_PIN_ONLY', purpose:'Recover original full human local relative order after prefix regenerators moved whole prefixes; append new records only. No global ID is assumed stable.', root_pre_native:{units:5545,cases:14900,sha256:{'units.json':hash('units.json'),'cases.json':hash('cases.json'),'summary.json':hash('summary.json')}}, local_order:Object.fromEntries(Object.entries(old).map(([key,items])=>[key,items.map(item=>item.local_id)])) }
  const generated = new Set(['id','unit_id'])
  initialDifferences = Object.fromEntries(Object.entries(old).map(([key,items]) => [key,items.flatMap(item => {
    const previous = Object.fromEntries(Object.entries(item).filter(([name]) => !generated.has(name)))
    const current = own[key].get(item.local_id)
    if (isDeepStrictEqual(previous,current)) return []
    const fields = [...new Set([...Object.keys(previous),...Object.keys(current)])].filter(name=>!isDeepStrictEqual(previous[name],current[name]))
    return [{local_id:item.local_id,name:current.name??current.title,changed_fields:fields}]
  })]))
  baseline.source_qualification_corrections = initialDifferences
  baseline.correction_policy = 'Only transparent source qualification updates are allowed: two former platform child pending/definition refs, nine workflow readonly definition/caller refs, CSS enclosing condition metadata, mock authenticated field140 and default HEADCOUNT_BY_ORG branch wording. IDs, ownership and order are retained. The one old mock POSITIVE expected description follows its corrected source rule; it is not an executed result.'
  save(baselineName,baseline)
}
for (const key of ['units','cases','risks']) {
  const existing = new Map(human[key].map(item=>[item.local_id,item]))
  for (const item of child[key]) {
    if (existing.has(item.local_id)) { if (!isDeepStrictEqual(existing.get(item.local_id),item)) throw new Error(`Existing merged shared ID value changed:${item.local_id}`) }
    else { human[key].push(item); existing.set(item.local_id,item) }
  }
}
const files = new Map(human.files.map(item=>[item.path,item]))
for (const file of child.files) {
  if (file.reading_status !== 'FULL_SOURCE_READ') throw new Error(`Shared source is not genuinely FULL:${file.path}`)
  if (!files.has(file.path)) { files.set(file.path,file); human.files.push(file) }
  else if (files.get(file.path).reading_status !== 'FULL_SOURCE_READ') throw new Error(`Inherited human source status not FULL:${file.path}`)
}
const rank = id => id.startsWith('PLATPAGES-') ? 0 : id.startsWith('NATIVE-') ? 1 : id.startsWith('CORECTRL-') ? 2 : 3
const original = {}
for (const key of ['units','cases','risks']) {
  const map = new Map(human[key].map(item=>[item.local_id,item]))
  if (map.size !== human[key].length) throw new Error(`Duplicate human ${key} ID`)
  original[key] = baseline.local_order[key].map(id => { if (!map.has(id)) throw new Error(`Old local ID lost:${id}`); return map.get(id) })
  const oldIds = new Set(baseline.local_order[key])
  const appended = human[key].filter(item=>!oldIds.has(item.local_id)).sort((a,b)=>rank(a.local_id)-rank(b.local_id)||a.local_id.localeCompare(b.local_id))
  if (appended.some(item=>rank(item.local_id) === 3)) throw new Error(`Unexpected unreviewed appended ${key} prefix`)
  human[key] = [...original[key],...appended]
}
if (human.files.length !== 129 || human.units.length !== 2075 || human.cases.length !== 4251 || human.risks.length !== 60) throw new Error('Final human scope cardinality changed')
if (human.units.some(item=>item.status!=='NOT_TESTED') || human.cases.some(item=>item.status!=='NOT_TESTED') || human.risks.some(item=>item.status!=='UNVERIFIED')) throw new Error('Dynamic status was improperly promoted')
const unitIds = new Set(human.units.map(item=>item.local_id))
if (human.cases.some(item=>!unitIds.has(item.unit_local_id))) throw new Error('Human case ownership missing')
const newIds = new Set(human.units.slice(1862).map(item=>item.local_id))
const mappingInputs = ['reviewed-slot-mappings-platform-pages.json','reviewed-slot-mappings-native-completion.json','reviewed-slot-mappings-shared-native.json']
const native = mappingInputs.flatMap(name => { const file=read(name); if (!Array.isArray(file.slots) || file.mappings !== undefined) throw new Error(`Canonical root loader requires slots:${name}`); return file.slots.flatMap(row=>(row.bindings_reviewed??[]).filter(binding=>newIds.has(binding.unit_local_id)).map(binding=>({name,source_path:row.source_path,line:row.line,column:row.column,tag:row.tag,...binding}))) })
const properties = mappingInputs.flatMap(name=>(read(name).source_property_bindings??[]).filter(item=>newIds.has(item.unit_local_id)))
if (native.length!==203 || new Set(native.map(item=>item.unit_local_id)).size!==203 || properties.length!==10 || new Set(properties.map(item=>item.unit_local_id)).size!==10) throw new Error('203 actual required primitives/10 property independent ownership changed')
if (new Set([...native.map(item=>item.unit_local_id),...properties.map(item=>item.unit_local_id)]).size!==213) throw new Error('New native/property owner conflation')
const identity = item=>`${item.source_path}|${item.line}|${item.column}|${item.tag}|${item.binding}`
if (new Set(native.map(identity)).size!==203) throw new Error('New native binding identity duplicated')
save('human-review.json',human)
const result = { status:'IN_PROGRESS_NOT_TESTED', mechanical_only:true, human:{files_full:129,units:2075,cases:4251,risks:60}, retained_original_local_order:{units:1862,cases:3825,risks:60}, appended:{units:213,cases:426,risks:0,required_native_primitives:203,independent_native_primary_owners:203,source_property_callbacks:10,source_property_owners:10}, source_qualification_corrections:baseline.source_qualification_corrections, case_ownership_issues:[], duplicate_local_ids:[], input_sha256:Object.fromEntries(mappingInputs.map(name=>[name,hash(name)])), sealed_shared_sha256:expected, human_sha256:hash('human-review.json'), dynamic_runs:0, product_gates:'NOT_RUN', risk_status:'UNVERIFIED', note:'Root/source-only global IDs must be resolved fresh from these stable local IDs. No business PASS/FAIL is asserted.' }
save('human-append-integrity.json',result)
console.log(JSON.stringify({human:result.human,retained_original_local_order:result.retained_original_local_order,appended:result.appended,corrected_old_units:baseline.source_qualification_corrections?.units.length,corrected_old_cases:baseline.source_qualification_corrections?.cases,corrected_old_risks:baseline.source_qualification_corrections?.risks.length,human_sha256:result.human_sha256,dynamic_runs:0}))
