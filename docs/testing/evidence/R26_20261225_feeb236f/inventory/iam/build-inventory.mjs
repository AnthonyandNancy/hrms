/** Read-only static inventory. No Laravel boot, DB, network, account or permission mutation. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { manualReviews, generatedDefinitionReviews, compiledCatalogSha256, hasPureReturnArrayShape } from './manual-review.mjs';

const out = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(out, '../../../../../..');
const evidence = path.resolve(out, '../..');
const slash = (p) => p.split(path.sep).join('/');
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const json = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const compiled = json(path.join(out, 'compiled-catalog.json'));
if (sha(fs.readFileSync(path.join(out, 'compiled-catalog.json'))) !== compiledCatalogSha256) throw new Error('Reviewed normalized catalogue drifted');
const beforePath = path.join(evidence, 'before-runtime.json');
const runtime = fs.existsSync(beforePath) ? json(beforePath) : null;
const routesPath = path.join(evidence, 'before-runtime-routes.json');
const localRoutesPath = path.join(evidence, 'inventory/backend/routes-local.json');
const runtimeRoutes = fs.existsSync(routesPath) ? json(routesPath) : [];
const localRoutes = fs.existsSync(localRoutesPath) ? json(localRoutesPath) : [];
const frontendPath = path.join(evidence, 'inventory/frontend/pages.json');
const frontendPages = fs.existsSync(frontendPath) ? json(frontendPath).pages : [];
const meta = {
  schema_version: 1, run: 'R26_20261225_feeb236f', module: 'IAM',
  synthetic_fixture_prefix: 'R26_20261226',
  baseline_commit: 'feeb236fe23cd2d9601058e716d24a3aef5d48b2',
  inspected_head: '190ee518fa6a6a109241bcc2c8033b7f05e0a0c4',
  audit_mode: 'READ_ONLY_STATIC', test_status: 'NOT_TESTED',
  runtime_environment: 'APP_ENV=local; isolated Docker; MySQL evidence supplied by lead',
  limitations: ['No browser/API request by this inventory agent.', 'No accounts, roles, bindings, authentication, configuration or containers were changed.', 'R25 evidence and existing tests are reference only, never R26 PASS.', 'Runtime metadata proves catalog presence, not effective actor authorization or API behavior.', 'No employee self-service portal and no tenant/SaaS layer: NA, not defects.'],
};
const sourcePaths = new Set();
function walk(relative) {
  const absolute = path.join(root, relative);
  if (!fs.existsSync(absolute)) return;
  if (fs.statSync(absolute).isFile()) { sourcePaths.add(slash(relative)); return; }
  for (const name of fs.readdirSync(absolute).sort()) {
    if (['vendor', 'node_modules', '.git', 'storage', 'cache', 'database.sqlite'].includes(name) || name.startsWith('.env')) continue;
    walk(path.join(relative, name));
  }
}
for (const p of [
  'backend/app/Modules/IAM', 'backend/app/Shared/Authorization', 'backend/app/Shared/Auth',
  'backend/bootstrap', 'backend/routes', 'backend/config/iam.php',
  'backend/app/Modules/People/Authorization', 'backend/app/Modules/Organization/Authorization',
  'backend/app/Modules/Payroll/Authorization', 'backend/app/Modules/Workflow/Authorization',
  'backend/app/Modules/Time/Http/Controllers/AttendanceClosingController.php', 'backend/app/Modules/Time/Services/TimeFactVersionService.php',
  'frontend/src/authorization', 'frontend/src/stores', 'frontend/src/router', 'frontend/src/shared/navigation', 'frontend/src/api',
  'frontend/src/components/ActionGate.vue', 'frontend/src/components/Can.vue', 'frontend/src/components/UiPermissionGate.vue',
  'frontend/src/generated/uiBusinessPermissions.ts', 'frontend/src/modules/platform',
  'scripts/generate_action_manifest.mjs', 'scripts/audit_page_components_lib.mjs',
  'AGENTS.md', 'backend/AGENTS.md', 'docs/02-permissions.md',
]) walk(p);
for (const dir of ['backend/database/migrations', 'backend/tests/Authorization']) {
  if (!fs.existsSync(path.join(root, dir))) continue;
  for (const name of fs.readdirSync(path.join(root, dir)).sort()) {
    if (dir.includes('tests') || /iam|authority|auth_version|session|role|capabilit|self_service|mfa|field_polic|page_action|ui_permission|user_roles/.test(name)) walk(path.join(dir, name));
  }
}
for (const dir of ['backend/tests/Feature', 'backend/tests/Unit', 'docs/adr']) {
  if (!fs.existsSync(path.join(root, dir))) continue;
  const visit = (rel) => {
    for (const name of fs.readdirSync(path.join(root, rel)).sort()) {
      const next = slash(path.join(rel, name));
      if (fs.statSync(path.join(root, next)).isDirectory()) visit(next);
      else if ((dir === 'docs/adr' && /0042|0046/.test(name)) || (dir !== 'docs/adr' && /IAM|Authorization|Permission|Scope|Mfa|Session|BreakGlass|Sod|UserRole|RoleBinding|Assignee/.test(next))) sourcePaths.add(next);
    }
  };
  visit(dir);
}
// Observed lines only. Full-byte scanning must never be presented as human full review.
const review = {
  'backend/bootstrap/app.php': [[1, 76]],
  'backend/app/Modules/IAM/Providers/IamServiceProvider.php': [[1, 138]],
  'backend/app/Modules/IAM/Http/Middleware/RequireCapability.php': [[1, 145]],
  'backend/app/Modules/IAM/Http/Middleware/AuthenticateSession.php': [[1, 62]],
  'backend/app/Shared/Authorization/Authorizer.php': [[1, 34]],
  'backend/app/Shared/Authorization/BindingValidity.php': [[1, 87]],
  'backend/app/Shared/Authorization/SodRules.php': [[1, 75]],
  'backend/app/Shared/Authorization/RoleAuthoritySource.php': [[1, 32]],
  'backend/app/Shared/Authorization/FieldSet.php': [[1, 257]],
  'backend/app/Shared/Authorization/FieldProfile.php': [[1, 47]],
  'backend/app/Shared/Authorization/RoleAuthorityPlanner.php': [[1, 265]],
  'backend/app/Modules/IAM/Auth/AuthenticatedPrincipal.php': [[1, 74]],
  'backend/app/Modules/IAM/Auth/AuthenticationContext.php': [[1, 50]],
  'backend/app/Modules/IAM/Auth/AuthenticationFailedException.php': [[1, 38]],
  'backend/app/Modules/IAM/Auth/CurrentNoticeActorAdapter.php': [[1, 18]],
  'backend/app/Modules/IAM/Auth/WorkflowPrincipalBridge.php': [[1, 41]],
  'backend/app/Modules/IAM/Auth/TimeActorBridge.php': [[1, 162]],
  'backend/app/Modules/IAM/Auth/PrincipalResolver.php': [[1, 68]],
  'backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php': [[1, 1024]],
  'backend/app/Modules/IAM/Authorization/EloquentAuthorityBindingRepository.php': [[1, 107]],
  'backend/app/Modules/IAM/Authorization/CapabilityAvailability.php': [[1, 92]],
  'backend/app/Modules/IAM/Authorization/DynamicAnchorCatalog.php': [[1, 51]],
  'backend/app/Modules/IAM/Authorization/EloquentAccessSubjectStateDirectory.php': [[1, 28]],
  'backend/app/Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php': [[1, 109]],
  'backend/app/Modules/IAM/Contracts/AllowedActionResolver.php': [[1, 25]],
  'backend/app/Modules/IAM/Contracts/DemoUserDirectory.php': [[1, 14]],
  'backend/app/Modules/IAM/Contracts/NoticePublicationAuthorizationEvidenceReader.php': [[1, 36]],
  'backend/app/Modules/IAM/Contracts/NoticePublicationExecutionContext.php': [[1, 14]],
  'backend/app/Modules/IAM/Contracts/NoticePublicationExecutionContextFactory.php': [[1, 10]],
  'backend/app/Modules/IAM/Contracts/Principal.php': [[1, 28]],
  'backend/app/Modules/IAM/Contracts/PrincipalAuthorityReader.php': [[1, 18]],
  'backend/app/Modules/IAM/Contracts/RoleReferenceLock.php': [[1, 20]],
  'backend/app/Modules/IAM/Contracts/SecurityAuditReader.php': [[1, 32]],
  'backend/app/Modules/IAM/Contracts/SessionRevoker.php': [[1, 22]],
  'backend/app/Modules/IAM/Contracts/UserAudienceDirectory.php': [[1, 26]],
  'backend/app/Modules/IAM/Contracts/UserDirectory.php': [[1, 19]],
  'backend/app/Modules/IAM/Models/AuthEvent.php': [[1, 55]],
  'backend/app/Modules/IAM/Models/AuthorityBinding.php': [[1, 88]],
  'backend/app/Modules/IAM/Models/BreakGlassGrant.php': [[1, 55]],
  'backend/app/Modules/IAM/Models/Capability.php': [[1, 76]],
  'backend/app/Modules/IAM/Models/DataScopePolicy.php': [[1, 26]],
  'backend/app/Modules/IAM/Models/FieldPolicy.php': [[1, 23]],
  'backend/app/Modules/IAM/Models/IamCatalogPublicationGuard.php': [[1, 14]],
  'backend/app/Modules/IAM/Models/IamCatalogRevision.php': [[1, 55]],
  'backend/app/Modules/IAM/Models/IamPage.php': [[1, 109]],
  'backend/app/Modules/IAM/Models/IamPageAction.php': [[1, 61]],
  'backend/app/Modules/IAM/Models/IamUiPermission.php': [[1, 60]],
  'backend/app/Modules/IAM/Models/LoginAttempt.php': [[1, 28]],
  'backend/app/Modules/IAM/Models/MfaFactor.php': [[1, 52]],
  'backend/app/Modules/IAM/Models/RecoveryCode.php': [[1, 32]],
  'backend/app/Modules/IAM/Models/Role.php': [[1, 51]],
  'backend/app/Modules/IAM/Models/RoleCapability.php': [[1, 55]],
  'backend/app/Modules/IAM/Models/RolePage.php': [[1, 32]],
  'backend/app/Modules/IAM/Models/RoleUiPermission.php': [[1, 42]],
  'backend/app/Modules/IAM/Models/Session.php': [[1, 95]],
  'backend/app/Modules/IAM/Models/User.php': [[1, 109]],
  'backend/app/Modules/IAM/Models/UserRole.php': [[1, 72]],
  'backend/app/Modules/IAM/Authorization/AssignedRunAuthority.php': [[1, 178]],
  'backend/app/Modules/IAM/Authorization/AssignedCaseAuthority.php': [[1, 267]],
  'backend/app/Modules/IAM/Authorization/EloquentElevationGrantDirectory.php': [[1, 36]],
  'backend/app/Modules/IAM/Authorization/PermissionProjection.php': [[1, 875]],
  'backend/app/Modules/IAM/Services/RoleAuthorizationService.php': [[52, 171], [300, 400]],
  'backend/app/Modules/IAM/Services/RoleAdminService.php': [[650, 795]],
  'backend/app/Modules/IAM/Services/UserRoleBindingService.php': [[144, 283]],
  'backend/app/Modules/IAM/Services/SessionManager.php': [[1, 347]],
  'backend/app/Modules/IAM/Services/MfaPolicy.php': [[1, 65]],
  'backend/app/Modules/IAM/Services/FieldPolicyService.php': [[1, 146]],
  'backend/app/Modules/IAM/Services/BreakGlassService.php': [[1, 236]],
  'backend/app/Modules/IAM/Services/LoginService.php': [[1, 35]],
  'backend/app/Modules/IAM/Services/PasswordHasher.php': [[1, 44]],
  'backend/app/Modules/IAM/Services/MfaService.php': [[1, 181]],
  'backend/app/Modules/IAM/Services/WebAuthnService.php': [[1, 160]],
  'backend/app/Modules/IAM/Services/TotpService.php': [[1, 160]],
  'backend/app/Modules/IAM/Http/Controllers/BreakGlassController.php': [[1, 80]],
  'backend/app/Modules/IAM/Http/Controllers/AuthController.php': [[1, 364]],
  'backend/app/Modules/IAM/Http/Controllers/MfaController.php': [[1, 266]],
  'backend/app/Modules/IAM/Http/Controllers/UserAdminController.php': [[1, 605]],
  'backend/app/Modules/IAM/Http/Middleware/RequireMfaEnrollment.php': [[1, 57]],
  'backend/app/Modules/IAM/Http/Middleware/RequireMfaStepUp.php': [[1, 46]],
  'backend/app/Modules/IAM/Http/Middleware/VerifyCsrfHeader.php': [[1, 54]],
  'backend/app/Modules/Workflow/Authorization/EloquentCaseMembershipDirectory.php': [[1, 88]],
  'backend/app/Modules/Payroll/Authorization/EloquentPayrollRunMembershipDirectory.php': [[1, 89]],
  'frontend/src/authorization/uiBusinessPermission.ts': [[1, 24]],
  'frontend/src/router/index.ts': [[1, 157]],
  'frontend/src/stores/session.ts': [[1, 287]],
  'frontend/src/api/http.ts': [[1, 160]],
  'backend/app/Modules/Time/Http/Controllers/AttendanceClosingController.php': [[1, 85], [149, 159]],
  'backend/app/Modules/Time/Services/TimeFactVersionService.php': [[240, 283]],
};
const ownReviewByPath = new Map(manualReviews.map((f) => [f.path, f]));
if (ownReviewByPath.size !== 39) throw new Error('Personal 39-file ledger has duplicate paths');
for (const f of manualReviews) {
  const bytes = fs.readFileSync(path.join(root, f.path));
  const lines = bytes.toString('utf8').split(/\r?\n/);
  const count = lines.length - (lines.at(-1) === '' ? 1 : 0);
  if (sha(bytes) !== f.sha256 || count !== f.lines) throw new Error(`Personal observation drift: ${f.path}`);
  if (review[f.path]) throw new Error(`Personal ledger unexpectedly overlaps prior coverage: ${f.path}`);
  review[f.path] = f.observed_line_ranges;
}
const modelSemantics = {
  'backend/app/Modules/IAM/Models/AuthEvent.php': 'Append-only security-event definition with model update/delete protection; SecurityEventService is the owner writer. Metadata is not proof that arbitrary query-builder mutations are impossible.',
  'backend/app/Modules/IAM/Models/AuthorityBinding.php': 'Persisted principal/capability/anchor/profile/validity/generation and role-source lineage. A row alone is not a live grant: evaluators additionally check current user, generation, revocation, source and concrete scope.',
  'backend/app/Modules/IAM/Models/BreakGlassGrant.php': 'Requester, distinct approver, temporary scope, expiry and revocation record. The model supplies no approval workflow or MFA proof; BreakGlassService and the live elevation directory own those decisions.',
  'backend/app/Modules/IAM/Models/Capability.php': 'Published code-owned capability identity, allowed anchors, field ceiling, state and version metadata. ACTIVE publication must intersect the compiled catalog; database-only capability rows cannot create code authority.',
  'backend/app/Modules/IAM/Models/DataScopePolicy.php': 'Legacy/single-company data-scope metadata. It is not a second arbitrary-SQL evaluator and cannot replace concrete role-grant anchors or owning-record authorization.',
  'backend/app/Modules/IAM/Models/FieldPolicy.php': 'Persisted field tightening policy metadata, not a broad grant. Declared sensitivity and same-row effective binding profile remain authoritative in FieldPolicyService and FieldSet.',
  'backend/app/Modules/IAM/Models/IamCatalogPublicationGuard.php': 'Singleton catalog-publication lock record used by the canonical writer transaction. Acquiring or possessing this row does not confer page or action authority.',
  'backend/app/Modules/IAM/Models/IamCatalogRevision.php': 'Version/digest/publication metadata for catalog snapshots. Immutable-history wording is a contract, not a substitute for checking the owning publication writer and migrations.',
  'backend/app/Modules/IAM/Models/IamPage.php': 'Published page/directory/route/component/read relationships with independent menu visibility. Protected account/workspace/terminal/system-page identities do not imply business action or object grants.',
  'backend/app/Modules/IAM/Models/IamPageAction.php': 'Page-owned exact action/API/capability declaration with state/configuration metadata. It must match compiled action identity and does not execute an API or authorize a row by itself.',
  'backend/app/Modules/IAM/Models/IamUiPermission.php': 'Published permission key, owning page and operation list. Exact UI-operation projection is independent from page/menu and API capability; custom-source behavior needs the owner contract.',
  'backend/app/Modules/IAM/Models/LoginAttempt.php': 'Authentication-throttling attempt/window/lock metadata. No account provisioning or permission is inferred from an attempt row.',
  'backend/app/Modules/IAM/Models/MfaFactor.php': 'User-owned factor and confirmation/challenge/options metadata; secret/public-key material is hidden from ordinary serialization. Verification and single-use challenge enforcement remain service responsibilities.',
  'backend/app/Modules/IAM/Models/RecoveryCode.php': 'User-owned hashed recovery-code record with consumption timestamp; code hash is hidden. The MFA service, not the definition, must atomically prevent replay.',
  'backend/app/Modules/IAM/Models/Role.php': 'Code-keyed role status/kind/expiry/version definition and relations. Protection is explicit protected kind or SUPER_ADMIN; a role label is neither a user binding nor a wildcard grant.',
  'backend/app/Modules/IAM/Models/RoleCapability.php': 'Role-level capability declaration, FIXED or DYNAMIC anchor shape and profile. Saving fills an empty anchor_key from anchor_id or zero; planner/evaluator still validate identity and live source.',
  'backend/app/Modules/IAM/Models/RolePage.php': 'Role-to-page access assignment only. It cannot imply menu visibility, action permission, API access, fields or employee scope.',
  'backend/app/Modules/IAM/Models/RoleUiPermission.php': 'Role-to-exact UI permission/operations assignment with page ownership. It is not an API capability binding and must remain separate from navigation.',
  'backend/app/Modules/IAM/Models/Session.php': 'Server-session definition stores token and CSRF hashes, hidden from ordinary serialization, with idle/absolute expiry, revocation and generation. SessionManager owns issuance/validation; no raw credential was inspected.',
  'backend/app/Modules/IAM/Models/User.php': 'Explicit IAM account with hidden password hash and nullable employee/person link. ACTIVE/auth_version and confirmed-MFA timestamp are security facts; creating an employee never creates this account automatically.',
  'backend/app/Modules/IAM/Models/UserRole.php': 'Historical role assignment with generation, state, revocation, UTC-day validity and stable generated ULID binding_key. UserRoleBindingService is the canonical replacement writer; membership is not authority until projected.',
};
const sourceFiles = [...sourcePaths].sort().map((relative) => {
  const bytes = fs.readFileSync(path.join(root, relative));
  const text = bytes.toString('utf8');
  const lines = text.split(/\r?\n/);
  const lineCount = lines.length - (lines.at(-1) === '' ? 1 : 0);
  const ranges = (review[relative] ?? []).map(([a, b]) => [a, Math.min(b, lineCount)]).filter(([a, b]) => a <= b);
  const covered = new Set(ranges.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)));
  const functions = [...text.matchAll(/(?:function\s+|(?:public|private|protected)\s+(?:static\s+)?function\s+)([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => ({ name: m[1], line: text.slice(0, m.index).split('\n').length }));
  const securitySites = lines.flatMap((line, i) => /(?:authoriz|auth_version|constrain\(|allows\(|permits\(|assert[A-Z]|capability:|menu_visible|field_profile|mfa\.|SELF|MANAGED|COMPANY|CASE|PAYROLL_RUN)/.test(line) ? [i + 1] : []);
  return { path: relative, sha256: sha(bytes), bytes: bytes.length, lines: lineCount, machine_full_byte_read: true,
    machine_semantic_extraction: 'Function names and security-callsite line numbers only; generated PHP catalogs additionally normalized without Laravel.',
    human_review: lineCount === 0 ? 'NOT_APPLICABLE_EMPTY_DIRECTORY_MARKER' : covered.size === lineCount ? 'FULL_OBSERVED' : covered.size ? 'PARTIAL_OBSERVED' : 'NOT_FULLY_REVIEWED',
    observed_line_ranges: ranges, observed_line_count: covered.size,
    human_semantic_note: ownReviewByPath.get(relative)?.semantic_summary ?? modelSemantics[relative] ?? null,
    collaborator_review: relative.startsWith('frontend/src/modules/platform/') ? 'frontend-inventory reviews separately; not counted as this agent full review' : null,
    generated: /\.generated\.php$|\/generated\//.test(relative), functions, security_callsite_lines: securitySites,
    status: 'NOT_TESTED' };
});
const sourceByPath = new Map(sourceFiles.map((f) => [f.path, f]));
const generatedByPath = new Map(generatedDefinitionReviews.map((f) => [f.path, f]));
const peerInputs = [
  { name: 'grant-review.json', expected_sha256: '6569fcb8414e4b6a3be44e3dcf09403b6a28e44e5a29e203e9f81871acb6e53e', expected_files: 23, expected_raw_full: 23 },
  { name: 'console-review.json', expected_sha256: '8b28fdacda8b15b0cc819b6ffc1d26d6fb3024328e0a4290345e9ec1d08d819c', expected_files: 14, expected_raw_full: 13 },
].map((p) => {
  const bytes = fs.readFileSync(path.join(out, p.name));
  if (sha(bytes) !== p.expected_sha256) throw new Error(`Peer artifact drift: ${p.name}`);
  const document = JSON.parse(bytes);
  if (document.files.length !== p.expected_files || document.files.filter((f) => f.full_observed).length !== p.expected_raw_full) throw new Error(`Peer coverage shape drift: ${p.name}`);
  return { ...p, document, sha256: sha(bytes) };
});
const peerByPath = new Map();
for (const p of peerInputs) for (const f of p.document.files) {
  const original = sourceByPath.get(f.path);
  if (!f.path.startsWith('backend/app/Modules/IAM/') || !original || peerByPath.has(f.path)) throw new Error(`Peer scope/duplicate error: ${f.path}`);
  if (original.sha256 !== f.sha256 || original.lines !== f.line_count) throw new Error(`Peer source drift: ${f.path}`);
  if (original.human_review === 'FULL_OBSERVED') throw new Error(`Peer must not be counted as personal FULL: ${f.path}`);
  if (f.full_observed && JSON.stringify(f.observed_ranges) !== JSON.stringify([[1, f.line_count]])) throw new Error(`Peer raw range error: ${f.path}`);
  if (!f.full_observed && !(f.path.endsWith('/SeedDemoCommand.php') && f.review_mode === 'DEFINITION_CONTRACT_REVIEW' && f.definition_contract_observed && JSON.stringify(f.definition_contract_ranges) === JSON.stringify([[1, f.line_count]]))) throw new Error(`Peer definition mode error: ${f.path}`);
  peerByPath.set(f.path, { ...f, reviewer: p.document.reviewer, artifact: p.name, artifact_sha256: p.sha256 });
}
for (const f of generatedDefinitionReviews) {
  const original = sourceByPath.get(f.path);
  if (!original || original.sha256 !== f.sha256 || original.lines !== f.lines || !hasPureReturnArrayShape(fs.readFileSync(path.join(root, f.path), 'utf8'))) throw new Error(`Generated definition provenance/shape error: ${f.path}`);
  for (const caller of f.personally_reviewed_callers) if (sourceByPath.get(caller)?.human_review !== 'FULL_OBSERVED') throw new Error(`Generated personal caller unread: ${caller}`);
  for (const caller of f.collaborator_callers) if (!peerByPath.get(caller.path)?.full_observed || peerByPath.get(caller.path)?.artifact !== caller.artifact) throw new Error(`Generated peer caller unread: ${caller.path}`);
}
const semanticFiles = sourceFiles.filter((f) => f.path.startsWith('backend/app/Modules/IAM/')).map((f) => {
  const base = { path: f.path, sha256: f.sha256, lines: f.lines, personal_human_review: f.human_review, runtime_status: 'NOT_TESTED' };
  const peer = peerByPath.get(f.path);
  const generated = generatedByPath.get(f.path);
  if (f.lines === 0) return { ...base, reviewer: 'iam-inventory', mode: 'NOT_APPLICABLE_EMPTY_DIRECTORY_MARKER', semantic_complete: true, raw_literal_full_observed: false, semantic_summary: 'Empty directory marker; no executable source or declaration.' };
  if (f.human_review === 'FULL_OBSERVED') return { ...base, reviewer: 'iam-inventory', mode: 'PERSONAL_FULL_OBSERVED', semantic_complete: true, raw_literal_full_observed: true, observed_line_ranges: f.observed_line_ranges, semantic_summary: f.human_semantic_note ?? 'Personally reviewed raw source recorded in the original coverage map; auth/session/evaluator/planner/contract/controller boundaries are represented in permission-matrix.json, scope-matrix.json, cases.json and summary.json. This is source coverage, not runtime evidence.' };
  if (peer) return { ...base, reviewer: peer.reviewer, mode: peer.full_observed ? 'COLLABORATOR_FULL_OBSERVED' : 'COLLABORATOR_DEFINITION_CONTRACT_REVIEW', semantic_complete: true, raw_literal_full_observed: peer.full_observed, collaborator_artifact: peer.artifact, collaborator_artifact_sha256: peer.artifact_sha256, observed_line_ranges: peer.observed_ranges, definition_contract_ranges: peer.definition_contract_ranges ?? [], semantic_summary: peer.semantic_summary, methods_checked: peer.methods_checked, limitations: peer.limitations ?? 'Peer raw FULL is independently hash/range verified and attributed, never counted as personal FULL.' };
  if (generated) return { ...base, reviewer: 'iam-inventory', mode: 'PERSONAL_DEFINITION_AND_CALLER_REVIEW', semantic_complete: true, raw_literal_full_observed: false, observed_line_ranges: [], semantic_summary: generated.semantic_summary, definition_artifact: 'generated-definition-review.json' };
  return { ...base, reviewer: null, mode: 'SEMANTIC_REVIEW_INCOMPLETE', semantic_complete: false, raw_literal_full_observed: false };
});
const semanticCounts = semanticFiles.reduce((a, f) => (a[f.mode] = (a[f.mode] ?? 0) + 1, a), {});
const semanticUnread = semanticFiles.filter((f) => !f.semantic_complete).map((f) => f.path);
if (semanticFiles.length !== 149 || semanticUnread.length || semanticCounts.PERSONAL_FULL_OBSERVED !== 108 || semanticCounts.COLLABORATOR_FULL_OBSERVED !== 36 || semanticCounts.PERSONAL_DEFINITION_AND_CALLER_REVIEW !== 3 || semanticCounts.COLLABORATOR_DEFINITION_CONTRACT_REVIEW !== 1 || semanticCounts.NOT_APPLICABLE_EMPTY_DIRECTORY_MARKER !== 1) throw new Error(`IAM semantic closure mismatch: ${JSON.stringify(semanticCounts)} unread=${semanticUnread.length}`);
const semanticByPath = new Map(semanticFiles.map((f) => [f.path, f]));
const normPath = (p) => `/${String(p).replace(/^\/+/, '')}`.replace(/\{[^}]+\}/g, '{id}').replace(/:[A-Za-z_]\w*/g, '{id}');
const routeRows = (rows) => rows.flatMap((route) => String(route.method).split('|').map((method) => {
  const gates = (route.middleware ?? []).filter((m) => m.startsWith('capability:')).map((m) => {
    const [code, anchor_type = 'SELF', parameter = null] = m.slice('capability:'.length).split(',');
    return { code, anchor_type, parameter, feature_only: anchor_type === 'SELF' && parameter === null };
  });
  return { method, path: `/${String(route.uri).replace(/^\/+/, '')}`, action: route.action, middleware: route.middleware, capability_gates: gates };
}));
const actualRoutes = routeRows(runtimeRoutes);
const localOperations = routeRows(localRoutes);
const capabilities = compiled.capabilities.slice().sort((a, b) => a.code.localeCompare(b.code));
const capByCode = new Map(capabilities.map((c) => [c.code, c]));
const apiRegistrations = [...compiled.registered_resources.api_capabilities, ...compiled.registered_resources.service_apis];
const apisFor = (code) => {
  const declared = apiRegistrations.filter((x) => x.capability_codes.includes(code)).map((x) => x.api);
  const guarded = actualRoutes.filter((r) => r.capability_gates.some((g) => g.code === code));
  return { registered_apis: [...new Set(declared)].sort(), runtime_guarded_operations: guarded,
    primary_read_only_probe: guarded.find((r) => r.method === 'GET') ? `${guarded.find((r) => r.method === 'GET').method} ${guarded.find((r) => r.method === 'GET').path}` : null,
    warning: 'A registered API relation is not an executable grant; use actual route middleware plus owning controller object scope.' };
};
const runtimeRoles = (runtime?.db?.roles ?? []).map((r) => ({ code: r.code, status: r.status, protected: r.code === 'SUPER_ADMIN' }));
const runtimeGrants = (runtime?.db?.roleCapabilities ?? []).map((g) => ({ role_code: g.role_code, capability_code: g.capability_code, anchor_type: g.anchor_type, anchor_mode: g.anchor_mode, anchor_key: g.anchor_key, anchor_id: g.anchor_id, field_profile: g.field_profile }));
const roleDeclarationsFor = (code) => compiled.roles.flatMap((r) => r.grants.filter((g) => g.capabilityCode === code || g.capabilityCode === '*').map((g) => ({ role_code: r.code, capability: g.capabilityCode, anchor_type: g.anchorType, field_profile: g.fieldProfile, wildcard: g.capabilityCode === '*' })));
const pages = compiled.registered_pages.slice().sort((a, b) => a.page_code.localeCompare(b.page_code));
const pageByCode = new Map(pages.map((p) => [p.page_code, p]));
const actions = Object.values(compiled.page_actions).flat().sort((a, b) => `${a.pageCode}:${a.key}`.localeCompare(`${b.pageCode}:${b.key}`));
const uiPairs = compiled.ui_business_permissions.rows.slice().sort((a, b) => `${a.permission_key}:${a.operation_key}`.localeCompare(`${b.permission_key}:${b.operation_key}`));
const actorFor = (code) => ['account', 'workspace'].includes(code) ? 'authenticated_account_actor_only' : ['login', 'forbidden', 'not-found'].includes(code) ? 'public_or_terminal' : 'management_actor';
const subjectFor = (code) => ['account', 'workspace', 'login', 'forbidden', 'not-found'].includes(code) ? 'none_or_own_session' : /detail|by-id|workflow|payroll/.test(code) ? 'explicit_domain_record_or_derived_employee_subject' : 'explicit_managed_employee_or_domain_record';
const capabilitySubject = (c) => c.code === 'iam.session.manage' ? 'own_account_or_own_session; no employee subject required' : c.code.startsWith('iam.user.') ? 'explicit_target_iam_account_not_actor_employee' : c.code.startsWith('iam.') ? `explicit_${c.resource}_identity_or_catalog_record` : c.code.startsWith('workflow.') ? 'explicit_case_and_owning_employee_subject; requester/represented_actor separate' : c.code.startsWith('payroll.') ? 'explicit_payroll_run_or_payslip_employee_subject' : `explicit_${c.resource}_domain_record_or_employee_subject`;
const allow = '有效服务端会话/当前auth_version；ACTIVE能力；至少一条当前有效且覆盖目标的实际binding；相应发布页/精确UI操作/动作；范围与字段及对象SoD逐层成立，业务前置条件满足。';
const deny = '匿名、账户禁用、陈旧auth_version、无匹配有效binding、能力或所属页未ACTIVE、对象超范围、字段超档或对象SoD冲突均不得取得该操作/数据；菜单可见、角色名称和拥有页面均不得替代授权。';
const capabilityRows = capabilities.map((c) => ({ ...c, actor: c.code === 'iam.session.manage' ? 'authenticated_account_actor_only' : 'management_actor',
  subject: capabilitySubject(c),
  template_grant_declarations: roleDeclarationsFor(c.code),
  runtime_role_grant_declarations: runtimeGrants.filter((g) => g.capability_code === c.code || g.capability_code === '*'),
  ...apisFor(c.code), allow_expectation: c.code === 'iam.session.manage' ? '合法当前会话的内在SELF权限，无需员工链接或角色业务SELF；仅本人账号/会话安全。' : allow,
  deny_expectation: c.code === 'iam.session.manage' ? '匿名/失效会话拒绝；本人权限不能撤销或管理另一账户的会话。' : deny,
  declared_anchor_shapes_are_not_runtime_grants: true, effective_actor_grants_status: 'NOT_TESTED', status: 'NOT_TESTED',
}));
const roleRows = compiled.roles.map((r) => ({ code: r.code, name: r.name, purpose: r.purpose,
  code_owned_template_grants: r.grants, template_grant_count: r.grants.length,
  compiled_page_assignment: compiled.role_page_assignments[r.code],
  runtime_catalog: runtimeRoles.find((x) => x.code === r.code) ?? null,
  runtime_grant_declarations: runtimeGrants.filter((x) => x.role_code === r.code),
  runtime_actor_assignments: 'NOT_READ; count-only evidence is not an effective actor grant',
  expected_allow: '只允许当前实际绑定范围内的具体能力；模板/标签不等于runtime有效权限。',
  expected_deny: '模板未声明的能力不得从角色名或菜单推断；实际多角色/临时binding需另核对。',
  notes: r.code === 'SUPER_ADMIN' ? ['唯一受保护COMPANY wildcard模板；真实有效绑定仍需验证；对象SoD和最后可恢复管理员不被角色标签豁免。'] : r.code === 'EMPLOYEE' ? ['账号安全兼容模板；SeedRolePresetsCommand明确跳过自动创建；没有业务自助门户，runtime缺此角色为NA而非缺陷。'] : r.code === 'SYSTEM_ADMIN' ? ['普通可编辑角色，无wildcard；遗留coarse manage不能替代新细粒度route gate。'] : [], status: 'NOT_TESTED' }));
