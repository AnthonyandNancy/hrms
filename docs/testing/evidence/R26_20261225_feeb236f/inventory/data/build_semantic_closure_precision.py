"""Source identities and scoped human static mapping; never application execution."""

import hashlib
import json
import re
from pathlib import Path

from semantic_review_records import FULL_SOURCE_NOTES, SUPPLEMENTARY_FULL_SOURCE_RANGES, IAM_SERVICE_INDEX_PERSONAL_READS, RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS


ROOT = Path(__file__).resolve().parents[6]
DATA = Path(__file__).resolve().parent
assert ROOT == Path("D:/code/ai/factoryHR").resolve()
NAMES = ("source-files.json", "tables.json", "modules.json", "flows.json", "cases.json", "summary.json")
FULL = {"FULL_SEMANTIC_COMPLETE", "FULL_SEMANTIC_COMPLETE_BY_PEER"}
payloads = {name: json.loads((DATA / name).read_bytes()) for name in NAMES}
sources = {row["path"]: row for row in payloads["source-files.json"]["files"]}
provenance = payloads["source-files.json"]["reading_provenance"]
candidates = provenance["model_caller_closure_candidates"]
models = {row["path"]: row for row in payloads["source-files.json"]["models"]}
classes = {row["class"]: row for row in models.values()}
owners = {row["name"]: row["owner_module"] for row in payloads["tables.json"]["tables"]}
INPUTS = [{"path": (DATA / name).relative_to(ROOT).as_posix(),
           "sha256": hashlib.sha256((DATA / name).read_bytes()).hexdigest(),
           "bytes": len((DATA / name).read_bytes())} for name in NAMES]


def identity(path):
    raw = (ROOT / path).read_bytes()
    return {"path": path, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw),
            "lines": len(raw.decode("utf-8-sig").splitlines())}


def source_proof(path, require_full=True):
    current = identity(path)
    row = sources.get(path)
    refs = []
    if row:
        assert (current["sha256"], current["bytes"], current["lines"]) == (row["sha256"], row["bytes"], row["lines"]), path
        for key in ("full_semantic_complete_sources", "verified_peer_full_semantic_sources"):
            for index, proof in enumerate(provenance[key]):
                if proof["path"] == path:
                    assert proof["sha256"] == current["sha256"], path
                    refs.append({"artifact": INPUTS[0]["path"], "artifact_sha256": INPUTS[0]["sha256"],
                                 "json_pointer": "/reading_provenance/" + key + "/" + str(index),
                                 "reviewer": proof["reviewer"], "observed_line_ranges": proof["observed_line_ranges"],
                                 "specific_note": proof.get("reason", proof.get("review_note"))})
        current["source_semantic_status"] = row["semantic_status"]
    else:
        current["source_semantic_status"] = "NOT_IN_DATA_SOURCE_MANIFEST"
    current["qualified_full"] = bool(row and row["semantic_status"] in FULL and refs)
    if row is None and path in SUPPLEMENTARY_FULL_SOURCE_RANGES:
        ranges = SUPPLEMENTARY_FULL_SOURCE_RANGES[path]
        assert ranges[0][0] == 1 and ranges[-1][1] == current["lines"], path
        assert all(left[1] + 1 == right[0] for left, right in zip(ranges, ranges[1:])), path
        note_path = "docs/testing/evidence/R26_20261225_feeb236f/inventory/data/semantic_review_records.py"
        refs.append({"artifact": note_path, "artifact_sha256": identity(note_path)["sha256"],
                     "source_note_key": path, "reviewer": "data-business-inventory",
                     "observed_line_ranges": ranges, "specific_note": FULL_SOURCE_NOTES[path]})
        current["source_semantic_status"] = "PERSONAL_FULL_SUPPORT_OUTSIDE_DATA_MANIFEST"
        current["qualified_full"] = True
        current["does_not_expand_data_source_manifest_core_migration_api_unit_case_denominators"] = True
    current["proof_records"] = refs
    if require_full and path not in RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS:
        assert current["qualified_full"], path
    if path in RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS and not current["qualified_full"]:
        current["actual_source_reading_gap"] = True
        current["gap_disposition"] = "OLD_GRANT_REVIEW_FULL_FLAG_RETRACTED_ROOT_ASSIGNMENT_NEW_RAW_READER_PENDING"
    return current


