'use strict';
// All four sources were read; zero actual candidates does not mean the route/compiled foundation is verified.
module.exports=function({rootSlots}) {
  const source_paths=['frontend/src/modules/talent/pages/CandidateDetailPage.vue','frontend/src/modules/talent/pages/CandidateListPage.vue','frontend/src/modules/talent/pages/RequisitionListPage.vue','frontend/src/modules/talent/pages/index.ts'];
  const actual=rootSlots.filter(s=>source_paths.includes(s.source_path));
  if(actual.length)throw Error('Small talent has unexpected real directives requiring manual review '+JSON.stringify(actual.map(s=>[s.source_path,s.line,s.column,s.tag])));
  return {source_paths,actual_nodes:0,reviewed_bindings:0,reviewed_controls:0,missing_actual_nodes:0,status:'NOT_TESTED',caller_chain_status:'HUMAN',reason:'三个9行wrapper只有re-export组件、无实际model/event/控件候选；8行index只是懒加载表。已有独立wrapper/route units与子页面caller refs，不制造重复UI单元。compiled registry/外部导航仍父任务HUMAN。'};
};