const pageRows = pages.map((p) => ({ ...p, actor: actorFor(p.page_code), subject: subjectFor(p.page_code),
  assignable: compiled.assignable_page_codes.includes(p.page_code),
  compiled_roles_declaring_page: compiled.roles.filter((r) => compiled.role_page_assignments[r.code]?.pages.includes(p.page_code)).map((r) => r.code),
  frontend_source: frontendPages.find((f) => f.page_code === p.page_code)?.source_file ?? null,
  runtime_publication: (runtime?.db?.pages ?? []).filter((x) => x.page_code === p.page_code).map((x) => ({ page_code: x.page_code, state: x.state, node_type: x.node_type, menu_visible: x.menu_visible })),
  page_allow: p.required_read_code === 'public' ? '公共/终止路由按其路由合同可达，不授业务权限。' : 'ACTIVE发布页面；当前服务器投影的page grant或精确UI拥有页；内在account/workspace按账号安全合同处理。',
  page_deny: '未发布/非ACTIVE/无当前page投影不得进入；页面许可不授动作或对象数据。',
  menu_allow: '已获页面访问且menu_visible与父菜单链允许时显示；菜单仅展示。',
  menu_deny: 'menu_visible=false仅隐藏，不收回有效深链访问；可见菜单也不授页面/动作。', status: 'NOT_TESTED' }));
