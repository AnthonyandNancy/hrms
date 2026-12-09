// Request IDs in prior browser evidence are safe correlation identifiers, not session IDs.
// Only route name, HTTP method/status, and duration leave the deployed app container.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const root = new URL('.',import.meta.url);
const json = file => JSON.parse(fs.readFileSync(new URL(file+'.json',root),'utf8'));
const selected = new Map();
const expect=(requestId,group)=>{
  if(!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(requestId??''))throw new Error('Missing/invalid request correlation identifier for '+group);
  selected.set(requestId,group);
};
const filterGovernance = process.argv.includes('--filter-governance');
if (filterGovernance || process.argv.includes('--targeted-governance')) {
  const suffix = filterGovernance ? 'filter-retest' : 'targeted';
  const group = filterGovernance ? 'filter' : 'targeted';
  const run = json('governance-readonly-' + suffix);
  for (const observation of run.observations) {
    for (const item of observation.network) expect(item.requestId,observation.id);
  }
  expect(run.login.requestId,group+'-login');
  expect(run.cleanup.logout.requestId,group+'-logout');
  expect(run.cleanup.after.requestId,group+'-anonymous-revisit');
} else {
  for(const item of json('live-workspaces-observed').views.find(v=>v.name==='training-plans').api.filter(r=>r.path==='/v1/training/plans')) expect(item.request_id,'LIVE-TRAIN-001');
  expect(json('employee-detail-server-log').requestId,'LIVE-IAM-003');
  for(const item of json('position-db-final').audit) expect(item.request_id,'LIVE-POS-owned-lifecycle');
  for(const item of json('governance-readonly-final').observations.find(r=>r.id==='LIVE-ADM-002').network) expect(item.requestId,'LIVE-ADM-002');
}
const php = String.raw`
$expected = array_fill_keys(array_slice($argv,1),true);
$path = '/var/www/html/backend/storage/logs/laravel.log';
$found = [];
foreach (new SplFileObject($path) as $line) {
  if (!is_string($line) || !preg_match('/\bhttp\.request (\{.*?\})(?:\s+\[\])?\s*$/D',$line,$match)) continue;
  $context = json_decode($match[1],true);
  $id = $context['request_id'] ?? null;
  if (!is_string($id) || !isset($expected[$id])) continue;
  $route = $context['route'] ?? null;
  if (!is_string($route) || !preg_match('/^[a-zA-Z0-9_.-]+$/D',$route)) continue;
  $found[] = ['request_id'=>$id,'route'=>$route,'method'=>$context['method'] ?? null,'status'=>$context['status'] ?? null,'duration_ms'=>$context['duration_ms'] ?? null];
}
echo json_encode($found,JSON_THROW_ON_ERROR),PHP_EOL;
`;
const rows = JSON.parse(execFileSync('docker',['exec','factoryhr-php-app-1','php','-r',php,'--',...selected.keys()],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:12000}));
const evidence={source:'deployed Laravel http.request records; exact browser request ids, projection only',expected: selected.size,matched:new Set(rows.map(r=>r.request_id)).size,matchRows: rows.map(r=>({...r,group:selected.get(r.request_id)})),missing:[...selected].filter(([id])=>!rows.some(r=>r.request_id===id)).map(([requestId,group])=>({requestId,group}))};
process.stdout.write(JSON.stringify(evidence,null,2)+'\n');
