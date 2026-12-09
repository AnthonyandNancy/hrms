// Read-only CLI registry/schedule observation on the same pinned local deployment.
// Only the explicit list/schedule:list commands are invoked; task names, arguments,
// help text, secret defaults, job inputs and command output are never captured verbatim.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const origin = 'http://localhost:5180';
const revision = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391';
const container = 'factoryhr-php-app-1';
const now = new Date().toISOString();
const inventory = JSON.parse(readFileSync(new URL('backend-runtime-non-http-entrypoint-summary.json', import.meta.url), 'utf8'));
const expected = new Set(inventory.command_names);
const steps = {
  list: ['list', '--format=json', '--no-ansi'],
  schedule: ['schedule:list', '--json', '--no-ansi'],
};

function projectCommandOutput(step) {
  try {
    return JSON.parse(execFileSync('docker', [
      'exec', '-w', '/var/www/html/backend', container, 'php', 'artisan', ...steps[step],
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 12000, maxBuffer: 4 * 1024 * 1024 }));
  } catch {
    throw new Error('Unable to read Artisan metadata for ' + step + ' (details omitted)');
  }
}

let stage = 'inventory';
try {
  assert.equal(inventory.commit, revision);
  assert.equal(expected.size, 50);
  stage = 'deployment guard';
  const response = await fetch(origin + '/v1/meta', { redirect: 'error', signal: AbortSignal.timeout(6000) });
  assert.equal(response.status, 200);
  const { data: meta } = await response.json();
  assert.ok(meta.environment === 'local' && meta.commit === revision && meta.spa_build_sha === revision,
    'Deployment guard did not match');
  stage = 'console registry';
  const list = projectCommandOutput('list');
  assert.ok(Array.isArray(list.commands) && list.commands.length > 0);
  assert.ok(list.commands.every(c => typeof c.name === 'string' && c.name.length > 0));
  // Only names from the locked project inventory are written to the evidence.
  const registered = new Set(list.commands.map(c => c.name));
  stage = 'schedule registry';
  const schedule = projectCommandOutput('schedule');
  assert.ok(Array.isArray(schedule), 'Unexpected schedule metadata format');
  const commands = [...expected].sort().map(name => ({
    name,
    registered: registered.has(name),
    deployed_execution: 'NOT_TESTED',
    isolated_check: ({ 'arch:test': 'ISO-CHECK-002', 'capability:audit': 'ISO-CHECK-001' })[name] ?? null,
  }));
  const result = {
    revision,
    observed_at_utc: now,
    source: 'Deployed local PHP app container; Artisan metadata only',
    registry_listed_names: registered.size,
    project_catalog_distinct_names: expected.size,
    project_catalog_names_present: commands.filter(c => c.registered).length,
    project_catalog_missing_names: commands.filter(c => !c.registered).map(c => c.name),
    other_registry_names_not_classified: [...registered].filter(name => !expected.has(name)).length,
    laravel_schedule_list_count: schedule.length,
    commands,
    limits: 'Does not invoke the listed project commands, run schedules, deliver jobs, read host cron, or validate consumer/worker execution.',
  };
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} catch (error) {
  // Do not print Artisan output, environments, or raw exceptions (which may include data).
  console.error('Metadata check stopped at', stage + ':', error?.name ?? 'Error');
  process.exitCode = 1;
}
