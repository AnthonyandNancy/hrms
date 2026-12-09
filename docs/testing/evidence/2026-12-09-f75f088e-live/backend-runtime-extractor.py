"""Offline, locked-commit evidence extraction. No application bootstrap/HTTP/DB/browser."""
import collections as co
import datetime as dt
import hashlib
import json
import re
import subprocess as sp
import sys
from pathlib import Path
import yaml

C = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391'
E = Path('docs/testing/evidence/2026-12-09-f75f088e-live')
AP = 'docs/openapi/openapi.yaml'
IA = 'docs/openapi/iam.yaml'
G = 'docs/generated/'
METHODS = {'get', 'head', 'post', 'put', 'patch', 'delete', 'options', 'trace'}
NL = chr(10)
BS = chr(92)
READ_BLOBS = set()
RESULTS = {}

def git(*args):
    return sp.check_output(['git', *args])

tree = {}
for f in git('ls-tree', '-rlz', C, '--', 'backend/app', 'backend/bootstrap', 'backend/routes', 'backend/config', 'docs/openapi', 'docs/generated', 'deploy/compose', 'frontend/src').split(bytes([0])):
    if not f:
        continue
    rec, p = f.split(bytes([9]), 1)
    mode, kind, h, length = rec.split()
    if kind == b'blob':
        tree[p.decode()] = (h.decode(), int(length))

def blobs(paths):
    output, group, size = {}, [], 0
    def get(g):
        data = git('show', '--no-ext-diff', '--no-textconv', *(f'{C}:{p}' for p in g))
        ix = 0
        for p in g:
            length = tree[p][1]
            output[p] = data[ix:ix + length].decode('utf-8-sig')
            READ_BLOBS.add(p)
            ix += length
        assert ix == len(data), (ix, len(data), g[:3])
    for p in paths:
        if len(p) + 50 + size > 19000:
            get(group)
            group, size = [], 0
        group.append(p)
        size += len(p) + 50
    if group:
        get(group)
    return output

def loc(p, line, end=None):
    return {'file': p, 'line': line, **({'end_line': end} if end is not None else {})}

def write_json(name, value):
    target = E / ('backend-runtime-' + name + '.json')
    assert target.parent.resolve() == E.resolve()
    target.write_text(json.dumps(value, ensure_ascii=False, indent=2) + NL, encoding='utf-8')
    RESULTS[target.name] = {'kind': 'json', 'bytes': target.stat().st_size}

def write_lines(name, rows):
    target = E / ('backend-runtime-' + name + '.jsonl')
    assert target.parent.resolve() == E.resolve()
    with target.open('w', encoding='utf-8', newline='') as out:
        for row in rows:
            out.write(json.dumps({'commit': C, 'evidence_kind': 'STATIC_CATALOG', 'functional_runtime_status': 'NOT_TESTED', **row}, ensure_ascii=False, separators=(',', ':')) + NL)
    RESULTS[target.name] = {'kind': 'jsonl', 'rows': len(rows), 'bytes': target.stat().st_size}

def parse_php(sources):
    parser = E / 'backend-runtime-extract-php.php'
    command = [str(Path('.tools/php/php.exe').resolve()), '-n', '-d', 'memory_limit=896M', str(parser.resolve())]
    ret = sp.run(command, input=json.dumps(sources, ensure_ascii=True).encode(), stdout=sp.PIPE, stderr=sp.PIPE)
    if ret.returncode:
        sys.stderr.write(ret.stderr.decode(errors='replace') + NL + ret.stdout[:700].decode(errors='replace') + NL)
        ret.check_returncode()
    if ret.stderr:
        raise RuntimeError(ret.stderr.decode(errors='replace'))
    try:
        return json.loads(ret.stdout)
    except json.JSONDecodeError:
        for diagnostic in ret.stdout[:3000].decode(errors='replace').splitlines()[:8]:
            if diagnostic.startswith(('Warning:', 'Deprecated:', 'Notice:', 'Fatal error:')):
                print(diagnostic, file=sys.stderr)
        raise

# YAML/JSON location maps preserve locked blob line numbers without evaluating code.
DOCS, NODES, LOCS, KEYLOCS = {}, {}, {}, {}
def parse_doc(p):
    text = blobs([p])[p]
    root = yaml.compose(text)
    DOCS[p] = yaml.safe_load(text)
    NODES[p] = root
    def index(node, path=()):
        LOCS[p, path] = loc(p, node.start_mark.line + 1, node.end_mark.line + 1)
        if isinstance(node, yaml.MappingNode):
            for k, v in node.value:
                key = yaml.safe_load(k.value) if k.tag != 'tag:yaml.org,2002:str' else k.value
                KEYLOCS[p, path + (key,)] = loc(p, k.start_mark.line + 1)
                index(v, path + (key,))
        elif isinstance(node, yaml.SequenceNode):
            for i, child in enumerate(node.value):
                index(child, path + (i,))
    index(root)
    return DOCS[p]

def pointer(path):
    return '#/' + '/'.join(str(x).replace('~', '~0').replace('/', '~1') for x in path)

def source_for(p, path):
    return KEYLOCS.get((p, path), LOCS.get((p, path), loc(p, 1)))

def doc_value(p, path):
    value = DOCS[p]
    for part in path:
        value = value[part]
    return value

def ref_target(p, ref):
    prefix, sep, fragment = ref.partition('#')
    if prefix:
        return None
    if not sep:
        return None
    path = tuple(x.replace('~1', '/').replace('~0', '~') for x in fragment.lstrip('/').split('/'))
    return p, path

REF_ERRORS = []
def resolve(p, path, obj, seen=()):
    while isinstance(obj, dict) and '$ref' in obj:
        ref = obj['$ref']
        target = ref_target(p, ref)
        if target is None or target in seen:
            REF_ERRORS.append({'source': source_for(p, path), 'ref': ref, 'reason': 'external_or_cycle'})
            break
        seen += (target,)
        p, path = target
        try:
            obj = doc_value(p, path)
        except (KeyError, TypeError):
            REF_ERRORS.append({'source': source_for(p, path), 'ref': ref, 'reason': 'unresolved'})
            break
    return p, path, obj

spec = parse_doc(AP)
iam = parse_doc(IA)
rr = parse_doc(G + 'registered-resources.json')
pa = parse_doc(G + 'page-actions.json')
ai = parse_doc(G + 'action-input.json')
ui = parse_doc(G + 'ui-business-permissions.json')
raw_bind = (E / 'runtime-route-bindings.jsonl').read_bytes()
raw_runtime = (E / 'runtime-routes.json').read_bytes()
bindings = [json.loads(l) for l in raw_bind.decode('utf-8-sig').splitlines() if l.strip()]
runtime = json.loads(raw_runtime.decode('utf-8-sig'))
sources = blobs(p for p in tree if p.endswith('.php') and p.startswith(('backend/app/', 'backend/bootstrap/', 'backend/routes/')))
php = parse_php(sources)
assert not php['errors'], php['errors']
classes = php['classes']
route_groups = co.defaultdict(list)
for route in php['routes']:
    route_groups[route['method'] + ' ' + route['uri']].append(route)
