'use strict';
module.exports=function(g) {
  const base='frontend/src/modules/talent/training/',api=base+'api.ts',page=base+'pages/TrainingWorkspacePage.vue';let p=api,refs=[];
  const rr=(path,a,b)=>({path,start_line:a,end_line:b}),o=x=>({...x,source:[...refs,...(x?.source??[])]});
  const U=(a,b,k,n,e,x={})=>g.U('training',p,a,b,k,n,e,o(x)),F=(a,b,n,e,x={})=>g.F('training',p,a,b,n,e,o(x)),Q=(a,b,n,e,x={})=>g.Q('training',p,a,b,n,e,o(x)),A=(a,b,n,e,x={})=>g.A('training',p,a,b,n,e,o(x)),P=(a,b,n,e,x={})=>g.P('training',p,a,b,n,e,o(x)),D=(a,b,n,e,x={})=>g.D('training',p,a,b,n,e,o(x)),C=(a,b,n,e,x={})=>g.cache('training',p,a,b,n,e,o(x));
  g.full(p,['逐段完整阅读全文1106行：1/111/221/331/441/551/661/771/881/991/1101；类型只作合同导向，未按成员机械膨胀。','全部27个实际REST封装、严格投影、公司业务日、随机幂等键及中文文案已人工核对；未执行HTTP/DB/业务算法。shared resource/clock、owner OpenAPI、compiled权限均父任务HUMAN。']);
  refs=[rr(api,342,551)];
  U(288,340,'validation','培训严格载荷与整数枚举','record排数组；integer仅number safeInteger不接数字字符串，不自行保证positive；text非空不trim；nullable明确null；items仅数组或object.items数组，非法抛INTERNAL/502；枚举uppercase后必须allowed。',{scenarios:['canonical','number_string_rejected','null_optional','malformed_items','negative_safe_integer','unknown_enum']});
  refs=[];
  for(const [a,b,n,e,ca,cb] of [
    [342,354,'培训计划投影','plan_id/code/title/year/budget_cents/currency/status必需，recorded_at可空；整数分不转浮点',558,561],
    [356,372,'培训课程投影','course_id/code/title/delivery_mode/duration/cost/currency/status必需；plan/instructor/materials/recorded可空',563,571],
    [374,396,'培训项目投影','program_id及容量/报名/完成/剩余/场次数真实safe整数；defaultCapacity可回落capacity、optional cost可undefined，不计算库存',573,576],
    [398,413,'培训场次投影','session/program必需；plan/course可空；dates原字符串，timestamps可空；capacity/status必需，不浏览器UTC转换',578,592],
    [415,429,'培训报名投影','enrollment/session/employee ID必需；status严格四态；attended仅true；completionResult/score/completedAt可空；subject来自该报名',594,607],
    [431,442,'培训签到投影','checkin/session/employee ID及studyMinutes必需；签到/签退/recorded timestamps可空；不本地合成学习时长',621,626],
    [444,459,'培训考试版本投影','exam ID/code/title/version/passing/max/status必需；course/session/published/recorded可空；只显示server版本',628,639],
    [461,474,'培训考试尝试投影','attempt/exam/enrollment/employee/attemptNo/score/sourceHash必需；passed只true；submittedAt可空，不本地判通过',931,947],
    [476,490,'培训反馈投影','feedback/enrollment/session/employee ID必需；rating可null、comments非空；questionnaire只object否则null，status固定RECORDED而非载荷校验',641,652],
    [492,511,'员工培训档案投影','enrollment/employee/session/status/counts/studyMinutes必需；课程/日期/结果/分数/考试版本nullable；attended只true',654,665],
    [513,534,'培训报表投影','plan/year/budget/cost/currency、课程/场次/报名/完成/考试/学习/反馈数量及bps均server safe整数，不前端推算法',702,713],
    [536,552,'培训员工显示投影','非record或非positive number ID过滤；person_name优先display_name再员工#id，no/status可空；只显示合成数据',609,619],
  ])D(a,b,n,e,{source:[rr(api,ca,cb)]});
  U(554,556,'company_clock','培训默认业务日','businessDate仅todayBusinessDate共享公司时区入口，不取浏览器Date；clock/session context由父任务核验。',{source:[rr(api,558,619)],scenarios:['company_timezone','UTC_day_boundary','DST_boundary']});
  const reads=[
    [558,561,'读取培训计划','/v1/training/plans','as_of默认公司业务日，严格plans items',page,199,214,'training.plan.manage'],
    [563,571,'读取培训课程','/v1/training/courses','as_of+optional plan_id；归一化后再次按plan过滤',base+'components/TrainingCoursesPanel.vue',1,327,'training.course.manage'],
    [573,576,'读取培训项目','/v1/training/programs','as_of默认公司业务日；真实项目投影',page,199,241,'training.program.read'],
    [578,592,'读取培训场次','/v1/training/sessions','as_of、optional program_id/status；返回再次按program过滤，未本地按status过滤',page,219,253,'training.session.manage'],
    [594,607,'读取培训报名','/v1/training/enrollments','optional session/employee/as_of；返回仅再次按session过滤，员工scope仍server authority',base+'components/TrainingEnrollmentPanel.vue',1,422,'training.enrollment.manage'],
    [609,619,'读取员工显示名单','/v1/employees','公司as_of、page1/page_size100/include_archived0；非法行过滤，未带后续页/partial',base+'components/TrainingEnrollmentPanel.vue',114,130,'people.employee.read'],
    [621,626,'读取场次签到','/v1/training/sessions/{sessionId}/checkins','as_of，真实items且再次按session过滤',base+'components/TrainingCheckinPanel.vue',1,348,'training.checkin.manage'],
    [628,639,'读取考试列表','/v1/training/exams','as_of、optional session_id；再次按session过滤',base+'components/TrainingExamPanel.vue',1,380,'training.exam.manage'],
    [641,652,'读取培训反馈','/v1/training/feedback','as_of、optional enrollment_id；再次按enrollment过滤',base+'components/TrainingFeedbackPanel.vue',1,240,'training.feedback.manage'],
    [654,665,'读取培训档案','/v1/training/records','as_of、optional employment_id；再次按employee过滤，不默认actor',base+'components/TrainingRecordsPanel.vue',1,249,'training.record.read'],
    [702,713,'读取培训报表','/v1/training/reports','as_of、optional plan_id；再次按plan过滤',base+'components/TrainingReportsPanel.vue',1,145,'training.report.read'],
  ];
  for(const [a,b,n,ep,e,caller,ca,cb,cap] of reads)Q(a,b,n,e+'；items数组不携带total/partial到caller，未验证全量授权数据。',{api:['GET '+ep],permissions:[cap,'真实对象范围/字段天花板'],source:[rr(caller,ca,cb)],scenarios:['exact','combination','empty_result','failure','permission','as_of','partial_result']});
  D(667,680,'培训档案导出字段白名单','十二个字段：employee/session/enrollment、course code/title、status/result/score、study/checkin/feedback/latestExamVersion；字段选择仍需server ceilings。',{source:[rr(base+'components/TrainingRecordsPanel.vue',1,249)]});
  Q(684,700,'培训档案导出API','至少一field，否则本地422；GET fields数组、as_of、optional explicit employee；record响应中items仅object行，missing/malformed items变[]，不能伪造导出成功。',{api:['GET /v1/training/records/export'],permissions:['前端training.record.read；独立exportHTTP/action能力父HUMAN','导出字段天花板/对象scope'],source:[rr(base+'components/TrainingRecordsPanel.vue',107,122),rr(base+'components/EmployeeTrainingRecordsPanel.vue',98,114)],scenarios:['normal','empty_fields','field_ceiling','object_scope','as_of','malformed_items','failure']});
  for(const [a,b,n,method,ep,e,cap,caller] of [
    [715,728,'创建培训计划API','POST','/v1/training/plans','code/title/year/budget_cents/currency按draft传，每次新随机plan键，返回strict plan','training.plan.manage','TrainingPlansPanel.vue'],
    [730,747,'创建培训课程API','POST','/v1/training/courses','optional plan、code/title、空instructor/materials→null、delivery/duration/cost/currency，每次新course键','training.course.manage','TrainingCoursesPanel.vue'],
    [749,762,'更新培训课程API','PATCH','/v1/training/courses/{courseId}','只显式传title/instructor/duration/materials/status，不发送immutable code/plan/delivery/cost/currency，每次新course-update键','training.course.manage','TrainingCoursesPanel.vue'],
    [764,782,'创建培训项目API','POST','/v1/training/programs','code/title/default_capacity，每次新program键；strict created投影但missing default_capacity回落0','training.program.manage','TrainingProgramDrawer.vue'],
    [784,802,'更新培训项目API','PATCH','/v1/training/programs/{programId}','optional title/default_capacity/status，每次新program-update键；created defaultCapacity回落0','training.program.manage','TrainingSessionsPanel.vue'],
    [804,821,'创建培训场次API','POST','/v1/training/sessions','program及optional plan/course、业务起止日、starts_at/ends_at、capacity、空location→null；每次新session键','training.session.manage','TrainingSessionsPanel.vue'],
    [823,841,'更新培训场次API','PATCH','/v1/training/sessions/{sessionId}','逐项optional program/plan/course/date/times/capacity/location/status，每次新session-update键，不删除历史','training.session.manage','TrainingSessionsPanel.vue'],
    [843,850,'显式员工报名API','POST','/v1/training/enrollments','session_id+employment_id，使用caller传入key，不推actor employee；返回owning enrollment','training.enrollment.manage','TrainingEnrollmentPanel.vue'],
    [852,859,'取消培训报名API','POST','/v1/training/enrollments/{enrollmentId}/cancel','空reason→null、owning enrollment employee，每次新cancel键','training.enrollment.manage','TrainingEnrollmentPanel.vue'],
    [868,885,'登记培训完成API','POST','/v1/training/enrollments/{enrollmentId}/complete','completion_result/attended/completed_on，score仅非null；每次新complete键，状态与真实effect由server','training.completion.manage','TrainingEnrollmentPanel.vue'],
    [887,903,'显式员工签到API','POST','/v1/training/sessions/{sessionId}/checkins','employment_id；签到/签退timestamp非null才传，每次新checkin键，不写studyMinutes或合成身份','training.checkin.manage','TrainingCheckinPanel.vue'],
    [905,920,'创建考试版本API','POST','/v1/training/exams','optional course/session、code/title/passing_score/max_score/publish，每次新exam键；不客户端生成版本','training.exam.manage','TrainingExamPanel.vue'],
    [922,929,'发布考试版本API','POST','/v1/training/exams/{examId}/publish','body空object，每次新publish键，发布冻结与新版本由owner合同','training.exam.manage','TrainingExamPanel.vue'],
    [931,947,'提交考试尝试API','POST','/v1/training/exams/{examId}/attempts','enrollment_id+score，answers有key才传；每次新attempt键；subject由owning enrollment','training.exam.manage','TrainingExamPanel.vue'],
    [949,960,'记录培训反馈API','POST','/v1/training/feedback','enrollment_id、optional非null rating、comments；每次新feedback键，不传actor/伪造员工身份','training.feedback.manage','TrainingFeedbackPanel.vue'],
  ])A(a,b,n,e+'；本地类型不等于HTTP校验、对象scope或字段授权已完成。',{api:[method+' '+ep],permissions:[cap,'owning record或explicit employee对象范围'],source:[rr(base+'components/'+caller,1,({ 'TrainingPlansPanel.vue':191,'TrainingCoursesPanel.vue':327,'TrainingProgramDrawer.vue':177,'TrainingSessionsPanel.vue':424,'TrainingEnrollmentPanel.vue':422,'TrainingEnrollmentTable.vue':220,'TrainingCheckinPanel.vue':348,'TrainingExamPanel.vue':380,'TrainingFeedbackPanel.vue':240 })[caller])],retry:true,association:true});
  C(962,968,'培训随机幂等键生成','crypto.randomUUID优先，否则Date.now/random；training-prefix-suffix最多128。除enroll由caller传键，其他wrappers每次调用新键；不能凭有header认定失败重试去重正确。',{source:[rr(api,715,960)],scenarios:['crypto','fallback','length','same_payload_retry','changed_payload_new_key']});
  for(const [a,b,n,e] of [[974,978,'交付方式中文词表','ONSITE/ONLINE/HYBRID'],[980,988,'计划项目状态中文词表','ACTIVE/ARCHIVED'],[990,995,'报名状态中文词表','ENROLLED/ATTENDED/COMPLETED/CANCELLED'],[997,1001,'场次状态中文词表','SCHEDULED/CANCELLED/COMPLETED'],[1003,1007,'完成结果中文词表','PASS/FAIL/ATTENDED'],[1009,1012,'考试状态中文词表','DRAFT/PUBLISHED'],[1014,1036,'标签函数空值与未知状态','delivery null未设置；session unknown其他状态；其余strict枚举label'],[1038,1044,'有效报名与动作解释','仅ENROLLED/ATTENDED为active，其余不得重复登记完成'],[1050,1106,'培训错误中文分派','容量/报名状态/项目重复/排期冲突/immutable课程/签到冲突/考试发布冻结/cap/幂等mismatch明确解释；ApiError requestId由caller单独保留，未知Error回落原message']])D(a,b,n,e+'；只render，不回写model/算法。',{source:[rr(base+'components/TrainingEnrollmentTable.vue',1,220)]});
  g.R(api,962,968,'大多数command wrapper在每次调用生成新key，失败/模糊响应后正常重试是否复用业务命令身份无法仅凭header确认；enroll是caller传键例外。','按各真实caller failed-open路径核key/body/owner唯一约束/行数；plan/program同code冲突及backend bodyhash拒绝是正确保护，不能一概推重复写或算法缺陷。');
  g.R(api,322,700,'普通items读取舍弃分页/partial，employees固定首100；export missing items变空数组，booleans只true/status RECORDED常量有投影假设。','先核owner canonical OpenAPI及真实权限/field ceilings；超过首批合成投影检查姓名fallback/数据完整性，picker自身远程能力父任务核验；不推管理员选员工被首100限制。');
  p=page;refs=[rr(api,554,592),rr(api,764,782)];
  g.full(p,['完整阅读全文518行含styles，逐段1/111/221/331/441；九个Tab、deep link、query同步、load/refresh/create及所有实际template models/events/两control人工核对。','管理actor仅session；记录操作employee通过子picker或owning enrollment；无HTTP/DB/browser，shared UiGate/Form/clock/compiled角色链父任务HUMAN。']);
  P(77,78,'培训工作台读与项目管理cap','training.program.read和program.manage独立，不把UI gate当HTTP授权。');
  for(const [name,cap] of [['plans','training.plan.manage'],['courses','training.course.manage'],['sessions','training.session.manage'],['enrollments','training.enrollment.manage'],['checkins','training.checkin.manage'],['exams','training.exam.manage'],['feedback','training.feedback.manage'],['records','training.record.read'],['reports','training.report.read']])U(50,60,'tab',name+'培训Tab',cap+'决定可见，program.read决定入口；menu/page/action/scope/field由compiled链独立核验。',{scenarios:['visible','hidden','switch','deep_link','revoked_capability']});
  U(80,104,'route_state','场次deep-link及抽屉状态','未显式tab且positive session时默认sessions；drawer仅active sessions且selectedSession非null，关闭setter清session。');
  U(110,141,'route_validation','项目场次关联与Tab默认','selected对象find真实rows；parseId只digits/positive safeinteger，parseTab只九names；cap默认按固定优先级，无cap均plans。');
  P(144,167,'九Tab独立能力过滤','各manage/read cap分别visible；不从menugroup推权限，不自动授予record/report读。');
  U(169,188,'route','培训query replace同步','只保留原tab、重写program/session；plans删tab，路由/triple同则return，router.replace到/training且catch忽略；未保留其他query。',{scenarios:['program_session_deep_link','tab_switch','clear_session','unknown_query','replace_failure']});
  U(190,197,'feedback','工作台错误与requestId','ApiError code/requestId，FORBIDDEN读cap明确提示；trainingActionErrorCopy其他原因，无成功合成。');
  Q(199,241,'培训工作台加载handler','无program.read不GET；plans只有plan.manage、失败catch空；programs必读公司businessDate；sessions需session.manage+selectedprogram、as_of用viewAsOf；无sequence，catch清全部，finallyloading。',{api:['GET /v1/training/plans','GET /v1/training/programs','GET /v1/training/sessions'],scenarios:['authorized','denied_no_http','empty','plan_failure','program_failure','session_failure','as_of','reverse_responses']});
  Q(243,254,'单独刷新当前项目场次','缺program或session.manage清sessions并return；GET使用current selectedprogram/asOf，catch清并capture，不自动更新program列表。',{api:['GET /v1/training/sessions'],scenarios:['normal','missing_program','permission','failure','reverse_responses']});
  U(256,279,'query_coordination','项目草稿应用重置与切换','apply传draft；reset null；select清sessions，四个独立Tab只syncQuery，其余reload再补空selectedSession；非null旧session未同步清，关联须真实核验。');
  U(281,291,'route','场次打开与关闭handler','openSession取row.program/id并跳sessions+sync；close只clear session+query，不业务写。');
  A(293,298,'打开新项目表单handler','program.manage guard；mode create、清error、open，不POST。',{scenarios:['authorized_open','denied_no_open','no_http_on_open']});
  A(300,318,'保存培训项目父handler','createProgram真实command；success close+message+load，再select created.id/reload/sync；failure保drawer error，finallybusy；本handler无cap/submitting复查。',{api:['POST /v1/training/programs'],permissions:['training.program.manage','UI talent.training create/真实字段授权'],retry:true,association:true});
  U(320,350,'watcher_state','Tab路由watch和mount','changeTab需visible；activewatch syncquery，route.tab只visible才apply，route.session更新ID；没有route.program watch；mount无read不请求且cap默认回退。');
  F(402,408,'培训项目筛选草稿','v-model programFilter；null全部项目或server project ID，query/reset才apply；不是employee/actor字段。',{normal:'合成培训项目ID',boundary:'null/不存在项目/范围外项目',source:[rr(p,97,99),rr(p,256,279)]});
  for(const [a,b,n,e] of [[360,360,'培训工作台刷新按钮','@click load，disabledloading'],[361,369,'新建培训项目按钮','@click openCreate，仅UIcreate+program.manage'],[380,387,'培训ErrorState retry','@retry load，同scope真实重读'],[391,399,'项目SearchPanel query','@query applyProgramFilter，:model-value不是model指令'],[391,399,'项目SearchPanel reset','@reset resetProgramFilter，独立于query'],[419,419,'场次业务日update事件','@update:model-value onViewAsOfChange，非空且改变才load'],[423,423,'培训tabs tab-change事件','@tab-change changeTab，capvisible guard'],[432,432,'计划refresh父事件','@refresh load，只重读不第二POST'],[434,441,'场次open-session父事件','@open-session openSession，用子真实row'],[464,471,'场次operation drawer关闭父事件','@update:open false→closeDrawer；只有:open prop非model'],[475,481,'项目drawer model同步','实际v-model createOpen与save分别独立；仅overlay开关'],[475,481,'项目drawer save父事件','@save saveProgram，真实draft command，和model独立ID']])U(a,b,'event',n,e);
  U(411,413,'control','只读项目派生计划控件','disabled el-select只有:model-value派生selectedProgram.code，没有actual model/event；不是可编辑plan foreign-key。');
  U(424,424,'control','培训可见Tab pane控件','v-for visibleTabs的pane只有props，无actual model/event；切换事件在el-tabs。');
  for(const [a,b,n,e] of [[372,388,'工作台读权及加载错误空态','无read明确零GET；success/error/loading互斥状态'],[417,421,'场次业务日期回显','viewAsOf初始化公司day，readonly传子业务日；不是浏览器时间'],[427,446,'项目与场次空上下文','无项目但四独立Tab可用；依赖session的Tab未选session提示'],[447,471,'报名签到考试反馈档案报表实际mount','前三个subject由childpicker/owning enrollment；reports/records未传viewAsOf，使用各自默认公司业务日'],[486,518,'培训工作台scoped样式','完整按钮/状态/成功message styles，无视觉验收']])D(a,b,n,e);
  g.R(p,199,279,'load/reload/select没有sequence或context fence；切项目/业务日响应逆序可能覆盖新上下文；plans GET失败被[]吞掉，缺route.program watch使外部query变更未同步。','真实授权合成项目A/B、场次与业务日期制造逆序、plans独立500/403及同页back/forward query；检查显示关联、消息和恢复；不以源码推错误subject写入。');
  p=base+'components/TrainingProgramDrawer.vue';refs=[rr(page,293,318),rr(page,475,481),rr(api,764,782)];
  g.full(p,['完整阅读全文177行含styles，1/111；三字段、FormDrawer model、BusinessForm submit、两按钮真实绑定及open初始化已核对。','当前Page只有create模式，edit只是组件能力未接当前edit caller；不把mode edit推当前完整编辑路径。']);
  U(8,47,'editor_state','项目drawer props与open初始化','model/mode/program/submitting/serverError；open computed emit；每次true清localerror并重置code/title/capacity到props或20，关闭无业务命令。');
  F(86,91,'项目编码输入','v-model draft.code，trim必需、maxlength64；创建code冲突由server，不空或自动产生编码。',{required:true,normal:'SYNTH-TRAIN-PROGRAM',boundary:'0/1/64/65字符',special:'Unicode/HTML/引号',save:true,source:[rr(p,23,27),rr(p,49,69)]});
  F(95,100,'项目名称输入','v-model draft.title，trim必需、maxlength160；原文本安全回显，不伪造server成功。',{required:true,normal:'合成培训项目',boundary:'空/1/160/161字符',special:'Unicode/HTML/换行',save:true,source:[rr(p,23,27),rr(p,49,69)]});
  F(104,110,'项目默认容量输入','v-model draft.defaultCapacity字符串，Number后safeinteger0–10000；默认20，空Number转0可通过；只建议新场次，不自行计算剩余席位。',{required:false,normal:'20',boundary:'空/0/10000/10001/-1/1e2/1.0',save:true,source:[rr(p,23,27),rr(p,49,69)]});
  U(49,69,'validation','项目drawer校验与save emit','trim code/title必需，capacity Number safe0–10000；有效emit draft，不直接HTTP；未自行检查props.submitting/cap。');
  for(const [a,b,n,e] of [[77,77,'项目drawer open model','v-model open→computed props.modelValue/emit，与parent createOpen链'],[78,78,'项目表单submit事件','@submit submit，和按钮click独立binding'],[127,127,'项目drawer取消click','@click close，disabledsubmitting，仅emit false'],[128,135,'项目drawer保存click','@click submit，loadingsubmitting但无内部busyguard，与formsubmit独立']])U(a,b,'event',n,e);
  D(80,122,'项目幂等容量说明与错误','说明同code不同内容冲突、默认容量非实际名额；localError/serverError独立，category/delivery由事实派生；不保证server约束已验证。');
  D(140,177,'项目drawer scoping样式','完整flex/field/note/hint/error样式，无浏览器视觉验收。');
};
