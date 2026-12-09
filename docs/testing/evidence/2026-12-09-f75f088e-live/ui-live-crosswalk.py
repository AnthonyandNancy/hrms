#!/usr/bin/env python3
"""Replay a curated, read-only UI evidence join. No live systems or collectors."""
import argparse
from collections import Counter, defaultdict
import csv
from hashlib import sha256
import json
from pathlib import Path
import re
import runpy
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
PIN = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391'
REPORT = ROOT / 'docs/testing/后台管理系统全量测试与缺陷审计报告.md'
PREFIX = 'ui-live-crosswalk'
STATUSES = {'PASS', 'FAIL', 'BLOCKED', 'NOT_TESTED'}
NODE_LAYERS = {
    'INTERACTION', 'INPUT_INTERACTION', 'FILTER_RESULT', 'READOUT', 'READ_VALUE',
    'UI_STATE', 'VISIBILITY_ONLY',
}
UI_LAYERS = {'READ_GATE_PATH', 'COMMAND_PATH', 'VISIBILITY_ONLY'}


def need(ok, why):
    if not ok:
        raise ValueError(why)


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def index(rows, key):
    out = {}
    for row in rows:
        need(None not in row and None not in row.values(), 'non-rectangular inventory or case index')
        identity = key(row)
        need(identity not in out, 'duplicate inventory key: ' + str(identity))
        out[identity] = row
    return out


def fmt(value):
    return str(value).replace('\t', r'\t').replace('\n', r'\n').replace('\r', r'\r')


def tsv(headers, rows):
    rendered = ['\t'.join(headers)]
    for row in rows:
        need(len(row) == len(headers), 'TSV width mismatch')
        rendered.append('\t'.join(map(fmt, row)))
    return '\n'.join(rendered) + '\n'


def ordered(values):
    return ';'.join(sorted(set(values)))


def station(edges):
    states = {e['result'] for e in edges}
    need(states <= {'PASS', 'FAIL'}, 'unqualified edge')
    return '/'.join(sorted(states)) if states else 'NOT_TESTED'