run_groups = co.defaultdict(list)
raw_method_count = 0
for line, row in enumerate(bindings, 1):
    row['binding_line'] = line
    raw_method_count += len(row['method'].split('|'))
    for method in row['method'].split('|'):
        if method == 'HEAD' and 'GET' in row['method'].split('|'):
            continue
        run_groups[method + ' /' + row['uri'].lstrip('/')].append(row)
operations = {m.upper() + ' ' + p: (p, m, o) for p, pi in spec['paths'].items() for m, o in pi.items() if m in METHODS}

def action_key(action):
    return action if '@' in action else action + '@__invoke'

def method_info(target):
    cls, _, name = target.partition('@')
    visited = set()
    while cls in classes and cls not in visited:
        visited.add(cls)
        if name in classes[cls]['methods']:
            return cls, classes[cls]['methods'][name]
        cls = classes[cls]['parent']
    return None, None

def related_methods(action):
    start = action_key(action)
    cls = start.partition('@')[0]
    todo, seen, rows = [start], set(), []
    while todo:
        target = todo.pop()
        if target in seen:
            continue
        seen.add(target)
        owner, m = method_info(target)
        if m is None:
            continue
        rows.append((owner, target.partition('@')[2], m))
        for call in m.get('calls', []):
            if call['target'].startswith(cls + '@'):
                todo.append(call['target'])
        for param in m.get('parameters', {}).values():
            for t in param['types']:
                if t in classes and (classes[t]['parent'] or '').endswith(BS + 'FormRequest'):
                    for method in ('rules', 'authorize', 'prepareForValidation'):
                        todo.append(t + '@' + method)
    return rows
# Exact method/path comparison, with only co-listed implicit HEAD folded.
reconcile = []
cap_diffs, static_binding_diffs, static_mw_repeat_rows = [], [], []
api_caps = {x['api']: x for x in rr['api_capabilities']}
service_apis = {x['api']: x for x in rr['service_apis']}
service_actions = co.defaultdict(list)
for n, a in enumerate(rr['service_actions']):
    service_actions[a['api']].append({**a, 'source': source_for(G + 'registered-resources.json', ('service_actions', n))})
page_edges, action_edges, page_rows = [], [], []
page_for_api, action_for_api = co.defaultdict(list), co.defaultdict(list)
for code, page in rr['pages'].items():
    page_rows.append({**page, 'page_kind': page['kind'], 'kind': 'page', 'source': source_for(G + 'registered-resources.json', ('pages', code))})
    for i, api in enumerate(page['required_apis']):
        edge = {'page_code': code, 'api': api, 'source': source_for(G + 'registered-resources.json', ('pages', code, 'required_apis', i))}
        page_edges.append(edge)
        page_for_api[api].append(edge)
for code, actions in pa['pages'].items():
    for i, action in enumerate(actions):
        edge = {**action, 'source': source_for(G + 'page-actions.json', ('pages', code, i))}
        action_edges.append(edge)
        action_for_api[action['api']].append(edge)

for api in sorted(set(operations) | set(run_groups) | set(route_groups)):
    contract = operations.get(api)
    run = run_groups.get(api, [])
    static = route_groups.get(api, [])
    actual = run[0] if run else None
    chosen = static[-1] if static else None
    runtime_caps = [w[len('capability:'):].split(',')[0] for w in (actual or {}).get('middleware', []) if w.startswith('capability:')]
    declared = contract[2].get('x-capability') if contract else None
    compiled = api_caps.get(api, {}).get('capability_codes', [])
    extra = sorted(set(runtime_caps) - set(compiled))
    absent = sorted(set(compiled) - set(runtime_caps))
    if extra or absent:
        cap_diffs.append({'api': api, 'compiled_caps': compiled, 'runtime_caps': sorted(set(runtime_caps)), 'runtime_extra_guards': extra, 'compiled_guards_not_in_binding': absent, 'semantics': 'Each capability middleware invocation is conjunctive; a compiled primary cap is not the full safety graph.', 'route_sources': [x['source'] for x in static], 'runtime_evidence': loc(str(E / 'runtime-route-bindings.jsonl').replace(BS, '/'), actual['binding_line'])})
    matched_meta = bool(actual and chosen and actual['name'] == chosen['name'] and actual['action'] == chosen['action'])
    static_mw = []
    if chosen:
        static_mw = ['api'] + chosen['middleware']
        for mw in chosen['without_middleware']:
            static_mw = [x for x in static_mw if x != mw]
    if chosen and len(set(static_mw)) < len(static_mw):
        static_mw_repeat_rows.append({'api': api, 'repetitions': {k:v for k,v in co.Counter(static_mw).items() if v>1}})
    static_mw = list(dict.fromkeys(static_mw))
    if actual and co.Counter(actual['middleware']) != co.Counter(static_mw):
        static_binding_diffs.append({'api': api, 'static_middleware': static_mw, 'runtime_middleware': actual['middleware']})
    row = {'kind': 'api_reconciliation', 'api': api, 'operation_id': contract[2]['operationId'] if contract else None, 'exact_method_path_status': 'MATCH' if contract and len(run) == 1 else 'DIFF', 'contract_source': source_for(AP, ('paths', contract[0], contract[1])) if contract else None, 'raw_runtime_method': actual['method'] if actual else None, 'runtime_binding': actual, 'static_route_declarations': static, 'static_last_binding_name_action_match': matched_meta, 'spec_primary_capability': declared, 'compiled_primary_capabilities': compiled, 'runtime_capability_chain': runtime_caps, 'runtime_extra_capabilities': extra, 'feature_middlewares': [w for w in (actual or {}).get('middleware', []) if w.startswith('feature:')], 'functional_runtime_status': 'NOT_TESTED'}
    reconcile.append(row)

