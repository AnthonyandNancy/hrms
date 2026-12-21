import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { loadSession, client, newKey, stamp, PAYLOAD_PASSWORD } from '../../../../../.scratch/e17-session-helper.mjs'

const OUT = 'docs/testing/evidence/2026-12-18-e17f5a24-live/BUG-0165'
const admin = client(loadSession('demo.admin'))
const ST = stamp()
const tag = `ai_bug0165_${ST}`.toLowerCase()
const sql = (q) => {
  try { return execFileSync('docker', ['exec', '-e', `MYSQL_PWD=${process.env.MYSQL_ROOT_PASSWORD}`, 'factoryhr-mysql-1', 'mysql', '-uroot', 'factoryhr', '-N', '-B', '-e', q], { encoding: 'utf8' }).trim() }
  catch (e) { return 'SQL_ERROR: ' + String(e.message).slice(0, 250) }
}
const out = { generatedAt: new Date().toISOString(), commit: 'e17f5a246213b123a28f33c86a826a7d7308df22', username: tag, steps: {} }
const cu = await admin.post('/v1/users', { username: tag, email: `${tag}@example.test`, display_name: 'BUG0165最小复现账号', password: PAYLOAD_PASSWORD }, { idempotencyKey: newKey('bug165-user') })
out.steps.createUser = { status: cu.status, body: cu.body?.data ?? cu.body, requestId: cu.reqId }
const uid = Number(cu.body?.data?.id ?? 0)
out.userId = uid
if (uid) {
  out.steps.afterCreate = { userRoles: sql(`SELECT id,user_id,role_code,state,binding_key,created_at FROM user_roles WHERE user_id=${uid};`), authorityCount: sql(`SELECT COUNT(*) FROM authority_bindings WHERE principal_id=${uid};`) }
  const before = await admin.get(`/v1/users/${uid}/role-bindings`)
  out.steps.bindingsBefore = { status: before.status, expectedVersion: before.body?.data?.expected_version, catalogVersion: before.body?.data?.catalog_version, current: before.body?.data?.current?.length ?? null }
  const payload = { expected_version: before.body?.data?.expected_version ?? 1, catalog_version: before.body?.data?.catalog_version ?? 1, bindings: [{ role_code: 'REPORT_VIEWER', valid_from: '2026-12-18', valid_to: '2026-12-31' }], reason: 'BUG0165 最小复现单次绑定' }
  const put = await admin.put(`/v1/users/${uid}/role-bindings`, payload, { idempotencyKey: newKey('bug165-bind') })
  out.steps.singlePut = { request: { bindings: payload.bindings }, status: put.status, code: put.body?.code, requestId: put.reqId, data: put.body?.data ?? put.body }
  out.steps.afterSinglePutImmediate = {
    userRoles: sql(`SELECT id,user_id,role_code,state,binding_key,row_version,auth_version,created_at,updated_at FROM user_roles WHERE user_id=${uid} ORDER BY id;`),
    userRoleCount: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`),
    authorityCount: sql(`SELECT COUNT(*) FROM authority_bindings WHERE principal_id=${uid};`),
    authorityDistinct: sql(`SELECT COUNT(DISTINCT capability_code,anchor_type,anchor_key,valid_from,auth_version,source_binding_key) FROM authority_bindings WHERE principal_id=${uid};`),
    authorityRows: sql(`SELECT id,capability_code,anchor_type,COALESCE(anchor_id,0),field_profile,valid_from,valid_to,source_binding_key FROM authority_bindings WHERE principal_id=${uid} ORDER BY id LIMIT 40;`),
  }
  await new Promise(r => setTimeout(r, 1500))
  out.steps.afterSinglePutDelayed = {
    userRoleCount: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`),
    userRoles: sql(`SELECT id,user_id,role_code,state,binding_key,row_version,created_at FROM user_roles WHERE user_id=${uid} ORDER BY id;`),
  }
  const after = await admin.get(`/v1/users/${uid}/role-bindings`)
  out.steps.bindingsAfter = { status: after.status, expectedVersion: after.body?.data?.expected_version, currentCount: after.body?.data?.current?.length ?? null, currentIds: (after.body?.data?.current ?? []).map(x => x.binding_id), currentRoles: (after.body?.data?.current ?? []).map(x => x.role_code), scopeAnchorCount: after.body?.data?.current?.[0]?.scope?.anchors?.length ?? null }
  // Second identical write (new idempotency key) to see whether duplicates multiply or replacement collapses
  const put2 = await admin.put(`/v1/users/${uid}/role-bindings`, { ...payload, expected_version: after.body?.data?.expected_version ?? payload.expected_version }, { idempotencyKey: newKey('bug165-bind2') })
  out.steps.secondPut = { status: put2.status, code: put2.body?.code, reason: put2.body?.data?.reason, requestId: put2.reqId, userRoleCount: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`), rows: sql(`SELECT id,role_code,state,binding_key,row_version,valid_from,valid_to FROM user_roles WHERE user_id=${uid} ORDER BY id;`) }
  // raw API current length and total row counts
  const final = await admin.get(`/v1/users/${uid}/role-bindings`)
  out.steps.final = { expectedVersion: final.body?.data?.expected_version, currentCount: final.body?.data?.current?.length, currentIds: (final.body?.data?.current ?? []).map(x => x.binding_id), totalRowsForUser: sql(`SELECT COUNT(*) FROM user_roles WHERE user_id=${uid};`) }
}
out.global = {
  totalUserRoles: sql(`SELECT COUNT(*) FROM user_roles;`),
  distinctUserRoles: sql(`SELECT COUNT(DISTINCT user_id,role_code,binding_key,state,valid_from,valid_to) FROM user_roles;`),
  duplicateGroups: sql(`SELECT COUNT(*) FROM (SELECT user_id,role_code,binding_key,state,COUNT(*) c FROM user_roles GROUP BY user_id,role_code,binding_key,state HAVING c>1) t;`),
  activeDupRows: sql(`SELECT COUNT(*) - COUNT(DISTINCT user_id,role_code,binding_key) FROM user_roles WHERE state='ACTIVE';`),
}
fs.writeFileSync(`${OUT}/minimal-repro.json`, JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))