const actionRows = actions.map((a) => ({ ...a, actor: actorFor(a.pageCode), subject: subjectFor(a.pageCode),
  capability_exists: capByCode.has(a.capability),
  runtime_route: actualRoutes.filter((r) => `${r.method} ${normPath(r.path)}` === String(a.api).replace(/\{[^}]+\}/g, '{id}')),
  template_roles_declaring_capability: roleDeclarationsFor(a.capability),
  allowed_expectation: 'ACTIVE页面/动作关系+精确action key投影+实际action capability+具体对象scope/字段/SoD成立；页面read或兄弟动作不代替。',
  denied_expectation: '只有page/menu/read grant或未知/未发布action、缺精确能力/超scope时按钮不可用且直接API仍拒绝。', status: 'NOT_TESTED' }));
const scopeRules = {
  SELF: { allow: '仅绑定actor自己的employment；iam.session.manage仅自身会话/账号且不要求employment。', deny: '另一employee/account不是SELF；无员工链接不生成业务SELF；不新增员工自助门户。', id: 'must_be_null', actor_subject: 'separate; account security is actor-only', product_na_business_self: true },
  MANAGED: { allow: '当前日期People目录中actor实际管理的employee集合。', deny: '非下属/已解除管理关系/仅职位标签不得匹配。', id: 'must_be_null', actor_subject: 'management_actor != managed_employee' },
  ORG_UNIT: { allow: '实际存在且等于binding.anchor_id的组织单元。', deny: '另一组织/缺anchor_id/不存在组织拒绝；不能只比anchor类型。', id: 'positive_org_unit_id', actor_subject: 'explicit_department_of_subject_or_record' },
  ORG_SUBTREE: { allow: '真实binding.anchor_id及组织目录声明后代，当前业务日期。', deny: '兄弟/不相关组织/变更后离开子树拒绝；不自造SQL范围。', id: 'positive_root_org_unit_id', actor_subject: 'explicit_employee_record_org' },
  COMPANY: { allow: '单公司实例显式COMPANY grant且anchor_id=null。', deny: '无COMPANY grant不能由普通角色标签推断全公司；不构造租户隔离功能。', id: 'must_be_null', actor_subject: 'management_actor and employee subject stay separate', tenant_isolation: 'NA_SINGLE_COMPANY_NOT_DEFECT' },
  CASE: { allow: '普通具体cap固定CASE的allows/fields走真实成员目录；wildcard固定CASE仍按row ID但本层不额外成员判断，owner当前node/task/SoD独立；constrain只过滤case_id。动态assigned_case需有效声明∩真实当前任务。', deny: '另一CASE、缺id、动态无当前任务/转交撤回关闭、过期撤权、自审拒绝；不可把feature permits或列表过滤当当前任务写权限。', id: 'positive_case_id_or_explicit_dynamic_marker', actor_subject: 'case subject explicit; actor and represented actor both checked' },
  PAYROLL_RUN: { allow: '真实run id和capability-specific当前成员；assigned_run动态声明∩批次角色展开。', deny: '另一run、缺id、只有prepare成员却要求approve/publish、自审批或不符状态拒绝。', id: 'positive_payroll_run_id_or_explicit_dynamic_marker', actor_subject: 'run actor separate from payslip employee subject' },
};
const scopeRows = capabilities.flatMap((c) => c.anchorTypes.map((anchor) => ({ capability: c.code, anchor_type: anchor, ...scopeRules[anchor],
  recognized_code_shape: true, field_profile_ceiling: c.fieldProfileMax,
  applicability: anchor === 'SELF' && c.code !== 'iam.session.manage' ? 'NA_EMPLOYEE_SELF_SERVICE; legacy code shape, not an active product grant' : 'APPLICABLE_WHEN_EFFECTIVE_BINDING_AND_SYNTHETIC_FIXTURE_EXIST',
  concrete_binding_validation_status: 'NOT_TESTED', status: 'NOT_TESTED' })));
