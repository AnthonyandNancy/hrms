"""Same-deployment ordinary browser query keys missing from the OpenAPI GET catalog.

Runs offline. Compares names only and keeps examples scoped to the current case
index. A server-side literal parser/validator is not proof of every query
branch, and a captured query alone is not proof the server consumes it.
"""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def load(name):
    return json.loads((ROOT / name).read_text(encoding="utf-8"))


def main():
    with (ROOT / "live-case-index.tsv").open(encoding="utf-8", newline="") as source:
        cases = {r["case_id"]: r for r in csv.DictReader(source, delimiter="\t")}
    with (ROOT / "backend-runtime-operation-input-catalog.jsonl").open(encoding="utf-8") as source:
        operations = {r["api"]: r for r in map(json.loads, source) if r["api"].startswith("GET ")}
    if len(operations) != 195:
        raise ValueError("Unexpected GET denominator; review normalizations")
    observations = defaultdict(set)

    def add(case, path, names):
        row = cases[case]
        keys = {v.split(" ", 1)[1] for v in row["api_observations"].split("|")
                if v.startswith(("P ", "F ", "O ", "C "))}
        api = "GET " + path
        if api not in keys or api not in operations:
            raise ValueError(f"Query evidence lacks an adjudicated operation link: {case} {api}")
        for name in names:
            observations[api, name].add(case)

    for row in load("mcp-people-workspaces.json")["steps"]:
        case = row["id"]
        for value in row.values():
            if isinstance(value, dict) and value.get("path") and value.get("query"):
                path = value["path"].replace("/v1/departments/{synthetic_id}/", "/v1/departments/{id}/")
                add(case, path, value["query"].keys())

    for i, view in enumerate(load("live-workspaces-observed.json")["views"], 1):
        case = f"LIVE-WS-{i:02d}"
        linked = {v.split(" ", 1)[1] for v in cases[case]["api_observations"].split("|") if v}
        for value in view["api"]:
            if value["method"] == "GET" and "GET " + value["path"] in linked:
                add(case, value["path"], value.get("params", {}).keys())

    governance = (
        ("governance-readonly-first.json", {"LIVE-RPT-001", "LIVE-RPT-002", "LIVE-WF-001", "LIVE-WF-002",
                                          "LIVE-WF-004", "LIVE-WF-005", "LIVE-NOTICE-001", "LIVE-NOTICE-002",
                                          "LIVE-ADM-001", "LIVE-ADM-003", "LIVE-ADM-004", "LIVE-ADM-006",
                                          "LIVE-ADM-007"}),
        ("governance-readonly-final.json", {"LIVE-ADM-002", "LIVE-MOVE-004"}),
        ("governance-readonly-targeted.json", {"LIVE-ADM-008", "LIVE-ADM-009", "LIVE-ADM-010"}),
        ("governance-readonly-filter-retest.json", {"LIVE-ADM-012", "LIVE-ADM-013", "LIVE-ADM-014"}),
    )
    for filename, ids in governance:
        for row in load(filename)["observations"]:
            if row["id"] not in ids:
                continue
            for req in row["network"]:
                path = req["path"].replace("/hr-employees/ui-permissions", "/{pageCode}/ui-permissions")
                names = set(req.get("query", {}))
                if filename == "governance-readonly-filter-retest.json":
                    allowlisted = set(req["queryKeys"])
                    if path != "/v1/users" or not allowlisted <= {"q", "status", "role_code", "page", "page_size"}:
                        raise ValueError("Unexpected role-filter query observation")
                    names.update(allowlisted)
                # These three exact-match checks used non-null in-memory expected values
                # (ACTIVE/LOCKED, catalog name, successful-login event type). Their
                # exported JSON never persists a raw unapproved query value.
                for name, matches in req.get("queryChecks", {}).items():
                    if matches and (row["id"], name) in {
                        ("LIVE-ADM-008", "status"), ("LIVE-ADM-009", "name"), ("LIVE-ADM-010", "action"),
                    }:
                        names.add(name)
                if names:
                    add(row["id"], path, names)

    rows = []
    for (api, name), seen in sorted(observations.items()):
        operation = operations[api]
        if any(p["location"] == "query" and p["field_path"] == name for p in operation["parameters"]):
            continue
        sources = set()
        for input_row in operation["request_input_observations"]:
            if input_row.get("field") == name and input_row.get("input_kind") in {"validate", "query", "integer", "boolean"}:
                src = input_row["source"]
                sources.add(f'{src["file"]}:{src["line"]}')
        note = ""
        if api == "GET /v1/employments/contracts/expiring" and name in {"page", "page_size"}:
            note = ("Current expiring() validates only within_days/as_of; ApiResponse::list "
                    "sets page=1 and page_size=max(1,count(items)). Zero-row sample did not test paging.")
        rows.append({
            "api": api, "query_key": name, "cases": "|".join(sorted(seen)),
            "contract_source": f'{operation["contract_source"]["file"]}:{operation["contract_source"]["line"]}',
            "runtime_controller_input_source": "|".join(sorted(sources)),
            "disposition": "SOURCE_INPUT_NOT_IN_OPENAPI" if sources else "ON_WIRE_ONLY_NOT_IN_OPENAPI",
            "limit": note or "Literal query observation; does not assert behavior for other inputs.",
        })

    output = ROOT / "live-api-query-deltas.tsv"
    with output.open("w", encoding="utf-8", newline="") as result:
        writer = csv.DictWriter(result, fieldnames=list(rows[0]), delimiter="\t", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    summary = {
        "get_inventory": len(operations),
        "distinct_observed_operation_query_key_pairs_in_selected_evidence": len(observations),
        "omitted_query_pairs": len(rows),
        "affected_operations": len({r["api"] for r in rows}),
        "by_disposition": dict(Counter(r["disposition"] for r in rows)),
        "limits": "Selected allowlisted network evidence only, query names not values. Not added to the OpenAPI field denominator or live case count.",
    }
    (ROOT / "live-api-query-deltas-summary.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8", newline="\n"
    )
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
