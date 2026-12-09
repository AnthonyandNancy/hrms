#!/usr/bin/env python3
"""Independently reconcile the published TSVs; does not import the generator."""
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

if not __debug__:
    raise RuntimeError('Run this verifier without Python optimization; assertions are required.')

D = Path(__file__).resolve().parent
ROOT = D.parents[3]
P = 'ui-live-crosswalk-'
INVENTORY = 'frontend-static-inventory-'
S = json.loads((D/(P+'summary.json')).read_bytes())


def table(name, fields):
    lines = (D/(name+'.tsv')).read_text(encoding='utf-8').splitlines()
    header = lines[0].split('\t')
    assert len(header)==len(set(header)),name
    records = {}
    for line in lines[1:]:
        cols = line.split('\t')
        assert len(cols)==len(header),(name,line[:100])
        row = dict(zip(header,cols))
        key = '|'.join(row[f] for f in fields)
        assert key and key not in records,(name,key)
        records[key] = row
    return records


cases = table(P+'cases',('case_id',))
official = table('live-case-index',('case_id',))
assert {k:(r['status'],r['channel']) for k,r in cases.items()}=={
    k:(r['status'],r['channel']) for k,r in official.items()
}
assert len(cases)==112 and Counter(r['status'] for r in cases.values())==S['cases']=={
    'PASS':93, 'FAIL':9, 'BLOCKED':7, 'NOT_TESTED':3,
}
routes = table(P+'routes',('route_name',))
raw_pages = table(INVENTORY+'pages',('route_name',))
assert routes.keys()==raw_pages.keys()
for k,r in routes.items():
    assert r['route_template']==raw_pages[k]['route']
    assert all(r[f]==raw_pages[k][f] for f in ('registry_page_code','entry_sfc'))
assert len(routes)==S['route_denominator']==39 and len({r['registry_page_code'] for r in routes.values()})==38
assert Counter(r['sample_ceiling'] for r in routes.values())==S['routes']
for route in routes.values():
    observed = ('rendered','route_reached','route_denied','blocked')
    assert route['sample_ceiling']==next((k.upper() for k in observed if route[k+'_cases']),'NOT_TESTED')
    for label in observed:
        for case in filter(None,route[label+'_cases'].split(';')):
            assert cases[case]['status'] in ({'BLOCKED'} if label=='blocked' else {'PASS','FAIL'})

dims = {
    'node':('nodes',('source',),3334),
    'compiled-action':('actions',('action_key',),208),
    'business-ui':('ui-permissions',('page_code','permission_key','operation_key'),124),
}
reverse = {}
for kind,(suffix,fields,total) in dims.items():
    base, observed = table(INVENTORY+suffix,fields),table(P+suffix,fields)
    assert base.keys()==observed.keys() and len(base)==total,(suffix,len(base),len(observed))
    for key,row in observed.items():
        assert all(row[f]==base[key][f] for f in base[key].keys() & row.keys()),(suffix,key)
    reverse[kind] = observed

for f,h in S['input_sha256'].items():
    assert sha256((D/f).read_bytes()).hexdigest()==h,f
for f,h in S['replay_code_sha256'].items():
    assert sha256((D/f).read_bytes()).hexdigest()==h,f

cache = {}
refs = defaultdict(set)
for cid,r in cases.items():
    for ref in [r['primary_evidence'],*filter(None,r['supporting_evidence'].split(';'))]:
        name, has_pointer, pointer = ref.partition('#')
        assert name in S['input_sha256']
        refs[cid].add(ref)
        if name.endswith('.json'):
            if name not in cache:
                cache[name] = json.loads((D/name).read_bytes())
            cur = cache[name]
            if has_pointer:
                assert pointer.startswith('/')
                for part in pointer[1:].split('/'):
                    part = part.replace('~1','/').replace('~0','~')
                    cur = cur[int(part)] if isinstance(cur,list) else cur[part]
        else:
            assert not has_pointer

