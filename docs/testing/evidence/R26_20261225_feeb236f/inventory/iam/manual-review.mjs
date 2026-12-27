/** Frozen observations, not inferred coverage. Only inventory artifacts may be written. */
export const compiledCatalogSha256 = '8965452060b5a24cd1edcc025ca4b2b2c80f33e03c4619452b4687f40f3b23e9';

// Each of these 39 files was personally read in full before this ledger was recorded.
// Hash/line validation detects subsequent drift; computing a hash does not prove reading.
const observations = [
  ['Authorization/CapabilityCatalog.php', 314, '4c4260686d59c94ce5ad40866a41fece39308e1ce3ad171ca91c8a8231e60229', 'All 206 compiled capability definitions reviewed, including action/anchor/profile/risk/critical/feature metadata. Intrinsic iam.session.manage is SELF and nondelegable. Legacy recognized business SELF shapes do not restore self-service. workflow.case.decide supports CASE/MANAGED; workflow.case.admin supports CASE/COMPANY. people.contract.manage:130 supports ORG_UNIT/ORG_SUBTREE/COMPANY, not only COMPANY and not MANAGED.'],
  ['Authorization/CapabilityDefinition.php', 61, 'ca9bad12fefbc34b6bec15d527fce361689dc69a049fef3dd22fb718226f15d3', 'Immutable compiled definition value object carries the executable action set, supported anchor enum set, field ceiling, risk, feature and Chinese description metadata; caller constructors are the code-owned catalogue, not client-authored authority.'],
  ['Authorization/DataScopeTemplateCatalog.php', 80, 'ea6b02d1df0faf3f39726afff083fb20b21f0444116dc9ea61a643cdc682c561', 'Seven code-owned data-scope templates use declared enum shapes and metadata, not client SQL/predicates. Template availability does not itself grant a concrete organization, case or run.'],
  ['Authorization/ManagementShortcutCatalog.php', 75, 'fa1166f6a5aae3df10f8dbed7f53bf2f0a25aa395067b90b40396b8781efa183', 'Management shortcut routes/actions are compiled metadata. Their presence is navigation evidence only and does not mint page, API, object or field authority.'],
  ['Authorization/NoticePublicationAuthorizationEvidence.php', 36, 'a558cbd04e260d91a8f239bcf8f118f4e7db0cc86e1850ec7166f9a3ca484de7', 'Notice publication evidence is a typed authorization-context carrier with explicit actor/notice metadata; it does not execute publication or infer actor identity from an employment subject.'],
  ['Authorization/NoticePublicationExecutionContextAdapter.php', 45, '27fc0faaef031ac9e767c16a531e7190ed468df330628695a42d385e8ca4917f', 'Notice execution context delegates through owning contracts and explicit publication evidence; owning Engagement policy/callers remain separately reviewed dependencies, not personal FULL here.'],
  ['Authorization/PlatformSensitiveAccessAuditor.php', 47, '050d797f23f0c4f0b8b12f8a111ecc58c3befc68e9927500141dbd9ae6aa7351', 'Shared sensitive-field access auditing delegates to the Platform owning contract and captures authorization metadata rather than raw sensitive values. The adapter is not a second field evaluator or table writer.'],
  ['Authorization/RoleGrant.php', 18, '79e974f42d77d07ed0d072ccce678088cadbb9191d250bfdbff7b9b194ac1970', 'Role-level compiled grant definition records capability, anchor and profile; it is not a live current-generation user binding or runtime permission result.'],
  ['Authorization/RoleTemplate.php', 29, '2cbf3795fd786d9cac74b55401f2f32ca84ee209f76207da43a5f5b22946d051', 'Role-template value object includes code/name, compiled grants and lifecycle metadata. Definition construction does not create a database role, account or assignment.'],
  ['Authorization/SensitiveFieldCatalog.php', 61, '581f77b6b8cb9012d57ff953cec53672d622aa537c95621c39f5918820c0a025', 'All 33 sensitive field definitions reviewed. Field keys and minimum profiles are code-owned, independent of menu/page visibility and feature-only permission checks.'],
  ['Services/AdminProtectionException.php', 25, 'd306dceb3ed45afede356391bf4f8c24b0925e584514b4f488520091839d23eb', 'Guard exception carries stable error code, message and details; throwing it is not evidence that any administrator protection path ran. Guard implementation is attributed to grant-review peer.'],
  ['Services/DataScopePolicyService.php', 94, '021772718abb9b24a9c038cebb8a9a1132b8111d40d94482c582c25bf3b46a88', 'IAM-owned template-based scope policy creation/list/version handling uses the compiled catalogue and allowed capability anchor shapes. Metadata organization IDs are not a replacement for Authorizer SQL constraints.'],
  ['Services/EloquentActiveAdministratorDirectory.php', 19, '497e0699ee316d50d4e5f19232b97d7cf82ab76fedee0e8e712bcd4b7194ee15', 'Active-administrator adapter queries IAM-owned user state and implements a directory contract; a directory count does not replace usable-admin provenance/session/MFA/authority checks.'],
  ['Services/EloquentDemoUserDirectory.php', 20, '2cc9df3989b14eb6258731aac471d2f8b18f38fbf101845c85feb85854b85893', 'Demo-user directory adapter returns explicit IAM users for owning callers. No demo account, credential or role operation was executed by this review.'],
  ['Services/EloquentRoleReferenceLock.php', 63, 'eee0a9ef63b653e62a9b46bddf3c0e28ebb0feb13d0d51ca1884ad407f21a78d', 'Role/reference locking coordinates IAM-owned current/history references through the role-reference contract. Source ordering is not a demonstrated DB race or successful lock acquisition.'],
  ['Services/EloquentSecurityAuditReader.php', 110, '24b7c278900cdd96faf5775685ffb9f3ea0b3b01c939b56ee25f26d5731d64d2', 'Read adapter explicitly whitelists audit fields/filters and bounds export to 5000; it omits unrestricted metadata and credential/factor values. No audit rows or PII were fetched.'],
  ['Services/EloquentUserAudienceDirectory.php', 94, 'f285c167a5047f034c00936b3cc7cee13f4e3948dd6d449f4dc1ef605416f17c', 'Audience resolution filters ACTIVE users and ACTIVE/unrevoked/current-generation role assignments using UTC full-day validity. Account audience and employee-subject identity remain distinct.'],
  ['Services/EloquentUserDirectory.php', 31, 'adf1c703141847563f2a53e6960940a0562c4b3a065b6412f10b1d2cc2641321', 'User directory is IAM-owned; person lookup reads users.person_id. This is not People NoticeAudienceDirectory.userIdsForEmployments, which resolves explicit IDENTITY links under a separate contract.'],
  ['Services/EmploymentSessionRevoker.php', 60, 'd92f8af52fc0faf9db1bb30b3b0f91d8d50d4e10218d9e959a14989c7fa1e2fb', 'Employment-triggered IAM session invalidation locks linked owner accounts, increments the current generation and revokes sessions through IAM-owned models/contracts; no employment history is deleted.'],
  ['Services/IamAssigneeDirectory.php', 156, '01fd5c2c75c5cfc86ddacfd3ea163eb6d6c586ca1dd4492619e6b355cfea88a4', 'Assignee discovery checks both decide/admin authority against the specific CASE and current principal. This correct concrete path does not dispose of the separate WorkflowBridge raw-capability-name candidate.'],
  ['Services/ImportAuthorizationAdapter.php', 66, '80556798138f1c552ebdb6024296c2ad2108166b6e7b4356357abe96d55aeea8', 'Import adapter requires generic import and owning-domain capability checks via shared permits. Job-owner/concrete row authorization remains the Platform/domain caller contract; feature checks alone are not resource-scope proof.'],
  ['Services/PageAdminException.php', 63, '1f06db674f904bb5d422bb24b04c372e7974e5e18051287b184859b0eaabea24', 'Page-admin exception factories expose stable conflict/validation/not-found code and structured details; no page/catalog mutation was performed.'],
  ['Services/RoleReferenceService.php', 28, '7f217e0ae1bf51f186f750e13db7dd2490436de659611d1a4e084a277a9218e3', 'Role references are counted through the owning IAM reference service and lock contract, including preserved references; counts are not live actor authorization.'],
  ['Services/SecurityEventService.php', 59, 'fe493e76cf3551712a66c9907d39f0eee6017728451296e23d63dc554004b0ac', 'Security event service writes IAM-owned audit events with explicit actor/context and sanitized security metadata; no audit write or secret read occurred during inventory.'],
  ['Services/V27IamMigrationPlanner.php', 254, '4b54c45fc95ac283483ba812b883305092f6c627f3c69f46229c0425b0f46b09', 'Migration planner inventories required source/schema/date blockers and never enables mutations: apply remains BLOCKED/mutation_allowed=false. A dry-run inventory is not migration readiness or test PASS.'],
  ['Http/Controllers/AccessReviewController.php', 79, 'be753aa11beeac1c9216feed09a259d89533b4639f4d1481fb90e274118d8472', 'Read-only access-review report uses created_at older than 90 days rather than actual usage and does not apply all current-generation/state predicates. This is an UNVERIFIED report-accuracy contract, not an API authorization bypass.'],
  ['Http/Controllers/AuditQueryController.php', 105, 'ef7095a4bf2359f63bd998815c9a3d964ef112f23baabc9d70415d7ffe8ef10a', 'Audit query/export validates bounded filters, requires shared administrative capability and delegates to the whitelist reader. It does not return credential/factor contents or arbitrary audit metadata.'],
  ['Http/Controllers/MeController.php', 141, 'd0121eadc8276e43013bd41cd76125e8950ec4c3102efedcb4215df77de62906', 'Current identity is the integer server-session actor ID; roles/bindings use ACTIVE/current-generation/UTC full-day validity and PermissionProjection. Client employee links do not create an actor or business SELF grant.'],
  ['Http/Controllers/RegisteredResourceController.php', 30, 'ddadf5b03643440f222f1b0b29a1dd49d9d3f8b075164e71ec424b8effe429eb', 'Administrative registered-resource endpoint returns the single compiled resource catalogue; presence is not a live route, active page, effective user grant or functional API result.'],
  ['Http/Controllers/WorkspaceController.php', 59, 'b202c7197ec28d45811f1e62c7374688a8619fc894c2d96ea1dafc6778e5537d', 'Workspace uses current IAM actor/projection and management shortcuts. The page is a management landing surface, not an employee self-service portal.'],
  ['Http/Controllers/DataScopeAdminController.php', 189, '1dc0197737514c69aac69894bbf2e2364a7ecce69c915f654b1d12fcf977d34a', 'Request-wide forbidden predicate/sql/condition keys are rejected before body whitelisting. Templates/anchors are compiled; organization metadata does not become SQL scope. CommandRunner administrative authority is COMPANY.'],
  ['Http/Controllers/FieldPolicyAdminController.php', 137, '5d5efb75469890b4c1517f997473dd9916ec240907b13aa098d7f731a99590c9', 'Known sensitive fields/profiles and body field_profile-only updates use COMPANY administrative command authority and core tightening. can_tighten rank metadata direction is a separate UNVERIFIED candidate, not observed disclosure.'],
  ['Authorization/ObjectAllowedActionResolver.php', 224, '8f4300cd67be689a6fcc1c67b27adb277bf220f823c1399506ee1531332e0270', 'Object-action projection uses server object state, concrete CASE/run/org and explicit SELF subjects. Payroll actor fields and SoD are typed and independent. Unknown-state display fallback is not direct API authority.'],
  ['Authorization/PageActionCatalog.php', 295, '38adb0a214b1612d814b6af571a82b6c69457448479f3f3b41a37f2487b09479', 'Actions use compiled declarations and ACTIVE DB materialization. Throwable fallback and DB capability override affect projection/publication contracts; neither alone establishes API elevation or a second catalogue.'],
  ['Authorization/PageCatalogRepository.php', 472, '1e4b102a38abd35f6c09af7dca7450b29e65aec59ba8d9bc2a043567b2c7ac34', 'Page/ancestor ACTIVE checks and cycle handling fail closed; menu visibility is display-only. Compiled UI pairs plus directory navigation metadata are distinct denominators. CUSTOM unknown pairs remain a display/grantability owner contract, not executable API atoms.'],
  ['Authorization/PermissionResourceCatalog.php', 352, '844e6bf21dd0f615f1c225d2a6cf1832510b5353738f6aaba268efadb283050d', 'Compatibility facade delegates to the same registered catalogue; public/intrinsic/base/terminal/workspace pages are not assignable business pages. It is not a second permission catalogue.'],
  ['Authorization/RegisteredResourceCatalog.php', 415, 'c452312bc20904cce81fde158918afaa3810fb9424739acde4b074a6e4459d99', 'Generated schema and exact method/path ownership are checked. Explicit service ownership takes priority; a multipage operation needs a valid owning ACTIVE page. Unknown owned resources fail closed; registry existence is not deployed-route proof.'],
  ['Authorization/RolePageAssignmentCatalog.php', 496, '73a71d75436ce4e278c86a3a2c62d785d4ec7ac72e0a606209c904b1a4fc771f', 'All 15 template page/UI presets reviewed. Page groups are containers only; employee account/workspace is intrinsic, not business self-service. UI editor maxima do not create field authority.'],
  ['Authorization/RoleTemplateCatalog.php', 562, '6da999ac4aa3c6b4a67157a0d5e7860351b753bc4239ca4cad07381ee0abdd47', 'All 15 templates reviewed. SUPER_ADMIN alone has wildcard COMPANY/P3. SYSTEM_ADMIN has granular IAM, not payroll wildcard. HR_ADMIN includes COMPANY and decide CASE; specialists use SUBTREE, payroll RUN/P3, line managers MANAGED. EMPLOYEE is empty/not auto-seeded; nonwildcard templates append intrinsic SELF/P0 session authority.'],
];

