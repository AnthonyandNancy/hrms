"""Strict literal parsing and source-qualified derived manifests; no PHP/JS execution."""

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[6]
DATA = Path(__file__).resolve().parent
IAM = DATA.parent / "iam"
FR = DATA.parent / "frontend"


def ident(path):
    raw = (ROOT / path).read_bytes()
    return {"path": path, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw),
            "lines": len(raw.decode("utf-8-sig").splitlines())}


class Literal:
    def __init__(self, text, language):
        self.text = text
        self.pos = 0
        self.language = language

    def skip(self):
        while self.pos < len(self.text):
            if self.text[self.pos].isspace():
                self.pos += 1
            elif self.text.startswith("//", self.pos):
                end = self.text.find("\n", self.pos)
                self.pos = len(self.text) if end < 0 else end + 1
            elif self.text.startswith("/*", self.pos):
                end = self.text.find("*/", self.pos + 2)
                assert end >= 0, "Unterminated comment"
                self.pos = end + 2
            else:
                break

    def take(self, token):
        self.skip()
        assert self.text.startswith(token, self.pos), ("Expected token", token, self.pos)
        self.pos += len(token)

    def string(self):
        quote = self.text[self.pos]
        self.pos += 1
        chars = []
        while self.pos < len(self.text):
            char = self.text[self.pos]
            self.pos += 1
            if char == quote:
                return "".join(chars)
            if char == "\\":
                assert self.pos < len(self.text), "Trailing string escape"
                escaped = self.text[self.pos]
                self.pos += 1
                if escaped in ("\\", quote):
                    chars.append(escaped)
                elif self.language == "php":
                    chars.extend(("\\", escaped))
                elif escaped in "nrtbf":
                    chars.append({"n": "\n", "r": "\r", "t": "\t", "b": "\b", "f": "\f"}[escaped])
                elif escaped == "u":
                    digits = self.text[self.pos:self.pos + 4]
                    assert re.fullmatch(r"[0-9a-fA-F]{4}", digits)
                    chars.append(chr(int(digits, 16)))
                    self.pos += 4
                else:
                    raise AssertionError("Unsupported JS string escape")
            else:
                chars.append(char)
        raise AssertionError("Unterminated string")

    def value(self):
        self.skip()
        start = self.pos
        children = []
        char = self.text[self.pos]
        if char in "'\"":
            assert char == "'" or self.language == "js", "Only single-quoted PHP literals accepted"
            value = self.string()
        elif char in "[{":
            closing = "]" if char == "[" else "}"
            assert char == "[" or self.language == "js"
            self.pos += 1
            self.skip()
            named = char == "{"
            items, mapping = [], {}
            while not self.text.startswith(closing, self.pos):
                self.skip()
                if named and self.language == "js" and self.text[self.pos] not in "'\"":
                    found = re.match(r"[A-Za-z_$][\w$]*", self.text[self.pos:])
                    assert found, "Only plain-map literal keys accepted"
                    key = found.group()
                    self.pos += len(key)
                    self.take(":")
                    child = self.value()
                else:
                    first = self.value()
                    self.skip()
                    if self.language == "php" and self.text.startswith("=>", self.pos):
                        named = True
                        assert not items, "Mixed numeric/map PHP array rejected"
                        key = first[0]
                        assert isinstance(key, str), "Only string JSON-map keys accepted"
                        self.pos += 2
                        child = self.value()
                    elif named:
                        key = first[0]
                        self.take(":")
                        child = self.value()
                    else:
                        key = len(items)
                        child = first
                if named:
                    assert key not in mapping, "Duplicate literal key rejected"
                    mapping[key] = child[0]
                else:
                    items.append(child[0])
                children.append((key, child))
                self.skip()
                if self.text.startswith(",", self.pos):
                    self.pos += 1
                    self.skip()
                else:
                    assert self.text.startswith(closing, self.pos), "Unexpected nonliteral expression"
            self.pos += 1
            value = mapping if named else items
        else:
            found = re.match(r"(?:true|false|null)(?![\w$])|-?\d+(?![\w.])", self.text[self.pos:])
            assert found, "Executable/nonliteral or unsupported numeric token rejected"
            token = found.group()
            self.pos += len(token)
            value = {"true": True, "false": False, "null": None}.get(token) if token in {"true", "false", "null"} else int(token)
        end = self.pos
        return value, [self.text.count("\n", 0, start) + 1, self.text.count("\n", 0, end) + 1], children

    def php_document(self):
        self.take("<?php")
        self.take("declare(strict_types=1);")
        self.take("return")
        root = self.value()
        self.take(";")
        self.skip()
        assert self.pos == len(self.text), "Trailing executable PHP rejected"
        return root


