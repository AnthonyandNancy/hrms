"""Validate only Payroll/Talent evidence metadata; never execute application code."""
import hashlib
import json
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[5]
REPORT = BASE / 'payroll-talent-semantic.json'
data = json.loads(REPORT.read_text(encoding='utf-8'))
operations = {row['id']: row for row in json.loads((BASE / 'operations-global-ids.json').read_text(encoding='utf-8'))}
errors = []
cache = {}

def fail(message):
    errors.append(message)

def source(path):
    if path not in cache:
        file = ROOT / path
        if not file.is_file():
            fail('Missing source: ' + path)
            cache[path] = None
        else:
            raw = file.read_bytes()
            cache[path] = {'sha256': hashlib.sha256(raw).hexdigest(), 'line_count': len(raw.decode('utf-8').splitlines())}
    return cache[path]

def partitions(row):
    actual = source(row['path'])
    if actual is None:
        return set(), set()
    if any(row[key] != actual[key] for key in ['sha256', 'line_count']):
        fail('Hash/line drift: ' + row['path'])
    parts = []
    for key in ['covered_lines', 'remaining_lines']:
        result = set()
        for interval in row[key]:
            start, end = interval['from'], interval['to']
            if not 1 <= start <= end <= actual['line_count']:
                fail('Invalid ' + key + ': ' + row['path'] + ' ' + str(interval))
            expanded = set(range(start, end + 1))
            if result & expanded:
                fail('Overlapping ' + key + ': ' + row['path'])
            result.update(expanded)
        parts.append(result)
    covered, remaining = parts
    if covered & remaining or covered | remaining != set(range(1, actual['line_count'] + 1)):
        fail('Invalid complete partition: ' + row['path'])
    if row['read_mode'].startswith('FULL_SEMANTIC') and (len(covered) != actual['line_count'] or remaining):
        fail('False FULL coverage: ' + row['path'])
    if row['read_mode'].startswith('LEXICAL') and covered:
        fail('Lexical membership counted as semantic coverage: ' + row['path'])
    return covered, remaining

files = {}
modes = Counter()
covered_total = remaining_total = total_lines = 0
for row in data['files']:
    if row['path'] in files:
        fail('Duplicate file: ' + row['path'])
    files[row['path']] = row
    if not all(key in row for key in ['path', 'sha256', 'read_mode', 'review_notes', 'covered_lines', 'remaining_lines']):
        fail('Missing required file fields: ' + row['path'])
    covered, remaining = partitions(row)
    covered_total += len(covered)
    remaining_total += len(remaining)
    total_lines += row['line_count']
    modes[row['read_mode']] += 1
support = {}
for row in data['supporting_sources']:
    support[row['path']] = row
    partitions(row)
    if row.get('review_notes') != row['notes']:
        fail('Supporting review_notes shape: ' + row['path'])
source_metadata = {**files, **support}
peer_path = 'docs/testing/evidence/R26_20261225_feeb236f/inventory/data/source-files.json'
peer_rows = [row for row in files.values() if row['read_mode'] == 'FULL_SEMANTIC_BY_PEER']
if peer_rows:
    peer_document = json.loads((ROOT / peer_path).read_text(encoding='utf-8'))
    originals = {row['path']: row for row in peer_document['files']}
    for row in peer_rows:
        original = originals[row['path']]
        proof = row['peer_semantic_provenance']
        if original.get('semantic_status') != 'FULL_SEMANTIC_COMPLETE' or original.get('semantic_reviewer') != 'data-business-inventory':
            fail('Circular/nonoriginal peer source: ' + row['path'])
        if proof['source_report'] != peer_path or proof['source_report_sha256'] != source(peer_path)['sha256'] or proof['semantic_reviewer'] != original['semantic_reviewer'] or proof['sha256'] != row['sha256'] or original['sha256'] != row['sha256'] or proof['manual_semantic_ranges'] != [[1, row['line_count']]] or original['manual_semantic_ranges'] != proof['manual_semantic_ranges']:
            fail('Peer original provenance drift: ' + row['path'])
references = []
api_ids = []

def walk(node, location):
    if isinstance(node, list):
        for index, value in enumerate(node):
            walk(value, location + '/' + str(index))
    elif isinstance(node, dict):
        is_ref = isinstance(node.get('path'), str) and (isinstance(node.get('lines'), dict) or isinstance(node.get('from'), int) and isinstance(node.get('to'), int))
        if is_ref:
            interval = node.get('lines', node)
            actual = source(node['path'])
            if actual and not 1 <= interval['from'] <= interval['to'] <= actual['line_count']:
                fail('Source reference bounds: ' + location + ' ' + node['path'] + ' ' + str((interval['from'], interval['to'], actual['line_count'])))
            metadata = source_metadata.get(node['path'])
            if metadata:
                expected = all(any(row['from'] <= number <= row['to'] for row in metadata['covered_lines']) for number in range(interval['from'], interval['to'] + 1))
                expected_personal = expected and metadata['read_mode'] not in {'FULL_SEMANTIC_BY_PEER', 'PARTIAL_SEMANTIC_BY_OWNER'}
                if node.get('source_read_mode') != metadata['read_mode'] or node.get('source_sha256') != metadata['sha256'] or node.get('line_range_semantically_covered') != expected or node.get('personally_semantically_reviewed_by_reporter') != expected_personal:
                    fail('Reference coverage annotation: ' + location)
            elif node.get('line_range_semantically_covered') is not False:
                fail('External reference counted as independently read: ' + location)
            references.append(node)
        for identifier in node.get('api_ids', []):
            if identifier not in operations:
                fail('Unknown canonical API ID: ' + str(identifier))
            api_ids.append(identifier)
        for row in node.get('api_operations', []):
            original = operations[row['id']]
            if (row['method'], row['path'], row['action']) != (original['method'], original['route'], original['action']):
                fail('Canonical operation drift: ' + row['id'])
            controller = files.get(row.get('controller_source', ''))
            if controller and row['controller_read_mode'] != controller['read_mode']:
                fail('Controller coverage drift: ' + row['id'])
        for key, value in node.items():
            walk(value, location + '/' + key)

