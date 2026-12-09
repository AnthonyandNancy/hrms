"""Join OpenAPI response statuses to direct response expressions in pinned handler code.

Offline; no Laravel bootstrap, HTTP, test execution, or worktree controller imports.
This is a lower-bound candidate scan: syntactic branches do not prove reachability.
"""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

import yaml

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
PIN = "f75f088e43251a6ac4fbe4cf64c8c599081c5391"
SPEC = "docs/openapi/openapi.yaml"
FACTORY = "backend/app/Shared/ApiResponse.php"
ROUTE_INPUT = "backend-runtime-route-reconciliation.jsonl"
HANDLER_INPUT = "backend-runtime-entrypoints.jsonl"
REQUIRED_KEY = "#/components/parameters/IdempotencyKeyRequired"
PHP = HERE / "http-status-extract.php"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def read_locked(files):
    sizes = {}
    for row in git("ls-tree", "-rlz", PIN, "--", "backend/app", SPEC).split(b"\x00"):
        if row:
            meta, file = row.split(b"\t", 1)
            mode, object_type, oid, size = meta.split()
            if object_type == b"blob" and mode != b"120000":
                sizes[file.decode("utf-8")] = int(size), oid.decode("ascii")
    result, pending = {}, []

    def batch():
        raw = git("show", "--no-ext-diff", "--no-textconv", *[PIN + ":" + name for name in pending])
        offset = 0
        for name in pending:
            size, oid = sizes[name]
            blob = raw[offset : offset + size]
            assert git_blob_sha(blob) == oid, "Unexpected Git blob bytes: " + name
            result[name] = blob
            offset += size
        assert offset == len(raw)
        pending.clear()

    for name in files:
        assert name in sizes, name
        if sum(len(p) + len(PIN) + 2 for p in pending) + len(name) > 19000:
            batch()
        pending.append(name)
    if pending:
        batch()
    return result


def git_blob_sha(blob):
    from hashlib import sha1

    return sha1(b"blob " + str(len(blob)).encode("ascii") + b"\x00" + blob).hexdigest()


def rows(name):
    return [json.loads(line) for line in (HERE / name).read_text(encoding="utf-8").splitlines()]


def key_handler(row):
    name, sep, method = row["action"].partition("@")
    if row["source"] is None:
        return None
    assert row["handler_owner"] == name, "Inherited handling requires explicit source verification"
    return name + "@" + (method if sep else "__invoke")


def branch_state(known_success, unknown, missing):
    if missing:
        return "DIRECT_SUCCESS_MISSING_DECLARATION_CANDIDATE"
    if known_success:
        return "DIRECT_SUCCESS_LOCATED_OTHER_RETURNS_UNRESOLVED" if unknown else "DIRECT_SUCCESS_LOCATED"
    return "NO_DIRECT_SUCCESS_LOCATED"


def resolve_response(response, spec):
    # A Reference Object cannot override headers. Follow only catalog-local refs.
    seen = set()
    while "$ref" in response:
        ref = response["$ref"]
        assert ref.startswith("#/components/responses/") and ref not in seen, ref
        seen.add(ref)
        name = ref.rsplit("/", 1)[1].replace("~1", "/").replace("~0", "~")
        response = spec["components"]["responses"][name]
    return response