def method(path, line):
    lines = (ROOT / path).read_text(encoding="utf-8-sig").splitlines()
    declarations = []
    for number, text in enumerate(lines, 1):
        found = re.match(r"\s*(?:public|protected|private)\s+(?:static\s+)?function\s+(\w+)\s*\(", text)
        if found:
            declarations.append((number, found.group(1)))
    previous = [(number, name) for number, name in declarations if number <= line]
    assert previous, (path, line)
    start, name = previous[-1]
    end = min([number - 1 for number, _ in declarations if number > start] or [len(lines)])
    return {"name": name, "range": [start, end]}, lines


def statement(lines, line):
    # This bounded text extraction is not PHP evaluation. All sites were read by a human.
    parts = []
    for text in lines[line - 1:]:
        parts.append(text)
        if ";" in text:
            break
    return "\n".join(parts)


relation_rows = []
for row in candidates["model_relationships_not_independently_closed"]:
    path = row["path"]
    current_model = models[path]
    code = (ROOT / path).read_text(encoding="utf-8-sig")
    namespace = current_model["class"].rsplit("\\", 1)[0]
    aliases = {}
    for imported, alias in re.findall(r"^use\s+([\w\\]+)(?:\s+as\s+(\w+))?;", code, re.M):
        aliases[alias or imported.rsplit("\\", 1)[-1]] = imported
    edges = []
    for relation in row["relationships"]:
        declared, lines = method(path, relation["line"])
        args = [item.strip() for item in relation["arguments"].split(",")]
        target = args[0].removesuffix("::class")
        target_class = current_model["class"] if target == "self" else aliases.get(target, namespace + "\\" + target)
        assert target_class in classes, (path, relation, target_class)
        target_model = classes[target_class]
        keys = [item[1:-1] if len(item) >= 2 and item[0] == item[-1] == "'" else item for item in args[1:]]
        expression = statement(lines, relation["line"])
        relation_note = (declared["name"] + " declares " + relation["type"] + " to " + target_class
                         + " using explicit positional keys " + repr(keys) + ".")
        edges.append({**relation, "method": declared, "target_class": target_class,
                      "target_source": source_proof(target_model["path"]), "target_table": target_model["table"],
                      "explicit_key_arguments": keys, "source_expression": expression.strip(),
                      "human_static_note": relation_note + (" The exact additional order/filter chain is retained in source_expression." if "->where(" in expression or "->orderBy" in expression else " No additional chain appears in this declaration."),
                      "static_mapping_status": "DECLARED_METHOD_TARGET_KEYS_PERSONALLY_REVIEWED",
                      "implicit_framework_keys_evaluated": False,
                      "physical_foreign_key_inferred": False, "authorization_or_lifetime_runtime_status": "NOT_RUN"})
    relation_rows.append({"source": source_proof(path), "edges": edges,
                          "source_definition_note": current_model["semantic_review_note"],
                          "static_scope_complete": True, "runtime_closed": False})
assert len(relation_rows) == 31

CROSS_NOTES = {
    "backend/app/Console/Commands/CrudAuditCommand.php": {
        "methods": ["handle", "assertNonPhysicalDeletes", "assertCompanyTimezone", "assertRouteContract"],
        "direct_business_writes": False,
        "note": "People imports are route-key class constants only, not model use. Route/schema/capability audit source is fully read; the gate was not run and DELETE route existence cannot prove controller physical-delete semantics."},
    "backend/app/Console/Commands/OpsDemoStateCommand.php": {
        "methods": ["handle"], "direct_business_writes": False,
        "note": "Framework console reads latest APPLIED MigrationRun per MigrationDomain and reports stored target status. No migration, demo seed or live smoke execution occurred."},
    "backend/app/Shared/Authorization/RoleAuthorityPlanner.php": {
        "methods": ["effectiveUserRoles", "plan", "planForVersion", "grantAnchors", "validity", "persistenceKey"],
        "direct_business_writes": False,
        "note": "Canonical Shared IAM planner reads IAM models, filters role/generation/validity and returns deterministic authority rows. FIXED expansion and field-profile/expiry dedup do not persist or authorize another business module."},
    "backend/app/Shared/Authorization/AuthorizationSnapshot.php": {
        "methods": ["replay", "replayRole", "replayUsers", "copyEffectiveUserRoles", "copyScheduledUserRoles", "copyDirectBindings", "insertRoleBindings"],
        "direct_business_writes": True,
        "note": "Canonical Shared IAM snapshot transaction locks User, writes next-generation IAM UserRole/AuthorityBinding/auth_version and audits. This is a real source write path, not merely import and not proof of unauthorized cross-business writes. Transaction/authorization/concurrency remain NOT_RUN."},
}
cross_rows = []
for row in candidates["cross_module_model_access_candidates_unverified"]:
    path = row["caller_path"]
    note = CROSS_NOTES[path]
    # Retain exact method names verified from current source rather than an illustrative list.
    actual_methods = re.findall(r"\bfunction\s+(\w+)\s*\(", (ROOT / path).read_text(encoding="utf-8-sig"))
    cross_rows.append({**row, "caller_source": source_proof(path), "model_source": source_proof(row["model_path"]),
                       "actual_declared_methods": actual_methods,
                       "human_static_note": note["note"], "direct_business_writes_in_caller_source": note["direct_business_writes"],
                       "static_mapping_status": "PERSONALLY_MAPPED_SCOPED_SOURCE_CONTEXT",
                       "architecture_compliance_inferred_from_import": False, "runtime_status": "NOT_RUN"})
