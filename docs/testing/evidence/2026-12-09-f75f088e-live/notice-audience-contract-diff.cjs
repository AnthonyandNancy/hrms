// Offline comparison of two distinct notice audience endpoints. Never sends requests.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const yaml = require('yaml')

const root = path.resolve(__dirname, '../../../..')
const revision = 'f75f088e43251a6ac4fbe4cf64c8c599081c5391'
const readPin = name => execFileSync('git', ['show', `${revision}:${name}`], {
  cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
})
const spec = yaml.parse(readPin('docs/openapi/openapi.yaml'))
const paths = {
  existing: '/v1/engagement/notices/{notice}/audience',
  composer: '/v1/engagement/notices/audience-preview',
}
const get = spec.paths[paths.existing].get
const post = spec.paths[paths.composer].post
const bindings = readFileSync(path.join(__dirname, 'runtime-route-bindings.jsonl'), 'utf8')
  .trim().split(/\r?\n/).map(line => JSON.parse(line))
function route(p, m) {
  const matches = bindings.filter(b => b.uri === p.slice(1) && b.method.split('|').includes(m))
  assert.equal(matches.length, 1)
  return {
    name: matches[0].name,
    handler: matches[0].action,
  }
}
const bodySchema = get.responses['200'].content['application/json'].schema
assert.equal(bodySchema.$ref, '#/components/schemas/NoticeAudiencePreviewEnvelope')
const dataSchema = spec.components.schemas.NoticeAudiencePreviewEnvelope.allOf[1].properties.data
assert.equal(dataSchema.$ref, '#/components/schemas/NoticeAudiencePreview')
const shape = spec.components.schemas.NoticeAudiencePreview
const absentDefinitions = shape.required.filter(field => !Object.hasOwn(shape.properties, field))
assert.deepEqual(absentDefinitions, ['employmentCount', 'linkedEmployeeCount', 'hasAccountLinkedEmployees'])

function between(text, start, end) {
  const offset = text.indexOf(start)
  assert.ok(offset >= 0, 'Pinned start marker not found')
  const last = text.indexOf(end, offset + start.length)
  assert.ok(last > offset, 'Pinned end marker not found')
  return text.slice(offset, last)
}
const services = 'backend/app/Modules/Engagement/Services/'
const controllers = 'backend/app/Modules/Engagement/Http/Controllers/'
const existingProjection = between(readPin(services + 'NoticeGovernanceService.php'),
  'public function audiencePreview(', '     * Read-detail projection.')
const composerProjection = between(readPin(services + 'NoticeService.php'),
  'public function previewAudience(', '     * @param  array{filter')
const keys = text => [...text.matchAll(/^\s+'([A-Za-z_][A-Za-z0-9_]*)'\s*=>/gm)].map(x => x[1])
assert.deepEqual(shape.required.filter(k => !keys(existingProjection).includes(k)), absentDefinitions)
assert.ok(absentDefinitions.every(k => keys(composerProjection).includes(k)))
const generated = between(readPin('frontend/src/generated/api.ts'),
  '        NoticeAudiencePreview: {', '        NoticeTemplate: {')
assert.ok(absentDefinitions.every(k => !new RegExp(`^\\s+${k}[?:]`, 'm').test(generated)))
const composerHandler = between(readPin(controllers + 'NoticeController.php'),
  'public function previewAudience(', 'public function store(')
assert.ok(composerHandler.includes('return ApiResponse::ok($this->notices->previewAudience('))
const declaredReturn = /function ok\(mixed \$data = null, int \$status = (\d+)/.exec(
  readPin('backend/app/Shared/ApiResponse.php'))
assert.equal(declaredReturn?.[1], '200')
const successStatuses = Object.keys(post.responses).filter(code => /^2/.test(code))
assert.deepEqual(successStatuses, ['201'])

const result = {
  revision,
  methodology: 'Locked source, generated types and captured route metadata; no target request',
  routes: [
    {
      api: 'GET ' + paths.existing, operation_id: get.operationId, ...route(paths.existing, 'GET'),
      contract_required_without_properties: absentDefinitions,
      missing_in_generated_type: absentDefinitions,
      missing_in_success_projection: absentDefinitions,
      locked_source: [
        'docs/openapi/openapi.yaml:8974–9016,9125–9131,15990–16020',
        services + 'NoticeGovernanceService.php:469–485',
        controllers + 'NoticeGovernanceController.php:201–212',
        'frontend/src/generated/api.ts:10954–10965',
      ],
    },
    {
      api: 'POST ' + paths.composer, operation_id: post.operationId, ...route(paths.composer, 'POST'),
      documented_success_statuses: successStatuses, source_default_success_status: Number(declaredReturn[1]),
      includes_counts_used_by_composer: absentDefinitions,
      locked_source: [
        'docs/openapi/openapi.yaml:10376–10417',
        controllers + 'NoticeController.php:50–67',
        services + 'NoticeService.php:103–122',
        'backend/app/Shared/ApiResponse.php:20–23',
        'frontend/src/modules/reporting/components/noticeApi.ts:485–512',
      ],
    },
  ],
  independent_isolated_tests: 'isolated-notice-audience-focused.log',
  evidence_limits: 'Neither endpoint was exercised in the deployment for this finding. The isolated tests check distinct functional outputs, not complete response schema conformance.',
}
process.stdout.write(JSON.stringify(result, null, 2) + '\n')
