const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const root=process.cwd();const base=path.resolve(root,'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend');
const target=path.join(base,'child-time.json');if(target!==path.resolve(root,'docs/testing/evidence/R26_20261225_feeb236f/inventory/frontend/child-time.json'))throw Error('wrong evidence path');
const initial=JSON.parse(fs.readFileSync(target,'utf8'));const files=initial.files;const units=[];const cases=[];const risks=[];
const unitKey=u=>JSON.stringify([u.module,u.source[0].path,u.source[0].start_line,u.source[0].end_line,u.kind,u.functionality]);
const caseKey=c=>JSON.stringify([c.unit_local_id,c.scenario]);
const priorUnitIds=new Map((initial.units??[]).map(u=>[unitKey(u),u.local_id]));
const priorCaseIds=new Map((initial.cases??[]).map(c=>[caseKey(c),c.local_id]));
let next=1+Math.max(0,...[...(initial.units??[]),...(initial.cases??[])].map(x=>Number(x.local_id.slice(5))));
const newId=()=> 'TIME-'+String(next++).padStart(4,'0');
const routes={attendance:'/attendance',leave:'/leave',overtime:'/overtime',travel:'/travel',recruiting:'/recruitment/candidates',performance:'/performance',training:'/training',talent:'/recruitment/candidates',workspaces:null};
const commonRule='AGENTS.md #10 UTC存储/公司业务时区，#11管理actor与employee subject分离，#13禁止业务SELF门户，#16合同/动作一致，#20页面/原子动作/对象范围/字段天花板独立；docs/05-ui-guidelines.md；docs/06-workflows.md申请/生效双状态；docs/07-business-rules.md。';
const travel='frontend/src/modules/time/travel/';const talent='frontend/src/modules/talent/';
function full(p,notes){const f=files.find(x=>x.path===p);if(!f)throw Error('missing '+p);const text=fs.readFileSync(path.join(root,p),'utf8');const n=text.split('\n').length-(text.endsWith('\n')?1:0);f.reading_status='FULL_SOURCE_READ';f.read_line_ranges=[[1,n]];f.notes=notes;}
function partial(p,ranges,notes){const f=files.find(x=>x.path===p);f.reading_status='PARTIAL_SOURCE_READ';f.read_line_ranges=ranges;f.notes=notes;}
function U(module,p,a,b,kind,title,expected,opts={}){const api=(opts.api??[]).map(x=>typeof x==='string'?{method:x.slice(0,x.indexOf(' ')),path:x.slice(x.indexOf(' ')+1)}:x);const u={local_id:null,module,route:opts.route??routes[module],component:path.basename(p),functionality:title,kind,source:[{path:p,start_line:a,end_line:b},...(opts.source??[])],rule:opts.rule??commonRule,api,entity:opts.entity??module,applicable_roles:opts.roles??['获得相应页面与所列能力的管理角色；真实角色绑定未执行核验'],permissions:opts.permissions??['独立页面可见性','真实HTTP能力/对象范围/字段天花板；不能以UI门禁替代'],preconditions:opts.preconditions??['已认证的管理actor；使用合成且显式选择的受管业务对象；具备本单元所列授权'],expected,status:'NOT_TESTED',required_scenarios:opts.scenarios??['normal','empty_or_failure']};u.local_id=priorUnitIds.get(unitKey(u))??newId();if(opts.caseData)u.case_data=opts.caseData;units.push(u);return u;}
function F(module,p,a,b,title,expected,opts={}){return U(module,p,a,b,'field',title,expected,{...opts,scenarios:opts.scenarios??['normal','empty',...(opts.boundary?['boundary']:[]),...(opts.special?['special_characters']:[]),'echo',...(opts.save?['save']:[])],caseData:{required:opts.required??false,save:opts.save??false,normal:opts.normal??'业务允许的合成值',empty:opts.empty??null,boundary:opts.boundary??null,special:opts.special??null}});}
function Q(module,p,a,b,title,expected,opts={}){return U(module,p,a,b,'query',title,expected,{...opts,scenarios:opts.scenarios??['exact','combination','empty_result','failure','permission',...(opts.reset?['reset']:[]),...(opts.pagination?['pagination']:[])]});}
function A(module,p,a,b,title,expected,opts={}){return U(module,p,a,b,'action',title,expected,{...opts,scenarios:opts.scenarios??['success','failure','permission',...(opts.association?['association']:[]),...(opts.retry?['same_payload_retry','changed_payload_new_key']:[])]});}
function P(module,p,a,b,title,expected,opts={}){return U(module,p,a,b,'permission',title,expected,{...opts,scenarios:['authorized','hidden_or_disabled','real_http_denied']});}
function D(module,p,a,b,title,expected,opts={}){return U(module,p,a,b,'display',title,expected,{...opts,scenarios:opts.scenarios??['normal','empty','unknown']});}
function R(p,a,b,description,verification){risks.push({source:[{path:p,start_line:a,end_line:b}],description:'仅源码待验证风险，非已确认缺陷：'+description,verification_needed:verification,status:'UNVERIFIED',classification:'UNVERIFIED_SOURCE_RISK'});}
function cache(module,p,a,b,title,expected,opts={}){return U(module,p,a,b,'cache_or_idempotency',title,expected,{...opts,scenarios:opts.scenarios??['same_payload_retry','changed_payload_new_key','close_reopen']});}
// Fully read travel API: schema is not expanded mechanically; only independently observable boundary behavior.
let p=travel+'api.ts';full(p,['完整阅读679行，核对服务端投影别名、整数输入、稳定提交键、全部11个REST入口与状态/金额回显；没有发起HTTP。','管理创建显式发送employment_id；变更沿原travelId推导subject。余额/费用/状态不得据旧PASS推断。']);
U('travel',p,161,202,'validation','REST整数/文本投影校验','整数只接受安全整数或整数字符串；缺必需ID/日期抛TypeError，不能把无效数据当有效行程。',{scenarios:['valid_integer_string','missing_required','unsafe_or_fractional_integer'],entity:'travel projection'});
U('travel',p,212,233,'projection','列表载荷与分页元数据归一化','数组或items中仅保留对象；page/page_size/total/partial/partial_reason映射为结果元数据，不伪造下一页。',{scenarios:['array_payload','items_payload','partial_result','missing_metadata']});
D('travel',p,266,280,'行程ID/员工/日期/目的地投影','snake/camel别名分别映射；travelId/employmentId/fromDate/toDate必需，destination可空；不合成行程。');
D('travel',p,274,279,'行程状态/审批状态/变更/考勤关联投影','status与applicationStatus独立，caseNo/caseId独立；缺change或attendanceLink为空，不把审批通过当关联生效。');
D('travel',p,236,264,'变更与考勤关联投影','无正changeId时无变更；关联独立ACTIVE/RETIRED、退役时间原因、起止日期与sourceCaseId回显；默认值须动态对照HTTP。');
D('travel',p,283,313,'差旅政策与费用投影','政策上限/费用金额安全整数；币种必须三位大写代码；费用paymentStatus与claim status分别回显。');
D('travel',p,316,335,'统计字段与明细ID投影','按服务端month/department/count/days/expense_cents/travel_ids投影；不由前端推算批准日期或工资成本。');
D('travel',p,338,425,'状态与档位/类别标签','已知行程/审批/变更/关联状态按各自词表显示；未知状态显示未知、空审批显示—；费用类别未知归其他。');
cache('travel',p,427,448,'稳定提交幂等键','相同JSON指纹保留原键；变化指纹生成新键；randomUUID优先、fallback可用且最终长度不超过128。');
Q('travel',p,450,475,'行程服务端筛选与分页API','仅发送非空status/from/to及非空employee/department；view、page、page_size显式；结果含asOf/sourceHash/partial。',{api:['GET /v1/travel/requests'],pagination:true,entity:'travel_request'});
Q('travel',p,477,483,'单行程详情API','travelId须正安全整数，否则客户端422；真实范围外对象由HTTP拒绝，归一化响应。',{api:['GET /v1/travel/requests/{travelId}'],scenarios:['normal','invalid_id','permission','object_scope_denied'],entity:'travel_request'});
A('travel',p,485,501,'管理登记行程API','创建请求持久化from_date/to_date/destination/purpose及显式employment_id，使用Idempotency-Key，不默认actor任职。',{api:['POST /v1/travel/requests'],retry:true,association:true,permissions:['time.travel.request','显式受管subject对象范围'],entity:'travel_request'});
A('travel',p,503,530,'行程变更API','正travelId；变更发送新日期/目的地/事由/reason，返回独立changeId/caseId/changeStatus，不把原行程提前改写。',{api:['POST /v1/travel/requests/{travelId}/change'],retry:true,association:true,permissions:['time.travel.request','原行程对象范围'],entity:'travel_change'});
A('travel',p,532,546,'批准/驳回行程API','请求decision/comment及可选非空reason，键由上层稳定持有；返回行程投影，审批与关联生效需真实闭环。',{api:['POST /v1/travel/requests/{travelId}/approve'],retry:true,association:true,permissions:['time.travel.approve','真实Workflow待办/覆核条件'],entity:'travel_request'});
A('travel',p,548,559,'取消行程API','取消发送reason并带键；已批准行程考勤关联的退休由服务端管理，历史决策不能删改。',{api:['POST /v1/travel/requests/{travelId}/cancel'],retry:true,association:true,permissions:['time.travel.request','对象范围及可取消状态'],entity:'travel_request'});
Q('travel',p,561,572,'政策版本列表API','读取第一页20条并投影partial元数据；不能宣称所有版本已呈现。',{api:['GET /v1/travel/policies'],scenarios:['normal','empty_result','partial_result','failure','permission'],permissions:['time.travel.policy.read'],entity:'travel_policy'});
A('travel',p,574,602,'发布政策版本API','hotelCapCents/transportCapCents须非负安全整数；发送city_tier/effective_from与整数分；生效先后/同日冲突由服务端验证。',{api:['POST /v1/travel/policies'],retry:true,permissions:['time.travel.policy.manage'],entity:'travel_policy'});
Q('travel',p,604,618,'费用列表API','第一页100条，可选正travel_id筛选；partial元数据保留；不把费用登记当付款。',{api:['GET /v1/travel/expenses'],scenarios:['normal','exact','empty_result','partial_result','failure','permission'],permissions:['time.travel.expense'],entity:'travel_expense'});
A('travel',p,620,641,'费用登记API','travelId正安全整数，amountCents非负安全整数；category与可选trim note发送；无currency/payment命令，不伪造付款或工资进入。',{api:['POST /v1/travel/expenses'],retry:true,association:true,permissions:['time.travel.expense.manage','已批准行程对象范围'],entity:'travel_expense'});
Q('travel',p,643,654,'月度差旅统计API','传from/to；要求as_of/source_hash；count/days/amount来自服务端，越范围对象不暴露。',{api:['GET /v1/travel/reports/summary'],entity:'travel_report'});
D('travel',p,656,671,'金额整数分显示','非安全整数或空显示—；BigInt格式化避免金额四舍五入，JPY零位、其他已支持币种两位；负值有负号，不引入浮点运算。',{scenarios:['normal','zero','negative','unsafe_integer','JPY','unknown_currency']});
U('travel',p,673,679,'validation','整数分文本输入','trim后仅无符号数字且为安全整数；空、小数、负号、符号、科学计数法不接受。',{scenarios:['normal','empty','boundary','fractional_or_signed_or_scientific']});
// Workspace route, permissions, events.
p=travel+'pages/TravelWorkspacePage.vue';full(p,['完整阅读168行，实际为管理五Tab：requests/policies/approval/reports/expenses，无mine Tab；README六Tab描述待核验同步。','uiCan与session.can组合不等于实际HTTP授权；route.query保留travel_id，summary兼容映射requests。']);
P('travel',p,22,45,'页面读取与五Tab授权','外层time.travel/read与time.travel.read均需满足；policies还需ui publish+policy.read，approval需ui approve+approve，reports需read，expenses需expense。',{permissions:['UI time.travel/read/publish/approve','time.travel.read','time.travel.policy.read','time.travel.approve','time.travel.expense']});
for(const [name,a,b,exp] of [['出差台账',143,152,'只挂载requests，创建/update/cancel传各自uiCan与request原子能力组合；管理subject由picker选取。'],['差旅政策',153,153,'可读Tab与发布动作独立；canPublish需publish+policy.manage。'],['出差审批',154,154,'获审批Tab授权后挂载真正审批队列，而非前端改状态。'],['出差统计',155,155,'统计open-travel事件转台账详情，不伪造记录。'],['费用交接',156,156,'查看expense与登记expense.manage分开；登记还需ui update。']])U('travel',p,a,b,'tab',name,exp,{scenarios:['authorized_mount','hidden_when_denied','switch_reloads','child_event_association']});
U('travel',p,55,72,'route','query.tab/travel_id解析','数组取第一值；summary/未知Tab归requests；无授权Tab回退requests；travel_id须正安全整数。',{scenarios:['valid_query','unknown_tab','unavailable_tab','invalid_travel_id','array_query']});
A('travel',p,74,85,'选择Tab','拒绝不可用Tab；清message；router.replace保留有效travel_id，不生成新历史入口。',{scenarios:['success','hidden_or_disabled','preserve_detail_query']});
A('travel',p,91,104,'统计下钻/清除详情query','正ID且canRead时切requests并写travel_id；详情关闭/清除删travel_id但保留其他query。',{association:true});
U('travel',p,106,110,'event','路由或权限变化同步Tab','watch立即同步query与availableTabs；权限撤销后不能继续挂载已不可用Tab。',{scenarios:['route_change','permission_revoked','unavailable_tab']});
D('travel',p,122,134,'详情标记与全局成功反馈','有detailTravelId才显示标记；无read显示无权；success来自子组件真实成功事件，不当作业务生效证明。');
// Requests list and detail.
p=travel+'components/TravelRequestsPanel.vue';full(p,['完整阅读572行，服务端五维筛选、分页、loadSequence避免过时列表覆盖；详情另无sequence，需并发核验。','mode=mine保留但当前独立workspace只传requests；NoActiveEmploymentState不应阻塞管理actor无任职的合法路径。','变更/取消状态门禁、独立Case提示与考勤关联ACTIVE/RETIRED回显已核对；真实HTTP及DB闭环未执行。']);
for(const [label,a,b,exp,opts] of [['状态筛选',348,351,'状态白名单空/待审批/已批准/驳回/取消/完成；仅查询点击应用。',{normal:'APPROVED'}],['开始日期筛选',353,355,'BusinessDatePicker的YYYY-MM-DD业务日期；空不传from。',{normal:'2026-12-01',boundary:'起止同日及跨月'}],['结束日期筛选',356,358,'空不传to；查询时to不能早于from。',{normal:'2026-12-31',boundary:'小于/等于/大于from'}],['员工筛选',359,361,'EmployeePicker按公司今日懒加载对象，空不过滤；显式受管员工而非actor。',{normal:'合成受管employmentId'}],['部门筛选',362,364,'DepartmentPicker按公司今日返回授权部门；空不过滤。',{normal:'合成授权departmentId'}]])F('travel',p,a,b,label,exp,opts);
Q('travel',p,124,170,'查询/刷新/重试台账','requests使用view=team，mine仅legacy my；发送当前五筛选和分页，loadSequence丢弃过时成功/失败；错误清rows/total，不回显旧成功。',{api:['GET /v1/travel/requests'],pagination:true,reset:true});
U('travel',p,268,290,'validation','筛选应用与重置','to<from时不发请求并提示；有效查询/重置page=1，reset清五字段，再触发服务端查询。',{scenarios:['valid_range','reversed_range','reset']});
A('travel',p,292,301,'页码/每页条数切换','页码变化加载新页；pageSize变化重置第1页，不仅前端切片。',{api:['GET /v1/travel/requests'],scenarios:['next_page','first_page','change_page_size','last_or_empty_page']});
A('travel',p,199,211,'为员工登记/行程变更入口','登记须canRequest，默认subject是employeeFilter；变更须canChange且PENDING_APPROVAL/APPROVED，subject锁原行程。',{association:true});
A('travel',p,173,197,'详情加载与关闭','详情用真实id读取；失败关闭抽屉并显示code/requestId；关闭清detail并emit detail-closed删query。',{api:['GET /v1/travel/requests/{id}'],association:true});
A('travel',p,213,225,'取消入口/返回','不可取消CANCELLED/COMPLETED/REJECTED；打开清原因和该行key；处理时返回不关闭。',{scenarios:['success','unavailable_state','permission','close_while_submitting']});
F('travel',p,514,523,'取消原因','trim至少3字符，maxlength500；提交保存trim值并审计，不删除旧Case。',{required:true,normal:'合成行程取消原因',boundary:'trim后2/3字符与500/501字符',special:'中文、换行、引号及HTML样式文本',save:true});
A('travel',p,227,257,'确认取消行程','同travel_id+reason指纹重试稳定key；成功清target并刷新，失败留表单和请求编号；关联处理由服务端。',{api:['POST /v1/travel/requests/{id}/cancel'],retry:true,association:true});
cache('travel',p,233,239,'按行取消键缓存','同一行同原因失败重试复用；原因改变或重开取消产生新键，不能跨行误共享。');
U('travel',p,259,266,'event','登记/变更submitted反馈','根据changeId区分新建/变更“已提交审批”；关闭Drawer、清target并刷新，不显示已生效。',{scenarios:['request_submitted','change_submitted','child_failure_no_success']});
U('travel',p,303,313,'event','URL详情与初始加载','正openTravelId立即打开真实详情；mounted加载列表；legacy无任职只阻断mine，不阻断requests管理路径。',{scenarios:['initial_load','deep_link','actor_without_employment']});
for(const [name,a,b,exp] of [['出差编号',407,407,'显示服务端travelId'],['员工/目的地',82,85,'展示服务端employmentId与可空destination'],['日期',408,410,'起止业务日期按formatBusinessDate，不由浏览器时区另算'],['事由',411,411,'只文本回显目的，不执行HTML'],['行程状态',412,412,'独立travel status label'],['审批状态',413,413,'独立applicationStatus，null为—'],['变更',414,420,'独立change status/id，无则“无”'],['考勤关联',421,430,'独立ACTIVE/RETIRED，无则未生成'],['详情审批案例',479,480,'caseNo优先，否则caseId或—'],['详情关联退役原因',483,491,'from/to与retireReason，缺关联明确未生成'],['详情变更原因',493,496,'独立change.status/reason']])D('travel',p,a,b,name,exp);
P('travel',p,328,334,'台账创建动作显示','canRequest才显示登记；父组件由ui create+request原子能力赋值。');
P('travel',p,442,461,'变更/取消动作显示','canChange/canCancel与状态组合；前端可见不是实际对象执行授权。');
U('travel',p,368,392,'feedback','未绑定/加载/错误/空台账','mode mine才提示未绑定；loading/error/empty分别，retry绑定load；管理requests不强制actor任职。',{scenarios:['actor_without_employment','loading','server_failure','empty_result','retry']});
// Request/change form.
p=travel+'components/TravelRequestDrawer.vue';full(p,['完整阅读433行，request/change两种模式、受管EmployeePicker、日期/目的地/事由/变更原因校验与提交状态已逐行核对。','稳定键指纹未含form.employmentId而HTTP包含；记录动态核验风险，未报确认缺陷。','已读全部scoped样式，未进行视觉/键盘/移动端验收。']);
F('travel',p,200,208,'出差员工','request需非空显式subject；change从原行程回显并disabled；asOf为公司今日，不把acting principal当subject。',{required:true,normal:'合成受管员工A',save:true});
F('travel',p,215,223,'出发日期','必需YYYY-MM-DD；服务端应拒绝不真实日历日期；使用公司业务日期。',{required:true,normal:'2026-12-01',boundary:'跨月/跨年/闰日/无效日期',save:true});
F('travel',p,224,232,'返回日期','必需YYYY-MM-DD且不早于from；允许同日起止。',{required:true,normal:'2026-12-03',boundary:'from前一天/同日/后一天',save:true});
F('travel',p,235,237,'目的地','trim非空，输入maxlength160；提交trim后内容。',{required:true,normal:'合成出差目的地',boundary:'0/1/160/161字符',special:'中文/引号/HTML样式文本',save:true});
F('travel',p,239,248,'出差事由','trim至少3字符、maxlength500；新建/变更均必填并保存。',{required:true,normal:'合成业务出差',boundary:'trim后2/3/500/501字符',special:'中文、换行、引号及HTML样式文本',save:true});
F('travel',p,250,259,'变更原因','仅change显示且trim至少3字符；request不发送reason。',{required:true,normal:'合成行程变更',boundary:'trim后2/3/500/501字符',special:'中文、换行、引号',save:true});
U('travel',p,84,119,'validation','行程表单完整校验顺序','员工→出发日期→返回日期→顺序→目的地→事由→change原因→可变更状态；无效不发送命令。',{scenarios:['valid','empty_subject','reversed_range','too_short_purpose','invalid_change_state']});
U('travel',p,53,77,'event','打开/模式/目标变更表单初始化','打开清错误/key/reason；change回显原subject/日期/目的地/事由，request使用subjectEmploymentId而不默认actor。',{scenarios:['create_open','change_echo','switch_record','close_reopen']});
A('travel',p,79,82,'取消抽屉','submitting时不关闭；正常emit update:modelValue=false，不写业务。',{scenarios:['close','close_while_submitting']});
A('travel',p,129,183,'提交申请/变更','validate成功后带稳定key调用对应API；只有真实成功emit submitted并关闭；失败errorCopy/requestId保留表单，可重试。',{api:['POST /v1/travel/requests','POST /v1/travel/requests/{id}/change'],association:true,retry:true});
cache('travel',p,133,147,'申请/变更payload指纹缓存','源码指纹含mode/travel_id/日期/trim目的地/事由/可选reason，漏form.employmentId但实际request body发送；同指纹复用，change/new不同prefix。仅真实失败/模糊响应后同开drawer保key再改Picker A→B能构成候选；成功submitted关闭不能推同实例换员工；bodyhash409拒绝是正确保护。',{scenarios:['same_payload_retry','changed_payload_new_key','changed_subject','close_reopen'],source:[{path:p,start_line:53,end_line:77},{path:p,start_line:165,end_line:183},{path:travel+'api.ts',start_line:485,end_line:501},{path:travel+'components/TravelRequestsPanel.vue',start_line:527,end_line:533}]});
U('travel',p,187,193,'event','FormDrawer确认/模型关闭与表单提交','confirm/BusinessForm submit/底部submit均通向同submit；需验证单次键盘/点击不重复写入、loading关闭策略。',{scenarios:['confirm','form_enter','footer_click','double_trigger']});
D('travel',p,194,212,'变更引用与说明','change显示原travelId/目的地及“批准前原行程保持不变”；new说明生成审批Case，不宣称已批准。');
U('travel',p,265,271,'feedback','校验/服务端错误反馈','本地validationMessage与serverError分开，requestId可追踪，错误不显示提交成功。',{scenarios:['validation_failure','server_failure','retry_success']});
// Policy form.
p=travel+'components/TravelPoliciesPanel.vue';full(p,['完整阅读293行，政策列表、空/错误/加载、4字段、版本发布/取消、稳定键生命周期与全部scoped样式已读。','getTravelPolicies固定首20条，组件只接items/total，不呈现partial或翻页，需数据规模核验。']);
Q('travel',p,75,89,'政策列表刷新/重试','mounted/刷新/错误retry读取政策；错误清policy/total；无政策明确未配置，不伪造限额。',{api:['GET /v1/travel/policies'],scenarios:['normal','empty_result','failure','permission','partial_result']});
P('travel',p,101,105,'发布版本入口授权','canPublish才打开，父组件需ui publish+policy.manage；查看与发布能力不同。',{permissions:['UI time.travel/publish','time.travel.policy.manage']});
F('travel',p,236,238,'城市档位','trim非空；maxlength8；保存toUpperCase值，任意档位合法性需服务端确认。',{required:true,normal:'A',boundary:'0/1/8/9字符',special:'小写a/空格/中文/符号',save:true});
F('travel',p,239,247,'政策生效日期','格式YYYY-MM-DD；提示须晚于现版本，组件只做格式校验，生效先后由服务端。',{required:true,normal:'2027-01-01',boundary:'现版本前/同日/次日及无效日期',save:true});
F('travel',p,248,250,'住宿上限整数分','无符号数字且安全整数，空拒绝；保存hotel_cap_cents而非浮点元。',{required:true,normal:'50000',boundary:'0/1/安全整数上限/上限+1/小数/负数',save:true});
F('travel',p,251,253,'交通上限整数分','空默认为0；非空同住宿安全整数规则。',{normal:'8000',boundary:'0/1/安全整数上限/小数/负数',save:true});
A('travel',p,112,157,'发布新政策版本','字段校验后trim/upper，stable fingerprint持键；成功清表单/关闭/emit版本/重新load；失败保留输入和requestId。',{api:['POST /v1/travel/policies'],retry:true,association:true});
cache('travel',p,91,99,'政策表单重开清键','createPolicy调用resetForm清四字段、错误、key/fingerprint；同内容失败retry复用，变payload新键。');
A('travel',p,107,110,'取消政策表单','submitting时不关闭，正常formOpen=false，不发布版本。',{scenarios:['close','close_while_submitting']});
for(const [title,a,b,exp] of [['版本号',211,211,'v+服务端version'],['城市档位',212,212,'档位词表或原值'],['住宿上限',213,215,'安全整数分格式化金额'],['交通上限',216,218,'安全整数分格式化金额'],['生效日期',219,219,'业务日期格式化'],['政策状态',220,220,'DRAFT/PUBLISHED/RETIRED或未知']])D('travel',p,a,b,title,exp);
U('travel',p,182,210,'feedback','政策加载/错误/未配置/表格状态','三态互斥，错误带code/requestId并可retry；未配置明确管理员发布首版，不能凭空补政策。',{scenarios:['loading','failure','retry','unconfigured','normal']});
// Approval.
p=travel+'components/TravelApprovalPanel.vue';full(p,['完整阅读276行，真实my_approvals队列、批准/驳回两入口、comment/reason、稳定键、双状态及错误反馈已读。','队列固定首100条；审批理由10字符只在help，覆核真实服务端门禁未测试。']);
Q('travel',p,63,78,'真实审批待办刷新/重试','view=my_approvals,page1,size100；返回当前actor可处理Workflow待办；失败清rows/total。',{api:['GET /v1/travel/requests'],scenarios:['normal','empty_result','failure','permission','partial_result']});
A('travel',p,80,95,'批准/驳回入口与返回','startDecision选行及decision并清comment/reason/key；返回submitting时无效，不执行决策。',{scenarios:['approve_start','reject_start','return','return_while_submitting']});
F('travel',p,204,211,'审批意见','comment可空，maxlength4000，提交trim；不改原业务事实。',{normal:'合成审批意见',boundary:'0/4000/4001字符',special:'中文、换行、引号及HTML样式文本',save:true});
F('travel',p,212,224,'审批/覆核理由','reason可空时不发送；help说明非直接待办至少10字符，客户端未做长度校验，应由服务端真实拒绝非法覆核。',{normal:'合成覆核理由至少十字符',boundary:'0/9/10/2000/2001字符',special:'中文/空格/引号',save:true});
A('travel',p,97,137,'确认批准/驳回','按row.travelId+decision/comment/可选reason带稳定key；真实响应后提示批准/驳回且另显示行程状态，emit并刷新；失败保留错误，不能直接改列表status。',{api:['POST /v1/travel/requests/{id}/approve'],association:true,retry:true,permissions:['time.travel.approve','真实Workflow待办或符合覆核条件']});
cache('travel',p,100,109,'审批指纹重试','decision/comment/reason指纹相同复用；不同决定/意见换键，start新行清键；row.id不同的覆盖路径需核验。');
for(const [title,a,b,exp] of [['出差编号/员工/目的地',38,41,'服务端travelId/employmentId/destination，明确被审批subject'],['出差日期',195,197,'业务日期起止'],['事由',198,198,'文本回显'],['行程状态',199,199,'travelStatusLabel'],['审批状态',200,200,'applicationStatusLabel，独立于travel status']])D('travel',p,a,b,title,exp);
U('travel',p,161,192,'feedback','审批成功/失败/加载/空状态','actionMessage和actionError独立；队列error显示requestId/retry，empty不宣称审批完全部历史。',{scenarios:['success','server_failure','loading','empty_result','retry']});
// Reports.
p=travel+'components/TravelReportPanel.vue';full(p,['完整阅读241行，草稿与应用日期分离，仅query/reset加载；错误清统计快照；合计与首travelId下钻已核对。','DataTable row-key=month，而服务端行含departmentId，部门同月多行key/下钻需动态核验；无新增导出按钮。']);
F('travel',p,140,147,'统计开始日期','编辑searchDraft不自动请求；query才应用fromFilter；空查询提示开始与结束都需选择。',{required:true,normal:'2026-12-01',boundary:'同日/跨月/无效日期'});
F('travel',p,148,155,'统计结束日期','编辑草稿不自动请求；query/reset应用toFilter；逆序未本地检查，须HTTP验证。',{required:true,normal:'2026-12-31',boundary:'开始前/同日/后一天'});
Q('travel',p,78,111,'统计查询/重置/错误重试','查询前清rows,total,asOf,sourceHash；任一日期空则VALIDATION_FAILED且不请求；成功只接服务端快照；失败清旧合计。reset为空同规则。',{api:['GET /v1/travel/reports/summary'],reset:true});
cache('travel',p,30,35,'统计搜索草稿/应用态分离','searchDraft仅编辑，from/toRef只在applySearch变更；reset默认空值，不被输入事件隐式重新查询。',{scenarios:['draft_edit_no_http','query_applies','reset_clears']});
A('travel',p,113,116,'统计查看明细','无travelIds不下钻；有则emit第一travelId，父工作台route切requests并加载实际详情。多个ID范围完整性需动态核验。',{association:true,scenarios:['single_trip','multiple_trips','empty_trip_ids','permission']});
for(const [title,a,b,exp] of [['月份',200,200,'服务端month，非浏览器时区推算'],['部门',201,201,'departmentId或未分配'],['员工数',202,202,'服务端授权范围员工数'],['已批准次数',203,203,'服务端approvedTrips'],['待审批次数',204,204,'服务端pendingTrips'],['已批准天数',205,205,'approvedDays，非工时'],['待审批天数',206,206,'pendingDays，独立已批准'],['费用合计',207,209,'整数分formatMoney，不进入工资'],['快照截至与来源',159,161,'asOf与sourceHash前12位，不把客户端当前时刻代替快照'],['页内指标合计',49,55,'仅rows.reduce合计approved/pending trips/days与expense整数分']])D('travel',p,a,b,title,exp);
U('travel',p,163,179,'feedback','统计加载/错误/空','Loading/Error/Empty分开，retry复用已应用范围；无记录不能虚构0费用行。',{scenarios:['loading','failure','empty_result','retry']});
// Explicit nonfunctional wrappers and source documentation.
p=travel+'README.md';full(p,['完整阅读23行，文档描述six-tab/mine与当前管理five-tab不一致，仅记文档同步核验风险。']);U('travel',p,3,20,'documentation','唯一travel工作台范围说明','README不是实时验收证据；当前五Tab/旧FOLD页面清退及report能力需与registry/真实运行对照。',{scenarios:['documentation_runtime_consistency']});
p=travel+'index.ts';full(p,['完整阅读9行，仅导出独立TravelWorkspacePage和api；未调用旧timepay页面。']);U('travel',p,8,9,'export','travel公共导出','工作台与API导出独立模块，不引入第二页面/权限路径。',{scenarios:['module_resolution']});
p='frontend/src/modules/time/workspaces/index.ts';full(p,['完整阅读13行，4个time工作台懒加载，travel指向独立模块；这里只确认映射，不替代尚未全文读的各工作台行为。']);for(const [m,l] of [['attendance',9],['leave',10],['overtime',11],['travel',12]])U(m,p,l,l,'route','工作台懒加载映射',`${m}/index映射本模块WorkspacePage，registry/pageComponents应一致；不存在隐式SELF入口。`,{scenarios:['route_resolution','unauthorized_navigation']});
for(const [name,note] of [['CandidateDetailPage.vue','完整阅读9行，旧页面只包装recruiting CandidateDetailPage，无独立业务状态；待核对父路由参数传递。'],['CandidateListPage.vue','完整阅读9行，只包装CandidateWorkspacePage，旧key保留且没有额外权限决策。'],['RequisitionListPage.vue','完整阅读9行，只包装RequisitionWorkspacePage并defineOptions名称，不提供第二招聘业务实现。']]){p=talent+'pages/'+name;full(p,[note]);U('talent',p,1,9,'legacy_wrapper','旧'+name+'包装转接','无独立按钮/字段/API；由实际recruiting组件执行所有业务与服务端授权，不给重复业务分母。',{scenarios:['route_resolution','wrapper_param_parity'],route:name==='RequisitionListPage.vue'?'/recruitment/requests':name==='CandidateDetailPage.vue'?'/recruitment/candidates/:id':'/recruitment/candidates'});}
p=talent+'pages/index.ts';full(p,['完整阅读8行，6个registry key对应招聘包装、绩效两视图、培训工作台；未出现独立SELF页。']);U('talent',p,1,8,'route','Talent页面组件索引','全部6key须与registry/pageComponents一致；这里单一映射不重复计全部页面行为。',{scenarios:['route_resolution','detail_params','unauthorized_navigation']});
p=talent+'performance/pages/index.ts';full(p,['完整阅读7行，仅两个真实performance视图导出；CycleDetail注册为detail。']);U('performance',p,6,7,'export','绩效工作台与详情导出','两视图可达性需registry真实导航确认，不以导出存在当行为已测。',{scenarios:['workspace_resolution','detail_resolution']});
p=talent+'talentErrors.ts';full(p,['完整阅读98行，ApiError及raw envelope正常化、嵌套reason优先级、fieldErrors字符串过滤和未知错误fallback已核对。','nestedReason递归响应链未设深度；JSON服务端载荷通常无环，复杂自引用错误对象是否实际传入未证实。']);
D('talent',p,20,54,'嵌套稳定错误reason','优先direct.reason，再data.reason/data.details.reason、details.reason，最后response.data递归；缺失null，不用HTTP status冒充业务reason。',{scenarios:['direct','nested_data','nested_details','response_chain','missing_reason']});
D('talent',p,63,73,'共享ApiError字段回显','复制code/status/errorCopy/requestId/reason/fieldErrors，业务原因与请求编号保留，字段错误不丢失。',{scenarios:['api_error','permission_error','validation_error']});
D('talent',p,75,97,'原始envelope/未知错误回显','code缺失UNKNOWN；status只number；request_id/requestId别名；仅data.fields数组中的字符串进入fieldErrors，其他丢弃；Error以失败文案展示。',{scenarios:['raw_envelope','field_errors','unknown_error','missing_fields']});
R(travel+'components/TravelRequestDrawer.vue',133,174,'request稳定指纹漏form.employmentId但HTTP body包含它，props watch不因Picker变化清key。仅真实失败/模糊响应后同开drawer仍可改A→B、其余payload不变再正常提交构成误复用候选；success submitted导致关闭后不能推同实例A→B。','先核失败catch及busy恢复、drawer未close/reopen且key保留的真实路径，再仅改显式Picker A→B；对照两个body与key，依owner bodyhash合同检查409/replay/行数。backend bodyhash409是正确拒绝，不推错误subject写入或算法绕过；管理actor始终来自server session。');
R(travel+'components/TravelPoliciesPanel.vue',75,89,'getTravelPolicies固定page1,size20，UI未处理partial/page切换。','合成超过20政策版本；核对partial_reason提示、后续版本可见性以及实HTTP分页合同。');
R(travel+'components/TravelApprovalPanel.vue',63,78,'审批列表固定首100且未消费partial；不能据空/当前队列断言全部待办完成。','超过100授权待办，验证翻页/截断提示与处理后剩余待办可见性。');
R(travel+'components/TravelExpensesPanel.vue',106,124,'费用/行程两个查询固定首100且Promise.all全成全败，部分授权/截断时可能隐藏可用数据或行程选择。','仅费用read无travel.read、单接口失败、超过100批准行程/费用；核对空与权限文案、partial、可选择对象完整性。');
R(travel+'components/TravelRequestsPanel.vue',177,190,'列表有loadSequence，详情请求没有对应序号保护，快速切行详情可能显示晚到的旧响应。','两合成行程交替开详情并制造响应逆序；核对标题/正文/route.travel_id始终同一对象。');
R(travel+'components/TravelReportPanel.vue',190,219,'统计DataTable仅用month作row-key，行同时含departmentId；明细只取travelIds[0]。','同月多部门/多个travelIds统计行，核对行key稳定性和明细范围是否符合产品预期；不得直接报缺陷。');
R(travel+'README.md',3,17,'six-tab含mine说明与当前管理five-tab不一致，report capability文档为条件保留。','对照现registry、实际五Tab/权限以及FOLD清退，更新由父任务决定，本子任务不改文档。');
// Additional manually read sources are inserted before this marker.
p=travel+'components/TravelExpensesPanel.vue';full(p,['完整阅读313行，双APPROVED筛选、四字段、费用CLAIM_ONLY、稳定提交、父canSubmit门禁和全部样式已核对。','首100费用/行程且Promise.all全成全败，partial与能力拆分影响需动态核验。']);
Q('travel',p,106,124,'费用交接刷新/重试','并发GET费用与team行程，任一失败清两组数据/total；错误带code/requestId；成功只用服务端items。',{api:['GET /v1/travel/expenses','GET /v1/travel/requests'],scenarios:['normal','empty_result','failure','permission','partial_result']});
U('travel',p,74,78,'validation','可登记行程双批准状态','候选只含status=APPROVED且applicationStatus=APPROVED，批准申请但未生效状态不混入。',{scenarios:['both_approved','application_only_approved','travel_only_approved','cancelled_or_pending'],entity:'travel_request'});
F('travel',p,256,268,'费用关联行程','选择双APPROVED行程，value是String(travelId)；正安全整数，空提示拒绝；未获授权/非批准行程实际HTTP拒绝。',{required:true,normal:'合成已批准travelId',boundary:'0/负数/小数/安全整数上限以上',save:true});
F('travel',p,269,273,'费用类别','TRANSPORT/LODGING/MEALS/OTHER，默认TRANSPORT；不合法枚举由真实HTTP422。',{required:true,normal:'LODGING',special:'未知枚举',save:true});
F('travel',p,274,277,'费用金额整数分','非负安全整数字符串，允许0；空/小数/负号/科学记数拒绝；格式化预览不改变金额。',{required:true,normal:'5000',boundary:'0/1/安全整数上限/上限+1/小数/负号',save:true});
F('travel',p,278,280,'费用备注','可空，trim空则不发送，maxlength500；文本回显不执行HTML，登记不是票据付款命令。',{normal:'合成票据说明',boundary:'0/500/501字符',special:'中文/换行/引号/HTML样式文本',save:true});
A('travel',p,134,178,'登记费用','校验travelId与整数分，stableSubmissionKey；成功emit“仅登记，不触发付款”，清金额/备注/key、关闭、reload；失败保留输入。',{api:['POST /v1/travel/expenses'],retry:true,association:true,permissions:['time.travel.expense.manage','UI time.travel/update','已批准行程对象范围']});
cache('travel',p,146,152,'费用命令指纹','指纹含travel_id/amount_cents/category及非空trim note；相同重试复用，改变任一值换键，resetClaim成功清键。');
A('travel',p,247,249,'打开费用登记对话框','canSubmit才显示打开；不会因具有查看费用能力就拥有登记能力。',{scenarios:['open_authorized','permission']});
A('travel',p,282,286,'费用取消/底部提交','cancel仅关闭不写入；loading禁用取消/提交；底部与BusinessForm提交均通向同submit，应核验重复触发幂等。',{scenarios:['cancel','submit','double_trigger','close_while_submitting']});
P('travel',p,247,252,'费用登记授权提示','canSubmit=false仍可看费用但无登记入口并明确只读；真实HTTP必须独立拒绝。',{permissions:['time.travel.expense','time.travel.expense.manage','UI time.travel/update']});
for(const [name,a,b,exp] of [['费用编号',235,235,'服务端expense.id'],['关联出差编号',236,236,'服务端travelId，与显式subject的批准行程一致'],['费用类别',237,237,'已知类别中文/未知其他'],['金额及原始整数分',238,241,'按本行currency格式化并显示原amountCents，不使用别行币种回显已存费用'],['登记状态',242,242,'expenseStatusLabel独立登记状态'],['支付状态',243,243,'paymentStatusLabel，CLAIM_ONLY不能误示已付'],['备注',244,244,'note文本或—']])D('travel',p,a,b,name,exp);
D('travel',p,85,91,'金额预览与行程标签','金额预览币种取expenses[0]?.currency或CNY；行程标签含id/目的地/公司业务日期，预览币种与新行程币种需核验。');
U('travel',p,202,223,'feedback','费用成功/错误/加载/空','成功和错误分离；loading/error/empty各态，空不伪造费用；无可用行程另有表单提示。',{scenarios:['loading','failure','empty_result','success','no_approved_trip']});
R(p,85,88,'新费用预览币种取费用列表第一行而提交无币种字段；多币种历史费用可能产生预览与服务端币种差异。','用两个合法币种的合成历史费用及新行程，核对输入预览、真实登记响应币种和金额；不修改业务算法。');
p='frontend/src/modules/time/attendance/components/AttendanceDateTimePicker.vue';full(p,['完整阅读99行，Element Plus字符串date/time/month适配、disabled/null清空、input testId透传和样式；不做UTC瞬时转换。']);
for(const [type,a,b,exp,normal,boundary] of [['date',34,38,'YYYY-MM-DD业务日期，非UTC时间戳','2026-12-01','月底/闰日/跨年'],['time',68,77,'HH:mm字符串，不带日期/偏移，跨夜归属由业务方校验','22:00','00:00/23:59/跨夜'],['month',78,87,'YYYY-MM字符串，不以浏览器时区转换','2026-12','12月→1月']])F('attendance',p,a,b,type+'字符串控件',exp,{normal,boundary});
U('attendance',p,52,64,'event','清空与真实input标识同步','null更新为空字符串；mounted/updated将data-testid设到实际input，其余attrs透传。',{scenarios:['clear','mount','update','missing_test_id']});
P('attendance',p,68,87,'日期/时间控件disabled','disabled由父组件透传，date/time两支均不可编辑；不当作API授权边界。');
p='frontend/src/modules/time/attendance/components/AttendanceDevicePanel.vue';full(p,['完整阅读136行，仅DataTable设备投影/健康标签/空态，没有HTTP写接口，不伪造适配器数据。']);
for(const [name,a,b,exp] of [['设备编码',58,58,'code文本'],['设备名称',12,12,'真实name'],['适配器',13,13,'真实adapter'],['健康状态',19,27,'ONLINE/DEGRADED/OFFLINE/UNKNOWN中文，未知原值'],['最近心跳',64,64,'lastSeenAt原字符串或——，未调用businessDateTime格式化'],['启用标记',65,65,'active布尔是/否'],['设备总数',37,37,'当前props.devices.length，不推算未返回设备']])D('attendance',p,a,b,name,exp);
U('attendance',p,40,68,'feedback','设备空态与只读边界','无设备显式未配置，并说明默认Tab隐藏；只读没有配置/模拟健康动作，真实可达性由父workspace决定。',{scenarios:['empty','adapter_rows','hidden_when_unconfigured','no_write_interface']});
p='frontend/src/modules/time/overtime/components/BusinessTimePicker.vue';full(p,['完整阅读64行，HH:mm字符串update/change两事件、清空、disabled、nextTick实际input testId同步。']);
F('overtime',p,43,52,'HH:mm业务时间','字符串HH:mm无Date/UTC计算，父表单须决定公司业务日期及跨夜规则。',{normal:'22:00',boundary:'00:00/23:59'});
U('overtime',p,16,22,'event','时间更新与change','两事件分别emit；null均变空字符串，不能丢失父change校验路径。',{scenarios:['update','change','clear']});
U('overtime',p,27,39,'event','实际input testId同步','mounted/updated的nextTick写实际input；缺testId不写，不在overlay上伪造定位。',{scenarios:['mount','updated','missing_test_id']});
P('overtime',p,43,52,'时间控件disabled','disabled透传Element Plus，不替代管理命令权限。');
p='frontend/src/modules/time/overtime/components/OvertimeTimeoffPanel.vue';full(p,['完整阅读156行，TIMEOFF settlement只读投影、time.timeoff.read门禁、可用分钟/笔数/asOf及6列；没有虚构usage/expiry。']);
P('overtime',p,39,42,'调休查看权限','canRead=false提示time.timeoff.read；不展示余额与流水正文。',{permissions:['time.timeoff.read']});
for(const [name,a,b,exp] of [['可用调休',43,47,'来自timeoff.availableMinutes，缺响应默认0；formatMinutes不混工资'],['流水笔数',48,51,'settlementCount，缺默认0'],['截至业务日',52,55,'asOf原字符串或—'],['业务日期',73,75,'业务日期格式化或—'],['流水类型',76,76,'固定“获取”，仅TIMEOFF结算来源，无虚構消耗'],['分钟',77,77,'正号+formatMinutes(row.minutes)'],['原因',78,78,'reason文本'],['到期日',79,79,'明确服务端未返回，不伪造到期'],['记录时间',80,80,'recordedAt原字符串或—']])D('overtime',p,a,b,name,exp);
U('overtime',p,58,81,'feedback','调休空态与真实流水表','items为空明确暂无真实调休结算；以settlementId为key，页面无人工余额/工资折算编辑。',{scenarios:['empty','timeoff_settlement','payroll_settlement_excluded']});
R('docs/07-business-rules.md',297,363,'历史规则仍写legal entity/tenant/business SELF，当前AGENTS 11–13/19–20及ADR0034已明确单公司/管理入口；仅文档历史冲突，不能据此恢复SELF。','核对当前编译权限/公司TZ/管理actor-subject与文档版本；父任务记录文档同步，不改权限或业务算法。');

