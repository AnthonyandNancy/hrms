/**
 * R26 independent MAIN metadata reviewer, approved by backend-inventory.
 * Run only from repository root: node docs/testing/evidence/R26_20261225_feeb236f/inventory/backend/independent-metadata-verification.mjs
 * Design/plan: (1) freeze JSON inputs and hash each of 1082 permitted PHP files;
 * (2) resolve 934 non-IAM claims to actual owner notes/ranges/current SHA;
 * (3) independently expand recorded deployed routes, join IDs and aliases;
 * (4) validate units, raw lexical method ranges, jobs/cases and true execution fields;
 * (5) write this checker's sole JSON output, preserving prior planning warnings.
 * No parent imports, child processes, dependencies, PHP/API/DB/browser/tests or business gates.
 * Source bytes and line counts are metadata, NOT new personal semantic source review.
 * Prior checker output supplies warning history only, never validation evidence.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(process.cwd());
const BASE = path.resolve(ROOT, 'docs/testing/evidence/R26_20261225_feeb236f/inventory/backend');
const EVIDENCE = path.dirname(path.dirname(BASE));
const SELF = path.join(BASE, 'independent-metadata-verification.mjs');
const OUTPUT = path.join(BASE, 'independent-metadata-verification.json');
if (path.resolve(fileURLToPath(import.meta.url)) !== SELF || process.argv.length !== 2) {
  throw new Error('Run the exact checker from the repository root, without arguments.');
}
const OWNER_DOCS = new Set([
  'semantic-review.json', 'time-semantic.json', 'payroll-talent-semantic.json',
  'platform-semantic.json', 'shared-semantic.json', 'organization-semantic.json',
  'people-semantic.json', 'reporting-semantic.json', 'workflow-verification-cases.json',
  '../lead-engagement-semantic.json', '../lead-reporting-semantic.json',
  '../lead-organization-semantic.json', '../iam/source-files.json', '../data/source-files.json',
]);
const INPUT_NAMES = ['summary.json', 'source-files.json', 'operations.json', 'units.json',
  'jobs.json', 'cases.json', 'operations-global-ids.json', 'lexical-index.json'];
const ALLOWED_JSON = new Set([
  ...INPUT_NAMES.map(n => path.join(BASE, n)),
  ...[...OWNER_DOCS].map(n => path.resolve(BASE, n)),
  path.join(EVIDENCE, 'before-runtime-routes.json'),
]);
const started = new Date().toISOString();
const errors = [], warnings = [], planningWarnings = [], manifest = [];
const metadataInputs = new Map(), sourceAudit = [], sourceActual = new Map();
const details = {};
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const relative = p => path.relative(ROOT, p).split(path.sep).join('/');
const err = (code, where, detail) => errors.push({ code, where, detail });
const warn = (code, where, detail) => warnings.push({ code, where, detail });
const check = (condition, code, where, detail) => { if (!condition) err(code, where, detail); return Boolean(condition); };
const strings = value => typeof value === 'string' ? (value.trim() ? [value] : []) :
  Array.isArray(value) ? value.flatMap(strings) : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
const notes = raw => [raw.review_notes, raw.notes, raw.semantic_summary, raw.manual_semantic_review_note,
  raw.semantic_review_note, raw.human_semantic_note, raw.semantic_review?.semantic_summary].find(value => strings(value).length > 0);
const mode = raw => raw.read_mode ?? raw.review_mode ?? raw.review_status ?? raw.mode ?? raw.reading_method ?? raw.human_review ?? raw.semantic_status ?? '';
const rawRanges = raw => raw.covered_lines ?? raw.read_ranges ?? raw.manual_semantic_ranges ?? raw.observed_line_ranges ?? raw.observed_ranges ?? [];
function ranges(value, n) {
  if (!Array.isArray(value) || !Number.isInteger(n) || n < 1 || value.length === 0) return null;
  const out = [];
  for (const r of value) {
    const a = Array.isArray(r) ? r[0] : r?.from ?? r?.start ?? r?.start_line;
    const b = Array.isArray(r) ? r[1] : r?.to ?? r?.end ?? r?.end_line;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a || b > n) return null;
    out.push([a, b]);
  }
  return union(out);
}
function union(value) {
  const sorted = value.map(r => [...r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const result = [];
  for (const r of sorted) {
    const last = result.at(-1);
    if (last && r[0] <= last[1] + 1) last[1] = Math.max(last[1], r[1]);
    else result.push(r);
  }
  return result;
}
const continuous = (r, n) => Boolean(r && r.length === 1 && r[0][0] === 1 && r[0][1] === n);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const contained = (r, a, b) => Boolean(r?.some(([x, y]) => x <= a && b <= y));
const explicitSemantic = raw => /^(FULL_SEMANTIC(?:_SUPPORTING)?|FULL_OBSERVED|FULL_SEMANTIC_COMPLETE)$/.test(mode(raw)) ||
  /^FULL_SEMANTIC_COMPLETE(?:_BY_PEER)?$/.test(raw.semantic_status ?? '') || /PARTIAL_SEMANTIC|PARTIAL_OBSERVED/.test(mode(raw)) ||
  /PARTIAL_SEMANTIC/.test(raw.semantic_status ?? '');
function safeRegular(absolute) {
  const resolved = fs.realpathSync(absolute);
  if (!resolved.startsWith(ROOT + path.sep) || !fs.statSync(resolved).isFile()) throw new Error('Non-workspace/non-file input: ' + absolute);
  return resolved;
}
function jsonInput(absolute) {
  absolute = path.resolve(absolute);
  if (!ALLOWED_JSON.has(absolute)) throw new Error('JSON input outside exact allowlist: ' + absolute);
  safeRegular(absolute);
  if (metadataInputs.has(absolute)) return metadataInputs.get(absolute).data;
  const bytes = fs.readFileSync(absolute), data = JSON.parse(bytes.toString('utf8'));
  const item = { path: relative(absolute), sha256: hash(bytes), bytes: bytes.length, generated_at: data?.generated_at ?? data?.generated_at_utc ?? null };
  metadataInputs.set(absolute, { data, item }); manifest.push(item); return data;
}
function ownerRecords(data) {
  const result = [];
  if (Array.isArray(data)) return data.map((raw, index) => ({ raw, pointer: '$[' + index + ']' }));
  for (const name of ['reviewed_files', 'files', 'source_files', 'supporting_sources', 'supplementary_sources']) {
    const value = data?.[name];
    if (Array.isArray(value)) value.forEach((raw, index) => result.push({ raw, pointer: '$.' + name + '[' + index + ']' }));
    else if (value && typeof value === 'object') Object.entries(value).forEach(([key, raw]) => result.push({ raw, pointer: '$.' + name + '[' + JSON.stringify(key) + ']' }));
  }
  return result.filter(x => x.raw && typeof x.raw === 'object' && typeof x.raw.path === 'string');
}
function unique(rows, key, where, required = true) {
  const seen = new Set(); let duplicate = 0;
  for (const row of rows) {
    const value = typeof key === 'function' ? key(row) : row[key];
    if (value === undefined || value === null || value === '') { if (required) err('MISSING_IDENTITY', where, key); continue; }
    if (seen.has(value)) { duplicate++; err('DUPLICATE_IDENTITY', where, value); }
    seen.add(value);
  }
  return { rows: rows.length, unique: seen.size, duplicate };
}
const tally = (rows, fn) => rows.reduce((out, row) => { const k = String(fn(row) ?? 'UNSPECIFIED'); out[k] = (out[k] ?? 0) + 1; return out; }, {});
function walk(value, fn, pointer = '$') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) { value.forEach((v, i) => walk(v, fn, pointer + '[' + i + ']')); return; }
  for (const [key, child] of Object.entries(value)) { fn(key, child, pointer + '.' + key, value); walk(child, fn, pointer + '.' + key); }
}
function lineCounts(bytes) {
  const list = bytes.toString('utf8').split(/\r\n|\n|\r/);
  if (list.at(-1) === '') list.pop();
  const physical = list.length;
  while (list.length && list.at(-1).trim() === '') list.pop();
  return { physical, review: list.length };
}
const emptyObservation = value => value === null || value === undefined || value === false || value === 0 || value === '' ||
  (Array.isArray(value) && value.length === 0) || (value && typeof value === 'object' && Object.keys(value).length === 0) ||
  (typeof value === 'string' && /^(NONE(?:_BY_THIS_AGENT)?|NOT_TESTED|NOT_RUN|NOT_EXECUTED|NOT_STARTED)$/.test(value));
let previous = null;
try { if (fs.existsSync(OUTPUT)) { safeRegular(OUTPUT); previous = JSON.parse(fs.readFileSync(OUTPUT, 'utf8')); } }
catch (e) { warn('PREVIOUS_HISTORY_UNREADABLE', relative(OUTPUT), String(e)); }

try {
  const summary = jsonInput(path.join(BASE, 'summary.json'));
  const files = jsonInput(path.join(BASE, 'source-files.json'));
  const operations = jsonInput(path.join(BASE, 'operations.json'));
  const units = jsonInput(path.join(BASE, 'units.json'));
  const jobs = jsonInput(path.join(BASE, 'jobs.json'));
  const cases = jsonInput(path.join(BASE, 'cases.json'));
  const thin = jsonInput(path.join(BASE, 'operations-global-ids.json'));
  const lexical = jsonInput(path.join(BASE, 'lexical-index.json'));
  const deployed = jsonInput(path.join(EVIDENCE, 'before-runtime-routes.json'));
  for (const [name, value] of Object.entries({ files, operations, units, jobs, cases, thin, lexical, deployed })) {
    if (!Array.isArray(value)) throw new Error('Expected JSON array: ' + name);
  }
  const d = summary.exact_denominators ?? {}, sem = summary.semantic_reading ?? {};
  const nonIam = files.filter(f => f.module !== 'IAM'), iam = files.filter(f => f.module === 'IAM');
  details.main_generated_at = summary.generated_at;
  check(summary.source_commit === '190ee518fa6a6a109241bcc2c8033b7f05e0a0c4', 'BASELINE_COMMIT', 'summary', summary.source_commit);
  check(summary.deployed_commit === 'feeb236fe23cd2d9601058e716d24a3aef5d48b2', 'DEPLOYED_COMMIT', 'summary', summary.deployed_commit);
  for (const [actual, expected, name] of [[files.length,1082,'all sources'],[nonIam.length,934,'non-IAM sources'],[iam.length,148,'delegated IAM'],[operations.length,531,'operations'],[deployed.length,453,'recorded routes']]) {
    check(actual === expected, 'FIXED_DENOMINATOR', name, { actual, expected });
  }
  unique(files, 'path', 'source-files');
  for (const f of files) {
    if (!check(typeof f.path === 'string' && /^backend\/(app|routes|config|bootstrap)\/.+\.php$/.test(f.path) && !f.path.split('/').includes('..'), 'SOURCE_PATH_ALLOWLIST', 'source-files', f.path)) continue;
    const absolute = path.resolve(ROOT, f.path); safeRegular(absolute);
    const bytes = fs.readFileSync(absolute), sha256 = hash(bytes), count = lineCounts(bytes);
    check(sha256 === f.sha256, 'CURRENT_SOURCE_SHA256', f.path, { expected: f.sha256, actual: sha256 });
    if (f.bytes !== undefined) check(bytes.length === f.bytes, 'CURRENT_SOURCE_BYTES', f.path, { expected: f.bytes, actual: bytes.length });
    if (f.module !== 'IAM') check(f.lines === count.review, 'ACTUAL_REVIEW_LINE_COUNT', f.path, { expected: f.lines, actual: count.review, physical: count.physical });
    const item = { path: f.path, sha256, bytes: bytes.length, actual_physical_lines: count.physical, actual_review_lines_excluding_trailing_blank: count.review,
      module: f.module, category: f.category, main_claim: f.module === 'IAM' ? 'HASH_ONLY_DELEGATED' : f.reading?.read_mode ?? 'MISSING' };
    sourceAudit.push(item); sourceActual.set(f.path, { ...item, absolute, file: f });
  }
  const docs = new Map();
  const documentNames = new Set([...(sem.records ?? []), ...files.flatMap(f => (f.reading?.provenance ?? []).map(p => p.document)), '../iam/source-files.json', '../data/source-files.json']);
  for (const name of documentNames) {
    if (!OWNER_DOCS.has(name)) { err('UNKNOWN_OR_CIRCULAR_OWNER_DOCUMENT', 'provenance', name); continue; }
    const data = jsonInput(path.resolve(BASE, name));
    const records = ownerRecords(data), byPath = new Map();
    for (const r of records) { const list = byPath.get(r.raw.path) ?? []; list.push(r); byPath.set(r.raw.path, list); }
    docs.set(name, { data, records, byPath });
  }
  const validFull = new Map(), coverage = []; let totalCovered = 0, originalNoteLiteralJoins = 0;
  for (const f of nonIam) {
    const n = sourceActual.get(f.path)?.actual_review_lines_excluding_trailing_blank, r = f.reading ?? {}, at = errors.length;
    check(sourceActual.get(f.path)?.sha256 === f.sha256, 'CURRENT_SOURCE_NOT_THIS_FULL_CLAIM', f.path, f.sha256);
    check(r.path === f.path && r.sha256 === f.sha256 && r.line_count === n, 'READING_IDENTITY', f.path, { path: r.path, sha256: r.sha256, line_count: r.line_count, actual: n });
    check(r.read_mode === 'FULL_SEMANTIC' && r.semantic_status === 'FULL_SEMANTIC_COMPLETE', 'NOT_RAW_FULL_MAIN_CLAIM', f.path, r.read_mode);
    const covered = ranges(r.covered_lines, n);
    check(continuous(covered, n), 'NONPOSITIVE_GAPPED_OR_OUT_OF_BOUNDS_FULL_RANGE', f.path, r.covered_lines);
    check(Array.isArray(r.remaining_lines) && r.remaining_lines.length === 0, 'REMAINING_LINES', f.path, r.remaining_lines);
    check(strings(r.review_notes).length > 0 && strings(r.reviewer).length > 0, 'MISSING_MAIN_NOTES_OR_REVIEWER', f.path, null);
    check(r.runtime_status === 'NOT_TESTED', 'SOURCE_RUNTIME_STATUS', f.path, r.runtime_status);
    const provenance = r.provenance;
    check(Array.isArray(provenance) && provenance.length > 0, 'MISSING_PROVENANCE', f.path, null);
    const baseMetadataValid = errors.length === at;
    const actualRanges = [], actualNotes = [], links = [];
    for (const p of Array.isArray(provenance) ? provenance : []) {
      const pr = ranges(p.covered_lines, n), candidates = docs.get(p.document)?.byPath.get(f.path) ?? [];
      check(Boolean(pr) && strings(p.review_notes).length > 0 && strings(p.reviewer).length > 0, 'PROVENANCE_FIELDS', f.path, p.document);
      const match = candidates.find(({ raw }) => raw.sha256 === f.sha256 && explicitSemantic(raw) && mode(raw) === p.raw_mode &&
        same(ranges(rawRanges(raw), n), pr) && strings(notes(raw)).length > 0 && !(p.document === '../data/source-files.json' && raw.semantic_status === 'FULL_SEMANTIC_COMPLETE_BY_PEER'));
      if (!match) { err('NO_ACTUAL_ORIGINAL_NOTE_RANGE_HASH_AND_MODE', f.path, { document: p.document, mode: p.raw_mode, ranges: p.covered_lines }); continue; }
      const literalNotesMatch = same(strings(p.review_notes), strings(notes(match.raw)));
      const isGenericFallback = strings(p.review_notes).some(note => note.trim() === 'Peer human FULL_OBSERVED record; use the linked authoritative semantic report for conclusions.');
      check(literalNotesMatch, 'PROVENANCE_NOTES_NOT_ACTUAL_ORIGINAL_LITERAL', f.path, { document: p.document, record: match.pointer });
      check(!isGenericFallback, 'MERGER_GENERIC_FALLBACK_NOT_AN_ORIGINAL_NOTE', f.path, p.document);
      if (!literalNotesMatch || isGenericFallback) continue;
      originalNoteLiteralJoins++;
      actualRanges.push(...pr); actualNotes.push(...strings(notes(match.raw)));
      links.push({ document: p.document, record: match.pointer, raw_mode: mode(match.raw), range: pr, original_note_present: true,
        original_reviewer: match.raw.reviewer ?? match.raw.semantic_reviewer ?? match.raw.semantic_review?.reviewer ?? docs.get(p.document).data.reviewer ?? docs.get(p.document).data.owner_agent ?? null });
    }
    const originalUnion = union(actualRanges);
    check(continuous(originalUnion, n) && actualNotes.length > 0, 'ORIGINAL_PROVENANCE_NOT_FULL', f.path, originalUnion);
    // A bad redundant provenance link remains an error, but does not erase a real
    // independent owner FULL record. Missing sole-owner notes still prevent FULL.
    const valid = baseMetadataValid && continuous(originalUnion, n) && actualNotes.length > 0;
    if (valid) { validFull.set(f.path, originalUnion); totalCovered += n; }
    coverage.push({ path: f.path, lines: n, metadata_claim_validated: valid, all_provenance_links_validated: errors.length === at,
      original_continuous_coverage: originalUnion, owner_links: links });
  }
  const ia = docs.get('../iam/source-files.json'), iamCoverage = [];
  for (const f of iam) {
    const actual = sourceActual.get(f.path), entries = ia?.byPath.get(f.path) ?? [];
    const raw = entries.find(x => x.raw.sha256 === f.sha256 && x.raw.sha256 === actual?.sha256)?.raw, nested = raw?.semantic_review;
    const ownerN = raw?.lines, nVerified = ownerN === actual?.actual_physical_lines || ownerN === actual?.actual_review_lines_excluding_trailing_blank;
    const personalRawFull = raw?.human_review === 'FULL_OBSERVED' && continuous(ranges(raw.observed_line_ranges, ownerN), ownerN);
    const collaboratorRawFull = nested?.path === f.path && nested?.lines === ownerN && nested?.mode === 'COLLABORATOR_FULL_OBSERVED' && nested.raw_literal_full_observed === true && nested.sha256 === f.sha256 &&
      continuous(ranges(nested.observed_line_ranges, ownerN), ownerN);
    const notePresent = strings(notes(raw ?? {})).length > 0;
    const full = Boolean(raw && nVerified && (personalRawFull || collaboratorRawFull) && notePresent);
    check(f.reading?.semantic_status === 'DELEGATED_NOT_CLAIMED', 'IAM_MAIN_MUST_REMAIN_DELEGATED', f.path, f.reading);
    if (!raw || !nVerified) err('IAM_ORIGINAL_SHA_OR_ACTUAL_LINE_COUNT', f.path, { owner_lines: ownerN, actual: actual?.actual_review_lines_excluding_trailing_blank });
    iamCoverage.push({ path: f.path, main: 'HASH_ONLY_DELEGATED', owner_raw_mode: raw?.human_review ?? null,
      nested_owner_mode: nested?.mode ?? null, actual_line_count_verified: nVerified, outside_raw_full_metadata_validated: full,
      source: '../iam/source-files.json', reviewer: nested?.reviewer ?? null, owner_lines: ownerN,
      owner_ranges: personalRawFull ? raw.observed_line_ranges : collaboratorRawFull ? nested.observed_line_ranges : [],
      reason_if_not_full: full ? null : 'No qualifying literal raw FULL+currentSHA+continuous actual ranges+original note; definition/caller completion is not literal FULL.' });
    if (actual) actual.outside_iam_raw_full = full;
  }
  const globals = deployed.flatMap(row => String(row.method).split('|').map(method => ({
    method, route: '/' + String(row.uri).replace(/^\//, ''), action: row.action, name: row.name,
  }))).sort((a, b) => (a.method + ' ' + a.route) < (b.method + ' ' + b.route) ? -1 : (a.method + ' ' + a.route) > (b.method + ' ' + b.route) ? 1 : 0)
    .map((row, i) => ({ ...row, id: 'R26-API-' + String(i + 1).padStart(4, '0'), key: row.method + ' ' + row.route }));
  unique(globals, 'key', 'independent canonical'); check(globals.length === 650, 'CANONICAL_650', 'recorded routes', globals.length);
  const globalMap = new Map(globals.map(row => [row.id, row]));
  const backend = globals.filter(row => !String(row.action).includes('App\\Modules\\IAM\\'));
  check(backend.length === 531, 'CANONICAL_NON_IAM_531', 'canonical', backend.length);
  const opMap = new Map(operations.map(o => [o.id, o])), unitMap = new Map(units.map(u => [u.id, u]));
  const caseMap = new Map(cases.map(c => [c.id, c])), jobMap = new Map(jobs.map(j => [j.id, j]));
  const referenceJoins = { arrays_checked: 0, api_references: 0, unit_references: 0, case_references: 0, unknown_or_malformed: 0 };
  function refArray(row, key, known, kind, where, required = false) {
    if (row[key] === undefined && !required) return;
    referenceJoins.arrays_checked++;
    if (!check(Array.isArray(row[key]), 'REFERENCE_FIELD_NOT_ARRAY', where, key)) { referenceJoins.unknown_or_malformed++; return; }
    for (const id of row[key]) {
      referenceJoins[kind + '_references']++;
      if (!check(typeof id === 'string' && known.has(id), 'UNKNOWN_OR_MALFORMED_' + kind.toUpperCase() + '_REFERENCE', where + '.' + key, id)) referenceJoins.unknown_or_malformed++;
    }
  }
  for (const row of files) refArray(row, 'operation_ids', globalMap, 'api', row.path);
  for (const row of operations) refArray(row, 'unit_ids', unitMap, 'unit', row.id, true);
  for (const row of units) {
    refArray(row, 'api_ids', globalMap, 'api', row.id, true);
    refArray(row, 'case_ids', caseMap, 'case', row.id, true);
  }
  for (const row of jobs) {
    refArray(row, 'api_ids', globalMap, 'api', row.id, true);
    refArray(row, 'unit_ids', unitMap, 'unit', row.id, true);
  }
  for (const row of cases) {
    for (const key of ['api_ids', 'execution_api_ids', 'related_api_ids', 'executed_api_ids']) refArray(row, key, globalMap, 'api', row.id, true);
    refArray(row, 'unit_ids', unitMap, 'unit', row.id, true);
  }
  for (const [group, rows] of Object.entries({ risks: summary.unverified_source_risks ?? [], flows: summary.business_closed_loops ?? [],
    additional_units: summary.semantic_additional_business_units ?? [], semantic_jobs: summary.semantic_job_details ?? [] })) {
    for (const [index, row] of rows.entries()) refArray(row, 'api_ids', globalMap, 'api', 'summary.' + group + '[' + index + ']');
  }
  const duplicates = {
    operations: unique(operations,'id','operations'), operation_keys: unique(operations,'key','operation keys'),
    units: unique(units,'id','units'), unit_keys: unique(units,'key','unit keys'), cases: unique(cases,'id','cases'),
    jobs: unique(jobs,'id','jobs'), job_source_identity: unique(jobs,j => [j.source?.path,j.class,j.type].join('|'),'job source identity'),
    thin: unique(thin,'id','thin canonical IDs'), lexical_paths: unique(lexical,'path','lexical paths'),
  };
  check(thin.length === globals.length, 'THIN_CANONICAL_COUNT', 'thin', thin.length);
  for (const row of thin) { const g = globalMap.get(row.id); check(g && row.method === g.method && (row.route ?? row.path) === g.route && row.action === g.action, 'THIN_NOT_INDEPENDENT_CANONICAL', row.id, row); }
  let aliases = 0;
  for (const op of operations) {
    const g = globalMap.get(op.id);
    check(g && op.method === g.method && op.route === g.route && op.key === g.key && backend.some(x => x.id === op.id), 'OP_CANONICAL_ID_METHOD_PATH', op.id, op.key);
    check(op.status === 'NOT_TESTED', 'OPERATION_STATUS', op.id, op.status);
    check(op.runtime_evidence?.proof === 'REGISTERED_ROUTE_ONLY_NOT_HTTP_EXECUTION' && op.runtime_evidence?.sha256 === manifest.find(x => x.path.endsWith('/before-runtime-routes.json'))?.sha256,
      'REGISTERED_ROUTE_METADATA_EXCEPTION', op.id, op.runtime_evidence);
    if (op.method === 'HEAD') { aliases++; const get = globals.find(x => x.method === 'GET' && x.route === op.route); check(op.transport_alias === true && op.alias_of === get?.id && opMap.has(get?.id), 'HEAD_ALIAS', op.id, op.alias_of); }
    else check(op.transport_alias === false && op.alias_of === null, 'NON_HEAD_ALIAS', op.id, op.alias_of);
  }
  check(aliases === 165 && operations.length - aliases === 366, 'BACKEND_ALIAS_DENOMINATORS', 'operations', { aliases, explicit: operations.length - aliases });
  const backendSet = new Set(backend.map(x => x.id));
  check(operations.every(x => backendSet.has(x.id)) && backend.every(x => opMap.has(x.id)), 'COMPLETE_BACKEND_CANONICAL_JOIN', 'operations', null);
  const methodIndex = new Map(); let methodRefs = 0, methodBoundsValid = 0, methodFullCovered = 0;
  const lexicalKinds = {};
  for (const row of lexical) {
    const actual = sourceActual.get(row.path);
    check(actual && actual.module !== 'IAM' && row.sha256 === actual.sha256 && row.lines === actual.actual_review_lines_excluding_trailing_blank, 'LEXICAL_SOURCE_IDENTITY', row.path, row.sha256);
    for (const cls of row.classes ?? []) lexicalKinds[cls.kind] = (lexicalKinds[cls.kind] ?? 0) + 1;
    for (const method of row.methods ?? []) {
      methodRefs++; const a = method.start_line, b = method.end_line;
      const bounded = Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a && b <= actual?.actual_review_lines_excluding_trailing_blank;
      if (check(bounded, 'LEXICAL_METHOD_ACTUAL_BOUNDS', row.path, { class: method.class, method: method.name, a, b })) methodBoundsValid++;
      if (bounded && contained(validFull.get(row.path), a, b)) methodFullCovered++;
      const key = row.path + '|' + method.class + '@' + method.name;
      const list = methodIndex.get(key) ?? []; list.push(method); methodIndex.set(key, list);
    }
  }
  check(methodRefs === d.lexical_methods_including_constructors_and_interfaces && methodRefs === 3704, 'LEXICAL_METHOD_DENOMINATOR', 'lexical', methodRefs);
  let unitBounds = 0, unitExactLexical = 0, unitFullCoverage = 0;
  for (const u of units) {
    check(u.status === 'NOT_TESTED', 'UNIT_STATUS', u.id, u.status);
    const s = u.source ?? {}, actual = sourceActual.get(s.path), a = s.start_line, b = s.end_line;
    const bounded = actual && Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a && b <= actual.actual_review_lines_excluding_trailing_blank;
    if (check(bounded, 'UNIT_SOURCE_ACTUAL_BOUNDS', u.id, s)) unitBounds++;
    const exact = (methodIndex.get(s.path + '|' + s.class + '@' + s.method) ?? []).some(m => m.start_line === a && m.end_line === b);
    if (check(exact && u.key === s.class + '@' + s.method, 'UNIT_NOT_EXACT_LEXICAL_METHOD', u.id, s)) unitExactLexical++;
    if (check(bounded && contained(validFull.get(s.path), a, b), 'UNIT_NOT_COVERED_BY_ACTUAL_OWNER_FULL_METADATA', u.id, s)) unitFullCoverage++;
    for (const cid of u.case_ids ?? []) { const c = caseMap.get(cid); check(c && c.unit_ids?.includes(u.id), 'UNIT_CASE_BACKLINK', u.id, cid); }
  }
  let staticEdges = 0, staticEdgeBounds = 0;
  for (const o of operations) for (const s of o.service_chain ?? []) {
    staticEdges++; const actual = sourceActual.get(s.path), a = s.start_line, b = s.end_line;
    if (check(actual && Number.isInteger(a) && Number.isInteger(b) && a >= 1 && b >= a && b <= actual.actual_review_lines_excluding_trailing_blank, 'STATIC_SERVICE_EDGE_BOUNDS', o.id, s)) staticEdgeBounds++;
  }
  let jobSourceJoins = 0;
  for (const j of jobs) {
    check(j.status === 'NOT_TESTED' && emptyObservation(j.runtime_schedule_or_delivery_evidence), 'JOB_STATUS_OR_DELIVERY', j.id, j.runtime_schedule_or_delivery_evidence);
    const actual = sourceActual.get(j.source?.path);
    if (check(actual && j.source.sha256 === actual.sha256 && j.source.lines === actual.actual_review_lines_excluding_trailing_blank,
      'JOB_SOURCE_CURRENT_SHA_AND_ACTUAL_LINES', j.id, j.source)) jobSourceJoins++;
  }
  const runtime = { executed_api_id_count: 0, nonempty_actual_or_runtime_fields: 0, registered_route_metadata_objects: 0, confirmed_defect_claims: 0 };
  const corpus = { summary, files, operations, units, jobs, cases };
  for (const [name, data] of Object.entries(corpus)) walk(data, (key, value, pointer) => {
    if (typeof value === 'string') {
      for (const id of value.match(/\bR26-API-[0-9]{4}\b/g) ?? []) check(globalMap.has(id), 'UNKNOWN_API_ID', name + pointer, id);
      if (/^R26-BE-[0-9]{4}$/.test(value)) check(unitMap.has(value), 'UNKNOWN_UNIT_ID', name + pointer, value);
      if (/^TC26-BE-[0-9]{4}$/.test(value)) check(caseMap.has(value), 'UNKNOWN_CASE_ID', name + pointer, value);
      if (/^R26-JOB-[0-9]{4}$/.test(value)) check(jobMap.has(value), 'UNKNOWN_JOB_ID', name + pointer, value);
    }
    if (key === 'confirmed_defect' && value === true) { runtime.confirmed_defect_claims++; err('CONFIRMED_BUG_NOT_ALLOWED', name + pointer, true); }
    if (key === 'executed_api_ids') runtime.executed_api_id_count += Array.isArray(value) ? value.length : 1;
    const actualKey = /^(actual|actual_result|actual_response|actual_http_status|actual_db_effects|actual_executions|executed_api_ids|executed_unit_ids|executed_case_ids|executed_job_ids|execution_results|runtime_checks|runtime_observations|http_observations|runtime_records)$/.test(key);
    if (actualKey && !emptyObservation(value)) { runtime.nonempty_actual_or_runtime_fields++; err('NONEMPTY_TRUE_EXECUTION_FIELD', name + pointer, value); }
    if (key === 'runtime_evidence') {
      if (value?.proof === 'REGISTERED_ROUTE_ONLY_NOT_HTTP_EXECUTION') runtime.registered_route_metadata_objects++;
      else if (!emptyObservation(value)) { runtime.nonempty_actual_or_runtime_fields++; err('NONEMPTY_RUNTIME_EVIDENCE', name + pointer, value); }
    }
  });
  for (const c of cases) {
    check(c.status === 'NOT_TESTED' && c.execution_readiness === 'NOT_STARTED', 'CASE_EXECUTION_STATUS', c.id, { status: c.status, readiness: c.execution_readiness });
    check(Array.isArray(c.executed_api_ids) && c.executed_api_ids.length === 0, 'CASE_ACTUAL_EXECUTED_IDS', c.id, c.executed_api_ids);
    for (const id of c.unit_ids ?? []) check(unitMap.get(id)?.case_ids?.includes(c.id), 'CASE_UNIT_BACKLINK', c.id, id);
    const selected = c.execution_api_ids ?? c.api_ids ?? [];
    if (c.type === 'NORMAL') for (const id of selected) {
      const op = opMap.get(id), contract = op?.expected?.contract;
      if (op?.expected?.no_success_claim === true && /retired|always\s*404/i.test(contract?.summary ?? '')) planningWarnings.push({
        code: 'RETIRED_404_SELECTED_BY_POSITIVE_CASE', case_id: c.id, api_id: id, interface: op.key, status: 'UNVERIFIED_PLAN_METADATA_ONLY',
        source_contract: { path: contract.path, line: contract.line, summary: contract.summary, responses: contract.responses },
        source_controller: op.controller, selected_api_ids: selected, actual_executed_api_ids: c.executed_api_ids,
        case_title: c.title, expected_http_status: c.expected?.http_status ?? null, request: c.request,
        risk: 'Generic NORMAL/succeeds case selects an intentionally retired 404 surface with no success response. Discovering prerequisites or accepting 404 cannot make it a positive business test; use an independently authorized current owning operation for any future fixture. No runtime failure or formal BUG is asserted.',
      });
    }
  }
  details.planning_scan_completed = true;
  const risks = summary.unverified_source_risks ?? [], flows = summary.business_closed_loops ?? [];
  for (const r of risks) check(r.status === 'UNVERIFIED' && r.confirmed_defect === false, 'RISK_NOT_UNVERIFIED_METADATA', r.id, { status: r.status, confirmed: r.confirmed_defect });
  for (const row of [...flows, ...(summary.semantic_additional_business_units ?? []), ...(summary.semantic_job_details ?? [])]) check(row.status === 'NOT_TESTED', 'SEMANTIC_PLAN_RUNTIME_STATUS', row.id ?? row.name ?? row.ability, row.status);
  const schedules = jobs.reduce((n, j) => n + (j.scheduler_registration?.length ?? 0), 0);
  for (const [actual, expected, name] of [[files.length,d.production_php_all_app_routes_config_bootstrap,'source denominator'],[nonIam.length,d.non_iam_php_full_bytes_and_lexical_index,'non-IAM denominator'],[iam.length,d.delegated_iam_php,'IAM denominator'],[globals.length,d.deployed_method_paths_all,'canonical denominator'],[operations.length,d.backend_method_paths,'operation denominator'],[units.length,d.business_boundary_units,'unit denominator'],[jobs.length,d.scheduled_or_manual_or_queued_inventory,'job denominator'],[cases.length,d.cases,'case denominator'],[totalCovered,sem.actual_semantic_lines,'semantic line denominator'],[schedules,d.source_scheduled_commands,'scheduler denominator']]) {
    check(actual === expected, 'SUMMARY_DENOMINATOR_MISMATCH', name, { actual, expected });
  }
  check(validFull.size === 934 && sem.full_semantic_files === 934 && sem.partial_semantic_files === 0 && sem.pending_or_pattern_only_files === 0 && sem.complete === true,
    '934_FULL_ORIGINAL_METADATA_COMPLETION', 'summary.semantic_reading', { independently_validated: validFull.size, claimed: sem });
  check(summary.all_execution_status === 'NOT_TESTED' && d.runtime_positive_or_negative_checks_run_by_this_agent === 0 && summary.case_readiness?.not_started === cases.length, 'SUMMARY_RUNTIME_ZERO', 'summary', null);
  check(summary.inventory_completion === 'NON_IAM_SOURCE_REVIEW_COMPLETE_RUNTIME_NOT_TESTED', 'MAIN_COMPLETION_LABEL', 'summary.inventory_completion', summary.inventory_completion);
  check(d.not_tested_operations === operations.length && d.not_tested_units === units.length && d.not_tested_cases === cases.length, 'SUMMARY_NOT_TESTED_DENOMINATORS', 'summary', null);
  const dataRows = docs.get('../data/source-files.json')?.data?.migrations ?? [];
  const dataPaths = new Set(dataRows.map(r => r.path).filter(p => typeof p === 'string'));
  const mainPaths = new Set(files.map(r => r.path)), overlap = [...dataPaths].filter(p => mainPaths.has(p));
  const allPaths = new Set([...mainPaths, ...dataPaths]);
  details.pathset_union = { scope: 'JSON path membership only; other Data migration bytes not read by this checker',
    main_1082: mainPaths.size, data_migrations: dataPaths.size, intersection: overlap, union: allPaths.size,
    prior_expected_union: 1218, prior_expected_status: 'WITHDRAWN_BY_LEAD_AND_DATA',
    accepted_definition: { main_source_paths: 1082, data_migration_paths: 137, intersection: 0, union: 1219 },
    independently_matches_accepted_definition: mainPaths.size === 1082 && dataPaths.size === 137 && overlap.length === 0 && allPaths.size === 1219,
    main_paths: [...mainPaths].sort(), data_migration_paths: [...dataPaths].sort(),
    iam_owner_non_main_migration_paths: (ia?.records ?? []).map(r => r.raw.path).filter(p => /^backend\/database\/migrations\/.+\.php$/.test(p) && !mainPaths.has(p)),
    iam_owner_scope_data_migration_overlap: [...dataPaths].filter(p => ia?.byPath.has(p)) };
  if (mainPaths.size !== 1082 || dataPaths.size !== 137 || overlap.length !== 0 || allPaths.size !== 1219) warn('DATA_UNION_ACCEPTED_DEFINITION_DIFFERS_FROM_CURRENT_PATHSETS', 'pathset union', {
    main: mainPaths.size, data: dataPaths.size, intersection: overlap, actual_union: allPaths.size, accepted_definition: 1219,
    disposition: 'Independently computed membership differs from the accepted definition; preserve actual members and never fabricate overlap.' });
  details.counts = { sources: files.length, current_source_sha256_verified: sourceAudit.filter(x => sourceActual.get(x.path).file.sha256 === x.sha256).length,
    actual_line_counts_calculated: sourceAudit.length, non_iam: nonIam.length, delegated_iam: iam.length,
    independently_validated_non_iam_full_metadata: validFull.size, covered_non_iam_lines: totalCovered,
    non_iam_files_all_provenance_links_validated: coverage.filter(r => r.all_provenance_links_validated).length,
    external_iam_literal_raw_full_metadata: iamCoverage.filter(r => r.outside_raw_full_metadata_validated).length,
    external_iam_not_literal_raw_full: iamCoverage.filter(r => !r.outside_raw_full_metadata_validated).length,
    canonical_routes: deployed.length, canonical_method_paths: globals.length, non_iam_operations: operations.length,
    explicit_non_iam_operations: operations.length - aliases, head_aliases: aliases, units: units.length, jobs: jobs.length, schedules,
    cases: cases.length, not_tested_cases: cases.filter(c => c.status === 'NOT_TESTED').length,
    unverified_risks: risks.length, confirmed_business_bugs_reported: runtime.confirmed_defect_claims,
    personally_new_semantic_php_reads_by_checker: 0, business_runtime_checks_by_checker: 0 };
  details.method_coverage = { units: { total: units.length, actual_bounds_valid: unitBounds, exact_existing_lexical_method: unitExactLexical, owner_original_full_ranges_contain_method: unitFullCoverage },
    raw_lexical: { files: lexical.length, methods: methodRefs, actual_bounds_valid: methodBoundsValid, owner_original_full_ranges_contain_method: methodFullCovered },
    static_service_chain_edges: { total: staticEdges, actual_bounds_valid: staticEdgeBounds, source_only_not_runtime_call_trace_or_object_authorization: true } };
  details.breakdowns = { source_category: tally(files,f => f.category), non_iam_category: tally(nonIam,f => f.category), lexical_class_kinds: lexicalKinds,
    source_modules: tally(files,f => f.module), unit_types: tally(units,u => u.type), case_types: tally(cases,c => c.type), case_runnable: tally(cases,c => c.runnable),
    note: 'Categories/class/trait/provider/model metadata come from existing source-file/lexical JSON; parsing or hashing is never promoted to semantic FULL or business closure.' };
  details.duplicates = duplicates; details.runtime = runtime;
  details.explicit_known_id_array_joins = referenceJoins;
  details.jobs_source_current_hash_and_line_joins = { total: jobs.length, validated: jobSourceJoins };
  details.non_iam_owner_coverage = coverage; details.external_iam_owner_coverage = iamCoverage;
  details.non_iam_original_note_literal_joins = { validated: originalNoteLiteralJoins, generic_fallback_accepted: 0,
    rule: 'Flattened provenance notes exactly equal their matched actual original note literals, in addition to current SHA/ranges/mode.' };
  details.org_0517_current = { operation: globals.find(r => r.id === 'R26-API-0517'),
    positive_cases: cases.filter(c => c.type === 'NORMAL' && (c.execution_api_ids ?? c.api_ids ?? []).includes('R26-API-0517')).map(c => c.id),
    planned_cases: cases.filter(c => (c.execution_api_ids ?? c.api_ids ?? []).includes('R26-API-0517')).map(c => ({ id: c.id, type: c.type, status: c.status, readiness: c.execution_readiness, expected_http_status: c.expected?.http_status ?? null, actual_executed_api_ids: c.executed_api_ids })) };
  details.historical_schema_observations = [{
    code: 'ORG_0517_OLD_POSITIVE_PLAN_OBSERVED_BEFORE_FIRST_CHECKER_RUN', api_id: 'R26-API-0517', case_id: 'TC26-BE-1379',
    evidence_kind: 'Read-only Node JSON schema inspection; actual tool stdout retained in the agent conversation, not a prior checker warning or runtime execution.',
    source_main_generated_at: '2026-12-25T19:41:28.822Z', observed_at: null, input_snapshot_sha256: null,
    checksum_limitation: 'The earlier schema inspection did not seal a checksum; this historical observation is explicitly not a cryptographically sealed current validation input.',
    observation: { type: 'NORMAL', title: 'Canonical operation succeeds under exact approved prerequisites',
      expected_http_status: null, selected_api_ids: ['R26-API-0517'], actual_executed_api_ids: [],
      request_required_fields: ['code', 'name', 'type'], contract_summary: 'Retired organization-unit creation route (always 404)',
      contract_responses: ['401', '403', '404', '419', '422', '500'], success_statuses: [] },
    current_disposition: details.org_0517_current.positive_cases.length === 0 && details.org_0517_current.planned_cases.some(c => c.expected_http_status === 404)
      ? 'RESOLVED_IN_CURRENT_PLAN_METADATA_NOT_RUNTIME_VERIFIED' : 'NOT_RESOLVED_IN_CURRENT_PLAN_METADATA',
  }];
  details.preexisting_source_inventory_gates_not_rerun = summary.gates;
  for (const [absolute, { item }] of metadataInputs) check(hash(fs.readFileSync(absolute)) === item.sha256, 'INPUT_CHANGED_DURING_CHECK', item.path, item.sha256);
  for (const actual of sourceActual.values()) check(hash(fs.readFileSync(actual.absolute)) === actual.sha256, 'SOURCE_CHANGED_DURING_CHECK', actual.path, actual.sha256);
} catch (e) { err('CHECKER_INPUT_OR_SCHEMA_FAILURE', 'independent checker', String(e?.stack ?? e)); }

const warningKey = w => [w.code, w.case_id, w.api_id].join(':');
const currentKeys = new Set(planningWarnings.map(warningKey));
const historical = new Map((previous?.planning_history ?? []).map(w => [warningKey(w), w]));
for (const w of planningWarnings) {
  const prior = historical.get(warningKey(w));
  historical.set(warningKey(w), { ...w, first_seen_at: prior?.first_seen_at ?? started, last_seen_at: started, current_disposition: 'OPEN_CURRENT_METADATA' });
}
for (const [key, w] of historical) if (!currentKeys.has(key)) historical.set(key, { ...w,
  current_disposition: details.planning_scan_completed ? 'RESOLVED_IN_CURRENT_METADATA_NOT_RUNTIME_VERIFIED' : 'NOT_RECHECKED_INPUT_FAILURE', last_checked_at: started });
const metadataWarningHistory = new Map((previous?.metadata_warning_history ?? []).map(w => [w.code + ':' + w.where, w]));
for (const w of previous?.warnings ?? []) if (!metadataWarningHistory.has(w.code + ':' + w.where)) metadataWarningHistory.set(w.code + ':' + w.where,
  { ...w, first_recorded_at: previous.generated_at ?? null, first_recorded_main_generated_at: previous.main_generated_at ?? null });
for (const [key, w] of metadataWarningHistory) if (w.code === 'DATA_UNION_EXPECTATION_DIFFERS_FROM_CURRENT_PATHSETS' && details.pathset_union?.independently_matches_accepted_definition) {
  metadataWarningHistory.set(key, { ...w, current_disposition: 'PRIOR_1218_EXPECTATION_WITHDRAWN_ACTUAL_1219_ACCEPTED_BY_LEAD_AND_DATA', last_checked_at: started });
}
const report = {
  schema_version: 1, round: 'R26_20261225_feeb236f', reviewer: 'backend-inventory/payroll-talent-semantic',
  started_at: started, generated_at: new Date().toISOString(), timezone: 'Asia/Shanghai',
  status: errors.length ? 'INVALID_METADATA_ONLY' : 'VALIDATED_METADATA_ONLY',
  semantic_attestation: 'Independent JSON/hash/range/provenance consistency only. All semantic PHP review claims remain attributed to original owners; this checker performed zero new personal semantic reads.',
  runtime_attestation: 'No PHP, parent builder/merger, subprocess, API/DB/browser, business test/CLI or gate executed. Registered-route evidence objects and historical inventory-only gates are not HTTP/business execution.',
  scope: { writes_only: [relative(SELF), relative(OUTPUT)], production_code_changes: 0, permission_or_schema_changes: 0,
    not_tested_business_status_preserved: true, no_formal_bug_claim_by_checker: true, not_a_business_gate_pass: true,
    line_count_convention: 'physical lines exclude only a final separator; semantic-review N additionally excludes trailing whitespace-only lines; both are computed from each current source buffer.' },
  input_manifest: manifest, checker_sha256: hash(fs.readFileSync(SELF)), source_current_hash_and_line_audit: sourceAudit,
  ...details, error_count: errors.length, warning_count: warnings.length, planning_warning_count: planningWarnings.length,
  errors, warnings, planning_warnings: planningWarnings, planning_history: [...historical.values()],
  metadata_warning_history: [...metadataWarningHistory.values()],
  run_history: [...(previous?.run_history ?? []), { started_at: started, main_generated_at: details.main_generated_at ?? null,
    input_summary_sha256: manifest.find(x => x.path.endsWith('/backend/summary.json'))?.sha256 ?? null,
    counts: details.counts ?? null, error_count: errors.length, warning_count: warnings.length, planning_warning_count: planningWarnings.length }],
};
if (path.resolve(OUTPUT) !== path.join(BASE, 'independent-metadata-verification.json')) throw new Error('Unexpected output path.');
fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ status: report.status, main_generated_at: details.main_generated_at, counts: details.counts,
  method_coverage: details.method_coverage, error_count: errors.length, warning_count: warnings.length,
  planning_warning_count: planningWarnings.length, errors, warnings,
  planning_warnings: planningWarnings.map(w => ({ code: w.code, api_id: w.api_id, case_id: w.case_id, expected_http_status: w.expected_http_status })),
  output: relative(OUTPUT), report_sha256: hash(fs.readFileSync(OUTPUT)) }, null, 2));
process.exitCode = errors.length ? 1 : 0;
