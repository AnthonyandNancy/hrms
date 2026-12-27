'use strict';
// Additional manually reviewed minimal actual bindings; existing fields retain their independent IDs.
module.exports=function(g) {
  const base='frontend/src/modules/time/travel/',api=base+'api.ts',page=base+'pages/TravelWorkspacePage.vue',requests=base+'components/TravelRequestsPanel.vue';let p=page;
  const rr=(path,a,b)=>({path,start_line:a,end_line:b});
  const contexts={
    [page]:{source:[rr(p,22,110)],permissions:['time.travel.read','UI页面/各Tab动作/cap/scope/fields分别核验']},
    [requests]:{source:[rr(page,143,152),rr(requests,124,313),rr(api,450,559)],permissions:['time.travel.read','request/update动作需time.travel.request与独立UI action；范围/字段独立']},
    [base+'components/TravelRequestDrawer.vue']:{source:[rr(requests,199,211),rr(requests,527,533),rr(api,485,530)],permissions:['time.travel.request','request显式employee；change用owning travel，不默认actor任职']},
    [base+'components/TravelPoliciesPanel.vue']:{source:[rr(page,153,153),rr(api,561,602)],permissions:['time.travel.policy.read','publish需独立time.travel.policy.manage与UI publish']},
    [base+'components/TravelApprovalPanel.vue']:{source:[rr(page,154,154),rr(api,450,475),rr(api,532,546)],permissions:['time.travel.approve','真实Workflow待办/覆核与UI approve独立；不前端直接改状态']},
    [base+'components/TravelReportPanel.vue']:{source:[rr(page,91,104),rr(page,155,155),rr(api,643,654)],permissions:['time.travel.read','统计/下钻各自scope与fields，actor可没有任职']},
    [base+'components/TravelExpensesPanel.vue']:{source:[rr(page,156,156),rr(api,604,641)],permissions:['time.travel.expense','登记需time.travel.expense.manage与UI update；仅登记不付款']},
  };
  function E(a,b,n,e,handler=[],endpoints=[]) {
    const c=contexts[p];g.U('travel',p,a,b,'event',n,e+'；真实HTTP/DB/browser未执行，shared UI/session/company-clock/compiled基础链父任务HUMAN。',{source:[...c.source,...handler.map(([x,y])=>rr(p,x,y))],permissions:c.permissions,api:endpoints,scenarios:['normal','empty_or_failure','permission_or_busy_boundary'],preconditions:['已认证管理actor，未更改角色/权限/业务源码；只使用合成且显式/owning-record的受管subject','当前独立TravelWorkspace只挂载mode=requests；不为legacy mine恢复或新增业务SELF','仅沿当前实际model/event入口核验，共享基础链与真实集成由父任务HUMAN核验']});
  }
  E(124,124,'旅行工作台清除详情click','@click clearDetailTravelId，仅删query.travel_id并清detail ID，无业务命令',[[98,104]]);
  E(136,141,'旅行WorkspaceTabs update事件','@update:model-value→selectTab；availableTabs guard，清message、replace保留正travel_id；不是v-model指令',[[74,85]]);
  E(143,152,'旅行台账success父事件','@success onSuccess只显示child原文；当前child真正submitted/取消后emit，不推已批准/已生效',[[87,89]]);
  E(143,152,'旅行台账detail-closed父事件','@detail-closed clearDetailTravelId；child closeDetail发出，删除URL detail，不取消行程',[[98,104]]);
  E(153,153,'旅行政策success父事件','@success onSuccess；政策child发布真实response后emit，仅回显发布信息',[[87,89]]);
  E(154,154,'旅行审批success父事件','@success onSuccess；child真实决策后emit，不能以文案代替Workflow/Effect核验',[[87,89]]);
  E(155,155,'旅行统计success父监听','实际@success onSuccess但Report只声明success、当前未emit success；不编造触发caller/成功记录，HUMAN',[[87,89]]);
  E(155,155,'旅行统计open-travel父事件','@open-travel openTravelFromReport；canRead及positive ID guard，转requests并写travel_id，真实详情另GET',[[91,96]]);
  E(156,156,'旅行费用success父事件','@success onSuccess；child登记真实response后emit，仅CLAIM_ONLY登记不推付款',[[87,89]]);
  p=requests;
  E(325,327,'旅行台账刷新click','@click load，UI loading disabled；requests→team五筛选/服务器分页，loadSequence隔离逆序响应',[[124,170]],['GET /v1/travel/requests']);
  E(328,335,'旅行台账登记入口click','@click openRequestDrawer，canRequest guard；subject默认显式employmentFilter，可后选Picker，不默认actor，不POST',[[199,204]]);
  E(339,347,'旅行台账SearchPanel query事件','@query onFiltersApplied→applyFilters；:model-value不是v-model，拒to<from，page1重新GET',[[268,281]],['GET /v1/travel/requests']);
  E(339,347,'旅行台账SearchPanel reset事件','独立@reset onFiltersReset，清五草稿、page1、load；不与query共用unit',[[283,290]],['GET /v1/travel/requests']);
  E(377,385,'旅行台账ErrorState retry','@retry load，实际code/message/requestId，不demo恢复；loadSequence保当前列表上下文',[[112,170]],['GET /v1/travel/requests']);
  E(393,406,'旅行台账DataTable page事件','@update:page changePage→当前页+真实GET；source无safe正页码复查，shared Table约束HUMAN',[[292,295]],['GET /v1/travel/requests']);
  E(393,406,'旅行台账DataTable page-size事件','独立@update:page-size changePageSize→pageSize+page1+GET，不仅local切片',[[297,301]],['GET /v1/travel/requests']);
  E(433,441,'旅行台账详情click','@click openDetail current row.travelId→真实详情GET；详情无独立response fence需核逆序，不误称list无fence',[[173,191]],['GET /v1/travel/requests/{id}']);
  E(442,451,'旅行台账变更入口click','@click startChange，canChange且PENDING_APPROVAL/APPROVED；锁owning travel subject、开drawer，未POST',[[206,211]]);
  E(452,461,'旅行台账取消入口click','@click startCancel，canCancel且非终态；owning target、清原因/错误/该行key，未取消',[[213,219]]);
  E(468,474,'旅行详情FormDrawer update事件','只有:model-value；@update:model-value false→closeDetail清detail、emit detail-closed，无业务取消',[[193,197]]);
  E(499,499,'旅行详情关闭click','独立@click closeDetail，关详情/清记录/发父事件，不提交业务命令',[[193,197]]);
  E(503,510,'旅行取消FormDialog update事件','只有:model-value；@update:model-value false→stopCancel，cancelling时不关；不与confirm共享unit',[[221,225]]);
  E(503,510,'旅行取消FormDialog confirm事件','独立@confirm target非null→submitCancel，原因trim3、owning travel ID+稳定key；success清target/emit/reGET',[[227,257]],['POST /v1/travel/requests/{id}/cancel']);
  E(514,514,'旅行取消BusinessForm submit事件','实际@submit target非null→submitCancel，与Dialog confirm独立；不能把相同handler当同binding',[[227,257]],['POST /v1/travel/requests/{id}/cancel']);
  E(527,533,'旅行子drawer changeOpen model','实际v-model changeOpen，和submitted独立；控制overlay，不发送取消/创建命令',[[73,79],[259,266]]);
  E(527,533,'旅行子drawer submitted父事件','@submitted onSubmitted区分changeId、emit仅提交审批、关drawer/清target/真实load；失败不emit success',[[259,266]],['GET /v1/travel/requests']);
  p=base+'components/TravelRequestDrawer.vue';
  E(187,193,'旅行申请FormDrawer update事件','只有:model-value props.modelValue；@update:model-value直接emit原值，不经close busyguard；共享Overlay行为HUMAN',[[19,30]]);
  E(187,193,'旅行申请FormDrawer confirm事件','独立@confirm submit，validate通过后POSTrequest/change；相同submit多入口是否双触发待真实核验',[[84,119],[129,183]],['POST /v1/travel/requests','POST /v1/travel/requests/{id}/change']);
  E(199,199,'旅行申请BusinessForm submit事件','实际@submit submit，与Drawer confirm/底部click独立；失败保持打开/错误/稳定key',[[129,183]],['POST /v1/travel/requests','POST /v1/travel/requests/{id}/change']);
  E(275,275,'旅行申请取消click','@click close，submitting guard；只emit update:modelValue false，不写业务',[[79,82]]);
  E(276,284,'旅行申请保存click','独立@click submit；request显式form.employmentId，change owning travel；success emit submitted并关闭，不推同开drawer换员工',[[129,183]],['POST /v1/travel/requests','POST /v1/travel/requests/{id}/change']);
  p=base+'components/TravelPoliciesPanel.vue';
  E(175,175,'旅行政策刷新click','@click load，真实首20政策投影，不自造限额/版本',[[75,89]],['GET /v1/travel/policies']);
  E(176,178,'旅行政策发布入口click','@click createPolicy，props.canPublish guard；reset所有字段/key，开drawer而非POST',[[91,105]]);
  E(185,193,'旅行政策ErrorState retry','@retry load，error code/requestId和真实结果；partial/后续页仍需核验',[[63,89]],['GET /v1/travel/policies']);
  E(223,229,'旅行政策FormDrawer formOpen model','实际v-model formOpen，仅overlay模型；confirm是独立event，不能以model断言发布',[[29,48],[101,110]]);
  E(223,229,'旅行政策FormDrawer confirm事件','独立@confirm submit，cityTier trim uppercase、整数分和YYYY-MM-DD校验；真实版本先后由server',[[112,157]],['POST /v1/travel/policies']);
  E(230,235,'旅行政策BusinessForm submit事件','实际@submit submit，与Drawer confirm/按钮独立；相同payload fingerprint失败重试保key',[[112,157]],['POST /v1/travel/policies']);
  E(257,257,'旅行政策取消click','@click closeForm，submitting guard；不发布/删除历史版本',[[107,110]]);
  E(258,266,'旅行政策保存click','独立@click submit，UI busy禁用但handler无内部cap/busy复查；真实HTTP管理cap/版本约束需父核',[[112,157]],['POST /v1/travel/policies']);
  p=base+'components/TravelApprovalPanel.vue';
  E(155,157,'旅行审批刷新click','@click load，view=my_approvals/page1/100，实际Workflow管理待办而非SELF业务授权',[[63,78]],['GET /v1/travel/requests']);
  E(167,175,'旅行审批ErrorState retry','@retry load，错误code/requestId，失败清rows/total，不伪造待办',[[51,78]],['GET /v1/travel/requests']);
  g.U('travel',p,203,224,'control','旅行审批BusinessForm声明控件','只有:model comment/reason与columns，没有actual model/event；真正两个input model和按钮click另有独立单位。仅control，不自动推键盘提交或HTTP。',{source:[...contexts[p].source,rr(p,80,95)],permissions:contexts[p].permissions,scenarios:['normal','empty','caller_boundary']});
  E(226,226,'旅行审批返回click','@click stopDecision，submitting guard；清decidingId/comment/reason，未写审批决定',[[90,95]]);
  E(227,236,'旅行审批确认click','@click submitDecision(current row)，decision/comment/trim reason fingerprint；POST owning travel，实际成功emit/reGET',[[97,137]],['POST /v1/travel/requests/{id}/approve']);
  E(240,247,'旅行审批批准入口click','@click startDecision current row APPROVE，清意见/原因/error/key，仅选owning row不直接审批',[[80,88]]);
  E(248,255,'旅行审批驳回入口click','独立@click startDecision current row REJECT，清表单/key，仅开确认，不前端改状态',[[80,88]]);
  p=base+'components/TravelReportPanel.vue';
  E(131,139,'旅行统计SearchPanel query事件','@query applySearch；明确draft与applied分离，两日期缺失时先清旧快照且不GET；实际HTTPserver聚合',[[69,111]],['GET /v1/travel/reports/summary']);
  E(131,139,'旅行统计SearchPanel reset事件','独立@reset applySearch，相同handler不是相同binding；默认空日期提示validation，不伪造统计',[[69,111]],['GET /v1/travel/reports/summary']);
  E(166,174,'旅行统计ErrorState retry','@retry load，使用applied范围而非未查询draft；保code/requestId与source快照语义，未声明response fence',[[57,102]],['GET /v1/travel/reports/summary']);
  E(211,218,'旅行统计查看明细click','@click openDetail，只取真实row.travelIds[0]并emit open-travel；空ids不发，不展示全部细单',[[113,116]]);
  p=base+'components/TravelExpensesPanel.vue';
  E(196,198,'旅行费用刷新click','@click load，费用与team首100行程Promise.all，失败清两表，不自行产生已批准记录',[[106,124]],['GET /v1/travel/expenses','GET /v1/travel/requests']);
  E(208,216,'旅行费用ErrorState retry','@retry load，真实code/requestId；partial/后续页及关联完整性待核',[[94,124]],['GET /v1/travel/expenses','GET /v1/travel/requests']);
  E(248,248,'旅行费用登记入口click','@click formOpen=true，props.canSubmit外层门禁；仅开overlay，不POST；未resetClaim',[[247,252]]);
  E(254,254,'旅行费用FormDialog formOpen model','实际v-model formOpen，仅开关；没有actual confirm event；真实提交仅BusinessForm/底部按钮',[[26,52],[127,132]]);
  E(255,255,'旅行费用BusinessForm submit事件','实际@submit submit；双批准行程selected ID/非负整数分校验、stablepayload；成功仅CLAIM_ONLY不付款',[[134,178]],['POST /v1/travel/expenses']);
  E(283,283,'旅行费用footer取消click','@click cancel为共享FormDialog slot callback，没有本地close method；foundation caller链HUMAN，不凭callback宣称cancel清key',[[282,286]]);
  E(284,286,'旅行费用footer提交click','独立@click submit；实际成功emit、resetClaim/关form/reGET，failure保错误；相同model/event各自unit',[[134,178]],['POST /v1/travel/expenses']);
};
