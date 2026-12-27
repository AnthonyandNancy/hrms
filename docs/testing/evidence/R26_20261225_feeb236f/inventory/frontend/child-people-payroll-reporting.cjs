// Explicit descriptors after complete handwritten reads; never an AST/full-read promotion.
module.exports = function appendReporting(h) {
  const {mark,unit,readUnit,field,query,action,interaction,risk,full,linesOf,anchor,at,semanticRef,id,units,cases} = h;
  const ap='reporting/api.ts', na='reporting/components/noticeApi.ts';
  const co='reporting/components/NoticeComposer.vue', ex='reporting/components/ExportPanel.vue';
  const mc='reporting/components/MetricCard.vue', ca='reporting/components/ReportCatalog.vue', rr='reporting/components/ReportRunner.vue';
  const ds='reporting/components/DashboardSections.vue', dp='reporting/pages/DashboardPage.vue', rp='reporting/pages/ReportsPage.vue';
  const nd='reporting/components/NoticeDetailDrawer.vue', np='reporting/pages/NoticesPage.vue';
  for(const [f,k,n] of [
    [ap,'API_ADAPTER','1249行含全部types/labelmaps/comments/helpers/legacy notice/subscription；实际当前notices页面使用components/noticeApi，不把旧API函数等同实时入口。'],
    [na,'API_ADAPTER','751行含全部owner notice draft/revision/approval/schedule/receipts/template/lookup合同；IAM接收人和employee记录独立。'],
    [co,'BUSINESS_FORM','606行含7实际字段/校验/4命令/零业务写preview/dirty抽屉/全部styles。'],
    [ex,'BUSINESS_COMPONENT','390行含2实际字段/create/history/poll/download以及authority/context序列保护、全部styles。'],
    [mc,'READ_COMPONENT','154行指标可用性/金额/日期/范围/ARIA/独立下钻按钮及全部styles；整卡非按钮。'],
    [ca,'READ_COMPONENT','152行server definition分组/选中aria-current/唯一vfor选择按钮及全部styles。'],
    [rr,'QUERY_COMPONENT','162行date与三实际动态filter控件/显式query/reset/fullpayloademit及全部styles。'],
    [ds,'READ_COMPONENT','369行六section/servercount/CSS bars/contracts/tasks/notices/payroll/source gating及全部styles；无ECharts。'],
    [dp,'WORKSPACE_PAGE','402行主snapshot/asof/query/reset/metric route/drill/error/sections/dynamic table及全部styles。'],
    [rp,'WORKSPACE_PAGE','432行独立cap/UIread/catalog/runner/result/export/subscription/URL watches及全部styles。'],
    [nd,'DETAIL_COMPONENT','1139行全部types/read/template函数/action emits、5tabs/14owner action gates/receipt export table及全部styles；父page执行意图命令。'],
    [np,'WORKSPACE_PAGE','1311行全部types/查询/列表/selection-generation/detail/assignedCase/revision/owner命令/4确认框/全部styles。'],
    ['reporting/pages/index.ts','LAZY_PAGE_EXPORT','12行真实dashboard/index、reports/index、notices/index lazy映射；无另造WorkspacePage。'],
  ])mark(f,k,n);
  // A descriptor names one reviewed function. Bounds are mechanical only, not a semantic claim about other declarations.
  function fref(f,needle){
    const a=linesOf(full(f)), start=anchor(f,needle);
    let end=a.length;
    for(let i=start;i<a.length;i++)if(/^(?:export )?(?:async )?function /.test(a[i])||a[i].trim()==='</script>'){end=i;break;}
    return {path:full(f),start_line:start,end_line:Math.max(start,end)};
  }
  function fn(f,r,needle,name,rule,extra={}){const s=fref(f,needle);return {file:f,route:r,start:s.start_line,end:s.end_line,name,rule,...extra};}
  function bind(f,r,needle,handler,name,rule,extra={}){return at(f,r,needle,name,rule,{...extra,extraSource:[fref(f,handler),...(extra.extraSource||[])]});}
  const noticeRoles=['HR_ADMIN','具备已发布notices页面及精确UI/API/范围/field ceiling的自定义管理角色'];
  const no={roles:noticeRoles};
  for(const [needle,name,rule] of [
    ['function isRecord(','report record边界','对象且非null/非array才合法；不得从primitive造投影。'],
    ['function text(','report文本回退','只接受string，空或异常值按各调用明确fallback，技术literal不作为实际业务名称。'],
    ['function nullableText(','report可选文本','缺失/异常为空，不虚构姓名、时间或下载地址。'],
    ['function numberValue(','report有限数转换','number有限或非空string经Number且finite；小数/科学记数可接受，不等同安全整数金额。'],
    ['function integer(','report整数回退','转换结果safeinteger才保留，否则显式fallback默认0；缺失计数与真实0需要动态分辨。'],
    ['function nullableInteger(','report可空整数','invalid→null不默认0，用于ID和可选投影。'],
    ['function stringList(','report字符串集合','只server array且有效string，不把object String为PII；异常空集合。'],
    ['function numberList(','report整数集合','通过整数投影；ID范围/正数约束由各owner再次验证。'],
    ['function idempotencyKey(','report新意图key生成','默认每次调用fresh UUID/回退；相同intent的timeout重试不能由静态存在key推定幂等通过。'],
    ['export function reportDomainLabel(','报表业务域label','已知业务域中文，未知稳定fallback；分组不是授权或数据来源。'],
    ['export function reportCellText(','报表单元格格式','null/空显示dash，布尔和状态中文，金额key整数分格式；金额string经Number需safeint/currency负向验证。'],
    ['export function metricLabel(','指标label','已知7指标中文，serverlabel优先/未知fallback不造指标。'],
    ['export function metricUnitText(','指标unit','unitLabel/knownunit按源码；不可用不显示数量单位。'],
    ['export function formatMetricValue(','指标数值文本','finite值按Intl呈现；大数/小数保留owner值，不在UI计算新指标。'],
    ['export function formatMetric(','指标金额与可用性','status AVAILABLE才显示值；CENTS使用integer-minor formatter，RATIO按原数展示，不擅自乘100。'],
    ['export function freshnessLabel(','快照freshness中文','LIVE/partial等owner状态文本；缺失投影的LIVE回退不作为真实新鲜度证据。'],
    ['export function fieldLabel(','报表字段中文','knownkeys/fallbackserverlabels；P3未知字段不凭label获得可导出资格。'],
    ['export function filterLabel(','报表筛选中文','owner filterkey/label映射，不发明筛选字段。'],
    ['export function statusText(','报表状态中文','已知状态中文，未配置状态如实fallback，不把失败改成功。'],
    ['export function exportStatusText(','导出job状态中文','server queued/running/completed/failed/expired真实状态，未知不假完成。'],
    ['export function metricAvailabilityLabel(','指标availability中文','AVAILABLE/FORBIDDEN/unavailable状态分开，不用0替代不可用。'],
    ['export function metricReasonText(','指标不可用原因','owner reason与status稳定中文，仅解释原因，不反推隐藏值。'],
    ['export function exportDenialCopy(','导出拒绝machine reason中文','fieldhidden/required、rowcap/notready/expired/downloadlimit、403/422/service分别中文；不把机器reason直出。'],
    ['function normaliseMetricDrilldown(','指标导航投影','route仅以/开头，query只string；//或未知route需允许列表负向；不得由serverurl补授权。'],
    ['function normaliseMetric(','指标server投影','code与有限value必需，invalid/缺value整个metric丢弃；status/reason/format/source/asof只owner投影。'],
    ['function normaliseDepartmentRows(','部门计数投影','只有效label/count serverrows；异常数量可能0回退，partial不能据此全公司求和。'],
    ['function normaliseWorkforceRows(','员工结构投影','key/label/count serverrows，UI不能按actor关联补员工记录。'],
    ['function normaliseRecruitmentRows(','招聘阶段投影','stage/label/count serverrows，不从已加载候选人推估总量。'],
    ['function normalisePendingApprovals(','待办案例投影','owner caseid/title/caseNo/age/status，未提供字段不可猜处理人或完成。'],
    ['function normaliseContractAlerts(','合同到期投影','employee/name/no/org/date/days serverfields，asof/range必须与snapshot同源。'],
    ['function normaliseNotices(','dashboard公告投影','作者IAM名称/公告计数仅owner投影，notices非employees portal。'],
    ['function normaliseDrilldownColumn(','指标明细列','serverkey/label/width等合法字段才保留；不额外加隐藏列。'],
    ['function normaliseDrilldownRow(','指标明细行','只scalar/null合法值，异常复杂值不给rawPII。'],
    ['function normaliseField(','导出字段定义','serverfield/key/profile；缺exportable的非P3默认true，owner字段上限必须另验证。'],
    ['function normaliseFilter(','报表筛选定义','serverkind/options/default，异常拒绝/空选项，不创造本地definition。'],
    ['function normaliseDefinition(','报表definition投影','code/name/domain/source/fields/filters真实server；asOfSupported缺省true，profile默认P1；不得补不存在报表。'],
    ['function normaliseProjection(','报表分页/partial投影','page/size/total/asof/source metadata缺失fallback；真实partial标记不由client total估计。'],
    ['function normaliseReportColumn(','报表结果列','只servercolumn keys/labels，不改变money来源或敏感档位。'],
    ['function normaliseReportRow(','报表结果行','server scalar/nullrows，复杂值规范化/丢弃，不显示rawobjects。'],
    ['function normaliseReportResult(','报表结果strict边界','非record或未给rows/items抛契约错误而非0行；total真实/回退actual、partial/source/asof/generated分别。'],
    ['function normaliseExportJob(','导出job投影','status/id/count/url/token/filename/fields/watermark由owner；非record回退空id/status/0需明确异常验证。'],
    ['function normaliseNotice(','legacy公告simple投影','无revision/approval/current richer合同；当前pages未调用，不能当作实时owner功能或SELF授权。'],
  ])readUnit(fn(ap,needle.includes('Metric')||needle.includes('Dashboard')||needle.includes('Department')||needle.includes('Workforce')||needle.includes('Pending')||needle.includes('ContractAlerts')||needle.includes('normaliseNotices')||needle.includes('Recruitment')?'dashboard':'reports',needle,name,rule));
  for(const [needle,name,api,perm,rule] of [
    ['export async function getDashboard(','dashboard主快照读取','GET /v1/reporting/dashboard','reporting.dashboard.read','as_of显式；nonrecord→empty arrays且freshnessLIVE，servermetrics/sections/freshness/source；必须异常notfake0。'],
    ['export async function getMetricDrilldown(','指标owner下钻读取','GET /v1/reporting/dashboard/metrics/{metric}','reporting.dashboard.read','metric code encode与as_of；nonrecord UNCONFIGUREDemptytotal0；真实owner再次scope/field授权。'],
    ['export async function listReportDefinitions(','报表目录first100读取','GET /v1/reporting/definitions','reporting.report.read','page1/100；invaliditem strictthrow，nonemptyinvalidcode throw；partial保留无pager，非全部目录声明。'],
    ['export async function listExportHistory(','导出历史first50读取','GET /v1/reporting/exports','reporting.export.read','page1/50元数据，nonrecord empty/defaultcounts；没有pagination参数/UI，不伪称完整历史。'],
    ['export async function downloadExportUrl(','导出文件owner bytes读取','GET /v1/reporting/exports/{id}/download','reporting.export','resourceGetBlob实际使用server-returned callerurl，没有local路径限制；此API列记owner fallback注册路径，url来源另需合同验证；token/owner/downloadlimit/fieldscope必须server重验。'],
    ['export async function getSubscriptionExecution(','订阅执行深链metadata','GET /v1/reporting/subscription-executions/{executionId}','reporting.report.read','strict record否则502；不返回历史rows，filters String转换/IDs整数fallback，status/delivery/schedule真实独立。'],
    ['export async function listNotices(','legacy reporting公告列表函数','GET /v1/engagement/notices','engagement.notice.read','当前NoticesPage不用此函数；all/unread/acknowledged/managed，serverpartial/total，不恢复SELF业务入口。'],
    ['export async function getNotice(','legacy reporting公告详情函数','GET /v1/engagement/notices/{id}','engagement.notice.read','合法positiveid notice，否则throw；当前drawer用noticeApi更丰富合同。'],
    ['export async function listOrgUnits(','legacy reporting组织lookup','GET /v1/org-units/tree','org.unit.read','as_of显式，flatpositiveids/namefallback历史技术id；当前NoticePage用noticeApi对应lookup。'],
  ])readUnit(fn(ap,name.startsWith('dashboard')||name.startsWith('指标')?'dashboard':name.includes('公告')||name.includes('组织lookup')?'notices':'reports',needle,name,rule,{api,permissions:[perm]}));
  for(const [needle,name,api,perm,rule] of [
    ['export async function runReport(','报表执行owner POST','POST /v1/reporting/run','reporting.report.read','definition_code/filters/as_of完整payload；无idempotencykey，不分页；结果strictrows，非成功不显示0。'],
    ['export async function createExport(','报表导出job创建','POST /v1/reporting/exports','reporting.export','definition_code/purpose/fields/asOf/filters与freshkey；ownerrowcap/fields/revalidate；真实job非client生成。'],
    ['export async function acknowledgeNotice(','legacy reporting确认公告函数','POST /v1/engagement/notices/{id}/acknowledge','engagement.notice.read','空body/freshkey；当前page不用，ownerreceipt IAM而非员工业务SELF。'],
    ['export async function archiveNotice(','legacy reporting归档公告函数','POST /v1/engagement/notices/{id}/archive','engagement.notice.manage','reason显式/freshkey；当前page用noticeApi，归档独立保留历史。'],
    ['export async function restoreNotice(','legacy reporting恢复公告函数','POST /v1/engagement/notices/{id}/restore','engagement.notice.manage','reason显式/freshkey；不删除历史，未推出实时入口。'],
    ['export async function publishNotice(','legacy reporting直接create函数','POST /v1/engagement/notices','engagement.notice.manage','函数name publish但只POSTdraftpayload；当前composer不用，不把create误当独立publish-approved。'],
  ])action(fn(ap,name.includes('公告')?'notices':'reports',needle,name,rule,{api,permissions:[perm],replay:'timeout重试、同intent freshkey与owner重复控制独立验证；只静态key存在不算通过。'}));
  for(const [needle,name,rule] of [
    ['export function noticeApplicationStatusText(','公告申请状态中文','applicationStatus与effectStatus独立，known7中文，不简化为单一成功。'],
    ['export function noticeEffectStatusText(','公告生效状态中文','known7中文独立于storedStatus，APPROVED不等于published。'],
    ['function normaliseNotice(','公告immutable revision投影','positiveid，logical/revision/current/history/allowedread/approval/template/trashed独立；isCurrent缺false、camel时间与count0需契约负向。'],
    ['export function noticeStatusText(','公告生命周期中文','known7 status/unknown稳定fallback，no fake已完成。'],
    ['export function audienceText(','公告受众中文','ALL/ORG/ROLE与serveraudienceLabel，unknown不泄漏raw角色目录。'],
    ['function draftPayload(','公告draft命令字段','title/body/audience/label/requiresAck；ORG orgids、ROLE codes；publishAt null明确清，expires/template仅非空。'],
    ['async function approvalWith(','公告workflow命令封装','freshkey；先normalize顶层notice成功再nestednotice；caseid/decision projection，nested-only shape需合同验证。'],
    ['function normaliseNoticePublicationIntent(','公告显式排期intent投影','positiveintentid，owner notice/revision/planned/authvalid/cancel facts；invalid throw，不猜排期已发布。'],
    ['function normaliseReadReceipt(','公告IAM阅读回执投影','positiveuserId，optionalemployeeNo/name/time；员工无IAM不造receipt。'],
    ['function normaliseNoticeTemplate(','公告模板append版本投影','positiveid/code/name/body/variables/status/version，invalid丢弃、version0回退不是假published。'],
  ])readUnit(fn(na,'notices',needle,name,rule,no));
  for(const [needle,name,api,perm,rule] of [
    ['export async function listNotices(','公告列表owner读取','GET /v1/engagement/notices','engagement.notice.read','filter5/status7/q trim/page1/20；真实total/page/partial，异常record/items空不能当成功无数据。'],
    ['export async function listRevisions(','公告immutable版本历史读取','GET /v1/engagement/notices/{id}/revisions','engagement.notice.read','explicitnoticeowner；current与revisionNo/允许history由server，不覆盖旧body/receipts。'],
    ['export async function getNotice(','公告详情owner读取','GET /v1/engagement/notices/{id}','engagement.notice.read','positiveid和normalizednotice必须合法；404不泄露record存在，cap+audience范围server独立。'],
    ['export async function getNoticeReads(','公告阅读记录first20','GET /v1/engagement/notices/{id}/reads','engagement.notice.read','page/size1/20，IAM userreceipt与员工link分开；真实total/asof/read/unreadcount；异常count0边界。'],
    ['export async function exportNoticeReads(','公告阅读明细字段白名单导出投影','GET /v1/engagement/notices/{id}/reads/export','engagement.notice.export','fields comma，真实whitelistrows仅scalar/null，rowcountserver或actual；本函数非blob，drawer显示table不自动文件。'],
    ['export async function listNoticeTemplates(','公告模板版本catalog读取','GET /v1/engagement/notice-templates','engagement.notice.manage（根owner能力精确复核）','validtemplates按版本，不rewriteold；读取能力与模板create action独立。'],
    ['export async function listOrgUnits(','公告组织受众lookup','GET /v1/org-units/tree','org.unit.read','company businessasof显式，flatpositiveIDs；无法读目录不虚构organ/name；canManage不授orgcap。'],
  ])readUnit(fn(na,'notices',needle,name,rule,{...no,api,permissions:[perm]}));
  for(const [needle,name,api,perm,rule] of [
    ['export async function createDraft(','公告新建草稿','POST /v1/engagement/notices','engagement.notice.manage','draftPayload/freshkey，只draft不发布/不通知，不创建IAM。'],
    ['export async function updateDraft(','公告更新当前草稿','PATCH /v1/engagement/notices/{id}','engagement.notice.manage','explicitid/currentversion可编辑；fieldpayload/freshkey，published/retractedimmutable server拒绝。'],
    ['export async function createNextRevision(','公告创建下一版本','POST /v1/engagement/notices/{id}/revisions','engagement.notice.manage','append新draft，旧revision/receipt不改，freshkey。'],
    ['export async function trashNotice(','公告可恢复回收站','DELETE /v1/engagement/notices/{id}','engagement.notice.manage','optionalreason，ownerretains历史非永久删除；freshkey。'],
    ['export async function restoreTrashNotice(','公告回收站恢复','POST /v1/engagement/notices/{id}/restore-trash','engagement.notice.manage','emptybody/freshkey，恢复不自动发布历史。'],
    ['export async function acknowledgeNotice(','公告IAM确认阅读','POST /v1/engagement/notices/{id}/acknowledge','engagement.notice.read','allowedtrue/recipient owner且freshkey；消息中心已读不等于receipt，employee≠IAM。'],
    ['export async function archiveNotice(','公告独立归档','POST /v1/engagement/notices/{id}/archive','engagement.notice.manage','reason/freshkey，保留历史/receipts，归档非trash。'],
    ['export async function restoreNotice(','公告归档恢复','POST /v1/engagement/notices/{id}/restore','engagement.notice.manage','reason/freshkey，ownerpreviousstatus，非create或改publishedhistory。'],
    ['export async function retractNotice(','公告已发布撤回','POST /v1/engagement/notices/{id}/retract','engagement.notice.publish','emptybody/freshkey，immutable旧版本保留，只停止当前效力。'],
    ['export async function previewNoticeAudience(','公告受众零业务写预览','POST /v1/engagement/notices/audience-preview','engagement.notice.manage','scope only；可登录recipient/employee/linked/unlinkedcounts分开；POST不表示业务写，不估人数。'],
    ['export async function submitNotice(','公告提交workflow审批','POST /v1/engagement/notices/{id}/submit','engagement.notice.manage','approvalWith，draft→pending ownerstate和case，freshkey，非发布。'],
    ['export async function decideNotice(','公告workflow审批决定','POST /v1/engagement/notices/{id}/decision','engagement.notice.publish','APPROVE/REJECT/comment/reason；ownerassignedCase/SoD/adminoverride reason，freshkey。'],
    ['export async function publishApprovedNotice(','公告已批准独立发布','POST /v1/engagement/notices/{id}/publish','engagement.notice.publish','approved-only ownerstate，freshkey；通知仅noticeid，不将save视作publish。'],
    ['export async function scheduleNotice(','公告安排显式定时发布','POST /v1/engagement/notices/{id}/schedule','engagement.notice.publish','ownerplannedtime/authorizationvaliduntil intent，不当实际published；freshkey。'],
    ['export async function cancelNoticeSchedule(','公告取消显式定时发布','POST /v1/engagement/notices/{id}/schedule/cancel','engagement.notice.publish','nonemptyreason，intentcancel；notice仍approved且同intent不重新执行；freshkey。'],
    ['export async function remindNotice(','公告催阅未读IAM接收人','POST /v1/engagement/notices/{id}/remind','engagement.notice.publish（根owner能力精确复核）','ownerrecipient范围/未读counts/notificationids，缺counts0不可视已提醒所有员工；freshkey。'],
    ['export async function createNoticeTemplate(','公告模板发布新版本','POST /v1/engagement/notice-templates','engagement.notice.manage（根owner能力精确复核）','code/name/body_template/variables appendversion/freshkey，oldpublishedtemplate不覆写。'],
  ])action(fn(na,'notices',needle,name,rule,{...no,api,permissions:[perm],replay:'同owner同intent timeout重试key和duplicate控制必须实测；版本/通知/审计只能一次；静态候选未验证。'}));
  for(const [model,name,required,rule] of [
    ['form.title','公告草稿 标题',true,'trim长度4–200；max200控件，serverfield errors中文，不能只保存空白。'],
    ['form.body','公告草稿 正文',true,'trim长度10–20000，textarea；readonly插值不v-html，保持immutablebody。'],
    ['form.audience','公告草稿 受众类型',true,'ALL/ORG/ROLE唯一精确值，切换清旧previewcounts而非自动提交。'],
    ['form.orgUnitId','公告草稿 组织受众',true,'仅ORG必需单org Number→orgUnitIds；目录实际全loadedarray，不伪造其他组织。'],
    ['form.roleCodes','公告草稿 角色受众',true,'仅ROLE至少一serverrolecode；目录不可用给hint，不默认actor role。'],
    ['form.requiresAck','公告草稿 阅读确认',false,'boolean默认true；optional false保存，不将未关联员工视阅读账号。'],
    ['form.publishAt','公告草稿 计划发布时间',false,'明确ISO timezone regex+Date.parse；空null清除，未client验证future，server公司clock重验。'],
  ])field(bind(co,'notices','v-model="'+model+'"','function validate(',name,rule,{...no,required,extraSource:[fref(co,'function draftInput(')]}));
  for(const [needle,handler,name,api,key,rule] of [
    ['@click="saveDraft"','async function saveDraft(','公告composer 保存草稿按钮','POST /v1/engagement/notices; PATCH /v1/engagement/notices/{id}','engagement.notices.create/update','busy复合guard+validate；create/update owner返回applySaved baseline，savedemit父关闭reload；不publish。'],
    ['@submit="saveDraft"','async function saveDraft(','公告composer BusinessForm提交','POST /v1/engagement/notices; PATCH /v1/engagement/notices/{id}','engagement.notices.create/update','原生formsubmit走同handler，source无state/cap初始guard；只drafteditable footer不能代表formsubmit已授权。'],
    ['@click="submitForApproval"','async function submitForApproval(','公告composer 提交审批按钮','POST /v1/engagement/notices/{id}/submit','engagement.notices.submit','先create/update保存再owner submit；部分成功第二失败保留current，不假已提交；freshkeytimeout要验。'],
    ['@click="publishApproved"','async function publishApproved(','公告composer 发布已批准按钮','POST /v1/engagement/notices/{id}/publish','engagement.notices.publish-approved','nonnull+busy，templateAPPROVED/UI action gates；owner发布独立，saved不通知。'],
    ['@click="createRevision"','async function createRevision(','公告composer 创建下一版按钮','POST /v1/engagement/notices/{id}/revisions','engagement.notices.create-revision','existing+busy owner append新draft applySaved；oldretractedbody只读不改。'],
  ])action(bind(co,'notices',needle,handler,name,rule,{...no,api:api.split('; '),permissions:[key+'（ActionGate精确published spec由根合并）'],extraSource:[fref(np,name.includes('提交审批')?'function onComposerSubmitted(':name.includes('发布已批准')?'function onComposerPublished(':'function onComposerSaved(')]}));
  interaction(bind(co,'notices','@click="refreshAudiencePreview"','async function refreshAudiencePreview(','公告composer 刷新受众预览','canPreview+previewbusy，owner返回IAM/employee/link counts；无sequence/context可能stale，不当估计或真实写入。',{...no,api:'POST /v1/engagement/notices/audience-preview'}));
  interaction(bind(co,'notices','data-testid="notice-cancel"','function close(','公告composer 取消关闭','emitclosed父closeComposer；FormDrawer dirty sharedconfirmation路径，busy禁用；未保存不写。',{...no,extraSource:[fref(np,'function closeComposer(')]}));
  interaction(at(co,'notices','@update:model-value=','公告composer 抽屉统一model关闭','false走close emit；close-request源码noop，shared dirty/focus/esc/mask各路径必须动态验证。',no));
  readUnit(fn(co,'notices','function hydrate(','公告composer 当前revision hydration','open/id/revision变化hydrate并baselineJSON，源firstorgid/roleclone/scheduledtime；published/retracted只读、currentdrafteditable，不从actor补subject。',no));
  field(bind(ex,'reports','v-model="purpose"','async function submit(','导出 业务目的', '四枚举，默认BUSINESS_OPERATION，empty阻止create；owner审计purpose。',{required:true,permissions:['reporting.report:export','reporting.export']}));
  field(bind(ex,'reports','v-model="selectedFields"','async function submit(','导出 字段白名单选择','只definition.exportable字段；至少一，切definition/authority重置，不列P3；owner另重授权field。',{required:true,permissions:['reporting.report:export','reporting.export']}));
  action(bind(ex,'reports','@click="submit"','async function submit(','导出 创建job按钮','authenticated+exportcap+busy显式guard；capturedefinition/asof/filter snapshot，contextstaleignore；真实jobqueued/running仅有historycap才poll。',{api:'POST /v1/reporting/exports',permissions:['reporting.report:export','reporting.export'],replay:'freshkeytimeout/repeatcreate同intent server去重，distinctownerjob和审计必须实测。'}));
  action(bind(ex,'reports','@click="downloadJob"','async function downloadJob(','导出 下载已完成job按钮','COMPLETED serverurl优先elseencodedtoken；blobobjectURL保存finallyrevoke；authority变更不交付旧bytes，report切换保留已claimedoldownerbytes。',{api:'GET /v1/reporting/exports/{id}/download',permissions:['reporting.export'],replay:'downloadcount/max/expiry/revocation/range server再次授权；旧poll不得覆post-downloadcount。'}));
  readUnit(fn(ex,'reports','async function refreshHistory(','导出 受保护历史刷新','canReadHistory authenticated/reporting.export.read；context+sequence+inflight保护，matchingjob only，失败stopPoll但保留真实job不宣create失败。',{api:'GET /v1/reporting/exports',permissions:['reporting.export.read']}));
  interaction(fn(ex,'reports','function startPolling(','导出 queued/running轮询','2500ms只currentcontext/historycap，completed/failed等stop；onunmount增authority/context/sequence，取消timer。'));
  interaction(at(ex,'reports','[() => session.principal?.userId','导出 authority与definition切换清理','syncwatch user/status/authVersion/historycap/exportcap invalidatesauthority；definitionwatch clearsjob/errors/busy/resetfields/refresh；asof/filters变化不重置已有job。'));
  readUnit(at(ex,'reports','const downloadHref','导出下载地址解析','statusCOMPLETED only；serverdownloadUrl直接采用，无localpathallowlist；otherwisejobid+tokenencoding；server resource client/contract需验证url。'));
  readUnit(at(ex,'reports','job.rowCount','导出job 行数与download计数','仅serverrowCount/downloadCount/maxDownloadCount/fields/watermark/time/status回显，不以client loadedhistorysum推估导出数据。'));
  interaction(bind(ca,'reports','@click="select(definition.code)"','function select(','报表目录 单报表选择按钮','非空servercodeemitselect→父selectedCode，URL/filters/results reset；唯一vfor节点不等于客户端生成report。',{extraSource:[{path:full(rp),start_line:anchor(rp,'watch(selectedCode'),end_line:anchor(rp,'async function load(')-1}]}));
  readUnit(at(ca,'reports','const groups','报表目录 业务域分组与ARIA','Map serverdefinition domain/defaultPEOPLE，stablegroup；aria-current当前code；不呈source_projection，不以group授cap。'));
  field(bind(rr,'reports','v-model="draft.asOf"','function runDraft(','报表runner 业务日期','editable仅draft不GET；regexYYYY-MM-DD，不合法fallbackprops；owner真实calendar，default/resetpropsasof。',{required:false}));
  for(const [needle,name,rule] of [
    [':model-value="orgUnitOf(filter.key)"','报表runner ORG_UNIT选择','DepartmentPicker compact远程serverid；digitstringNumber未safepositivecheck，nullable→emptyString；ownerfilterkey显式。'],
    [':model-value="draft.filters[filter.key] ?? \'\'"','报表runner SELECT选择','serverfilter.options映射value/label；draftstring，未选择empty不发GET，不能凭selectedoption扩大scope。'],
  ])field(bind(rr,'reports',needle,'function setFilter(',name,rule,{required:false}));
  const textRow=at(rr,'reports',':model-value="draft.filters[filter.key] ?? \'\'"','报表runner TEXT输入','独立实际el-input variant，draftstr/null→empty；run仅移除exactempty，不trimwhitespace；owner验证。',{required:false});
  textRow.start=anchor(rr,':model-value="draft.filters[filter.key] ?? \'\'"',1);textRow.end=textRow.start+6;textRow.extraSource=[fref(rr,'function setFilter(')];field(textRow);
  query(bind(rr,'reports','@query="runDraft"','function runDraft(','报表runner 显式查询','updateasof/updatefilters后emit完整{asOf,filters}，父execute使用同payload；字段变更不自动执行。'));
  interaction(bind(rr,'reports','@reset="resetDraft"','function resetDraft(','报表runner 显式重置','恢复propsdate和filterfirstoption/empty，再runDraft一次fullpayload；不因异步prop update跑旧filters。'));
  readUnit(at(mc,'dashboard','const formatted','指标卡 数值可用性与摘要','formatMetric/asof/companytime/scope/freshness共享；不可用dash不unit，scopeLabelserver或按当前范围，ARIA完整label/value/asof。'));
  interaction(at(mc,'dashboard',"@click=\"emit('drill', metric)\"",'指标卡 唯一下钻按钮','独立ElButtonemit当前metric，无自己cap/API；父unavailable只reason不GET，knownroute需cap；wholearticle非按钮。',{extraSource:[fref(dp,'async function drill(')]}));
  field(bind(dp,'dashboard','v-model="searchDraft.asOf"','function applySearch(','dashboard 查询业务日期','defaulttodayBusinessDate公司clock，draft/ appliedAsOf分开；编辑不GET，query/reset各一次应用。',{required:false,permissions:['reporting.dashboard.read']}));
  query(bind(dp,'dashboard','@query="querySearch"','function querySearch(','dashboard 显式查询','从draftasof applySearch更新applied，然后单次ownerGET；sameasof传全部sections/metricdrill。',{api:'GET /v1/reporting/dashboard',permissions:['reporting.dashboard.read']}));
  interaction(bind(dp,'dashboard','@reset="resetSearch"','function resetSearch(','dashboard 显式重置','defaults businessdate快照，appliedAsOf同步，load一次；不以UTC今日替代。',{api:'GET /v1/reporting/dashboard'}));
  interaction(bind(dp,'dashboard','@click="load"','async function load(','dashboard 刷新快照按钮','不应用未查询draft，refresh当前appliedAsOf；loadingdisabled，但load无seq/authwatch，真实error/requestid。',{api:'GET /v1/reporting/dashboard'}));
  readUnit(fn(dp,'dashboard','async function load(','dashboard 主加载/错误/空','capread显式guard，初始voidload；cleardrilldown+metric，owner snapshot或error/null；malformedrecord APIemptyLIVE不可算真实0。',{api:'GET /v1/reporting/dashboard',permissions:['reporting.dashboard.read']}));
  interaction(fn(dp,'dashboard','async function drill(','dashboard 指标意图与owner明细','guardread；unavailable只reason；knownroutecap才push+serverquery，unknownroute未经allowlist；无可达route则owner metricGET同snapshotasof。',{api:'GET /v1/reporting/dashboard/metrics/{metric}',permissions:['reporting.dashboard.read']}));
  readUnit(fn(dp,'dashboard','function metricDrilldownRoute(','dashboard knownroute能力映射','6known businessroutes逐cap，denied返回null而非grant；其他route原样返回、//需ownercontract/router负向。'));
  readUnit(fn(dp,'dashboard','function drillValue(','dashboard 下钻动态单元格','rowkeyscalar/null、numberIntl非统一money-aware；tabletotal rows.length/headerownertotal，无分页owner参数。'));
  for(const [key,name,rule] of [
    ['departments','dashboard 部门分布section','只有headcount AVAILABLE并真实rows；sumreturnedcount只是当前返回覆盖，不估公司总量；CSSbar minimum4%可能0visualnonzero。'],
    ['workforce','dashboard 员工结构section','headcount可用才serverrows；probation独立availability；missingmetricunavailable，不造0人数。'],
    ['changes','dashboard 合同到期/公告section','contracts和notices仅owner projections，employee姓名/工号/org/date、IAM author/ack不混；无computednewemployee records。'],
    ['tasks','dashboard 待办section','pendingMetric AVAILABLE，caseid/title/caseNo/age/status中文；empty/unavailable分开，非本地actor猜任务。'],
    ['recruitment','dashboard 招聘漏斗section','recruitmentMetric AVAILABLE才serverstage/count/CSSbars；minimum4%非真实数量，不植入ECharts或假阶段。'],
    ['payroll','dashboard 已发布薪资section','serverpayrollMetric only/formatMetric；publishedonlycopy、source/availability，非client工资明细合计。'],
  ])readUnit(at(ds,'dashboard','data-testid="dashboard-section-'+key+'"',name,rule));
  for(const [url,name] of [['/notices','dashboard section 公告中心链接'],['/workflow','dashboard section 流程中心链接'],['/payroll','dashboard section 薪资核算链接']])interaction(at(ds,'dashboard','to="'+url+'"',name,'固定RouterLink仅导航；未附asof/record，source无capgate；目标已发布page/API授权另验，不能把链接可见算授权。'));
  interaction(bind(rp,'reports','@click="load"','async function load(','reports 刷新目录按钮','独立capreporting.report.read+UI reporting.report:read；first100 serverdefinition/partialnote，失败cleardata不fake空。',{api:'GET /v1/reporting/definitions',permissions:['reporting.report.read','reporting.report:read']}));
  readUnit(fn(rp,'reports','async function load(','reports 目录加载与选择','guardcap+UIread，allSettled唯一GET；routeknowncode或firstservercode，definitionempty/error真实；no seq、partial无paging。',{api:'GET /v1/reporting/definitions',permissions:['reporting.report.read','reporting.report:read']}));
  interaction(bind(rp,'reports','@select="selectedCode = $event"','function resetFilters(','reports 接收目录选择','selectedCodewatch清结果/错误/filters并URLreplacepreserveotherquery；unknown/removalroutewatch不清当前selection。'));
  action(bind(rp,'reports','@run="execute($event)"','async function execute(','reports 执行报表runner意图','完整payload优先applydate/clearpopulatefilters后owner POST；cap+UIreadguard，无running/contextseq initial；失败error不success0。',{api:'POST /v1/reporting/run',permissions:['reporting.report.read','reporting.report:read']}));
  interaction(bind(rp,'reports','@retry="execute"','async function execute(','reports 结果错误重试','使用当前definition/date/filters重新ownerPOST；retry不是历史snapshot修复，不修改immutablepayroll。',{api:'POST /v1/reporting/run'}));
  readUnit(fn(rp,'reports','async function openSubscriptionExecution(','reports 订阅执行metadata深链','positive safeID；initialload一次，no watchid；ownerCOMPLETED→currentrights重新run，不缓存历史rows；failed/unauthorized不同reason。',{api:'GET /v1/reporting/subscription-executions/{executionId}',permissions:['reporting.report.read','reporting.report:read']}));
  readUnit(at(rp,'reports','const reportColumns','reports server动态结果表','columns仅owner，cellText格式、headerasof/sourceHash/generated/total，DataTable loadedrows.length无APIpaging；真实partialwarning，不声称已分页所有row。'));
  interaction(at(rp,'reports','<ExportPanel','reports 导出子panel显隐','selecteddefinition且非subscriptionexecution视图；UI reporting.report:export+cap reporting.export独立；report read外层仍限制可达，导出cap不自动授read。',{permissions:['reporting.report:export','reporting.export']}));
  for(const [model,name,required,rule] of [
    ['templateCode','公告模板 模板代码',true,'trimuppercase regex3–64 code；max64，append同code新version非覆old。'],
    ['templateName','公告模板 模板名称',true,'trimnonempty；max160 UI，owner字段schema另验。'],
    ['templateBody','公告模板 模板正文',true,'trimnonempty检查但bodypayload原str；textarea max20000，old版本immutable。'],
    ['templateVariables','公告模板 逗号变量列表',false,'splitcomma trimfilterblank，no unique/pattern/maxUI；不执行任意模板code，ownerwhitelist重验。'],
  ])field(bind(nd,'notices','v-model="'+model+'"','async function saveTemplate(',name,rule,{...no,required,permissions:['engagement.notice-templates.create（根精确published spec复核）']}));
  action(bind(nd,'notices','@submit="saveTemplate"','async function saveTemplate(','公告模板 BusinessForm发布新版本','busyguard+code/name/body validate，owner append，clearbody/variables/reloadcatalog；sourceerror中文但不显示requestid。',{...no,api:'POST /v1/engagement/notice-templates',permissions:['engagement.notice-templates.create（根精确published spec复核）']}));
  interaction(at(nd,'notices','data-testid="notice-template-submit"','公告模板 native-submit按钮','native-type submit归BusinessForm saveTemplate；ActionGate exacttemplatecreate，必须独立于template读取cap验证。',{...no,extraSource:[fref(nd,'async function saveTemplate(')]}));
  for(const [key,label] of [['content','内容'],['approval','审批'],['audience','受众'],['reads','阅读'],['templates','模板']])interaction(at(nd,'notices',"{ key: '"+key+"'",'公告详情 '+label+'Tab','唯一vfor button setTab('+key+') emits父changeTab→preservequery；reads仅首次null加载page1/20，templates每次load；精确read范围/模板权独立。',{...no,extraSource:[fref(nd,'function setTab('),fref(np,'function changeTab(')]}));
  interaction(at(nd,'notices','data-testid="notice-detail-close"','公告详情 子close按钮','emitclosed父closeDetail invalidatesgeneration/selected/URL；shared FormDrawer需focus/esc/mask统一实测。',{...no,extraSource:[fref(np,'function closeDetail(')]}));
  for(const [needle,handler,name,api,rule] of [
    ['@click="acknowledge"','async function acknowledge(','公告详情 确认阅读','POST /v1/engagement/notices/{id}/acknowledge','allowed.acknowledge true+busy；ActionGate engagementNoticesAcknowledge read；own IAMreceipt，successemitparentreplace。'],
    ['@click="sendReminder"','async function sendReminder(','公告详情 催阅未读','POST /v1/engagement/notices/{id}/remind','templatePUBLISHED+ActionGateengagement.notices.remind；handlernotice+busy但无cap/state initial；ownerIAM counts。'],
    ['@click="exportReads"','async function exportReads(','公告详情 阅读明细导出','GET /v1/engagement/notices/{id}/reads/export','ActionGatecapexport；handlernotice+busy；固定user_id/employee_no/display_name/acknowledged_at四fields，whitelistactualtable，不是blobfile。'],
  ])action(bind(nd,'notices',needle,handler,name,rule,{...no,api,permissions:[name.includes('导出')?'engagement.notice.export':name.includes('催阅')?'engagement.notices.remind（根spec复核）':'engagement.notice.read + platform.notice:read + engagementNoticesAcknowledge']}));
  for(const [handler,test,name,parent,api,rule] of [
    ['actionEdit','notice-edit','编辑当前草稿','editNotice',null,'DRAFT且nontrash模板门禁，父opencomposer；handleremit不写。'],
    ['actionDetail','notice-submit','提交审批','submitApproval','POST /v1/engagement/notices/{id}/submit','DRAFTnontrash，ownerworkflowcase，freshkey，状态与效力分开。'],
    ['actionDecision','notice-decision-approve','审批同意','decide','POST /v1/engagement/notices/{id}/decision','canDecidecanPublish+pending+assignedCase matching；父adminoverride另reason。'],
    ['actionDecision','notice-decision-reject','审批驳回','decide','POST /v1/engagement/notices/{id}/decision','独立REJECT意图，不合并APPROVE unit；ownerassignedcase/SoD。'],
    ['actionPublish','notice-publish-approved','独立发布','publishApproved','POST /v1/engagement/notices/{id}/publish','APPROVEDnontrash才gate；保存不通知，serverpublish auth/state重验。'],
    ['actionRetract','notice-retract','撤回已发布','retract','POST /v1/engagement/notices/{id}/retract','PUBLISHEDnontrash；旧revision/receipts保持immutable。'],
    ['actionSchedule','notice-schedule','显式安排排期','scheduleApproved','POST /v1/engagement/notices/{id}/schedule','APPROVEDnontrash+scheduledAtnonnull、精确schedule UI publish；intent非实际publish。'],
    ['actionCancelSchedule','notice-schedule-cancel','请求取消排期','requestCancelSchedule',null,'APPROVEDnontrash+scheduledAtnonnull；父reason确认框，仅打开不write。'],
    ['actionCreateRevision','notice-create-revision','创建下一版','openComposer',null,'RETRACTEDnontrash；父composer revision append，旧bodyreadonly。'],
    ['actionArchive','notice-archive','请求归档','requestArchive',null,'nontrash非ARCHIVED；父独立确认框保留证据。'],
    ['actionRestore','notice-restore','恢复归档','restoreArchived','POST /v1/engagement/notices/{id}/restore','ARCHIVEDnontrash，reason固定工作台恢复，ownerrestorepreviousstate。'],
    ['actionTrash','notice-trash','请求移入回收站','requestTrash',null,'DRAFT/RETRACTEDnontrash，父optionalreason确认框，非永久删除。'],
    ['actionRestoreTrash','notice-restore-trash','从回收站恢复','restoreTrash','POST /v1/engagement/notices/{id}/restore-trash','trashed，owner保留历史、恢复不发布。'],
  ]){
    const parentNeedle=(['submitApproval','decide','publishApproved','retract','scheduleApproved','restoreArchived','restoreTrash'].includes(parent)?'async function ':'function ')+parent+'(';
    const o=bind(nd,'notices','data-testid="'+test+'"','function '+handler+'(','公告详情 '+name+'按钮',rule,{...no,api,extraSource:[fref(np,parentNeedle)]});
    if(api)action(o);else interaction(o);
  }
  readUnit(fn(nd,'notices','async function loadReads(','公告详情 阅读记录读取','notice exists，page1/20；no capability/sequence initial，失败nullerror；realIAM user/name/employeeNo/time；no pager或假全量。',{...no,api:'GET /v1/engagement/notices/{id}/reads'}));
  readUnit(fn(nd,'notices','async function loadTemplates(','公告详情 模板catalog读取','standalone immediate与templateTab load，source无capguard/seq；bycodeMap+versionsdesc，oldpublished版本保留。',{...no,api:'GET /v1/engagement/notice-templates'}));
  readUnit(at(nd,'notices','const tabs','公告详情 当前版本/申请生效/receipt统计','logical/version/title/status/app/effect/template/case/time/contentserver；recipient/read/unread beforeloadfallback0需区分未知；allowedhistory才immutableversionlist。',no));
  readUnit(fn(nd,'notices','function exportRowCells(','公告详情 导出返回字段table','仅exportResult.fields白名单scalars，knownlabels中文/unknown其他字段，String(null)dash；不补隐藏PII。',no));
  for(const [model,name,required,rule] of [
    ['searchDraft.filter','公告查询 视图筛选',false,'all/unread/acknowledged，只有canManage显示managed/trash；edit不GET，query validates options。'],
    ['searchDraft.status','公告查询 生命周期状态',false,'canManage才控件，7serverstate，clear空；query validates，不把approved当published。'],
    ['searchDraft.query','公告查询 关键词',false,'draftstring/clearable，ownerAPI qtrim，标题摘要受众编号真实过滤，不泄PII。'],
  ])field(bind(np,'notices','v-model="'+model+'"','function applySearch(',name,rule,{...no,required,kind:'QUERY_FIELD'}));
  query(bind(np,'notices','@query="querySearch"','function querySearch(','公告查询 显式执行','appliedSearch snapshot、page1一次load；status/filter/keyword组合，不用当前draft自动请求。',{...no,api:'GET /v1/engagement/notices'}));
  interaction(bind(np,'notices','@reset="resetSearch"','function resetSearch(','公告查询 重置','SearchPanel defaults恢复all/status空/query空，applySearch一次ownerGET；不修改detailnoticeURL。',no));
  interaction(bind(np,'notices','@update:page="changePage"','function changePage(','公告列表 页码','serverpage/total/size真实；changePage ownerGET，无sequence迟到页风险。',{...no,api:'GET /v1/engagement/notices'}));
  interaction(bind(np,'notices','@update:page-size="changePageSize"','function changePageSize(','公告列表 每页条数','显式pagesize→page1 ownerGET，total来自server，partial不伪称全量。',{...no,api:'GET /v1/engagement/notices'}));
  readUnit(fn(np,'notices','async function load(','公告列表 主加载与弱目录依赖','capengagement.notice.read；ownerrealitems/total/partial/page，canManage且空org再lookupcompanydate；lookup失败catch清主列表；no seq/authwatch。',{...no,api:['GET /v1/engagement/notices','GET /v1/org-units/tree'],permissions:['engagement.notice.read','org.unit.read（独立，不由manage授予）']}));
  readUnit(fn(np,'notices','async function loadRoleCatalog(','公告受众 IAM角色目录读取','canManage与iam.role.read独立guard；GETroles只code/name，失败rolesUnavailable不造role或账号；fullarray非compactlazy。',{...no,api:'GET /v1/roles',permissions:['iam.role.read']}));
  readUnit(fn(np,'notices','async function loadDetail(','公告详情 父generation保护','invalidatesselection，explicitpositiveid，dedupinflight/current；lateA不覆盖B，404通用/请求编号，owner明细成功后assignedcase/history弱load。',{...no,api:'GET /v1/engagement/notices/{id}',extraSource:[fref(np,'function invalidateSelection(')]}));
  readUnit(fn(np,'notices','async function loadAssignedCase(','公告审批 案例决策上下文','caseid+generation+request+selected.approvalCase match；awaiting或adminoverride+can_decide notfalse，requires_reason单独override；ownercasecap不得由publish授予。',{...no,api:'GET /v1/cases/{id}'}));
  readUnit(fn(np,'notices','async function loadRevisions(','公告详情 父history请求保护','allowed.history true才请求；generation/request/selectedid/allowed再验证，late/error不能污染newowner；immutable versions。',{...no,api:'GET /v1/engagement/notices/{id}/revisions'}));
  interaction(fn(np,'notices','async function loadFromQuery(','公告 URL notice/tab深链','positive safe digitID、5knownTab；no id+templates为standalone；querypreserveotherstringvalues；close invalidates，routewatch/unmount保护父读取。',no));
  for(const [needle,name,handler,rule] of [
    ['data-testid="notice-create"','公告 页头新建草稿按钮','function openComposer(','独立platform.notice:create UI；openComposer(null)不直接ownerwrite，composeractiongate精确能力另验。'],
    ['data-testid="notice-create-empty"','公告 空状态新建草稿按钮','function openComposer(','不同真实空状态按钮，独立unit；platform.notice:create UI，noautomaticIAM。'],
    ['data-testid="notice-templates-entry"','公告 模板设置入口','function openTemplatesView(','source无UI/capgate按钮，仅导航standalone；GETtemplates owner能力独立验证，不默认manage。'],
    [':data-testid="`notice-detail-${String(row.id)}`"','公告 标题详情按钮','async function openDetail(','真实rownoticeowner，URLcontent+getDetail/generation；与行详情按钮是两个节点。'],
    [':data-testid="`notice-view-${String(row.id)}`"','公告 行详情按钮','async function openDetail(','独立真实rowaction按钮，同ownerhandler，不把同名handler当只有一个控件。'],
    [':data-testid="`notice-edit-${String(row.id)}`"','公告 行编辑草稿按钮','function editNotice(','DRAFTnontrash+platform.notice:update UI；opencomposer，ownerimmutability另验。'],
    [':data-testid="`notice-create-revision-${String(row.id)}`"','公告 行创建下一版按钮','function openComposer(','RETRACTEDnontrash+platform.notice:create UI；composerrevisionaction独立，appendnotrewrite。'],
    [':data-testid="`notice-archive-${String(row.id)}`"','公告 行请求归档按钮','function requestArchive(','非ARCHIVEDnontrash+platform.notice:archive；打开确认不write。'],
    [':data-testid="`notice-trash-${String(row.id)}`"','公告 行请求回收站按钮','function requestTrash(','DRAFT/RETRACTEDnontrash+platform.notice:delete；打开optionalreason确认，非永久delete。'],
    ['data-testid="notice-detail-overlay-close"','公告 父详情footer关闭按钮','function closeDetail(','另一个实际按钮，invalidatesselected/generation+URL；FormDrawer X/Esc/mask/focus动态另验。'],
  ])interaction(bind(np,'notices',needle,handler,name,rule,no));
  for(const [test,handler,name,api,rule] of [
    ['notice-submit','submitApproval','公告 行提交审批','POST /v1/engagement/notices/{id}/submit','DRAFTnontrash+platform.notice:update UI，handlerbusyonly、ownerstate/cap/case；freshkey。'],
    ['notice-publish','publishApproved','公告 行独立发布','POST /v1/engagement/notices/{id}/publish','APPROVEDnontrash+platform.notice:publish UI；handlerbusyonly，ownerrevalidation/通知noticeid。'],
    ['notice-retract','retract','公告 行撤回','POST /v1/engagement/notices/{id}/retract','PUBLISHEDnontrash+UIpublish；handlerbusyonly，历史保持不改。'],
    ['notice-restore','restoreArchived','公告 行恢复归档','POST /v1/engagement/notices/{id}/restore','ARCHIVEDnontrash+UIarchive；owner状态恢复、fixedreason，不rewritehistory。'],
    ['notice-restore-trash','restoreTrash','公告 行恢复回收站','POST /v1/engagement/notices/{id}/restore-trash','trashed+UIarchive；owner恢复不publish，history仍保留。'],
    ['notice-acknowledge','acknowledge','公告 行IAM确认阅读','POST /v1/engagement/notices/{id}/acknowledge','readcap+canAction exactengagementNoticesAcknowledge+platform.notice:read+currentallowed+requiresack+unacked+busy全部handlerguard。'],
  ])action(bind(np,'notices',':data-testid="`'+test+'-${String(row.id)}`"','async function '+handler+'(',name,rule,{...no,api}));
  for(const [model,name,required,rule,handler] of [
    ['overrideReason','公告覆核 管理员依据',true,'trim unicodechars≥10，max2000；仅overridecase匹配由confirmOverride调用decidewithreason；保留审计。','async function confirmOverride('],
    ['trashReason','公告回收站 可选原因',false,'textarea max500、可空，ownertrashreason不做永久删除；失败保留dialogreason。','async function confirmTrash('],
    ['scheduleCancelReason','公告取消排期 必填原因',true,'trimnonempty max500；ownerintentcancel，notice仍APPROVED，失败保留字段error。','async function confirmCancelSchedule('],
  ])field(bind(np,'notices','v-model="'+model+'"',handler,name,rule,{...no,required}));
  for(const [model,name,handler,rule] of [
    ['overrideDialogOpen','管理员覆核','async function confirmOverride(','两种APPROVE/REJECT的overrideintent，10chars依据；cancel不write。'],
    ['archiveDialogOpen','归档','async function confirmArchive(','正文说明保留证据非删除；fixedreason owner archive，dialogSaving guard，不与actionBusy共guard。'],
    ['trashDialogOpen','回收站','async function confirmTrash(','说明可恢复/保留版本、通知、receipts；optionalreason，非永久删除。'],
    ['scheduleCancelDialogOpen','取消排期','async function confirmCancelSchedule(','理由必填，intentcancel保持APPROVED；cancel返前状态、不write。'],
  ])interaction(bind(np,'notices','v-model="'+model+'"',handler,'公告 '+name+'确认框模型',rule,no));
  for(const [test,handler,name,api,rule] of [
    ['notice-override-confirm','confirmOverride','公告 管理员覆核确认','POST /v1/engagement/notices/{id}/decision','target+busyguard、trimreason≥10后decide APP/REJECT，source无second state/capguard，ownerctx/SoD必须重验。'],
    ['notice-archive-confirm','confirmArchive','公告 归档确认','POST /v1/engagement/notices/{id}/archive','target+dialogSaving guard，reason固定工作台归档；成功close/replace/reload，失败留draft，不fake业务失败。'],
    ['notice-trash-confirm','confirmTrash','公告 回收站确认','DELETE /v1/engagement/notices/{id}','target+dialogSaving guard，optionalreason；保留历史/receipt审计，可恢复。'],
    ['notice-schedule-cancel-confirm','confirmCancelSchedule','公告 取消排期确认','POST /v1/engagement/notices/{id}/schedule/cancel','target+busyguard、reasonrequired；ownerintentcancel不retract，successclose reload。'],
  ])action(bind(np,'notices','data-testid="'+test+'"','async function '+handler+'(',name,rule,{...no,api}));
  for(const [needle,name] of [['@click="overrideDialogOpen = false"','公告 覆核取消'],['@click="archiveDialogNotice = null"','公告 归档取消'],['@click="trashDialogNotice = null"','公告 回收站取消'],['@click="scheduleCancelDialogOpen = false"','公告 取消排期返回']])interaction(at(np,'notices',needle,name,'关闭当前dialog/清目标；busy禁用，无ownerwrite；shared X/Esc/mask同关闭与focus实测。',no));
  for(const key of ['applicationStatus','effectStatus','title','revision','audience','author','scheduled','published','acknowledgement','actions'])readUnit(at(np,'notices',"{ key: '"+key+"'",'公告列表 column.'+key,'真实server字段，application/effect分离、logical/currentversion、IAM author、companytime，ackcount/audiencecount不以employee人数估计；hidden/缺值如实dash。',no));
  interaction(fn(np,'notices','function onComposerSaved(','公告 composer保存父同步','closecomposer、replaceowner、invalidate弱reads，managedfilter+openDetail；savedDRAFT不是published；onSubmitted/onPublished另生命周期，不补subject。',no));
  interaction(at('reporting/pages/index.ts','reports',"'reports/index'",'reporting 三个真实lazy page索引','dashboard/index→DashboardPage、reports/index→ReportsPage、notices/index→NoticesPage；同module无othermodulepage import，是否可达根registry独立核对。'));
  risk(ap,421,449,'report数字字符串转换允许decimal/scientific；invalidinteger默认0，missingMetricvalue直接丢不可用metric，nonrecorddashboard回emptyLIVE；definition缺exportable默许非P3 true，malformedjob空id/count0。',['syntheticmissing/invalid/unsafeintegermoney与explicitFORBIDDEN/value缺失、badrecordshape、ownerrowcap/fieldprofile，检查不假已加载/0/可导出；仅静态候选未验证。']);
  risk(dp,85,147,'dashboard主/metric请求无sequence或authoritywatch；serverroute只startsWith/且unknownroute原样返回，可能//或未登记路径；knowncapdenied回metricGET不是导航放行。',['延迟A日期/metric与B返回、logout/撤权，以及//和未知routeownercontract/router隔离；不能借knowncapgate宣全route安全。']);
  risk(rp,116,203,'reports execute无running/context sequence，old reportA可在B选择后回写；subscription只初始load，无executionidwatch，selectedCodewatch与fullpayload执行可能清结果/filters。',['A/B定义快速切换/datedelay、subscriptionURL后退/更新、asyncselectedwatch顺序；ownerquerysnapshot与当前标题一致，不假历史rows。']);
  risk(ex,50,59,'serverdownloadUrl优先直接resourceGetBlob，无localpathallowlist；可能owner/host/path合同越界，但该组件已实现authority/context/history保护，不能笼统标下载竞态。',['受控same-origin/foreignurl/非法path/token/field/range/expiry/revocation；不访问真实外部PII，不把report切换保留已claimedbytes当缺陷。']);
  risk(co,173,346,'composer preview无scope/context sequence；7fields全loadedorg/roles非compactlazy；save/submit/publish/revision只有busy无handlerstate/cap initial，nativeformsubmit可绕footereditable呈现。',['A/B受众延迟response/close/reopen，APPROVEDformsubmit、撤权/改state、newintentfreshkeytimeout，ownerreject零业务写、oldrevisionimmutable；候选需contract/API证据。']);
  risk(na,262,309,'notice camel-only若与真实合同snake不匹配会drop时间/label、isCurrent缺省false/count0；approvalWith先要求topnoticeid，nested-only notice shape可能502；需真实OpenAPI排除合法shape。',['合法camel合同与明确snake/malformednegative分别，nested-only是否合同允许、缺recipient/readcounts不fake0；未验证不可确认接口缺陷。']);
  risk(nd,203,316,'drawer reads/template/preview独立请求无generation，notice变更重置state但lateA可赋B；receipt/recipient未知fallback0，first20无pager；export按钮只table无CSV。',['delayA→B、close/reopen/authority撤权、21receipt/actualtotal、未加载unknowncount、export实际需求与blob合同；父loadDetail已有generation不能笼统风险。']);
  risk(np,343,370,'notice主列表无sequence且canManage orglookup没有orgreadguard，lookup失败catch清已成功notice；pendingchip仅当前页未确认数易当全量；row危险publish/retract无二次确认。',['不同页/query迟到/authority撤权、read/manage无org.unit.read、partial100条、doubleclick/timeoutfreshkey、dangerconfirm UI指南；仅静态候选未验证。']);
  // Additional scenario IDs append after the published reporting batch, so no
  // earlier unit/case ID is changed. Explicit fields only, not an AST expansion.
  for(const [name,boundary,special] of [
    ['公告草稿 标题','trim后3/4/200/201字符；空格-only；UImax和owner长度分别。','中文、emoji、单双引号、换行、HTML-like普通文本；不执行markup。'],
    ['公告草稿 正文','trim后9/10/20000/20001；多行空白；owner拒绝不write。','中文、emoji、单双引号、换行、HTML-like；旧revisionbody不改。'],
    ['公告草稿 受众类型','ALL/ORG/ROLE和未知值；activeORG/ROLE必填不同，切换清旧scope。','切换scope仍保留合法草稿；延迟previewA/B，不把actorrole推作受众。'],
    ['公告草稿 组织受众','ORG active null/positive/safeinteger边界/负数或过期org；ALL空必须不误报必填。','搜索中文/历史名称/失效已选组织回显；ownerasof与scope重验。'],
    ['公告草稿 角色受众','ROLE active0/1/multiple/unknowncode；ALL空不强迫选role。','unicode合法rolecode/未知历史code/目录失败；不创建IAM或扩大受众。'],
    ['公告草稿 阅读确认','true/false/null或异常类型；boolean默认不能当真实receipt。','已发布旧requiresAck readonly；未关联employee不可变成recipient。'],
    ['公告草稿 计划发布时间','空null清、合法explicitTZ、无TZ、invalidcalendar、过去/未来、DST边界。','跨companyUTC午夜和不同合法offset相同时点；ownerclock，不擅改immutabletime。'],
    ['导出 业务目的','四合法值、空、未知值；no purpose不得create。','撤权/切definition保留合法purpose语义，审计purpose不含PII。'],
    ['导出 字段白名单选择','0/1/all allowed、P3/unknown/重复/过期field；ownerrowcap fieldceiling。','serverlabel中文/特殊字符和隐藏字段；绝不造隐藏字段名或值。'],
    ['报表runner 业务日期','合法YYYY-MM-DD、regex不合法、invalidcalendar、leap、companytoday。','跨UTC/company午夜与props历史date；修改不GET，resetpropsdate一次run。'],
    ['报表runner ORG_UNIT选择','null/0/负/unsafeinteger/合法scope/历史org；stringnumber边界。','中文/失效选项回显与remote検索；samepayload不默认actororg。'],
    ['报表runner SELECT选择','empty/first/last/unknown option，serverfilteredoptions与clientrawinput。','含中文/单双引号/空格的合法option值，按ownerkey非label提交。'],
    ['报表runner TEXT输入','empty、whitespace-only、长字符串；query只删exactempty，ownermax未知须合同验证。','中文emoji单双引号/SQL-like/HTML-like普通文本；按literalfilter不执行。'],
    ['dashboard 查询业务日期','合法/空/resetdefault、leap/invalidcalendar、UTC/company午夜。','A/B历史date快速query与迟到response；asof统一所有sections/metric，动态未运行。'],
    ['公告模板 模板代码','uppercase regex3/64/2/65及invalidchar、空白；code同名追加version。','合法underscore/dash与中文/emoji非法code；旧template不覆写。'],
    ['公告模板 模板名称','trim空、1/160/161；UImax与owner合同分别。','中文emoji/单双引号/HTML-like literal，errorcopy不泄PII。'],
    ['公告模板 模板正文','trim空、1/20000/20001；payload原值与validationtrim差异。','literaltemplatevariables/换行/HTML-like，不执行script或覆oldpublished。'],
    ['公告模板 逗号变量列表','empty、leading/trailing/repeatedcomma、重复变量、超长或未知变量。','unicode/空格/特殊变量名；owner支持模式/uniq/max需实际合同，不认客户端filter即验证。'],
    ['公告查询 视图筛选','all/unread/acknowledged/managed/trash/unknown；非manage不能造managed范围。','快速切query和分页迟到，edit不自动load；server总数不currentpendingchip。'],
    ['公告查询 生命周期状态','7known/empty/unknown；非manage隐藏不表示backendgrant。','label中文与statuscode分离，APPROVED/PUBLISHED/effect独立query。'],
    ['公告查询 关键词','empty/whitespace/APItrim/longUnicode，unknown ownermax须合同。','中文emoji/单双引号/SQL-like/HTML-like literal，不执行或rawerror。'],
    ['公告覆核 管理员依据','trim9/10/2000/2001 unicodechars、空；caseowner/override真实匹配。','中文emoji/换行/单双引号，reason审计存在不泄完整PII，SoD重验。'],
    ['公告回收站 可选原因','empty合法、1/500/501；失败不假永久删除。','中文emoji/换行/单双引号，restore保留所有immutablehistory。'],
    ['公告取消排期 必填原因','trimempty、1/500/501；cancelnoticeAPPROVED/intent重复边界。','中文emoji/换行/单双引号，cancelreason保留failed草稿不撤回published旧版。'],
  ]){
    const hits=units.filter(u=>u.functionality===name);if(hits.length!==1)throw Error('Expected explicit reporting field '+name);
    const u=hits[0];
    for(const [scenario,steps] of [['boundary',boundary],['special',special]]){
      if(u.required_scenarios.includes(scenario))throw Error('Duplicate reporting scenario '+name+' '+scenario);
      u.required_scenarios.push(scenario);
      cases.push({local_id:id(),unit_local_id:u.local_id,scenario,title:name+' — '+(scenario==='boundary'?'边界/格式':'特殊字符/历史回显'),preconditions:[...u.preconditions,'只准备合成输入；条件必填先显式进入对应active分支，不以默认ALL误判ORG/ROLE。'],steps:[steps,'经原真实控件和适用query/save触发，核对owner请求、回显/中文校验、无越权写入与immutablehistory。'],expected:u.rule+' 合法边界按合同回显，非法/无权不成功、不执行markup/脚本或补造值；候选差异必须实测才确认。',status:'NOT_TESTED'});
    }
  }
};