class Audit:
    def __init__(self):
        def catalog(name):
            return list(csv.DictReader(self.use('frontend-static-inventory-' + name + '.tsv')
                                      .open(encoding='utf-8', newline=''), delimiter='\t'))
        self.inputs = {}
        self.cache = {}
        self.cases = {}
        self.edges = defaultdict(list)
        self.routes = defaultdict(list)
        self.outside = []
        self.sections = {}
        text = REPORT.read_text(encoding='utf-8')
        entries = list(re.finditer(r'^#{1,3} (?:26\.(\d+)\b|(?:2[7-9]|[3-9]\d)\b).*$',
                                   text, flags=re.M))
        for i, entry in enumerate(entries):
            if entry[1] and 1 <= int(entry[1]) <= 16:
                self.sections[int(entry[1])] = text[entry.start():entries[i+1].start() if i+1<len(entries) else len(text)].rstrip()
        need(set(self.sections) == set(range(1, 17)), 'expected report sections 26.1–26.16')
        self.news = {}
        self.nodes = index(catalog('nodes'), lambda r:r['source'])
        self.pages = index(catalog('pages'), lambda r:r['route_name'])
        self.actions = index(catalog('actions'), lambda r:r['action_key'])
        self.ui = index(catalog('ui-permissions'), lambda r:tuple(r[k] for k in ('page_code','permission_key','operation_key')))
        with self.use('live-case-index.tsv').open(encoding='utf-8', newline='') as f:
            self.case_index = index(csv.DictReader(f, delimiter='	'), lambda r:r['case_id'])
        self.pin = json.loads(self.use('frontend-static-inventory-snapshot.json').read_text(encoding='utf-8'))
        need(self.pin['commit'] == PIN and self.git('rev-parse', PIN + '^{tree}').strip() == self.pin['tree'], 'inventory checkout identity')
        self.short = defaultdict(list)
        for source in self.nodes:
            f, l, c = source.rsplit(':', 2)
            short = Path(f).name + ':' + l
            self.short[short].append(source)
            self.short[short + ':' + c].append(source)

    def use(self, filename):
        need(Path(filename).name == filename and not filename.startswith(PREFIX), 'invalid external evidence filename')
        path = HERE / filename
        if filename not in self.inputs:
            self.inputs[filename] = digest(path)
        return path

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=ROOT).decode('utf-8')

    def pinned(self, path, line, fragment):
        need(path in self.pin['sourceBlobs'], 'source absent from pinned frontend snapshot: ' + path)
        if path not in self.cache:
            need(self.git('rev-parse', PIN + ':' + path).strip() == self.pin['sourceBlobs'][path],
                 'pinned blob disagrees: ' + path)
            self.cache[path] = self.git('show', PIN + ':' + path).splitlines()
        lines = self.cache[path]
        need(0 < line <= len(lines) and fragment in lines[line-1], f'pinned anchor {path}:{line}: {fragment}')
        return lines[line-1]

    def evidence(self, ref):
        filename, sep, ptr = ref.partition('#')
        path = self.use(filename)
        if not filename.endswith('.json'):
            need(not sep, 'only JSON pointers supported: ' + ref)
            return path.read_text(encoding='utf-8')
        if filename not in self.news:
            self.news[filename] = json.loads(path.read_bytes())
        value = self.news[filename]
        if ptr:
            need(ptr.startswith('/'), 'invalid JSON pointer ' + ref)
            for part in ptr[1:].split('/'):
                need(not re.search(r'~(?![01])',part), 'invalid escape in JSON pointer ' + ref)
                key = part.replace('~1','/').replace('~0','~')
                try:
                    if isinstance(value,list):
                        need(re.fullmatch(r'0|[1-9][0-9]*', key), 'invalid array index in JSON pointer ' + ref)
                        value = value[int(key)]
                    else:
                        value = value[key]
                except (KeyError, IndexError, TypeError, ValueError) as e:
                    raise ValueError('broken evidence pointer ' + ref) from e
        return value

    def case(self, case_id, section, result, primary, scope, check, *extra, report_token=None):
        need(result in STATUSES and case_id not in self.cases, 'case result/duplicate ' + case_id)
        need((report_token or case_id) in self.sections[section], 'case absent from report ' + case_id)
        need(case_id in self.case_index and self.case_index[case_id]['status']==result,
             'case disagrees with reconciled report index: ' + case_id)
        x = self.evidence(primary)
        supplements = [self.evidence(ref) for ref in extra]
        try:
            verified = check(x,*supplements)
        except (KeyError, IndexError, TypeError) as e:
            raise ValueError('evidence schema disagrees: ' + case_id + ' ' + primary) from e
        need(verified, 'evidence predicate failed: ' + case_id)
        self.cases[case_id] = dict(section=section, result=result,
                                   token=report_token or case_id, refs=[primary,*extra], scope=scope)

    def page(self, case, page, disposition, note):
        need(case in self.cases and page in self.pages, f'unknown case/route {case} {page}')
        need(disposition in {'RENDERED', 'ROUTE_REACHED', 'ROUTE_DENIED', 'BLOCKED'}, 'route observation')
        need(self.cases[case]['result'] in ({'BLOCKED'} if disposition=='BLOCKED' else {'PASS','FAIL'}),
             'ineligible case-route edge ' + case)
        self.routes[page].append((case, disposition, note))

    def edge(self, kind, key, case, page, layer, result, note, ref=None, trace=''):
        need(case in self.cases and page in self.pages and result in {'PASS','FAIL'}, f'invalid edge {case}:{page}')
        claim = self.cases[case]
        need(claim['result'] in {'PASS','FAIL'} and (result != 'FAIL' or claim['result']=='FAIL'),
             f'edge has unqualified result {case}:{note}')
        ref = ref or claim['refs'][0]
        need(ref in claim['refs'], 'edge from unadjudicated input ' + ref)
        record = dict(case=case, page=page, layer=layer, result=result, note=note, evidence=ref, trace=trace)
        need(record not in self.edges[kind,key], f'duplicate evidence edge {case}:{key}')
        self.edges[kind,key].append(record)

    def node(self, case, page, layer, result, note, *short, ref=None):
        need(layer in NODE_LAYERS and short, 'invalid node category/empty')
        for needle in short:
            hits = self.short[needle]
            need(len(hits)==1, f'{needle}: expected unique inventory node, got {hits}')
            key = hits[0]
            n = self.nodes[key]
            need(page in (n['static_pages'] + ',' + n['async_only_pages']).split(',') or
                 n['app_shell_graph'] == 'yes', f'node not reachable from page: {key} {page}')
            path, line, col = key.rsplit(':',2)
            anchor = self.pinned(path, int(line), '<' + n['tag'])
            # AST columns are 1-based UTF-16 code units, not UTF-8 bytes.
            suffix = anchor.encode('utf-16-le')[(int(col)-1)*2:].decode('utf-16-le')
            need(int(col)>0 and re.match(r'<' + re.escape(n['tag']) + r'(?=[\s/>]|$)',suffix),
                 'pinned tag/column mismatch ' + key)
            flags = set(n['roles'].split(','))
            if layer == 'FILTER_RESULT':
                need('filter-def' in flags, 'not an explicit filter definition ' + key)
            if layer in {'INPUT_INTERACTION','READ_VALUE'}:
                need('input' in flags, 'not an input ' + key)
            self.edge('node', key, case, page, layer, result, note, ref)

    def input(self, case, page, result, note, *short):
        self.node(case, page, 'INPUT_INTERACTION', result, note, *short)
        for needle in short:
            n = self.nodes[self.short[needle][0]]
            if 'filter-input-explicit' not in n['roles'].split(','):
                continue
            host = n['field_host']
            if host in self.nodes and 'filter-def' in self.nodes[host]['roles'].split(','):
                fn, ln, col = host.rsplit(':',2)
                self.node(case, page, 'FILTER_RESULT', result, note, Path(fn).name+':'+ln+':'+col)

    def action(self, case, page, key, api, result, note, *checks):
        row = self.actions[key]
        need(row['page_code']==page and row['api']==api, 'compiled page/API mismatch: ' + key)
        need(sum(r['page_code']==page and r['api']==api for r in self.actions.values())==1, 'ambiguous compiled API: ' + key)
        need(len(checks)>=2, 'compiled API equivalence requires dispatch and client path trace')
        trace = [self.action_declaration(row)]
        for file,line,fragment in checks:
            self.pinned(file,line,fragment)
            trace.append(f'{file}:{line}')
        self.edge('compiled-action',key,case,page,'API_EQUIVALENT_EXECUTED',result,note,trace=ordered(trace))

    def action_declaration(self, row):
        source = row['manifest_source']
        path, line, column = source.rsplit(':',2)
        token = json.dumps(row['action_key'],ensure_ascii=False)
        text = self.pinned(path,int(line),'"key": '+token)
        need(text[int(column)-1:].startswith(token), 'compiled key position mismatch: ' + source)
        return source

    def join_literal_action_visibility(self):
        # Inventory explicitly relates an action-node to its literal same-page ActionGate.
        # Reuse only an already-adjudicated visibility observation of that very node and route.
        for (kind,key), links in list(self.edges.items()):
            if kind!='node':
                continue
            n = self.nodes[key]
            action_key = n['literal_action_key']
            if not action_key:
                continue
            declared = self.actions[action_key]
            if key not in declared['same_page_literal_gate_action_nodes'].split(' ; '):
                continue
            for e in links:
                if e['layer']=='VISIBILITY_ONLY' and e['page']==declared['page_code']==n['literal_action_page']:
                    self.edge('compiled-action',action_key,e['case'],e['page'],e['layer'],e['result'],
                              '同页字面 ActionGate 的这个入口只观察明隐；未提交对应编译动作。',
                              e['evidence'],self.action_declaration(declared)+';'+key)

    def permission(self, case, page, permission_key, operation, layer, result, note, where):
        need(layer in UI_LAYERS, 'invalid UI operation category')
        registry = self.pages[page]['registry_page_code']
        key = (registry, permission_key, operation)
        need(key in self.ui, 'UI operation not compiled: ' + str(key))
        if layer == 'READ_GATE_PATH':
            need(operation == 'read', 'read-only claims cannot cover write operations')
        if layer == 'COMMAND_PATH':
            need(operation != 'read', 'command must be distinct from reading')
        file, line, fragment = where
        anchor = self.pinned(file,line,fragment)
        need(permission_key in anchor and (f'"{operation}"' in anchor or f"'{operation}'" in anchor),
             'permission declaration does not match trace: ' + str(key))
        declared = self.ui[key]['source']
        manifest, row, column = declared.rsplit(':',2)
        line_text = self.pinned(manifest,int(row),json.dumps(permission_key,ensure_ascii=False))
        obj = json.loads(line_text[int(column)-1:].strip().removesuffix(','))
        need(tuple(obj[k] for k in ('page_code','permission_key','operation_key'))==key,
             'compiled permission position mismatch: ' + declared)
        self.edge('business-ui',key,case,page,layer,result,note,trace=f'{file}:{line};{declared}')

    def gap(self, case, page, status, anchor, explanation):
        need(case in self.cases and (not page or page in self.pages), 'unknown gap ' + case)
        self.outside.append([case, page, status, anchor, explanation])

    def validate(self):
        need([len(self.pages),len(self.nodes),len(self.actions),len(self.ui)] == [39,3334,208,124],
             'unexpected inventory denominators')
        need(self.cases.keys()==self.case_index.keys(), 'incomplete live case reconciliation')
        need(all(k in {'node','compiled-action','business-ui'} for k,_ in self.edges), 'unknown link kind')
        for filename, expected in self.inputs.items():
            need(digest(HERE / filename) == expected, 'input changed while replaying: ' + filename)
        for (kind,key), edges in self.edges.items():
            for e in edges:
                need(any(r[0]==e['case'] and r[1]!='BLOCKED' for r in self.routes[e['page']]),
                     f"unattributed page {e['case']}/{e['page']}/{kind}/{key}")
        n = self.nodes
        local = [x for x in n.values() if x['scope']=='page-local' and x['static_pages']]
        need(len(local)==3149, 'unexpected local node denominator')
        for rows,pin_key in ((list(n.values()),'allVue'),(local,'uniquePageLocalStatic')):
            for k, f in ROLES.items():
                need(sum(f(x) for x in rows)==self.pin['denominators'][pin_key][METRICS[k]],
                     'snapshot or category mismatch: ' + k)


