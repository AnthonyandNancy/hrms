import collections
import hashlib
import json
import pathlib
import sys

sys.stdin.reconfigure(encoding='utf-8')
sys.stdout.reconfigure(encoding='utf-8')

ROOT = pathlib.Path.cwd()
OUT = ROOT / 'docs/testing/evidence/R26_20261225_feeb236f/inventory/backend/payroll-talent-semantic.json'
MODULES = ('Payroll', 'Talent')
FILES = sorted(p for module in MODULES for p in (ROOT / 'backend/app/Modules' / module).rglob('*.php'))
assert len(FILES) == 189, len(FILES)
if OUT.exists() and OUT.stat().st_size > 0:
    report = json.loads(OUT.read_text(encoding='utf-8'))
else:
    report = {
        'schema_version': 'R26_SEMANTIC_REVIEW_V1',
        'reviewer': 'backend-inventory/payroll-talent-semantic',
        'scope': ['backend/app/Modules/Payroll/**/*.php', 'backend/app/Modules/Talent/**/*.php'],
        'baseline_main_commit': '190ee518fa6a6a109241bcc2c8033b7f05e0a0c4',
        'deployment_commit': 'feeb236fe23cd2d9601058e716d24a3aef5d48b2',
        'deployment_equivalence': 'Parent verified normalized PHP equivalence; this report does not independently rerun that proof.',
        'review_status': 'IN_PROGRESS',
        'execution_status': 'NOT_TESTED',
        'business_commands_executed': [],
        'limits': ['Read-only semantic review; no database queries, business mutations, artisan/tests, browser, credentials, .env, SQLite or personnel reads.', 'File hashes and line counts are metadata only and are not semantic review.', 'No gate PASS is claimed.'],
        'fixture_policy': {
            'prefix': 'R26_20261226',
            'actor': 'Independently server-issued management sessions; actor never client-supplied or employee-defaulted.',
            'id_discovery': 'Only permitted canonical GET responses may supply existing IDs; do not invent IDs or directly write cross-module tables.',
            'writes': 'Ordinary IAM and business synthetic fixtures are authorized by the human; this delegated task remains read-only.',
            'case_status': 'All recommendations NOT_TESTED; lack of execution or fixture creation is not itself BLOCKED.',
            'blockers': 'Use BLOCKED only for a concrete confirmed safety limitation or an observed unmet prerequisite, and retain that reason.'
        },
        'files': [],
        'flows': [],
        'additional_units': [],
        'case_recommendations': [],
        'unverified_risks': [],
        'jobs': [],
        'supporting_sources': [],
    }
existing = {row['path']: row for row in report.get('files', [])}
rows = []
for source in FILES:
    path = source.relative_to(ROOT).as_posix()
    raw = source.read_bytes()
    count = len(raw.decode('utf-8').splitlines())
    row = existing.get(path, {
        'path': path,
        'read_mode': 'LEXICAL_ONLY',
        'review_notes': '仅列入文件清单并计算元数据；尚未呈现和语义审阅源码，不视为行为覆盖。',
        'covered_lines': [],
    })
    row.update({'sha256': hashlib.sha256(raw).hexdigest(), 'normalized_sha256': hashlib.sha256(raw.replace(b'\r\n', b'\n')).hexdigest(), 'line_count': count})
    rows.append(row)
update = json.load(sys.stdin)
reviews = update.pop('file_reviews', [])
row_map = {row['path']: row for row in rows}
for review in reviews:
    path = review['path']
    assert path in row_map, path
    row = row_map[path]
    if review.get('covered_lines') == 'ALL':
        review['covered_lines'] = [{'from': 1, 'to': row['line_count']}]
    row.update(review)
for row in rows:
    covered = set()
    for item in row['covered_lines']:
        first, last = item['from'], item['to']
        assert 1 <= first <= last <= row['line_count'], row['path']
        covered.update(range(first, last + 1))
    missing = sorted(set(range(1, row['line_count'] + 1)) - covered)
    intervals = []
    for line in missing:
        if intervals and line == intervals[-1]['to'] + 1:
            intervals[-1]['to'] = line
        else:
            intervals.append({'from': line, 'to': line})
    row['remaining_lines'] = intervals
    if row['read_mode'].startswith('FULL_SEMANTIC'):
        assert not missing, row['path']
    if row['read_mode'] == 'LEXICAL_ONLY':
        assert not covered, row['path']
report.update(update)
report['files'] = rows
report['coverage_summary'] = {
    'total_files': len(rows),
    'modules': dict(collections.Counter(row['path'].split('/')[3] for row in rows)),
    'read_modes': dict(collections.Counter(row['read_mode'] for row in rows)),
    'total_lines': sum(row['line_count'] for row in rows),
    'covered_lines': sum(sum(item['to'] - item['from'] + 1 for item in row['covered_lines']) for row in rows),
    'remaining_lines': sum(sum(item['to'] - item['from'] + 1 for item in row['remaining_lines']) for row in rows),
}
own_rows = [row for row in rows if row['read_mode'] == 'FULL_SEMANTIC']
peer_rows = [row for row in rows if row['read_mode'] == 'FULL_SEMANTIC_BY_PEER']
own_lines = sum(row['line_count'] for row in own_rows)
peer_lines = sum(row['line_count'] for row in peer_rows)
report['own_coverage_summary'] = {'reviewer': report['reviewer'], 'assigned_files': len(rows), 'personally_full_semantic_files': len(own_rows), 'personally_covered_lines': own_lines, 'not_personally_covered_lines': report['coverage_summary']['total_lines'] - own_lines, 'modules': dict(collections.Counter(row['path'].split('/')[3] for row in own_rows)), 'note': 'Peer evidence never relabeled as reporter personal FULL reading; metadata hashing is not semantic coverage.'}
report['merged_coverage_summary'] = {'assigned_files': len(rows), 'personally_full_semantic_files': len(own_rows), 'original_peer_full_semantic_files': len(peer_rows), 'total_full_semantic_files': len(own_rows) + len(peer_rows), 'own_covered_lines': own_lines, 'peer_covered_lines': peer_lines, 'merged_covered_lines': report['coverage_summary']['covered_lines'], 'remaining_lines': report['coverage_summary']['remaining_lines'], 'peer_reviewer': 'data-business-inventory', 'peer_policy': 'Only original FULL_SEMANTIC_COMPLETE Data model reviews; exclude its FULL_SEMANTIC_COMPLETE_BY_PEER links to avoid circular proof.'}
OUT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(report['coverage_summary'], ensure_ascii=False))
print(OUT)