def esc(value):
    return str(value).replace("~", "~0").replace("/", "~1")


def compare_tree(node, expected, pointer, chain, empty_arrays):
    value, lines, children = node
    if value == [] and expected == {}:
        empty_arrays.append(pointer)
        value = {}
    assert type(value) is type(expected), ("Normalized type mismatch", pointer)
    if isinstance(expected, dict):
        assert set(value) == set(expected), ("Normalized keys mismatch", pointer)
        for key, child in children:
            compare_tree(child, expected[key], pointer + "/" + esc(key), chain, empty_arrays)
    elif isinstance(expected, list):
        assert len(value) == len(expected), ("Normalized list length mismatch", pointer)
        for index, child in children:
            compare_tree(child, expected[index], pointer + "/" + str(index), chain, empty_arrays)
    else:
        assert value == expected, ("Normalized literal mismatch", pointer)
    chain.append({"normalized_json_pointer": pointer, "source_literal_lines": lines,
                  "value_type": type(expected).__name__, "exact_value_match": True})


fr_path = (FR / "source-files.json").relative_to(ROOT).as_posix()
fr = json.loads((FR / "source-files.json").read_bytes())
fr_sources = {row["path"]: row for row in fr["files"]}


def input_proof(path):
    row = fr_sources[path]
    current = ident(path)
    assert all(current[key] == row[key] for key in ("sha256", "bytes", "lines")), path
    assert row["reading_status"] == "FULL_SOURCE_READ" and row["notes"], path
    ranges = row["read_line_ranges"]
    assert ranges[0][0] == 1 and ranges[-1][1] == current["lines"]
    assert all(a[1] + 1 == b[0] for a, b in zip(ranges, ranges[1:]))
    return {**current, "qualified_full": True, "reviewer": row["reviewed_by"],
            "observed_ranges": ranges, "specific_notes": row["notes"],
            "peer_artifact": ident(fr_path), "denominator_borrowed": False}


inputs = [input_proof("frontend/src/authorization/uiBusinessPermissionCatalog.ts"), input_proof("frontend/src/router/registry.ts")]
text = (ROOT / inputs[0]["path"]).read_text(encoding="utf-8-sig")
source_literals = {}
for name in ("UI_BUSINESS_OPERATION_LABELS", "UI_BUSINESS_PERMISSIONS", "UI_BUSINESS_CONSUMERS"):
    found = re.search(r"export const " + name + r"[^=\n]*=", text)
    assert found, name
    parser = Literal(text, "js")
    parser.pos = found.end()
    source_literals[name] = parser.value()[0]