def flags(r):
    return set(r['roles'].split(','))


ROLES = {
    '全部目录节点': lambda r: True,
    '控件并集': lambda r: bool(flags(r)&{'action','input','widget'}),
    '动作触发节点': lambda r: 'action' in flags(r),
    '输入节点': lambda r: 'input' in flags(r),
    '明示过滤定义': lambda r: 'filter-def' in flags(r),
    '明示过滤输入': lambda r: 'filter-input-explicit' in flags(r),
    '显示字段锚点': lambda r: 'display' in flags(r),
}
METRICS = dict(zip(ROLES, ('nodes','controls','actions','inputs','filters','filterInputs','displayed')))


def counts(evidence_by_target):
    states = Counter(station([e for e in es if e['layer']!='VISIBILITY_ONLY']) for es in evidence_by_target)
    vis = [es for es in evidence_by_target if any(e['layer']=='VISIBILITY_ONLY' for e in es)]
    return {
        'denominator':len(evidence_by_target),
        'asserted':len(evidence_by_target)-states['NOT_TESTED'],
        'pass_only':states['PASS'], 'fail_only':states['FAIL'], 'mixed':states['FAIL/PASS'],
        'not_tested':states['NOT_TESTED'],
        'visibility_only':sum(not any(e['layer']!='VISIBILITY_ONLY' for e in es) for es in vis),
        'visibility_any':len(vis),
        'no_link':states['NOT_TESTED']-sum(not any(e['layer']!='VISIBILITY_ONLY' for e in es) for es in vis),
    }

