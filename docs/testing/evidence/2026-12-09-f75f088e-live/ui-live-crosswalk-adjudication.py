"""Reviewed assertion joins; these predicates validate saved observations, not the app."""


def build(audit):
    case, anchor = audit.case, audit.pinned
    P, N, I, gap = audit.page, audit.node, audit.input, audit.gap
    primary = 'frontend/src/'
    G = 'modules/platform/'
    EMP = 'modules/people/employees/'
    POS = 'modules/people/positions/'
    REP = 'modules/reporting/'
    LOCAL = 'local'  # provenance marker key in stored Chromium evidence
    sub = 'system-page-ui-permissions'
    emp, detail, pos = 'hr-employees', 'employee-detail', 'hr-positions'

    def ts(name, pointer=''):
        return name + '.json' + ('#' + pointer if pointer else '')

    def render(cid, page, note='当次局部界面已渲染；不证明页面全部功能'):
        P(cid,page,'RENDERED',note)

    def passnode(cid, page, layer, note, *nodes, ref=None):
        N(cid,page,layer,'PASS',note,*nodes,ref=ref)

    def failnode(cid, page, layer, note, *nodes):
        N(cid,page,layer,'FAIL',note,*nodes)

    def present(cid, page, note, *nodes):
        passnode(cid,page,'VISIBILITY_ONLY',note,*nodes)

    def passed(cid, page, note, *nodes):
        passnode(cid,page,'INTERACTION',note,*nodes)

    def value(cid, page, note, *nodes):
        passnode(cid,page,'READOUT',note,*nodes)

    def state(cid, page, note, *nodes):
        passnode(cid,page,'UI_STATE',note,*nodes)

    def recorded(cid, page, rel_file, line, needle, note, result='ASSERTION_OUTSIDE_INVENTORY'):
        # A non-denominator fact may be located exactly without adding a node to the inventory.
        f = primary + rel_file
        anchor(f,line,needle)
        gap(cid,page,result,f'{f}:{line}',note)

    def when(cid, page, layer, note, rel_file, line, needle):
        f = primary + rel_file
        anchor(f,line,needle)
        short = f.rsplit('/',1)[-1] + ':' + str(line)
        if (len(audit.short[short])==1 and
                audit.short[short][0].rsplit(':',2)[:2]==[f,str(line)]):
            passnode(cid,page,layer,note,short)
        else:
            recorded(cid,page,rel_file,line,needle,note)

    def gate(cid, route, key, op, filename, line, note=None, layer='READ_GATE_PATH', outcome='PASS'):
        audit.permission(cid,route,key,op,layer,outcome,note or
                         '此主体实际走通显式读取门控后的对应界面；不检验缺授权、对象范围或字段上限。',
                         (primary+filename,line,key))

    def submit(cid, page, note, *hosts):
        passed(cid,page,note,'SearchPanel.vue:79',*hosts)

    def reset(cid, page, note, *hosts):
        passed(cid,page,note,'SearchPanel.vue:88',*hosts)

    login = ts('auth-dashboard')
    pre = ts('browser-preflight')
    db = ts('db-aggregate')
    edb = ts('employee-date-aggregate')
    gdb = ts('governance-aggregate-read-only')
    post_log = ts('correlated-server-requests')
    lf = 'views/LoginView.vue'
    sf = 'layouts/AppShell.vue'
    login_inputs = ('LoginView.vue:160','LoginView.vue:177')
    # §26.4–26.5: source/browser/runtime separation.
    cid = 'LIVE-ENV-001'
    case(cid,4,'PASS',pre,'部署及 SPA 版本与固定提交同源、就绪 200；无模板节点。',
         lambda x: x['checks'][0]['data']['commit']==audit.pin['commit']==x['checks'][0]['data']['spa_build_sha']
         and x['checks'][0]['http']==200 and x['checks'][1]['http']==200 and x['checks'][1]['data']['status']=='ready')
    gap(cid,'','ENVIRONMENT_ONLY','/v1/meta; /v1/health/ready','没有资格覆盖页面动作。')
    cid = 'LIVE-AUTH-001'
    case(cid,4,'PASS',ts('auth-dashboard','/redirect'),'匿名访问看板时被引至登录并保留目标。',
         lambda x: x=={'destination':'/login','target':'/dashboard'})
    P(cid,'dashboard','ROUTE_DENIED','匿名会话门禁；不是业务权限拒绝测试。')
    P(cid,'login','ROUTE_REACHED','重定向目标为登录页；未在此条执行登录控件。')
    gap(cid,'login','ROUTE_ONLY','/login','重定向不是登录表单提交。')
    cid = 'LIVE-AUTH-002'
    case(cid,4,'PASS',ts('browser-preflight','/emptyLogin'),'空账号及空密码：两条本地校验提示；无登录请求。',
         lambda x: x['observations']['onLogin'] and not x['authLoginPostObserved'] and
         {(z['id'],z['text']) for z in x['observations']['errors']}==
         {('login-username-error','请输入账号'),('login-password-error','密码至少 8 位')})
    render(cid,'login')
    I(cid,'login','PASS','验证两字段的空输入校验；未请求登录 API。',*login_inputs)
    recorded(cid,'login',lf,171,'id="login-username-error"','账号校验提示。')
    recorded(cid,'login',lf,190,'id="login-password-error"','密码校验提示。')
    gap(cid,'login','TRIGGER_NOT_IDENTIFIED','LoginView.vue:158; LoginView.vue:192',
        '已证表单校验，但留存 MCP 观察未区分表单按钮和输入框回车。')
    cid = 'LIVE-AUTH-003'
    case(cid,4,'PASS',ts('auth-dashboard','/invalid'),'普通无效合成账号登录：期望的 401，中文错误并留在登录页。',
         lambda x: x['status']==401 and x['stayedOnLogin'] and x['message']=='账号或密码错误' and x['check'])
    render(cid,'login')
    I(cid,'login','PASS','当前输入组合触发正常登录拒绝；不检验其他账户状态。',*login_inputs)
    when(cid,'login','UI_STATE','中文账号或密码错误；非 Axios 原始提示。',lf,149,'<el-alert')
    cid = 'LIVE-AUTH-004'
    case(cid,4,'PASS',login,'合成管理员成功提交，主体及权限 bootstrap，回到看板，7 张指标卡。',
         lambda x: x['landingPage']=='/dashboard' and x['authenticatedDashboard']['metricCards']==7 and
         all(any(path in s and '[200]' in s for s in x['loginPassEvidence'])
             for path in ('/v1/auth/login','/v1/me =>','/v1/me/permissions')))
    render(cid,'login')
    render(cid,'dashboard')
    I(cid,'login','PASS','正常登录表单的账号、密码输入组合。',*login_inputs)
    recorded(cid,'login',lf,44,'function submitLogin','两次 MCP 登录提交已证；按钮或输入框回车未区分，且登录没有同意图编译动作键。',
             'TRIGGER_NOT_IDENTIFIED')
    gap(cid,'dashboard','ROUTE_AND_COUNT_ONLY','/dashboard','7 张卡片为聚合，不对未逐项验证的指标增加字段覆盖。')
    dash = 'dashboard'
    cid = 'LIVE-DASH-001'
    case(cid,4,'PASS',ts('auth-dashboard','/dashboardRefreshAndSearch'),
         '点击刷新仅一个当前日 GET；在职 18、试用期 1 与持久聚合相符。',
         lambda x,y: len(x['requests'])==2 and x['refresh']['status']==200 and
         x['draftBeforeSubmit']['dashRequestCount']==1 and
         [(r['code'],r['value']) for r in x['refresh']['metrics']]==
         [('headcount',y['workforce_facts']['effective_unarchived']),('probation',int(y['workforce_facts']['probation']))]
         and '18人' in x['currentCard'],db)
    render(cid,dash)
    passed(cid,dash,'刷新仅一个请求，随后输入草稿未额外请求。','DashboardPage.vue:188')
    when(cid,dash,'READOUT', '仅当前抽样指标数值；不扩成全卡片字段。',REP+'components/MetricCard.vue',58,'data-testid="metric-value"')
    cid = 'LIVE-DASH-002'
    case(cid,4,'PASS',ts('auth-dashboard','/dashboardRefreshAndSearch'),
         '先改日期不请求，再查询取 11-24；所选业务日与 UI/API 一致，仅授权范围 0。',
         lambda x: x['draftBeforeSubmit']=={'value':'2026-11-24','dashRequestCount':1} and
         x['search']['query']['as_of']==x['search']['asOf']=='2026-11-24' and '0人' in x['historicalCard'])
    render(cid,dash)
    I(cid,dash,'PASS','修改草稿与明确查询分开，as_of 精确透传。','DashboardPage.vue:204')
    submit(cid,dash,'提交后选定日匹配接口。','DashboardPage.vue:192')
    when(cid,dash,'READOUT','历史卡的标题日期及范围内的数值。',REP+'components/MetricCard.vue',48,'<article')
    drill = ts('BUG-0025-dashboard-drilldown','/retest')
    cid = 'LIVE-DASH-003'
    case(cid,4,'FAIL',ts('dashboard-authorized-date-retest'),
         '12-10 与 11-24 两类日期下钻均丢失日期；URL 正确，目标日期控件及 GET 回落 12-09。',
         lambda x,y: x['reproduced'] and x['drillRoute'].endswith('2026-12-10') and
         x['afterDrill']['query']['as_of']==x['drillField']=='2026-12-09' and
         x['manualDate']['query']['as_of']=='2026-12-10' and
         y['headcount']['route'].endswith('2026-11-24') and y['headcount']['api']['query']['as_of']=='2026-12-09',drill)
    render(cid,dash)
    render(cid,emp)
    failnode(cid,dash,'INTERACTION','仅在职卡下钻的日期继承链失败；不外推其他下钻。','MetricCard.vue:74')
    failnode(cid,emp,'UI_STATE','跳转后业务日初始化与 URL 不一致；不是手工日期输入失败。','EmployeeFilter.vue:91')
    cid = 'LIVE-DASH-004'
    case(cid,4,'FAIL',drill,'试用期卡 1，经下钻后名册仍 18（17 ACTIVE、1 PROBATION）；不推断未测指标。',
         lambda x: '1人' in x['probation']['label'] and x['probation']['shownRows']==18 and
         x['probation']['api']['statusCounts']=={'ACTIVE':17,'PROBATION':1})
    render(cid,dash)
    render(cid,emp)
    failnode(cid,dash,'INTERACTION','仅试用期卡下钻未传递指标过滤条件。','MetricCard.vue:74')
    failnode(cid,emp,'READOUT','目标列表渲染 18 而非该指标的 1 行；不等于列值各自错误。','EmployeeTable.vue:93')
    gap(cid,emp,'NO_TARGET_FILTER_CONTROL','status','缺少该下钻的条件映射；不假设有独立试用期筛选模板。')

    # §26.7 employees. Query counts are not individual cell values.
    emp_list_file = EMP+'pages/EmployeeListPage.vue'
    filt, table = 'EmployeeFilter.vue:70', 'EmployeeTable.vue:93'
    es = 'employee-list-cases'
    ert = 'employee-list-retest'
    ef = 'employee-department-pagination-retest'
    cid = 'LIVE-EMP-001'
    case(cid,7,'PASS',ts(es,'/results/0'),'一次默认读取：1/20、不含已归档、API/UI/事实 18。',
         lambda x,y: x['id']==cid and x['status']=='PASS' and x['actual']['http']==200 and
         x['actual']['requests']==1 and x['actual']['query']==dict(as_of='2026-12-09',page='1',page_size='20',include_archived='0')
         and x['actual']['total']==x['actual']['ui']==y['workforce_facts']['effective_unarchived']==18,db)
    render(cid,emp)
    value(cid,emp,'默认名册行数 18；各列值未因此验证。',table)
    gate(cid,emp,'people.employee','read',emp_list_file,311)

    search_assertions = [
        (2,'输入前后空格，实际提交非空去首尾空格关键词，唯一行。',1,lambda x: x['exactCodeMatch']),
        (3,'输入普通编号前缀，返回的匹配集合有 6 行。',6,lambda x: x['sameSet'] and x['expectedMatches']==6),
        (4,'无匹配词为 0，显示空而非错误。',0,lambda x: x['emptyState'] and bool(x['actual']['query']['q'])),
        (5,'纯空格查询不发送 q，回到正常名册 18。',18,lambda x: 'q' not in x['actual']['query']),
    ]
    for number, note, n, checks in search_assertions:
        cid = f'LIVE-EMP-{number:03}'
        case(cid,7,'PASS',ts(es,f'/results/{number-1}'),note,
             lambda x: x['id']==cid and x['status']=='PASS' and x['actual']['http']==200 and
             x['actual']['total']==x['actual']['ui']==n and checks(x))
        render(cid,emp)
        I(cid,emp,'PASS',note,'EmployeeFilter.vue:81')
        submit(cid,emp,note,filt)
        if n:
            value(cid,emp,'只计此筛选后的行数。',table)
        else:
            state(cid,emp,'名册无匹配的空态。','EmployeeListPage.vue:388')

    for i, (suffix, date, http, n) in enumerate([('A','2026-11-24',403,0),('B','2026-12-10',200,18)]):
        cid = 'LIVE-EMP-006'+suffix
        note = '明确提交业务日；真实拒绝（不是空态）。' if i==0 else '明确提交有权非默认业务日，18 行和同日聚合一致。'
        field = 'beforeGrant' if i==0 else 'inGrant'
        case(cid,7,'PASS',ts(ert,f'/results/{i}'),note,
             lambda x,y: x['id']==cid and x['status']=='PASS' and x[field]['query']['as_of']==date
             and x[field]['http']==http and x[field]['shown']==n and not x[field]['emptyState']
             and x[field]['forbiddenState']==(i==0) and (i==0 or y['countsScopedByValidAssignmentNotRole'][date]==n),edb)
        render(cid,emp)
        I(cid,emp,'PASS',note,'EmployeeFilter.vue:91')
        submit(cid,emp,note,filt)
        if i:
            value(cid,emp,'仅 12-10 名册行数。',table)
        else:
            when(cid,emp,'UI_STATE','页面内 403 拒绝，不是路由拒绝或无数据。',emp_list_file,370,'你没有查看员工列表的权限')

    cid = 'LIVE-EMP-007'
    case(cid,7,'PASS',ts(ert,'/results/2'),'包含已归档由 0→1；重置恢复 0、无 q。未证明历史归档结果。',
         lambda x: x['id']==cid and x['enabled'] and x['withArchiveFlag']['query']['include_archived']=='1' and
         x['reset']['query']['include_archived']=='0' and 'q' not in x['reset']['query'] and x['reset']['shown']==18)
    render(cid,emp)
    I(cid,emp,'PASS','复选和复位正确传参，不是归档命令。','EmployeeFilter.vue:112')
    reset(cid,emp,'复位清关键词与 include_archived。',filt)
    cid = 'LIVE-EMP-008'
    case(cid,7,'PASS',ts(ert,'/results/3'),'页大小 10；2 页 10+8、不重叠、集合完整，末页下一页禁用。',
         lambda x: x['id']==cid and x['pageSizeControl']==1 and
         x['page1']['query']['page_size']==x['page2']['query']['page_size']=='10' and
         x['page1']['shown']==10 and x['page2']['shown']==8 and
         x['noOverlap'] and x['exhaustive'] and x['lastDisabled'])
    render(cid,emp)
    passed(cid,emp,'分页控件实际切换每页条数和页码；不数 Element Plus 生成的各子按钮。','EmployeeTable.vue:176')
    value(cid,emp,'10+8 行集合核对。',table)
    cid = 'LIVE-EMP-009'
    case(cid,7,'PASS',ts(es,'/results/8'),'过滤唯一行的查看打开同任职档案；仅身份关联，未核对详情字段。',
         lambda x: x['id']==cid and x['list']['ui']==1 and x['routeMatch'] and
         x['detail']['http']==200 and x['detail']['sameIdentity'])
    render(cid,emp)
    P(cid,detail,'ROUTE_REACHED','详情 URL 和 API 对象一致；无逐字段 DOM 比较。')
    passed(cid,emp,'唯一行查看跳转对应任职。','EmployeeTable.vue:140')
    # The pinned detail layout is wrapped by the read gate, but EMP-009's saved
    # assertion compares URL/API identity, not a gated DOM field. No read-gate promotion here.
    for i, note in enumerate([
            '部门所选项目 7；组合无匹配为 0；清除部门和关键词恢复 18。',
            '从第 2 页提交关键词，回第 1 页并唯一匹配。']):
        cid = f'LIVE-EMP-{10+i:03}'
        case(cid,7,'PASS',ts(ef,f'/results/{i}'),note,
             lambda x,y: x['id']==cid and x['status']=='PASS' and
             (y['department']['shown']==x['independentDepartmentCount']==7 and
              y['department']['assignmentOrgs']==[int(y['department']['query']['org_unit_id'])] and
              y['combined']['empty'] and y['reset']['total']==18 and
              not {'q','org_unit_id'}.intersection(y['reset']['query']) if i==0 else
              y['page2BeforeKeyword']['query']['page']=='2' and y['keywordAfterPage2']['query']['page']=='1' and
              y['keywordAfterPage2']['shown']==1 and y['keywordAfterPage2']['syntheticMatch']),ts(ef,'/observations'))
        render(cid,emp)
        I(cid,emp,'PASS',note,*(['EmployeeFilter.vue:101','EmployeeFilter.vue:81'] if i==0 else ['EmployeeFilter.vue:81']))
        submit(cid,emp,note,filt)
        value(cid,emp,note,table)
        if i==0:
            reset(cid,emp,'清除部门及关键词；现有页大小不扩作其它场景。',filt)
        else:
            passed(cid,emp,'仅先进入第 2 页、再通过查询回首页。','EmployeeTable.vue:176')

    # §26.10. Projections, DOM visibility and execution are independent axes.
    roles = lambda i: ts('role-browser-live',f'/results/{i}')
    iam = 'iam-matrix-summary.md'
    denial = lambda x,p: x['deniedPage']['intended']==p and x['deniedPage']['path']=='/forbidden' and (
        x['deniedPage']['from']==p and x['deniedPage']['reason']=='PAGE_NOT_GRANTED' and
        x['deniedPage']['protectedPageApiCount']==0)
    def no_employee_controls(x):
        return x['employeeList']['buttons']=={'create':False,'import':False,'export':False,'archive':0}

    for i, number, n, expected_roles in [
        (0,1,18,{'HR_ADMIN','AUDITOR','ATTENDANCE_SPECIALIST'}),(1,4,4,{'LINE_MANAGER'})]:
        cid = f'LIVE-IAM-{number:03}'
        case(cid,10,'PASS',roles(i),
             '组合角色从员工菜单读名册 18。' if i==0 else '直属经理名册 4；新建/导入/导出/归档均不渲染。',
             lambda x,y: set(r['code'] for r in x['permissions']['roles'])==expected_roles and
             x['navigation']['employeeLink'] and x['employeeList']['http']==200 and
             x['employeeList']['total']==x['employeeList']['shown']==n and y['workforce_facts']['effective_unarchived']==18 and
             (i==0 or no_employee_controls(x)),db)
        render(cid,emp)
        value(cid,emp,f'该角色样本仅核对可读名册 {n} 行与聚合，不涉及字段上限。',table)
        gate(cid,emp,'people.employee','read',emp_list_file,311)
        recorded(cid,emp,sf,167,"emit('navigate')",'实用菜单链接由 h() 生成；不属于 Vue 模板节点分母。')
    def employee_visibility(cid):
        present(cid,emp,'当前主体新增、导入、导出、归档入口不渲染；无执行和因果隔离。',
                'EmployeeListPage.vue:316','EmployeeListPage.vue:320','EmployeeListPage.vue:326','EmployeeTable.vue:141')
        for op, line in [('create',315),('import',318),('export',324),('delete',404)]:
            gate(cid,emp,'people.employee',op,emp_list_file,line,'仅发布态控件不渲染；没有调用这些业务操作。',layer='VISIBILITY_ONLY')
    employee_visibility('LIVE-IAM-004')
    cid = 'LIVE-IAM-002'
    case(cid,10,'PASS',roles(0),'当前组合角色的角色页面被路由拒绝；名册写入口不渲染。',
         lambda x,y: denial(x,'/system/roles') and no_employee_controls(x) and 'employee' in y,iam)
    render(cid,emp)
    P(cid,'system-roles','ROUTE_DENIED','路由投影拒绝，无业务 GET；非 role:read gate 测试。')
    P(cid,'forbidden','ROUTE_REACHED','浏览器只核验拒绝页地址及查询参数，未核验拒绝页 DOM。')
    employee_visibility(cid)
    recorded(cid,'forbidden','views/ForbiddenView.vue',27,'route.query.from','只核对 /forbidden 目标及 from 路径，不断言未保存的具体文案。')
    cid = 'LIVE-IAM-003'
    case(cid,10,'FAIL',roles(0),'可见员工详情正确导航，但 API 500；请求与脱敏服务端记录关联。',
         lambda x,y: x['employeeDetail']['pathnameMatches'] and x['employeeDetail']['http']==500
         and y['requestId']==x['employeeDetail']['requestId'] and y['queryException']
         and y['server'][0]['status']==500,ts('employee-detail-server-log'))
    render(cid,emp)
    P(cid,detail,'ROUTE_REACHED','已到详情地址；业务详情读取失败。')
    passed(cid,emp,'查看链接完成路由导航；不要将随后的请求失败误记成链接未工作。','EmployeeTable.vue:140')
    gap(cid,detail,'FAILED_NETWORK_NOT_DOM','GET /v1/employees/{id}','详情请求失败，但未留存具体详情错误模板检查，不标错特定输入、字段或 UI 读取门控。')
    cid = 'LIVE-IAM-005'
    case(cid,10,'PASS',roles(1),'直属经理合法可见任职详情 API 200 且同主体；角色管理路由拒绝。',
         lambda x: x['employeeDetail']['pathnameMatches'] and x['employeeDetail']['sameAsVisibleRow'] and
         x['employeeDetail']['http']==200 and denial(x,'/system/roles'))
    render(cid,emp)
    P(cid,detail,'ROUTE_REACHED','有权同主体读取；没有精确的详情字段或业务 read 门控断言。')
    P(cid,'system-roles','ROUTE_DENIED','只有页面投影拒绝。')
    P(cid,'forbidden','ROUTE_REACHED','浏览器只核验拒绝页地址及查询参数，未核验拒绝页 DOM。')
    passed(cid,emp,'合法名单「查看」链接对应任职。','EmployeeTable.vue:140')
    cid = 'LIVE-IAM-006'
    case(cid,10,'PASS',roles(0),'组合角色与直属经理：账号资料、改密可用入口；两次正常退出并匿名重访。',
         lambda x,y: all(z['account']['profileShown'] and z['account']['expectedActor'] and z['account']['passwordControl']
                         and z['logout']['http']==200 and z['afterLogout']['http']==401 and
                         z['afterLogout']['redirect']=='/login' and z['afterLogout']['returnPath']=='/hr/employees'
                         for z in (x,y)),roles(1))
    render(cid,'account')
    P(cid,'login','ROUTE_REACHED','两个会话退出后的重访被重定向；并未检查登录 DOM。')
    P(cid,emp,'ROUTE_DENIED','退出后匿名重访；不是员工名册业务读取门控。')
    # role-browser-checks only checks profile container and API actor identity, not the exact DOM username cell.
    present(cid,'account','只查改密按钮可用，未打开/提交改密。','AccountSecurityPage.vue:271')
    passed(cid,'account','真实退出后单独重访 401，不是撤销全部/其他会话。','AppShell.vue:456','AppShell.vue:469')
    gap(cid,'account','NO_COMPILED_LOGOUT_KEY','POST /v1/auth/logout','普通退出与生成目录的 logout-all、撤销会话是不同端点。')
    cid = 'LIVE-IAM-007'
    case(cid,10,'PASS',roles(2),'无业务角色样本正常登录、无业务菜单；员工页面在路由层拒绝。',
         lambda x: x['login']['http']==200 and x['permissions']['roles']==[] and x['permissions']['menuTargets']==[]
         and denial(x,'/hr/employees') and x['contextClosed'])
    render(cid,'login')
    P(cid,emp,'ROUTE_DENIED','没有名册业务请求；不列为 people.employee:read 的操作执行。')
    P(cid,'forbidden','ROUTE_REACHED','浏览器只核验拒绝页地址及查询参数，未核验拒绝页 DOM。')
    gap(cid,emp,'PAGE_PROJECTION_ONLY','/forbidden','无业务角色门禁，不证明其它身份或请求的拒绝。')
    cid = 'LIVE-IAM-008'
    case(cid,10,'NOT_TESTED',roles(2),'无角色账号未进入账号页投影，未执行密码/MFA/注销其他会话。',
         lambda x: x['permissions']['access']['/account'] is None and 'account' not in x)
    gap(cid,'account','NOT_TESTED','/account','退场补偿也不构成独立会话功能全检查。')
    cid = 'LIVE-IAM-009'
    case(cid,10,'NOT_TESTED',roles(0),'只见个别字段存在性；实际数据掩码、字段审计、任职期及纯角色变化未核验。',
         lambda x: 'fieldPresence' in x['employeeDetail'])
    gap(cid,detail,'NOT_TESTED','P0–P3','不把字段存在性误作遮罩验证。')

    # §26.11 positions. HTTP acceptance, reloaded fields, and response contract are separate.
    pp = POS+'pages/PositionWorkspacePage.vue'
    pa = POS+'api.ts'
    pos_form = 'position-form-negative'
    pos_before = ts('position-db-before')
    pos_created = ts('position-db-created')
    pos_edit = ts('position-edit-disable')
    pos_last = ts('position-reenable-final-disable')
    pos_final = ts('position-db-final')
    status_column = 'PositionTable.vue:148'
    start_input,end_input = 'PositionFormDrawer.vue:270','PositionFormDrawer.vue:282'
    fields = {2:('PositionFormDrawer.vue:228','PositionFormDrawer.vue:238'),3:('PositionFormDrawer.vue:260',),
              4:(start_input,end_input)}
    cid = 'LIVE-POS-001'
    case(cid,11,'PASS',ts(pos_form,'/baseline'),'岗位初始空态，页面/接口/MySQL=0。',
         lambda x,y: x['id']==cid and x['http']==200 and x['emptyUi'] and
         x['total']==y['targetCount']==y['otherPositionRows']==0,pos_before)
    render(cid,pos)
    when(cid,pos,'UI_STATE','未建立专用记录前的空台账。',pp,628,'暂无岗位')
    gate(cid,pos,'people.position','read',pp,472)
    for number, note, marker in [
            (2,'空编码与名称见必填提示，无变更请求。','required'),
            (3,'核定编制 -1 被本地校验拒绝，无变更请求。','negative'),
            (4,'生效与失效同一天有本地校验，无变更请求。','message'),
            (5,'取消关闭表单，仍为空，无变更请求。','drawerClosed')]:
        cid = f'LIVE-POS-{number:03}'
        case(cid,11,'PASS',ts(pos_form,f'/results/{number-2}'),note,
             lambda x,y: x['id']==cid and x['status']=='PASS' and x[marker] and x['noWrite'] and y==[]
             and (number!=4 or x['start']==x['end']) and (number!=5 or x['empty']),ts(pos_form,'/writes'))
        render(cid,pos)
        if number in fields:
            I(cid,pos,'PASS',note,*fields[number])
        else:
            # "取消" template footer is the unique explicit cancel; no transition sent.
            passed(cid,pos,note,'PositionFormDrawer.vue:330')
    cid = 'LIVE-POS-006'
    case(cid,11,'FAIL',ts('position-create-response'),'同一次创建 POST 201、实存 ACTIVE/刷新启用；响应及创建审计的 status 为空。',
         lambda x,y,z,w: x['writes']==[{'method':'POST','path':'/v1/positions'}] and x['api']['http']==201 and
         x['api']['status']=='' and x['ui']['shown'] and x['ui']['drawerClosed'] and x['ui']['codeMatch'] and x['ui']['headcountMatch'] and
         x['ui']['statusLabelAfterListReload']=='启用' and y['rows'][0]['status']=='ACTIVE' and
         y['audit'][0]['request_id']==z['audit'][0]['request_id']==x['api']['requestId'] and z['audit'][0]['after_status']=='' and
         any(e['request_id']==x['api']['requestId'] and e['route']=='positions.store' and e['status']==201 for e in w['matchRows']),
         pos_created,pos_final,post_log)
    render(cid,pos)
    passed(cid,pos,'新建表单保存发出一次创建请求并关闭；动作响应契约另判失败。','PositionFormDrawer.vue:331')
    gap(cid,pos,'TRIGGER_NOT_IDENTIFIED','PositionWorkspacePage.vue:499; PositionWorkspacePage.vue:631',
        '两个同名新增入口指向同一抽屉；已证保存，不凭普通创建响应归入某个打开按钮。')
    state(cid,pos,'提交后新建抽屉已关闭。','PositionFormDrawer.vue:209')
    I(cid,pos,'PASS','专用记录的输入编码和编制实际进入创建并与重读相符。',
      'PositionFormDrawer.vue:228','PositionFormDrawer.vue:260')
    value(cid,pos,'创建后列表状态显示启用，不等于 POST 响应枚举正确。',status_column)
    value(cid,pos,'只核合成行编码一致。','PositionTable.vue:113')
    value(cid,pos,'只核核定编制为 2，不验证同一显示锚点上的在岗与空缺。','PositionTable.vue:137')
    audit.action(cid,pos,'org.positions.create','POST /v1/positions','FAIL',
                 '窗口实际触发唯一对应创建路径；201 已持久化，但 status 响应/审计不合法。非 ActionGate 键执行证明。',
                 (primary+pp,813,'@save="savePosition"'),
                 (primary+pp,377,"drawerMode.value === 'create'"),(primary+pp,378,'await createPosition'),
                 (primary+pa,367,'resourcePost'),(primary+pa,368,"'/v1/positions'"))
    gate(cid,pos,'people.position','create',pp,498,
         '正常产品新增工作流发出了 POST，对应目录的 create 意图；响应/审计 FAIL。不证明走过页首按钮或其门控。',
         layer='COMMAND_PATH',outcome='FAIL')

    cid = 'LIVE-POS-007'
    case(cid,11,'PASS',pos_edit,'同一行打开、编码/部门/生效日只读；改名和核定编制，PATCH 200，刷新及存量一致。',
         lambda x,y,w: x['readDetailVisible'] and x['editPass'] and all(x['readOnly'].values()) and
         x['edit']['titleMatches'] and x['edit']['http']==200 and x['edit']['headcount']==y['rows'][0]['headcount_limit']==3 and
         y['audit'][1]['request_id']==x['edit']['requestId'] and
         any(e['request_id']==x['edit']['requestId'] and e['method']=='PATCH' and e['status']==200 for e in w['matchRows']),
         pos_final,post_log)
    render(cid,pos)
    passed(cid,pos,'正常合成行详情 → 编辑表单 → 保存，PATCH 成功。','PositionTable.vue:173','PositionFormDrawer.vue:331')
    gap(cid,pos,'TRIGGER_NOT_IDENTIFIED','PositionWorkspacePage.vue:672; PositionWorkspacePage.vue:790',
        '两个入口都可打开同一编辑抽屉；保存与只读字段已证，不推定点开了其中哪一个。')
    state(cid,pos,'编辑模式三字段只读，未尝试或断言服务端拒绝篡改。',
          'PositionFormDrawer.vue:228','PositionFormDrawer.vue:242',start_input)
    I(cid,pos,'PASS','岗位名称与核定编制的编辑提交。','PositionFormDrawer.vue:238','PositionFormDrawer.vue:260')
    audit.action(cid,pos,'org.positions.edit','PATCH /v1/positions/{id}','PASS',
                 '表单编辑对应唯一编译 API；不把同端点的状态设置重复计为编译动作。',
                 (primary+pp,813,'@save="savePosition"'),(primary+pp,383,'await updatePosition'),
                 (primary+pa,387,'resourcePatch'),
                 (primary+pa,388,'/v1/positions/'))
    gate(cid,pos,'people.position','update',pp,671,
         '产品表单编辑对应目录的 update 意图；两种编辑入口均声明 update，未判定实际打开分支或授权边界。',
         layer='COMMAND_PATH')

    cid = 'LIVE-POS-008'
    case(cid,11,'PASS',pos_edit,'点击停用后取消确认，不发送 PATCH。',
         lambda x: x['cancelStatusPass'])
    render(cid,pos)
    passed(cid,pos,'真实触发确认，但取消；不是 PATCH 执行。','PositionWorkspacePage.vue:682')
    recorded(cid,pos,pp,404,'ElMessageBox.confirm','组件库确认/取消由脚本创建，不计入模板按钮分母。')
    for number, ref, key, assertion, audit_index, before, after in [
            (9,pos_edit,'disable','disablePass',2,'ACTIVE','DISABLED'),
            (10,pos_last,'reEnabled','reEnablePass',3,'DISABLED','ACTIVE'),
            (12,pos_last,'finalDisable','finalDisablePass',4,'ACTIVE','DISABLED')]:
        cid = f'LIVE-POS-{number:03}'
        note = f'确认岗位状态 {before}→{after}，PATCH 200 与同次审计相符。'
        case(cid,11,'PASS',ref,note,
             lambda x,y,w: x[assertion] and x[key]['http']==200 and x[key]['status']==after and
             y['audit'][audit_index]['request_id']==x[key]['requestId'] and
             (y['audit'][audit_index]['before_status'],y['audit'][audit_index]['after_status'])==(before,after) and
             any(e['request_id']==x[key]['requestId'] and e['method']=='PATCH' and e['status']==200 for e in w['matchRows']) and
             (number!=10 or x['reloaded']['rowStatus']=='ACTIVE') and
             (number!=12 or (y['rows'][0]['status']=='DISABLED' and y['assignedToTestPosition']==0)),pos_final,post_log)
        render(cid,pos)
        passed(cid,pos,note,'PositionWorkspacePage.vue:682')
        # §26.11 states the correct UI status but doesn't identify table versus detail.
        gap(cid,pos,'DISPLAY_NOT_IDENTIFIED','PositionTable.vue:148; PositionWorkspacePage.vue:725',
            f'§26.11 样例状态为 {after}；该附件未区分列表状态列与详情状态字段，未给显示锚点增加覆盖。')
        gate(cid,pos,'people.position','update',pp,681,'状态命令通过同一 update 控件路径；不增加独立 UI 操作键。',layer='COMMAND_PATH')
        recorded(cid,pos,pa,406,'/v1/positions/','状态专用调用共用 PATCH，没有独立的编译状态动作键；不挪用 edit 的表单语义。',
                 'COMMAND_WITHOUT_DISTINCT_COMPILED_KEY')
    cid = 'LIVE-POS-011'
    case(cid,11,'PASS',pos_last,'启用筛出 1、停用 0 呈空，重置不传 q/status。',
         lambda x: x['statusFilterPass'] and x['active']['query']['status']=='ACTIVE' and
         x['disabled']['query']['status']=='DISABLED' and x['active']['total']==1 and
         x['disabled']['total']==0 and x['disabled']['uiEmpty'] and x['reset']['total']==1 and
         not {'q','status'}.intersection(x['reset']['query']))
    render(cid,pos)
    I(cid,pos,'PASS','同编码下状态切换与组合查询、重置。','PositionWorkspacePage.vue:562','PositionWorkspacePage.vue:568')
    submit(cid,pos,'仅启用/停用样本筛选。','PositionWorkspacePage.vue:551')
    reset(cid,pos,'恢复默认查询不再传 q/status。','PositionWorkspacePage.vue:551')
    when(cid,pos,'UI_STATE','停用过滤结果为 0 时呈空。',pp,628,'暂无岗位')
    cid = 'LIVE-POS-013'
    case(cid,11,'NOT_TESTED',pos_final,'有任职岗位停用、重复编号、职级/编制依赖及导入未执行。',
         lambda x: x['assignedToTestPosition']==0)
    gap(cid,pos,'NOT_TESTED','当前样本任命=0','样本不能验证有任职停用冲突。')

    # §26.12 departments, contract and movement; no new browser/DB actions.
    mp = 'mcp-people-workspaces'
    dept, con, mov = 'hr-departments','hr-contracts','hr-movements'
    dpf = 'modules/people/departments/pages/DepartmentWorkspacePage.vue'
    dtree = 'modules/people/departments/components/DepartmentTree.vue'
    cpf = 'modules/people/contracts/pages/ContractWorkspacePage.vue'
    mpf = 'modules/people/lifecycle/pages/MovementWorkspacePage.vue'
    rows = [
        ('LIVE-DEPT-001',dept,'同日部门投影/树 8，初始根可见且单选，成员数 1、非降级。',
         lambda x: x['dept']['count']==x['tree']['count']==8 and x['dept']['query']['as_of']==x['tree']['query']['as_of']==x['members']['query']['as_of']
                   and x['members']['count']==x['visibleTreeNodesInitially']==x['selected']==1 and x['memberCountMatch'] and not x['partialUi']),
        ('LIVE-DEPT-002',dept,'列表态选中，8 行符合部门投影。',
         lambda x: x['selectedTab']=='true' and x['rendered']==x['expected']==8),
        ('LIVE-DEPT-003',dept,'本地树搜索无结果，API 仍 8 且无 q；复位输入为空、恢复根。',
         lambda x: x['noTreeNodes'] and not x['qSent'] and x['query']['count']==8 and
                   x['reset']['count']==8 and x['resetQ']=='' and x['resetTreeCount']==1),
        ('LIVE-DEPT-004',dept,'编制所选组织同日仅一条；核对编制上限/在岗/版本。',
         lambda x: x['staffing']['count']==x['staffedApi']==1 and all(x[k] for k in
                   ('hasFacts','staffedMatchesUi','limitMatchesUi','sameOrg','versionMatchesUi'))),
        ('LIVE-CON-001',con,'默认业务日第 1 页合同空；新建只可见。',
         lambda x: x['api']['query']['page']=='1' and x['api']['total']==x['ui']['rows']==0 and x['ui']['empty'] and x['createVisible']),
        ('LIVE-CON-002',con,'合同 q 去空格；查询及复位发送不同参数和不同空态。',
         lambda x: x['filtered']['query']['q'].strip()==x['filtered']['query']['q'] and 'q' not in x['reset']['query'] and
                   x['filteredUi']['empty'] and x['resetUi']['empty']),
        ('LIVE-CON-003',con,'切到到期管理首次读 60 天、空。',
         lambda x: x['api']['query']['within_days']=='60' and x['api']['total']==x['ui']['rows']==0 and x['ui']['empty']),
        ('LIVE-CON-004',con,'显式查询 7 天、空；非空集合与日期边界未测。',
         lambda x: x['api']['query']['within_days']=='7' and x['subsetCount'] and x['ui']['empty']),
        ('LIVE-CON-005',con,'合同模板首次分页读与独立空态相符。',
         lambda x: x['api']['query']['page']=='1' and x['api']['total']==x['ui']['rows']==0 and x['ui']['empty']),
        ('LIVE-MOVE-001',mov,'异动台账同日第 1 页 1 条，非降级。',
         lambda x: x['api']['query']['page']=='1' and x['api']['total']==x['ui']['rows']==1 and not x['partialVisible']),
        ('LIVE-MOVE-002',mov,'异动关键词提交有 q，API/UI=0，空态。',
         lambda x: x['api']['query']['q'].strip()==x['api']['query']['q'] and x['api']['total']==x['ui']['rows']==0 and x['ui']['empty']),
        ('LIVE-MOVE-003',mov,'异动重置去 q，恢复 1 行、默认页。',
         lambda x: 'q' not in x['api']['query'] and x['api']['query']['page']=='1' and x['api']['total']==x['ui']['rows']==1),
    ]
    for i,(cid,page,note,test) in enumerate(rows):
        case(cid,12,'PASS',ts(mp,f'/steps/{i}'),note,
             lambda x,y: x['id']==cid and test(x) and not y,ts(mp,'/writes'))
        render(cid,page)
    state('LIVE-DEPT-001',dept,'树的可见根和单选；没有逐个展开树节点。','DepartmentTree.vue:89')
    value('LIVE-DEPT-001',dept,'默认所选组织成员数 1，仅该读数。','DepartmentWorkspacePage.vue:826')
    value('LIVE-DEPT-002',dept,'列表切换后读取 8 行；各列值未断言。','DepartmentWorkspacePage.vue:858')
    # The list tab is a shared dynamic node; exact slot is validated by the inventory.
    passed('LIVE-DEPT-002',dept,'同一 tab 模板的 list 实例。','DepartmentWorkspacePage.vue:784')
    I('LIVE-DEPT-003',dept,'PASS','正常关键词改变本地组织树；不发送 API q。','DepartmentWorkspacePage.vue:632')
    submit('LIVE-DEPT-003',dept,'本地查询后空树，而后端投影仍为 8 条。','DepartmentWorkspacePage.vue:620')
    reset('LIVE-DEPT-003',dept,'清空关键词且恢复根节点。','DepartmentWorkspacePage.vue:620')
    when('LIVE-DEPT-003',dept,'UI_STATE','本地无匹配时无树节点。',dtree,121,'dept-tree-empty')
    passed('LIVE-DEPT-004',dept,'同一 tab 模板的 staffing 实例。','DepartmentWorkspacePage.vue:784')
    value('LIVE-DEPT-004',dept,'三个采样字段各与 API 一致，不包括缺编/超编/版本生效日。',
          'DepartmentWorkspacePage.vue:962','DepartmentWorkspacePage.vue:966','DepartmentWorkspacePage.vue:978')
    cid = 'LIVE-CON-001'
    present(cid,con,'新建合同入口只可见；没有打开/提交。','ContractWorkspacePage.vue:443')
    state(cid,con,'默认合同台账空。','ContractWorkspacePage.vue:627')
    gate(cid,con,'people.contract','read',cpf,430)
    cid = 'LIVE-CON-002'
    I(cid,con,'PASS','关键词去空格后提交，复位后移除 q。','ContractWorkspacePage.vue:567')
    submit(cid,con,'只限查询参数和专用空态。','ContractWorkspacePage.vue:554')
    reset(cid,con,'恢复默认空态。','ContractWorkspacePage.vue:554')
    state(cid,con,'查询与默认不同空态。','ContractWorkspacePage.vue:633','ContractWorkspacePage.vue:627')
    cid = 'LIVE-CON-003'
    passed(cid,con,'点击到期管理选项，默认请求 within_days=60。','ContractWorkspacePage.vue:488')
    state(cid,con,'60 天窗口为空；未操作窗口输入。','ContractWorkspacePage.vue:639')
    cid = 'LIVE-CON-004'
    I(cid,con,'PASS','选择七天并明确提交，API within_days=7。','ContractWorkspacePage.vue:591')
    passed(cid,con,'七天选项与对应查询。','ContractWorkspacePage.vue:592')
    submit(cid,con,'仅提交参数与空态。','ContractWorkspacePage.vue:576')
    state(cid,con,'七天结果仍为 0。','ContractWorkspacePage.vue:639')
    cid = 'LIVE-CON-005'
    passed(cid,con,'切换到模板页并读取模板。','ContractWorkspacePage.vue:496')
    state(cid,con,'只核合同模板专用空态。','ContractWorkspacePage.vue:645')
    cid = 'LIVE-MOVE-001'
    value(cid,mov,'异动台账一条，非逐字段核对。','MovementWorkspacePage.vue:474')
    gate(cid,mov,'people.movement','read',mpf,344)
    cid = 'LIVE-MOVE-002'
    I(cid,mov,'PASS','提交去空格关键词得到 0 行。','MovementWorkspacePage.vue:458')
    submit(cid,mov,'只验证本关键词查询。','MovementWorkspacePage.vue:424')
    state(cid,mov,'匹配结果为空。','MovementWorkspacePage.vue:462')
    cid = 'LIVE-MOVE-003'
    reset(cid,mov,'重置移除 q 并回默认分页。','MovementWorkspacePage.vue:424')
    value(cid,mov,'重置后恢复同一名册数量。','MovementWorkspacePage.vue:474')
    cid = 'LIVE-ARCHIVE-001'
    iso_archive = 'isolated-people-archive.log'
    case(cid,12,'BLOCKED',iso_archive,'只存在 SQLite 隔离证据；未在当前部署写归档/恢复或构造历史正样本。',
         lambda x: '7 tests' in x and '80 assertions' in x,report_token='LIVE-ARCHIVE-001')
    P(cid,emp,'BLOCKED','隔离验证不进入实机归档/恢复分子。')
    gap(cid,emp,'BLOCKED_NOT_LIVE','ISO-PEOPLE-001','SQLite 7/80 仅证明隔离断言；不能消除线上历史数据缺口。')

    # §26.14 and targeted §26.16: require report-adjudicated observations.
    pgov = lambda file: G+'pages/'+file+'.vue'
    cg = lambda file: G+'components/'+file+'.vue'
    first, retest, final, targeted = ('governance-readonly-'+s for s in ('first','retest','final','targeted'))
    govref = lambda filename,i: ts(filename,f'/observations/{i}')
    def gov(cid,i,note,test,filename=first,result='PASS',page=None,extras=(),token=None):
        bundle = ts(filename)
        correlation = ts('correlated-governance-targeted','/matchRows')
        is_targeted = filename==targeted
        def qualified(x,c,*z):
            if not (x['id']==cid and x['status']==result and
                    c['provenance']['http']==200 and c['provenance']['matchesBackend'] and c['provenance'][LOCAL] and
                    not c['unexpectedWrites'] and not c['errors']):
                return False
            if is_targeted:
                ordinary_gets = {n['requestId'] for n in x['network']}
                same = {n['request_id'] for n in z[-1] if n['group']==cid and n['method']=='GET' and n['status']==200}
                if ordinary_gets!=same:
                    return False
                if cid=='LIVE-ADM-010' and not any(
                        n['group']=='targeted-login' and n['request_id']==x['correlatedLoginRequestId'] and
                        n['route']=='auth.login' and n['status']==200 for n in z[-1]):
                    return False
                z = z[:-1]
            return test(x,*z)
        case(cid,14,result,govref(filename,i),note,qualified,
             bundle,*extras,*([correlation] if is_targeted else []),report_token=token)
        if is_targeted:
            audit.cases[cid]['also_sections'] = [16]
        if page:
            render(cid,page)

    def same_read(row,path,count=None):
        return row['path']==path and row['http']==200 and row['code']=='OK' and (
            count is None or row['count']==count)
    cid = 'LIVE-BASE-001'
    gov(cid,0,'工作台主体一致，20 快捷项 DOM/API 相符；请求业务日为预期日期。',
        lambda x: x['identity'] and x['shortcutsApi']==x['shortcutsUi']==20 and x['businessDate']=='2026-12-09' and
        same_read(x['network'][0],'/v1/me/workspace'),page='workspace')
    present(cid,'workspace','20 个快捷项只核渲染数量，没有逐条点击。','WorkspaceView.vue:234')
    when(cid,'workspace','READOUT','只核对当前登录主体 UI 与工作台响应一致。','views/WorkspaceView.vue',202,'workspace-username')
    gap(cid,'workspace','API_VALUE_ONLY','GET /v1/me/workspace businessDate','工作台脚本只将响应业务日与当日比较；不补记日期模板字段。')
    cid = 'LIVE-BASE-002'
    case(cid,14,'PASS',ts('mcp-governance-reporting','/steps/1'),'匿名访问不存在地址，进入 404 页且提示正确。',
         lambda x: x['id']==cid and x['status']=='PASS' and x['redirect']=='/not-found' and
         x['notFoundMessage'] and x['unsafeRequests']==0,report_token='LIVE-BASE-001 / 002')
    render(cid,'not-found')
    state(cid,'not-found','页面不存在标题；未点击返回首页。','NotFoundView.vue:11')

    cid = 'LIVE-RPT-001'
    gov(cid,1,'报表目录 7 项、一个选中，运行结果区为初始待运行。',
        lambda x: x['shown']==7 and x['selected']==1 and x['idle'] and
        same_read(x['network'][0],'/v1/reporting/definitions',7),page='reports')
    state(cid,'reports','只核默认选择态和 7 项目录，不计报表运行。','ReportCatalog.vue:65')
    state(cid,'reports','尚未运行，不是已运行返回 0。','ReportsPage.vue:290')
    gate(cid,'reports','reporting.report','read',REP+'pages/ReportsPage.vue',185)
    cid = 'LIVE-RPT-002'
    gov(cid,2,'切换报表目录选项，URL 和重访保留选中，未执行报表运行。',
        lambda x: x['reselected'] and x['listed'] and x['noReportRun'] and
        same_read(x['network'][0],'/v1/reporting/definitions',7),page='reports',token='LIVE-RPT-001 / 002')
    passed(cid,'reports','真实点击一个目录项，重访仍选中；未送运行/导出。','ReportCatalog.vue:65')

    wfpage = pgov('WorkflowCenterPage')
    for i,num,view in [(3,1,'my_approvals'),(4,2,'my_requests'),(6,4,'my_decided'),(7,5,'my_cc')]:
        cid = f'LIVE-WF-{num:03}'
        gov(cid,i,f'审批视图 {view} 正确选中，0 行及专用空态。',lambda x:
            x['active'] and x['ui']=={'shown':0,'empty':True} and
            same_read(x['network'][0],'/v1/cases',0) and x['network'][0]['query']['view']==view,
            page='workflow',token='LIVE-WF-001 / 002 / 004 / 005')
        if num==1:
            state(cid,'workflow','默认表项选中；没有点击默认选项。','WorkflowCenterPage.vue:315')
            gate(cid,'workflow','platform.workflow','read',wfpage,291)
        else:
            passed(cid,'workflow',f'切换至 {view}；实例共享同一模板节点。','WorkflowCenterPage.vue:315')
        when(cid,'workflow','UI_STATE','指定队列的空态；不覆盖案例列表行、审批详情与决策。',
             wfpage,408,'workflow-empty')
    cid = 'LIVE-WF-003'
    gov(cid,5,'空队列没有可打开审批案例，未补造业务记录。',lambda x: not x['network'] and bool(x['reason']),
        result='BLOCKED')
    P(cid,'workflow-case-detail','BLOCKED','无可验证详情样本；正常入口未到达。')
    gap(cid,'workflow-case-detail','BLOCKED_NOT_LIVE','/workflow/cases/:id','没有申请流、时间线与处理节点覆盖。')

    cid = 'LIVE-NOTICE-001'
    gov(cid,8,'公告默认列表 0，符合专用空态。',
        lambda x: x['ui']['empty'] and same_read(x['network'][0],'/v1/engagement/notices',0)
                  and x['network'][0]['query']['filter']=='all',page='notices')
    state(cid,'notices','公告默认空，非写入行为。','NoticesPage.vue:690')
    gap(cid,'notices','NO_EXPLICIT_UI_GATE_JOIN','platform.notice:read','源码此处使用业务能力读；不凭同名生成声明推定业务 UI read 已执行。')
    cid = 'LIVE-NOTICE-002'
    gov(cid,9,'公告切换回收筛选且可复位，前后数均为 0；没有回收/恢复公告动作。',
        lambda x: x['ui']['empty'] and x['resetUi']['empty'] and x['noNoticeMutation'] and
        all(same_read(r,'/v1/engagement/notices',0) for r in x['network']) and
        [r['query']['filter'] for r in x['network']]==['trash','all'],page='notices',token='LIVE-NOTICE-001 / 002')
    I(cid,'notices','PASS','按回收分类查询并复位，非将某条内容移入/移出。','NoticesPage.vue:646')
    submit(cid,'notices','回收分组查询。','NoticesPage.vue:636')
    reset(cid,'notices','恢复公告默认分组。','NoticesPage.vue:636')
    state(cid,'notices','回收与默认空态。','NoticesPage.vue:690')
    cid = 'LIVE-INBOX-001'
    gov(cid,10,'通知收件箱 API 和 UI 空态为 0，未执行已读/送达。',
        lambda x: x['ui']=={'shown':0,'empty':True} and same_read(x['network'][0],'/v1/engagement/notifications',0),
        page='notifications')
    when(cid,'notifications','UI_STATE','空通知收件箱，不是通知送达或已读命令。',pgov('NotificationsPage'),389,'emptyTitle')

    settings = 'system-settings'
    cid = 'LIVE-SET-001'
    gov(cid,11,'公司时区/国家/币种显示与 API；未改变任何公司设置。',
        lambda x: all(x[k] for k in ('zoneMatches','countryMatches','currencyMatches')) and
        same_read(x['network'][0],'/v1/system/company-profile'),page=settings)
    passnode(cid,settings,'READ_VALUE','仅读字段当前值；没有编辑/保存。',
             'SettingsCompanyTab.vue:145','SettingsCompanyTab.vue:148','SettingsCompanyTab.vue:153')
    cid = 'LIVE-SET-002'
    gov(cid,12,'选择参数页签并核对五个当前关闭的开关，未改变开关。',
        lambda x: x['uiCount']==len(x['values'])==5 and not x['flagsChanged'] and
        all(r=={'api':False,'ui':False,'hasState':True} for r in x['values'].values()) and
        same_read(x['network'][0],'/v1/platform/features',5),page=settings,token='LIVE-SET-001 / 002')
    passed(cid,settings,'只切换参数页签，以访问功能值读取。','SystemSettingsPage.vue:85')
    passnode(cid,settings,'READ_VALUE','五次同一开关模板的 aria-checked 与 API 值一致；没有切换。',
             'SettingsParameterTab.vue:277')

    users, roles_page, pages, perm_page, log = 'system-users','system-roles','system-pages','system-permissions','system-audit'
    us = pgov('SystemUsersPage')
    pg = pgov('SystemPagesPage')
    audits = pgov('SystemAuditPage')
    ut, uf, uq, ustatus = 'SystemUsersPage.vue:534','SystemUsersPage.vue:504','SystemUsersPage.vue:516','SystemUsersPage.vue:519'
    cid = 'LIVE-ADM-001'
    gov(cid,13,'默认第一页 API/UI 7；只观察新增入口。',
        lambda x: x['ui']['shown']==7 and x['newUserControl'] and same_read(x['network'][0],'/v1/users',7),
        page=users)
    value(cid,users,'渲染用户行数；没有逐项核对姓名或角色。',ut)
    present(cid,users,'新增用户按钮只可见，未打开/提交。','SystemUsersPage.vue:478')
    gate(cid,users,'platform.system-users','read',us,470)
    gate(cid,users,'platform.system-users','create',us,477,'只观察新增入口可见，未创建。',layer='VISIBILITY_ONLY')
    cid = 'LIVE-ADM-002'
    gov(cid,0,'关键词查询正确；复位仍保留 q/输入，手动清空对照恢复 7。',lambda x,y:
        [x[k] for k in ('initial','filteredRows','resetRows','manualRows')]==[7,0,0,7] and
        x['keywordRetained'] and not x['resetCleared'] and x['manualCleared'] and x['noBusinessWrite'] and
        x['network'][1]['query']['q']==x['network'][2]['query']['q'] and 'q' not in x['network'][3]['query'] and
        all(any(r['request_id']==n['requestId'] and r['route']=='users.index' and r['status']==200 for r in y['matchRows'])
            for n in x['network']),filename=final,result='FAIL',page=users,extras=(post_log,))
    I(cid,users,'PASS','显式输入/手动清空并提交发送预期 q；不将 reset 判为正确。',uq)
    submit(cid,users,'查询和手动清空后再次查询的 q 行为真实有效。',uf)
    failnode(cid,users,'UI_STATE','重置后旧关键词仍可见；不等于常规输入本身失败。',uq)
    failnode(cid,users,'FILTER_RESULT','重置后 q 条件仍被应用。','SystemUsersPage.vue:515')
    failnode(cid,users,'INTERACTION','点重置，旧 q 仍发送，未恢复总数。','SearchPanel.vue:88',uf)
    state(cid,users,'保留 q 的错误请求仍对应正确空态模板；不把空态显示判错。',ut)

    cid = 'LIVE-ADM-003'
    gov(cid,15,'角色 14 条，指定保护角色有标签并可用关键词筛选且复位。',
        lambda x: x['displayed']==14 and x['apiProtected'] and x['uiProtected'] and
        x['filteredProtectedOnly'] and same_read(x['network'][0],'/v1/roles',14),page=roles_page,token='LIVE-ADM-001 / 003 / 004 / 006 / 007')
    value(cid,roles_page,'角色表行数 14；角色字段只核保护标识。','SystemRolesPage.vue:283')
    recorded(cid,roles_page,pgov('SystemRolesPage'),284,'系统保护','系统保护行状态已核对，不能把同一行未点击的角色名称按钮算执行。')
    I(cid,roles_page,'PASS','使用角色名称/编号关键词查询；不扩为类型筛选选项。','SystemRolesPage.vue:277:64')
    submit(cid,roles_page,'按保护角色编码查询。','SystemRolesPage.vue:276')
    reset(cid,roles_page,'清除角色关键词恢复 14 项。','SystemRolesPage.vue:276')
    gate(cid,roles_page,'platform.system-roles','read',pgov('SystemRolesPage'),255)

    cid = 'LIVE-ADM-004'
    gov(cid,16,'页面投影 20/55 加树上下文后渲染 31 行，可见 8 个子路由入口。',
        lambda x: x['shown']==31 and x['version']==1 and x['hasPagination'] and x['configControl']==8 and
        same_read(x['network'][0],'/v1/system/pages',20) and x['network'][0]['total']==55,page=pages,token='LIVE-ADM-001 / 003 / 004 / 006 / 007')
    value(cid,pages,'树含上下文后渲染 31 行；未逐字段核对。','SystemPagesPage.vue:687')
    present(cid,pages,'只观察分页显示和更改权限入口数量；本条没点。','SystemPagesPage.vue:746')
    gate(cid,pages,'platform.system-pages','read',pgov('SystemPagePermissionWorkspace'),43)

    cid = 'LIVE-ADM-005'
    gov(cid,2,'从页面管理进入 forbidden 对应的业务权限子页；版本 1、0 行和专用空态。',
        lambda x: x['selectedBusinessPage'] and x['empty'] and x['shown']==0 and x['childMatches'] and
        x['version']==1 and x['partial']==0 and same_read(x['network'][1],'/v1/system/pages/forbidden/ui-permissions',0),
        filename=retest,page=sub)
    render(cid,pages)
    passed(cid,pages,'仅打开子页读取空目录；没有保存。','SystemPagesPage.vue:746')
    when(cid,sub,'UI_STATE','空候选权限项状态。',pgov('SystemPageUiPermissionsView'),331,'page-ui-permission-empty')
    gate(cid,sub,'platform.page-ui-permissions','read','router/index.ts',80)

    cid = 'LIVE-ADM-006'
    gov(cid,18,'权限目录版本 1、当次第一页 20 行。',
        lambda x: x['shown']==20 and x['catalogVersion']==1 and same_read(x['network'][0],'/v1/system/permissions',20),
        page=perm_page,token='LIVE-ADM-001 / 003 / 004 / 006 / 007')
    value(cid,perm_page,'只核当次 20 行；不覆盖权限撤销、激活和配置。','SystemPermissionsPage.vue:702')
    gate(cid,perm_page,'platform.system-permissions','read',pgov('SystemPermissionsPage'),623)
    cid = 'LIVE-ADM-007'
    gov(cid,19,'安全审计默认采样：当次 19 行，非业务审计账本。',
        lambda x: x['ui']=={'shown':19,'empty':False} and same_read(x['network'][0],'/v1/audit/events',19),
        page=log,token='LIVE-ADM-001 / 003 / 004 / 006 / 007')
    value(cid,log,'当次安全审计 19 行；不是每行详情一致性。','SystemAuditPage.vue:362')
    gate(cid,log,'platform.audit','read',audits,241)

    cid = 'LIVE-ADM-008'
    gov(cid,0,'ACTIVE/LOCKED 真实提交，查询参数原值比较通过，API/UI/MySQL=7/0；没有 LOCKED 正样本。',
        lambda x,y: x['baseline']==x['activeShown']==y['users_active']==7 and
        x['lockedShown']==y['users_locked']==0 and not x['lockedPositiveSample'] and
        x['allActive'] and [n['queryChecks']['status'] for n in x['network'][1:]]==[True,True],
        filename=targeted,page=users,extras=(gdb,))
    I(cid,users,'PASS','状态选择并提交 ACTIVE/LOCKED：仅当前 7/0 样本。',ustatus)
    submit(cid,users,'状态原 URL 参数确实更新。',uf)
    value(cid,users,'启用为 7，锁定为 0；不外推非空锁定结果。',ut)

    cid = 'LIVE-ADM-009'
    gov(cid,2,'名称搜索 1 行，展开上级并打开员工页权限目录；条目标签匹配，详情键相符、字段禁用且能关闭。',
        lambda x: x['network'][1]['queryChecks']['name'] and x['network'][1]['total']==1 and x['expanded']==1 and
        same_read(x['network'][2],'/v1/system/pages/hr-employees/ui-permissions',1) and x['renderedCount']==1 and
        all(x[k] for k in ('entryLabel','keyMatches','readonly','disabledLabel','stayed')),
        filename=targeted,page=sub)
    render(cid,pages)
    I(cid,pages,'PASS','名称查找提交真实 name，目录命中 1 个对象。','SystemPagesPage.vue:643')
    submit(cid,pages,'真实 name 查询参数与唯一匹配。','SystemPagesPage.vue:631')
    passed(cid,pages,'打开员工列表业务权限目录，不保存任何配置。','SystemPagesPage.vue:746')
    recorded(cid,pages,pg,687,'<DataTable','使用 Element Plus 展开运行树中保留的上级；不新增模板按钮分母。')
    value(cid,sub,'目录只读投影 1 条，标签跨 API/UI 一致。','SystemPageUiPermissionsView.vue:333')
    passed(cid,sub,'打开目录条目只读对话框并用第一个「关闭」退场。',
           'SystemPageUiPermissionsView.vue:334','PageUiPermissionItemDialog.vue:158')
    passnode(cid,sub,'READ_VALUE','只读详情的权限键与唯一目录项一致。','PageUiPermissionItemDialog.vue:171')
    state(cid,sub,'键和中文标签输入均为禁用；标签文本在条目链接上核对，未编辑。',
          'PageUiPermissionItemDialog.vue:171','PageUiPermissionItemDialog.vue:174')
    gate(cid,sub,'platform.page-ui-permissions','read','router/index.ts',80,'实际进入带 read gate 的子页并读取目录；绝不是授予/使用目录中员工业务权限。')

    cid = 'LIVE-ADM-010'
    gov(cid,3,'安全事件筛选 14 条同类型；详情同本次请求 ID、类型，MySQL 正好一条关联事件。',
        lambda x,y: x['network'][1]['queryChecks']['action'] and same_read(x['network'][1],'/v1/audit/events',14) and
        x['hasOwn'] and x['allSelected'] and x['sameRequest'] and x['sameType'] and
        bool(x['correlatedLoginRequestId']) and y['authentication_success_event_matches']==1,
        filename=targeted,page=log,extras=(gdb,))
    I(cid,log,'PASS','筛选安全事件代码，非业务岗位审计事件。','SystemAuditPage.vue:294')
    submit(cid,log,'真实 action 参数筛选安全事件。','SystemAuditPage.vue:279')
    passed(cid,log,'当次同一请求的明细打开。','SystemAuditPage.vue:386')
    value(cid,log,'确认为同一请求编号和事件代码；不外推其它明细字段。','SystemAuditPage.vue:447','SystemAuditPage.vue:450')
    gap(cid,log,'NOT_APPLICABLE','业务 audit_events ≠ 安全 auth_events','先前岗位创建事件对照不适用，不计额外失败。')

    cid = 'LIVE-ADM-011'
    gov(cid,1,'已锁定 0 行后复位仍锁定、仍带 status；手工全部清除恢复 7。',
        lambda x,y: x['baseline']==x['manualShown']==y['users_active']==7 and
        x['lockedShown']==x['resetShown']==y['users_locked']==0 and x['stillLocked'] and
        [n['queryChecks']['status'] for n in x['network'][1:]]==[True,False,True],
        filename=targeted,result='FAIL',page=users,extras=(gdb,))
    failnode(cid,users,'INTERACTION','已锁定后重置没有清除实际状态条件。','SearchPanel.vue:88',uf)
    failnode(cid,users,'UI_STATE','重置后已锁定仍选中。',ustatus)
    failnode(cid,users,'FILTER_RESULT','重置请求未移除 status；页面仍显示已锁定。','SystemUsersPage.vue:518')
    I(cid,users,'PASS','手动选全部状态后无 status，恢复 7；与复位失败独立。',ustatus)
    submit(cid,users,'手动提交全部状态成功。',uf)
    gap(cid,users,'CONTRACT_DIFFERENCE_ONLY','listUsers q / status / role_code',
        '三项查询键均已有正常请求样本（角色见 LIVE-ADM-012–014）。OpenAPI 缺项不额外计实机 FAIL。')

    filter_file = 'governance-readonly-filter-retest'
    filter_db = ts('governance-filter-aggregate-read-only')
    filter_log = ts('correlated-governance-filter','/matchRows')
    filter_names = ('q','status','role_code')
    urole = 'SystemUsersPage.vue:527'

    def user_filter(number, result, counts, wanted_names, note, assertion):
        cid = f'LIVE-ADM-{number:03d}'

        def qualified(row, run, db, logs):
            net = row['network']
            matched = {(r['request_id'],r['route'],r['method'],r['status']) for r in logs if r['group']==cid}
            expected = {(n['requestId'],'users.index','GET',200) for n in net}
            return (row['id']==cid and row['status']==result and row['pageTemplate']=='/system/users'
                    and len(net)==len(counts)==len(wanted_names)==len(expected) and expected==matched
                    and all(same_read(n,'/v1/users',count) and n['total']==count
                            and n['requestPageOne'] and n['responsePageOne']
                            and set(n['queryKeys'])=={'page','page_size',*keys}
                            and all(n['knownFilterValueChecks'][k]==(k in keys) for k in filter_names)
                            for n,count,keys in zip(net,counts,wanted_names))
                    and run['provenance']['matchesBackend'] and run['provenance']['spaApiMetaMatches']
                    and run['provenance'][LOCAL] and not run['errors'] and not run['unexpectedWrites']
                    and run['cleanup']['logout']['http']==200 and run['cleanup']['after']['http']==401
                    and run['cleanup']['contextClosed']
                    and run['started'][:10]==db['authorization_utc_date']
                    and assertion(row,db))

        case(cid,16,result,govref(filter_file,number-12),note,qualified,
             ts(filter_file),filter_db,filter_log)
        render(cid,users)
        return cid

    cid = user_filter(12,'PASS',(7,1),((),('role_code',)),
                      '角色筛选正样本：默认 7，直属主管 1；MySQL/API/UI 对照，不作角色登录证据。',
                      lambda r,d: r['baseline']==d['users_all']==7 and r['filtered']==d['line_manager_users']==1
                      and r['roleRowsOnAPI'] and r['roleRowsOnUI'])
    I(cid,users,'PASS','直属主管选项实际提交 role_code=LINE_MANAGER，筛选结果非空。',urole)
    submit(cid,users,'查询后用户列表与同角色的 MySQL 计数一致。',uf)
    value(cid,users,'默认 7 行，角色筛选 1 行。',ut)
    when(cid,users,'READOUT','比对行内角色列 title 中的角色码，未核对其他用户字段。',
         pgov('SystemUsersPage'),556,'data-testid="user-roles"')

    cid = user_filter(13,'FAIL',(1,7),(('role_code',),()),
                      '重置时角色保留，仍为 1 行；手动设回全部角色再查询恢复 7。',
                      lambda r,d: r['filtered']==r['afterReset']==d['line_manager_users']==1
                      and r['baseline']==r['afterManual']==d['users_all']==7 and r['resetStillOnlyRoleMembers']
                      and r['resetSelection']['roleStillSelected'] and not r['resetSelection']['roleDefault']
                      and r['manualSelection']['roleDefault'])
    failnode(cid,users,'INTERACTION','重置不清除 role_code；并非角色过滤本身失败。','SearchPanel.vue:88',uf)
    failnode(cid,users,'UI_STATE','复位后仍选中原角色。',urole)
    failnode(cid,users,'FILTER_RESULT','按钮复位后，仍发送旧角色筛选。','SystemUsersPage.vue:526')
    I(cid,users,'PASS','手动选全部角色后提交，恢复初始占位并发送无 role_code 的查询。',urole)
    submit(cid,users,'手动清除角色后提交有效，恢复 7 行。',uf)

    cid = user_filter(14,'FAIL',(7,0,0,7),((),filter_names,filter_names,()),
                      '关键词、ACTIVE 与角色组合复位仍保留三项；手动恢复对照。均为第 1 页。',
                      lambda r,d: r['baseline']==r['afterManual']==d['users_all']==7
                      and r['applied']==r['afterReset']==d['active_line_manager_users_matching_synthetic_keyword']==0
                      and all(r['resetSelection'][k] for k in ('keywordUnchanged','activeStillSelected','roleStillSelected'))
                      and all(r['manualSelection'][k] for k in ('keywordEmpty','statusDefault','roleDefault')))
    failnode(cid,users,'INTERACTION','组合复位仍保留三项并继续发送原值。','SearchPanel.vue:88',uf)
    failnode(cid,users,'UI_STATE','组合复位没有清空关键词或恢复两个选择框的初始值。',uq,ustatus,urole)
    failnode(cid,users,'FILTER_RESULT','组合复位后查询仍带原条件。','SystemUsersPage.vue:515','SystemUsersPage.vue:518','SystemUsersPage.vue:526')
    I(cid,users,'PASS','普通组合查询和手动清空提交的请求相符；仅当前负样本。',uq,ustatus,urole)
    submit(cid,users,'手动清空三项后再次查询恢复默认 7 行。',uf)
    gap(cid,users,'PAGINATION_NOT_TESTED','/system/users','样本均第 1 页，未证明从第 2 页复位。')

    cid = 'LIVE-ACC-001'
    gov(cid,3,'账号主体匹配；会话 5、当前仅 1、展开/收起一致，MFA 关闭，改密仅可见。',
        lambda x: x['actorMatches'] and x['sessionCount']==5 and x['current']==1 and x['onlyCurrent'] and
        x['expandedMatches'] and x['collapsedMatches'] and not x['mfaEnabled'] and x['passwordEntry'] and
        same_read(x['network'][1],'/v1/auth/sessions',5),
        filename=retest,page='account')
    value(cid,'account','当前合成主体与登录账号显示相符。','AccountSecurityPage.vue:318')
    present(cid,'account','改密入口只可见，不把打开或提交补记。','AccountSecurityPage.vue:271')
    passed(cid,'account','其他会话栅格展开后 5 收起后 1，不是撤销任何会话。','SessionList.vue:87')
    when(cid,'account','UI_STATE','当前会话标记仅 1，本次未核对设备、地址或活动时间。',cg('SessionList'),103,'current-session-marker')
    state(cid,'account','MFA 当前关闭。','AccountSecurityPage.vue:364')

    cid = 'LIVE-MOVE-004'
    mdpage = 'hr-movements-by-id'
    mdf = 'modules/people/lifecycle/pages/MovementDetailPage.vue'
    gov(cid,4,'只有借调任职分支：同一记录、日期匹配、无降级；不证明按业务日过滤。',
        lambda x,y: x['branch']=='SECONDMENT_ASSIGNMENT' and x['routeCorrect'] and x['sameAssignment'] and
        x['matchedDate'] and not x['partial'] and same_read(x['network'][1],'/v1/lifecycle/secondments',1) and
        y['secondment_assignments_all']==1 and y['secondment_assignments_effective_on_business_date']==0,
        filename=final,page=mdpage,extras=(gdb,))
    render(cid,mov)
    passed(cid,mov,'点击唯一的「查看借调任职」分支；未点击普通工作流案例。',
           'MovementWorkspacePage.vue:521')
    when(cid,mdpage,'READOUT','比对单一任职的生效日期。',mdf,536,'formatBusinessDate(effectiveDate)')
    gap(cid,mdpage,'TIME_SEMANTICS_UNVERIFIED','GET /v1/lifecycle/secondments','历史借调总量 1、当日有效子集 0，不判时点过滤 PASS。')

    # §26.14 W01–W20: local Chromium, separate from workflow W01–W12.
    # Pin each branch by URL/DOM/observed call, including UI tabs that reuse an earlier GET.
    ws = 'live-workspaces-observed'
    wsummary = 'live-workspaces-summary.md'
    wsmeta = ts(ws, '/deployment')
    wsclosed = ts(ws, '/cleanup')
    domains = {
        'attendance': 'modules/time/attendance/pages/AttendanceWorkspacePage.vue',
        'leave': 'modules/time/leave/pages/LeaveWorkspacePage.vue',
        'overtime': 'modules/time/overtime/pages/OvertimeWorkspacePage.vue',
        'travel': 'modules/time/travel/pages/TravelWorkspacePage.vue',
        'recruitment-candidates': 'modules/talent/recruiting/pages/CandidateWorkspacePage.vue',
        'training': 'modules/talent/training/pages/TrainingWorkspacePage.vue',
        'performance': 'modules/talent/performance/pages/PerformanceWorkspacePage.vue',
        'benefits': pgov('BenefitsPage'),
        'payroll': 'modules/payroll/pages/PayrollWorkspacePage.vue',
    }
    # case# : name, route, observed row family, exact state marker, prior-request view,
    # API tails and params (None means no recorded query params), expected number
    specs = [
        ('attendance-summary', 'attendance', None, 'needsEmployee', None, [('time/attendance/devices', dict(page='1', page_size='100', active='true'))], 0),
        ('attendance-punches', 'attendance', 'records', 'emptyAttendanceRecords', None,
         [(n, dict(from_='2026-12-01', to='2026-12-31', page='1', page_size='20')) for n in ('time/attendance/records', 'time/punches')], 0),
        ('leave-requests', 'leave', 'requests', 'emptyLeave', None, [('time/leave/requests', dict(scope='all',page_size='100'))], 0),
        ('leave-types', 'leave', 'types', None, 2, [('time/leave/types', None)], 3),
        ('overtime-requests', 'overtime', 'requests', 'emptyOvertimeRequests', None, [('time/overtime/requests', dict(view='team'))], 0),
        ('overtime-policies', 'overtime', 'policies', 'overtimeUnconfigured', 4, [('time/overtime/policies', None)], 0),
        ('travel-requests', 'travel', 'requests', 'emptyTravelRequests', None, [('travel/requests', dict(view='team',page='1',page_size='20'))], 0),
        ('travel-policies', 'travel', 'policies', 'emptyTravelPolicies', None, [('travel/policies', dict(page='1',page_size='20'))], 0),
        ('requisition-default', 'recruitment-requests', 'requests', 'emptyRequisition', None, [('recruitment/requisitions', dict(page='1',page_size='50'))], 0),
        ('requisition-filter', 'recruitment-requests', 'requests', 'emptyRequisition', None, [('recruitment/requisitions', dict(page='1',page_size='50',search='zzzauditf75f088e'))], 0),
        ('candidate-pipeline', 'recruitment-candidates', 'candidates', 'emptyCandidates', None, [('recruitment/candidates', dict(page='1',page_size='100'))], 0),
        ('candidate-filter', 'recruitment-candidates', 'candidates', 'emptyCandidates', None, [('recruitment/candidates', dict(page='1',page_size='100',search='zzzauditf75f088e'))], 0),
        ('training-plans', 'training', 'plans', 'emptyTrainingPlans', None, [('training/plans', dict(as_of='2026-12-09'))], 0),
        ('training-courses', 'training', 'courses', 'emptyTrainingCourses', None, [('training/courses', dict(as_of='2026-12-09'))], 0),
        ('performance-default', 'performance', 'cycles', 'emptyPerformance', None, [('performance/cycles', dict(page='1',page_size='20'))], 0),
        ('performance-filter', 'performance', 'cycles', 'emptyPerformanceFilter', None, [('performance/cycles', dict(page='1',page_size='20',q='zzzauditf75f088e'))], 0),
        ('benefit-plans', 'benefits', 'plans', 'emptyBenefitPlans', None, [('benefits/plans', dict(page='1',page_size='100'))], 0),
        ('benefit-transactions', 'benefits', 'transactions', 'emptyBenefitTransactions', None, [('benefits/transactions', dict(page='1',page_size='100'))], 0),
        ('payroll-default', 'payroll', 'runs', 'emptyPayroll', None, [('payroll/runs', dict(page='1',page_size='20'))], 0),
        ('payroll-filter', 'payroll', 'runs', 'emptyPayrollFilter', None, [('payroll/runs', dict(page='1',page_size='20',period='2026-12'))], 0),
    ]
    vis = {
        1:[('open-correction','AttendanceWorkspacePage.vue:708',1,0)],
        2:[('open-correction','AttendanceWorkspacePage.vue:708',1,0),('attendance-export','AttendanceRecordTable.vue:114',1,0)],
        3:[('open-leave-on-behalf','LeaveWorkspacePage.vue:323',1,1),('leave-on-behalf-open','LeaveWorkspacePage.vue:377',1,1)],
        4:[('leave-type-create','LeaveTypesPanel.vue:191',1,0),('leave-type-edit-{row}','LeaveTypesPanel.vue:240',3,0)],
        5:[('open-overtime-request','OvertimeWorkspacePage.vue:335',0,0)],
        6:[('overtime-policy-create','OvertimePolicyPanel.vue:194',1,0)],
        7:[('travel-request-open','TravelRequestsPanel.vue:327',1,0)],
        8:[('travel-policy-publish','TravelPoliciesPanel.vue:176',1,0)],
        9:[('requisition-create','RequisitionWorkspacePage.vue:248',1,0)],
        10:[('requisition-create','RequisitionWorkspacePage.vue:248',1,0)],
        11:[('candidate-import-open','CandidateWorkspacePage.vue:282',1,0)],
        12:[('candidate-import-open','CandidateWorkspacePage.vue:282',1,0)],
        13:[('training-program-create','TrainingWorkspacePage.vue:351',1,0),('training-plan-create','TrainingPlansPanel.vue:137',1,0)],
        14:[('training-course-create','TrainingCoursesPanel.vue:202',1,0)],
        15:[('performance-bonus-mapping-open','PerformanceWorkspacePage.vue:232',1,0),('performance-cycle-create','PerformanceWorkspacePage.vue:239',1,0)],
        17:[('benefit-plan-create','BenefitsPage.vue:911',1,0)],
        18:[('benefit-transaction-create','BenefitsPage.vue:1065',1,0)],
        19:[('payroll-run-create','PayrollBatchesPanel.vue:254',1,0)],
        20:[('payroll-run-create','PayrollBatchesPanel.vue:254',1,0)],
    }
    filters = {
        10: ('requisition-search','RequisitionWorkspacePage.vue:299','RequisitionWorkspacePage.vue:278'),
        12: ('candidate-search','CandidateWorkspacePage.vue:340','CandidateWorkspacePage.vue:314'),
        16: ('performance-name-filter','PerformanceWorkspacePage.vue:270','PerformanceWorkspacePage.vue:259'),
        20: ('payroll-period-filter','PayrollBatchesPanel.vue:283','PayrollBatchesPanel.vue:272'),
    }
    states = {
        1: ('AttendanceWorkspacePage.vue:794',), 2: ('AttendanceRecordTable.vue:131','AttendanceRecordTable.vue:182'),
        3: ('LeaveWorkspacePage.vue:427',), 7: ('TravelRequestsPanel.vue:386',), 8: ('TravelPoliciesPanel.vue:194',),
        9: ('RequisitionWorkspacePage.vue:307',), 10: ('RequisitionWorkspacePage.vue:307',),
        11: ('CandidateWorkspacePage.vue:351',), 12: ('CandidateWorkspacePage.vue:351',),
        13: ('TrainingPlansPanel.vue:152',), 14: ('TrainingCoursesPanel.vue:217',),
        15: ('PerformanceWorkspacePage.vue:305',), 16: ('PerformanceWorkspacePage.vue:305',),
        19: ('PayrollBatchesPanel.vue:312',), 20: ('PayrollBatchesPanel.vue:312',),
    }
    tabs = {4: ('types',('LeaveWorkspacePage.vue:337',)), 6: ('policies',('OvertimeWorkspacePage.vue:361',)),
            8: ('policies',('TravelWorkspacePage.vue:136','WorkspaceTabs.vue:14')),
            14: ('courses',('TrainingWorkspacePage.vue:407','TrainingWorkspacePage.vue:408')),
            18: ('transactions',('BenefitsPage.vue:811','BenefitsPage.vue:818'))}
    read_gates = {1:('time.attendance',697),3:('time.leave',305),5:('time.overtime',325),7:('time.travel',114),
                  11:('talent.recruitment',257),13:('talent.training',344),15:('talent.performance',222),
                  17:('benefits.plan',793),19:('payroll.run',131)}
    visibility_gates = {
        1:[('time.attendance','create',707,domains['attendance'])],
        2:[('time.attendance','export',848,domains['attendance'])],
        3:[('time.leave','create',324,domains['leave'])],
        4:[('time.leave','update',457,domains['leave'])],
        5:[('time.overtime','create',336,domains['overtime'])],
        6:[('time.overtime','update',110,domains['overtime'])],
        7:[('time.travel','create',146,domains['travel'])],
        8:[('time.travel','publish',153,domains['travel'])],
        11:[('talent.recruitment','create',281,domains['recruitment-candidates'])],
        13:[('talent.training','create',352,domains['training'])],
        15:[('talent.performance','publish',233,domains['performance']),('talent.performance','create',240,domains['performance'])],
        17:[('benefits.plan','create',910,domains['benefits'])],
        19:[('payroll.run','create',35,'modules/payroll/components/PayrollBatchesPanel.vue')],
    }

    def check_ws(x, meta, cleanup, summary, *supplements):
        ui = x['ui']
        route = audit.pages[page]['route']
        if not (x['name']==name and x['requestedPath']==ui['finalPath']==route and x['settled'] and not x['attemptErrors']
                and meta['backendMatches'] and meta['spaMatches'] and meta['local'] and meta['http']==200
                and cleanup['contextClosed'] and cleanup['browserClosed'] and cleanup['logout']['http']==200
                and cleanup['afterLogout']['http']==401 and ui['buildMatches'] and ui['rootVisible']
                and not any(ui['states'][k] for k in ('loading','error','partial','forbidden'))
                and all(a['method']=='GET' or (number==1 and a['method']=='POST' and
                         a['path']=='/v1/auth/login' and a['http']==200) for a in x['api'])
                and f'| W{number:02} ' in summary):
            return False
        if row_family and ui['shownRows'].get(row_family)!=num:
            return False
        if marker and not ui['stateLabels'][marker]:
            return False
        origin = supplements[0] if prior is not None else x
        if prior is not None and x['api']:
            return False
        for tail, expected in calls:
            reqs = [r for r in origin['api'] if r['path']=='/v1/'+tail]
            params = ({'from' if k=='from_' else k:v for k,v in expected.items()} if expected else expected)
            if not len(reqs)==(3 if number==13 else 1):
                return False
            if not all(r['http']==200 and r['code']=='OK' and r['total']==r['items']==num and r.get('params')==params for r in reqs):
                return False
        for test_id, _, count, disabled in vis.get(number,[]):
            if ui['actionControls'].get(test_id, dict(present=0, visible=0, disabled=0)) != dict(present=count, visible=count, disabled=disabled):
                return False
        if number in filters and x.get('filterControl') != dict(inputTestId=filters[number][0], textboxCount=1, submitCount=1,
                                                                valueMatches=True, stage='submitted'):
            return False
        if number in tabs and ui['uiQuery'].get('tab') != tabs[number][0]:
            return False
        if number==1:
            return not any(r['path'].startswith(('/v1/time/attendance/records','/v1/time/attendance/days','/v1/time/punches')) for r in x['api']) and not any('device' in m for m in ui['visibleViewMarkers'])
        if number==2:
            return ui['stateLabels']['emptyAttendancePunches'] and ui['shownRows']['punches']==0 and ui['uiTotals']=={'attendanceRecords':0,'attendancePunches':0} and ui['uiQuery']=={'tab':'punches','month':'2026-12'}
        if number==4:
            return supplements[1]['active_leave_types']==3
        if number in (5,6):
            return ui['stateLabels']['overtimeUnconfigured'] and (ui['uiTotals']['overtimeRequests']==0 if number==5 else 'overtime-policy-unconfigured' in ui['visibleViewMarkers'])
        if number==20:
            return ui['uiTotals']['payrollFilter']==0
        return True

    for number,(name,page,row_family,marker,prior,calls,num) in enumerate(specs,1):
        cid = f'LIVE-WS-{number:02}'
        evidence = ts(ws,f'/views/{number-1}')
        supplemental = [ts(ws,f'/views/{prior}')] if prior is not None else []
        if number==4:
            supplemental.append(ts('final-aggregate-read-only','/counts'))
        note = ('无已选员工时引导、独立设备读取 0；未读员工考勤。' if number==1 else
                '本次列表 API/UI 3 项；匹配 MySQL 活动项聚合。' if number==4 else
                '实际提交精确参数、样本呈空；未触及非空筛选和任何业务变更。' if number in filters else
                '采样分支的只读 API/UI 空态一致；没有业务写入。')
        case(cid,14,'PASS',evidence,note,check_ws,wsmeta,wsclosed,wsummary,*supplemental,report_token='LIVE-WS-01–20')
        render(cid,page)
        if number in states:
            state(cid,page,note,*states[number])
        if number in tabs:
            passed(cid,page,f'实际切换 {tabs[number][0]} 的页签实例；不扩及其它页签。',*tabs[number][1])
        if number in filters:
            _, control, host = filters[number]
            I(cid,page,'PASS',note,control)
            submit(cid,page,'正常 HTML 表单提交按钮已点击，实际发出采样查询。',host)
        if number in read_gates:
            key, line = read_gates[number]
            gate(cid,page,key,'read',domains[page],line)
        for _, control,count,disabled in vis.get(number,[]):
            present(cid,page,f'当前 DOM {count} 个可见实例，禁用 {disabled} 个；未点击，不验证授权因果或命令。',control)
        for key,op,line,f in visibility_gates.get(number,[]):
            gate(cid,page,key,op,f,line,'仅观察门控相关入口明隐或可进入只读页签，业务操作未执行。',layer='VISIBILITY_ONLY')
        if number==2:
            f = 'modules/time/attendance/components/AttendanceRecordTable.vue'
            when(cid,page,'READOUT','考勤明细和打卡计数分别 0。',f,123,'{{ total }}')
            when(cid,page,'READOUT','考勤明细和打卡计数分别 0。',f,179,'{{ punches.length }}')
            gap(cid,page,'URL_NOT_TAB_INTERACTION','/attendance?tab=punches&month=2026-12','按照月度 URL 直达；没有点击页签、切换月份或选择员工。')
        if number==4:
            value(cid,page,'仅渲染 3 项，对应同一先前返回数据；未作字段显示的逐项比对。','LeaveTypesPanel.vue:210')
        if number in (5,6):
            when(cid,page,'UI_STATE','规则未配置；非自助或审批行为。',domains['overtime'],398,'尚未配置公司加班规则')
        if number==5:
            when(cid,page,'UI_STATE','当前授权范围台账无加班申请。',domains['overtime'],466,'ledgerRequests.length === 0')
            when(cid,page,'READOUT','当前范围台账计数 0。',domains['overtime'],418,'{{ ledgerRequests.length }}')
        if number==6:
            when(cid,page,'UI_STATE','规则页签专用空态，沿用之前读取的空投影。','modules/time/overtime/components/OvertimePolicyPanel.vue',204,'overtime-policy-unconfigured')
        if number==20:
            when(cid,page,'READOUT','期间筛选显示 0 批；不据此断言所在页码或带数据时的过滤。',
                 'modules/payroll/components/PayrollBatchesPanel.vue',336,'payroll-batches__filter-note')
        if number in (17,18):
            line, label = (867,'尚未配置福利方案') if number==17 else (1020,'尚无缴费台账')
            when(cid,page,'UI_STATE',note,domains['benefits'],line,label)

    cid = 'LIVE-TRAIN-001'
    train_url = '/v1/training/plans'
    early = ts('live-workspaces-query-locator-retest','/trainingPlans')
    def training_duplicates(x, early_data, correlated):
        rows = [r for r in x['api'] if r['path']==train_url]
        ids = {r['request_id'] for r in rows}
        matched = {r['request_id'] for r in correlated['matchRows'] if r['group']==cid
                   and r['route']=='training.plans.index' and r['method']=='GET' and r['status']==200}
        earlier = [r for r in early_data if r['path']==train_url]
        return (len(rows)==len(ids)==len(earlier)==3 and ids==matched and
                len({r['request_id'] for r in earlier})==3 and not ids.intersection(r['request_id'] for r in earlier) and
                all(r['method']=='GET' and r['http']==200 and r['params']=={'as_of':'2026-12-09'} for r in rows+earlier))
    case(cid,15,'FAIL',ts(ws,'/views/12'),'普通进入同业务日读计划三次；空态 PASS 独立保留，不能归咎刷新按钮。',
         training_duplicates,early,post_log)
    render(cid,'training','计划从正常路由进入，展示正确；客户端读取次数断言单记 FAIL。')
    recorded(cid,'training',domains['training'],416,'<TrainingPlansPanel',
             '计划面板条件挂载属源码线索；没有证明第三次请求的具体模板因果，不给刷新按钮或空态标 FAIL。',
             'FAILED_REQUEST_COUNT_NOT_NODE')

    for cid, route, count_key, token in [
        ('LIVE-RPT-RUN-001','reports','report_runs','会持久化'),
        ('LIVE-CON-DETAIL-001','hr-contracts-by-id','employment_contracts','合同、训练计划'),
        ('LIVE-PAY-DETAIL-001','payroll-run-detail','payroll_runs','薪酬批次'),
        ('LIVE-PERF-DETAIL-001','performance-cycle-detail','performance_cycles','绩效'),
        ('LIVE-REC-DETAIL-001','recruitment-candidates-by-id','candidates','候选'),
    ]:
        note = '报表运行未获当前专用写操作证据；不能以查看目录替代。' if route=='reports' else '本轮无可见正样本打开该详情；样本聚合仅为辅助。'
        case(cid,14,'BLOCKED',ts('final-aggregate-read-only','/counts'),note,
             lambda x: x[count_key]==0,report_token=token)
        P(cid,route,'BLOCKED',note)
        gap(cid,route,'BLOCKED_NOT_LIVE',audit.pages[route]['route'],note)