permissions = source_literals["UI_BUSINESS_PERMISSIONS"]
operation_labels = source_literals["UI_BUSINESS_OPERATION_LABELS"]
source_hash = hashlib.sha256(json.dumps({"version": 1, "operations": operation_labels, "permissions": permissions},
                                      sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
compiled_path = (IAM / "compiled-catalog.json").relative_to(ROOT).as_posix()
review_path = (IAM / "generated-definition-review.json").relative_to(ROOT).as_posix()
compiled = json.loads((IAM / "compiled-catalog.json").read_bytes())
reviews = json.loads((IAM / "generated-definition-review.json").read_bytes())
assert reviews["compiled_catalog_sha256"] == ident(compiled_path)["sha256"]
ui = compiled["ui_business_permissions"]
assert source_hash == ui["source_hash"] and ui["version"] == 1
source_rows = []
registered_pages = set(re.findall(r"\bname:\s*['\"]([^'\"]+)['\"]", (ROOT / inputs[1]["path"]).read_text(encoding="utf-8-sig")))
consumers = source_literals["UI_BUSINESS_CONSUMERS"]
consumed = {key for keys in consumers.values() for key in keys}
consumer_files = []
for path in consumers:
    assert (ROOT / path).is_file(), path
    consumer_files.append(ident(path))
for permission in permissions:
    assert permission["pageCode"] in registered_pages and permission["key"] in consumed
    assert permission["kind"] in {"RESOURCE", "TAB", "SECTION"}
    assert permission["responsibility"] and permission["label"] and type(permission["sortOrder"]) is int
    for operation in permission["operations"]:
        key = operation if isinstance(operation, str) else operation["key"]
        assert key in operation_labels
        label = operation if isinstance(operation, str) else operation.get("label", key)
        source_rows.append({"permission_key": permission["key"], "operation_key": key,
                            "page_code": permission["pageCode"], "kind": permission["kind"],
                            "label_zh": permission["label"], "operation_label_zh": label,
                            "responsibility_zh": permission["responsibility"], "sort_order": permission["sortOrder"]})
assert len(permissions) == 26 and len(source_rows) == 124
canon = lambda rows: sorted(json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(",", ":")) for row in rows)
assert canon(source_rows) == canon(ui["rows"])
assert len({(row["permission_key"], row["operation_key"]) for row in ui["rows"]}) == 124

generator_path = "scripts/generate_ui_business_permission_manifest.mjs"
generator = ident(generator_path)
assert generator["sha256"] == "aa11882048a1d2f0fb66e1b7275a80adb2c61cc9ee272083e0e71d0746e13653" and generator["lines"] == 310
generator.update({"qualified_full": True, "raw_literal_full_observed": True,
                  "observed_ranges": [[1, 100], [101, 200], [201, 300], [301, 310]], "reviewer": "data-business-inventory",
                  "specific_note": "Entire310 reviewed: balanced trusted code initializer extraction and Function source compilation105–126 (never executed here), registry pages129–134, consumer/page/kind/labels/sort/unique operation validation136–218, exact26-to124 flattening and locale sort221–261, stable-key SHA15–25/257, PHP escaping and TS/PHP/JSON/SQL emits264–292, mkdir/write explicit CLI294–310. No application business algorithm, external credential, authorization decision or runtime whitelist publication is added by the generator.",
                   "generator_executed": False})


def personal_input_proof(path, expected, length, note):
    current = ident(path)
    assert (current["sha256"], current["bytes"], current["lines"]) == expected, path
    assert length == current["lines"]
    return {**current, "qualified_full": True, "reviewer": "data-business-inventory",
            "qualification": "PERSONAL_CONTINUOUS_RAW_FULL",
            "observed_ranges": [[start, min(start + 99, length)] for start in range(1, length + 1, 100)],
            "source_output_pruned": False, "specific_personal_note": note,
            "machine_parsing_is_not_this_personal_read_evidence": True,
            "generator_or_application_executed": False, "denominator_increment": 0}


action_generator = personal_input_proof(
    "scripts/generate_action_manifest.mjs",
    ("6e362ed7b32334d17fc4d41c5b8e3c30538ab379dd79c2313c29967b73b9682f", 95790, 2319), 2319,
    "All2319 lines personally observed in24 consecutive unpruned <=100-line batches. Constants/public exact allowlist1-99 do not create broad unguarded-write exceptions. Quoted/comment/bracket lexer100-295 and registry301-357 extract code-owned pages; capability386-424 reads explicit catalog. Service index444-487 recursively reads every backend/app PHP source, indexes namespace/class/interface/public methods, and marks ambiguous short names: its source obligations extend beyond model callers. OpenAPI509-520, build538-620, bidirectional manifest626-808, capability gaps822-889 and workbench897-962 were read but never executed. Capability/read/menu/digest helpers964-1073 and resources1081-1234 preserve exact38-page/17-menu/447-API-capability/143-service-API/49-service-action contracts. Safe-value1236-1259, literal PHP1261-1284 and resource validations1286-1715 reject executable/unsafe/orphan/duplicate/mismatched shapes. Explicit gap dispositions1717-1765 and rows1772-1817 keep owned non-page gaps distinct; stale156 comment1770 is not current count evidence. CSV1824-1891 and validation1893-2112 handle quoting/header/complete coverage. PHP2118-2163 and TS2166-2188 are renderer source only. CLI2198-2319 reads five explicit inputs plus all-PHP service index, validates all artifacts, expects210/49/0 at2269, refuses writes on error2278-2283, and otherwise writes2286-2293; no CLI/JS/PHP/gate/runtime publication was run.")
action_input = personal_input_proof(
    "docs/generated/action-input.json",
    ("3eb069cd7a7379beaf23ec0db9def2a3c0e92d07d696402602b494bfce253fd5", 65635, 2143), 2143,
    "All2143 lines personally observed in22 consecutive unpruned <=100-line batches. Root actions has210 PAGE_ACTION rows with eight declared fields and optional services. Lines1-542 cover import/account-security/MFA, IAM users/roles/security, employee assignments/archive/restore/contracts, organization/notices/recruitment/parameters.543-962 cover six lifecycle operations, shifts/schedules/attendance close-reopen-recalculate, leave/on-behalf/cancel/revoke, overtime/travel and payroll create.963-1202 cover offers/convert, training/exams/notices/workflow; legacy-looking self request keys1153-1172 are source labels/capability declarations, not new business SELF authority or actor-as-subject evidence.1203-1583 cover performance/candidates/notifications, benefits/transactions/reversal, workflow decide/withdraw/effect retry, payroll review/approve/publish/correct/void/pay/close/member actions and contracts.1584-1751 explicitly name PageAdmin/PageUiPermission/PagePermission/PermissionAdmin owner service methods on IAM workbench actions.1753-2143 cover employee documents/subprofiles, acknowledgement/read, review/calibration, candidate communications/interviews, training/check-in/completion, IAM drafts, organization members/onboard/templates/statutory/reporting/attendance retry. All original endpoint parameter spelling is preserved in comparisons; eight input fields and optional services are exact-projected below. anchorTypes/fieldProfileMax come from the separate catalog and are not input fields. Source declarations do not prove HTTP/auth/binding/runtime behavior.")
owned_gaps = personal_input_proof(
    "docs/audit/2026-11-26-v2-action-gaps.json",
    ("3d4454a8be75b6445a1b005f9c13e0b366400ee1e8b3c3a52d4d3fdda0f6a13a", 14698, 341), 341,
    "All341 lines personally observed in four unpruned consecutive batches1-100/101-200/201-300/301-341. Root measuredAt/measurement/dispositionArtifact/pageGaps/gaps/capabilityGaps contains49 exact owned non-page gaps, empty page/capability gap arrays. Historical audit command strings1-41 were not executed; old dated173/15 and238/206/201/49/255 measurements do not replace current210 actions or453 primary operations. Every gap carries exact API/reason/owner/disposition. SERVICE_ACTION covers owning backend bindings/delegations/reporting/subscriptions/cases/lifecycle/payroll/people/field/time/import flows; INTERNAL_ACTION covers authentication/elevation/MFA/WebAuthn and delivery flows; NO_UI covers unexposed contract/document/performance/candidate/dictionary writes; DEPRECATED explicitly identifies legacy menu/employment/leave/organization/role compatibility APIs. Reasons declaring410/404/read-only/no frontend caller are source assertions, not current HTTP/DB test results. No wildcard gap exception or global source/runtime closure follows from empty arrays.")


def strict_json_source(proof):
    text = (ROOT / proof["path"]).read_text(encoding="utf-8-sig")
    actual = json.loads(text)
    parser = Literal(text, "js")
    node = parser.value()
    parser.skip()
    assert parser.pos == len(text) and node[0] == actual, proof["path"]
    chain, empty_arrays = [], []
    compare_tree(node, actual, "", chain, empty_arrays)
    assert not empty_arrays
    return actual, node, chain


action_document, action_node, action_pointer_chain = strict_json_source(action_input)
gap_document, gap_node, gap_pointer_chain = strict_json_source(owned_gaps)
assert set(action_document) == {"actions"}
assert len(action_document["actions"]) == 210 and len(gap_document["gaps"]) == 49
assert gap_document["pageGaps"] == [] and gap_document["capabilityGaps"] == []
compiled_actions = {(page, row["key"]): (index, row) for page, rows in compiled["page_actions"].items()
                    for index, row in enumerate(rows)}
assert len(compiled_actions) == 210
action_children = dict(dict(action_node[2])["actions"][2])
eight_fields = ("pageCode", "key", "label", "capability", "api", "ui", "confirm", "disposition")
action_rows = []
for index, row in enumerate(action_document["actions"]):
    assert set(row) in (set(eight_fields), set(eight_fields) | {"services"})
    assert row["disposition"] == "PAGE_ACTION"
    target_index, target = compiled_actions[(row["pageCode"], row["key"])]
    assert all(target[key] == row[key] and type(target[key]) is type(row[key]) for key in eight_fields)
    assert ("services" in target) == ("services" in row)
    if "services" in row:
        assert target["services"] == row["services"] and type(row["services"]) is list
    children = dict(action_children[index][2])
    action_rows.append({"input_json_pointer": "/actions/" + str(index),
                        "input_record_source_lines": action_children[index][1],
                        "input_field_source_lines": {key: child[1] for key, child in children.items()},
                        "compiled_json_pointer": "/page_actions/" + row["pageCode"].replace("~", "~0").replace("/", "~1") + "/" + str(target_index),
                        "all_eight_fields_type_and_value_exact": True,
                        "optional_services_presence_and_values_exact": True,
                        "catalog_added_anchor_fields_not_inferred_from_input": True, "runtime_status": "NOT_RUN"})
assert len({(row["pageCode"], row["key"]) for row in action_document["actions"]}) == 210

gap_children = dict(dict(gap_node[2])["gaps"][2])
service_actions = {row["api"]: (index, row) for index, row in enumerate(compiled["registered_resources"]["service_actions"])}
assert len(service_actions) == 49
gap_rows = []
for index, row in enumerate(gap_document["gaps"]):
    assert set(row) == {"api", "reason", "owner", "disposition"}
    assert all(type(row[key]) is str and row[key].strip() for key in row)
    assert row["disposition"] in {"SERVICE_ACTION", "INTERNAL_ACTION", "NO_UI", "DEPRECATED"}
    children = dict(gap_children[index][2])
    match = service_actions.get(row["api"])
    exact_reason = None
    if match is not None:
        prefixes = {"SERVICE_ACTION": "Service-only operation used by an owning backend/UI workflow; ",
                    "INTERNAL_ACTION": "Internal authentication or delivery flow; ",
                    "NO_UI": "No page action is exposed; ",
                    "DEPRECATED": "Deprecated compatibility or alias endpoint; "}
        assert match[1]["reason"] == prefixes[row["disposition"]] + row["reason"].strip()
        exact_reason = True
    gap_rows.append({"input_json_pointer": "/gaps/" + str(index),
                     "input_record_source_lines": gap_children[index][1],
                     "input_field_source_lines": {key: child[1] for key, child in children.items()},
                     "explicit_disposition": row["disposition"], "all_four_owned_fields_reviewed": True,
                     "compiled_service_action_pointer": "/registered_resources/service_actions/" + str(match[0]) if match else None,
                     "generator_exact_reason_prefix_and_input_reason_match": exact_reason,
                     "not_in_compiled_service_actions_is_not_runtime_404_or_broad_exemption": match is None,
                     "runtime_status": "NOT_RUN"})
assert len({row["api"] for row in gap_document["gaps"]}) == 49

data_path = DATA.relative_to(ROOT).as_posix() + "/source-files.json"
data_identity = ident(data_path)
data_sources = json.loads((DATA / "source-files.json").read_bytes())
data_source_rows = {row["path"]: row for row in data_sources["files"]}
data_full_refs = {}
for key in ("full_semantic_complete_sources", "verified_peer_full_semantic_sources"):
    for index, row in enumerate(data_sources["reading_provenance"][key]):
        data_full_refs.setdefault(row["path"], []).append(("/reading_provenance/" + key + "/" + str(index), row))


def data_input_proof(path):
    current = ident(path)
    row = data_source_rows.get(path)
    if row is not None:
        assert all(row[key] == current[key] for key in ("sha256", "bytes", "lines")), path
    refs = []
    for pointer, proof in data_full_refs.get(path, []):
        assert proof["sha256"] == current["sha256"] and proof["observed_line_ranges"], path
        assert proof.get("reason", proof.get("review_note")), path
        refs.append({"artifact_path": data_path, "artifact_sha256": data_identity["sha256"],
                     "json_pointer": pointer, "reviewer": proof["reviewer"]})
    full = bool(row and row["semantic_status"] in {"FULL_SEMANTIC_COMPLETE", "FULL_SEMANTIC_COMPLETE_BY_PEER"} and refs)
    raw_exception = bool(row and row.get("raw_literal_full_observed") is False)
    return {**current, "qualified_full": full, "specific_current_full_source_refs": refs,
            "current_data_semantic_status": row["semantic_status"] if row else "NOT_IN_DATA_MANIFEST",
            "genuine_raw_full_source_qualified": full and not raw_exception,
            "semantic_only_redacted_nonlogic_raw_exception": raw_exception,
            "machine_scanned_input_not_upgraded_to_human_full": True}


service_index_inputs = [data_input_proof(path.relative_to(ROOT).as_posix())
                        for path in sorted((ROOT / "backend/app").rglob("*.php"))]
service_index_remaining = [row for row in service_index_inputs if not row["qualified_full"]]
assert len(service_index_inputs) == 1062
pure_index_paths = {"backend/app/Modules/IAM/Authorization/pageActions.generated.php",
                    "backend/app/Modules/IAM/Authorization/registeredResources.generated.php",
                    "backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php"}
for row in service_index_inputs:
    pure_declaration_scan_excluded = False
    if row["path"] in pure_index_paths:
        text = (ROOT / row["path"]).read_text(encoding="utf-8-sig")
        Literal(text, "php").php_document()
        assert not re.search(r"^\s*(?:namespace\s+|(?:(?:final|abstract|readonly)\s+)*(?:class|interface)\s+|public\s+(?:static\s+)?function\s+)", text, re.M)
        pure_declaration_scan_excluded = True
    row["strict_pure_php_literal_no_service_index_declarations"] = pure_declaration_scan_excluded
    row["service_index_declaration_scan_source_scope_qualified"] = row["qualified_full"] or pure_declaration_scan_excluded
raw_service_index_remaining = [row for row in service_index_inputs if not row["genuine_raw_full_source_qualified"]]
other_action_inputs = [data_input_proof("backend/app/Modules/IAM/Authorization/CapabilityCatalog.php"),
                       input_proof("frontend/src/router/registry.ts")]
action_oas_inputs = [data_input_proof("docs/openapi/openapi.yaml"), data_input_proof("docs/openapi/iam.yaml")]
finite_index_scope_complete = all(row["service_index_declaration_scan_source_scope_qualified"] for row in service_index_inputs)
strict_action_source_eligibility = (all(row["qualified_full"] for row in [action_generator, action_input, owned_gaps] + other_action_inputs + action_oas_inputs)
                                    and all(row["genuine_raw_full_source_qualified"] for row in action_oas_inputs)
                                    and finite_index_scope_complete)
independent_chain_path = "docs/testing/evidence/R26_20261225_feeb236f/inventory/iam/generated-derivation-semantic-review.json"
independent_chain_identity = ident(independent_chain_path)
independent_chain = json.loads((ROOT / independent_chain_path).read_bytes())
# Eligibility is demonstrated locally from actual per-source proofs and exact
# parsers. The separate same-chain FINAL receipt is still pending; neither a
# root_complete flag nor the local eligibility alone grants these two exemptions.
independent_action_chain_final_verified = False
main_derived_chain_qualified = strict_action_source_eligibility and independent_action_chain_final_verified
action_generation_inputs = {
    "generator_personal_full": action_generator, "action_input_personal_full": action_input,
    "owned_gap_input_personal_full": owned_gaps,
    "action_input_entire_lossless_json_pointer_chain": action_pointer_chain,
    "owned_gap_entire_lossless_json_pointer_chain": gap_pointer_chain,
    "action210_to_compiled210_exact_eight_fields_optional_services": action_rows,
    "owned_gap49_exact_source_fields_and_finite_disposition_chain": gap_rows,
    "other_current_qualified_inputs": other_action_inputs,
    "openapi_input_source_proof": action_oas_inputs[0],
    "iam_merge_fragment_input_source_proof": action_oas_inputs[1],
    "service_index_generator_source_ranges": [[444, 487]],
    "service_index_all_current_backend_app_php_inputs": service_index_inputs,
    "service_index_all_current_php_input_count": len(service_index_inputs),
    "service_index_inputs_without_current_semantic_full_count": len(service_index_remaining),
    "service_index_inputs_without_current_semantic_full_paths": [row["path"] for row in service_index_remaining],
    "service_index_inputs_without_current_genuine_raw_full_count": len(raw_service_index_remaining),
    "service_index_inputs_without_current_genuine_raw_full_paths": [row["path"] for row in raw_service_index_remaining],
    "service_index_semantic_only_nonlogic_redacted_seed_count": sum(row["semantic_only_redacted_nonlogic_raw_exception"] for row in service_index_inputs),
    "service_index_strict_pure_php_no_declaration_exclusion_count": sum(row["strict_pure_php_literal_no_service_index_declarations"] for row in service_index_inputs),
    "service_index_semantic_input_scope_complete": not service_index_remaining,
    "finite_service_index_declaration_scan_input_scope_complete": finite_index_scope_complete,
    "all_service_index_original_sources_raw_full": not raw_service_index_remaining,
    "pure_generated_literal_index_no_declarations_not_equated_to_raw_full": True,
    "generation_chain_complete": main_derived_chain_qualified,
    "strict_actual_source_and_current_finite_index_eligibility": strict_action_source_eligibility,
    "independent_same_generation_chain_final_receipt": {"artifact": independent_chain_identity,
                                                       "current_status": independent_chain["status"],
                                                       "FINAL_same_chain_verified": independent_action_chain_final_verified,
                                                       "root_complete_or_scope_count_is_not_qualification": True},
    "independent_exact_lossless_parser_and_local_210_49_pointer_joins_error_count": 0,
    "pending_source_qualification_is_not_a_runtime_prerequisite_or_application_fail": True,
    "two_derived_exclusions_still_pending_not_changed_by_machine_lossless_comparison": not main_derived_chain_qualified,
    "catalog_anchor_fields_and_openapi_bidirectional_coverage_not_inferred_from_input_only": True,
    "runtime_status": "NOT_RUN", "case_api_core_migration_unit_denominator_increment": 0,
}
definitions = []
sections = ("page_actions", "registered_resources", "ui_business_permissions")
for index, (review, section) in enumerate(zip(reviews["definitions"], sections)):
    current = ident(review["path"])
    assert current["sha256"] == review["sha256"] and current["lines"] == review["lines"]
    assert review["normalized_definition_semantics_complete"] and review["semantic_summary"]
    node = Literal((ROOT / review["path"]).read_text(encoding="utf-8-sig"), "php").php_document()
    chain, empty_arrays = [], []
    compare_tree(node, compiled[section], "/" + section, chain, empty_arrays)
    assert review["raw_literal_full_observed"] is False and review["observed_line_ranges"] == []
    is_ui_definition = section == "ui_business_permissions"
    accepted = is_ui_definition or main_derived_chain_qualified
    definitions.append({"source": current, "qualification": "GENERATED_EXCLUDED_DERIVED_NO_LOGICAL_BODY" if accepted else "DERIVED_NORMALIZED_FULL_GENERATION_CHAIN_PENDING",
                        "qualified_source_exclusion": accepted, "raw_literal_full_observed": False,
                        "observed_raw_source_ranges": [], "independent_business_algorithm_or_interface_body": False,
                        "pure_literal_grammar_verified_without_execution": True,
                        "complete_current_raw_to_normalized_lossless_verified": True,
                        "empty_php_array_json_map_ambiguity_schema_resolved_at": empty_arrays,
                        "normalized_artifact": ident(compiled_path), "normalized_root_pointer": "/" + section,
                        "schema_keys_personally_reviewed": review["schema_keys"],
                        "peer_specific_definition_semantic_note": review["semantic_summary"],
                        "peer_definition_review_ref": {"artifact": ident(review_path), "json_pointer": "/definitions/" + str(index)},
                        "full_source_literal_to_normalized_pointer_chain": chain,
                         "generation_chain": {"generator": generator if is_ui_definition else action_generator,
                                               "qualified_inputs": inputs if is_ui_definition else [action_input, owned_gaps] + other_action_inputs + action_oas_inputs,
                                               "finite_service_index_proof_local_pointer": None if is_ui_definition else "/action_generation_chain_exact_pending",
                                              "complete": accepted, "runtime_publication_status": "NOT_RUN"},
                        "runtime_status": "NOT_RUN", "case_api_core_migration_unit_denominator_increment": 0})
assert definitions[2]["qualified_source_exclusion"]
assert all(row["qualified_source_exclusion"] is main_derived_chain_qualified for row in definitions[:2])
result = {"run_id": "R26_20261225_feeb236f", "reviewer": "data-business-inventory", "definitions": definitions,
          "ui_input_source_hash_independently_reconstructed": source_hash,
          "ui_flattened_124_records_exact_fields_verified": True, "ui_consumers_current_file_identities": consumer_files,
          "ui26keys_not124capabilities": True,
           "action_generation_chain_exact_pending": action_generation_inputs,
          "seed_demo_semantic_only": {"source": ident("backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php"),
                                      "peer_artifact": ident("docs/testing/evidence/R26_20261225_feeb236f/inventory/iam/console-review.json"),
                                      "qualification": "SANITIZED_STRUCTURAL_CONTROL_FLOW_MODEL_USE_REVIEW_1_TO_263",
                                      "raw_literal_full_observed": False, "redaction_is_nonlogical_token_elision_only": True,
                                      "outer_actor_writer_credential_assignment_not_closed": True, "run_reset_or_seed_authorized": False,
                                      "core_migration_api_unit_case_denominator_increment": 0},
          "all_model_caller_chains_closed": False,
          "runtime_status": "NOT_RUN", "php_javascript_generators_application_gates_database_http_browser_executed": False,
          "machine_extraction_or_root_complete_alone_is_not_semantic_full": True}
output = DATA / "generated-definition-qualification.json"
output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"path": output.relative_to(ROOT).as_posix(), "sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
                  "bytes": len(output.read_bytes()), "pure_derived_sources": 3,
                  "qualified_generated_exclusion": sum(row["qualified_source_exclusion"] for row in definitions),
                  "action_resources_generation_chain_pending": sum(not row["qualified_source_exclusion"] for row in definitions[:2]),
                  "strict_action_source_eligibility": strict_action_source_eligibility,
                  "independent_same_chain_FINAL_verified": independent_action_chain_final_verified,
                  "raw_literal_full_upgrades": 0,
                  "normalized_pointer_records": [len(row["full_source_literal_to_normalized_pointer_chain"]) for row in definitions],
                  "ui_source_hash_reconstructed": source_hash, "case_api_core_migration_unit_increment": 0}, ensure_ascii=False))