write_lines('route-reconciliation', reconcile)
write_json('route-denominators', {
    'commit': C,
    'method_path_rule': 'Compare exact uppercase method and exact slash-prefixed URI. Do not rename path parameters or fuzzy-match templates. HEAD is folded only when co-listed with GET in the same runtime row.',
    'contract_paths': len(spec['paths']),
    'contract_operations': len(operations),
    'runtime_binding_rows': len(bindings),
    'runtime_raw_methods': raw_method_count,
    'runtime_implicit_head_folded': raw_method_count - sum(map(len, run_groups.values())),
    'runtime_folded_method_path_keys': len(run_groups),
    'contract_methods': dict(sorted(co.Counter(m.upper() for p, m, o in operations.values()).items())),
    'contract_only': sorted(operations.keys() - run_groups.keys()),
    'runtime_only': sorted(run_groups.keys() - operations.keys()),
    'runtime_duplicate_keys': {k: len(v) for k, v in run_groups.items() if len(v) > 1},
    'static_declarations_after_literal_foreach_expansion': len(php['routes']),
    'static_unique_method_paths': len(route_groups),
    'static_shadowed_declarations': [{ 'api': k, 'sources': [x['source'] for x in v], 'capability_chains': [[w for w in x['middleware'] if w.startswith('capability:')] for x in v]} for k, v in route_groups.items() if len(v) > 1],
    'static_route_unresolved_expressions': [x for x in php['routes'] if x['unresolved']],
    'static_vs_binding_middleware_multiset_diff_after_source_deduplication': static_binding_diffs,
    'static_repeated_middleware_declarations': static_mw_repeat_rows,
    'static_vs_binding_action_or_name_diff': [x['api'] for x in reconcile if not x['static_last_binding_name_action_match']],
    'runtime_route_companion_diff': sorted({(x['method'],x['uri'],x['name'],x['action']) for x in runtime} ^ {(x['method'],x['uri'],x['name'],x['action']) for x in bindings}),
    'runtime_bindings_sha256': hashlib.sha256(raw_bind).hexdigest(),
    'runtime_route_companion_sha256': hashlib.sha256(raw_runtime).hexdigest(),
    'runtime_guarded_rows': sum(any(w.startswith('capability:') for w in x['middleware']) for x in bindings),
    'runtime_guard_chain_entries': sum(w.startswith('capability:') for x in bindings for w in x['middleware']),
    'unguarded_allowlist_rows': [{ 'method': x['method'], 'uri': x['uri'], 'middleware': x['middleware'], 'evidence': loc(str(E / 'runtime-route-bindings.jsonl').replace(BS, '/'), x['binding_line']) } for x in bindings if not any(w.startswith('capability:') for w in x['middleware'])],
    'generated_pages': len(rr['pages']),
    'generated_detail_pages': sum(x['kind'] == 'detail' for x in rr['pages'].values()),
    'generated_page_action_pages': len(pa['pages']),
    'generated_page_actions': len(action_edges),
    'generated_service_actions': len(rr['service_actions']),
    'generated_service_apis': len(service_apis),
    'generated_menus': len(rr['menus']),
    'generated_ui_permission_rows': len(ui['rows']),
    'generated_page_required_api_edges': len(page_edges),
    'generated_unique_page_required_apis': len(page_for_api),
    'generated_unique_page_action_apis': len(action_for_api),
    'generated_api_capability_extra_guard_diffs': cap_diffs,
    'runtime_functional_pass_count': 0,
    'status_boundary': 'MATCH validates documentary method/path coverage only, not HTTP behavior, business correctness, DB writes, browser success, or deployment code parity.'
})

mapping = []
for code, page in rr['pages'].items():
    mapping.append({**page, 'page_kind': page['kind'], 'kind': 'page', 'source': source_for(G + 'registered-resources.json', ('pages', code)), 'api_checks': [{'api': a, 'exists_in_contract': a in operations, 'exists_in_binding': a in run_groups} for a in page['required_apis']]})
for i, edge in enumerate(page_edges):
    mapping.append({'kind': 'page_required_api', **edge})
for edge in action_edges:
    api = edge['api']
    caps = [w[len('capability:'):].split(',')[0] for x in run_groups.get(api, []) for w in x['middleware'] if w.startswith('capability:')]
    mapping.append({'kind': 'page_action', **edge, 'runtime_conjunctive_capabilities': sorted(set(caps)), 'api_exists_in_contract': api in operations, 'api_exists_in_binding': api in run_groups, 'capability_is_runtime_guard': edge['capability'] in caps, 'related_pages': [x['page_code'] for x in page_for_api.get(api, [])], 'frontend_runtime_permission_effect': 'NOT_TESTED'})
for a in rr['service_actions']:
    mapping.append({'kind': 'service_action', **a, 'api_exists_in_contract': a['api'] in operations, 'api_exists_in_binding': a['api'] in run_groups})
for a in rr['service_apis']:
    mapping.append({'kind': 'service_api', **a, 'api_exists_in_contract': a['api'] in operations, 'api_exists_in_binding': a['api'] in run_groups})
for i, row in enumerate(ui['rows']):
    mapping.append({**row, 'ui_permission_kind': row['kind'], 'kind': 'ui_business_permission', 'source': source_for(G + 'ui-business-permissions.json', ('rows', i)), 'page_known': row['page_code'] in rr['pages'], 'authority_boundary': 'UI permission/operation is a separate compiled dimension. No inference that this row alone grants a capability or a backend object scope.'})
for api, (path, method, op) in sorted(operations.items()):
    mapping.append({'kind': 'api_graph', 'api': api, 'operation_id': op['operationId'], 'contract_source': source_for(AP, ('paths', path, method)), 'controller_action': run_groups[api][0]['action'] if api in run_groups else None, 'runtime_middleware_chain': run_groups[api][0]['middleware'] if api in run_groups else [], 'spec_primary_capability': op.get('x-capability'), 'compiled_capabilities': api_caps.get(api, {}).get('capability_codes', []), 'required_by_pages': [x['page_code'] for x in page_for_api.get(api, [])], 'page_actions': [{ 'page_code': x['pageCode'], 'action_key': x['key'], 'capability': x['capability'], 'anchor_types': x['anchorTypes'], 'field_profile_max': x['fieldProfileMax'] } for x in action_for_api.get(api, [])], 'service_api_disposition': service_apis.get(api), 'service_action_dispositions': service_actions.get(api, []), 'deprecated': bool(op.get('deprecated', False)), 'classification': 'PAGE_REQUIRED' if api in page_for_api else 'SERVICE_API' if api in service_apis else 'PUBLIC_OR_UNMAPPED', 'feature_middlewares': [w for w in run_groups.get(api, [{}])[0].get('middleware', []) if w.startswith('feature:')]})