def classify_routes(a):
    out = {}
    for page in a.pages:
        observations = a.routes[page]
        kinds = {kind for _,kind,_ in observations}
        selected = next((kind for kind in ('RENDERED','ROUTE_REACHED','ROUTE_DENIED','BLOCKED') if kind in kinds),
                        'NOT_TESTED')
        out[page] = selected
    return out


def isolated_groups(a):
    # Report-adjudicated isolated groups are presented separately. Never create live edges.
    rows = re.findall(r'^\| (ISO-DOM-\d{2}) \| ([^|]+) \| (\d+) / (\d+) / 0 \| PASS \|',
                      a.sections[16],re.M)
    groups = [{'group':g,'scope':scope.strip(),'tests':int(t),'assertions':int(n)} for g,scope,t,n in rows]
    need([g['group'] for g in groups]==[f'ISO-DOM-{i:02}' for i in range(1,8)],
         'isolation report group list disagrees')
    total = {key:sum(g[key] for g in groups) for key in ('tests','assertions')}
    need(total=={'tests':81,'assertions':784}, 'isolated report totals disagree')
    return {'groups':groups, **total, 'live_links':0, 'authority':'§26.16'}


def summarize(a):
    scopes = {
        'ordinary_static':lambda r:r['scope']=='page-local' and bool(r['static_pages']),
        'local_async_only':lambda r:r['scope']=='page-local' and not r['static_pages'],
        'shared':lambda r:r['scope']=='shared',
        'app_shell':lambda r:r['scope']=='app-shell',
        'not_joined_to_route':lambda r:r['scope']=='not-joined',
        'all':lambda r:True,
    }
    stats = {scope:{role:counts([a.edges.get(('node',k),[]) for k,r in a.nodes.items()
                                if inside(r) and has_role(r)]) for role,has_role in ROLES.items()}
             for scope,inside in scopes.items()}
    for role in ROLES:
        for measurement in stats['all'][role]:
            need(stats['all'][role][measurement]==sum(stats[s][role][measurement] for s in scopes if s!='all'),
                 f'scope partition mismatch {role}: {measurement}')
    es = lambda k,catalog:[a.edges.get((k,key),[]) for key in catalog]
    act = es('compiled-action',a.actions)
    ui = es('business-ui',a.ui)
    route_stats = Counter(classify_routes(a).values())
    statements = [e for es in a.edges.values() for e in es]
    return {
        'schema_version':1, 'commit':PIN, 'tree':a.pin['tree'], 'report_sections':'26.1–26.16',
        'report_section_sha256':{f'26.{i}':sha256(t.encode('utf-8')).hexdigest()
                                  for i,t in a.sections.items()},
        'input_sha256':dict(sorted(a.inputs.items())),
        'replay_code_sha256':{p.name:digest(p) for p in (Path(__file__),HERE/(PREFIX+'-adjudication.py'))},
        'inventory':a.pin['denominators'],
        'cases':dict(Counter(c['result'] for c in a.cases.values())),
        'cases_with_typed_links':len({e['case'] for e in statements}),
        'links_total':len(statements),
        'links_by_kind':dict(Counter({kind:sum(len(v) for (k,_),v in a.edges.items() if k==kind)
                                      for kind in ('node','compiled-action','business-ui')})),
        'routes':dict(route_stats),
        'route_denominator':len(a.pages),
        'registry_page_codes_rendered':len({a.pages[k]['registry_page_code'] for k,v in classify_routes(a).items()
                                            if v=='RENDERED'}),
        'nodes':stats,
        'compiled_actions':{**counts(act),
                            'same_intent_api_executed':sum(any(e['layer']=='API_EQUIVALENT_EXECUTED' for e in edges) for edges in act),
                            'literal_action_gate_dispatch_proven':0},
        'business_ui':{
            **counts(ui),
            'read_gate_path':counts([[e for e in edges if e['layer']=='READ_GATE_PATH']
                                     for key,edges in zip(a.ui,ui) if key[2]=='read']),
            'command_path':counts([[e for e in edges if e['layer'] in {'COMMAND_PATH','VISIBILITY_ONLY'}]
                                   for key,edges in zip(a.ui,ui) if key[2]!='read']),
        },
        'isolated_not_live':isolated_groups(a),
        'gaps':dict(Counter(row[2] for row in a.outside)),
    }