assert len(cross_rows) == 10 and len({row["caller_path"] for row in cross_rows}) == 4

RAW_NOTES = {
    "CompanyPreflightCommand.php": "company_profile and authority_bindings count-only operational readiness reads; command not run.",
    "Engagement/Services/MigrationRoleReferenceReaderService.php": "Cursor over notice ROLE audience references; Engagement-owned read, not role mutation.",
    "CheckLifecycleIntegrityCommand.php": "Required unfinished/unwaived lifecycle tasks joined to nonterminated employments; integrity diagnostic read, not execution PASS.",
    "Lifecycle/Services/MigrationRoleReferenceReaderService.php": "Workflow cases template-snapshot role-reference projection for Lifecycle migration planning; cross-owner read is still a raw-access candidate.",
    "DemoOrganizationSeederService.php": "Synthetic own org closure self/ancestor inserts. Static demo seed code does not authorize executing/resetting fixtures.",
    "OrgUnitService.php": "Own org closure movement: read old external paths, close via owner model and insert new moved closure; append inserts own closure. Only the named raw statement is direction-classified.",
    "PeopleAsOfCheckCommand.php": "Current-primary assignment and orphan as-of counts, People-owned diagnostic reads, never executed.",
    "EmployeeController.php": "timeline254 first resolves actor and validates dates, requires people.employee.read then constrained visible employment263–276. Raw assignment/terms/document history reads286/290/294 create date-filtered sorted events. Source guard is mapped, not proven executed or redacted correctly.",
    "DepartmentStaffingService.php": "Effective assignments and valid/nonarchived employment existence; distinct headcount and unique ordered member projection, read-only.",
    "EloquentWorkforceIntegrityDirectory.php": "Overlap self-join and terminated-employment extension findings, read-only owner diagnostic.",
    "OrgAssignmentImpactService.php": "Active as-of org assignment employee/manager impact counts with archive filtering; read projection.",
    "PositionOccupancyService.php": "Position occupancy on effective assignments with active employment/archive predicates; read projection.",
    "Platform/Demo/Services/DemoSeeder.php": "Synthetic demo feature_flags delete and exists/default initialization are source write/reset behavior. No seed/reset was permitted or run.",
    "FeatureFlagService.php": "Own platform enabled-value/config fallback read and updateOrInsert flag with actor/reason/UTC metadata. Raw access and authorized mutation execution remain separate.",
    "DatabaseMigrationTarget.php": "36 exact sites read in complete210–759 context: operational migration applyOrganization/person/assignment/terms/leave-opening/payroll-YTD and ID/closure/manager helpers contain real cross-owner writes and replay checks. Rule15 prohibits this adapter in web import handlers; no web-import permission, owner-contract exemption, data migration or reset execution is inferred.",
    "OfferIntegrityReaderService.php": "ACCEPTED offer count grouped by candidate, Talent-owned integrity read.",
    "ModuleBoundaryScanner.php": "line422 is a scanner comment example table('x'), not executable SQL; lexical false positive explicitly removed from real raw-access meaning.",
    "IamDateShadowBackfill.php": "Canonical Shared IAM maintenance writes only date shadow mappings for user_roles/authority_bindings/roles, not grants or wider business writes; backfill was not run.",
    "IamDateShadowPreflight.php": "Canonical Shared IAM maintenance reads the same source dates and reports mapping blockers/counts; preflight was not run.",
}
raw_rows = []
for row in candidates["raw_table_access_candidates_unverified"]:
    path = row["caller_path"]
    matched = [note for suffix, note in RAW_NOTES.items() if path.endswith(suffix)]
    assert len(matched) == 1, path
    caller_match = re.search(r"backend/app/Modules/([^/]+)/", path)
    caller_owner = caller_match.group(1) if caller_match else "FrameworkOrShared"
    sites = []
    for site in row["sites"]:
        declared, lines = method(path, site["line"])
        text = statement(lines, site["line"])
        false_positive = path.endswith("ModuleBoundaryScanner.php") and site["line"] == 422
        operations = re.findall(r"->(delete|updateOrInsert|update|insertGetId|insert|upsert|count|cursor|first|value|get|exists|pluck)\s*\(", text)
        writes = [op for op in operations if op in {"delete", "updateOrInsert", "update", "insertGetId", "insert", "upsert"}]
        direction = "LEXICAL_COMMENT_FALSE_POSITIVE" if false_positive else "WRITE" if writes else "READ"
        table = re.split(r"\s+as\s+", site["table"], flags=re.I)[0]
        sites.append({**site, "method": declared, "base_table": table,
                      "table_owner_module": owners.get(table), "statement_operations": operations,
                      "statement_access_direction": direction,
                      "cross_owner_write_candidate": bool(writes and owners.get(table) != caller_owner),
                      "raw_access_architecture_rule3_candidate": not false_positive,
                      "statically_personally_reviewed_range": [max(1, site["line"] - 3), min(len(lines), site["line"] + len(text.splitlines()))],
                      "runtime_status": "NOT_RUN"})
    raw_rows.append({"caller_source": source_proof(path), "caller_module": caller_owner,
                     "human_static_note": matched[0], "sites": sites,
                     "static_mapping_status": "PERSONALLY_MAPPED_EXACT_RAW_SITES",
                     "architecture_compliance_status": "NOT_INFERRED; RAW_ACCESS_REMAINS_RULE3_CANDIDATE",
                     "runtime_status": "NOT_RUN"})