require('./child-time-recruiting.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-recruiting-pages.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-semantic-controls.cjs')({U,talent});
require('./child-time-performance.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-attendance.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-attendance-pages.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-attendance-components.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-leave.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-leave-components.cjs')({full,U,F,Q,A,P,D,R,cache,talent});
require('./child-time-overtime.cjs')({full,U,F,Q,A,P,D,R,cache});
require('./child-time-overtime-components.cjs')({full,U,F,Q,A,P,D,R,cache});
require('./child-time-training.cjs')({full,U,F,Q,A,P,D,R,cache});
require('./child-time-training-editors.cjs')({full,U,F,Q,A,P,D,R,cache});
require('./child-time-training-records.cjs')({full,U,F,Q,A,P,D,R,cache});
require('./child-time-travel-bindings.cjs')({U});
function caseFor(u,s){const title=u.functionality+' / '+s;const isField=u.kind==='field';const data=u.case_data??{};let steps=[];let exp=u.expected;const context=`打开${u.route??'对应模块'}，定位${u.component}的“${u.functionality}”`;
if(isField){let val=s==='empty'?'清空或只填空格':s==='boundary'?`依次使用边界：${data.boundary}`:s==='special_characters'?`输入${data.special}`:`输入${data.normal}`;steps=[context,'准备其余字段均合法的合成业务对象，避免其他校验干扰',val];if(s==='save'){steps.push('提交一次真实命令，记录响应和对象ID，再重新读取回显');exp=u.expected+'；保存响应与再次读取只对应本次显式subject/对象，无额外写入。';}else if(s==='echo'){steps.push(data.save?'合法保存后重新读取同一对象，核对存储值；新建重开按源码初始化规则，不假定保留上次草稿':'核对当前表单/筛选回显，切换上下文/重开按源码初始化规则，不假定该字段持久化');}else if(s==='empty'){steps.push('触发该字段对应查询或提交，核对本地校验与实际HTTP');exp=data.required?u.expected+'；必需字段空时应明确拒绝，不创建/推进业务对象，不能显示成功。':u.expected+'；空值按本单元已列的可选/默认规则处理，不伪造值。';}else if(s==='boundary'||s==='special_characters'){steps.push('触发对应校验/查询/保存；核对允许边界、拒绝边界和文本安全回显');}}
else if(['permission','real_http_denied','hidden_or_disabled'].includes(s)){steps=[context,'切换为具页面读权但缺本动作/对象能力的真实管理会话；不修改权限库','核对入口隐藏/禁用，再由父任务用真实HTTP验证同一请求及范围外合成对象'];exp='页面可见、UI动作、API能力、对象范围/字段天花板独立；无权操作实际HTTP应401/403或范围外404；没有业务写入，不以按钮隐藏算授权验收。 '+u.expected;}
else if(s==='failure'){steps=[context,'使用会触发422/409或网络失败的合成业务条件，保持真实HTTP且不依赖mock','执行一次操作；核对code/message/requestId、loading恢复、表单保留和错误retry'];exp='真实失败显示失败，不推进/伪造成功；保留恢复路径与审计线索。 '+u.expected;}
else if(s==='changed_picker_employee_same_parent'){steps=[context,'以合成员工A首次发真实请求，失败或模糊响应由catch处理；等待busy恢复，drawer仍打开且key保留','不close/open、不改变parent subject、日期/时分/reason/preference，仅EmployeePicker由员工A改B，再正常点击提交','记录两个实际body employment_id及Idempotency-Key；由父任务按owner bodyhash合同核真实409/replay/申请行数'];exp=u.expected+'；若backend以bodyhash409拒绝新body旧key，这是正确拒绝，不是错subject写入或算法绕过；客户端改subject后的可恢复路径仍需真实核验。';}
else if(s==='changed_subject'&&u.module==='travel'&&u.component==='TravelRequestDrawer.vue'){steps=[context,'request模式以合成员工A首次发真实请求；只有失败/模糊响应进入catch后busy恢复、drawer仍打开、原stable key保留才继续','不close/open、不改parent subject/mode/record/日期/目的地/事由/原因，仅显式EmployeePicker A→B，再正常提交','记录两个真实body employment_id与Idempotency-Key；父任务依owner bodyhash核409/replay/申请行数，不推success关闭后的同实例换员工'];exp=u.expected+'；backend bodyhash409是正确保护，不构成错误subject写入/算法绕过；客户端可恢复路径与新subject命令身份仍未验证。';}
else if(['same_payload_retry','changed_payload_new_key','changed_subject'].includes(s)){steps=[context,'准备合法显式subject及稳定payload；首次真实响应丢失或可重试失败，保持实际source允许的retry路径',s==='same_payload_retry'?'原payload原键重试；观察唯一对象和副作用':s==='changed_subject'?'仅改变受管subject，检查新键、新命令与实际响应对象':'仅改变一项业务payload，核对新键及新的服务端授权/校验','由父任务读取真实HTTP响应和下游业务投影；本盘点不执行DB写入'];exp=u.expected+'；相同命令幂等、不同payload不能静默重放旧对象；真实行为尚待核验。';}
else if(s==='association'||s==='child_event_association'){steps=[context,'准备本单元实际涉及的合法合成对象及所属关联记录','执行当前动作；对照返回对象ID、申请/Effect双状态（若适用）、子事件与关联重新读取'];exp=u.expected+(u.module==='travel'?'；关联subject一致，审批成功不等于生效，已批准行程关联由服务端处理，费用仅登记不进入工资。':'；本单元所属业务对象及其关联必须与显式或Owning-record employee subject一致，actor仅来自服务端会话；不以申请批准代替下游生效，不默认创建IAM账号。');}
else if(u.kind==='query'){steps=[context,s==='exact'?'只填写一个实际可用筛选，记录请求参数与匹配对象':s==='combination'?'组合两个及以上实际可用筛选，核对服务端AND范围':s==='reset'?'填写筛选并查询后点击重置，核对默认值/第1页/新HTTP':s==='pagination'?'查询后变更页码与pageSize，核对服务端请求和无重复/遗漏对象':s==='empty_result'?'使用保证无匹配合成对象的合法条件':s==='partial_result'?'准备超过接口首批pageSize的合成授权对象，检查partial及后续页':'执行真实查询并记录请求、响应、loading与快照信息','核对列表、total、错误/空/partial文案与公司时区日期'];}
else{steps=[context,'按场景 '+s+' 使用合成对象触发本单元实际入口或源事件','核对本单元预期、真实响应及关闭/刷新/失败恢复路径；记录证据，不依赖历史PASS'];}
return {local_id:priorCaseIds.get(caseKey({unit_local_id:u.local_id,scenario:s}))??newId(),unit_local_id:u.local_id,scenario:s,title,preconditions:u.preconditions,steps,expected:exp,status:'NOT_TESTED'};}
for(const u of units)for(const s of u.required_scenarios)cases.push(caseFor(u,s));for(const u of units)delete u.case_data;
const counts={files:files.length,full_source_read:files.filter(x=>x.reading_status==='FULL_SOURCE_READ').length,partial_source_read:files.filter(x=>x.reading_status==='PARTIAL_SOURCE_READ').length,full_read_pending:files.filter(x=>!['FULL_SOURCE_READ','PARTIAL_SOURCE_READ'].includes(x.reading_status)).length,units:units.length,cases:cases.length,risks:risks.length,units_by_module:{},cases_by_module:{},units_by_kind:{}};const byId=Object.fromEntries(units.map(x=>[x.local_id,x]));for(const u of units){counts.units_by_module[u.module]=(counts.units_by_module[u.module]??0)+1;counts.units_by_kind[u.kind]=(counts.units_by_kind[u.kind]??0)+1;}for(const c of cases){const m=byId[c.unit_local_id].module;counts.cases_by_module[m]=(counts.cases_by_module[m]??0)+1;}
const unread=files.filter(x=>x.reading_status!=='FULL_SOURCE_READ').map(x=>({path:x.path,reading_status:x.reading_status,read_line_ranges:x.read_line_ranges}));
const result={scope:{paths:['frontend/src/modules/time/**','frontend/src/modules/talent/**'],head:'190ee518fa6a6a109241bcc2c8033b7f05e0a0c4',runtime_deployment:'feeb236f',mode:'READ_ONLY_STATIC_MANUAL_INVENTORY',stage:unread.length?'人工语义阶段清单，未完成全量源码阅读；不具备全量验收资格':'全量源码阅读完成，所有动态验证仍未执行',ast_reference:'child-time-ast-reference.json（辅助候选，不计units/cases分母）',constraints:['禁止改业务源码/数据库/权限','未使用浏览器','未执行真实HTTP或DB','不采信历史PASS','仅写批准证据目录child-time*']},files,units,cases,risks,summary:{counts,possible_omissions:{full_source_read_remaining:unread,notes:['只统计人工已阅读全文并确认的独立业务行为；未读文件候选不混入最终分母。','字段/查询/按钮/事件/校验/缓存/权限须逐项核对；仍未FULL的实际文件见full_source_read_remaining。已FULL源码不自动代表全部真实directive映射或共享caller链完成。','旧包装无独立业务行为，只计转接/参数/路由，不把类型成员、内部ref、重复渲染容器计单元。']},dynamic_completion:{status:'NOT_TESTED',browser:'未使用且禁止',http:'未执行；需父任务实际请求核验',database:'未查询/未修改；需父任务授权的只读闭环核验',required:['全部cases真实正反例，不用fixture/mock/历史PASS替代','UTC存储→公司时区及DST/跨日/跨月边界','管理actor没有任职也能选择受管subject；未授权subject不得执行','Case申请状态与Effect/考勤关联生效状态分离','UI原子操作、page_access、menu_visible、capability/对象scope/字段天花板的真实HTTP差异','审批/取消/变更幂等与关联考勤、费用CLAIM_ONLY不入工资','招聘/绩效奖金/考勤/请假/加班源码已全文核对，动态闭环仍NOT_TESTED；其余源码完成程度只依据逐文件read metadata，不能凭快速路径推PASS']}}};
fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(counts,null,2));