keys = ('target_kind','target_id','case_id','route_name','assertion_layer','assertion_result','assertion_limit')
# Business UI IDs embed pipes; use their target text as an opaque identity after parsing.
links = table(P+'links',keys)
assert len(links)==S['links_total'] and len({x['case_id'] for x in links.values()})==S['cases_with_typed_links']
bucket = defaultdict(list)
by_case = Counter()
for r in links.values():
    kind,key,cid,route,layer,result = (r[k] for k in keys[:-1])
    assert key in reverse[kind] and r['route_template']==routes[route]['route_template']
    assert r['case_status']==cases[cid]['status'] in {'PASS','FAIL'}
    assert result in {'PASS','FAIL'} and (result!='FAIL' or cases[cid]['status']=='FAIL')
    assert r['evidence_ref'] in refs[cid]
    assert any(cid in routes[route][k+'_cases'].split(';') for k in ('rendered','route_reached','route_denied'))
    if kind=='business-ui' and layer!='VISIBILITY_ONLY':
        assert (layer=='READ_GATE_PATH')==(reverse[kind][key]['operation_key']=='read')
    bucket[kind,key].append(r)
    by_case[cid,kind]+=1


def status(edges):
    return '/'.join(sorted({r['assertion_result'] for r in edges})) or 'NOT_TESTED'


def rollup(results):
    states = Counter(r['assertion_status'] for r in results)
    vis = [r for r in results if r['visibility_status']!='NOT_TESTED']
    only_vis = sum(r['assertion_status']=='NOT_TESTED' for r in vis)
    return dict(denominator=len(results),asserted=len(results)-states['NOT_TESTED'],
                pass_only=states['PASS'],fail_only=states['FAIL'],mixed=states['FAIL/PASS'],
                not_tested=states['NOT_TESTED'],visibility_only=only_vis,visibility_any=len(vis),
                no_link=states['NOT_TESTED']-only_vis)


for kind,catalog in reverse.items():
    for key,r in catalog.items():
        matches = bucket[kind,key]
        live = [e for e in matches if e['assertion_layer']!='VISIBILITY_ONLY']
        vis = [e for e in matches if e['assertion_layer']=='VISIBILITY_ONLY']
        assert r['assertion_status']==status(live) and r['visibility_status']==status(vis),(kind,key)
        assert r['assertion_cases']==';'.join(sorted({e['case_id'] for e in live}))
        assert r['visibility_cases']==';'.join(sorted({e['case_id'] for e in vis}))
        assert int(r['link_count'])==len(matches)
for cid,r in cases.items():
    for kind,field in [('node','node_links'),('compiled-action','compiled_action_links'),('business-ui','business_ui_links')]:
        assert by_case[cid,kind]==int(r[field])
assert Counter(e['target_kind'] for e in links.values())==S['links_by_kind']

role_names = {
    '全部目录节点':None, '控件并集':{'action','input','widget'}, '动作触发节点':{'action'},
    '输入节点':{'input'}, '明示过滤定义':{'filter-def'}, '明示过滤输入':{'filter-input-explicit'}, '显示字段锚点':{'display'},
}
partition = defaultdict(list)
for r in reverse['node'].values():
    partition['all'].append(r)
    name = {
        'page-local':('ordinary_static' if r['static_pages'] else 'local_async_only'),
        'shared':'shared', 'app-shell':'app_shell','not-joined':'not_joined_to_route',
    }[r['scope']]
    partition[name].append(r)
for scope,expected_rows in S['nodes'].items():
    for category,needed in role_names.items():
        valid = [r for r in partition[scope] if needed is None or needed.intersection(r['roles'].split(','))]
        assert rollup(valid)==expected_rows[category],(scope,category)
for kind, section in [('compiled-action','compiled_actions'),('business-ui','business_ui')]:
    assert all(S[section][field]==v for field,v in rollup(list(reverse[kind].values())).items())
assert all(r['operation_key']=='read' or r['read_gate_path_status']=='NOT_TESTED'
           for r in reverse['business-ui'].values())
assert all(r['operation_key']!='read' or r['command_path_status']=='NOT_TESTED'
           for r in reverse['business-ui'].values())
reads = [r for r in reverse['business-ui'].values() if r['operation_key']=='read']
commands = [r for r in reverse['business-ui'].values() if r['operation_key']!='read']
assert rollup([{**r,'assertion_status':r['read_gate_path_status'],'visibility_status':'NOT_TESTED'}
               for r in reads])==S['business_ui']['read_gate_path']
assert rollup([{**r,'assertion_status':r['command_path_status']}
               for r in commands])==S['business_ui']['command_path']