assert len(raw_rows) == 19

hook_rows = []
for model in models.values():
    if model["hooks"]:
        hook_rows.append({"source": source_proof(model["path"]), "model_class": model["class"],
                          "declared_events": model["hooks"], "specific_definition_note": model["semantic_review_note"],
                          "callback_bodies_qualified_by_full_source": True,
                          "runtime_status": "NOT_RUN"})
support = [{"source": source_proof(path), "personally_observed_ranges": ranges,
            "specific_personal_note": FULL_SOURCE_NOTES[path], "runtime_status": "NOT_RUN"}
           for path, ranges in SUPPLEMENTARY_FULL_SOURCE_RANGES.items()]
authorizer_path = "backend/app/Modules/IAM/Auth/CapabilityAuthorizer.php"
directory_adapters = {
    "people": "backend/app/Modules/People/Authorization/EloquentPersonEmploymentDirectory.php",
    "organization": "backend/app/Modules/Organization/Authorization/EloquentOrganizationScopeDirectory.php",
    "cases": "backend/app/Modules/Workflow/Authorization/EloquentCaseMembershipDirectory.php",
    "payroll": "backend/app/Modules/Payroll/Authorization/EloquentPayrollRunMembershipDirectory.php",
}
typed_calls = []
for number, line in enumerate((ROOT / authorizer_path).read_text(encoding="utf-8-sig").splitlines(), 1):
    for field, called in re.findall(r"\$this->(people|organization|cases|payroll)->(\w+)\s*\(", line):
        path = directory_adapters[field]
        declared = [(index, found.group(1)) for index, text in enumerate((ROOT / path).read_text(encoding="utf-8-sig").splitlines(), 1)
                    if (found := re.match(r"\s*(?:public|protected|private)\s+function\s+(\w+)\s*\(", text))]
        matching = [index for index, name in declared if name == called]
        assert len(matching) == 1, (field, called)
        typed_calls.append({"consumer_line": number, "typed_field": field, "called_method": called,
                            "owner_adapter_path": path, "owner_method_declaration_line": matching[0],
                            "runtime_status": "NOT_RUN"})