write_lines('api-page-action-capability-map', mapping)
# DTO/schema properties and operation input fields. Samples/default values are intentionally omitted.
field_rows = []
SCHEMA_KEYS = ('type', 'format', 'enum', 'const', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties', 'readOnly', 'writeOnly', 'deprecated')
def schema_meta(obj):
    if not isinstance(obj, dict):
        return {'schema_boolean': obj} if isinstance(obj, bool) else {}
    return {k: v for k, v in obj.items() if k in SCHEMA_KEYS}

def schema_fields(p, path, obj, *, api=None, root=None, name='$', required=None, media=None, category='schema_property', seen=(), conditions=()):
    if not isinstance(obj, (dict, bool)):
        return
    row = {'kind': category, 'api': api, 'schema_root': root, 'field_path': name, 'required_in_parent': required, 'media_type': media, 'schema_source': source_for(p, path), 'schema_pointer': pointer(path), 'schema': schema_meta(obj), 'conditional_branches': list(conditions)}
    if isinstance(obj, dict) and '$ref' in obj:
        ref = obj['$ref']
        row['schema_ref'] = ref
        target = ref_target(p, ref)
        if target and target not in seen:
            pp, pt = target
            try:
                schema_fields(pp, pt, doc_value(pp, pt), api=api, root=root or ref, name=name, required=required, media=media, category=category, seen=seen + (target,), conditions=conditions)
            except (KeyError, TypeError):
                row['unresolved_ref'] = True
                field_rows.append(row)
        else:
            row['cycle_or_external_ref_boundary'] = True
            field_rows.append(row)
        return
    field_rows.append(row)
    if not isinstance(obj, dict):
        return
    props = obj.get('properties', {})
    required_keys = obj.get('required', [])
    for key, value in props.items():
        child = key if name == '$' else name + '.' + key
        schema_fields(p, path + ('properties', key), value, api=api, root=root, name=child, required=key in required_keys, media=media, category=category, seen=seen, conditions=conditions)
    for key in ('allOf', 'oneOf', 'anyOf', 'prefixItems'):
        for i, branch in enumerate(obj.get(key, [])):
            schema_fields(p, path + (key, i), branch, api=api, root=root, name=name, required=required, media=media, category=category, seen=seen, conditions=conditions + (key + '[' + str(i) + ']',))
    if 'items' in obj:
        schema_fields(p, path + ('items',), obj['items'], api=api, root=root, name=name + '[]', media=media, category=category, seen=seen, conditions=conditions)
    if isinstance(obj.get('additionalProperties'), dict):
        schema_fields(p, path + ('additionalProperties',), obj['additionalProperties'], api=api, root=root, name=name + '.*', media=media, category=category, seen=seen, conditions=conditions + ('additionalProperties',))
    for key in ('not', 'if', 'then', 'else', 'contains', 'propertyNames'):
        if isinstance(obj.get(key), (dict, bool)):
            schema_fields(p, path + (key,), obj[key], api=api, root=root, name=name, required=required, media=media, category=category, seen=seen, conditions=conditions + (key,))

for name, value in spec['components']['schemas'].items():
    field_rows.append({'kind': 'openapi_component', 'schema_name': name, 'source': source_for(AP, ('components', 'schemas', name)), 'schema_pointer': pointer(('components', 'schemas', name)), 'schema': schema_meta(value), 'required_fields': value.get('required', []) if isinstance(value, dict) else []})
    schema_fields(AP, ('components', 'schemas', name), value, root=name, category='component_property')

operation_catalog = []
for api, (path, method, op) in sorted(operations.items()):
    pi = spec['paths'][path]
    combined = {}
    for base, params in [(('paths', path, 'parameters'), pi.get('parameters', [])), (('paths', path, method, 'parameters'), op.get('parameters', []))]:
        for i, param in enumerate(params):
            pp, pt, param = resolve(AP, base + (i,), param)
            combined[(param.get('in'), param.get('name'))] = (pp, pt, param)
    param_rows = []
    for (where, name), (pp, pt, param) in combined.items():
        pr = {'kind': 'operation_parameter', 'api': api, 'location': where, 'field_path': name, 'required': param.get('required', False), 'source': source_for(pp, pt), 'schema': schema_meta(param.get('schema', {})), 'style': param.get('style'), 'explode': param.get('explode'), 'allow_empty_value': param.get('allowEmptyValue')}
        field_rows.append(pr)
        param_rows.append(pr)
        if 'schema' in param:
            schema_fields(pp, pt + ('schema',), param['schema'], api=api, root=name, name=name, required=param.get('required', False), category='parameter_schema_property')
    body_info = None
    if 'requestBody' in op:
        bp, bt, body = resolve(AP, ('paths', path, method, 'requestBody'), op['requestBody'])
        body_info = {'required': body.get('required', False), 'media_types': list(body.get('content', {})), 'source': source_for(bp, bt), 'schema_refs': []}
        for media, content in body.get('content', {}).items():
            schema = content.get('schema', {})
            body_info['schema_refs'].append(schema.get('$ref'))
            schema_fields(bp, bt + ('content', media, 'schema'), schema, api=api, root=schema.get('$ref', api), media=media, required=body.get('required', False), category='request_body_property')
    action = run_groups[api][0]['action'] if api in run_groups else ''
    owner, info = method_info(action_key(action))
    related = related_methods(action) if action else []
    inputs = []
    for cls, name, m in related:
        for entry in m.get('input', []):
            ir = {'kind': 'php_request_input', 'api': api, 'controller_or_request': cls, 'method': name, 'source': loc(m['source']['file'], entry['line']), **{k:v for k,v in entry.items() if k!='kind'}, 'input_kind': entry['kind'], 'branch_semantics': 'STATIC_UNION_NOT_EXECUTION; match/ternary validators may contain mutually exclusive branches.'}
            field_rows.append(ir)
            inputs.append(ir)
    operation_catalog.append({'kind': 'operation_inputs', 'api': api, 'operation_id': op['operationId'], 'contract_source': source_for(AP, ('paths', path, method)), 'parameters': param_rows, 'request_body': body_info, 'controller_action': action, 'controller_method': info, 'controller_resolution': 'LOCKED_SOURCE_METHOD_RESOLVED' if info is not None else 'LOCKED_SOURCE_HANDLER_METHOD_NOT_FOUND', 'related_input_method_sources': [{'class': c, 'method': n, 'source': m['source']} for c, n, m in related], 'request_input_observations': inputs, 'dynamic_input_or_whole_payload_boundaries': [x for x in inputs if x.get('dynamic') or x.get('field') is None], 'request_forward_boundaries': [{'class': c, 'method': n, 'source': loc(m['source']['file'], x['line']), **x} for c, n, m in related for x in m.get('unresolved_request_forward', [])], 'input_status': 'STATIC_CATALOG_NOT_VALIDATION_PASS'})

for cls, meta in classes.items():
    for name, m in meta['methods'].items():
        if m.get('input') and '/Controllers/' not in m['source']['file'] and '/Requests/' not in m['source']['file']:
            for entry in m['input']:
                field_rows.append({'kind': 'php_forwarded_request_input', 'class': cls, 'method': name, 'source': loc(m['source']['file'], entry['line']), **{k:v for k,v in entry.items() if k!='kind'}, 'input_kind': entry['kind']})
    if '/Dto/' in meta['source']['file'] or '/Requests/' in meta['source']['file'] or meta['source']['file'].endswith(('CalculationInput.php', 'DomainEffectCommand.php')):
        field_rows.append({'kind': 'php_dto_or_form_request', 'class': cls, 'source': meta['source'], 'parent': meta['parent'], 'typed_properties': meta.get('typed_properties', {}), 'methods': meta['methods']})
missing_handlers = []
for row in operation_catalog:
    if row['controller_method'] is not None:
        continue
    api = row['api']
    cls = action_key(row['controller_action']).partition('@')[0]
    missing_handlers.append({
        'api': api, 'controller_action': row['controller_action'],
        'operation_id': row['operation_id'], 'contract_source': row['contract_source'],
        'static_controller_source': classes.get(cls, {}).get('source'),
        'static_route_sources': [x['source'] for x in route_groups.get(api, [])],
        'runtime_binding_source': loc(str(E / 'runtime-route-bindings.jsonl').replace(BS, '/'), run_groups[api][0]['binding_line']),
        'status': 'LOCKED_SOURCE_HANDLER_METHOD_NOT_FOUND', 'functional_runtime_status': 'NOT_TESTED',
        'next_step': 'Owner to resolve the contract and registration together. If legacy is intentionally retired, record a deliberate response/retirement and document the supported management workflow, rather than pointing to an absent method.'})
write_lines('operation-input-catalog', operation_catalog)
write_json('handler-resolution', {
    'commit': C, 'method_path_bindings': len(operation_catalog),
    'controller_methods_resolved_in_locked_source': len(operation_catalog) - len(missing_handlers),
    'handler_gaps': missing_handlers, 'runtime_requests_made': 0,
    'static_conclusion_boundary': 'Route-list registration names a handler; it does not check that a controller can dispatch it. Missing method is confirmed only against locked source. No mutation or runtime invocation performed.'})
# Reverse entrypoint inventory, entirely static. Command names/argument names only; no default credential values.
registrations = co.defaultdict(list)
for x in php['command_registrations']:
    registrations[x['class']].append(x)

def inherited_meta(cls):
    seen = set()
    result = []
    while cls in classes and cls not in seen:
        seen.add(cls)
        result.append((cls, classes[cls]))
        cls = classes[cls]['parent']
    return result

commands, entry_rows = [], []
for cls, meta in classes.items():
    ancestry = inherited_meta(cls)
    if not ancestry or not any(x['parent'] == 'Illuminate' + BS + 'Console' + BS + 'Command' for _, x in ancestry):
        continue
    own_cli = next((x['cli'] for _, x in ancestry if x.get('cli')), None)
    if own_cli is None:
        continue
    owner, handle = method_info(cls + '@handle')
    registration = registrations.get(cls, [])
    auto_discovery = meta['source']['file'].startswith('backend/app/Console/Commands/')
    row = {'kind': 'artisan_command', 'class': cls, 'source': meta['source'], 'parent': meta['parent'], 'name': own_cli['name'], 'arguments_and_options': own_cli['arguments_and_options'], 'signature_source': loc(next(x['source']['file'] for _, x in ancestry if x.get('cli')), own_cli['line']), 'handle_owner': owner, 'handle_method': handle, 'registration_sources': registration, 'standard_app_console_autodiscovery_candidate': auto_discovery, 'registration_status': 'STATIC_EXPLICIT' if registration else 'STATIC_STANDARD_AUTODISCOVERY_CANDIDATE' if auto_discovery else 'NO_STATIC_REGISTRATION_FOUND', 'runtime_artisan_list_or_execution': 'NOT_TESTED', 'safety': 'Do not execute mutating install/seed/reset/migrate/purge/bind/feature commands in this audit.'}
    commands.append(row)
    entry_rows.append(row)
for closure in php['console_closures']:
    entry_rows.append({'kind': 'artisan_closure_command', **closure})
for binding in php['provider_bindings']:
    entry_rows.append({**binding, 'binding_kind': binding['kind'], 'kind': 'provider_binding', 'resolution_status': 'STATIC_CANDIDATES; environment condition or registration order not runtime verified'})
for cls, meta in classes.items():
    if 'Illuminate' + BS + 'Contracts' + BS + 'Queue' + BS + 'ShouldQueue' in meta.get('implements', []):
        jobname = cls.partition(BS + 'Jobs' + BS)[2]
        sites = []
        for p, text in sources.items():
            for line, content in enumerate(text.splitlines(), 1):
                if jobname and jobname in content and not content.strip().startswith(('use ', 'final class', 'class ', '*')):
                    sites.append({'source': loc(p, line), 'symbol': jobname})
        entry_rows.append({'kind': 'queue_job', 'class': cls, 'source': meta['source'], 'implements': meta['implements'], 'methods': meta['methods'], 'references': sites, 'queue_runtime_delivery_status': 'NOT_TESTED'})
# Every app service/contract method signature and directly resolvable call site is retained.
for cls, meta in classes.items():
    file = meta['source']['file']
    is_service = any(part in file for part in ('/Services/', '/Contracts/', '/Features/', '/Domain/', '/Queries/', '/Imports/', '/Effects/'))
    if not is_service:
        continue
    public_methods = {k: v for k, v in meta['methods'].items() if v['visibility'] == 'public'}
    entry_rows.append({'kind': 'service_surface', 'class': cls, 'source': meta['source'], 'parent': meta['parent'], 'implements': meta['implements'], 'typed_properties': meta.get('typed_properties', {}), 'public_methods': public_methods, 'surface_limit': 'Static class surface is not proof of public HTTP reachability.'})
# Static HTTP handler dependency surfaces and reverse call graph.
call_edges, reverse_calls = [], co.defaultdict(list)
for cls, meta in classes.items():
    for name, method in meta['methods'].items():
        for call in method.get('calls', []):
            edge = {'kind': 'resolved_static_call', 'caller': cls + '@' + name, 'target': call['target'], 'call_kind': call['kind'], 'source': loc(method['source']['file'], call['line']), 'command_name': call.get('command'), 'binding_resolution': 'Static typed receiver; DI alternatives/duck typing/dynamic methods are not runtime verified.'}
            call_edges.append(edge)
            reverse_calls[call['target']].append(edge)
for api, rows in sorted(run_groups.items()):
    row = rows[0]
    target = action_key(row['action'])
    owner, info = method_info(target)
    entry_rows.append({'kind': 'http_handler', 'api': api, 'action': row['action'], 'handler_owner': owner, 'source': info['source'] if info else None, 'method_parameters': info.get('parameters', {}) if info else {}, 'typed_constructor_dependencies': classes.get(owner, {}).get('methods', {}).get('__construct', {}).get('parameters', {}), 'direct_static_calls': info.get('calls', []) if info else [], 'runtime_binding_source': loc(str(E / 'runtime-route-bindings.jsonl').replace(BS, '/'), row['binding_line']), 'runtime_middleware': row['middleware']})
write_lines('entrypoints', entry_rows)
write_lines('service-call-graph', call_edges)

special = []
for p, text in sources.items():
    if not p.endswith('ServiceProvider.php'):
        continue
    for line, content in enumerate(text.splitlines(), 1):
        if 'registerLazy(' in content:
            m = re.search(r'([A-Za-z][A-Za-z0-9]*)::TYPE', content)
            special.append({'kind': 'import_handler_registration', 'source': loc(p, line), 'handler_short_class': m[1] if m else None, 'binding_mode': 'lazy owning-domain handler; no web migration-adapter execution tested'})
        if "config()->set('workflow.domain_effect_handlers'" in content or "config()->set('workflow.effect_types'" in content:
            special.append({'kind': 'workflow_effect_catalog_merge', 'source': loc(p, line), 'config_key': 'workflow.domain_effect_handlers' if 'domain_effect_handlers' in content else 'workflow.effect_types'})
    for const_name in ('EFFECT_HANDLERS', 'DEFAULT_EFFECT_HANDLERS', 'DEFAULT_DOMAIN_EFFECT_HANDLERS'):
        start = text.find('const ' + const_name)
        if start < 0:
            continue
        end = text.find('];', start)
        if end < 0:
            continue
        for line, content in enumerate(text[:end].splitlines(), 1):
            if line >= text[:start].count(NL) + 1 and '::class' in content:
                special.append({'kind': 'workflow_effect_handler_class', 'source': loc(p, line), 'catalog_const': const_name, 'handler_short_class': content.strip().split('::class')[0]})
entry_counts = co.Counter(x['kind'] for x in entry_rows)
write_json('non-http-entrypoint-summary', {'commit': C, 'parsed_php_files': len(sources), 'parsed_named_classes': len(classes), 'parse_errors': php['errors'], 'catalog_counts': dict(entry_counts), 'command_names': sorted({x['name'] for x in commands} | {x['cli']['name'] for x in php['console_closures']}), 'command_class_count': len(commands), 'unique_command_names_including_inspire': len({x['name'] for x in commands} | {x['cli']['name'] for x in php['console_closures']}), 'command_classes_without_explicit_or_standard_registration': [x['class'] for x in commands if x['registration_status'] == 'NO_STATIC_REGISTRATION_FOUND'], 'scheduler_declarations_in_app_bootstrap_routes': php['scheduler_candidates'], 'special_registry_entries': special, 'queue_worker_entry': loc('deploy/compose/docker-compose.yml', 128), 'scheduler_worker_entry': loc('deploy/compose/docker-compose.yml', 146), 'scheduler_boundary': 'A schedule:work process is configured in Compose, but no Schedule::job/command/call/exec or withSchedule declaration is observed in the locked app/bootstrap/routes. Host/production cron and runtime schedule:list were not read or executed.', 'functional_runtime_status': 'NOT_TESTED', 'root_web_route': loc('backend/routes/web.php', 8), 'bootstrap_mounts': {'http_api_prefix_v1': loc('backend/bootstrap/app.php', 29, 35), 'health_up_outside_canonical_v1': loc('backend/bootstrap/app.php', 33)}, 'status': 'STATIC_CATALOG'})
# Feature controls: nominal labels are not live gating assertions. ADR explicitly documents no wiring.
extra_paths = ['frontend/src/modules/platform/labels.ts', 'backend/config/hrms.php', 'frontend/src/modules/platform/components/SettingsParameterTab.vue', 'frontend/src/stores/session.ts', 'frontend/src/modules/people/employees/pages/EmployeeListPage.vue', 'frontend/src/modules/platform/pages/SystemRolesPage.vue', 'frontend/src/modules/platform/components/RoleMembersDrawer.vue', 'frontend/src/modules/platform/pages/SystemPagesPage.vue', 'frontend/src/modules/platform/pages/SystemPageUiPermissionsView.vue']
extras = blobs(p for p in extra_paths if p in tree)
flags = []
examples = {
    'payroll_enabled': ('GET /v1/payroll/runs', 'PayrollRunController', 'PayrollRunService', 'Management payroll pages remain capability/page/scope guarded; normal read does not prove kill-switch gating.'),
    'time_enabled': ('GET /v1/time/attendance', 'AttendanceController', 'AttendanceCalculator', 'Management attendance page normal read uses time capabilities and scope; queued recalculation delivery is a separate untested path.'),
    'self_service_enabled': ('GET /v1/me', 'MeController', 'IntrinsicSessionAuthority', 'AGENTS rules 13/19 prohibit restoring employee self-service. Intrinsic iam.session.manage/account security is not a business self-service portal.'),
    'recruitment_enabled': ('GET /v1/recruitment/requisitions', 'RecruitmentController', 'RecruitmentFunnelService', 'Management recruiting reads use recruitment capabilities; the flag label is not proof that requisition reads are gated.'),
    'export_enabled': ('GET /v1/reporting/exports', 'ReportingController', 'ExportService', 'Export creation/download require owning export/read scopes and reauthorization. No export job or flag change was executed.')
}
feature_source = sources['backend/app/Modules/Platform/Features/FeatureFlagService.php']
for flag, (sample, controller, service, expectation) in examples.items():
    definitions = [loc('backend/app/Modules/Platform/Features/FeatureFlagService.php', i) for i, line in enumerate(feature_source.splitlines(), 1) if "'" + flag + "' =>" in line]
    config_sources = [loc('backend/config/hrms.php', i) for i, line in enumerate(extras.get('backend/config/hrms.php', '').splitlines(), 1) if "'" + flag + "' =>" in line]
    labels = [loc('frontend/src/modules/platform/labels.ts', i) for i, line in enumerate(extras.get('frontend/src/modules/platform/labels.ts', '').splitlines(), 1) if flag + ':' in line]
    sample_row = run_groups.get(sample, [{}])[0]
    runtime_gates = [{'api': api, 'middleware': w} for api, rows in run_groups.items() for row in rows for w in row['middleware'] if w == 'feature:' + flag]
    literal_consumers = []
    for p, text in sources.items():
        for i, line in enumerate(text.splitlines(), 1):
            if flag in line and not line.strip().startswith(('*', '//')):
                literal_consumers.append({'source': loc(p, i), 'role': 'catalog_or_admin_or_install' if any(s in p for s in ('FeatureFlag', 'InstallCommand', '/Demo/')) else 'literal_reference'})
    flags.append({'flag': flag, 'owner': 'Platform', 'code_catalog_sources': definitions, 'config_sources': config_sources, 'label_and_description_sources': labels, 'code_default': False, 'deployment_value': 'NOT_READ', 'authority_order': 'known code catalog -> feature_flags override if present -> hrms.feature_flags config -> code default; values not inspected', 'read_management_api': 'GET /v1/platform/features', 'write_management_api': 'PUT /v1/platform/features/{flag}', 'management_capability_chain': run_groups['PUT /v1/platform/features/{flag}'][0]['middleware'], 'management_page': 'system-settings', 'management_action': 'system.settings.feature.update', 'ensure_feature_alias_source': loc('backend/bootstrap/app.php', 40), 'ensure_feature_enabled_method_source': classes['App' + BS + 'Modules' + BS + 'Platform' + BS + 'Features' + BS + 'EnsureFeatureEnabled']['methods']['handle']['source'], 'runtime_feature_middleware_bindings': runtime_gates, 'literal_application_references': literal_consumers, 'nominal_normal_read_example': sample, 'normal_read_owning_guard_chain': sample_row.get('middleware', []), 'nominal_service_symbol': service, 'sample_controller_symbol': controller, 'normal_read_pages': [x['page_code'] for x in page_for_api.get(sample, [])], 'product_expectation': expectation, 'status': 'CONTROL_BINDING_NOT_OBSERVED', 'not_a_defect_from_name': True, 'current_value_and_disable_effect': 'NOT_TESTED', 'adr_boundary': {'source': loc('docs/adr/0012-configuration-and-feature-release.md', 87, 91), 'text': 'Accepted ADR explicitly says real domain routes do not apply feature:* and flags must not be presented as already gating live modules.'}})
control_rows = []
control_refs = [
    ('CAPABILITY_RELEASE_STATE', 'backend/app/Modules/IAM/Http/Middleware/RequireCapability.php', 'handle', 'Capability active, exact page route state, anchor/scope authorization precede next; independent from platform feature flags.'),
    ('PAGE_STATE', 'backend/app/Modules/IAM/Authorization/PageActionCatalog.php', None, 'Compiled page/action publication and exact-route state is the owning availability path. No live publication value inspected.'),
    ('FEATURE_KNOWN_CATALOG', 'backend/app/Modules/Platform/Features/FeatureFlagService.php', 'enabled', 'Narrow Platform admin flag service; no target module gating asserted.'),
    ('EXPORT_REAUTHORIZATION', 'backend/app/Modules/Reporting/Services/ExportService.php', 'assertExportAllowed', 'Export + report read are AND prerequisites and field/scope ceilings are separate.'),
    ('QUEUE_DISPATCHER_ENVIRONMENT', 'backend/app/Modules/Reporting/Providers/ReportingServiceProvider.php', 'register', 'testing selects inline export; non-testing selects queue dispatch; static branch, no running queue inspected.'),
    ('ATTENDANCE_DISPATCH', 'backend/app/Modules/Time/Providers/TimeServiceProvider.php', 'register', 'Attendance recalculation dispatcher is queue-backed; runtime processing not executed.'),
    ('NOTIFICATION_TRANSPORT', 'backend/app/Modules/Platform/Providers/PlatformServiceProvider.php', 'register', 'Notification transport registration is separate service availability and not the five flags.')
]
for tag, p, method, meaning in control_refs:
    cls = next((k for k, v in classes.items() if v['source']['file'] == p), None)
    meta = classes.get(cls, {})
    info = meta.get('methods', {}).get(method) if method else None
    control_rows.append({'control': tag, 'class': cls, 'source': info['source'] if info else meta.get('source'), 'meaning': meaning, 'deployment_state': 'NOT_READ', 'effect': 'NOT_TESTED'})
write_json('feature-control-map', {'commit': C, 'status': 'STATIC_CATALOG_NOT_RUNTIME_PASS', 'flags': flags, 'other_owned_availability_controls': control_rows, 'management_read_write': [{'api': api, 'runtime_binding': run_groups[api][0], 'source': operations[api][2]['operationId'], 'page_required_by': [x['page_code'] for x in page_for_api.get(api, [])], 'action_keys': [x['key'] for x in action_for_api.get(api, [])]} for api in ('GET /v1/platform/features', 'PUT /v1/platform/features/{flag}')], 'normal_management_page_expectation': 'A legitimate read may succeed when owning capability/page is active and subject is in scope. Lack of feature:* is documented by ADR and does not alone establish a functional defect. Current feature values, live page states, enable/disable behavior, and queue delivery are NOT_TESTED.', 'prohibited_audit_actions': ['No flag write', 'No business write', 'No global config edit', 'No credential acquisition', 'No security bypass payload', 'No shared browser use']})
# Response schema and headers are catalogued, not sampled or compared with a live HTTP response.
response_fields_start = len(field_rows)
response_roots = []
for api, (path, method, op) in sorted(operations.items()):
    for code, response in op.get('responses', {}).items():
        rp, rt, response = resolve(AP, ('paths', path, method, 'responses', code), response)
        for media, content in response.get('content', {}).items():
            schema = content.get('schema', {})
            before = len(field_rows)
            schema_fields(rp, rt + ('content', media, 'schema'), schema, api=api, root=schema.get('$ref', api + ' response ' + str(code)), media=media, category='response_property')
            for row in field_rows[before:]:
                row['response_status'] = str(code)
            response_roots.append({'api': api, 'response_status': str(code), 'media_type': media, 'schema_ref': schema.get('$ref'), 'source': source_for(rp, rt + ('content', media, 'schema'))})
        for name, header in response.get('headers', {}).items():
            hp, ht, header = resolve(rp, rt + ('headers', name), header)
            field_rows.append({'kind': 'response_header', 'api': api, 'response_status': str(code), 'field_path': name, 'source': source_for(hp, ht), 'schema': schema_meta(header.get('schema', {})), 'runtime_response_status': 'NOT_TESTED'})
write_lines('dto-field-input-catalog', field_rows)
write_json('response-schema-denominators', {'commit': C, 'status': 'STATIC_CATALOG', 'api_count': len(operations), 'response_schema_roots': len(response_roots), 'response_schema_rows': len(field_rows) - response_fields_start, 'response_roots': response_roots, 'runtime_http_response_validation_count': 0, 'not_tested_operations': len(operations), 'boundary': 'Each response property path and status is schema-owned. No response example/default values or live business data were obtained.'})

cap_semantics = {
    'GET /v1/org-units/export': {'normal_page': 'hr-departments', 'frontend': 'NOT_OBSERVED_AS_CONCRETE_BUTTON; required API/UI export permission declared, literal export API/cap usage not found in locked concrete page files. Do not infer blocked or executable.', 'backend': 'OrgUnitController::exportTree asserts org.tree.read and org.unit.read in addition to route org.unit.export.', 'sources': [loc('backend/app/Modules/Organization/Http/Controllers/OrgUnitController.php', 58, 64)]},
    'POST /v1/employees/onboard': {'normal_page': 'hr-employees', 'frontend': 'CONJUNCTIVE_STATIC_GUARD_OBSERVED: canOnboard = canManage && session.can(lifecycle.onboarding.manage). Browser effect NOT_TESTED.', 'backend': 'Both middleware prerequisites plus organization onboarding scope assertion.', 'sources': [loc('frontend/src/modules/people/employees/pages/EmployeeListPage.vue', 96, 103), loc('backend/app/Modules/People/Http/Controllers/EmployeeController.php', 370, 382)]},
    'GET /v1/roles/{id}/members': {'normal_page': 'system-roles', 'frontend': 'Reads only opened through allowed(system.roles.members)/role read/object actions; iam.user.read not explicitly checked in drawer load. Projection may withhold action; actual frontend blocking NOT_TESTED.', 'backend': 'iam.role.read AND iam.user.read middleware; primary compiled role read is not a complete guard list.', 'sources': [loc('frontend/src/modules/platform/pages/SystemRolesPage.vue', 146, 150), loc('frontend/src/modules/platform/components/RoleMembersDrawer.vue', 161, 172), loc('frontend/src/stores/session.ts', 75, 85)]},
    'PUT /v1/system/pages/{pageCode}/ui-permissions': {'normal_page': 'system-pages', 'frontend': 'CONJUNCTIVE_STATIC_BUTTON_GUARD_OBSERVED: canBindPermissions && canReadPermissions && canReadUiPermissions. This is a child operation distinct from configure-permissions API; actual child save/runtime behavior NOT_TESTED.', 'backend': 'iam.page.bind-permission AND iam.permission.read middleware; UI permissions are separate authority dimension.', 'sources': [loc('frontend/src/modules/platform/pages/SystemPagesPage.vue', 50, 59), loc('frontend/src/modules/platform/pages/SystemPagesPage.vue', 747, 750)]},
    'GET /v1/recruitment/requisitions/export': {'normal_page': 'recruitment-requests', 'frontend': 'NOT_OBSERVED_AS_CONCRETE_BUTTON; required API is declared but literal export call/cap use not found in concrete page. Normal list has canRead guard; runtime blocking NOT_TESTED.', 'backend': 'RecruitmentController::exportRequisitions also checks recruitment.requisition.read; route export AND read.', 'sources': [loc('backend/app/Modules/Talent/Http/Controllers/RecruitmentController.php', 94, 101), loc('frontend/src/modules/talent/recruiting/pages/RequisitionWorkspacePage.vue', 39, 40)]}
}
for diff in cap_diffs:
    diff['semantics_details'] = cap_semantics.get(diff['api'])
write_json('capability-extra-guard-review', {'commit': C, 'runtime_primary_diff_rows': len(cap_diffs), 'rows': cap_diffs, 'conjunction_source': loc('backend/app/Modules/IAM/Http/Middleware/RequireCapability.php', 42, 118), 'interpretation': 'Every listed capability middleware must authorize before $next. Each handler may add object/date/field checks. pageActions projected keys, UI operations, menu visibility and primary read capability are not interchangeable. Static compiled-primary omissions are catalog gaps, not proof of authorization bypass.', 'security_scope': 'Defensive static metadata only. No role/payload construction or vulnerability reproduction.', 'functional_runtime_validation': 'NOT_TESTED'})

# Generation parity checks and complete static/NOT_TESTED denominator.
def action_tuple(x):
    return (x.get('pageCode'), x.get('key'), x.get('api'), x.get('capability'))
compiled_action_tuples = {action_tuple(x) for x in action_edges}
iam_mount = '/v1'
iam_frag_ops = {m.upper() + ' ' + iam_mount + p: o for p,pi in iam['paths'].items() for m,o in pi.items() if m in METHODS}
iam_fragment_comparison = {
    'file': IA, 'paths': len(iam['paths']), 'operations': len(iam_frag_ops),
    'comparison_prefix': iam_mount, 'servers': [x.get('url') for x in iam.get('servers',[])],
    'unmatched_fragment_keys': sorted(set(iam_frag_ops)-set(operations)),
    'different_operation_ids': sorted(k for k,o in iam_frag_ops.items() if k in operations and o.get('operationId')!=operations[k][2].get('operationId')),
    'boundary': 'IAM fragment is a separate subset reference; not added to canonical denominator.'}
input_action_tuples = {action_tuple(x) for x in ai['actions']}
registry_action_tuples = {(code, x['action_key'], x['api'], x['capability_code']) for code, page in rr['pages'].items() for x in page['actions']}
summary = {
    'commit': C, 'status': 'STATIC_CATALOG_COMPLETE_NOT_RUNTIME_PASS',
    'source_policy': 'All deployed-source assumptions use git ls-tree/show at the fixed commit, never parallel worktree source. Only supplied runtime bindings/companion evidence are read from workspace.',
    'denominators': {'operations': len(operations), 'paths': len(spec['paths']), 'openapi_schema_components': len(spec['components']['schemas']), 'request_body_operations': sum('requestBody' in o for p,m,o in operations.values()), 'parameter_operations': sum(bool(o.get('parameters') or spec['paths'][p].get('parameters')) for p,m,o in operations.values()), 'response_roots': len(response_roots), 'field_catalog_rows': len(field_rows), 'field_catalog_kinds': dict(co.Counter(x['kind'] for x in field_rows)), 'operation_input_rows': len(operation_catalog), 'pages': len(rr['pages']), 'page_actions': len(action_edges), 'service_actions': len(rr['service_actions']), 'service_apis': len(service_apis), 'ui_permission_rows': len(ui['rows']), 'flags': len(flags), 'command_classes': len(commands), 'unique_cli_commands': len({x['name'] for x in commands} | {x['cli']['name'] for x in php['console_closures']}), 'queue_jobs': entry_counts['queue_job'], 'provider_bindings': entry_counts['provider_binding'], 'service_surfaces': entry_counts['service_surface'], 'service_call_edges': len(call_edges)},
    'not_tested': {'functional_http_operations': len(operations), 'live_dto_parameter_validation_operations': len(operations), 'live_response_validation_operations': len(operations), 'pages': len(rr['pages']), 'page_actions': len(action_edges), 'service_actions': len(rr['service_actions']), 'service_apis': len(service_apis), 'flags_current_or_toggle_effect': len(flags), 'command_execution': len({x['name'] for x in commands} | {x['cli']['name'] for x in php['console_closures']}), 'queue_delivery': entry_counts['queue_job'], 'scheduler_runtime_list': 1},
    'functional_runtime_pass_count': 0,
    'locked_source_handler_resolution': {'resolved': len(operation_catalog) - len(missing_handlers), 'unresolved': missing_handlers},
    'iam_fragment_comparison': iam_fragment_comparison,
    'static_generation_parity': {'action_input_vs_page_actions_diff': sorted(input_action_tuples ^ compiled_action_tuples), 'registry_actions_vs_page_actions_diff': sorted(registry_action_tuples ^ compiled_action_tuples),
        'unknown_page_required_apis': sorted(set(page_for_api) - set(operations)),
        'unknown_page_action_apis': sorted(set(action_for_api) - set(operations)),
        'unknown_service_apis': sorted(set(service_apis) - set(operations)),
        'unknown_ui_permission_pages': sorted({x['page_code'] for x in ui['rows']} - rr['pages'].keys()),
        'api_classification_unmapped': sorted(set(operations) - set(page_for_api) - set(service_apis)),
        'openapi_ref_errors': REF_ERRORS},
    'observations': [
        {'id': 'API-CAT-05', 'status': 'LOCKED_SOURCE_HANDLER_METHOD_NOT_FOUND', 'title': 'A registered and documented transfer operation references a controller method absent in locked source.', 'count': len(missing_handlers)},
        {'id': 'API-CAT-01', 'status': 'STATIC_METADATA_GAP_NOT_FUNCTIONAL_BYPASS', 'title': 'Five compound capability chains carry extra prerequisites not listed by primary generated API capability rows.', 'count': len(cap_diffs)},
        {'id': 'API-CAT-02', 'status': 'DOCUMENTED_NOT_WIRED_NOT_INFERRED_DEFECT', 'title': 'Five Platform flags have admin surfaces, but no binding feature middleware; Accepted ADR explicitly documents this boundary.'},
        {'id': 'API-CAT-03', 'status': 'STATIC_SHADOW_DECLARATION_OBSERVED', 'title': 'Three recruitment GET routes are declared twice with different capability chains; later requisition.read declarations match runtime bindings.', 'count': sum(len(v)-1 for v in route_groups.values())},
        {'id': 'API-CAT-04', 'status': 'STATIC_SCHEDULER_UNBOUND_NOT_TESTED_RUNTIME', 'title': 'Compose starts schedule:work but locked app/bootstrap/routes have no application schedule declaration; effects:run-due is a separate command entry.'}],
    'limits': ['Typed PHP receiver graph is static, not dynamic call completeness.',
               'Validation branch union does not prove every field applies to every resource branch.',
               'Security review is defensive metadata only; no exploit, role/payload mutation, or credential reads.',
               'No artisan functional gate, browser, HTTP, business write or global configuration change performed in this subtask.',
               'Existing runtime route evidence does not attest running container source parity.'],
    'outputs': RESULTS
}
write_json('audit-summary', summary)
write_json('source-provenance', {
    'commit': C, 'generated_at': dt.datetime.now(dt.timezone.utc).isoformat(),
    'runtime_evidence': [{'file': str(E / n).replace(BS, '/'), 'sha256': hashlib.sha256(b).hexdigest(), 'bytes': len(b)} for n,b in [('runtime-route-bindings.jsonl',raw_bind),('runtime-routes.json',raw_runtime)]],
    'locked_blobs': [{'file': p, 'git_blob_sha1': tree[p][0], 'bytes': tree[p][1]} for p in sorted(READ_BLOBS)],
    'writes_policy': str(E).replace(BS,'/') + '/backend-runtime-* only',
    'checks': {'php_parser_files': len(sources), 'php_parse_errors': len(php['errors']), 'route_rows_with_unresolved': sum(bool(x['unresolved']) for x in php['routes'])}})
print(json.dumps({'commit': C, 'denominators': summary['denominators'], 'not_tested': summary['not_tested'], 'parity': summary['static_generation_parity'], 'outputs': RESULTS},ensure_ascii=True,indent=2))
