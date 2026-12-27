'use strict';
// Explicit human-reviewed tuples only. AST matching locates coordinates; it
// never infers semantics from FULL_SOURCE_READ or source-range intersections.
const fs = require('fs');
const path = require('path');
const base = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend';
const source = JSON.parse(fs.readFileSync(path.join(base, 'semantic-slots.json'), 'utf8'));
const child = JSON.parse(fs.readFileSync(path.join(base, 'child-people-payroll.json'), 'utf8'));
const output = [];
const full = (p) => p.startsWith('frontend/') ? p : 'frontend/src/modules/' + p;
function line(p, text) {
  const a = fs.readFileSync(full(p), 'utf8').split(/\r?\n/);
  const hits = a.flatMap((s, i) => s.includes(text) ? [i + 1] : []);
  if (hits.length !== 1) throw Error('Expected unique explicit anchor: ' + p + ' ' + text + ' ' + hits);
  return hits[0];
}
function ref(p, start, next) {
  const s = line(p, start), e = next ? line(p, next) - 1 : s;
  if (e < s) throw Error('Reversed explicit reference: ' + p + ' ' + start);
  return { path: full(p), start_line: s, end_line: e };
}
function unit(name) {
  const hits = child.units.filter((u) => u.functionality === name);
  if (hits.length !== 1) throw Error('Expected one reviewed unit: ' + name + ' ' + hits.length);
  return hits[0].local_id;
}
function add(p, tag, property, value, names, definition_refs, caller_refs, behavior) {
  const hits = source.slots.filter((s) => s.source_path === full(p) && s.tag === tag && s.props[property] === value);
  if (hits.length !== 1) throw Error('Expected one explicit reviewed binding: ' + p + ' ' + tag + ' ' + property + '=' + value + ' ' + hits.length);
  if (!definition_refs.length || !caller_refs.length || !behavior.trim()) throw Error('No semantic completion without exact definition/caller/behavior');
  const s = hits[0];
  const ids = names.map(unit);
  const binding = property === 'model:' ? 'model:' + value
    : property.startsWith('on:') ? 'event:' + property.slice(3) : 'control';
  const previous = output.find((v) => v.source_path === s.source_path && v.line === s.line && v.column === s.column && v.tag === s.tag);
  if (previous) {
    // A second separately named, explicitly reviewed binding on the same real
    // node (e.g. dialog model + confirm) is not an AST/range promotion.
    for(const id of ids) {
      if(previous.bindings_reviewed.some((v)=>v.binding===binding&&v.unit_local_id===id))throw Error('Duplicate reviewed binding '+binding+' '+id);
      if(!previous.unit_local_ids.includes(id))previous.unit_local_ids.push(id);
      previous.bindings_reviewed.push({binding,unit_local_id:id});
    }
    previous.definition_refs.push(...definition_refs);
    previous.caller_refs.push(...caller_refs);
    previous.behavior += ' 另一个独立已读binding：' + behavior;
    return;
  }
  output.push({ source_path: s.source_path, line: s.line, column: s.column, tag: s.tag,
    unit_local_ids: ids, bindings_reviewed: ids.map((id) => ({ binding, unit_local_id: id })), definition_refs, caller_refs, behavior,
    reviewed_by: 'people-payroll-read' });
}
const api = 'payroll/api.ts';
const bar = 'payroll/components/PayrollActionBar.vue';
const detail = 'payroll/pages/PayrollRunDetailPage.vue';
const config = 'payroll/components/PayrollConfigPanel.vue';
const perform = ref(detail, 'async function performAction(', 'function payrollActionLabelText(');
const command = ref(api, 'export async function runPayrollAction(', 'function normalisePayrollItem(');
add(bar, 'el-button', 'on:click', 'requestAction(view)',
  ['锁定输入', '试算', '提交复核', '批准', '发布', '标记已发放', '关闭'].map((n) => '工资批次动作 ' + n + '按钮'),
  [ref(bar, 'const RULES:', 'const props'), ref(bar, 'const OBJECT_ACTION_KEYS:', 'const emit'), ref(bar, 'const actionViews', 'const confirmOpen')],
  [ref(bar, 'function requestAction(', 'function confirm()'), ref(bar, 'function confirm()', 'function cancelConfirm()'), perform, command],
  '同一v-for按钮节点有七个独立单位：lock-inputs/calculate/review/approve/publish/mark-paid/close分别匹配payroll.run.detail.{action}服务端allowed_actions。缺allowed_actions全按钮disabled，不依据未执行的RULES.allowed或readOnly再推权限。requestAction resetDraft，confirm校验证据并携稳定key emit，parent performAction把current.id与payload提交owner POST /v1/payroll/runs/{id}/{action}；owner再验证状态、成员、职责分离。不是七个UI pair推导。');
