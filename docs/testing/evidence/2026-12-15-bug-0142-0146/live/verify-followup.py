"""Scoped real-stack verification. Credentials and cookies stay in memory."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import subprocess
import uuid
import requests

ROOT = Path(__file__).resolve().parents[5]
OUT = Path(__file__).resolve().parent
BASE = 'http://localhost:5180'
ENV = dict(os.environ, MSYS_NO_PATHCONV='1')
RUN = 'BUGFIX-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
records = []

def save():
    (OUT / 'followup-api-results.json').write_text(json.dumps({'run': RUN, 'records': records}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

def note(name, value):
    records.append({'check': name, **value})
    save()
    print(name, json.dumps(value, ensure_ascii=False))

def db(expression):
    bootstrap = 'require "backend/vendor/autoload.php";$app=require "backend/bootstrap/app.php";$app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();'
    result = subprocess.run(['docker', 'exec', 'factoryhr-php-app-1', 'php', '-r', bootstrap + 'echo json_encode(' + expression + ',JSON_THROW_ON_ERROR);'], env=ENV, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError('Read-only fact query failed (details not recorded).')
    return json.loads(result.stdout)

config = {}
for line in (ROOT / 'deploy/compose/.env').read_text(encoding='utf-8').splitlines():
    if '=' in line and not line.lstrip().startswith('#'):
        k, v = line.split('=', 1)
        config[k.strip()] = v.strip().strip('"').strip("'")
password = config['DEMO_SEED_PASSWORD']
sessions = {}
for actor in ['admin', 'hr', 'manager', 'payroll']:
    s = requests.Session()
    response = s.post(BASE + '/v1/auth/login', json={'username': 'demo.' + actor, 'password': password}, headers={'Accept': 'application/json'}, timeout=30)
    body = response.json()
    note('LOGIN_' + actor.upper(), {'status': response.status_code, 'code': body.get('code'), 'request_id': body.get('request_id')})
    assert response.status_code == 200, 'Real login must succeed; no authentication bypass.'
    csrf = s.get(BASE + '/v1/auth/csrf', headers={'Accept': 'application/json'}, timeout=30).json()['data']['csrf_token']
    s.headers.update({'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf})
    sessions[actor] = s


def api(actor, method, path, data=None, key=None, label=None):
    headers = {'Idempotency-Key': key or RUN + '-' + uuid.uuid4().hex} if method != 'GET' else {}
    r = sessions[actor].request(method, BASE + path, json=data, headers=headers, timeout=60)
    b = r.json()
    summary = {'actor': actor, 'method': method, 'path': path, 'status': r.status_code, 'code': b.get('code'), 'request_id': b.get('request_id'), 'replayed': r.headers.get('Idempotency-Replayed')}
    if r.status_code >= 400:
        summary['details'] = b.get('details', b.get('data'))
        summary['message'] = b.get('message')
    note(label or method + ' ' + path, summary)
    return r.status_code, b.get('data', {}), b


# Resume the already-created synthetic notice; historical role snapshots are not additional people.
nid, cid = 7, 30
roles = db(r'App\Modules\IAM\Models\UserRole::query()->where("role_code","HR_ADMIN")->where("state","ACTIVE")->distinct()->pluck("user_id")->all()')
note('BUG-0108_DISTINCT_HR_HOLDERS', {'user_ids': roles, 'count': len(roles)})
assert roles == [2]
status, _, _ = api('hr', 'POST', f'/v1/engagement/notices/{nid}/decision', {'action': 'APPROVE', 'comment': 'Synthetic forbidden self approval'}, label='BUG-0108_SELF_APPROVAL_NEGATIVE')
assert status in (403,404,409)
# Assigned admin uses the existing delegate command, then exercises non-assignee override.
status, _, _ = api('admin', 'POST', f'/v1/cases/{cid}/decisions', {'action': 'DELEGATE', 'target_user_id': 3, 'comment': 'Synthetic standard delegation to exercise administrator override'}, label='BUG-0146_STANDARD_DELEGATE')
assert status in (200,201)
status, _, body = api('admin', 'POST', f'/v1/engagement/notices/{nid}/decision', {'action': 'APPROVE', 'comment': 'Synthetic short override reason', 'reason': 'short'}, label='BUG-0146_SHORT_REASON_NEGATIVE')
assert status == 422
assert db(r'App\Modules\Workflow\Models\Decision::query()->where("case_id",30)->where("action","APPROVE")->count()') == 0
note('BUG-0146_PENDING_UI', {'notice_id': nid, 'case_id': cid, 'state': 'PENDING_APPROVAL', 'pending_assignee': 3, 'administrator': 1})

status, _, _ = api('admin', 'POST', '/v1/effects/14/retry', {'reason': 'Synthetic safe diagnostic verification after code update'}, label='BUG-0116_RETRY_OLD_FAILURE')
assert status == 200
facts = db(r'App\Modules\Workflow\Models\Effect::query()->whereKey(14)->first()->only(["id","status","failure_reason","attempts"])')
note('BUG-0116_SAFE_DIAGNOSTIC', facts)
assert 'TERMS_EFFECTIVE_DATE_NOT_MONOTONIC' in facts['failure_reason']
assert not any(x in facts['failure_reason'] for x in ['SQLSTATE', 'select ', 'insert ', 'password'])

# Use an active synthetic employment, not the historical terminated sample.
subject = 5
baseline = db('["employment"=>App\\Modules\\People\\Models\\Employment::query()->whereKey(5)->first()->only(["id","status"]),"contracts"=>App\\Modules\\People\\Models\\EmploymentContract::query()->where("employment_id",5)->get(["id","status"])->toArray(),"terms"=>App\\Modules\\People\\Models\\EmploymentTerms::query()->where("employment_id",5)->get(["id","version","effective_from","effective_to"])->toArray()]')
note('BUG-0142_BASELINE', baseline)
assert baseline['employment']['status'] == 'ACTIVE' and baseline['contracts'] == []
status, contract, _ = api('hr', 'POST', f'/v1/employments/{subject}/contracts', {'contract_no': RUN + '-CONTRACT', 'contract_type': 'FIXED_TERM', 'start_date': '2026-12-16', 'end_date': '2027-03-31', 'status': 'DRAFT'}, label='BUG-0142_CREATE_DRAFT')
assert status == 201
contract_id = contract['id'] if 'id' in contract else contract['contract']['id']
status, _, _ = api('hr', 'POST', f'/v1/employment-contracts/{contract_id}/activate', {'effective_from': '2026-12-16', 'agreed_salary_cents': 880000, 'agreed_currency': 'CNY', 'reason': 'Synthetic signed salary snapshot'}, label='BUG-0142_ACTIVATE')
assert status == 200
status, _, _ = api('hr', 'POST', f'/v1/employment-contracts/{contract_id}/amendments', {'effective_date': '2026-12-20', 'reason': 'Synthetic history amendment', 'changes': {'probation_end_date': '2027-01-16'}}, label='BUG-0142_AMEND_HISTORY')
assert status == 201
before_history = db('App\\Modules\\Lifecycle\\Models\\EmploymentContractVersion::query()->where("employment_id",5)->orderBy("id")->get()->toArray()')
history_hash = hashlib.sha256(json.dumps(before_history, sort_keys=True).encode()).hexdigest()
assert len(before_history) == 3
status, renewal, _ = api('hr', 'POST', '/v1/lifecycle/contract-renewals', {'employment_id': subject, 'effective_date': '2027-04-01', 'effective_to': '2028-01-01', 'expires_at': '2027-12-31', 'base_salary_minor': 890000, 'submit': True}, label='BUG-0142_RENEWAL_CASE')
assert status == 201
renew_case = renewal['case_id']
status, outcome, _ = api('hr', 'POST', f'/v1/cases/{renew_case}/decisions', {'action': 'APPROVE', 'comment': 'Synthetic independent approval'}, label='BUG-0142_SELF_APPROVAL_NEGATIVE')
assert status in (403, 404, 409)
status, outcome, _ = api('admin', 'POST', f'/v1/cases/{renew_case}/decisions', {'action': 'APPROVE', 'comment': 'Synthetic independent contract renewal review', 'reason': 'Synthetic authorized administrator review'}, RUN + '-RENEW-APPROVAL', 'BUG-0142_APPROVE_RENEWAL')
assert status in (200, 201) and outcome['application_status'] == 'APPROVED' and outcome['effect_status'] == 'APPLIED'
after_history = db('App\\Modules\\Lifecycle\\Models\\EmploymentContractVersion::query()->where("employment_id",5)->orderBy("id")->get()->toArray()')
original_hash = hashlib.sha256(json.dumps(after_history[:3], sort_keys=True).encode()).hexdigest()
new = after_history[-1]
note('BUG-0142_APPEND_ONLY_LEDGER', {'case_id': renew_case, 'contract_id': contract_id, 'count_before': len(before_history), 'count_after': len(after_history), 'history_hash_before': history_hash, 'original_hash_after': original_hash, 'new_version': {k: new.get(k) for k in ['contract_id','employment_id','terms_version','document_version','agreed_salary_minor','source_type','source_id','expires_at']}})
assert history_hash == original_hash and len(after_history) == 4
assert new['terms_version'] == 4 and new['document_version'] == 4 and new['contract_id'] is None
assert new['source_type'] == 'CONTRACT_RENEW' and new['source_id'] == renew_case
assert new['agreed_salary_minor'] == 890000 and new['expires_at'] == '2027-12-31'
note('API_SCOPED_COMPLETE', {'passed': True, 'pending_notice_ui': nid, 'renewal_case': renew_case})