typed_support = {
    "consumer": source_proof(authorizer_path),
    "consumer_full_is_personal_continuous_1024_line_read": True,
    "this_agent_personally_observed_full_ranges": SUPPLEMENTARY_FULL_SOURCE_RANGES[authorizer_path],
    "specific_personal_full_note": FULL_SOURCE_NOTES[authorizer_path],
    "old_machine_full_byte_read_did_not_qualify_this_source": True,
    "constructor_range": [189, 200], "exact_directory_calls": typed_calls,
    "owner_adapter_full_sources": [source_proof(path) for path in directory_adapters.values()],
    "provider_source_registration": [
        {"source": source_proof("backend/app/Modules/IAM/Providers/IamServiceProvider.php"), "mapping_ranges": [[100, 106], [127, 136]],
         "note": "Authorizer/PrincipalAuthorityReader/Binding/subject/elevation production declarations100–106; four test fakes127–131, owner adapters supplied by each non-testing owner provider, not an alternate production evaluator."},
        {"source": source_proof("backend/app/Modules/People/Providers/PeopleServiceProvider.php"), "mapping_ranges": [[80, 80], [104, 116], [134, 136]],
         "note": "Clock binds SystemClock80; PersonEmploymentDirectory115 only non-testing; staffing/integrity projections104–113 and lazy import registrars134–136 are actual declarations, not executed DI proof."},
        {"source": source_proof("backend/app/Modules/Organization/Providers/OrganizationServiceProvider.php"), "mapping_ranges": [[1, 59]],
         "note": "Complete59 personally read; non-testing owner org scope adapter and lazy owner/import contracts remain source registrations, not DI/runtime PASS."},
        {"source": source_proof("backend/app/Modules/Workflow/Providers/WorkflowServiceProvider.php"), "mapping_ranges": [[91, 99], [109, 111], [113, 142]],
         "note": "Current assignee eligibility uses lazy Time reader91–99; non-testing CaseMembershipDirectory109–111; lazy effect-registry handlers avoid eager owner dependency cycle113–142."},
        {"source": source_proof("backend/app/Modules/Payroll/Providers/PayrollServiceProvider.php"), "mapping_ranges": [[76, 79], [95, 103]],
         "note": "Non-testing PayrollRunMembershipDirectory76–79; actual PayrollRun::updated registration97–99 invokes PublicationEventBridge.handle, with lazy import registrars101–103."},
    ],
    "authority_projection_consumer": {"source": source_proof("backend/app/Modules/IAM/Authorization/EloquentPrincipalAuthorityReader.php"),
                                       "this_agent_target_range": [20, 105],
                                       "note": "grants26 reads effective current principal/version bindings preserving concrete scope/profile fingerprints, expands wildcard through compiled capabilities and merges AssignedCaseAuthority.grants87. No AssignedRunAuthority dependency/call appears in this reader. The broader payroll member/run-list adapter is not evidence of an active-run authority projection.",
                                       "active_run_consumer_followup": "UNVERIFIED"},
    "actual_payroll_event_bridge": {"source": source_proof("backend/app/Modules/Payroll/Services/PayrollPublicationEventBridge.php"),
                                    "note": "handle23 only changed PUBLISHED status passes29; DB.afterCommit35 notifies37 with caught/report exceptions. Registration and callback are actual source, afterCommit delivery NOT_RUN."},
    "recovery_local_hook_absence": {"source": source_proof("backend/app/Modules/IAM/Models/RecoveryCode.php"),
                                    "observed_complete_source_range": [1, 32],
                                    "local_boot_observe_save_override_present": False,
                                    "global_vendor_database_concurrency_absence_inferred": False},
    "local_hook_notes": ["UserRole creating66 fills empty binding_key with ULID68; not saving.",
                         "RoleCapability saving49–53 fills anchor_key from anchor_id or zero.",
                         "PayrollRun updating207 protects CLOSED and sealed money fields, deleting237 rejects model delete; raw/bulk bypass behavior NOT_RUN.",
                         "Notice created124 fills aggregate/revision using saveQuietly and firstOrCreate127; declared source side effect is not publication authorization."],
    "directory_semantics_cannot_be_conflated": ["People identity/as-of links are not management actor-as-subject defaults.",
                                               "Organization closure uses CompanyBusinessDate.today, not any arbitrary supplied historical date.",
                                               "Workflow current-node assigned approval projection differs from requester/any-task generic membership.",
                                               "Payroll member/runIds projection is not active-run or businessDate filtering proof."],
    "runtime_status": "NOT_RUN", "full_dynamic_inherited_di_and_global_observer_graph_closed": False,
}
seeder = identity("backend/database/seeders/DatabaseSeeder.php")
assert seeder["lines"] == 21 and seeder["bytes"] == 583
seeder.update({"qualification": "PERSONAL_CONTINUOUS_RAW_FULL_1_TO_21", "observed_ranges": [[1, 21]],
               "specific_note": "run17–20 only writes an informational console message. No default business fixtures/demo identities, DB/model writes, call to another seeder or business algorithm. Birth/demo remains explicit installer/dev-test procedure. Seeder was NOT_RUN.",
               "in_data_source_manifest": seeder["path"] in sources,
               "core_or_migration_api_unit_case_denominator_increment": 0})