for (const [model, name, behavior] of [
  ['evidence.reference', 'reference', 'trim1–160付款凭证优先body reference；为空才使用manual。validate与payload的长reference+有效manual分歧仅静态候选，未验证；只登记外部付款。'],
  ['evidence.manual_confirmation_reason', 'manual_confirmation_reason', 'trim10–1000手工确认原因；reference非空优先忽略manual，空reference传manual_confirmation_reason。此模型独立于凭证编号，缺两者不emit。'],
]) add(bar, 'el-input', 'model:', model, ['发放登记证据 ' + name],
  [ref(bar, 'const evidence = ref(', 'let submissionKey'), ref(bar, 'function paymentPayload()', 'function validateEvidence()'), ref(bar, 'function validateEvidence()', 'function resetDraft(')],
  [ref(bar, 'function confirm()', 'function cancelConfirm()'), perform, command], behavior);
add(bar, 'el-button', 'data-testid', 'payroll-action-confirm-submit', ['工资七动作共同确认按钮'],
  [ref(bar, 'const pending = ref<', 'const evidence'), ref(bar, 'function validateEvidence()', 'function resetDraft('), ref(bar, 'function requestIdempotencyKey(', 'function onActionResult(')],
  [ref(bar, 'function confirm()', 'function cancelConfirm()'), perform, command],
  'pending存在且submitting为空才validate并emit action/payload/key，mark-paid独立证据规则，其余payload空；parent给review/approve空comment、publish空reason fallback。成功matchingaction completion关窗，失败保留草稿和key。fingerprint没有runId是候选，不静态确认幂等PASS。');
add(bar, 'el-button', 'data-testid', 'payroll-action-cancel', ['工资动作取消按钮'],
  [ref(bar, 'const pending = ref<', 'const evidence'), ref(bar, 'const confirmOpen = ref(', 'const pending')],
  [ref(bar, 'function cancelConfirm()', 'function onConfirmOpenChange(')],
  'busy不能取消；正常关闭并清pending/key/fingerprint，零owner API调用，不撤销已发布工资历史。');
add(bar, 'el-button', 'on:click', 'confirm', ['工资七动作共同确认按钮'],
  [ref(bar, 'const pending = ref<', 'const evidence'), ref(bar, 'function validateEvidence()', 'function resetDraft('), ref(bar, 'function requestIdempotencyKey(', 'function onActionResult(')],
  [ref(bar, 'function confirm()', 'function cancelConfirm()'), perform, command],
  '显式复核实际302行按钮307行@click="confirm"：独立event:click与已有control节点复用同一实际按钮unit PPL-2418；pending、submitting、证据校验与父performAction/owner runPayrollAction已逐段读，取消不提交。不得用control替代click，也不据此提高其他binding状态。');
add(bar, 'el-button', 'on:click', 'cancelConfirm', ['工资动作取消按钮'],
  [ref(bar, 'const pending = ref<', 'const evidence'), ref(bar, 'const confirmOpen = ref(', 'const pending')],
  [ref(bar, 'function cancelConfirm()', 'function onConfirmOpenChange(')],
  '显式复核实际299行@click="cancelConfirm"：独立event:click与既有control复用同一实际取消按钮unit PPL-2420；busy返回，不busy清confirm/pending/key/fingerprint且零owner命令；不与确认按钮或dialog模型共用字段unit。');