def render_summary(s):
    n = s['nodes']
    header = '| 目录（唯一锚点，分类重叠） | 分母 | 有行为/取值断言 | 仅 PASS | 仅 FAIL | PASS 与 FAIL | NOT_TESTED | 其中仅明隐 |'
    sep = '|---|---:|---:|---:|---:|---:|---:|---:|'

    def line(label, obj):
        keys = ('denominator','asserted','pass_only','fail_only','mixed','not_tested','visibility_only')
        return '| ' + label + ' | ' + ' | '.join(str(obj[k]) for k in keys) + ' |'

    meta = s['cases']
    route = s['routes']
    iso = s['isolated_not_live']
    out = [
        '# 实机断言 ↔ 前端库存对账（f75f088e）', '',
        f'固定提交 `{s["commit"]}`，树 `{s["tree"]}`。裁定来自主报告 §26.1–26.16；'
        '实机 ID/最终状态与 `live-case-index.tsv` 核对。只复核留存证据，未启动浏览器、数据库、应用或产品门禁。', '',
        f'**用例对账：** {sum(meta.values())} 条唯一 ID，PASS {meta["PASS"]} / FAIL {meta["FAIL"]} / '
        f'BLOCKED {meta["BLOCKED"]} / NOT_TESTED {meta["NOT_TESTED"]}。'
        f'其中 {s["cases_with_typed_links"]} 条可落到至少一个库存目标，共 {s["links_total"]} 条断言→目标关联；'
        '其余为环境、路由、阻塞、非模板或无精确关联。用例不是覆盖分母。','',
        f'**路由对账：** {s["route_denominator"]} 个页面路由模板，对应 {s["inventory"]["registry"]} 个注册页。'
        f'局部渲染 {route.get("RENDERED",0)} 个路由 / {s["registry_page_codes_rendered"]} 个注册页；'
        f'仅到达 {route.get("ROUTE_REACHED",0)}、仅样本拒绝 {route.get("ROUTE_DENIED",0)}、'
        f'仅有阻塞记录 {route.get("BLOCKED",0)}、未关联 {route.get("NOT_TESTED",0)}。'
        '此处每路由只取最高观察层，其他样本仍留在路由表。拒绝和路由到达都不证明页面功能正确。','',
        '## 模板对账','',
        '控件并集＝动作触发节点 ∪ 输入节点 ∪ 组件控件。重复行、选项、共享组件实例不扩充锚点分母。'
        '“有断言”含正常交互、有效参数、渲染状态或当前取值；它不等于业务写命令，也不等于完整控件验收。'
        '仅看到、隐藏、禁用按钮不进断言分子；保留观察证据，但行为仍为 NOT_TESTED。','',
        '### 普通静态页本地并集','',header,sep,
        *(line(k,v) for k,v in n['ordinary_static'].items()),'',
        '### 全库存唯一节点','',header,sep,
        *(line(k,v) for k,v in n['all'].items()),'',
        '全库存比普通页本地并集多：仅异步本地、共享、应用壳和未能接到页面的源锚点。'
        '各部分单独核算见 JSON；动态脚本渲染和运行时展开数不当作模板覆盖行。','',
        '## 编译动作及业务 UI 操作','',header,sep,
        line('编译动作键：同一产品动作与 API 已执行',s['compiled_actions']),
        line('业务 UI：门控路径或实际命令',s['business_ui']),
        line('其中：读取门控路径（本行分母仅 read）',s['business_ui']['read_gate_path']),
        line('其中：实际业务命令（本行分母仅非 read）',s['business_ui']['command_path']),'',
        f'编译动作按 `action_key` 核算，{s["inventory"]["actionApis"]} 个字面 METHOD+path 不替代动作键。'
        '只认同页、同意图、从处理器走到客户端 API 的证据。岗位新增、表单编辑符合关联；'
        '停用/启用虽共用 PATCH，却是另一条状态专用调用，不借记表单编辑。'
        '字面 ActionGate 下可见的入口另外留证，仍不计执行；没有单独证明编译键的命令派发。','',
        '业务 UI 按 `(page_code, permission_key, operation_key)` 核算。'
        '进入目录只是读取门控；读取权限清单不代表执行清单中的操作，看到写入入口不代表授权变更。'
        '命令结果只限本次实机样本，不证明全部角色、范围或失败分支。','',
        '## 判定边界','',
        '- `LIVE-ADM-008/009/010` 采纳定向 Chromium；状态与安全审计用 MySQL 只读聚合佐证。'
        '`LIVE-ADM-011` 的状态重置 FAIL 与 `LIVE-ADM-002` 的关键词重置 FAIL 同为 BUG-0030；'
        '角色筛选 LIVE-ADM-012 有正样本；LIVE-ADM-013/014 的角色和组合复位也归为 BUG-0030。手动清除仍各自保留为 PASS。未补记非空锁定用户、第二页复位或授权变更。',
        '- 岗位创建请求已持久化，回读显示启用；创建响应和审计中的状态仍 FAIL。'
        '培训空态 `LIVE-WS-13` PASS 与重复读取 `LIVE-TRAIN-001` FAIL 分开，'
        '未将第三次请求归给某个模板控件。员工详情 500 不是查看链接跳转失败。',
        '- 对只留路由地址的拒绝页、未区分鼠标/键盘的登录和有多个同意图打开按钮的岗位表单，只保留已定位的断言。'
        '独立列出未定位的触发与显示位置，不给候选节点分摊覆盖。',
        '- 工作台 20 个采样结果中 19 空、1 个非空（假期类型 3 行）；四个筛选仅证实提交和零结果。'
        '台账数量不证明单元格内容，借调详情只核同任职和生效日显示，不证明时点过滤。'
        '没有实际写入证据的报表、薪资、审批、公告、通知及其他命令留为 NOT_TESTED。',
        '- 治理 Chromium 的 DOM 版本探针无结果；筛选复测的公开 meta 同时核对后端及 SPA SHA。'
        '数据库聚合、脚本定位和服务端关联记录只佐证已保存的浏览器断言。'
        '断言限该本地合成部署、已保存的主体/数据/业务日及采样分支；不将浏览器时区等同于公司业务时区。',
        f'- §26.16 的 ISO-DOM-01–07：{iso["tests"]} tests / {iso["assertions"]} assertions。'
        '它们是隔离结果，不贡献任何实机节点、动作或业务 UI 行。','',
        '## 重放和查阅','',
        '在仓库根目录（Python 3.10+，需本地保有锁定 Git 对象和所列附件）：', '',
        '```bash',
        'python docs/testing/evidence/2026-12-09-f75f088e-live/ui-live-crosswalk.py --write',
        'python docs/testing/evidence/2026-12-09-f75f088e-live/ui-live-crosswalk.py --check',
        'python docs/testing/evidence/2026-12-09-f75f088e-live/ui-live-crosswalk-verify.py',
        '```','',
        '- [反向节点账](ui-live-crosswalk-nodes.tsv)、[编译动作账](ui-live-crosswalk-actions.tsv)、'
        '[业务 UI 操作账](ui-live-crosswalk-ui-permissions.tsv)：每个库存 ID 一行，含无合格证据的 NOT_TESTED。',
        '- [原子关联](ui-live-crosswalk-links.tsv)：用例、页面、锚点或键、具体行为、结果及证据 JSON Pointer。'
        '同一节点有不同结果时均保留；空 Pointer 表示所列文件根。'
        '[用例账](ui-live-crosswalk-cases.tsv) 保存主证据和所有补证引用。CASE FAIL 下可有局部 PASS。',
        '- [路由观察](ui-live-crosswalk-routes.tsv)、[不进入分子](ui-live-crosswalk-gaps.tsv)：'
        '包含只证路由、无对应模板、已阻塞和未获证明的断言。'
        '[JSON 对账及指纹](ui-live-crosswalk-summary.json) 保存类别、去重计数、报告段落与输入文件摘要。',
        '- [验证记录](ui-live-crosswalk-verification.log)保存重放与独立对账结果；产品门禁未在本任务重跑。','',
    ]
    return '\n'.join(out)