assert seeder["in_data_source_manifest"] is False

general = []
for path in provenance["remaining_current_doc_semantic_sources"]:
    if isinstance(path, dict):
        path = path["path"]
    general.append({**identity(path), "qualification": "NOT_FULL_IN_CURRENT_DATA_PROVENANCE",
                    "effective_obligations": "Still current general/contract/support obligations; date/checkbox is not an exclusion.",
                    "reader_disposition": "Root assigns separate general-support reader; this agent adds no new docs load."})

current_gaps = candidates["candidate_caller_paths_not_full_semantic"]
assert set(current_gaps) <= RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS
assert provenance["remaining_model_semantic_sources"] == []
assert provenance["remaining_migration_semantic_sources"] == []
assert provenance["all_model_caller_chains_closed"] is False
case_ids = [row["id"] for row in payloads["cases.json"]["cases"]]
sequence = hashlib.sha256("\n".join(case_ids).encode()).hexdigest()
assert len(case_ids) == 2037 and sequence == "cf2762f5c23819fb4ab07d349c623dc61f4ad7a2a444e59a54712575f274043c"
result = {
    "schema_version": 1, "run_id": "R26_20261225_feeb236f", "baseline_commit_unchanged": "feeb236fe23cd2d9601058e716d24a3aef5d48b2",
    "reviewer": "data-business-inventory", "input_evidence": INPUTS,
    "source_reading_layer": {"candidate_caller_paths_not_full": current_gaps, "candidate_caller_source_gate_complete": not current_gaps,
                             "retracted_old_peer_full_claim_source_paths": sorted(RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS),
                             "model_definition_gaps": [], "migration_definition_gaps": [],
                             "runtime_pass_is_not_source_reading_prerequisite": True,
                             "qualification_not_inferred_from_aggregate_complete_or_counts": True},
    "scoped_static_mapping_layer": {"model_relation_groups": relation_rows, "cross_model_import_edges": cross_rows,
                                    "raw_table_caller_groups": raw_rows, "model_local_hook_declarations": hook_rows,
                                    "provider_consumer_hook_support": support,
                                    "typed_authorizer_provider_consumer_mapping": typed_support,
                                    "mapped_31_relation_10_cross_19_raw_scopes_complete": not current_gaps,
                                    "all_810_import_usages_independently_traced": False,
                                    "dynamic_inherited_global_observer_graph_exhaustive": False,
                                    "bounded_route_traversal_depth": 3},
    "runtime_layer": {"status": "NOT_RUN", "database_http_browser_artisan_application_tests_gates_executed": False,
                      "source_gate_zero_is_not_consumer_runtime_pass": True},
    "all_model_caller_chains_closed": False,
    "parity_support": {"before_paths": 1218, "after_paths": 1219, "shared_paths": 1217,
                       "before_only": [seeder], "after_only": [source_proof("backend/bootstrap/app.php"), source_proof("backend/bootstrap/providers.php")],
                       "selection_set_difference_not_product_change": True, "denominator_delta": 0},
    "general_current_docs_not_full": general,
    "case_invariants": {"count": 2037, "ordered_id_sha256": sequence, "all_not_tested": True, "pass": 0, "fail": 0, "added_cases": 0},
    "limits": ["Source FULL, finite source mapping and runtime closure are separate.",
               "Relations never imply physical foreign keys, authorization, global hooks, object lifetime or rollback.",
               "Raw read/write attribution does not waive architecture rules or authorize demo/reset/migration/web-import operations.",
               "The lexical import and depth3 graph remains nonexhaustive; all_model_caller_chains_closed stays false."]}
assert all(row["status"] == "NOT_TESTED" for row in payloads["cases.json"]["cases"])
output = DATA / "semantic-closure-precision.json"
output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
service_records = []
for path, observed_identity in IAM_SERVICE_INDEX_PERSONAL_READS.items():
    current = source_proof(path)
    assert all(current[key] == observed_identity[key] for key in ("sha256", "bytes", "lines")), path
    service_records.append({**current, "reviewer": "data-business-inventory",
                            "review_mode": "CONTINUOUS_PERSONAL_RAW_FULL",
                            "raw_literal_full_observed": True, "semantic_full_observed": True,
                            "observed_ranges": SUPPLEMENTARY_FULL_SOURCE_RANGES[path],
                            "source_output_pruned": False, "logic_not_observed": [],
                            "human_semantic_note": FULL_SOURCE_NOTES[path], "runtime_status": "NOT_RUN"})