add(bar, 'FormDialog', 'on:update:model-value', 'onConfirmOpenChange', ['工资动作FormDialog开关事件'],
  [ref(bar, 'const confirmOpen = ref(', 'const pending'), ref(bar, 'const pending = ref<', 'const evidence')],
  [ref(bar, 'function onConfirmOpenChange(', '</script>')],
  'FormDialog controlled open事件赋confirmOpen，false清pending但不清key/fingerprint；下一次requestAction resetDraft。不是确认提交事件，也不能据此认为busy关闭已被实际验证。');
const configGroups = [
  { model:'itemForm', start:'const itemForm = reactive(', next:'const versionForm', handler:'async function saveItem()', end:'function openVersion(', apiStart:'export async function createPayrollItem(', apiEnd:'export async function createPayrollItemVersion(', fields:[
    ['code','el-input','trimuppercase regex字母开头2–64；bodycode'], ['name','el-input','trim非空max160；bodyname'], ['type','el-select','四真实type枚举；bodytype'], ['calculation','el-select','四计算方式，FORMULA_LIMITED不执行JS；bodycalculation'], ['effectiveFrom','BusinessDatePicker','capture ISO或空；非空effective_from，空omit'], ['taxable','el-checkbox','bool默认true可false；bodytaxable'], ['insurable','el-checkbox','独立bool默认true可false；bodyinsurable'] ] },
  { model:'versionForm', start:'const versionForm = reactive(', next:'const retireReason', handler:'async function saveVersion()', end:'function openRetire(', apiStart:'export async function createPayrollItemVersion(', apiEnd:'export async function retirePayrollItem(', fields:[
    ['name','el-input','clone当前name后trim，max160；newversion name，旧history不改'], ['effectiveFrom','BusinessDatePicker','必填ISO effective_from，追加version'], ['taxable','el-checkbox','clonebool并提交新version，旧值不改'], ['insurable','el-checkbox','独立clonebool并提交新version，旧值不改'] ] },
  { model:'schemeForm', start:'const schemeForm = reactive(', next:'const compensationForm', handler:'async function saveScheme()', end:'function openCompensation()', apiStart:'export async function createPayrollScheme(', apiEnd:'export function normaliseCompensation(', fields:[
    ['code','el-input','trimuppercase max64，servernonempty/唯一契约；bodycode'], ['name','el-input','trimmax160，servernonempty契约；bodyname'], ['currency','el-input','默认CNY trimuppercase max3，bodycurrency'], ['validFrom','BusinessDatePicker','capture ISO，非空valid_from，空omit'], ['overtimeMultiplier','el-input','原decimalstring1–6整数位可6–18小数；默认1.500000，纯整数可过client需server至少1e6scale；不float'] ] },
  { model:'compensationForm', start:'const compensationForm = reactive(', next:'const compensationPickerDate', handler:'async function saveCompensation()', end:'function itemStatusLabel(', apiStart:'export async function createEmployeeCompensation(', apiEnd:'export function normaliseMyPayslip(', fields:[
    ['employmentId','EmployeePicker','explicit compact employee/todayBusinessDate；employment_id不actordefault'], ['contractVersionId','ContractPicker','employee+effectiveasof compactversion；有contractread才clientrequired，否则null bodycontract_version_id'], ['effectiveFrom','BusinessDatePicker','必填ISO；effective_from与两个picker asof共同变化'], ['baseSalaryYuan','el-input','shared parseYuanToCents非负safeinteger≤2小数；base_salary_cents整数/currencyCNY，0合法'], ['salarySchemeId','SalarySchemePicker','explicit nullablecompactscheme/effectiveasof；payroll_scheme_id必填'] ] },
];
for (const g of configGroups) for (const [field, tag, behavior] of g.fields) add(config, tag, 'model:', g.model + '.' + field,
  ['薪资配置 ' + g.model + '.' + field], [ref(config,g.start,g.next)],
  [ref(config,g.handler,g.end),ref(api,g.apiStart,g.apiEnd)],
  behavior + '；独立actual模型输入，prepare或compensation.manage仅模板控制，handler未初始busy/cap再guard，owner append历史而非跨模块directwrite；UI/page/API/object/field分别复核，动态0。');
