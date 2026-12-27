// Only these source-model/event pairs were reviewed after all reporting reads.
module.exports=function reportingTuples({add,ref}){
  const co='reporting/components/NoticeComposer.vue', na='reporting/components/noticeApi.ts';
  const nd='reporting/components/NoticeDetailDrawer.vue', np='reporting/pages/NoticesPage.vue';
  const ex='reporting/components/ExportPanel.vue', ap='reporting/api.ts';
  const rr='reporting/components/ReportRunner.vue', rp='reporting/pages/ReportsPage.vue', dp='reporting/pages/DashboardPage.vue';
  for(const [model,tag,name,behavior] of [
    ['form.title','el-input','标题','trim4–200，ownerdraftpayloadtitle，不是模板名称。'],
    ['form.body','el-input','正文','trim10–20000，escapedtextarea，保存ownerbody，immutable旧revision不修改。'],
    ['form.audience','el-select','受众类型','ALL/ORG/ROLE；watch只清preview，编辑不发ownerread或write。'],
    ['form.orgUnitId','el-select','组织受众','ORG active必须单orgid，draftInput Number→orgUnitIds，serverorgscope重验；fullarray非compactlazy。'],
    ['form.roleCodes','el-select','角色受众','ROLE active至少一真实IAMrolecode，clonearray→roleCodes，role目录无法读不造数据；employee不是IAM。'],
    ['form.requiresAck','el-checkbox','阅读确认','boolean默认true或显式false，不把无账号员工转为recipient。'],
    ['form.publishAt','el-input','计划发布时间','ISO显式timezone+Date.parse，空null清除；future与companyclockserver重验。'],
  ])add(co,tag,'model:',model,['公告草稿 '+name],
    [ref(co,'const form = reactive<','const baseline = ref('),ref(co,'function hydrate(','function validate(')],
    [ref(co,'function validate(','function applySaved('),ref(co,'async function saveDraft(','async function createRevision('),ref(na,'function draftPayload(','export async function createDraft(')],
    behavior+' 与busy/FormDrawer dirty以及独立page/UI/action/cap/scope/field边界分别验证；动态0。');
  add(co,'BusinessForm','on:submit','saveDraft',['公告composer BusinessForm提交'],
    [ref(co,'const formModel','const canPreview')],[ref(co,'async function saveDraft(','async function createRevision('),ref(na,'export async function createDraft(','export async function createNextRevision(')],
    '真实native-formsubmit同saveDraft；APPROVED分支仍有form而footer无save，handlerbusy/validate但无state/cap initial；owner拒绝未授权更新必须实测，不因FULL推广其他事件。');
  for(const [model,tag,name] of [['purpose','el-select','导出 业务目的'],['selectedFields','el-checkbox-group','导出 字段白名单选择']])add(ex,tag,'model:',model,[name],
    [ref(ex,'const '+model+' = ref'),ref(ex,'function resetFields()','function stopPolling()')],
    [ref(ex,'async function submit()','async function refreshHistory('),ref(ap,'export async function createExport(','export async function downloadExportUrl(')],
    'purpose四枚举/fields仅exportable且至少一；explicitauthenticated+reporting.export+busy，capturedefinition/asof/filters，authority/contextseq忽略旧响应，ownerjob/rowcap/fieldceiling独立；不是客户端导出。');
  for(const [event,name,start,next,apiStart,apiNext] of [
    ['submit','导出 创建job按钮','async function submit()','async function refreshHistory(','export async function createExport(','export async function downloadExportUrl('],
    ['downloadJob','导出 下载已完成job按钮','async function downloadJob()','function resetFields()','export async function downloadExportUrl(','function normaliseNotice('],
  ])add(ex,'el-button','on:click',event,[name],[ref(ex,'const downloadHref','async function downloadJob()')],[ref(ex,start,next),ref(ap,apiStart,apiNext)],
    '真实独立click。create ownerPOST，download servercompleted URL/token→blobobjectURL保存finallyrevoke；authority变更不交付旧bytes，report切换保留已claimedbytes是有意语义；historysequence保护count，serverexpiry/max/scope重授权未验证。');
  add(rr,'BusinessDatePicker','model:','draft.asOf',['报表runner 业务日期'],[ref(rr,'const draft = reactive<','function optionsFor(')],
    [ref(rr,'function runDraft()','function resetDraft()'),ref(rp,'async function execute(','function cellText(')],
    'draftdate不自动GET；runregexdatefallbackprops，updateasof/updatefilters后完整payloademitrun，父用同payload不读异步旧props；resetpropsdate。');
  for(const [tag,name] of [['DepartmentPicker','ORG_UNIT选择'],['el-select','SELECT选择'],['el-input','TEXT输入']])add(rr,tag,'on:update:model-value','setFilter(filter.key, $event)',['报表runner '+name],
    [ref(rr,'const draft = reactive<','function optionsFor('),ref(rr,'function optionsFor(','function setFilter(')],
    [ref(rr,'function setFilter(','function resetDraft()'),ref(rp,'async function execute(','function cellText(')],
    '三个实际动态variant独立node：ORG compactpicker把Number/string/null规范str，SELECT只serveroptions，TEXT只str；setFilter不请求，run仅删除exactempty不trim，owner再验证ID/范围/字段。');
  add(dp,'BusinessDatePicker','model:','searchDraft.asOf',['dashboard 查询业务日期'],[ref(dp,'const searchDraft','const appliedAsOf')],
    [ref(dp,'function applySearch(','</script>'),ref(dp,'async function load(','function metricDrilldownRoute(')],
    '公司todayBusinessDate默认，draft/applied分开，query/reset一次apply+ownerGET；source无primarysequence，不能称通过竞态负向。');
  add('reporting/components/ReportCatalog.vue','el-button','on:click','select(definition.code)',['报表目录 单报表选择按钮'],
    [ref('reporting/components/ReportCatalog.vue','const groups','function select(')],[ref('reporting/components/ReportCatalog.vue','function select('),ref(rp,'function resetFilters(','async function load(')],
    '唯一vforserverdefinitionbutton，nonemptycodeemitselect，父selectedwatch清result/filters并URLreplace；domainMap不是scope或授权。');
  add('reporting/components/MetricCard.vue','el-button','on:click',"emit('drill', metric)",['指标卡 唯一下钻按钮'],
    [ref('reporting/components/MetricCard.vue','const drillLabel')],[ref(dp,'async function drill(','function drillValue('),ref(ap,'export async function getMetricDrilldown(','function normaliseField(')],
    'metriccard独立buttonemit；parentunavailable仅原因不GET，knownroutecap逐判，其他route未allowlist；可走ownerasofGET，不把articleclick造为新控件。');
  for(const [model,name] of [['templateCode','模板代码'],['templateName','模板名称'],['templateBody','模板正文'],['templateVariables','逗号变量列表']])add(nd,'el-input','model:',model,['公告模板 '+name],
    [ref(nd,'const '+model+' = ref('),ref(nd,'const templateFormModel','function exportRowCells(')],
    [ref(nd,'async function saveTemplate()','function exportFieldLabel('),ref(na,'export async function createNoticeTemplate(','export async function listOrgUnits(')],
    'codeuppercase3–64、name/bodytrimnonempty、variables逗号trimfilter无uniq/patternmax；appendownernewversion，旧templateimmutable；ActionGate notice-templates.create单独，读取不授create。');
  add(nd,'BusinessForm','on:submit','saveTemplate',['公告模板 BusinessForm发布新版本'],[ref(nd,'const templateFormModel','function exportRowCells(')],
    [ref(nd,'async function saveTemplate()','function exportFieldLabel('),ref(na,'export async function createNoticeTemplate(','export async function listOrgUnits(')],
    '真实BusinessFormnative submit，busyguard+4fieldsvalidate，ownerPOST append，clearbody/variables/reload；中文错误未显requestid需动态negative，非本地模板写入。');
  for(const [model,name] of [['searchDraft.filter','视图筛选'],['searchDraft.status','生命周期状态'],['searchDraft.query','关键词']])add(np,name==='关键词'?'el-input':'el-select','model:',model,['公告查询 '+name],
    [ref(np,'const searchDraft','const appliedSearch')],[ref(np,'function applySearch(','function changePage('),ref(np,'async function load()','function applySearch('),ref(na,'export async function listNotices(','function draftPayload(')],
    '显式query/reset才applyfilter/status/q与page1单GET；管理选项canManage，status7，API qtrim；draftedit零GET，list无sequence且org弱依赖同catch。');
  for(const [model,name,handler,next] of [
    ['overrideReason','公告覆核 管理员依据','async function confirmOverride()','async function publishApproved('],
    ['trashReason','公告回收站 可选原因','async function confirmTrash()','async function restoreTrash('],
    ['scheduleCancelReason','公告取消排期 必填原因','async function confirmCancelSchedule()','function requestArchive('],
  ])add(np,'el-input','model:',model,[name],[ref(np,'const '+model+' = ref(')],[ref(np,handler,next)],
    '真实独立reasonfield：override trimunicode≥10+adminctx审计、trash可空max500、schedulecanceltrimnonemptymax500；失败保留reason，不替actor或删除history。');
  for(const [model,label,next,handler,end] of [
    ['overrideDialogOpen','管理员覆核','function initialTab(','async function confirmOverride()','async function publishApproved('],
    ['archiveDialogOpen','归档','const trashDialogOpen','async function confirmArchive()','async function restoreArchived('],
    ['trashDialogOpen','回收站','const scheduleCancelDialogOpen','async function confirmTrash()','async function restoreTrash('],
    ['scheduleCancelDialogOpen','取消排期','const overrideDialogOpen','async function confirmCancelSchedule()','function requestArchive('],
  ])add(np,'FormDialog','model:',model,['公告 '+label+'确认框模型'],[ref(np,'const '+model+' = computed(',next)],[ref(np,handler,end)],
    'model与selectedtargetcomputed对应，关闭清target不发write；true不是授权，busy禁止cancel，X/Esc/mask/focus sharedowner还需动态证据。');
  for(const [event,name,next] of [['confirmArchive','公告 归档确认','async function restoreArchived('],['confirmTrash','公告 回收站确认','async function restoreTrash('],['confirmCancelSchedule','公告 取消排期确认','function requestArchive(']])add(np,'FormDialog','on:confirm',event,[name],
    [ref(np,'const '+(event==='confirmArchive'?'archiveDialogOpen':event==='confirmTrash'?'trashDialogOpen':'scheduleCancelDialogOpen')+' = computed(')],
    [ref(np,'async function '+event+'()',next)],
    '同一真实FormDialog另外单独review event:confirm，与footer click同busyguard command；不把modelreview自动推广所有事件或其他控件。');
};