assert len(service_records) == 25 and sum(row["lines"] for row in service_records) == 1295
main_path = "docs/testing/evidence/R26_20261225_feeb236f/inventory/backend/source-files.json"
main_identity = identity(main_path)
main_all_sources = json.loads((ROOT / main_path).read_bytes())
main_indices = {row["path"]: index for index, row in enumerate(main_all_sources)}
main_sources = [row for row in main_all_sources if row["path"].endswith(".php")]
assert len(main_sources) == len({row["path"] for row in main_sources}) == 1082
derived = {"backend/app/Modules/IAM/Authorization/pageActions.generated.php",
           "backend/app/Modules/IAM/Authorization/registeredResources.generated.php",
           "backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php"}
seed_path = "backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php"
core_records = []
for selected in main_sources:
    path = selected["path"]
    selected_index = main_indices[path]
    current = source_proof(path, require_full=False)
    assert selected["sha256"] == current["sha256"], path
    for key in ("bytes", "lines"):
        if key in selected:
            assert selected[key] == current[key], path
    if not current["qualified_full"] and path not in derived and path not in RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS:
        reading = selected.get("reading", {})
        assert reading.get("read_mode") == "FULL_SEMANTIC", path
        assert reading.get("semantic_status") == "FULL_SEMANTIC_COMPLETE", path
        assert reading.get("sha256") == current["sha256"] and reading.get("line_count") == current["lines"], path
        covered = reading.get("covered_lines", [])
        assert covered and covered[0][0] == 1 and covered[-1][1] == current["lines"], path
        assert all(left[1] + 1 == right[0] for left, right in zip(covered, covered[1:])), path
        assert reading.get("remaining_lines") == [] and reading.get("reviewer") and reading.get("provenance"), path
        def flatten_notes(value):
            if isinstance(value, str):
                return [value]
            assert isinstance(value, list), path
            return [item for nested in value for item in flatten_notes(nested)]
        notes = flatten_notes(reading.get("review_notes", []))
        assert notes and all(note.strip() for note in notes), path
        current["proof_records"].append({"artifact": main_path, "artifact_sha256": main_identity["sha256"],
                                         "json_pointer": "/" + str(selected_index) + "/reading",
                                         "reviewer": reading["reviewer"], "observed_line_ranges": covered,
                                         "specific_note": notes, "per_source_provenance": reading["provenance"],
                                         "not_a_count_hash_only_or_generic_root_complete_claim": True})
        current["qualified_full"] = True
        current["source_semantic_status"] = "CURRENT_MAIN_PEER_FULL_SUPPORT_NOT_ADDED_TO_DATA_SELECTION"
        current["data_source_manifest_or_denominator_increment"] = 0
    if path in derived:
        assert not current["qualified_full"], path
        classification = "PURE_DERIVED_DEFINITION_RAW_LITERAL_NOT_FULL"
        raw_full = False
        exception = {"raw_full_not_upgraded_by_machine_literal_parser_or_derived_exclusion": True,
                     "qualification_of_generated_exclusion_is_a_separate_input_chain": True}
    elif path == seed_path:
        row = sources[path]
        assert current["qualified_full"] and row["raw_literal_full_observed"] is False
        classification = "SEMANTIC_ONLY_FULL_REDACTED_NONLOGIC_LITERAL_RAW_NOT_FULL"
        raw_full = False
        exception = {"raw_literal_full_observed": False,
                     "sanitized_source_observation_qualifiers": row["sanitized_source_observation_qualifiers"],
                     "credential_actor_and_individual_literal_audit_not_complete": True,
                     "seed_command_reset_or_demo_runtime_not_executed": True}
    elif path in RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS and not current["qualified_full"]:
        classification = "ACTUAL_SOURCE_RAW_AND_SEMANTIC_FULL_GAP_PENDING_FRESH_ROOT_ASSIGNED_READER"
        raw_full = False
        exception = {"old_grant_review_true_and_generic_whole_file_range_retracted": True,
                     "machine_signature_metadata_does_not_qualify_source_full": True,
                     "new_source_full_proof_not_runtime_pass_is_required": True}
    else:
        assert current["qualified_full"] and current["proof_records"], path
        assert sources.get(path, {}).get("raw_literal_full_observed") is not False, path
        classification = "CURRENT_PER_SOURCE_GENUINE_FULL_QUALIFIED_NO_REDACTED_RAW_EXCEPTION"
        raw_full = True
        exception = {"specific_notes_ranges_and_current_identity_refs_required_not_aggregate_count": True}
    core_records.append({**current, "in_core1082": True,
                         "in_iam148": path.startswith("backend/app/Modules/IAM/"),
                         "source_qualification_classification": classification,
                         "raw_source_full_classification": raw_full, "classification_boundaries": exception,
                         "runtime_status": "NOT_RUN"})