add(config,'el-input','model:','retireReason',['薪资项目retireReason'],
  [ref(config,'const retireReason = ref(', 'const schemeForm')],
  [ref(config,'async function confirmRetire()', 'function openCreateScheme()'), ref(api,'export async function retirePayrollItem(','function normalisePayrollRuleVersion(')],
  'trim至少2/max500独立停用原因→selectedItem owner POST /items/{id}/retire。未来方案引用拒绝，历史版本及冻结run保留；不delete。');
for (const [model, tag, name, behavior] of [
  ['morePeriod','el-input','工资更多操作 morePeriod','correction分支真实YYYY-MM month校验→createPayrollCorrection period；新run返回只load旧run，未自动导航。'],
  ['moreApprovers','el-input','工资更多操作 moreApprovers','reopen rawIAM逗号IDs Number safepositive过滤坏项≥2，但不dedup，serverdistinctapprovers/SoD/MFA必须验证。'],
  ['moreUserId','el-input','工资更多操作 moreUserId','assign-member rawIAMuserid safepositive→user_id，不employment；compactUserPicker缺失候选。'],
  ['moreRole','el-select','工资更多操作 moreRole','assign-member四REVIEWER/APPROVER/PUBLISHER/DISBURSER→member_role，默认REVIEWER；不是权限角色配置。'],
  ['moreReason','el-input','工资更多操作 moreReason','四owner命令共有trim≥10/max1000reason，和period/users/role各独立unit，不能菜单授权。'],
]) add(detail,tag,'model:',model,[name], [ref(detail,'const '+model+' = ref(')],
  [ref(detail,'async function submitMore()','const exportKind'), command], behavior + ' Handler无initialbusy/allows再次验证，默认freshkey；backend allowed_actions精确cancel/reopen/correct/assign-member；静态候选未验证。');
add(detail,'el-input','model:','correctionVoidReason',['工资更正VOID原因字段'],
  [ref(detail,'const correctionVoidReason = ref('), ref(detail,'const canVoidCorrection','const actionError')],
  [ref(detail,'async function voidCorrection()','async function performAction('),ref(api,'export async function voidPayrollCorrection(','export async function assignPayrollRunMember(')],
  'trim≥10/max500，模板runCORRECTION/非VOID/未发布未支付+payroll.run.correct；ownerPOST corrections/void保留历史与作废时间原因，handler仅nonnull/reason，默认newkey，无忙碌/状态独立guard；未验证。');
require('./child-people-payroll-reporting-slots.cjs')({add,ref});
const tuples = new Set();
for(const s of output) {
  const k=[s.source_path,s.line,s.column,s.tag].join(':');
  if(tuples.has(k)) throw Error('Duplicate explicit source tuple '+k);
  tuples.add(k);
  if(s.unit_local_ids.some((id)=>!child.units.some((u)=>u.local_id===id))) throw Error('Missing stable child unit ID');
}
const final = { schema_version:'1.0', review_mode:'EXPLICIT_MANUAL_BINDING_TUPLES_ONLY',
  warning:'Only the listed exact bindings were manually semantically reviewed. Other slots remain NEEDS_SEMANTIC_REVIEW even when their file is FULL_SOURCE_READ. All units/cases NOT_TESTED and dynamic count 0.',
  reviewed_by:'people-payroll-read', slot_count:output.length, slots:output };
fs.writeFileSync(path.join(base,'reviewed-slot-mappings-people.json'),JSON.stringify(final,null,2)+'\n');
process.stdout.write(JSON.stringify({manual_slots:output.length,stable_local_unit_ids:new Set(output.flatMap((s)=>s.unit_local_ids)).size,dynamic_cases:0})+'\n');
