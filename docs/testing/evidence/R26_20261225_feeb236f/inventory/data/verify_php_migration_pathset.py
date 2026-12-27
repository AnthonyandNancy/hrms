"""Verify path-set arithmetic and current source identity, not runtime closure."""

import hashlib
import json
from pathlib import Path


ROOT = Path(__file__).resolve().parents[6]
DATA = ROOT / "docs/testing/evidence/R26_20261225_feeb236f/inventory/data"
EXPECTED_ROOT = Path("D:/code/ai/factoryHR").resolve()
if ROOT != EXPECTED_ROOT or Path(__file__).resolve().parent != DATA:
    raise RuntimeError("Path-set verifier is outside its authorized data directory")

INPUTS = {
    "backend_main": ROOT / "docs/testing/evidence/R26_20261225_feeb236f/inventory/backend/source-files.json",
    "iam": ROOT / "docs/testing/evidence/R26_20261225_feeb236f/inventory/iam/source-files.json",
    "data": DATA / "source-files.json",
}
payloads = {}
input_hashes = {}
for kind, path in INPUTS.items():
    raw = path.read_bytes()
    payloads[kind] = json.loads(raw.decode("utf-8-sig"))
    input_hashes[kind] = {"path": path.relative_to(ROOT).as_posix(),
                          "sha256": hashlib.sha256(raw).hexdigest()}

backend = {row["path"]: row for row in payloads["backend_main"] if row["path"].endswith(".php")}
backend_full = {path for path, row in backend.items() if row.get("reading", {}).get("read_mode") == "FULL_SEMANTIC"}
iam = {row["path"]: row for row in payloads["iam"]["files"]
       if row["path"].startswith("backend/app/Modules/IAM/") and row["path"].endswith(".php")}
data = {row["path"]: row for row in payloads["data"]["files"]}
migrations = {path: row for path, row in data.items()
              if path.startswith("backend/database/migrations/") and path.endswith(".php") and row["status"] == "READ"}
production_paths = set(backend) | set(iam)
migration_paths = set(migrations)
intersection = production_paths & migration_paths
union = production_paths | migration_paths
assert len(backend) == 1082 and len(backend_full) == 934 and len(iam) == 148
assert set(iam) <= set(backend)
assert len(production_paths) == 1082 and len(migration_paths) == 137
assert len(intersection) == 0 and len(union) == 1219

records = []
for path in sorted(union):
    raw = (ROOT / path).read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    lines = len(raw.decode("utf-8-sig").splitlines())
    memberships = []
    source_inputs = []
    for label, mapping in (("backend_main", backend), ("iam", iam), ("data", migrations)):
        if path not in mapping:
            continue
        source = mapping[path]
        assert source["sha256"] == sha
        if "lines" in source:
            assert source["lines"] == lines
        if "bytes" in source:
            assert source["bytes"] == len(raw)
        memberships.append(label)
        source_inputs.append({**input_hashes[label], "metadata_fields_present": [key for key in ("sha256", "bytes", "lines") if key in source],
                              "missing_numeric_fields_are_computed_from_current_source_not_inferred_as_full_reading": True})
    records.append({"path": path, "sha256": sha, "bytes": len(raw), "lines": lines,
                    "in_production_php_set": path in production_paths,
                    "in_migration_set": path in migration_paths,
                    "source_memberships": memberships, "source_input_evidence": source_inputs,
                    "runtime_status": "NOT_TESTED"})

out = DATA / "php-migration-pathset.json"
result = {
    "run": "R26_20261225_feeb236f",
    "status": "CURRENT_SHA_BYTES_LINES_AND_PATHSET_ARITHMETIC_VERIFIED_ONLY",
    "reviewer": "data-business-inventory",
    "input_evidence": input_hashes,
    "counts": {"backend_main_production_php_paths": len(backend), "backend_non_iam_full_semantic_records": len(backend_full), "iam_nonempty_php_paths": len(iam),
               "production_php_paths": len(production_paths), "migration_paths": len(migration_paths),
               "overlapping_paths": len(intersection), "unique_union_paths": len(union),
               "production_source_lines": sum(row["lines"] for row in records if row["in_production_php_set"]),
               "migration_source_lines": sum(row["lines"] for row in records if row["in_migration_set"]),
               "union_unique_source_lines": sum(row["lines"] for row in records)},
    "overlap_records": [row for row in records if row["path"] in intersection],
    "prior_assumption_disposition": "Retracted the1218 assumption before artifact output: MAIN root array is1082 production PHP, not934.934 is its non-IAM FULL semantic subset.148 IAM PHP paths are already in MAIN. All137 data migration paths are outside MAIN; exact intersection0 yields1219 unique sources. Counts are not reading or runtime status.",
    "files": records,
    "all_model_caller_chains_closed": False,
    "no_semantic_full_added_by_pathset_arithmetic": True,
    "not_a_replacement_for_strict_per_source_semantic_note_admission": True,
    "full_literal_reading_not_inferred_for_normalized_generated_or_sanitized_iam_sources": True,
    "migration_execution_status": "NOT_EXECUTED",
    "application_database_http_browser_gates_executed": 0,
    "business_case_denominator": 2037,
    "PASS": 0,
    "FAIL": 0,
}
out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps({"out": out.relative_to(ROOT).as_posix(),
                  "sha256": hashlib.sha256(out.read_bytes()).hexdigest(),
                  "counts": result["counts"],
                  "overlap": [{key: row[key] for key in ("path", "sha256", "bytes", "lines")} for row in result["overlap_records"]]},
                 ensure_ascii=False))