def render(a):
    files = {}
    by_case = defaultdict(Counter)
    link_rows = []

    def ident(key):
        return '|'.join(key) if isinstance(key,tuple) else key

    def put(name, headers, rows):
        files[name+'.tsv'] = tsv(headers,rows)

    def link_stats(es):
        behavior = [e for e in es if e['layer']!='VISIBILITY_ONLY']
        visible = [e for e in es if e['layer']=='VISIBILITY_ONLY']
        return [station(behavior),station(visible),
                ordered(e['case'] for e in behavior),ordered(e['case'] for e in visible),len(es)]

    def substatus(es,layer):
        return station([e for e in es if e['layer']==layer])

    states = ['assertion_status','visibility_status','assertion_cases','visibility_cases','link_count']
    for (kind,key),es in sorted(a.edges.items()):
        for e in sorted(es,key=lambda e:(e['case'],e['page'],e['layer'],e['result'],e['note'])):
            c = a.cases[e['case']]
            link_rows.append([kind,ident(key),e['case'],c['result'],e['page'],a.pages[e['page']]['route'],
                              e['layer'],e['result'],e['evidence'],e['trace'],e['note']])
            by_case[e['case']][kind]+=1
    put('links',['target_kind','target_id','case_id','case_status','route_name','route_template',
                 'assertion_layer','assertion_result','evidence_ref','pinned_dispatch_or_gate','assertion_limit'],link_rows)
    put('cases',['case_id','status','channel','report_sections','report_row_token','primary_evidence','supporting_evidence',
                 'node_links','compiled_action_links','business_ui_links','assertion_limit'],
        ([cid,c['result'],a.case_index[cid]['channel'],';'.join(f'26.{i}' for i in (c['section'],*c.get('also_sections',[]))),c['token'],c['refs'][0],
          ';'.join(c['refs'][1:]),*(by_case[cid][k] for k in ('node','compiled-action','business-ui')),c['scope']]
         for cid in a.case_index for c in [a.cases[cid]]))

    cols = ['source','scope','static_pages','async_only_pages','app_shell_graph','tag','roles','selectors',
            'label_or_text','binding','handlers','conditions','repeat_at','slot','field_host','form_host']
    put('nodes',cols+states,([*(row[col] for col in cols),*link_stats(a.edges.get(('node',key),[]))]
                             for key,row in sorted(a.nodes.items())))
    cols = ['action_key','page_code','manifest_source','api','label','capability','same_page_literal_gate_action_nodes']
    put('actions',cols+['same_intent_api_execution','literal_action_gate_dispatch']+states,
        ([*(row[col] for col in cols),'EXECUTED' if any(e['layer']=='API_EQUIVALENT_EXECUTED' for e in es) else 'NOT_TESTED',
          'NOT_TESTED',*link_stats(es)]
         for key,row in sorted(a.actions.items()) for es in [a.edges.get(('compiled-action',key),[])]))
    cols = ['page_code','permission_key','operation_key','source','label','operation_label','kind']
    put('ui-permissions',cols+['read_gate_path_status','command_path_status']+states,
        ([*(row[col] for col in cols),substatus(es,'READ_GATE_PATH'),substatus(es,'COMMAND_PATH'),*link_stats(es)]
         for key,row in sorted(a.ui.items()) for es in [a.edges.get(('business-ui',key),[])]))
    chosen = classify_routes(a)
    kinds = ['RENDERED','ROUTE_REACHED','ROUTE_DENIED','BLOCKED']
    put('routes',['route_name','route_template','registry_page_code','entry_sfc','sample_ceiling',
                  *[kind.lower()+'_cases' for kind in kinds],'observation_limits'],
        ([key,row['route'],row['registry_page_code'],row['entry_sfc'],chosen[key],
          *(ordered(cid for cid,k,_ in a.routes[key] if k==kind) for kind in kinds),
          ordered(f'{cid}: {note}' for cid,_,note in a.routes[key])] for key,row in a.pages.items()))
    put('gaps',['case_id','route_name','disposition','source_or_scope','reason'],sorted(a.outside))
    summary = summarize(a)
    files['summary.json'] = json.dumps(summary,ensure_ascii=False,sort_keys=True,indent=2)+'\n'
    files['summary.md'] = render_summary(summary)
    return {HERE/(PREFIX+'-'+suffix):content.encode('utf-8') for suffix,content in files.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--write', action='store_true', help='regenerate the nine local crosswalk artifacts')
    mode.add_argument('--check', action='store_true', help='compare against deterministic offline replay')
    args = parser.parse_args()
    a = Audit()
    runpy.run_path(str(HERE/(PREFIX+'-adjudication.py')))['build'](a)
    a.join_literal_action_visibility()
    a.validate()
    results = render(a)
    if args.write:
        for path, data in results.items():
            path.write_bytes(data)
    else:
        stale = [path.name for path,data in results.items() if not path.is_file() or path.read_bytes()!=data]
        need(not stale, 'missing or different artifacts: ' + ', '.join(stale))
    print(f'Crosswalk {"written" if args.write else "verified"}: {len(results)} artifacts, {len(a.cases)} cases, '
          f'{sum(map(len,a.edges.values()))} links; inventory {len(a.nodes)} nodes / {len(a.actions)} actions / '
          f'{len(a.ui)} business UI rows; {len(a.cache)} pinned source files checked.')


if __name__ == '__main__':
    main()