assert {k for k,r in reverse['compiled-action'].items() if r['same_intent_api_execution']=='EXECUTED'}=={
    'org.positions.create','org.positions.edit',
}
assert all(r['literal_action_gate_dispatch']=='NOT_TESTED' for r in reverse['compiled-action'].values())
assert {k for k,r in reverse['business-ui'].items() if r['command_path_status']!='NOT_TESTED'}=={
    'hr-positions|people.position|create','hr-positions|people.position|update',
}
wants = {'LIVE-ADM-008':'PASS','LIVE-ADM-009':'PASS','LIVE-ADM-010':'PASS','LIVE-ADM-011':'FAIL'}
for cid,result in wants.items():
    assert cases[cid]['status']==result and cases[cid]['report_sections']=='26.14;26.16'
    assert cases[cid]['primary_evidence'].startswith('governance-readonly-targeted.json#/observations/')
    assert 'correlated-governance-targeted.json#/matchRows' in refs[cid]
    if cid!='LIVE-ADM-009':
        assert 'governance-aggregate-read-only.json' in refs[cid]
    assert any(e['case_id']==cid and e['assertion_result']==result for e in links.values())
    assert not any(e['case_id']==cid and e['assertion_layer']=='COMMAND_PATH' for e in links.values())
for cid, result in {'LIVE-ADM-012':'PASS','LIVE-ADM-013':'FAIL','LIVE-ADM-014':'FAIL'}.items():
    assert cases[cid]['status']==result and cases[cid]['report_sections']=='26.16'
    assert cases[cid]['primary_evidence'].startswith('governance-readonly-filter-retest.json#/observations/')
    assert {'governance-filter-aggregate-read-only.json','correlated-governance-filter.json#/matchRows'} <= refs[cid]
    case_links = [e for e in links.values() if e['case_id']==cid]
    assert any(e['target_id'].endswith('SystemUsersPage.vue:527:13') and e['assertion_result']==result for e in case_links)
    assert all(e['target_kind']=='node' for e in case_links)
assert S['isolated_not_live']['tests']==81 and S['isolated_not_live']['assertions']==784
assert S['isolated_not_live']['live_links']==0 and all(cid.startswith('LIVE-') for cid in cases)

def blob_lines(path):
    return subprocess.check_output(['git','show',S['commit']+':'+path],cwd=ROOT).decode('utf-8').splitlines()


sources = {}
nodes_checked = 0
for (kind,key),es in bucket.items():
    if kind!='node' or not es:
        continue
    path,line,column = key.rsplit(':',2)
    if path not in sources:
        sources[path] = blob_lines(path)
    tag = reverse['node'][key]['tag']
    suffix = sources[path][int(line)-1].encode('utf-16-le')[2*(int(column)-1):].decode('utf-16-le')
    assert re.match(r'<'+re.escape(tag)+r'(?=[\s/>]|$)',suffix),key
    nodes_checked+=1
trace_coords, trace_blobs = set(), {}
for e in links.values():
    kind = e['target_kind']
    row = reverse[kind][e['target_id']]
    trace = list(filter(None,e['pinned_dispatch_or_gate'].split(';')))
    if kind=='compiled-action':
        assert row['manifest_source'] in trace and len(trace)>1
    elif kind=='business-ui':
        assert row['source'] in trace and len(trace)==2
    else:
        assert not trace
    for location in trace:
        match = re.fullmatch(r'(.+?):([1-9]\d*)(?::([1-9]\d*))?',location)
        assert match,location
        path,line,column = match.groups()
        if path not in sources and path not in trace_blobs:
            trace_blobs[path] = blob_lines(path)
        lines = sources.get(path) or trace_blobs[path]
        assert 0<int(line)<=len(lines) and lines[int(line)-1].strip(),location
        if column:
            assert int(column)<=len(lines[int(line)-1].encode('utf-16-le'))//2,location
        trace_coords.add(location)
print(f'Independent readback OK: {len(cases)} unique case IDs; 39 routes; {len(links)} typed links; '
      f'{nodes_checked} linked AST coordinates from {len(sources)} pinned blobs; '
      f'{len(trace_coords)} pinned dispatch/declaration coordinates; '
      f'{sum(map(len,refs.values()))} case evidence references; all reverse inventories reconcile.')
