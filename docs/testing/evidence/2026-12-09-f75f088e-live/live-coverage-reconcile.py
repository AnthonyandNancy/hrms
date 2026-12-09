"""Reverse-join adjudicated samples to the locked deployment inventory.

Runs offline against sanitized audit attachments; no execution of HTTP or app
code. Outputs are evidence for the report, not an acceptance or coverage gate.
"""
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
STATUSES = ("PASS", "FAIL", "BLOCKED", "NOT_TESTED", "UNVERIFIED", "NOT_APPLICABLE")
NETWORK = {
    "P": "scope_pass",
    "F": "scope_fail",
    "O": "observed_only",
    "C": "request_involved_in_client_failure",
    "N": "not_sent_or_not_expected",
    "B": "blocked_control",
}

def check(condition, message):
    if not condition:
        raise ValueError(message)

def tsv_reader(name):
    with (HERE / name).open(encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle, delimiter="\t"))

def jsonlines(name):
    with (HERE / name).open(encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]

def sql_or_data_file(name):
    return (HERE / name).is_file() and (HERE / name).stat().st_size > 0

def parts(value):
    return [entry for entry in value.split("|") if entry]

def fmt(values):
    return "|".join(sorted(set(values)))

def count_status(values):
    counts = Counter(values)
    return {status: counts[status] for status in STATUSES}

def unique(rows, field, expected=None):
    data = {row[field]: row for row in rows}
    check(len(data) == len(rows), f"duplicate {field}")
    check(expected is None or len(data) == expected, f"wrong {field} denominator")
    return data

