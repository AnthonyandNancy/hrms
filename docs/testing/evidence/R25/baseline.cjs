// Run at repository root. No connection strings, personal records or session data in output.
const fs = require('node:fs'), cp = require('node:child_process'), path = require('node:path')
const {createHash} = require('node:crypto')
const root = path.resolve(__dirname, '../../../..'); process.chdir(root)
const run = (c, a, input) => cp.execFileSync(c, a, {encoding:'utf8', input, maxBuffer: 24e6}).trim()
function select(sql) {
  if (!/^SELECT /i.test(sql) || /;|INTO |FOR UPDATE/i.test(sql)) throw Error('Only one SELECT allowed')
  const text = run('docker', ['exec','-i','factoryhr-mysql-1','sh','-c','MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" -D"$MYSQL_DATABASE" -B'], `START TRANSACTION READ ONLY; ${sql}; ROLLBACK;`)
  if(!text) return []
  const [head,...rows] = text.split(/\r?\n/); const ks = head.split('\t')
  return rows.map(r=>Object.fromEntries(r.split('\t').map((v,i)=>[ks[i],v==='NULL'?null:v])))
}
const tables = 'migrations users roles capabilities iam_pages iam_page_actions iam_ui_permissions persons employments assignments employment_terms employment_user_links org_units positions employment_contracts cases workflow_tasks notices notice_aggregates notice_audience_snapshots leave_accounts leave_ledger_entries payroll_runs candidates recruitment_requisitions performance_cycles training_programs training_plans training_sessions report_subscriptions report_subscription_executions auth_events audit_events'.split(' ')
const sql = {
 tables:'SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema=DATABASE() ORDER BY 1',
 demo:"SELECT count(*) AS users, sum(username LIKE 'demo.%') AS demo, sum(is_privileged) AS privileged FROM users",
 roles:'SELECT code,status FROM roles ORDER BY code',
 subjects:`SELECT CASE u.username WHEN 'demo.admin' THEN 'A' WHEN 'demo.hr' THEN 'H' WHEN 'demo.manager' THEN 'M' WHEN 'demo.employee' THEN 'E' WHEN 'demo.payroll' THEN 'P' WHEN 'demo.payroll.approver' THEN 'Q' WHEN 'demo.payroll.publisher' THEN 'R' END AS actor,u.status,ur.role_code,ur.valid_from_date,ur.valid_to_date FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id AND ur.auth_version=u.auth_version AND ur.state='ACTIVE' WHERE u.username LIKE 'demo.%' ORDER BY 1,3`,
 flags:'SELECT flag,enabled FROM feature_flags ORDER BY 1',
 pages:'SELECT page_code,node_type,menu_visible,state,required_read_code FROM iam_pages ORDER BY 1',
 actions:'SELECT page_code,action_key,capability_code,state FROM iam_page_actions ORDER BY 1,2',
 ui:'SELECT permission_key,operation_key,page_code,state,configured,source_present FROM iam_ui_permissions ORDER BY 1,2',
 roleUi:'SELECT role_code,permission_key,operation_key FROM role_ui_permissions ORDER BY 1,2,3',
 capabilities:'SELECT code,field_profile_max,state,module_code FROM capabilities ORDER BY 1',
 grants:'SELECT role_code,capability_code,anchor_type,anchor_mode,field_profile FROM role_capabilities ORDER BY 1,2,3',
 employeeGroups:'SELECT source_type,status,COUNT(*) AS n FROM employments GROUP BY 1,2',
 company:'SELECT timezone FROM company_profile',
 }
function scan() {
 const all=run('git',['ls-files','-z','frontend','backend','deploy','scripts','docs','AGENTS.md','README.md','HRMS-V1.1实施书.md']).split('\0').filter(Boolean).filter(x=> !/^docs\/(testing|evidence)\//.test(x) && /\.(md|ts|php|js|json|mjs|vue|yaml|yml|css|sh|html|conf|ps1|sql|xml)$/.test(x))
 return all.map(file=>{const text=fs.readFileSync(file,'utf8');return {file,lines:text.split('\n').length,sha256:createHash('sha256').update(text).digest('hex'),kind:/^frontend\/src\/mocks/.test(file)?'mock':/^(backend|frontend)\/tests\//.test(file)?'test':/^docs\//.test(file)?'reference':/^(backend\/app|backend\/routes|backend\/database|frontend\/src)\//.test(file)?'application':'support',signals:[...new Set(text.match(/\b(?:onMounted|watch|computed|defineProps|Route|Schema|DB|transaction|ShouldQueue|Schedule|TODO|FIXME|placeholder|v-model|v-if|v-for|localStorage|sessionStorage|scope|authorize|capability|middleware|validate|rules|rollback|dispatch|throttle|Idempotency-Key|AuditEvent|Cache|Storage|queue)\b/g)||[])]}})
}
async function main(label){
 if(!/^(before|after|check\d+)$/.test(label))throw Error('Use before/checkN/after')
 const out={at:new Date().toISOString(),head:run('git',['rev-parse','HEAD']),branch:run('git',['branch','--show-current']),meta:await (await fetch('http://localhost:5180/v1/meta')).json(),env:run('docker',['exec','factoryhr-php-app-1','printenv','APP_ENV','APP_DEBUG','IAM_MFA_ENABLED']),images:run('docker',['inspect','--format','{{.Name}} {{.Image}} {{.State.Health.Status}}','factoryhr-php-app-1','factoryhr-nginx-1','factoryhr-php-worker-1','factoryhr-php-scheduler-1']),db:{}}
 if(out.meta.data.environment!=='local'||out.head!==out.meta.data.commit||out.head!==out.meta.data.spa_build_sha) throw Error('Environment changed')
 for(const [k,q] of Object.entries(sql))out.db[k]=select(q)
 out.db.counts=select('SELECT '+tables.filter(t=>out.db.tables.some(row=>row.t===t)).map(t=>`(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(', '))[0]
 const src=scan(); fs.writeFileSync(path.join(__dirname,label+'.json'),JSON.stringify(out,null,2)+'\n',{flag:'wx'})
 fs.writeFileSync(path.join(__dirname,label+'-source.jsonl'),src.map(v=>JSON.stringify(v)).join('\n')+'\n',{flag:'wx'})
 console.log(out.at,out.env,src.length, out.db.counts,out.db.subjects)
}
module.exports={select,scan}; if(require.main===module)main(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1})