export const manualReviews = observations.map(([relative, lines, sha256, semantic_summary]) => ({
  path: `backend/app/Modules/IAM/${relative}`, lines, sha256, semantic_summary,
  reviewer: 'iam-inventory', review_mode: 'FULL_OBSERVED', observed_line_ranges: [[1, lines]],
  raw_literal_full_observed: true, runtime_status: 'NOT_TESTED',
}));

export const generatedDefinitionReviews = [
  { path: 'backend/app/Modules/IAM/Authorization/pageActions.generated.php', lines: 3352, sha256: 'be10af3569d46c42eba76127d4d3f1232f773078849a6d446fa960806399398d',
    counts: { pages_with_actions: 31, actions: 210 },
    schema_keys: ['pageCode', 'key', 'label', 'capability', 'api', 'ui', 'confirm', 'disposition', 'anchorTypes', 'fieldProfileMax', 'services'],
    personally_reviewed_callers: ['backend/app/Modules/IAM/Authorization/PageActionCatalog.php', 'backend/app/Modules/IAM/Authorization/ObjectAllowedActionResolver.php', 'backend/app/Modules/IAM/Authorization/RegisteredResourceCatalog.php'],
    collaborator_callers: [{ artifact: 'console-review.json', path: 'backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php' }, { artifact: 'grant-review.json', path: 'backend/app/Modules/IAM/Services/PagePermissionService.php' }],
    semantic_summary: 'All 210 normalized declarations personally reviewed in six 35-row batches; variant insertion-order rows 57-62 and service-bearing rows 152-165 additionally reread with explicit named fields. All key/label/API/capability/anchor/profile/UI/confirmation/service fields are covered. Action visibility and exact registered ownership do not grant direct API/object/field authority.' },
  { path: 'backend/app/Modules/IAM/Authorization/registeredResources.generated.php', lines: 6268, sha256: '62841aa3b3124c9263a0a42dae28bd66158fa69716cc64ad4b0e371c574476e3',
    counts: { pages: 38, menus: 17, duplicated_page_actions: 210, api_capability_relations: 447, service_apis: 143, service_actions: 49 },
    schema_keys: ['registry_digest', 'pages', 'menus', 'api_capabilities', 'service_apis', 'service_actions'],
    registry_digest: 'f1be39abbcc41ef107d50e8678171fbbcd54c6a86e0a395efc82607a64c50458',
    page_schema_keys: ['page_code', 'path', 'route_key', 'component_key', 'kind', 'name_zh', 'required_read_code', 'menu_key', 'menu', 'required_apis', 'actions'],
    duplicated_action_schema_keys: ['action_key', 'capability_code', 'api', 'label'],
    personally_reviewed_callers: ['backend/app/Modules/IAM/Authorization/RegisteredResourceCatalog.php', 'backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php', 'backend/app/Modules/IAM/Authorization/PageCatalogRepository.php'],
    collaborator_callers: [{ artifact: 'console-review.json', path: 'backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php' }, { artifact: 'grant-review.json', path: 'backend/app/Modules/IAM/Services/PageAdminService.php' }],
    semantic_summary: 'All 38 normalized page definitions, 17 menus, 447 API-capability relations, 143 service API records and 49 service action records personally read. pages/menus are keyed objects, not arrays. All 210 duplicate registry actions have exact key/capability/API/label equivalence to the separately reviewed action catalogue. Retired/compatibility/internal services remain typed ownership declarations, not proof of active routes or a second writer.' },
  { path: 'backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php', lines: 1251, sha256: '23259f260aa4f369dcebe191d6d29d5824657622bfa2a6b6b05e67a34a582a44',
    counts: { permission_keys: 26, exact_operation_pairs: 124 },
    schema_keys: ['permission_key', 'operation_key', 'page_code', 'kind', 'label_zh', 'operation_label_zh', 'responsibility_zh', 'sort_order'],
    version: 1, source_hash: 'db247fbcff58f8a4313b4e1f6abf341cc2cf37e1c2075292731bc3cd93c05dab',
    personally_reviewed_callers: ['backend/app/Modules/IAM/Authorization/PageCatalogRepository.php', 'backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php', 'backend/app/Modules/IAM/Authorization/PermissionProjection.php'],
    collaborator_callers: [{ artifact: 'grant-review.json', path: 'backend/app/Modules/IAM/Services/UiPermissionCatalogMaterializer.php' }, { artifact: 'grant-review.json', path: 'backend/app/Modules/IAM/Services/PageUiPermissionService.php' }, { artifact: 'console-review.json', path: 'backend/app/Modules/IAM/Console/Commands/SyncCatalogCommand.php' }],
    semantic_summary: 'All 124 normalized rows personally read in four unpruned 31-row batches, including labels/responsibility/kind/page/sort order and exact operation key. Twenty-six UI keys are not 124 capabilities. DB definition rows/directory navigation pairs are a different schema; no UI visibility, render or API behavior was executed.' },
].map((f) => ({ ...f, reviewer: 'iam-inventory', review_mode: 'DEFINITION_AND_CALLER_REVIEW',
  raw_literal_full_observed: false, observed_line_ranges: [], normalized_definition_semantics_complete: true,
  coverage_policy: 'Pure generated definitions and all normalized records plus attributed callers; not raw-literal FULL.',
  runtime_status: 'NOT_TESTED' }));

/** Nonexecuting lexical shape check: declarations followed only by literal short-array data. */
export function hasPureReturnArrayShape(source) {
  let code = '';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "'") {
      let closed = false;
      while (++i < source.length) {
        if (source[i] === '\\') { i += 1; continue; }
        if (source[i] === "'") { closed = true; break; }
      }
      if (!closed) return false;
      code += 'STR';
    } else if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i += 1;
      code += '\n';
    } else if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
      code += ' ';
    } else code += ch;
  }
  const prefix = /^\s*<\?php\s+declare\s*\(\s*strict_types\s*=\s*1\s*\)\s*;\s*return\s*/;
  if (!prefix.test(code)) return false;
  const body = code.replace(prefix, '').trim();
  return body.startsWith('[') && body.endsWith('];')
    && /^[\s\d,.\[\]=>+\-;]*$/.test(body.replace(/\b(?:STR|null|true|false)\b/g, '0'));
}