const forbiddenScopeRows = capabilities.flatMap((c) => compiled.anchors.filter((anchor) => !c.anchorTypes.includes(anchor)).map((anchor) => ({ capability: c.code, anchor_type: anchor,
  expected: '能力编译定义未声明此anchor；新增/替换role grant校验拒绝，代码识别该anchor本身不授此能力。', status: 'NOT_TESTED' })));
const roleCapabilityMatrix = compiled.roles.flatMap((role) => capabilities.map((c) => {
  const grants = role.grants.filter((g) => g.capabilityCode === c.code || g.capabilityCode === '*');
  const published = runtimeGrants.filter((g) => g.role_code === role.code && (g.capability_code === c.code || g.capability_code === '*'));
  return { role_code: role.code, capability: c.code, actor: c.code === 'iam.session.manage' ? 'authenticated_account_actor_only' : 'management_actor', subject: capabilitySubject(c),
    template_declaration: grants.length ? 'DECLARED_POTENTIAL_ALLOW' : c.code === 'iam.session.manage' ? 'INTRINSIC_CURRENT_SESSION' : 'NOT_DECLARED_NO_INFERENCE',
    template_grants: grants, runtime_role_declarations: published,
    allowed: grants.length ? '该模板单独绑定只有在实际LIVE grant、具体scope、日期/profile与route/object合同成立时才可能允许；声明不是actor授权证据。' : c.code === 'iam.session.manage' ? '合法当前服务端session的本人账号安全不需角色声明。' : '本模板不提供此能力；其它独立有效role/binding存在时必须另核对，不从本角色标签推权。',
    denied: '仅此模板且无matching有效binding时不得执行该业务能力；menu/page/UI不能补授权；只使用父级已批准的隔离合成binding，不扩大真实账户或永久权限。', status: 'NOT_TESTED' };
}));
const fieldRows = Object.entries(compiled.sensitive_fields).sort(([a], [b]) => a.localeCompare(b)).map(([key, profile]) => ({ field_key: key, declared_sensitivity: profile,
  allowed_expectation: '仅覆盖当前row的有效binding可贡献档位；字段policy只收紧；未知字段默认隐藏；字段显示不授export/filter/sort。',
  denied_expectation: '不能拿另一scope上的高档位提升当前row；低档位不泄露敏感值；P3无filter/export；P1/P2按FieldSet遮蔽，敏感访问只审计字段名。',
  implementation_notes: 'FieldSet允许restrictedVisible的P3持有人看到P3真实值，但仍不可filter/export；不能简单写成所有P3永不显示。', status: 'NOT_TESTED' }));