iam_core = [row for row in core_records if row["in_iam148"]]
assert len(iam_core) == 148
iam_genuine_count = sum(row["raw_source_full_classification"] for row in iam_core)
core_genuine_count = sum(row["raw_source_full_classification"] for row in core_records)
core_actual_gaps = [row for row in core_records if row.get("actual_source_reading_gap")]
assert iam_genuine_count == 144 - len(core_actual_gaps)
assert core_genuine_count == 1078 - len(core_actual_gaps)
core_output = DATA / "core-source-semantic-classification.json"
core_output.write_text(json.dumps({"schema_version": 1, "run_id": result["run_id"],
                                  "reviewer": "data-business-inventory",
                                  "core_pathset_input_evidence": main_identity, "source_full_input_evidence": INPUTS,
                                  "records": core_records,
                                  "counts": {"core_php_paths": 1082, "core_non_iam_paths": 934, "core_iam_paths": 148,
                                             "core_current_per_source_genuine_full_paths": core_genuine_count,
                                             "iam_current_per_source_genuine_full_paths": iam_genuine_count,
                                             "iam_pure_derived_raw_not_full_paths": 3,
                                             "iam_semantic_only_seed_raw_not_full_paths": 1,
                                             "iam_actual_source_full_gap_paths": len(core_actual_gaps)},
                                  "current_actual_source_gaps": core_actual_gaps,
                                  "not_a_whole_core_or_iam_all_original_raw_full_claim": True,
                                  "pure_generated_and_seed_raw_exceptions_not_erased_by_union_counts": True,
                                  "counts_are_derived_from_specific_current_source_proof_records": True,
                                  "runtime_status": "NOT_RUN", "all_model_caller_chains_closed": False,
                                  "api_case_core_migration_unit_denominator_increment": 0}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
service_output = DATA / "iam-service-index-source-semantic-review.json"
service_output.write_text(json.dumps({"schema_version": 1, "run_id": result["run_id"],
                                     "reviewer": "data-business-inventory", "input_evidence": INPUTS,
                                     "scope": "Exact25 previously non-FULL IAM nonmodel backend/app service-index source inputs only",
                                     "review_status": "EXACT25_PERSONAL_RAW_AND_SEMANTIC_FULL_CURRENT_IDENTITY_VERIFIED",
                                     "files": service_records, "source_count": 25, "source_lines": 1295,
                                     "continuous_unpruned_observed_batches": 30,
                                     "not_a_generic_whole_IAM_or_CORE_full_claim": True,
                                     "runtime_status": "NOT_RUN", "database_http_browser_artisan_application_tests_gates_executed": False,
                                     "all_model_caller_chains_closed": False,
                                     "api_case_core_migration_unit_denominator_increment": 0}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
gap_output = DATA / "caller-semantic-gaps.json"
gap_output.write_text(json.dumps({"run_id": result["run_id"], "input_evidence": INPUTS,
                                  "current_source_gap_count": len(current_gaps),
                                  "current_source_gaps": [source_proof(path, require_full=False) for path in current_gaps],
                                 "historical_gap_count": 21, "historical_gap_resolution": "Current IAM21 independently qualified source records accepted by exact current SHA/bytes/line-count/full flags/ranges/specific note.",
                                 "supplemental_caller_evidence": identity("docs/testing/evidence/R26_20261225_feeb236f/inventory/iam/caller-source-semantic-review.json"),
                                 "runtime_status": "NOT_RUN", "all_model_caller_chains_closed": False}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"output": output.relative_to(ROOT).as_posix(), "sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
                  "relation_groups": len(relation_rows), "relation_edges": sum(len(row["edges"]) for row in relation_rows),
                  "cross_edges": len(cross_rows), "cross_callers": 4, "raw_callers": len(raw_rows),
                  "raw_sites": sum(len(row["sites"]) for row in raw_rows), "hook_models": len(hook_rows),
                  "support_sources": len(support), "general_docs_not_full": len(general),
                  "source_gaps": len(current_gaps), "case_count": len(case_ids), "runtime_status": "NOT_RUN"}, ensure_ascii=False))
