"""Validate artifact identities and links only; never executes application tests."""

import ast
import hashlib
import json
import re
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[6]
DATA = Path(__file__).resolve().parent
assert ROOT == Path("D:/code/ai/factoryHR").resolve()
assert DATA == ROOT / "docs/testing/evidence/R26_20261225_feeb236f/inventory/data"
NAMES = ("source-files.json", "tables.json", "modules.json", "flows.json", "cases.json", "summary.json")
raws = {name: (DATA / name).read_bytes() for name in NAMES}
payloads = {name: json.loads(raw) for name, raw in raws.items()}
sources = payloads["source-files.json"]
tables = payloads["tables.json"]
modules = payloads["modules.json"]
flows = payloads["flows.json"]
cases = payloads["cases.json"]["cases"]
summary = payloads["summary.json"]
counts = summary["counts"]
python_files = sorted(DATA.glob("*.py"))
for path in python_files:
    ast.parse(path.read_text(encoding="utf-8"), filename=str(path))

read_count = 0
for row in sources["files"]:
    if row["status"] != "READ":
        continue
    raw = (ROOT / row["path"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == row["sha256"], row["path"]
    assert len(raw) == row["bytes"] and len(raw.decode("utf-8-sig").splitlines()) == row["lines"], row["path"]
    read_count += 1
assert read_count == counts["source_read_files"]
stages = sources["reading_provenance"]["source_reading_stages"]
full_statuses = {"FULL_SEMANTIC_COMPLETE", "FULL_SEMANTIC_COMPLETE_BY_PEER"}
full_rows = [row for row in sources["files"] if row.get("semantic_status") in full_statuses]
nonraw_paths = {row["path"] for row in full_rows
                if row.get("raw_literal_full_observed") is False
                or row.get("peer_document_observation_qualifiers", {}).get("raw_full_observed") is False
                or row.get("peer_document_observation_qualifiers", {}).get("literal_full_observed") is False}
assert stages["manifest_paths"] == len(sources["files"]) == counts["source_manifest_files"]
assert stages["READ_fulltext_extraction_paths"] == read_count
assert stages["EXCLUDED_hash_only_paths"] == counts["source_excluded_hash_only_files"]
assert stages["semantic_full_current_per_source_qualified_paths"] == len(full_rows) == counts["unique_full_semantic_source_paths"]
assert stages["semantic_only_full_with_nonlogical_literal_raw_exception_paths"] == len(nonraw_paths)
assert {row["path"] for row in stages["semantic_only_nonraw_records"]} == nonraw_paths
assert stages["genuine_full_source_paths_without_recorded_nonraw_exception"] == len(full_rows) - len(nonraw_paths)
assert stages["READ_not_semantic_full_paths"] == read_count - len(full_rows)
assert stages["runtime_status"] == "NOT_RUN" and stages["all_model_caller_chains_closed"] is False
for row in sources["reading_provenance"]["peer_review_inputs"]:
    assert hashlib.sha256((ROOT / row["path"]).read_bytes()).hexdigest() == row["sha256"], row["path"]
    assert not row["rejected_source_records"], row["path"]
assert sources["reading_provenance"]["all_model_caller_chains_closed"] is False

case_ids = [row["id"] for row in cases]
sequence_sha = hashlib.sha256("\n".join(case_ids).encode()).hexdigest()
assert len(cases) == len(set(case_ids)) == 2037
assert sequence_sha == "cf2762f5c23819fb4ab07d349c623dc61f4ad7a2a444e59a54712575f274043c"
assert all(row["status"] == "NOT_TESTED" for row in cases)
assert counts["cases_pass"] == counts["cases_fail"] == 0
assert len(flows["flows"]) == 53 and len(modules["modules"]) == len(modules["pages"]) == 38
assert len(tables["tables"]) == 190
assert sum(len(row["fields"]) for row in tables["tables"]) == 2276
constraints = [constraint for table in tables["tables"] for constraint in table["constraints"]]
assert sum(row["kind"] in ("primary", "unique", "index") for row in constraints) == 629
assert sum(row["kind"] == "foreign" for row in constraints) == 13
assert sum(row["kind"] == "check" for row in constraints) == 7
assert tables["physical_constraint_rule_evidence"]["physical_trigger_count"] == 0
assert len(summary["unverified_questions"]) == 13 and all(row["status"] == "UNVERIFIED" for row in summary["unverified_questions"])
assert len(sources["migrations"]) == 137 and all(row["execution_status"] == "NOT_EXECUTED" for row in sources["migrations"])
assert counts["required_document_semantic_prerequisite_candidates"] == 79
assert counts["required_document_semantic_prerequisites_remaining_not_full"] == 0
assert counts["late_followup_plans_targeted_disposition_complete"] == 25
assert counts["late_followup_plans_pending_semantic_disposition"] == 0

def pointer(value, path):
    if path.startswith("#"):
        path = path[1:]
    assert path.startswith("/") or path == ""
    for part in path.split("/")[1:]:
        part = part.replace("~1", "/").replace("~0", "~")
        value = value[int(part)] if isinstance(value, list) else value[part]
    return value

peer_payloads = {}
for proof in sources["reading_provenance"]["verified_peer_full_semantic_sources"]:
    ref = proof["peer_evidence"]
    if ref["path"] not in peer_payloads:
        raw = (ROOT / ref["path"]).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == ref["sha256"]
        peer_payloads[ref["path"]] = json.loads(raw.decode("utf-8-sig"))
    original = pointer(peer_payloads[ref["path"]], ref["json_pointer"])
    assert original["path"] == proof["path"] and original["sha256"] == proof["sha256"]
    original_lines = original.get("lines", original.get("line_count"))
    if original_lines is not None:
        assert original_lines == proof["line_count"]

contract_path = ROOT / "docs/openapi/openapi.yaml"
contract_raw = contract_path.read_bytes()
contract_sha = hashlib.sha256(contract_raw).hexdigest()
contract = yaml.safe_load(contract_raw)
apis = {row["id"]: row for row in modules["api_operations"]}
global_ids = {row["id"] for row in modules["registered_global_api_methods"]}
assert len(apis) == 453 and len(global_ids) == 650
assert all(row["backend_global_operation_id"] in global_ids for row in apis.values())
module_map = {row["id"]: row for row in modules["modules"]}
flow_map = {row["id"]: row for row in flows["flows"]}
assert len(module_map) == 38 and len(flow_map) == 53
links = refs = table_pointers = referenced_parameters_unknown_required = 0
for row in cases:
    assert row["module_id"] in module_map and row["flow_id"] in flow_map
    assert row["flow_id"] in module_map[row["module_id"]]["flow_ids"]
    assert row["id"] in module_map[row["module_id"]]["case_ids"]
    assert row["backend_global_operation_ids"] == [apis[key]["backend_global_operation_id"] for key in row["apis"]]
    for link in row["source_contract_links"]:
        links += 1
        assert link["source"]["sha256"] == contract_sha
        operation = pointer(contract, link["source"]["json_pointer"])
        assert operation.get("operationId") == link["operation_id"]
        assert link["api"] in apis
        if link["request_body_json_pointer"]:
            pointer(contract, link["request_body_json_pointer"])
        pointer(contract, link["response_contract_json_pointer"])
        for reference in link["request_schema_references"]:
            pointer(contract, reference)
            refs += 1
        for parameter in link["parameter_contracts"]:
            if parameter["source_reference"]:
                assert parameter["required"] is None
                referenced_parameters_unknown_required += 1
            for reference in parameter["schema_references"]:
                pointer(contract, reference)
                refs += 1
        for target in link["entity_index_candidate_links"]:
            assert pointer(tables, target["json_pointer"])["name"] == target["table"]
            table_pointers += 1
for row in flows["flows"]:
    assert row["module_id"] in module_map
    assert all(step["api"] in apis and step["backend_global_operation_id"] in global_ids for step in row["steps"])
    assert set(row["backend_global_operation_ids"]) <= global_ids
for row in modules["modules"]:
    assert set(row["api_operation_ids"]) <= set(apis)
    assert set(row["backend_global_method_ids"]) <= global_ids
    assert set(row["case_ids"]) <= set(case_ids) and set(row["flow_ids"]) <= set(flow_map)
assert links == 2901 and refs == 2992
for constraint in constraints:
    evidence = constraint.get("physical_rule_evidence")
    if evidence:
        raw = (ROOT / evidence["path"]).read_bytes()
        assert hashlib.sha256(raw).hexdigest() == evidence["sha256"]
        actual = pointer(json.loads(raw), evidence["json_pointer"])
        assert actual["CONSTRAINT_NAME"] == constraint["name"]
        if constraint["kind"] == "check":
            assert actual["CHECK_CLAUSE"] == constraint["clause"]
        else:
            assert actual["UPDATE_RULE"] == constraint["on_update"] and actual["DELETE_RULE"] == constraint["on_delete"]

patterns = (r"\{\{[A-Z][A-Z0-9_]*_[A-Za-z0-9]+\}\}",
            r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----",
            r"(?:mysql|postgres(?:ql)?)://[^\s\"/:]+:[^\s\"/@]+@",
            r"eyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}")
sensitive_hits = {name: sum(len(re.findall(pattern, raw.decode("utf-8"))) for pattern in patterns) for name, raw in raws.items()}
assert not any(sensitive_hits.values()), "Potential sensitive credential material; never echo matched values"
all_data_files = sorted(DATA.glob("*.json")) + python_files
all_data_texts = [path.read_text(encoding="utf-8") for path in all_data_files]
all_data_sensitive_counts_only = [sum(len(re.findall(pattern, text)) for text in all_data_texts) for pattern in patterns]
assert not any(all_data_sensitive_counts_only), "Potential sensitive material in data JSON/Python; never echo matched values"

result = {"status": "STATIC_ARTIFACT_IDENTITIES_LINKS_AND_INVARIANTS_VERIFIED_ONLY",
          "artifact_sha256": {name: hashlib.sha256(raw).hexdigest() for name, raw in raws.items()},
          "python_ast_files": len(python_files), "current_read_source_sha_bytes_lines_verified": read_count,
          "case_contract_links": links, "local_schema_references": refs, "table_index_pointers": table_pointers,
          "referenced_parameter_required_preserved_unknown": referenced_parameters_unknown_required,
          "case_sequence_sha256": sequence_sha, "case_count": 2037, "flows": 53, "questions_unverified": 13,
          "physical_fk_rule_groups": 13, "physical_check_groups": 7, "physical_trigger_count": 0,
          "sensitive_pattern_hit_counts": sensitive_hits,
          "all_data_json_python_sensitive_pattern_counts_only": all_data_sensitive_counts_only,
          "all_data_json_python_sensitive_scan_file_count": len(all_data_files),
          "exact_original_peer_source_record_pointers_verified": len(sources["reading_provenance"]["verified_peer_full_semantic_sources"]),
          "current_source_reading_stages_verified": stages,
          "all_model_caller_chains_closed": False,
          "runtime_cases_executed": 0, "PASS": 0, "FAIL": 0,
          "applications_databases_http_browsers_gates_executed": 0}
(DATA / "static-verification.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(result, ensure_ascii=False))