def reverse_files():
    cases = unique(tsv_reader("live-case-index.tsv"), "case_id")
    pages = unique(tsv_reader("frontend-static-inventory-pages.tsv"), "route", 39)
    routes = unique(jsonlines("backend-runtime-route-reconciliation.jsonl"), "api", 449)
    fields = jsonlines("backend-runtime-dto-field-input-catalog.jsonl")
    check(len(fields) == 34933, "field-inventory denominator changed")
    page_cases = defaultdict(lambda: defaultdict(list))
    api_cases = defaultdict(lambda: defaultdict(list))
    channel_cases = defaultdict(list)
    case_apis = {}
    for case, row in cases.items():
        state = row["status"]
        channel = row["channel"]
        check(re.fullmatch(r"LIVE-[A-Z0-9-]+", case), f"bad case id {case}")
        check(state in STATUSES and channel in ("MCP", "CHROMIUM"), f"bad disposition {case}")
        channel_cases[channel].append(state)
        files = parts(row["evidence"])
        check(files and all(sql_or_data_file(v) for v in files), f"evidence missing for {case}")
        for route in parts(row["page_templates"]):
            check(route in pages, f"unmapped route {route}")
            page_cases[route][state].append(case)
        case_apis[case] = {}
        for tagged in parts(row["api_observations"]):
            tag, api = tagged.split(" ", 1)
            check(tag in NETWORK and api in routes, f"unmapped operation {tagged}")
            check(api not in case_apis[case], f"duplicate operation in case {case}")
            check(tag not in "FC" or state == "FAIL", f"fail tag inconsistent with {case}")
            check(tag != "B" or state == "BLOCKED", f"blocked tag inconsistent with {case}")
            check(tag not in "PFCO" or state in ("PASS", "FAIL", "UNVERIFIED"),
                  f"observed tag with unexecuted {case}")
            case_apis[case][api] = tag
            api_cases[api][tag].append(case)

    page_rows = []
    def page_state(group):
        return next((s for s in ("FAIL", "PASS", "UNVERIFIED", "BLOCKED", "NOT_TESTED")
                     if group.get(s)), "NOT_TESTED")
    for route, definition in pages.items():
        group = page_cases[route]
        page_rows.append({
            "route": route,
            "page_code": definition["registry_page_code"],
            "entry_sfc": definition["entry_sfc"],
            "sample_disposition": page_state(group),
            "pass_cases": fmt(group["PASS"]),
            "fail_or_cross_page_fail_cases": fmt(group["FAIL"]),
            "blocked_cases": fmt(group["BLOCKED"]),
            "not_tested_cases": fmt(group["NOT_TESTED"]),
            "unverified_cases": fmt(group["UNVERIFIED"]),
            "full_control_scope_accepted": "no",
        })

    api_rows = []
    def api_state(group):
        return next((s for tag,s in (("F","FAIL"),("P","PASS"),("C","UNVERIFIED"),
                                    ("O","UNVERIFIED"),("B","BLOCKED")) if group.get(tag)),
                    "NOT_TESTED")
    for key, definition in routes.items():
        group = api_cases[key]
        row = {"api": key, "operation_id": definition["operation_id"],
               "declared_route": definition["runtime_binding"]["name"],
               "sample_disposition": api_state(group),
               "sample_request_observed": "yes" if any(group.get(s) for s in "PFOC") else "no"}
        row.update({label + "_cases": fmt(group[tag]) for tag, label in NETWORK.items()})
        row["full_param_status_scope_accepted"] = "no"
        api_rows.append(row)

    field_positions = defaultdict(list)
    def field_key(row):
        api = row.get("api")
        if row["kind"] == "operation_parameter" and api:
            return api, row["location"], row["field_path"]
        if row["kind"] == "response_property" and api:
            return api, "response:" + row["response_status"], row["field_path"]
        return None
    for line, row in enumerate(fields, 1):
        key = field_key(row)
        if key:
            field_positions[key].append(line)

    assertions = defaultdict(lambda: defaultdict(list))
    obs_count = 0
    found = set()
    for row in tsv_reader("live-api-field-assertions.tsv"):
        case = row["case_id"]
        api = row["api"]
        result = row["result"]
        check(case in cases and result in ("PASS", "FAIL"), "unknown field assertion")
        check(case_apis[case].get(api) in "PF" if api in case_apis[case] else False,
              f"field assertion requires adjudicated API link {case}: {api}")
        check(result == "PASS" or case_apis[case][api] == "F", f"field failure lacks API fail {case}")
        for field in parts(row["fields"]):
            key = api, row["selector"], field
            check(key in field_positions, f"unresolved OpenAPI field {case}: {key}")
            check((case, key) not in found, f"duplicate field assertion {case}: {key}")
            found.add((case, key))
            assertions[key][result].append(case)
            obs_count += 1
    field_rows = []
    field_rollup = defaultdict(Counter)
    for line, row in enumerate(fields, 1):
        key = field_key(row)
        hits = assertions.get(key, {})
        if hits:
            on_key = "FAIL" if hits.get("FAIL") else "PASS"
            site = "EXACT_PATH_SAMPLE" if len(field_positions[key]) == 1 else "SHARED_PATH_SAMPLE"
            # Matching path is identical across schema expansions; it does not independently
            # prove either expansion's conditional constraints.
            state = on_key if site == "EXACT_PATH_SAMPLE" else "UNVERIFIED"
        else:
            on_key, site, state = "", "NO_FIELD_ASSERTION", "NOT_TESTED"
        field_rollup[row["kind"]][state] += 1
        field_rows.append({
            "catalog_line": line,
            "kind": row["kind"],
            "api": row.get("api") or "",
            "schema_or_class": row.get("schema_root") or row.get("schema_name")
                               or row.get("class") or row.get("controller_or_request") or "",
            "position_or_status": key[1] if key else "",
            "field_path": row.get("field_path") or row.get("field") or "",
            "catalog_row_sample_disposition": state,
            "path_sample_disposition": on_key,
            "matching_basis": site,
            "pass_cases": fmt(hits.get("PASS", [])),
            "fail_cases": fmt(hits.get("FAIL", [])),
        })

    counts = count_status(r["status"] for r in cases.values())
    check(counts["PASS"] + counts["FAIL"] == sum(
        ch.count("PASS") + ch.count("FAIL") for ch in channel_cases.values()),
        "channel counters diverge")
    summary = {
        "revision_hint": "f75f088e",
        "evidence_limits": "Scoped sample assertions only; no per-page, per-operation, or per-schema sign-off.",
        "case_rows": len(cases),
        "case_disposition": counts,
        "executed_case_count": counts["PASS"] + counts["FAIL"],
        "case_disposition_by_channel": {c: count_status(v) for c, v in sorted(channel_cases.items())},
        "page_templates": len(pages),
        "page_sample_disposition": count_status(r["sample_disposition"] for r in page_rows),
        "page_templates_with_pass_or_fail_case": sum(r["sample_disposition"] in ("PASS", "FAIL") for r in page_rows),
        "api_operations": len(routes),
        "api_sample_disposition": count_status(r["sample_disposition"] for r in api_rows),
        "operations_with_observed_request": sum(r["sample_request_observed"] == "yes" for r in api_rows),
        "observed_operations_by_channel": {
            channel: len({api for case, by_api in case_apis.items() for api, tag in by_api.items()
                          if cases[case]["channel"] == channel and tag in "PFOC"})
            for channel in sorted(channel_cases)
        },
        "field_inventory_rows": len(fields),
        "field_inventory_disposition_by_kind": {k: count_status(v.elements()) for k, v in sorted(field_rollup.items())},
        "field_sample_assertions": obs_count,
        "logical_field_paths_touched": len(assertions),
        "logical_field_paths_by_selector": dict(Counter(key[1] for key in assertions)),
        "logical_field_paths_with_failure": sum(bool(v.get("FAIL")) for v in assertions.values()),
        "logical_field_paths_with_multiple_catalog_expansions": sum(len(field_positions[k]) != 1 for k in assertions),
    }
    def write_tsv(name, data):
        with (HERE / name).open("w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(data[0]), delimiter="\t", lineterminator="\n")
            writer.writeheader()
            writer.writerows(data)
    write_tsv("live-coverage-pages.tsv", page_rows)
    write_tsv("live-coverage-apis.tsv", api_rows)
    write_tsv("live-coverage-api-fields.tsv", field_rows)
    (HERE / "live-coverage-summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(summary, ensure_ascii=False, indent=2))

if __name__ == "__main__":
    reverse_files()