for key in ['flows', 'case_recommendations', 'unverified_risks', 'jobs', 'actual_scheduler_inventory']:
    walk(data[key], key)
    if key == 'actual_scheduler_inventory':
        continue
    identifiers = set()
    for row in data[key]:
        if row['id'] in identifiers:
            fail('Duplicate record: ' + row['id'])
        identifiers.add(row['id'])
        if key == 'unverified_risks':
            if row['disposition'] != 'UNVERIFIED' or row['execution_status'] != 'NOT_TESTED':
                fail('Risk disposition/execution: ' + row['id'])
        elif row.get('status', row.get('execution_status')) != 'NOT_TESTED':
            fail('Unexecuted record status: ' + row['id'])
        if not row.get('source_refs'):
            fail('Missing source references: ' + row['id'])
flow_ids = {row['id'] for row in data['flows']}
case_ids = {row['id'] for row in data['case_recommendations']}
for row in data['case_recommendations']:
    if row['flow_id'] not in flow_ids:
        fail('Unknown case flow: ' + row['id'])
    if row['observed_response'] is not None or row['observed_database_effect'] is not None or row['runtime_evidence']:
        fail('Unexecuted case contains observed runtime evidence: ' + row['id'])
for row in data['unverified_risks']:
    for case_id in row['case_ids']:
        if case_id not in case_ids:
            fail('Unknown risk-linked case: ' + row['id'] + ' ' + case_id)
for row in data['flows']:
    categories = {case['category'] for case in data['case_recommendations'] if case['flow_id'] == row['id']}
    if not {'normal', 'negative', 'invalid', 'state', 'idempotency', 'rollback'} <= categories:
        fail('Incomplete recommended case matrix: ' + row['id'])
    if not row['api_ids'] or len(row['api_ids']) != len(set(row['api_ids'])):
        fail('Empty/duplicate flow API IDs: ' + row['id'])
for row in data['additional_units']:
    original = files[row['path']]
    if any(row[key] != original[key] for key in ['read_mode', 'covered_lines', 'remaining_lines']):
        fail('Additional unit coverage drift: ' + row['path'])
summary = data['coverage_summary']
if len(files) != 189 or total_lines != 27674 or summary['covered_lines'] != covered_total or summary['remaining_lines'] != remaining_total:
    fail('Assigned denominator/coverage count mismatch')
if summary['read_modes'] != dict(modes) or data['own_coverage_summary']['personally_full_semantic_files'] != modes['FULL_SEMANTIC'] or data['merged_coverage_summary']['original_peer_full_semantic_files'] != modes['FULL_SEMANTIC_BY_PEER']:
    fail('Own/peer/merged coverage mismatch')
if data['execution_status'] != 'NOT_TESTED' or data['business_commands_executed'] or data['scenario_policy']['prefix'] != 'R26_20261226':
    fail('Execution/synthetic policy mismatch')
validation = {'status': 'VALIDATED_METADATA_ONLY' if not errors else 'METADATA_REPAIR_REQUIRED', 'verified_at': datetime.now(timezone(timedelta(hours=8))).isoformat(), 'file_count': len(files), 'read_modes': dict(modes), 'covered_lines': covered_total, 'remaining_lines': remaining_total, 'total_lines': total_lines, 'source_reference_count': len(references), 'references_not_semantically_covered': sum(not row.get('line_range_semantically_covered', False) for row in references), 'references_not_personally_semantically_reviewed_by_reporter': sum(not row.get('personally_semantically_reviewed_by_reporter', False) for row in references), 'unique_api_id_count': len(set(api_ids)), 'errors': errors, 'business_gate_or_runtime_evidence': False, 'method': 'Raw SHA256 and complete line partitions; every flat path/from/to or nested path/lines source reference bounds and own/peer coverage annotation; original noncircular Data reviewer/hash/ranges; canonical IDs/methods/paths/actions; record statuses and six-category recommendation matrices. No semantic coverage inferred from metadata.'}
data['review_status'] = 'PARTIAL_SEMANTIC_REVIEW' if remaining_total else 'FULL_ASSIGNED_SOURCE_SEMANTIC_REVIEW'
data['metadata_validation'] = validation
if '--check-only' not in sys.argv:
    REPORT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(summary, ensure_ascii=False))
print(json.dumps(validation, ensure_ascii=False))
sys.exit(1 if errors else 0)