const permissionEntries = [
  ...capabilityRows.map((c) => ({ id: `CAP:${c.code}`, layer: 'action_capability', permission: c.code, actor: c.actor, subject: c.subject, capability: c.code, scopes: c.anchorTypes, field_ceiling: c.fieldProfileMax, api: apisFor(c.code), template_declarations: c.template_grant_declarations, runtime_role_declarations: c.runtime_role_grant_declarations, allowed: c.allow_expectation, denied: c.deny_expectation, status: 'NOT_TESTED' })),
  ...pageRows.map((p) => ({ id: `PAGE:${p.page_code}`, layer: 'page', permission: p.page_code, actor: p.actor, subject: p.subject, capability: p.required_read_code, api: p.required_apis, allowed: p.page_allow, denied: p.page_deny, status: 'NOT_TESTED' })),
  ...pageRows.filter((p) => p.menu !== null && p.menu !== undefined).map((p) => ({ id: `MENU:${p.page_code}`, layer: 'menu_visible', permission: p.page_code, actor: p.actor, subject: p.subject, capability: 'NOT_AN_AUTHORIZATION_GRANT', api: [], allowed: p.menu_allow, denied: p.menu_deny, status: 'NOT_TESTED' })),
  ...actionRows.map((a) => ({ id: `ACTION:${a.pageCode}:${a.key}`, layer: 'page_action', permission: a.key, page_code: a.pageCode, actor: a.actor, subject: a.subject, capability: a.capability, scopes: a.anchorTypes, field_ceiling: a.fieldProfileMax, api: [a.api], allowed: a.allowed_expectation, denied: a.denied_expectation, status: 'NOT_TESTED' })),
  ...uiPairs.map((u) => ({ id: `UI:${u.permission_key}:${u.operation_key}`, layer: 'ui_business_operation', permission: `${u.permission_key}:${u.operation_key}`, page_code: u.page_code, actor: actorFor(u.page_code), subject: subjectFor(u.page_code), capability: 'EXACT_SERVER_PROJECTED_UI_PAIR; DOES_NOT_REPLACE_API_CAPABILITY', api: pageByCode.get(u.page_code)?.required_apis ?? [], allowed: '当前服务器投影恰含permission_key与operation_key；read不隐含create/update/delete等兄弟operation。', denied: '零UI grant/仅兄弟operation/未ACTIVE定义应隐藏或禁用，直接API还需其capability及scope；不可因空数组判允许。', status: 'NOT_TESTED' })),
  ...fieldRows.map((f) => ({ id: `FIELD:${f.field_key}`, layer: 'field', permission: f.field_key, actor: 'management_actor', subject: 'current_covered_resource_row', capability: 'resource operation capability plus row-covered profile', scopes: 'SAME_COVERED_BINDING', field_ceiling: f.declared_sensitivity, api: 'OWNING_RESOURCE_READ/FILTER/SORT/EXPORT', allowed: f.allowed_expectation, denied: f.denied_expectation, status: 'NOT_TESTED' })),
];
const cases = [];
function add(category, target, expectation, extra = {}) {
  cases.push({ case_id: `TC26-IAM-${String(cases.length + 1).padStart(4, '0')}`, category, target,
    status: 'NOT_TESTED', actual_result: null, evidence: [], expected: expectation,
    execution_policy: 'Read-only first. Mutations require lead-approved synthetic fixtures and rollback plan; this inventory does not execute them.', ...extra });
}
for (const c of capabilityRows) {
  const probe = c.primary_read_only_probe;
  const detail = { capability: c.code, api_probe: probe, api_candidates: c.runtime_guarded_operations.map((r) => `${r.method} ${r.path}`),
    fixture_requirement: 'Use only lead-supplied synthetic actor and in-scope/out-of-scope objects; do not enumerate other accounts or employees.',
    routing_limitation: probe === null ? 'No GET probe with this exact capability gate; use the parent-approved isolated synthetic owner-command plan, not an inventory-agent execution.' : null };
  add('anonymous', c.code, '受保护操作无合法会话应401，不返回受限数据；登录/MFA-challenge等专用认证入口按独立合同，不误套匿名拒绝。', detail);
  add('correct_permission', c.code, c.allow_expectation, detail);
  add('insufficient_permission', c.code, c.deny_expectation, detail);
  add('disabled_account', c.code, '禁用actor的旧会话不得继续操作；下一请求401并撤销会话。', detail);
  add('disabled_capability', c.code, '能力非ACTIVE时feature拒绝或scope查询空集；旧投影/缓存不得恢复。', detail);
  add('revoked_binding', c.code, c.code === 'iam.session.manage' ? '撤销普通角色不收回合法会话内在账号安全；会话撤销后拒绝。' : '撤销binding/角色后旧授权不再有效；陈旧会话401，重新登录也不能获该操作。', detail);
  add('changed_authority', c.code, '权限变更触发当前auth_version代际重建；旧会话/缓存不可获得原能力或原scope/profile。', detail);
  add('expired_binding', c.code, 'valid_to日期首个无效UTC日拒绝；未来valid_from不得提前生效；临时role到期同样拒绝。', detail);
  add('multiple_roles', c.code, '当前有效binding按row范围并集；不跨row scope合并字段档位；一个失效role不得借另一个低档role保留权限。', detail);
}
for (const p of pageRows) {
  add('page_allowed', p.page_code, p.page_allow, { path: p.path, actor: p.actor, subject: p.subject });
  add('page_denied', p.page_code, p.page_deny, { path: p.path, applicability: p.required_read_code === 'public' || !p.assignable ? 'Public/intrinsic/terminal exceptions must follow own contract, not business page assignment.' : 'BUSINESS_PAGE' });
  if (p.menu !== null && p.menu !== undefined) {
    add('menu_hidden_deep_link', p.page_code, p.menu_deny, { path: p.path });
    add('menu_visible_no_grant', p.page_code, '仅可见菜单不得取得页面、精确UI操作、action或对象数据。', { path: p.path });
  }
}
for (const a of actionRows) {
  add('action_allowed', `${a.pageCode}:${a.key}`, a.allowed_expectation, { api: a.api, capability: a.capability });
  add('action_direct_api_denied', `${a.pageCode}:${a.key}`, a.denied_expectation, { api: a.api, capability: a.capability });
}
for (const u of uiPairs) {
  add('ui_exact_operation_allowed', `${u.permission_key}:${u.operation_key}`, '当前投影含精确pair时展示；后端能力、对象范围和业务状态仍独立校验。', { page_code: u.page_code });
  add('ui_empty_or_sibling_denied', `${u.permission_key}:${u.operation_key}`, '空UI grant/仅read或兄弟operation不得被空投影兼容分支允许；直接API不能借UI绕过capability。', { page_code: u.page_code });
}
for (const s of scopeRows) {
  if (s.anchor_type === 'SELF' && s.capability !== 'iam.session.manage') {
    add('scope_legacy_self_na', `${s.capability}:SELF`, '员工自助业务功能NA；代码识别SELF形状不是runtime授权或缺陷，不新增SELF业务grant来测试。', { applicability: 'NA_NO_EMPLOYEE_SELF_SERVICE', capability: s.capability });
  } else {
    add('scope_included', `${s.capability}:${s.anchor_type}`, s.allow, { capability: s.capability, anchor_type: s.anchor_type, actual_anchor_id_requirement: s.id });
    add('scope_excluded', `${s.capability}:${s.anchor_type}`, `${s.deny} 列表必须先SQL约束再分页/统计/导出；超范围对象不可通过直接URL。`, { capability: s.capability, anchor_type: s.anchor_type, expected_http_semantics: 'Object often 404; collection may 200 empty; absent feature grant 403. Match owning API contract.' });
  }
}
for (const s of forbiddenScopeRows) add('scope_unsupported_anchor', `${s.capability}:${s.anchor_type}`, s.expected, { capability: s.capability, anchor_type: s.anchor_type, execution_policy: 'Static design here; the parent has approved ordinary isolated synthetic IAM fixtures. No real-account or permanent broadening and no execution by this inventory agent.' });
for (const f of fieldRows) {
  for (const profile of compiled.field_profiles) add('field_profile', `${f.field_key}:${profile}`, `${f.allowed_expectation} ${f.denied_expectation}`, { field_key: f.field_key, binding_profile: profile, declared_sensitivity: f.declared_sensitivity, data_policy: 'Assert property presence/masking/metadata with synthetic values only; do not persist raw PII.' });
}
const globalCases = [
  ['normal_lifecycle', 'account.login-bootstrap-permissions-logout', '合法登录→当前权限投影→只读授权页→本人退出；退出旧会话不可复用；不把角色名称作为权限。'],
  ['normal_lifecycle', 'employee-without-account', '无IAM账户员工仍可由合适管理actor管理；创建/导入/转正不自动创建用户、密码、角色或会话。'],
  ['normal_lifecycle', 'management-subject-explicit', 'management命令必须明确subject或来自domain record；不默认actor自己的employment。'],
  ['normal_lifecycle', 'role.copy-edit-preview-disable-restore', '普通角色生命周期、页/UI/能力/成员在唯一写路径；preview无业务写入；状态变化重建代际；不触碰最后管理员。'],
  ['normal_lifecycle', 'role-authorization-atomic', '错误page/action关系、版本冲突或超过actor ceiling时全部回滚；合法整包更新一次重建/审计。'],
  ['normal_lifecycle', 'user-role-add-change-remove', '当前/历史binding分离；替换原子化、无重叠、日边界精确、撤销旧会话、一次代际更新。'],
  ['anti_escalation', 'actor-grant-ceiling', '普通授权actor不得授其不拥有的capability/更大真实scope/更高profile/更长有效期；manage标签不授权扩权。'],
  ['anti_escalation', 'unknown-capability-or-arbitrary-sql', '编译白名单外capability、动态key/anchor、任意SQL范围或身份字段改写均拒绝。'],
  ['anti_escalation', 'protected-super-admin', '只有受保护SUPER_ADMIN实际有效COMPANY wildcard；复制/改名/删除/覆盖普通角色不生成wildcard。'],
  ['availability', 'last-recoverable-admin', '任何禁用/移除/到期组合不得消灭最后ACTIVE、可登录且可恢复的真实超级管理员；并发锁保护，不进行实际破坏测试。'],
  ['field', 'cross-scope-profile-union', '部门A低profile + 部门B高profile只扩大对应row，不能用B档位读取A敏感字段。'],
  ['field', 'wildcard-code-ceiling', '核对wildcard P3与低capability ceiling的字段显示是否符合规范；不因源码推断已泄露。'],
  ['field', 'field-policy-tighten', 'policy只收紧；未知字段/放宽policy拒绝；P3 holder显示须审计且不得filter/sort/export。'],
  ['scope', 'list-total-pagination-export', 'SQL scope先于分页/排序/总数/统计/导出；不能前端过滤隐藏泄露其他row数量。'],
  ['authentication', 'session-idle-absolute', '普通30分钟idle/12小时absolute，privileged15分钟/8小时；slide不超过absolute，过期401。'],
  ['authentication', 'session-other-account', '本人内在session权限不能列举/撤销另一个账户session。'],
  ['authentication', 'session-token-storage', '只检查hash与安全属性/脱敏结果；不读取、记录、返回原始token、secret或凭证。'],
  ['authentication', 'csrf-header', '有会话无/错误X-CSRF unsafe请求419；正确CSRF不能代替capability/scope。'],
  ['authentication', 'password-change-offboarding', '密码变更、管理员重置、禁用、离职关联账户应失效旧session并更新代际；保留历史actor与employee资料。'],
  ['external_configuration', 'mfa-disabled-default', '配置默认关闭MFA不是缺陷；此配置下强制challenge场景不能假报PASS。'],
  ['external_configuration', 'mfa-enabled-enrollment-step-up', '只在lead提供已启用且合成MFA fixture时核对enrollment、15分钟step-up、challenge过期/重放；否则配置阻塞。'],
  ['external_configuration', 'webauthn-origin-rp', '仅在可用RP/origin/合成authenticator前置成立时测试；不改认证或依赖外部服务造PASS。'],
  ['break_glass', 'requester-approver-distinct', '同一用户自批拒绝；不同ID也须核对真实双人批准合同，不只存在ACTIVE ID。'],
  ['break_glass', 'approver-consent-and-authority', '严重候选只由lead在明确批准的合成账户验证；未得到approver实际批准不得取得请求者外的临时权限。'],
  ['break_glass', 'reason-mfa-duration-scope', '原因至少10字、请求者已确认MFA、30分钟边界、明确scope、audit/outbox；不能越scope或保留永久权。'],
  ['break_glass', 'revocation-expiry', '撤销/到期下一请求不使用grant；原会话不能在失效后持有elevation；对象SoD不豁免。'],
  ['sod', 'cumulative-warning-no-ack', '累积岗位冲突须acknowledge并审计；缺确认422而非把所有多角色硬禁用。'],
  ['sod', 'payroll-prepare-approve-publish-same-object', '同一工资批次preparer/reviewer不得自审批或发布；真实SUPER_ADMIN/wildcard不豁免对象SoD，预计409按合同。'],
  ['sod', 'workflow-requester-represented-self', 'requester与represented principal均不得自审批；持workflow.case.decide不替代实际node/task责任。'],
  ['sod', 'reopen-distinct-approver', 'reopen同对象双人控制、原因和旧状态有效；不能用高权限绕过批准。'],
  ['catalog', 'draft-disabled-retired', '页、能力、UI/action定义非ACTIVE无执行权限；缓存与老投影不得fail-open。'],
  ['catalog', 'publication-optimistic-concurrency', 'catalog_version/role version冲突拒绝并回滚；编译API/action whitelist不能被数据库随意扩展。'],
  ['catalog', 'catalog-db-failure', '核对PageActionCatalog hasPublishedCatalog异常fallback是否仅测试/迁移兼容，不将异常当未发布并扩大真实授权。'],
  ['frontend', 'permission-load-failure', 'bootstrap权限加载失败显示明确error，不能降级为空菜单假成功；旧用户投影应清空。'],
  ['frontend', 'empty-ui-action-gate', 'ActionGate空UI投影不能当true；零UI grant与尚未加载必须区分；后端直接API另测。'],
  ['cross_module_scope', 'time-company-month-closing-from-org-grant', 'ORG_UNIT/ORG_SUBTREE考勤manage/reopen不能借feature permits关闭/重开全公司月；仅lead另行批准的隔离合成月份可实测，否则BLOCKED，绝不POST当前关账。'],
  ['cross_module_scope', 'time-company-plus-org-union', '同能力COMPANY与ORG/MANAGED的并集应保持company不受有限数组/绑定排序收窄；用已获授权合成actor与只读GET对照，不扩大grant。'],
  ['mfa_contract', 'webauthn-http-payload-and-credential-proof', '已启用隔离MFA fixture的合法WebAuthn数据应符合HTTP合同并证明绑定credential/签名；当前code max32与clientDataJSON不一致需核对，默认off不视缺陷且不改配置。'],
  ['dynamic_scope', 'generic-user-task-is-not-assigned-case-whitelist', 'generic R26模板+USER pending task不能由HR_ADMIN/HR_SPECIALIST的DYNAMIC assigned_case自动展开；AssignedApprovalNode只接代码白名单，不能把该拒绝当generic审批算法失败。'],
  ['fixed_scope', 'generic-user-task-fixed-case-allowed', '父级已批准的合成普通role用workflow.case.decide、FIXED CASE、唯一本轮caseId、P1_INTERNAL，绑定真实pending USER actor后可进入owner审批规则；create不自动赋页/UI，directTask不要求adminoverride reason。'],
  ['fixed_scope', 'generic-user-task-fixed-case-other-id-denied', '相同合成actor的固定CASE id不能授权另一本轮CASE；日期/auth_version/ACTIVE状态成立也不得越对象，owner当前task/eligibility/SoD另控。'],
  ['cross_module_scope', 'workflow-admin-case-a-read-case-b', '已批准两本轮CASE，actor只持read CASE=A和admin CASE=A时GET已知B必须拒绝；不能把Bridge中admin名字折叠成全公司管理员。仅对明确合成IDs读，不枚举真实cases。'],
  ['cross_module_scope', 'workflow-admin-case-a-decide-case-b', 'actor有合法decide CASE=B但无B当前pending task、只有admin CASE=A时不得借reason>=10越对象管理B；APPROVE requester/represented SoD反证和B状态须独立核对，先只读再合成无effects闭环。'],
  ['not_applicable', 'tenant-saas-isolation', '单公司实例无租户/SaaS控制面：NA，不新建租户或当缺陷。'],
  ['not_applicable', 'employee-self-service-portal', '无员工业务SELF门户：NA，不恢复门户/创建员工账户以完成测试。'],
];
for (const [category, target, expectation] of globalCases) add(category, target, expectation, { prerequisite: /mfa|webauthn/.test(target) ? 'EXTERNAL_CONFIGURATION_OR_SYNTHETIC_FACTOR_REQUIRED; otherwise blocked, not PASS' : 'LEAD_APPROVED_SYNTHETIC_FIXTURE_REQUIRED' });
const hrTemplates = ['lifecycle.onboarding', 'lifecycle.probation_confirm', 'talent.requisition', 'notice.approval', 'talent.offer', 'talent.performance_appeal', 'employee.profile.change'];
const managerTemplates = ['leave.request', 'attendance.correction', 'travel.request', 'overtime.request', 'transfer.request', 'contract.renewal', 'onboarding.request', 'offboarding.request'];
for (const template of [...hrTemplates, ...managerTemplates]) {
  add('dynamic_assigned_case_allowed', template, '实际ACTIVE用户/role动态assigned_case声明∩明确注册template/node责任∩真实pending task∩当前CASE id，恰一合适候选后才允许；预任务候选不是执行权。', { authority_class: hrTemplates.includes(template) ? 'REGISTERED_ROLE_DOMAIN_RESPONSIBILITY' : 'REGISTERED_MANAGER_OF_SUBJECT_APPROVAL', capability: 'workflow.case.decide' });
  add('dynamic_assigned_case_denied', template, '仅角色标签/管理人关系、无真实pending task、不匹配template/node、另一case、自审/代理自审、多候选均不取得权；不扩大账户访问验证。', { capability: 'workflow.case.decide' });
}
for (const key of compiled.dynamic_anchor_keys) for (const condition of ['no_declaration', 'no_membership', 'different_real_id', 'reassigned', 'withdrawn_or_closed', 'role_revoked_or_expired']) add('dynamic_anchor_recovery', `${key}:${condition}`, '动态声明本身可做feature gate但不覆盖具体row；当前成员/任务/role/有效期改变后具体CASE/run权限立即失效；null marker不作通配全对象。');
const staticRisks = [
  { id: 'IAM-STATIC-01', status: 'UNVERIFIED', severity_candidate: 'HIGH_OR_CRITICAL_IF_UNCONSENTED_ELEVATION_REPRODUCES', title: 'Break-glass distinguishes approver IDs but no approver consent check observed', source: ['backend/app/Modules/IAM/Services/BreakGlassService.php:39-82', 'backend/app/Modules/IAM/Http/Controllers/BreakGlassController.php:21-66', 'backend/app/Modules/IAM/Auth/PrincipalResolver.php:58-64', 'backend/app/Modules/IAM/Authorization/EloquentElevationGrantDirectory.php:15-34'], observed: 'Actual route is mfa.step-up + intrinsic iam.session.manage,SELF. Controller accepts approver ID and directly activates; service checks distinct ACTIVE ID and requester confirmed MFA. Elevation directory exposes scope to requester OR approver; missing scope means wildcard. No approver actual confirmation observed.', uncertainty: 'No activation performed. Confirmed MFA, live grant ID and actual backend permission/object/field path must be tested against product two-person contract in safe isolated fixtures.', safe_validation: 'Lead only, own approved synthetic accounts, never select unrelated real approver or broaden access without approval; configuration/approval absence means BLOCKED.' },
  { id: 'IAM-STATIC-02', status: 'UNVERIFIED', severity_candidate: 'MEDIUM_UI_ONLY_UNLESS_API_AUTH_BYPASS_REPRODUCES', title: 'ActionGate empty UI projection compatibility may allow controls', source: ['frontend/src/components/ActionGate.vue:27-46'], observed: 'frontend-inventory observed an allow branch for empty uiBusinessPermissions on a UI-owned page.', uncertainty: 'Must distinguish actual zero grants vs fixture/no projection; UI visibility is not proof of API authorization.', safe_validation: 'Lead/frontend-inventory use own synthetic zero-UI-grant actor and nonempty read-only projection; compare exact operation display and direct API denial separately.' },
  { id: 'IAM-STATIC-03', status: 'UNVERIFIED', severity_candidate: 'FIELD_CONTRACT_DIFFERENCE', title: 'Field engine does not visibly re-clamp wildcard profile to concrete capability ceiling', source: ['backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php:422-477', 'backend/app/Modules/IAM/Services/RoleAdminService.php:689-696', 'backend/app/Shared/Authorization/FieldSet.php:149-177'], observed: 'Engine takes maximum profile only from row-covered matching bindings; ordinary role grant validation clamps to definition, but wildcard P3 merits a separate check.', uncertainty: 'No data leakage established. Restricted P3 visibility is explicitly implemented; compare concrete capability contract and protected-role semantics.', safe_validation: 'Assert synthetic property presence/masking only, without collecting sensitive values or adding wildcard grants.' },
  { id: 'IAM-STATIC-04', status: 'UNVERIFIED', severity_candidate: 'CONDITIONAL_FAIL_OPEN', title: 'Published-catalog detection catches DB exceptions and falls back to compiled actions', source: ['backend/app/Modules/IAM/Authorization/PageActionCatalog.php'], observed: 'hasPublishedCatalog catches Throwable and reports false; documented migration/test compatibility.', uncertainty: 'Healthy runtime catalog and independent route/page/capability checks may still deny; exception branch alone is not a vulnerability.', safe_validation: 'Do not break DB/container. Trace existing tests and ordinary current publication state; no failure injection without separate approval.' },
  { id: 'IAM-STATIC-05', status: 'UNVERIFIED', severity_candidate: 'LOW_METADATA_ONLY', title: 'Field-policy can_tighten flag appears inverted relative to rank semantics', source: ['backend/app/Modules/IAM/Services/FieldPolicyService.php:65-74', 'backend/app/Modules/IAM/Services/FieldPolicyService.php:138-143'], observed: 'Output uses effective/requested rank < declared rank although update permits only >= declared rank.', uncertainty: 'UI handling and intended can_tighten meaning need verification; core effectiveProfiles does not loosen.', safe_validation: 'Read-only field-policy metadata/UI inspection with current synthetic authorized actor; no policy mutation required.' },
  { id: 'IAM-STATIC-06', status: 'UNVERIFIED', severity_candidate: 'HIGH_CROSS_ORG_SCOPE_IF_REPRODUCED', title: 'Attendance company-month closing may accept an org-scoped feature grant', source: ['backend/app/Modules/Time/Http/Controllers/AttendanceClosingController.php:30-70', 'backend/app/Modules/Time/Http/Controllers/AttendanceClosingController.php:151-157', 'backend/app/Modules/Time/Services/TimeFactVersionService.php:248-269', 'backend/routes/api.php:728-737'], observed: 'Both compiled time.attendance.manage/reopen permit ORG_UNIT, ORG_SUBTREE and COMPANY. Published ATTENDANCE_SPECIALIST grants are ORG_SUBTREE/FIXED/P1. Actual POST closings/reopen use feature-only capability; controller permits forwards only actor ID/month or closing ID to company-wide facts.', uncertainty: 'Role-level declaration is not a live actor grant; before-runtime does not provide concrete anchor IDs. Backend Time agent traces full service/transaction/SoD path; no POST executed.', safe_validation: 'Only lead-approved isolated synthetic month and two explicit orgs. Do not close/reopen any current payroll-related month or alter grants; absent fixture means BLOCKED.' },
  { id: 'IAM-STATIC-07', status: 'UNVERIFIED', severity_candidate: 'MEDIUM_WRONGFUL_SCOPE_RESTRICTION_NOT_DATA_LEAK', title: 'Time capability scope union may replace COMPANY with later finite scope', source: ['backend/app/Modules/IAM/Auth/TimeActorBridge.php:105-124', 'backend/app/Modules/IAM/Authorization/PermissionProjection.php:384-396', 'backend/app/Modules/Time/Contracts/TimeActor.php:49-75'], observed: 'Already-present null COMPANY scope is overwritten by a later ORG/MANAGED list; null denotes all-company in TimeActor. Projection anchor sorting may put COMPANY before ORG. Time agent confirms list/count and company guard consume this shape.', uncertainty: 'No runtime comparison executed; expected effect is wrongful denial/narrow counts and order dependence, not privilege broadening.', safe_validation: 'Lead may use already-approved synthetic multi-role bindings and read-only GET against explicit inside/outside employees. No additional IAM grants or business writes by this inventory.' },
  { id: 'IAM-STATIC-08', status: 'UNVERIFIED', severity_candidate: 'MEDIUM_OPTIONAL_MFA_CONTRACT_OR_HIGH_IF_REAL_BYPASS_REPRODUCES', title: 'WebAuthn HTTP payload ceiling conflicts with verifier and credential proof remains unclear', source: ['backend/app/Modules/IAM/Http/Controllers/MfaController.php:129-148', 'backend/app/Modules/IAM/Http/Controllers/MfaController.php:169-187', 'backend/app/Modules/IAM/Services/MfaService.php:130-137', 'backend/app/Modules/IAM/Services/WebAuthnService.php:87-117'], observed: 'Both HTTP paths limit code to32 but pass it as base64 clientDataJSON. Service verifies challenge/type/origin, then marks session MFA; bound credential/signature validation is not present on this observed path.', uncertainty: 'A normal JSON payload is larger than32 and likely HTTP-rejected, so service omission alone is not proof of real bypass. Default-disabled MFA is not a defect; product WebAuthn support and active deployment fixture must be confirmed.', safe_validation: 'Only isolated already-enabled approved MFA fixture; do not enroll existing admins, force MFA or change deployment configuration. Otherwise leave runtime test BLOCKED/NOT_TESTED.' },
  { id: 'IAM-STATIC-09', status: 'UNVERIFIED', severity_candidate: 'HIGH_CROSS_CASE_SCOPE_IF_REPRODUCED', title: 'Workflow bridge collapses CASE-scoped admin grants to capability names', source: ['backend/app/Modules/IAM/Auth/WorkflowPrincipalBridge.php:31-38', 'backend/app/Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php:26-94', 'backend/app/Modules/Workflow/Services/DecisionService.php:247-311', 'backend/app/Modules/Workflow/Services/CaseQueryService.php:406-424', 'backend/app/Modules/Workflow/Services/EffectExecutor.php:538-543'], observed: 'The bridge discards anchor IDs. Backend peer full-source review confirms Decision admin override, CaseQuery admin visibility and Effect retry use can(workflow.case.admin) without target CASE admin authorization. Compiled admin supports FIXED CASE as well as COMPANY, so the collapse has a concrete narrow-scope contract.', uncertainty: 'No runtime proof. Require live bounded role/user binding, correct active-page/read/decide gates, two explicit synthetic CASE IDs and separate current-task/eligibility/requester/represented SoD checks. Capability-state omission is a separate possible boundary, not validated by this scope candidate.', collaborator_provenance: 'backend-inventory full Workflow review; IAM bridge/reader fully observed by iam-inventory. Peer source confirmation is not R26 API PASS.', safe_validation: 'Use already parent-approved ordinary synthetic IAM fixtures. GET known synthetic CASE B from read/admin CASE A first; then only parent-planned no-effects synthetic decision if needed. Do not retire global capabilities, use unrelated accounts, alter real cases or grant protected wildcard.' },
];
const layerCounts = permissionEntries.reduce((a, x) => (a[x.layer] = (a[x.layer] ?? 0) + 1, a), {});
const categoryCounts = cases.reduce((a, x) => (a[x.category] = (a[x.category] ?? 0) + 1, a), {});
const writeJson = (name, data) => fs.writeFileSync(path.join(out, name), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
writeJson('own-review.json', { ...meta, scope: '39 additional personally observed full IAM files; original 69 personal IAM full files remain in source-files.json.', count: manualReviews.length, observations: manualReviews });
writeJson('generated-definition-review.json', { ...meta, count: generatedDefinitionReviews.length, compiled_catalog_sha256: compiledCatalogSha256, complete: true, raw_literal_full_observed: false, pure_return_lexical_shape_verified: true, machine_check_is_not_semantic_proof: true, duplicate_registry_actions_equal_reviewed_actions: true, definitions: generatedDefinitionReviews });
writeJson('semantic-review.json', { ...meta, scope: 'Exactly the 149 IAM module files; cross-module full-source prerequisite is owned by lead.', total_files: semanticFiles.length, semantic_review_complete: true, raw_literal_full_review_complete: false, mode_counts: semanticCounts, semantic_unread_files: semanticUnread, peer_inputs: peerInputs.map((p) => ({ path: p.name, sha256: p.sha256, reviewer: p.document.reviewer, files: p.expected_files, raw_full: p.expected_raw_full, independently_verified: true })), limitations: ['Peer FULL is COLLABORATOR, not personal FULL.', 'Three generated catalogues use full normalized definition and caller review, not raw literal FULL.', 'SeedDemo uses all-line sanitized structural/definition contract review; credential, actor and numeric literals were deliberately not read.', 'Semantic coverage is not functional sign-off, API/browser/DB evidence, deployment success or migration readiness.'], files: semanticFiles });
const collaboratorCandidates = peerInputs.flatMap((p) => p.document.static_candidates.map((c, i) => ({ ...c, id: c.id ?? `GRANT-U${String(i + 1).padStart(2, '0')}`, reviewer: p.document.reviewer, artifact: p.name, artifact_sha256: p.sha256, status: 'UNVERIFIED', validation_status: 'NOT_TESTED', approval_interpretation: 'Original safe-validation text describes the source-only reviewer boundary. Ordinary isolated synthetic IAM/business work is already parent-authorized; special protected-admin/MFA/breakglass/current company-month restrictions still apply. This inventory executes none.' })));
writeJson('collaborator-contracts.json', { ...meta, contracts_count: peerInputs.reduce((n, p) => n + p.document.contracts.length, 0), candidate_count: collaboratorCandidates.length, main_static_candidate_count: staticRisks.length, deduplication: 'Grant and Console candidates retain separate IDs and owner contracts; shared CUSTOM/age/report references are not duplicated as new main IAM candidates.', contracts: peerInputs.flatMap((p) => p.document.contracts.map((c) => ({ ...c, reviewer: p.document.reviewer, artifact: p.name, artifact_sha256: p.sha256 }))), static_candidates: collaboratorCandidates });
writeJson('source-files.json', { ...meta, scope: 'All 149 IAM source files plus shared auth, routes/DI, selected owner directories, migrations/tests, frontend authorization/platform sources and metadata generators.', machine_read_is_not_human_full_review: true,
  files_total: sourceFiles.length, iam_source_files: sourceFiles.filter((x) => x.path.startsWith('backend/app/Modules/IAM/')).length,
  human_review_counts: sourceFiles.reduce((a, x) => (a[x.human_review] = (a[x.human_review] ?? 0) + 1, a), {}), iam_semantic_review_counts: semanticCounts, files: sourceFiles.map((f) => ({ ...f, semantic_review: semanticByPath.get(f.path) ?? null })) });
const modelDefinitions = sourceFiles.filter((f) => f.path.startsWith('backend/app/Modules/IAM/Models/') || f.path === 'backend/app/Modules/IAM/Models/Session.php').map((f) => ({ path: f.path, sha256: f.sha256, lines: f.lines, reviewer: 'iam-inventory', mode: 'FULL_OBSERVED_DEFINITION_SEMANTIC_REVIEW', observed_line_ranges: f.observed_line_ranges, complete: f.human_review === 'FULL_OBSERVED' && Boolean(modelSemantics[f.path]), semantics: modelSemantics[f.path] ?? null, callers_reviewed: 'Core auth/projection/session/MFA/field services; grant owner paths are reviewed by the separately attributed grant-review peer.', runtime_status: 'NOT_TESTED' }));
writeJson('definition-review.json', { ...meta, definition_kind: 'IAM Models', count: modelDefinitions.length, all_21_definition_semantics_complete: modelDefinitions.length === 21 && modelDefinitions.every((f) => f.complete), machine_read_is_not_semantic_proof: true, migrations_reviewed_by_this_asset: 0, definitions: modelDefinitions });
writeJson('roles.json', { ...meta, template_count: roleRows.length, runtime_count: runtimeRoles.length, template_grants: roleRows.reduce((n, r) => n + r.template_grant_count, 0), runtime_role_grant_declarations: runtimeGrants.length, distinction: 'Template and role-level catalog declarations are not live actor grants. EMPLOYEE is deliberately not auto-seeded.', runtime_metadata_limitations: 'Sanitized role-level rows omit concrete anchor IDs and actual actor/user-role binding identities; do not infer effective actor scope. No underlying actor/credential tables were read by this agent.', roles: roleRows });
writeJson('capabilities.json', { ...meta, count: capabilityRows.length, wildcard_count: 1, wildcard_is_not_a_207th_semantic_capability: true, capabilities: capabilityRows });
writeJson('page-actions.json', { ...meta, registered_page_count: pageRows.length, assignable_page_count: compiled.assignable_page_codes.length, action_page_count: Object.keys(compiled.page_actions).length, action_count: actionRows.length, ui_permission_key_count: new Set(uiPairs.map((u) => u.permission_key)).size, ui_operation_pair_count: uiPairs.length, registered_service_action_count: compiled.registered_resources.service_actions.length,
  pages: pageRows, page_actions: actionRows, ui_operation_pairs: uiPairs.map((u) => ({ ...u, status: 'NOT_TESTED' })), service_actions: compiled.registered_resources.service_actions.map((a) => ({ ...a, status: 'NOT_TESTED' })) });
writeJson('permission-matrix.json', { ...meta, entry_count: permissionEntries.length, layer_counts: layerCounts, role_capability_declaration_pair_count: roleCapabilityMatrix.length,
  identity_binding_contract: ['Actor only from current server session; client principal/userId/employee link never grants identity authority.', 'IAM account target and employee subject are distinct; management subject is explicit or owning-record-derived.', 'ACTIVE current user + exact auth_version + binding UTC validity + ACTIVE role/capability mandatory.', 'FIXED anchors require actual positive supported IDs; COMPANY/SELF/MANAGED must not carry IDs.', 'DYNAMIC only assigned_case/assigned_run declared type/key with null ID, then real membership/task expands concrete objects.', 'Role assignment scope/profile/validity cannot exceed actor effective authority; protected last recoverable admin never removed.', 'Role/page/UI/capability edits use catalog/row versions, publication lock, atomic materialization and session revocation; no alternate writers.', 'Page grant or UI ancestor visibility does not create API capabilities; menu_visible only removes display.', 'Multiple roles union actual row scopes; fields take maximum only among bindings covering that same row.', 'EMPLOYEE template is not auto-created and account security does not restore employee self-service.'],
  interpretation: 'Layers intentionally separate. Role×capability declarations cover every template and code but are not live grants; do not add these relation counts to semantic capability denominator.', entries: permissionEntries, role_capability_declaration_matrix: roleCapabilityMatrix });
writeJson('scope-matrix.json', { ...meta, anchor_type_count: compiled.anchors.length, capability_anchor_shape_count: scopeRows.length, field_profile_count: compiled.field_profiles.length, sensitive_field_count: fieldRows.length,
  query_order: 'effective binding scopes union in SQL before pagination, totals, sorting, aggregation and export; per-row field profile union only among covering bindings',
  dynamic_anchor_keys: compiled.dynamic_anchor_keys, anchors: scopeRules, capability_anchor_shapes: scopeRows, forbidden_capability_anchor_shapes: forbiddenScopeRows, forbidden_capability_anchor_shape_count: forbiddenScopeRows.length, field_profiles: compiled.field_profiles, sensitive_fields: fieldRows,
  dynamic_case_template_contract: { HR_DOMAIN_REGISTERED_ROLE: hrTemplates, MANAGER_OF_SUBJECT_APPROVAL: managerTemplates, other_templates: 'Denied unless independently code-registered; no generic or payroll substitution.' } });
writeJson('cases.json', { ...meta, count: cases.length, status_counts: { NOT_TESTED: cases.length }, category_counts: categoryCounts,
  execution_prerequisites: ['Lead supplies explicit synthetic actor and exact positive/negative object references; ordinary isolated synthetic IAM/business fixtures are already authorized by the parent.', 'No current credentials or PII in inventory.', 'Read-only probes first; this inventory executes no mutations. Current company-month closing, last-admin, break-glass and MFA changes retain their separate safety restrictions.', 'Missing approved fixtures or external configuration may block execution, never create PASS. Ordinary authorized synthetic planning is NOT_TESTED, not automatically BLOCKED. NA cases retain NOT_TESTED planning status.'], cases });
const runtimePages = runtime?.db?.pages ?? [];
const runtimeCounts = runtime?.db?.counts ?? {};
writeJson('summary.json', { ...meta, counts: {
  source_files_machine_full_read: sourceFiles.length, iam_source_files_machine_full_read: sourceFiles.filter((f) => f.path.startsWith('backend/app/Modules/IAM/')).length,
  source_review_modes: sourceFiles.reduce((a, x) => (a[x.human_review] = (a[x.human_review] ?? 0) + 1, a), {}),
  iam_semantic_review_modes: semanticCounts, iam_semantic_unread_files: semanticUnread.length,
  collaborator_contracts: peerInputs.reduce((n, p) => n + p.document.contracts.length, 0), collaborator_static_contract_candidates: collaboratorCandidates.length,
  compiled_role_templates: roleRows.length, runtime_role_catalog: runtimeRoles.length,
  compiled_role_grants: roleRows.reduce((n, r) => n + r.template_grant_count, 0), runtime_role_capability_rows: runtimeGrants.length,
  compiled_capabilities: capabilities.length, runtime_capabilities: runtime?.db?.capabilities?.length ?? null,
  wildcard_template_grants: 1, compiled_pages: pageRows.length, assignable_pages: compiled.assignable_page_codes.length,
  runtime_iam_pages: runtimePages.length, runtime_directory_nodes: runtimePages.filter((p) => p.node_type === 'DIRECTORY').length, runtime_page_nodes: runtimePages.filter((p) => p.node_type !== 'DIRECTORY').length,
  compiled_page_actions: actions.length, runtime_page_actions: runtime?.db?.pageActions?.length ?? null,
  compiled_ui_keys: new Set(uiPairs.map((u) => u.permission_key)).size, compiled_ui_operation_pairs: uiPairs.length,
  runtime_iam_ui_permission_rows: Number(runtimeCounts.iam_ui_permissions ?? 0), ui_denominator_note: 'UI DB definition rows and compiled permission/operation pairs have different schemas; 141 is not a 124-pair mismatch finding.',
  compiled_service_api_relations: compiled.registered_resources.service_apis.length, compiled_service_actions: compiled.registered_resources.service_actions.length,
  runtime_registered_routes: runtimeRoutes.length, local_registered_routes: localRoutes.length, runtime_method_path_operations: actualRoutes.length, local_method_path_operations: localOperations.length,
  runtime_iam_controller_routes: runtimeRoutes.filter((r) => r.action?.startsWith('App\\Modules\\IAM\\')).length,
  anchor_types: compiled.anchors.length, capability_anchor_shapes: scopeRows.length, field_profiles: compiled.field_profiles.length, sensitive_fields: fieldRows.length,
  matrix_entries: permissionEntries.length, matrix_layer_counts: layerCounts, planned_cases: cases.length, case_status_counts: { NOT_TESTED: cases.length }, static_risk_candidates: staticRisks.length,
  role_capability_declaration_pairs: roleCapabilityMatrix.length, forbidden_capability_anchor_shapes: forbiddenScopeRows.length,
  executed_api_cases_by_this_agent: 0, browser_cases_by_this_agent: 0, permission_mutations_by_this_agent: 0, R26_PASS_by_this_agent: 0,
}, runtime_reconciliation: [
  { expected: '15 code templates / 14 runtime roles / 435 template grants / 434 runtime grants', explanation: 'Only EMPLOYEE template is absent; SeedRolePresetsCommand.php:73-75 explicitly skips it. Not a runtime drift defect.' },
  { expected: '38 compiled pages / 55 runtime iam_pages', explanation: '55 = 38 PAGE plus 17 DIRECTORY. Directory menus are not extra Vue business pages.' },
  { expected: '206 capabilities and 210 page actions both compiled and runtime', explanation: 'Metadata equality does not prove effective permission behavior.' },
  { expected: '453 deployed routes / 455 local routes', explanation: 'Lead/backend inventory supplies route distinction; only runtime list used as current gate denominator. GET|HEAD registered route is not two registered routes.' },
], evidence_inputs: [beforePath, routesPath, localRoutesPath, frontendPath].filter((p) => fs.existsSync(p)).map((p) => ({ path: slash(path.relative(root, p)), sha256: sha(fs.readFileSync(p)), read_policy: p === beforePath ? 'Consume sanitized IAM catalog and count-only metadata, never demo actor identities or credentials.' : 'Metadata only' })),
  model_assertions: ['page/menu_visible/action/scope/field are independent.', 'Server session actor is never inferred from employee subject; management subject is explicit or owning-record-derived.', 'Current auth_version + live user + binding validity + concrete anchor ID/membership are mandatory.', 'Only row-covering grants contribute field profile; a feature-only route gate is not object-level PASS.', 'Unknown code/SQL scope is not allowed; ordinary SYSTEM_ADMIN has no wildcard.', 'Self-service and tenant SaaS absent are NA; default MFA disabled is not a defect.'],
  static_risks: staticRisks,
  iam_source_completion: { semantic_full_review_complete: true, raw_literal_full_review_complete: false, semantic_review_artifact: 'semantic-review.json', semantic_review_counts: semanticCounts, generated_catalog_policy: 'Three pure generated resources: all normalized records personally reviewed plus independently attributed callers and source/schema/hash checks; DEFINITION_AND_CALLER_REVIEW, never raw literal FULL.',
    full_observed: sourceFiles.filter((f) => f.path.startsWith('backend/app/Modules/IAM/') && f.human_review === 'FULL_OBSERVED').map((f) => f.path),
    partial_observed: sourceFiles.filter((f) => f.path.startsWith('backend/app/Modules/IAM/') && f.human_review === 'PARTIAL_OBSERVED').map((f) => ({ path: f.path, ranges: f.observed_line_ranges })),
    empty_directory_markers: sourceFiles.filter((f) => f.path.startsWith('backend/app/Modules/IAM/') && f.human_review === 'NOT_APPLICABLE_EMPTY_DIRECTORY_MARKER').map((f) => f.path),
    collaborator_raw_full: semanticFiles.filter((f) => f.mode === 'COLLABORATOR_FULL_OBSERVED').map((f) => ({ path: f.path, reviewer: f.reviewer, artifact: f.collaborator_artifact })),
    definition_review: semanticFiles.filter((f) => f.mode.includes('DEFINITION')).map((f) => ({ path: f.path, mode: f.mode, reviewer: f.reviewer })),
    not_yet_fully_semantically_reviewed: semanticUnread,
    product_test_prerequisite: 'IAM-only 149-file semantic understanding is closed with honest personal/collaborator/definition modes. Lead must still reconcile all cross-module/frontend source coverage before formal business testing; no global prerequisite or functional result is certified here.' },
  minimum_safe_runtime_recommendations: [
    'Use lead\'s own existing synthetic actors. GET /v1/me and current permission projection, then one exact authorized/unauthorized IAM GET; never derive permission from role label.',
    'For each available synthetic low-privilege actor compare page, exact UI operation and direct protected GET separately; hidden menu must not equal revoked page.',
    'Only parent-supplied two synthetic object IDs may exercise included/excluded scope; inspect response shape/counts without persisting PII.',
    'Ordinary synthetic IAM revocation/expiry/changes are already parent-approved but remain NOT_TESTED here. Last-admin, MFA, break-glass and current company-month operations retain special safety limits; never broaden real accounts or production-like authentication.',
    'A serious candidate is escalated to lead for own-account validation, not actively exploited by inventory agent.',
  ], validation: { unique_case_ids: new Set(cases.map((c) => c.case_id)).size === cases.length, unique_matrix_ids: new Set(permissionEntries.map((p) => p.id)).size === permissionEntries.length,
    all_cases_not_tested: cases.every((c) => c.status === 'NOT_TESTED'), all_static_risks_unverified: staticRisks.every((r) => r.status === 'UNVERIFIED'), all_capabilities_have_allow_deny: capabilityRows.every((c) => c.allow_expectation && c.deny_expectation), no_r25_pass_imported: true } });
if (cases.length > 9999) throw new Error('TC26-IAM four-digit range exhausted');
for (const name of ['source-files.json', 'definition-review.json', 'roles.json', 'capabilities.json', 'page-actions.json', 'permission-matrix.json', 'scope-matrix.json', 'cases.json', 'summary.json', 'own-review.json', 'generated-definition-review.json', 'semantic-review.json', 'collaborator-contracts.json']) json(path.join(out, name));
process.stdout.write(`${JSON.stringify({ output: slash(path.relative(root, out)), capabilities: capabilities.length, role_templates: roleRows.length, template_grants: roleRows.reduce((n, r) => n + r.template_grant_count, 0), pages: pageRows.length, actions: actions.length, ui_pairs: uiPairs.length, capability_anchor_shapes: scopeRows.length, source_files: sourceFiles.length, cases: cases.length, matrix_entries: permissionEntries.length, all_status: 'NOT_TESTED' }, null, 2)}\n`);
