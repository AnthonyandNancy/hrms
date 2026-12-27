module.exports=function({U,talent}) {
  const base=talent+'recruiting/';let p;
  p=base+'components/CandidateOffersPanel.vue';
  U('recruiting',p,236,251,'form_coordination','接受Offer BusinessForm模型协调','acceptForm三字段分别已有独立ID；BusinessForm只有model/columns/loading，没有@submit监听；接受只能父dialog confirm或按钮submitAccept，键盘行为不得假定同handler。',{scenarios:['model_echo','no_implicit_submit','loading','keyboard_behavior'],source:[{path:p,start_line:39,end_line:43},{path:p,start_line:106,end_line:148},{path:base+'api.ts',start_line:983,end_line:1004}]});
  p=base+'components/CandidatePipeline.vue';
  U('recruiting',p,105,116,'form_coordination','看板targets BusinessForm模型协调','model=targets对象；el-select用model-value targetFor +update setTarget；没有Form submit，移动仅独立button emit。',{scenarios:['candidate_target_echo','no_form_submit','no_http_write'],source:[{path:p,start_line:13,end_line:61},{path:p,start_line:117,end_line:126},{path:base+'pages/CandidateWorkspacePage.vue',start_line:183,end_line:248}]});
  p=base+'pages/CandidateWorkspacePage.vue';
  U('recruiting',p,445,449,'form_coordination','移动原因BusinessForm模型协调','model新对象{moveReason}，字段ref直接绑定；无@submit监听，不能以Enter未实际执行冒充确认；confirm/取消各独立ID。',{scenarios:['model_echo','no_implicit_submit','keyboard_behavior'],source:[{path:p,start_line:76,end_line:80},{path:p,start_line:191,end_line:248},{path:base+'api.ts',start_line:613,end_line:636}]});
  p=base+'pages/RequisitionWorkspacePage.vue';
  U('recruiting',p,423,427,'form_coordination','关闭原因BusinessForm模型协调','model新对象{closeReason}，ref直接绑定；无@submit监听，确认由dialog/按钮；不当作第三条写入命令。',{route:'/recruitment/requests',scenarios:['model_echo','no_implicit_submit','keyboard_behavior'],source:[{path:p,start_line:60,end_line:63},{path:p,start_line:177,end_line:202},{path:base+'api.ts',start_line:557,end_line:564}]});
  p=base+'pages/CandidateDetailPage.vue';
  U('recruiting',p,254,254,'tab_coordination','候选详情动态Tab声明','v-for tabs按key/label/name声明；基本3+按5cap添加，独立tab内容/props已有8ID；不伪造动态实例为额外固定模板节点。',{route:'/recruitment/candidates/:id',scenarios:['authorized_tabs','hidden_tabs','name_key_parity','capability_change'],source:[{path:p,start_line:48,end_line:54},{path:p,start_line:87,end_line:104},{path:p,start_line:253,end_line:352}]});
  p=base+'components/RequisitionDetailTabs.vue';
  U('recruiting',p,140,140,'tab_coordination','需求详情动态Tab声明','6个tabs固定key/label/name，内容各已有独立tab ID；activeTab由open时合法route.query.tab初始化，其余overview；切页不直接写业务。',{route:'/recruitment/requests',scenarios:['six_tabs','name_key_parity','query_initialize','unknown_key'],source:[{path:p,start_line:34,end_line:50},{path:p,start_line:96,end_line:112},{path:p,start_line:139,end_line:218}]});
  p=base+'components/CandidateOffersPanel.vue';
  U('recruiting',p,230,230,'event','接受Offer model更新关闭事件','@update:model-value调用closeAccept，saving时保持open，否则清accepting；和confirm231是两独立事件，不混作接受。',{scenarios:['close','loading_close_guard','no_accept_write'],source:[{path:p,start_line:106,end_line:118},{path:base+'pages/CandidateDetailPage.vue',start_line:332,end_line:337}]});
  p=base+'components/CandidateImportDrawer.vue';
  U('recruiting',p,51,51,'event','ImportWizard completed事件','completed(job)只emit imported(job)再emit update:modelValue false；平台job成功不默认员工/IAM建档，父收到imported真实GET。',{scenarios:['completed_emits_imported_then_close','cancel_no_completed','failure_no_completed'],source:[{path:p,start_line:19,end_line:26},{path:base+'pages/CandidateWorkspacePage.vue',start_line:264,end_line:266},{path:base+'pages/CandidateWorkspacePage.vue',start_line:423,end_line:427}]});
};