def render(args):
    route_rows = rows(ROUTE_INPUT)
    handler_rows = [r for r in rows(HANDLER_INPUT) if r["kind"] == "http_handler"]
    binding = {r["api"]: r for r in route_rows}
    handlers = {r["api"]: r for r in handler_rows}
    assert len(route_rows) == len(handler_rows) == len(binding) == len(handlers) == 449
    assert binding.keys() == handlers.keys()
    assert all(r["commit"] == PIN for r in [*route_rows, *handler_rows])
    for k, v in binding.items():
        assert v["exact_method_path_status"] == "MATCH"
        assert handlers[k]["action"] == v["runtime_binding"]["action"]
    keys = {api: key_handler(row) for api, row in handlers.items()}
    targets = sorted({k for k in keys.values() if k})
    files = [FACTORY, *sorted({r["source"]["file"] for r in handler_rows if r["source"]})]
    assert len(files) == len(set(files))
    locked = read_locked([SPEC, *files])
    source = {
        "targets": dict.fromkeys(targets, True),
        "sources": {f: locked[f].decode("utf-8-sig") for f in files},
    }
    proc = subprocess.run(
        [str((ROOT / ".tools/php/php.exe").resolve()), "-n", "-d", "memory_limit=512M", str(PHP)],
        input=json.dumps(source, ensure_ascii=True).encode(),
        stdout=subprocess.PIPE,
        check=True,
        cwd=ROOT,
    )
    ast = json.loads(proc.stdout)
    assert set(ast["methods"]) == set(targets)
    declared = yaml.safe_load(locked[SPEC])
    idempotency_definition = declared["components"]["parameters"]["IdempotencyKeyRequired"]
    assert idempotency_definition["required"] is True
    assert idempotency_definition["name"] == "Idempotency-Key" and idempotency_definition["in"] == "header"
    assert "returns HTTP 200 with Idempotency-Replayed true" in idempotency_definition["description"]
    result = []
    fresh = defaultdict(list)
    for api in sorted(binding):
        method, path = api.split(" ", 1)
        route = binding[api]
        path_item = declared["paths"][path]
        operation = path_item[method.lower()]
        assert operation["operationId"] == route["operation_id"]
        status_keys = sorted(map(str, operation["responses"]))
        assert all(re.fullmatch(r"[1-5](?:[0-9]{2}|XX)|default", key) for key in status_keys)
        success = sorted(k for k in status_keys if re.fullmatch(r"2(?:\d{2}|XX)", k))
        uses_replay_parameter = any(
            p.get("$ref") == REQUIRED_KEY for p in path_item.get("parameters", []) + operation.get("parameters", [])
        )
        replay_header_on = sorted(
            str(key) for key, response in operation["responses"].items()
            if any(h.lower() == "idempotency-replayed" for h in resolve_response(response, declared).get("headers", {}))
        )
        replay_200_key_missing = uses_replay_parameter and not {"200", "2XX", "default"}.intersection(status_keys)
        item = ast["methods"].get(keys[api])
        statement = []
        observation = "UNRESOLVED_HANDLER"
        absent = []
        undocumented_in_success_group = []
        sole_throw = None
        if item:
            coordinates = {k: item[k] for k in ("file", "line", "end_line")}
            assert handlers[api]["source"] == coordinates, (api, coordinates, handlers[api]["source"])
            statement = item["returns"]
            sole_throw = item["sole_throw"]
            literal = {str(r["status"]) for r in statement if r["status"] is not None}
            literal_success = sorted(k for k in literal if re.fullmatch(r"2\d\d", k))
            undocumented_in_success_group = [v for v in literal_success if v not in success and "2XX" not in success]
            absent = [] if "default" in status_keys else undocumented_in_success_group
            observation = branch_state(literal_success, any(r["status"] is None for r in statement), absent)
            if sole_throw is not None:
                assert not statement
                observation = "SOLE_THROW_NOT_A_SUCCESS_HANDLER"
            if absent:
                for code in absent:
                    fresh[api].append(code)
        result.append(
            {
                "commit": PIN,
                "api": api,
                "operation_id": operation["operationId"],
                "contract_source": route["contract_source"],
                "controller_source": handlers[api]["source"],
                "runtime_route_name": route["runtime_binding"]["name"],
                "runtime_action": handlers[api]["action"],
                "locked_response_keys": status_keys,
                "locked_2xx_response_keys": success,
                "literal_returns": statement,
                "sole_throw": sole_throw,
                "uses_idempotency_key_required_ref": uses_replay_parameter,
                "runtime_idempotent_command_middleware": any(
                    str(m).endswith(r"\IdempotentCommand") for m in route["runtime_binding"]["middleware"]
                ),
                "replay_header_documented_statuses": replay_header_on,
                "replay_200_key_missing_for_required_ref": replay_200_key_missing,
                "literal_2xx_not_in_explicit_success_group": undocumented_in_success_group,
                "literal_2xx_not_covered_by_contract_key": absent,
                "catalog_disposition": observation,
                "functional_runtime_status": "NOT_TESTED",
            }
        )
    assert set(fresh) <= binding.keys()
    # Known controls prevent counting a nested factory expression or confusing 410 with success.
    control = {r["api"]: r for r in result}
    assert control["POST /v1/engagement/notices/audience-preview"]["literal_2xx_not_covered_by_contract_key"] == ["200"]
    assert control["GET /v1/users"]["catalog_disposition"] == "DIRECT_SUCCESS_LOCATED"
    assert control["POST /v1/employments/{employment_id}/transfer"]["catalog_disposition"] == "UNRESOLVED_HANDLER"
    assert control["DELETE /v1/bindings/{id}"]["locked_2xx_response_keys"] == []
    assert control["POST /v1/org-units"]["sole_throw"] == {
        "line": 43, "new_exception_class": r"App\Shared\Exceptions\NotFoundOrForbiddenException"
    }
    assert control["POST /v1/org-units"]["runtime_idempotent_command_middleware"]
    for api in ("POST /v1/departments", "POST /v1/positions/{id}/requirements"):
        assert control[api]["replay_200_key_missing_for_required_ref"]
        assert control[api]["replay_header_documented_statuses"] == []
    assert "200" in next(r for r in result if r["operation_id"] == "timeOvertimeRequestsStore")["replay_header_documented_statuses"]
    parse_inputs = {ROUTE_INPUT: sha256((HERE / ROUTE_INPUT).read_bytes()).hexdigest(),
                    HANDLER_INPUT: sha256((HERE / HANDLER_INPUT).read_bytes()).hexdigest()}
    summary = {
        "commit": PIN,
        "tree": git("rev-parse", PIN + "^{tree}").decode("ascii").strip(),
        "evidence_limits": [
            "Controller method-level direct PHP returns only; excludes nested callbacks, thrown exceptions, internal command wrappers, vendor defaults, middleware and response rewriting.",
            "Literal return is a syntactic candidate. No reachability, correct success schema or deployed behavior is inferred.",
            "Missing direct success observation is not a defect; a matching status is not a runtime PASS.",
            "An exact IdempotencyKeyRequired reference plus a missing structured 200/2XX/default is contract triage only; it is not evidence that a route implements or reaches replay.",
        ],
        "factory_source": FACTORY,
        "factory_rules": ast["factory_rules"],
        "source_files": len(files),
        "distinct_resolved_handler_methods": len(targets),
        "operations": len(result),
        "operations_without_explicit_2xx": sum(not r["locked_2xx_response_keys"] for r in result),
        "parsed_return_leaves_expanded_per_operation": sum(len(r["literal_returns"]) for r in result),
        "literal_status_leaves_expanded_per_operation": sum(
            b["status"] is not None for r in result for b in r["literal_returns"]
        ),
        "return_form_dispositions": dict(sorted(Counter(r["catalog_disposition"] for r in result).items())),
        "literal_2xx_without_contract_key_by_operation": dict(fresh),
        "idempotency_key_required_references": sum(r["uses_idempotency_key_required_ref"] for r in result),
        "required_ref_without_200_2xx_range_or_default": sum(r["replay_200_key_missing_for_required_ref"] for r in result),
        "operations_declaring_replay_header_on_200": sum("200" in r["replay_header_documented_statuses"] for r in result),
        "source_blob_sha1": {f: git_blob_sha(b) for f, b in locked.items()},
        "evidence_input_sha256": parse_inputs,
        "replay_tool_sha256": {p.name: sha256(p.read_bytes()).hexdigest() for p in (Path(__file__), PHP)},
    }
    for name, expected in {
        "http-status-crosswalk.jsonl": "".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n" for row in result),
        "http-status-crosswalk-summary.json": json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
    }.items():
        path = HERE / name
        if args.write:
            path.write_bytes(expected.encode("utf-8"))
        elif path.read_bytes() != expected.encode("utf-8"):
            raise ValueError("Stale offline artifact: " + name)
    print(json.dumps({k: summary[k] for k in (
        "operations", "source_files", "distinct_resolved_handler_methods", "operations_without_explicit_2xx",
        "parsed_return_leaves_expanded_per_operation", "literal_status_leaves_expanded_per_operation",
        "return_form_dispositions", "literal_2xx_without_contract_key_by_operation", "idempotency_key_required_references",
        "required_ref_without_200_2xx_range_or_default", "operations_declaring_replay_header_on_200",
    )}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    flags = cli.add_mutually_exclusive_group(required=True)
    flags.add_argument("--write", action="store_true")
    flags.add_argument("--check", action="store_true")
    render(cli.parse_args())
