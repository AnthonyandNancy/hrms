"""Read-only source inventory. Writes JSON only beside this evidence helper.

Does not boot Laravel, connect to a database, send HTTP, or change application code.
Migration reconstruction is a static candidate schema, never an installed DB claim.
"""
from __future__ import annotations

import collections
import copy
import hashlib
import json
import re
import subprocess
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent
ROOT = OUT.parents[5]
EXPECTED_ROOT = Path("D:/code/ai/factoryHR").resolve()
if ROOT != EXPECTED_ROOT or OUT != ROOT / "docs/testing/evidence/R26_20261225_feeb236f/inventory/data":
    raise RuntimeError("Evidence write target is not the assigned directory")

RUN = "R26_20261225_feeb236f"
META = "feeb236fe23cd2d9601058e716d24a3aef5d48b2"
HEAD = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT).decode().strip()
TRACKED = sorted(p for p in subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode("utf-8").split("\0") if p)
SOURCES: dict[str, dict] = {}


def read(path: str, kind: str, purpose: str, semantic: bool = False) -> str:
    raw = (ROOT / path).read_bytes()
    text = raw.decode("utf-8-sig")
    previous = SOURCES.get(path, {})
    SOURCES[path] = {
        "path": path, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw),
        "lines": len(text.splitlines()), "kind": kind, "status": "READ",
        "reading_method": "FULL_TEXT_PLUS_TARGETED_SEMANTIC_REVIEW" if semantic or previous.get("reading_method") == "FULL_TEXT_PLUS_TARGETED_SEMANTIC_REVIEW" else "FULL_TEXT_STATIC_EXTRACTION",
        "purpose": purpose,
        "extraction_kinds": sorted(set(previous.get("extraction_kinds", [])) | {kind}),
        "semantic_status": previous.get("semantic_status", "TARGETED_REVIEW_ONLY_NOT_FULL_SEMANTIC" if semantic else "NOT_FULL_SEMANTIC_REVIEWED"),
    }
    return text


def exclude(path: str, kind: str, reason: str) -> None:
    if path in SOURCES:
        return
    raw = (ROOT / path).read_bytes()
    SOURCES[path] = {
        "path": path, "sha256": hashlib.sha256(raw).hexdigest(), "bytes": len(raw),
        "kind": kind, "status": "EXCLUDED", "reading_method": "HASH_ONLY_NO_CONTENT_REVIEW", "exclusion_reason": reason,
    }


def line_at(text: str, offset: int) -> int:
    return text.count("\n", 0, offset) + 1


def mask(text: str) -> str:
    """Preserve offsets while masking comments/strings for balanced PHP scanning."""
    pattern = r"//[^\n]*|\#[^\n]*|/\*[\s\S]*?\*/|'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\""
    return re.sub(pattern, lambda m: "".join("\n" if c == "\n" else " " for c in m.group()), text)


def closing(text: str, start: int, left: str = "{", right: str = "}") -> int:
    masked = mask(text)
    depth = 0
    for i in range(start, len(text)):
        if masked[i] == left:
            depth += 1
        elif masked[i] == right:
            depth -= 1
            if depth == 0:
                return i
    raise ValueError(f"Unbalanced delimiter at {start}")


def method_body(text: str, name: str) -> tuple[str, int]:
    m = re.search(r"function\s+" + re.escape(name) + r"\s*\([^)]*\)[^{;]*\{", text)
    if not m:
        return "", 0
    b = text.index("{", m.start())
    return text[b + 1:closing(text, b)], b + 1


def strings(text: str) -> list[str]:
    return [m.group(2) for m in re.finditer(r"(['\"])((?:\\.|(?!\1).)*)\1", text)]


def split_args(text: str) -> list[str]:
    masked = mask(text)
    depth = 0
    starts = [0]
    for i, ch in enumerate(masked):
        if ch in "([{":
            depth += 1
        elif ch in ")]}":
            depth -= 1
        elif ch == "," and depth == 0:
            starts.append(i + 1)
    result = []
    for idx, start in enumerate(starts):
        end = starts[idx + 1] - 1 if idx + 1 < len(starts) else len(text)
        result.append(text[start:end].strip())
    return result


def scalar(text: str):
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "'\"":
        return text[1:-1]
    if text == "null":
        return None
    if text in ("true", "false"):
        return text == "true"
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    return {"php_expression": text}


def ref(path: str, line: int, evidence: str | None = None) -> dict:
    result = {"path": path, "line": line}
    if evidence:
        result["expression"] = evidence
    return result


def write_json(name: str, obj) -> None:
    target = OUT / name
    if target.parent.resolve() != OUT or target.suffix != ".json":
        raise RuntimeError("Only assigned JSON evidence outputs are allowed")
    target.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


META_BASE = {
    "run_id": RUN, "runtime_meta_reported_by_lead": META, "worktree_head": HEAD,
    "evidence_type": "STATIC_SOURCE_INVENTORY", "database_access": "NONE",
    "database_schema_status": "UNVERIFIED", "runtime_test_status": "NOT_TESTED",
    "scope": "single-company management back office; no tenant or employee self-service",
    "generated_at_utc": datetime.now(timezone.utc).isoformat(),
}


def inventory_docs() -> list[dict]:
    result = []
    semantic_paths = {
        "AGENTS.md", "backend/AGENTS.md", "README.md", "docs/README.md", "docs/01-architecture.md",
        "docs/03-data-model.md", "docs/07-business-rules.md",
        "docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md",
        "docs/adr/0040-v25-management-actor-subject-ui-and-import.md",
    }
    for path in TRACKED:
        is_doc = path.startswith("docs/") or path in semantic_paths or path in ("backend/README.md", "frontend/README.md") or path.endswith("/AGENTS.md") or (path.startswith("frontend/src/modules/") and path.endswith("README.md"))
        if not is_doc:
            continue
        historical = (
            path.startswith(("docs/testing/", "docs/evidence/", "docs/audit/", "docs/execution/"))
            or "/evidence/" in path or "/test-evidence/" in path
            or "/18-mcp-acceptance/" in path
            or "/00-baseline/" in path
            or "/scan-" in path
        )
        if historical:
            exclude(path, "documentation_or_historical_evidence", "Historical audit, test evidence, baseline export or parallel report; not used as current R26 runtime proof")
            continue
        if not path.endswith((".md", ".yaml", ".yml", ".json", ".csv")):
            exclude(path, "documentation_binary_or_packaged", "Binary/rendered/packaged counterpart or legacy snapshot; Markdown/current source has precedence")
            continue
        kind = "adr" if path.startswith("docs/adr/") else "openapi" if path.startswith("docs/openapi/") else "generated_contract" if path.startswith("docs/generated/") else "documentation"
        purpose = "Current rules/design source; semantic precedence comes from newer accepted ADRs, routes and services"
        if path.startswith("docs/implementation/"):
            purpose = "Historical implementation description read for ownership and downstream intent only; old PASS is not R26 evidence"
        text = read(path, kind, purpose, path in semantic_paths)
        headings = [{"line": i, "text": l.lstrip("# ")} for i, l in enumerate(text.splitlines(), 1) if l.startswith("#")]
        statuses = [{"line": i, "text": l.strip()} for i, l in enumerate(text.splitlines(), 1) if re.search(r"Status:|状态|Supersed|Amend", l, re.I)][:12]
        is_plan = path.startswith(("docs/superpowers/plans/", "docs/plans/")) and path.endswith(".md")
        version_plan = is_plan and bool(re.search(r"(?:^|-)(?:v2-4|v2-5|v25|v26|v27)(?:-|\.)", Path(path).name))
        main_doc = path in ("docs/README.md", "docs/FactoryHR_V2.4_需求与技术设计说明书.md") or bool(re.match(r"docs/(?:0[0-9]|1[0-2])-[^/]+\.md$", path))
        accepted_marker = kind == "adr" and bool(re.search(r"(?i)accepted|已接受|已采纳", text[:1800]))
        followup_plan_candidate = is_plan and not version_plan and Path(path).name[:10] >= "2026-11-28"
        prerequisite = main_doc or version_plan or accepted_marker
        role = "CURRENT_V2_4_TO_V2_7_PLAN_SEMANTIC_PREREQUISITE_NOT_RUNTIME_PROOF" if version_plan else "CURRENT_FOLLOWUP_PLAN_CANDIDATE_REQUIRES_SEMANTIC_DISPOSITION" if followup_plan_candidate else "COMPILED_DERIVED_CATALOG_NOT_FUNCTIONAL_DENOMINATOR" if kind == "generated_contract" else "VERSIONED_API_CONTRACT_SOURCE" if kind == "openapi" else "ADR_REQUIRES_STATUS_AND_AMENDMENT_REVIEW" if kind == "adr" else "HISTORICAL_IMPLEMENTATION_SUPPORT_NOT_CURRENT_FUNCTION_DENOMINATOR" if path.startswith(("docs/implementation/", "docs/superpowers/", "docs/plans/", "docs/specs/")) else "CURRENT_DOC_CANDIDATE_REQUIRES_PRECEDENCE_REVIEW"
        result.append({"path": path, "sha256": SOURCES[path]["sha256"], "headings": headings, "status_or_precedence": statuses,
                       "semantic_prerequisite": prerequisite, "semantic_prerequisite_kind": "CURRENT_MAIN_00_TO_12_OR_V24_MASTER" if main_doc else "V2_4_TO_V2_7_EFFECTIVE_PLAN_CANDIDATE" if version_plan else "ACCEPTED_ADR_MARKER_REQUIRES_AMENDMENT_REVIEW" if accepted_marker else None,
                       "accepted_adr_marker_static_only": accepted_marker, "followup_plan_semantic_disposition_pending": followup_plan_candidate,
                       "plan_checkbox_execution_is_not_r26_pass": is_plan, "prerequisite_does_not_change_api_or_business_function_denominator": True,
                       "authority": role, "semantic_status": SOURCES[path]["semantic_status"], "functional_denominator": kind not in ("generated_contract",) and not path.startswith(("docs/implementation/", "docs/superpowers/", "docs/plans/", "docs/specs/"))})
    for path in TRACKED:
        if path.endswith((".zip", ".docx", ".pdf", ".sql.gz")) and not path.startswith("docs/"):
            exclude(path, "packaged_snapshot", "Packaged/historical deliverable; not the current worktree or R26 DB")
    return result


def inventory_models() -> tuple[list[dict], dict[str, list[dict]], dict[str, str]]:
    models = []
    by_table = collections.defaultdict(list)
    fqcn_paths = {}
    for path in TRACKED:
        if not path.startswith("backend/app/") or not path.endswith(".php"):
            continue
        candidate_text = (ROOT / path).read_text("utf-8-sig")
        if "/Models/" not in path and not re.search(r"extends\s+(?:Model|Authenticatable)\b", candidate_text):
            continue
        text = read(path, "orm_model", "Full static ORM field, cast, relationship and immutable-hook extraction")
        ns = re.search(r"namespace\s+([^;]+);", text)
        cls = re.search(r"(?:final\s+|abstract\s+)?class\s+(\w+)", text)
        if not cls:
            continue
        fqcn = ns.group(1) + "\\" + cls.group(1) if ns else cls.group(1)
        fqcn_paths[fqcn] = path
        table_match = re.search(r"\$table\s*=\s*['\"]([^'\"]+)", text)
        def convention(name):
            snake = re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()
            if snake.endswith("y") and not snake.endswith(("ay", "ey", "iy", "oy", "uy")):
                return snake[:-1] + "ies"
            return snake + "es" if snake.endswith(("s", "x", "ch", "sh")) else snake + "s"
        table = table_match.group(1) if table_match else "users" if cls.group(1) == "User" else None if cls.group(1) == "StagingRow" else convention(cls.group(1))
        module_match = re.search(r"backend/app/Modules/([^/]+)/", path)
        module = module_match.group(1) if module_match else "Framework"
        fill_match = re.search(r"\$fillable\s*=\s*\[([\s\S]*?)\];", text)
        casts = {m.group(1): m.group(2) for m in re.finditer(r"['\"]([^'\"]+)['\"]\s*=>\s*['\"]([^'\"]+)['\"]", method_body(text, "casts")[0])}
        if not casts:
            casts_match = re.search(r"\$casts\s*=\s*\[([\s\S]*?)\];", text)
            if casts_match:
                casts = dict(re.findall(r"['\"]([^'\"]+)['\"]\s*=>\s*['\"]([^'\"]+)['\"]", casts_match.group(1)))
        hooks = [{"line": line_at(text, m.start()), "event": m.group(1)} for m in re.finditer(r"(?:static|self)::(creating|updating|deleting|saving|created|updated|deleted)\s*\(", text)]
        relations = [{"line": line_at(text, m.start()), "type": m.group(1), "arguments": m.group(2)} for m in re.finditer(r"\$this->(belongsTo|hasMany|hasOne|belongsToMany|morphTo|morphMany)\(([^;]+)\)", text)]
        immutable_lines = [{"line": i, "text": l.strip()} for i, l in enumerate(text.splitlines(), 1) if re.search(r"immutable|append.only|sealed|cannot.*(?:update|delete)|must not.*(?:update|delete)|throw new", l, re.I)]
        m = {"path": path, "class": fqcn, "table": table, "table_resolution": "EXPLICIT" if table_match else "KNOWN_USER" if cls.group(1) == "User" else "LARAVEL_CONVENTION_STATIC_CANDIDATE" if table else "DYNAMIC_STAGING_TABLE",
             "owner_module": module, "fillable": strings(fill_match.group(1)) if fill_match else [], "casts": casts,
             "soft_deletes": bool(re.search(r"use\s+SoftDeletes\s*;", text)), "hooks": hooks, "relationships": relations,
             "immutable_evidence": immutable_lines, "sha256": SOURCES[path]["sha256"]}
        models.append(m)
        if table:
            by_table[table].append(m)
    return models, by_table, fqcn_paths


FIELD_TYPES = {
    "id", "bigIncrements", "increments", "smallIncrements", "tinyIncrements", "mediumIncrements",
    "string", "char", "text", "mediumText", "longText", "boolean", "integer", "bigInteger", "smallInteger",
    "tinyInteger", "mediumInteger", "unsignedBigInteger", "unsignedInteger", "unsignedSmallInteger", "unsignedTinyInteger",
    "unsignedMediumInteger", "decimal", "unsignedDecimal", "double", "float", "json", "jsonb", "uuid", "ulid",
    "date", "dateTime", "dateTimeTz", "timestamp", "timestampTz", "time", "timeTz", "year", "binary", "foreignId",
}


def inventory_migrations(by_model: dict[str, list[dict]]) -> tuple[list[dict], list[dict], list[dict]]:
    tables = {}
    migrations = []
    unresolved = []
    scanner_path = "backend/app/Shared/Architecture/ModuleBoundaryScanner.php"
    scanner = read(scanner_path, "ownership_registry", "Authoritative scanner table ownership list", True)
    registry_block = re.search(r"TABLE_OWNERS\s*=\s*\[([\s\S]*?)\n    \];", scanner).group(1)
    registry_owners = collections.defaultdict(list)
    for m in re.finditer(r"'([^']+)'\s*=>\s*\[([^]]+)\]", registry_block):
        for table in strings(m.group(2)):
            registry_owners[table].append(m.group(1))

    def ensure(name):
        if name not in tables:
            tables[name] = {"name": name, "status": "STATIC_CANDIDATE_PRESENT", "fields": {}, "constraints": [], "migrations": [], "ddl_guards": [], "dynamic_schema_notes": [], "dropped_fields": []}
        return tables[name]

    def add_field(t, name, typ, params, declaration, path, line, operation="ADD"):
        nullable = bool(re.search(r"->nullable\s*\((?:\s*true)?\s*\)", declaration))
        if re.search(r"->nullable\s*\(\s*false\s*\)", declaration):
            nullable = False
        d = re.search(r"->default\s*\(([^)]*)\)", declaration)
        data = {"name": name, "type": typ, "type_arguments": params, "nullable": nullable,
                "default_present": bool(d), "default": scalar(d.group(1)) if d else None,
                "unsigned": typ.startswith("unsigned") or typ in ("id", "foreignId", "bigIncrements", "increments") or "->unsigned(" in declaration,
                "auto_increment": typ in ("id", "bigIncrements", "increments", "smallIncrements", "tinyIncrements", "mediumIncrements"),
                "sources": [ref(path, line, declaration)]}
        if operation == "CHANGE" and name in t["fields"]:
            data["sources"] = t["fields"][name]["sources"] + data["sources"]
        t["fields"][name] = data
        if data["auto_increment"] or "->primary(" in declaration:
            t["constraints"].append({"kind": "primary", "columns": [name], "source": ref(path, line), "status": "STATIC_DECLARED"})
        for kind in ("unique", "index"):
            if "->" + kind + "(" in declaration:
                arg = re.search(r"->" + kind + r"\(([^)]*)\)", declaration).group(1)
                t["constraints"].append({"kind": kind, "columns": [name], "name": scalar(arg) if arg else None, "source": ref(path, line), "status": "STATIC_DECLARED"})
        if "->constrained(" in declaration:
            arg = re.search(r"->constrained\(([^)]*)\)", declaration).group(1)
            target = strings(arg)
            t["constraints"].append({"kind": "foreign", "columns": [name], "references_table": target[0] if target else None, "target_resolution": "EXPLICIT" if target else "UNVERIFIED_LARAVEL_CONVENTION", "source": ref(path, line, declaration), "status": "STATIC_DECLARED"})

    for path in [p for p in TRACKED if p.startswith("backend/database/migrations/") and p.endswith(".php")]:
        text = read(path, "migration", "Full forward migration schema and guard extraction; down is excluded from candidate schema")
        up, up_offset = method_body(text, "up")
        affected = []
        schema_blocks = []
        for m in re.finditer(r"Schema::(create|table)\s*\(\s*(['\"])([^'\"]+)\2\s*,\s*(?:static\s+)?function\s*\([^)]*\)[^{]*\{", up):
            b = up.index("{", m.start())
            e = closing(up, b)
            name = m.group(3)
            t = ensure(name)
            if name not in affected:
                affected.append(name)
                t["migrations"].append({"path": path, "line": line_at(text, up_offset + m.start()), "operation": m.group(1).upper()})
            schema_blocks.append((name, b, e))
            block = up[b + 1:e]
            # One declaration may span lines; masking respects strings and nested arrays.
            block_masked = mask(block)
            for declaration_match in re.finditer(r"\$(table|blueprint)->(\w+)\s*\(", block):
                start = declaration_match.start()
                semi = block_masked.find(";", start)
                if semi == -1:
                    continue
                declaration = block[start:semi + 1].strip()
                first_open = declaration.index("(")
                first_close = closing(declaration, first_open, "(", ")")
                args = split_args(declaration[first_open + 1:first_close])
                typ = declaration_match.group(2)
                line = line_at(text, up_offset + b + 1 + start)
                if typ in FIELD_TYPES:
                    name_arg = scalar(args[0]) if args and args[0] else "id"
                    if not isinstance(name_arg, str):
                        unresolved.append({"path": path, "line": line, "reason": "dynamic_field_name", "expression": declaration})
                        continue
                    add_field(t, name_arg, typ, [scalar(a) for a in args[1:]], declaration, path, line, "CHANGE" if "->change(" in declaration else "ADD")
                elif typ in ("timestamps", "timestampsTz", "nullableTimestamps"):
                    for field in ("created_at", "updated_at"):
                        add_field(t, field, "timestampTz" if typ.endswith("Tz") else "timestamp", [scalar(a) for a in args if a], "$table->timestamp('" + field + "')->nullable();", path, line)
                elif typ in ("softDeletes", "softDeletesTz"):
                    field = scalar(args[0]) if args and args[0] else "deleted_at"
                    add_field(t, field, "timestamp", [scalar(a) for a in args[1:]], "$table->timestamp('" + field + "')->nullable();", path, line)
                elif typ in ("rememberToken",):
                    add_field(t, "remember_token", "string", [100], "$table->string('remember_token', 100)->nullable();", path, line)
                elif typ in ("primary", "unique", "index", "foreign"):
                    if args and args[0].startswith("["):
                        cols = strings(args[0])
                    elif args and isinstance(scalar(args[0]), str):
                        cols = [scalar(args[0])]
                    else:
                        cols = []
                    c = {"kind": typ, "columns": cols, "name": scalar(args[1]) if len(args) > 1 else None,
                         "source": ref(path, line, declaration), "status": "STATIC_DECLARED"}
                    target = re.search(r"->on\(['\"]([^'\"]+)", declaration)
                    references = re.search(r"->references\(([^)]*)\)", declaration)
                    if typ == "foreign":
                        c.update({"references_table": target.group(1) if target else None, "references_columns": strings(references.group(1)) if references else [],
                                  "on_delete": "cascade" if "cascadeOnDelete" in declaration or "onDelete('cascade')" in declaration else "restrict" if "restrictOnDelete" in declaration else "not_explicit"})
                    t["constraints"].append(c)
                elif typ == "dropColumn":
                    cols = strings(args[0]) if args else []
                    for col in cols:
                        if col in t["fields"]:
                            f = t["fields"].pop(col)
                            t["dropped_fields"].append({"name": col, "source": ref(path, line), "previous_sources": f["sources"]})
                    if not cols:
                        unresolved.append({"path": path, "line": line, "table": name, "reason": "dynamic_drop_columns", "expression": declaration})
                elif typ in ("dropIndex", "dropUnique", "dropPrimary", "dropForeign"):
                    val = scalar(args[0]) if args else None
                    removed = []
                    for c in t["constraints"]:
                        if c.get("name") == val or (args and args[0].startswith("[") and c["columns"] == strings(args[0])):
                            c["status"] = "STATIC_DROPPED"
                            c["dropped_by"] = ref(path, line)
                            removed.append(c)
                elif typ == "renameColumn" and len(args) > 1:
                    old, new = scalar(args[0]), scalar(args[1])
                    if old in t["fields"]:
                        t["fields"][new] = t["fields"].pop(old)
                        t["fields"][new]["name"] = new
                        t["fields"][new]["sources"].append(ref(path, line, declaration))
                elif typ in ("morphs", "nullableMorphs", "uuidMorphs", "nullableUuidMorphs"):
                    unresolved.append({"path": path, "line": line, "table": name, "reason": "framework_macro_requires_expansion", "expression": declaration})
            # Raw check statements outside a block are attached separately below.
        for m in re.finditer(r"Schema::drop(?:IfExists)?\(\s*['\"]([^'\"]+)['\"]", up):
            if m.group(1) in tables:
                tables[m.group(1)]["status"] = "STATIC_DROPPED_TABLE"
                tables[m.group(1)]["migrations"].append({"path": path, "line": line_at(text, up_offset + m.start()), "operation": "DROP"})
        # The forward-only company cutover deliberately discovers *all* live tables.
        if path.endswith("drop_tenant_and_legal_entity_columns.php"):
            for t in tables.values():
                for col in ("tenant_id", "legal_entity_id"):
                    if col in t["fields"]:
                        f = t["fields"].pop(col)
                        t["dropped_fields"].append({"name": col, "source": ref(path, 48), "previous_sources": f["sources"], "static_reconstruction": "all earlier declared tables; installed DB still UNVERIFIED"})
                for c in list(t["constraints"]):
                    if c["status"] == "STATIC_DECLARED" and set(c["columns"]) & {"tenant_id", "legal_entity_id"}:
                        c["status"] = "STATIC_DROPPED_BY_COMPANY_CUTOVER"
                        c["dropped_by"] = ref(path, 151)
                        business_cols = [col for col in c["columns"] if col not in ("tenant_id", "legal_entity_id")]
                        if c["kind"] == "unique" and c["columns"][0] in ("tenant_id", "legal_entity_id") and business_cols:
                            t["constraints"].append({"kind": "unique", "columns": business_cols, "name": "LIVE_SCHEMA_DERIVED", "source": ref(path, 59), "status": "STATIC_INFERRED_COMPANY_REPLACEMENT", "replaces": c["source"]})
                t["dynamic_schema_notes"].append({"source": ref(path, 15), "note": "Live-schema-derived cutover: physical key names and any preexisting external schema require MySQL verification"})
        guards = []
        for i, l in enumerate(text.splitlines(), 1):
            if re.search(r"CREATE TRIGGER|ADD CONSTRAINT|CHECK\s*\(|addMysqlChecks\(|addRangeTriggers\(|ALTER TABLE|DROP TRIGGER", l, re.I):
                guards.append(ref(path, i, l.strip()))
        for name in affected:
            tables[name]["ddl_guards"].extend(guards)
        dynamic = [{"path": path, "line": line_at(text, up_offset + m.start()), "reason": "dynamic_schema_table_or_macro_requires_manual_or_MySQL_verification", "expression": up[m.start():up.find("\n", m.start())].strip()} for m in re.finditer(r"Schema::(?:create|table)\s*\(\s*\$", up)]
        unresolved.extend(dynamic)
        migrations.append({"path": path, "sha256": SOURCES[path]["sha256"], "lines": SOURCES[path]["lines"], "anonymous_class": bool(re.search(r"return\s+new\s+class\s+extends\s+Migration", text)), "affected_tables_literal": affected, "guard_count": len(guards), "dynamic_schema_sites": dynamic, "execution_status": "NOT_TESTED"})

    result = []
    for name, t in sorted(tables.items()):
        model_rows = by_model.get(name, [])
        model_owners = sorted({m["owner_module"] for m in model_rows})
        registry = registry_owners.get(name, [])
        owner = model_owners[0] if len(model_owners) == 1 else registry[0] if len(registry) == 1 else "Platform" if name in ("cache", "cache_locks", "jobs", "job_batches", "failed_jobs", "password_reset_tokens") else None
        t.update({"owner_module": owner, "owner_registry": registry, "owner_model_evidence": model_owners,
                  "ownership_status": "UNVERIFIED_REGISTRY_MODEL_MISMATCH" if registry and model_owners and set(registry) != set(model_owners) else "STATIC_REGISTRY_AND_MODEL_AGREE" if registry and model_owners else "STATIC_MODEL_OWNER_NOT_IN_SCANNER" if len(model_owners) == 1 else "STATIC_REGISTRY_ONLY" if registry else "FRAMEWORK_INFRASTRUCTURE" if owner else "UNVERIFIED",
                  "owner_selection_basis": "MODEL_NAMESPACE_CANDIDATE_NOT_OBSERVED_WRITER" if len(model_owners) == 1 else "SCANNER_OR_FRAMEWORK_CANDIDATE_NOT_OBSERVED_WRITER",
                  "models": model_rows, "fields": list(t["fields"].values()), "database_verified": False,
                  "logical_delete_or_archive_columns": [c for c in ("deleted_at", "archived_at", "archived_by", "archive_reason", "retirement_effective_on", "superseded_at", "valid_to", "effective_to", "status", "enabled", "is_active") if c in t["fields"]],
                  "temporal_columns": [c for c in t["fields"] if re.search(r"valid_|effective_|recorded_at|superseded_at|business_date|as_of|cutoff_at|posting_period|earning_period|pay_date|retirement_effective_on", c)],
                  "money_columns": [c for c in t["fields"] if re.search(r"(?:cents|minor|amount|salary|gross|net|deduction|cost|rate|ratio|multiplier)", c)],
                  "immutable_model_hooks": [{"model": m["path"], "hooks": m["hooks"], "evidence": m["immutable_evidence"]} for m in model_rows if m["immutable_evidence"]],
                  "references": []})
        for field in t["fields"]:
            if field["name"].endswith("_id"):
                declared = [c for c in t["constraints"] if c["kind"] == "foreign" and field["name"] in c["columns"] and c["status"] == "STATIC_DECLARED"]
                target = declared[0].get("references_table") if declared else None
                known = {"employment_id": "employments", "person_id": "persons", "org_unit_id": "org_units", "position_id": "positions", "user_id": "users", "actor_id": "users", "actor_user_id": "users", "recipient_user_id": "users", "run_id": "payroll_runs", "payroll_run_id": "payroll_runs", "case_id": "cases", "file_object_id": "file_objects", "contract_version_id": "employment_contract_versions", "compensation_version_id": "employee_compensations", "scheme_id": "payroll_schemes", "rule_version_id": "payroll_rule_versions", "time_fact_version_id": "time_payroll_fact_versions", "subscription_id": "report_subscriptions"}
                if not target:
                    target = known.get(field["name"])
                t["references"].append({"column": field["name"], "target_table": target, "kind": "DATABASE_FOREIGN_KEY_DECLARED" if declared else "LOGICAL_REFERENCE_NOT_DB_FK", "target_status": "STATIC_DECLARED" if declared else "UNVERIFIED_NAME_HINT" if target else "UNVERIFIED_POLYMORPHIC_OR_DOMAIN_REFERENCE", "source": field["sources"][-1]})
        result.append(t)
    return result, migrations, unresolved


def inventory_routes() -> tuple[list[dict], dict[str, str]]:
    path = "backend/routes/api.php"
    text = read(path, "registered_routes", "Full static route/prefix/capability/controller/action extraction", True)
    aliases = {m.group(2): m.group(1) for m in re.finditer(r"use\s+([^;]+\\(\w+));", text)}
    groups = []
    for m in re.finditer(r"->group\s*\(\s*function\s*\([^)]*\)[^{]*\{", text):
        b = text.index("{", m.start())
        e = closing(text, b)
        route_start = text.rfind("Route::", 0, m.start())
        header = text[route_start:b]
        prefixes = re.findall(r"(?:Route::|->)prefix\(['\"]([^'\"]+)['\"]\)", header)
        middleware = strings(header[header.find("middleware"):]) if "middleware" in header else []
        groups.append({"b": b, "e": e, "prefix": prefixes[0] if prefixes else "", "middleware": middleware})
    routes = []
    masked = mask(text)
    for m in re.finditer(r"Route::(get|post|put|patch|delete|options|head)\s*\(\s*['\"]([^'\"]*)['\"]\s*,", text):
        semi = masked.find(";", m.start())
        statement = text[m.start():semi + 1]
        enclosed = sorted((g for g in groups if g["b"] < m.start() < g["e"]), key=lambda g: g["b"])
        url = "/v1/" + "/".join(g["prefix"].strip("/") for g in enclosed if g["prefix"]) + "/" + m.group(2).lstrip("/")
        url = re.sub(r"/{2,}", "/", url)
        target_match = re.search(r",\s*\[\s*([\w\\]+)::class\s*,\s*['\"]([^'\"]+)['\"]", statement)
        invokable = re.search(r",\s*([\w\\]+)::class\s*\)", statement)
        target = target_match.group(1) if target_match else invokable.group(1) if invokable else None
        controller = aliases.get(target, target if target and target.startswith("App\\") else None) if target else None
        action = target_match.group(2) if target_match else "__invoke" if invokable else None
        caps = re.findall(r"capability:([^'\"]+)", statement)
        inherited = [v for g in enclosed for v in g["middleware"] if v.startswith("capability:")]
        name_match = re.search(r"->name\(['\"]([^'\"]+)['\"]\)", statement)
        route = {"id": m.group(1).upper() + " " + url, "method": m.group(1).upper(), "path": url, "name": name_match.group(1) if name_match else None,
                 "controller": controller, "action": action, "owner_module": controller.split("\\")[2] if controller and controller.startswith("App\\Modules\\") else None,
                 "capabilities": caps + [v.split(":", 1)[1] for v in inherited], "middleware_declared": strings(statement[statement.find("middleware"):]) if "middleware" in statement else [],
                 "idempotency_middleware": "IdempotentCommand::class" in statement,
                 "source": ref(path, line_at(text, m.start())), "mapping_status": "STATIC_REGISTERED"}
        routes.append(route)
    return routes, aliases


def merge_lead_runtime_schema(tables, migrations, routes, by_model):
    """Consume only schema/catalog metadata from the lead's authorized read-back.

    Deliberately never copy employmentGroups, demoActors, environment, or PII rows.
    """
    path = "docs/testing/evidence/R26_20261225_feeb236f/before-runtime.json"
    text = read(path, "lead_runtime_schema_evidence", "Lead-provided authorized MySQL metadata only; no row-value or environment evidence copied")
    evidence = json.loads(text)
    db = evidence["db"]
    route_path = "docs/testing/evidence/R26_20261225_feeb236f/before-runtime-routes.json"
    actual_routes = json.loads(read(route_path, "lead_runtime_route_evidence", "Actual registered /v1 route catalog, provided by lead"))
    parity_path = "docs/testing/evidence/R26_20261225_feeb236f/source-parity-normalized.json"
    parity = json.loads(read(parity_path, "lead_source_parity_evidence", "Only four newline-normalized source differences; no business test result"))
    static_tables = {t["name"]: t for t in tables}
    columns = collections.defaultdict(list)
    for c in db["columns"]:
        columns[c["table_name"]].append(c)
    indexes = collections.defaultdict(list)
    for c in db["indexes"]:
        indexes[(c["table_name"], c["index_name"])].append(c)
    foreign = collections.defaultdict(list)
    for c in db["foreignKeys"]:
        foreign[(c["table_name"], c["constraint_name"])].append(c)
    physical = []
    for row in db["tables"]:
        name = row["table_name"]
        t = static_tables.get(name, {"name": name, "fields": [], "constraints": [], "migrations": [], "ddl_guards": [], "dynamic_schema_notes": [], "dropped_fields": [], "models": by_model.get(name, []), "references": [], "immutable_model_hooks": []})
        static_fields = {c["name"]: c for c in t["fields"]}
        t["source_candidate_fields"] = copy.deepcopy(list(static_fields.values()))
        t["source_candidate_constraints"] = copy.deepcopy(t["constraints"])
        t["fields"] = []
        for c in sorted(columns[name], key=lambda x: int(x["ordinal"])):
            field = copy.deepcopy(static_fields.get(c["column_name"], {"name": c["column_name"], "sources": []}))
            field["source_type"] = field.get("type")
            field.update({"type": c["data_type"], "column_type": c["column_type"], "ordinal": c["ordinal"],
                          "nullable": c["nullable"] == "YES", "default": c["default_value"], "extra": c.get("extra"),
                          "column_key": c.get("column_key"), "metadata_fields_not_included": [k for k in ("extra", "column_key") if k not in c],
                          "physical_schema_source": {"path": path, "json_pointer": "/db/columns", "table_name": name, "column_name": c["column_name"]},
                          "physical_status": "MYSQL_METADATA_READ_BACK_BY_LEAD", "business_change_status": "NOT_TESTED"})
            t["fields"].append(field)
        constraints = []
        for (table, idx), entries in indexes.items():
            if table != name:
                continue
            entries = sorted(entries, key=lambda x: int(x["sequence"]))
            cols = [x["column_name"] for x in entries]
            kind = "primary" if idx == "PRIMARY" else "unique" if int(entries[0]["non_unique"]) == 0 else "index"
            sources = [x["source"] for x in t["source_candidate_constraints"] if x.get("columns") == cols and x["kind"] == kind and x["status"] in ("STATIC_DECLARED", "STATIC_INFERRED_COMPANY_REPLACEMENT")]
            constraints.append({"kind": kind, "name": idx, "columns": cols, "status": "MYSQL_METADATA_READ_BACK_BY_LEAD", "migration_sources": sources,
                                "physical_schema_source": {"path": path, "json_pointer": "/db/indexes", "table_name": name, "index_name": idx}})
        for (table, fk), entries in foreign.items():
            if table != name:
                continue
            constraints.append({"kind": "foreign", "name": fk, "columns": [x["column_name"] for x in entries], "references_table": entries[0]["reference_table"], "references_columns": [x["reference_column"] for x in entries],
                                "status": "MYSQL_METADATA_READ_BACK_BY_LEAD", "physical_schema_source": {"path": path, "json_pointer": "/db/foreignKeys", "table_name": name, "constraint_name": fk},
                                "on_update_on_delete": "NOT_INCLUDED_IN_LEAD_METADATA_REQUIRES_CHECK"})
        t["constraints"] = constraints
        if not t.get("owner_module"):
            owners = sorted({x["owner_module"] for x in by_model.get(name, [])})
            t["owner_module"] = owners[0] if len(owners) == 1 else "Platform" if name == "migrations" or name.startswith("stg_") else None
            t["ownership_status"] = "STATIC_MODEL_OWNER" if len(owners) == 1 else "FRAMEWORK_OR_OFFLINE_MIGRATION" if t["owner_module"] else "UNVERIFIED"
            t["owner_registry"] = t.get("owner_registry", [])
            t["owner_model_evidence"] = owners
        if name.startswith("stg_"):
            p = "backend/database/migrations/2026_11_23_100001_create_migration_runs_tables.php"
            declaration = (ROOT / p).read_text("utf-8-sig")
            call = re.search(r"createStagingTable\('" + re.escape(name) + r"'\)", declaration)
            t["migrations"].append({"path": p, "line": line_at(declaration, call.start()) if call else 93, "operation": "DYNAMIC_CREATE_OFFLINE_STAGING", "definition_line": 95, "status": "STATIC_LINK_WITH_MYSQL_NAME_READ_BACK"})
            for field in t["fields"]:
                match = re.search(r"\$table->\w+\(\s*'" + re.escape(field["name"]) + r"'", declaration[declaration.index("private function createStagingTable"):])
                if match:
                    offset = declaration.index("private function createStagingTable") + match.start()
                    field["sources"].append(ref(p, line_at(declaration, offset), "Dynamic createStagingTable field shared by the six explicit up() calls"))
                elif field["name"] == "id":
                    field["sources"].append(ref(p, 96, "Dynamic createStagingTable primary key"))
        field_names = {x["name"] for x in t["fields"]}
        t.update({"status": "MYSQL_PRESENT_READ_BACK_BY_LEAD", "engine": row["engine"], "database_verified": "STRUCTURE_METADATA_ONLY_BY_LEAD",
                  "models": by_model.get(name, t.get("models", [])), "baseline_row_count": db.get("counts", {}).get(name), "business_change_status": "NOT_TESTED",
                  "logical_delete_or_archive_columns": [c for c in ("deleted_at", "archived_at", "archived_by", "archive_reason", "retirement_effective_on", "superseded_at", "valid_to", "effective_to", "status", "enabled", "is_active") if c in field_names],
                  "temporal_columns": [c for c in field_names if re.search(r"valid_|effective_|recorded_at|superseded_at|business_date|as_of|cutoff_at|posting_period|earning_period|pay_date|retirement_effective_on", c)],
                  "money_columns": [c for c in field_names if re.search(r"(?:cents|minor|amount|salary|gross|net|deduction|cost|rate|ratio|multiplier)", c)],
                  "checks_triggers_read_back_status": "NOT_INCLUDED_IN_LEAD_METADATA_UNVERIFIED"})
        t["references"] = []
        hints = {"employment_id": "employments", "person_id": "persons", "org_unit_id": "org_units", "position_id": "positions", "user_id": "users", "actor_id": "users", "actor_user_id": "users", "recipient_user_id": "users", "run_id": "payroll_runs", "payroll_run_id": "payroll_runs", "case_id": "cases", "file_object_id": "file_objects", "contract_version_id": "employment_contract_versions", "compensation_version_id": "employee_compensations", "scheme_id": "payroll_schemes", "rule_version_id": "payroll_rule_versions", "time_fact_version_id": "time_payroll_fact_versions", "subscription_id": "report_subscriptions"}
        for f in t["fields"]:
            if not f["name"].endswith("_id"):
                continue
            fk = next((c for c in constraints if c["kind"] == "foreign" and f["name"] in c["columns"]), None)
            t["references"].append({"column": f["name"], "target_table": fk["references_table"] if fk else hints.get(f["name"]), "kind": "MYSQL_FOREIGN_KEY_READ_BACK" if fk else "LOGICAL_NOT_MYSQL_FK", "target_status": "MYSQL_METADATA" if fk else "UNVERIFIED_LOGICAL_HINT", "source": f["sources"][-1] if f["sources"] else f["physical_schema_source"]})
        physical.append(t)
    old_route_count = len(routes)
    static_route_map = {re.sub(r"/{2,}", "/", r["id"]).rstrip("/"): r for r in routes}
    merged_routes = []
    runtime_unmapped = []
    for row in actual_routes:
        method = row["method"].split("|")[0]
        key = method + " /" + row["uri"].lstrip("/")
        candidate = static_route_map.get(key.rstrip("/"))
        if candidate:
            candidate["id"] = key
            candidate["path"] = "/" + row["uri"].lstrip("/")
        else:
            action_parts = row["action"].split("@", 1)
            candidate = {"id": key, "method": method, "path": "/" + row["uri"], "name": row["name"], "controller": action_parts[0] if len(action_parts) == 2 else None, "action": action_parts[1] if len(action_parts) == 2 else None,
                         "owner_module": action_parts[0].split("\\")[2] if action_parts[0].startswith("App\\Modules\\") else "Platform", "source": {"path": route_path, "json_pointer": "/", "runtime_route": key}, "mapping_status": "RUNTIME_REGISTERED_SOURCE_LOOKUP_PENDING"}
            runtime_unmapped.append(key)
        actual_action = row["action"].split("@", 1)
        if actual_action[0].startswith("App\\"):
            candidate["controller"] = actual_action[0]
            candidate["action"] = actual_action[1] if len(actual_action) > 1 else "__invoke"
            candidate["owner_module"] = actual_action[0].split("\\")[2] if actual_action[0].startswith("App\\Modules\\") else "Platform"
        if (not candidate.get("source") or candidate["source"].get("path") == route_path) and candidate.get("controller"):
            route_source_path = "backend/routes/api.php"
            route_source_text = (ROOT / route_source_path).read_text("utf-8-sig")
            short_name = candidate["controller"].split("\\")[-1]
            target_pattern = r"\[\s*(?:" + re.escape(short_name) + "|" + re.escape(candidate["controller"]) + r")::class\s*,\s*['\"]" + re.escape(candidate["action"]) + r"['\"]"
            targets = list(re.finditer(target_pattern, route_source_text))
            if len(targets) == 1:
                candidate["source"] = ref(route_source_path, line_at(route_source_text, targets[0].start()), "Dynamic route expression/shared loop target; actual concrete URI bound by lead runtime route-list")
                candidate["source_binding"] = "SHARED_DYNAMIC_DECLARATION_PLUS_RUNTIME_URI"
        candidate["runtime_route_source"] = {"path": route_path, "runtime_method": row["method"], "uri": row["uri"]}
        candidate["runtime_middleware"] = row["middleware"]
        candidate["capabilities"] = [x.split(":", 1)[1] for x in row["middleware"] if x.startswith("capability:")]
        candidate["idempotency_middleware"] = any(x.endswith("IdempotentCommand") for x in row["middleware"])
        candidate["runtime_registration_status"] = "READ_BACK_BY_LEAD_NOT_REQUEST_TESTED"
        required_caps = {c.split(",", 1)[0] for c in candidate["capabilities"]}
        role_caps = collections.defaultdict(set)
        for grant in db["roleCapabilities"]:
            role_caps[grant["role_code"]].add(grant["capability_code"])
        candidate["runtime_eligible_role_codes_metadata"] = sorted(role for role, granted in role_caps.items() if required_caps and required_caps <= granted)
        candidate["eligible_roles_limit"] = "All listed capability codes present in metadata only; real live account, scopes, field ceiling, effective binding and run membership still must be tested."
        merged_routes.append(candidate)
    META_BASE.update({"evidence_type": "STATIC_SOURCE_PLUS_LEAD_MYSQL_SCHEMA_READ_BACK", "database_access": "NONE_BY_SUBAGENT_LEAD_PROVIDED_READ_ONLY_METADATA", "database_schema_status": "MYSQL_METADATA_READ_BACK_BY_LEAD_NOT_BUSINESS_TESTED"})
    binding = {"schema_source": path, "route_source": route_path, "source_parity_source": parity_path,
               "physical_table_count": len(db["tables"]), "physical_column_count": len(db["columns"]), "physical_index_column_entries": len(db["indexes"]), "physical_foreign_key_column_entries": len(db["foreignKeys"]),
               "applied_migration_count": len(db["migrations"]), "runtime_registered_route_count": len(actual_routes), "literal_route_count_after_empty_path_fix": old_route_count,
               "runtime_unmapped_route_keys": runtime_unmapped, "role_catalog": db["roles"], "company_timezone": db["company"][0]["timezone"] if db["company"] else None,
               "newline_normalized_difference_count": len(parity), "all_reported_newline_differences_normalized_equal": all(x.get("normalizedEqual") is True for x in parity),
               "limit": "MySQL schema/catalog metadata and source parity are not API/DB business-change PASS. Triggers/checks and on-delete/update policies were not included."}
    retired = [t for t in tables if t["name"] not in {x["name"] for x in physical}]
    return sorted(physical, key=lambda x: x["name"]), retired, merged_routes, binding


def inventory_services(routes: list[dict], models: list[dict]) -> dict:
    classes = {}
    model_table = {m["class"]: m["table"] for m in models if m["table"]}
    for path in TRACKED:
        if not path.startswith("backend/app/") or not path.endswith(".php") or "/Models/" in path:
            continue
        text = read(path, "backend_source", "Full static class dependencies, service methods and owned table-access extraction")
        ns = re.search(r"namespace\s+([^;]+);", text)
        cls = re.search(r"(?:final\s+|abstract\s+)?(?:class|interface|trait|enum)\s+(\w+)", text)
        if not cls:
            continue
        fqcn = ns.group(1) + "\\" + cls.group(1) if ns else cls.group(1)
        imports = []
        for m in re.finditer(r"^use\s+([^;]+);", text, re.M):
            imports.append(m.group(1).split(" as ")[0])
        accessed = sorted({model_table[i] for i in imports if i in model_table})
        accessed += [x for x in re.findall(r"(?:DB::table|->table)\(\s*['\"]([^'\"]+)['\"]", text) if x not in accessed]
        methods = []
        for m in re.finditer(r"(?:public|private|protected)\s+(?:static\s+)?function\s+(\w+)\s*\(", text):
            body, offset = method_body(text, m.group(1))
            calls = [{"receiver": mm.group(1), "method": mm.group(2), "line": line_at(text, offset + mm.start())} for mm in re.finditer(r"\$this->(\w+)->(\w+)\s*\(", body)]
            methods.append({"name": m.group(1), "line": line_at(text, m.start()), "service_calls": calls})
        classes[fqcn] = {"path": path, "imports": imports, "accessed_tables_static": accessed, "methods": methods,
                         "transaction_sites": [line_at(text, m.start()) for m in re.finditer(r"DB::transaction|beginTransaction|lockForUpdate", text)],
                         "contracts_cross_module": [i for i in imports if "\\Contracts\\" in i and i.startswith("App\\Modules\\")],
                         "raw_table_sites": [{"table": m.group(1), "line": line_at(text, m.start())} for m in re.finditer(r"(?:DB::table|->table)\(\s*['\"]([^'\"]+)['\"]", text)]}
    for route in routes:
        entry = classes.get(route["controller"], {})
        route["controller_source"] = entry.get("path")
        method = next((m for m in entry.get("methods", []) if m["name"] == route["action"]), None)
        route["controller_action_line"] = method["line"] if method else None
        route["service_calls"] = method["service_calls"] if method else []
        deps = [i for i in entry.get("imports", []) if i in classes and any(p in i for p in ("\\Services\\", "\\Commands\\", "\\Contracts\\", "\\Queries\\"))]
        seen = set()
        queue = [(i, 1) for i in deps]
        tables = set(entry.get("accessed_tables_static", []))
        services = []
        while queue:
            fqcn, depth = queue.pop(0)
            if fqcn in seen or depth > 3:
                continue
            seen.add(fqcn)
            service = classes.get(fqcn, {})
            services.append({"class": fqcn, "path": service.get("path"), "depth": depth})
            tables.update(service.get("accessed_tables_static", []))
            for dep in service.get("imports", []):
                if dep in classes and any(p in dep for p in ("\\Services\\", "\\Commands\\", "\\Queries\\")):
                    queue.append((dep, depth + 1))
        route["service_sources"] = services
        route["data_tables_static_candidate"] = sorted(tables)
        route["table_mapping_limit"] = "Class/import dependency closure up to depth 3 is a candidate set, not a proven per-request SQL trace; explicit flow steps narrow it"
    return classes


def inventory_dictionaries(classes, tables):
    """Literal business enums and validation selectors; never DB dictionary values."""
    enums, selectors = [], []
    for class_name, entry in sorted(classes.items()):
        path = entry["path"]
        if path.startswith("backend/app/Modules/IAM/") or path.startswith("backend/app/Shared/Authorization/"):
            continue  # Dedicated IAM semantic inventory is another agent's remit.
        text = (ROOT / path).read_text("utf-8-sig")
        enum_match = re.search(r"\benum\s+(\w+)(?:\s*:\s*(\w+))?\s*\{", text)
        if enum_match:
            values = [{"case": m.group(1), "value": scalar(m.group(2)) if m.group(2) else m.group(1), "line": line_at(text, m.start())}
                      for m in re.finditer(r"\bcase\s+(\w+)\s*(?:=\s*([^;]+))?;", text)]
            enums.append({"class": class_name, "name": enum_match.group(1), "backing_type": enum_match.group(2), "values": values,
                          "source": ref(path, line_at(text, enum_match.start())), "status": "STATIC_LITERAL_DEFINITION_NOT_RUNTIME_TESTED"})
        for m in re.finditer(r"['\"]in:([^'\"]+)['\"]", text):
            values = m.group(1).split(",")
            before = text[max(0, m.start()-160):m.start()]
            field = re.findall(r"['\"]([a-zA-Z_][\w.]*)['\"]\s*=>", before)
            selectors.append({"field_hint": field[-1] if field else None, "values": values, "source": ref(path, line_at(text, m.start())), "status": "STATIC_VALIDATION_LITERAL"})
        for m in re.finditer(r"Rule::in\s*\(\s*\[([^]]*)\]", text):
            selectors.append({"field_hint": None, "values": strings(m.group(1)), "source": ref(path, line_at(text, m.start())), "status": "STATIC_VALIDATION_LITERAL"})
    return {"business_enum_definitions": enums, "literal_validation_selectors": selectors,
            "dictionary_tables": [{"name": t["name"], "owner": t["owner_module"], "fields": [f["name"] for f in t["fields"]], "model_sources": [m["path"] for m in t["models"]]} for t in tables if t["name"] in ("sys_dictionaries", "sys_parameters")],
            "limit": "No current DB dictionary entry values/seed credentials/PII were read. Values are code literals, not proof enabled/effective runtime choices; IAM enums delegated."}


def bind_physical_constraint_rules(tables):
    """Lead's SELECT-only evidence was personally read1-85 and86-165."""
    path = "docs/testing/evidence/R26_20261225_feeb236f/inventory/data/physical-constraints.json"
    text = read(path, "lead_runtime_constraint_evidence", "Lead SELECT-only physical FK rules, CHECK clauses and trigger metadata; no business-row access")
    evidence = json.loads(text)
    assert SOURCES[path]["sha256"] == "0d12bb15ce2c79849a5d9cb3d5fb58adac121f98cff7d7976d6966768456a923"
    assert SOURCES[path]["lines"] == 165
    assert evidence["evidence_type"] == "PHYSICAL_METADATA_ONLY" and evidence["read_mode"] == "MYSQL_TRANSACTION_READ_ONLY_ROLLBACK"
    assert evidence["business_api"] == 0 and evidence["business_writes"] == 0
    observations = evidence["observations"]
    fks, checks, triggers = (observations[key] for key in ("referential_constraints", "checks", "triggers"))
    assert len(fks) == 13 and len(checks) == 7 and triggers == []
    by_name = {table["name"]: table for table in tables}
    for index, row in enumerate(fks):
        table = by_name[row["TABLE_NAME"]]
        matches = [constraint for constraint in table["constraints"] if constraint["kind"] == "foreign" and constraint["name"] == row["CONSTRAINT_NAME"]]
        assert len(matches) == 1 and matches[0]["references_table"] == row["REFERENCED_TABLE_NAME"]
        matches[0].update({"on_update": row["UPDATE_RULE"], "on_delete": row["DELETE_RULE"], "match_option": row["MATCH_OPTION"],
                           "referenced_unique_constraint": row["UNIQUE_CONSTRAINT_NAME"], "on_update_on_delete": "MYSQL_METADATA_READ_BACK_BY_LEAD_PERSONALLY_REVIEWED_BY_DATA_AGENT",
                           "physical_rule_evidence": {"path": path, "sha256": SOURCES[path]["sha256"], "json_pointer": "/observations/referential_constraints/" + str(index), "at": evidence["at"]},
                           "business_delete_update_execution_status": "NOT_TESTED"})
    for index, row in enumerate(checks):
        suffix = "_valid_range_check"
        assert row["CONSTRAINT_NAME"].endswith(suffix)
        table_name = row["CONSTRAINT_NAME"][:-len(suffix)]
        table = by_name[table_name]
        columns = re.findall(r"`([^`]+)`", row["CHECK_CLAUSE"])
        assert set(columns) <= {field["name"] for field in table["fields"]}
        assert row["CHECK_CLAUSE"] in ("(`valid_from` < `valid_to`)", "(`effective_from` < `effective_to`)")
        table["constraints"].append({"kind": "check", "name": row["CONSTRAINT_NAME"], "columns": columns,
                                     "clause": row["CHECK_CLAUSE"], "status": "MYSQL_METADATA_READ_BACK_BY_LEAD_PERSONALLY_REVIEWED_BY_DATA_AGENT",
                                     "physical_rule_evidence": {"path": path, "sha256": SOURCES[path]["sha256"], "json_pointer": "/observations/checks/" + str(index), "at": evidence["at"]},
                                     "enforced_flag_not_selected": True, "business_violation_execution_status": "NOT_TESTED",
                                     "meaning": "Strict start<end for this physical table's named interval columns; SQL NULL semantics and column nullability remain distinct. No DML rejection, IAM validity, company-day mapping or runtime correctness is inferred."})
    for table in tables:
        table.update({"checks_triggers_read_back_status": "PHYSICAL_METADATA_OBSERVED_ONLY_RUNTIME_NOT_TESTED",
                      "physical_triggers": [], "physical_constraints_metadata_at": evidence["at"]})
    SOURCES[path].update({"semantic_status": "PHYSICAL_METADATA_FULLY_OBSERVED_ONLY_NOT_BUSINESS_SEMANTIC_FULL",
                         "manual_semantic_ranges": [[1, 85], [86, 165]],
                         "manual_semantic_review_note": "All13 UPDATE rules are NO ACTION; DELETE rules are3 NO ACTION,1 RESTRICT and9 CASCADE. CASCADE covers migration staging/issues and role UI grants only in these physical FKs, not permission to delete protected/history records. Seven explicit strict interval CHECK clauses were read; no trigger metadata rows were present. ENFORCED was not selected and no business DML/row was observed."})
    return {"path": path, "sha256": SOURCES[path]["sha256"], "at": evidence["at"], "observed_ranges": [[1, 85], [86, 165]],
            "physical_fk_rule_groups": len(fks), "physical_check_groups": len(checks), "physical_trigger_count": len(triggers),
            "fk_update_rules": dict(collections.Counter(row["UPDATE_RULE"] for row in fks)),
            "fk_delete_rules": dict(collections.Counter(row["DELETE_RULE"] for row in fks)),
            "metadata_only": True, "business_execution_status": "NOT_TESTED", "no_db_access_by_this_data_agent": True}


def model_caller_closure_candidates(models, classes, full_statuses):
    """Lexical edge candidates, never a substitute for caller/relationship review."""
    by_class = {model["class"]: model for model in models}
    caller_edges = []
    cross_module_candidates = []
    for class_name, entry in sorted(classes.items()):
        path = entry["path"]
        source = SOURCES[path]
        caller_module_match = re.search(r"backend/app/Modules/([^/]+)/", path)
        caller_module = caller_module_match.group(1) if caller_module_match else "Framework"
        for imported in sorted(set(entry["imports"]) & set(by_class)):
            model = by_class[imported]
            edge = {"caller_path": path, "caller_class": class_name,
                    "model_path": model["path"], "model_class": imported,
                    "model_owner_module": model["owner_module"], "caller_module": caller_module,
                    "caller_source_semantic_status": source["semantic_status"],
                    "caller_source_sha256": source["sha256"],
                    "model_definition_semantic_status": SOURCES[model["path"]]["semantic_status"],
                    "edge_review_status": "UNVERIFIED_MODEL_USAGE_NOT_INDEPENDENTLY_TRACED_BY_DATA_AGENT"}
            caller_edges.append(edge)
            if caller_module != model["owner_module"]:
                cross_module_candidates.append({**edge,
                    "candidate_kind": "CROSS_MODULE_MODEL_IMPORT_NOT_PROOF_OF_WRITE",
                    "note": "Import/table access alone does not establish an unauthorized writer; distinguish owner Contract, read-only projection, framework authorization and an actual write callback. No new defect or case is added."})
    relation_models = [{"path": model["path"], "sha256": model["sha256"],
                       "definition_semantic_status": SOURCES[model["path"]]["semantic_status"],
                       "relationships": model["relationships"],
                       "relationship_edge_review_status": "NOT_INDEPENDENTLY_CLOSED_BY_DATA_AGENT",
                       "physical_foreign_key_inferred_from_relation": False}
                      for model in models if model["relationships"]]
    raw_sites = [{"caller_path": entry["path"], "caller_source_semantic_status": SOURCES[entry["path"]]["semantic_status"],
                  "caller_source_sha256": SOURCES[entry["path"]]["sha256"], "sites": entry["raw_table_sites"],
                  "review_status": "UNVERIFIED_OWNER_WRITE_OR_AUTHORIZED_READ_NEEDS_PATH_REVIEW"}
                 for entry in classes.values() if entry["raw_table_sites"]]
    unread = sorted({edge["caller_path"] for edge in caller_edges if edge["caller_source_semantic_status"] not in full_statuses})
    return {"all_model_caller_chains_closed": False,
             "definition_reading_does_not_close_callers": True,
             "candidate_model_import_edge_count": len(caller_edges),
             "candidate_model_caller_source_reading_gate_complete": not unread,
             "candidate_model_caller_source_reading_blocker_count": len(unread),
             "source_reading_gate_does_not_require_runtime_pass": True,
             "source_reading_gate_scope": "Exact lexical model imports in the current inventory; not an exhaustive dynamic or inherited call graph",
             "static_mapping_precision_path": "docs/testing/evidence/R26_20261225_feeb236f/inventory/data/semantic-closure-precision.json",
             "source_static_runtime_layers_must_remain_separate": True,
            "candidate_caller_paths_not_full_semantic": unread,
            "candidate_model_import_edges_with_caller_not_full": [edge for edge in caller_edges if edge["caller_source_semantic_status"] not in full_statuses],
            "model_relationships_not_independently_closed": relation_models,
            "cross_module_model_access_candidates_unverified": cross_module_candidates,
            "raw_table_access_candidates_unverified": raw_sites,
            "limits": ["Exact class imports are lexical lower-bound candidates; group imports, dynamic container/resolver dispatch, polymorphic relations and inherited model use may be missed.",
                       "Route service traversal is bounded to depth3 and is not a per-request SQL trace.",
                       "A caller file's FULL semantic provenance does not itself prove each relationship lifetime, owner write contract, state/rollback and downstream invariant.",
                       "No DB business rows, actual caller execution or cross-owner writes were observed by this data agent; model relations are not physical FK/check/trigger evidence."]}


def finalize_reading_provenance(models, docs, migrations, classes):
    from semantic_review_records import FULL_SOURCE_NOTES, TARGETED_SOURCE_NOTES, PEER_REVIEW_INPUTS, SUPPLEMENTARY_FULL_SOURCE_RANGES, IAM_SERVICE_INDEX_PERSONAL_READS, RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS
    from migration_semantic_review_records import MIGRATION_SOURCE_NOTES, PRUNED_OUTPUT_CORRECTIONS
    complete = {
        "AGENTS.md": "Root binding rules 1–22 reviewed semantically in full",
        "backend/AGENTS.md": "Backend scoped framework/rule instructions reviewed in full; no backend changes made",
        "backend/app/Modules/Workflow/Http/Controllers/CaseController.php": "113-line management create/read/submit/withdraw/timeline adapter manually reviewed in full",
        "backend/app/Modules/Organization/Services/OrgUnitHeadcountVersion.php": "Full effective-dated append-only model definition manually reviewed",
        "backend/database/migrations/2026_11_23_100001_create_migration_runs_tables.php": "111-line staging up/down/helper definition manually reviewed in full; no migration execution",
    }
    complete.update(FULL_SOURCE_NOTES)
    complete.update(MIGRATION_SOURCE_NOTES)
    ranges = {
        "backend/app/Modules/Payroll/Services/PayrollRunService.php": {"ranges": [[1, 170]], "note": "create DRAFT/actor membership/period uniqueness and beginning of lockInputs; remaining 171–660 not manually semantically reviewed"},
        "backend/app/Shared/Architecture/ModuleBoundaryScanner.php": {"ranges": [[1, 130]], "note": "TABLE_OWNERS and scanner setup only; remaining implementation not fully semantically reviewed"},
        "backend/app/Modules/Talent/Http/Controllers/TrainingController.php": {"ranges": [[244, 320], [350, 440]], "note": "Session terminal-status validation and actual checkins/exam-attempt route payloads only; other methods not fully semantically reviewed"},
        "docs/adr/0039-payroll-execution-compensation-and-time-fact-versions.md": {"ranges": [[1, 130]], "note": "Entire text was presented and key normative compensation/time/immutable/state/correction requirements reviewed; no assertion of all dependent implementations understood"},
    }
    ranges.update(TARGETED_SOURCE_NOTES)
    for path, reason in complete.items():
        if path in SOURCES:
            if path in IAM_SERVICE_INDEX_PERSONAL_READS:
                expected = IAM_SERVICE_INDEX_PERSONAL_READS[path]
                assert all(SOURCES[path][key] == expected[key] for key in ("sha256", "bytes", "lines")), path
            observed = SUPPLEMENTARY_FULL_SOURCE_RANGES.get(path, [[1, SOURCES[path]["lines"]]])
            assert observed[0][0] == 1 and observed[-1][1] == SOURCES[path]["lines"], path
            assert all(left[1] + 1 == right[0] for left, right in zip(observed, observed[1:])), path
            SOURCES[path].update({"reading_method": "FULL_SEMANTIC_COMPLETE", "semantic_status": "FULL_SEMANTIC_COMPLETE", "manual_semantic_ranges": observed, "semantic_reviewer": "data-business-inventory", "manual_semantic_review_note": reason})
            if path in PRUNED_OUTPUT_CORRECTIONS:
                SOURCES[path]["pruned_output_missing_and_boundary_ranges_reread"] = PRUNED_OUTPUT_CORRECTIONS[path]
                SOURCES[path]["pruned_output_correction_status"] = "ALL_MISSING_TEXT_OBSERVED_AND_REVIEWED_BEFORE_REFRESH"
    for path, item in ranges.items():
        if path in SOURCES and path not in complete:
            SOURCES[path].update({"manual_semantic_ranges": item["ranges"], "manual_semantic_review_note": item["note"], "semantic_status": "TARGETED_SEMANTIC_REVIEW_ONLY_NOT_FULL"})
    peer_full = []
    peer_inputs = []
    for spec in PEER_REVIEW_INPUTS:
        evidence = ROOT / spec["path"]
        if not evidence.is_file():
            peer_inputs.append({**spec, "status": "MISSING_NOT_REUSED"})
            continue
        raw = evidence.read_bytes()
        payload = json.loads(raw.decode("utf-8-sig"))
        rows = payload if spec.get("rows_are_root_array") else payload.get(spec["rows_key"], []) if "rows_key" in spec else payload.get("reviewed_files", payload.get("files", []))
        accepted = []; rejected = []; outside_data_manifest = []; unqualified = []
        rows_pointer = "" if spec.get("rows_are_root_array") else "/" + spec.get("rows_key", "reviewed_files" if "reviewed_files" in payload else "files")
        for row_index, row in enumerate(rows):
            original_source_pointer = rows_pointer + "/" + str(row_index)
            if spec.get("reading_nested_key"):
                original_source_pointer += "/" + spec["reading_nested_key"]
                source_manifest_row = row
                nested = row.get(spec["reading_nested_key"], {})
                if nested.get("read_mode") not in ([spec["required_review"]] if isinstance(spec["required_review"], str) else spec["required_review"]):
                    continue
                if (nested.get("path") != row.get("path") or nested.get("sha256") != row.get("sha256")
                        or nested.get("line_count") != row.get("lines") or nested.get("remaining_lines")
                        or nested.get("semantic_status") != "FULL_SEMANTIC_COMPLETE"):
                    rejected.append({"path": row.get("path"), "reason": "SOURCE_MANIFEST_AND_NESTED_SEMANTIC_PROVENANCE_MISMATCH"}); continue
                row = {**nested, "bytes": source_manifest_row.get("bytes")}
            path = row.get("path", "")
            if not path.startswith(spec["scope"]):
                continue
            if (spec["path"] == "docs/testing/evidence/R26_20261225_feeb236f/inventory/iam/grant-review.json"
                    and path in RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS):
                unqualified.append({"path": path,
                                    "reason": "RETRACTED_OLD_TRUE_FLAG_AND_WHOLE_FILE_RANGE_NOT_ACTUAL_RAW_FULL_PROOF_PENDING_FRESH_READER"})
                continue
            if spec.get("preserve_proposed_header_disposition") and row.get("actual_document_status") == "Proposed":
                current = SOURCES[path]
                assert row["sha256"] == current["sha256"] and row["line_count"] == current["lines"]
                assert row["semantic_full_observed"] is False and row.get("excluded_disposition")
                assert all(1 <= a <= b <= current["lines"] for a, b in row["observed_ranges"])
                doc = next(doc for doc in docs if doc["path"] == path)
                doc.update({"functional_denominator": False, "actual_document_header_status": "Proposed",
                            "accepted_normative_scope_disposition": row["excluded_disposition"],
                            "header_classification_does_not_promote_full": True,
                            "header_classification_evidence": {"path": spec["path"], "sha256": hashlib.sha256(raw).hexdigest(), "observed_ranges": row["observed_ranges"]}})
                continue
            mode = row.get(spec["mode_key"]) if "mode_key" in spec else row.get("human_review", row.get("read_mode"))
            allowed_modes = spec["required_review"] if isinstance(spec["required_review"], list) else [spec["required_review"]]
            if mode not in allowed_modes:
                continue
            if "complete_key" in spec and row.get(spec["complete_key"]) is not True:
                rejected.append({"path": path, "reason": "EXPLICIT_FULL_FLAG_MISSING_OR_FALSE"}); continue
            if spec.get("complete_nested_key"):
                nested_complete = row
                for key in spec["complete_nested_key"]:
                    nested_complete = nested_complete.get(key) if isinstance(nested_complete, dict) else None
                if nested_complete is not True:
                    if spec.get("skip_semantic_incomplete_or_missing_specific_note"):
                        unqualified.append({"path": path, "reason": "LITERAL_FULL_ONLY_NOT_EXPLICIT_SEMANTIC_COMPLETE"}); continue
                    rejected.append({"path": path, "reason": "EXPLICIT_NESTED_SEMANTIC_COMPLETE_FLAG_MISSING_OR_FALSE"}); continue
            current = SOURCES.get(path)
            if not current or current.get("status") != "READ":
                if spec.get("skip_outside_data_manifest"):
                    outside_data_manifest.append(path); continue
                rejected.append({"path": path, "reason": "NOT_IN_CURRENT_SOURCE_MANIFEST"}); continue
            observed = row.get(spec["ranges_key"], []) if "ranges_key" in spec else row.get("observed_line_ranges", row.get("read_ranges", row.get("covered_lines", [])))
            normalized = []
            for item in observed:
                if isinstance(item, dict):
                    normalized.append([item.get("from"), item.get("to")])
                else:
                    normalized.append(list(item))
            covered = set()
            if not normalized or any(len(pair) != 2 or any(type(value) is not int for value in pair) or not 1 <= pair[0] <= pair[1] <= current["lines"] for pair in normalized):
                rejected.append({"path": path, "reason": "INVALID_OR_OUT_OF_SOURCE_LINE_RANGE"}); continue
            for start, end in normalized:
                if isinstance(start, int) and isinstance(end, int) and 1 <= start <= end:
                    covered.update(range(start, end + 1))
            line_count = row.get("lines", row.get("line_count"))
            if line_count is None and spec.get("verified_current_source_line_count_if_omitted"):
                # No row-count shortcut: the following check still requires the
                # exact current source SHA and every line1..N in observed ranges.
                line_count = current["lines"]
            if row.get("sha256") != current["sha256"] or line_count != current["lines"] or not set(range(1, current["lines"] + 1)).issubset(covered):
                rejected.append({"path": path, "reason": "SOURCE_HASH_OR_COMPLETE_LINE_RANGE_MISMATCH"}); continue
            if spec.get("verify_record_bytes_if_present") and row.get("bytes") is not None and row["bytes"] != current["bytes"]:
                rejected.append({"path": path, "reason": "CURRENT_SOURCE_BYTE_COUNT_MISMATCH"}); continue
            note_keys = spec.get("note_keys", [spec["note_key"]] if "note_key" in spec else ["review_notes", "notes", "human_review_note"])
            review_note = next((row.get(key) for key in note_keys if row.get(key)), None)
            if spec.get("note_pointer_key"):
                note_pointer = row.get(spec["note_pointer_key"], "")
                assert note_pointer.startswith("/sources/") and note_pointer.endswith("/specific_notes"), path
                resolved = payload
                for part in note_pointer[1:].split("/"):
                    part = part.replace("~1", "/").replace("~0", "~")
                    resolved = resolved[int(part)] if isinstance(resolved, list) else resolved[part]
                review_note = resolved
            if spec.get("require_strict_general_original_source_spec"):
                original = payload["sources"][int(note_pointer.split("/")[2])]
                assert len(rows) == 17 and all(item.get("full_semantic_observed") is True for item in rows)
                assert row["qualified_normative_semantic_logic_gap_line_count"] == 0
                assert original["full_semantic_observed"] is True
                assert (original["path"], original["sha256"], original["bytes"], original["lines"]) == (path, current["sha256"], current["bytes"], current["lines"])
                assert original["observed_line_ranges"] == normalized
                assert original["raw_literal_full_observed"] is row["raw_literal_full_observed"]
            original_review_note = review_note
            if spec.get("flatten_review_note_arrays"):
                def flatten_notes(value):
                    if isinstance(value, list):
                        return [note for item in value for note in flatten_notes(item)]
                    return [value] if isinstance(value, str) and value.strip() else []
                review_note = flatten_notes(review_note)
            if not isinstance(review_note, (str, list, dict)) or not review_note or (isinstance(review_note, str) and not review_note.strip()):
                if spec.get("skip_semantic_incomplete_or_missing_specific_note"):
                    unqualified.append({"path": path, "reason": "NO_SOURCE_SPECIFIC_HUMAN_SEMANTIC_NOTE_GENERIC_SUMMARY_NOT_SUBSTITUTED"}); continue
                rejected.append({"path": path, "reason": "SOURCE_SPECIFIC_SEMANTIC_NOTE_MISSING"}); continue
            if spec.get("require_no_logical_unread") and (row.get("logical_unread_lines") or row.get("output_pruned") is not False):
                rejected.append({"path": path, "reason": "LOGICAL_TEXT_UNREAD_OR_PRUNING_NOT_CLOSED"}); continue
            if spec.get("require_actual_continuous_raw_semantic_receipts"):
                actual_flags = ("qualified_full", "raw_literal_full_observed", "literal_full_observed", "semantic_full_observed", "eof_identity_checked")
                receipts = row.get("segment_receipts", [])
                genuine = (all(row.get(key) is True for key in actual_flags)
                           and row.get("source_output_pruned") is False
                           and row.get("logic_not_observed") == [] and row.get("coverage_errors") == []
                           and [receipt.get("range") for receipt in receipts] == normalized
                           and all(receipt.get("actual_personal_observation") is True
                                   and receipt.get("source_output_pruned") is False
                                   and isinstance(receipt.get("semantic_note"), str) and receipt["semantic_note"].strip()
                                   for receipt in receipts))
                if not genuine:
                    rejected.append({"path": path, "reason": "FRESH_SOURCE_ACTUAL_CONTINUOUS_RAW_SEMANTIC_RECEIPTS_OR_EOF_NOT_QUALIFIED"}); continue
            entry = {"path": path, "sha256": current["sha256"], "line_count": current["lines"], "observed_line_ranges": normalized,
                      "reviewer": spec["agent"], "peer_evidence": {"path": spec["path"], "sha256": hashlib.sha256(raw).hexdigest(), "json_pointer": original_source_pointer, "source_record_review_mode": mode},
                       "review_note": review_note}
            if spec.get("preserve_document_observation_flags"):
                entry["document_observation_qualifiers"] = {key: row.get(key) for key in ("actual_document_status", "review_status", "raw_full_observed", "literal_full_observed", "semantic_full_observed", "full_observed", "redacted_literal_nonlogic_lines", "logical_unread_lines", "dated_amendments")}
            if spec.get("require_strict_general_original_source_spec"):
                entry["general_document_original_source_qualification"] = {key: row[key] for key in ("full_semantic_observed", "raw_literal_full_observed", "review_mode", "qualification", "historic_protected_token_gap_line_count", "qualified_normative_semantic_logic_gap_line_count", "semantic_notes_pointer", "current_authority_pointer")}
                entry["raw_literal_full_observed"] = row["raw_literal_full_observed"]
                entry["source_full_scope"] = "STRICT_ORIGINAL_SOURCE_SPEC_17_ONLY_NOT_D13_TARGETED_HISTORICAL_DISPOSITION"
                entry["document_observation_qualifiers"] = {"raw_full_observed": row["raw_literal_full_observed"], "literal_full_observed": row["raw_literal_full_observed"], "semantic_full_observed": True, "review_mode": row["review_mode"], "historical_protected_token_gap_line_count": row["historic_protected_token_gap_line_count"], "qualified_normative_semantic_logic_gap_line_count": 0}
            if spec.get("preserve_iam_source_observation_flags"):
                entry["iam_source_observation_qualifiers"] = {key: row.get("semantic_review", {}).get(key) for key in ("mode", "raw_literal_full_observed", "semantic_complete", "reviewer", "semantic_summary")}
            if spec.get("preserve_source_review_provenance"):
                entry["source_review_provenance"] = row.get("provenance", [])
                entry["source_review_note_arrays"] = original_review_note
            if spec.get("preserve_caller_source_observation_flags"):
                assert all(row[key] is True for key in ("raw_full_observed", "literal_full_observed", "semantic_full_observed", "full_observed"))
                assert row["semantic_clauses"] and row["runtime_verification"]
                entry["caller_source_observation_qualifiers"] = {key: row.get(key) for key in ("review_status", "raw_full_observed", "literal_full_observed", "semantic_full_observed", "full_observed", "logical_unread_lines", "redaction_spans", "redacted_literal_nonlogic_lines", "runtime_verification", "output_pruned")}
                entry["source_specific_semantic_clauses"] = row["semantic_clauses"]
                entry["static_named_methods"] = row.get("static_named_methods", [])
                entry["within_scope_calls_not_runtime_di_proof"] = row.get("within_scope_calls", [])
            if spec.get("preserve_sanitized_source_observation"):
                assert row["full_observed"] is False and row["definition_contract_observed"] is True
                assert row["range_semantics"] and row["limitations"] and row["elided_literal_token_ranges"]
                entry["sanitized_source_observation_qualifiers"] = {key: row.get(key) for key in ("full_observed", "definition_contract_observed", "sanitized_observed_ranges", "elided_literal_token_ranges", "range_semantics", "limitations")}
                entry["raw_literal_full_observed"] = False
                entry["credential_actor_and_individual_literal_audit_not_complete"] = True
                entry["source_full_scope"] = "SANITIZED_STRUCTURE_CONTROL_FLOW_AND_MODEL_USAGE_ONLY_NOT_LITERAL_VALUES_OR_DOWNSTREAM_WRITER_CLOSURE"
            if spec.get("require_actual_continuous_raw_semantic_receipts"):
                entry["fresh_actual_source_raw_semantic_qualification"] = {
                    key: row[key] for key in ("qualification", "review_mode", "qualified_full", "raw_literal_full_observed",
                                              "literal_full_observed", "semantic_full_observed", "eof_identity_checked",
                                              "source_output_pruned", "logic_not_observed", "coverage_errors", "segment_receipts")}
            peer_full.append(entry); accepted.append(path)
            if path not in complete:
                current.update({"reading_method": "FULL_SEMANTIC_COMPLETE_BY_PEER", "semantic_status": "FULL_SEMANTIC_COMPLETE_BY_PEER", "semantic_reviewer": spec["agent"],
                                "manual_semantic_ranges": normalized, "peer_semantic_provenance": entry, "manual_semantic_review_note": entry["review_note"]})
                if "document_observation_qualifiers" in entry:
                    current["peer_document_observation_qualifiers"] = entry["document_observation_qualifiers"]
                if "sanitized_source_observation_qualifiers" in entry:
                    current["sanitized_source_observation_qualifiers"] = entry["sanitized_source_observation_qualifiers"]
                    current["raw_literal_full_observed"] = False
        peer_inputs.append({**spec, "sha256": hashlib.sha256(raw).hexdigest(), "status": "HASH_AND_ALL_LINES_VERIFIED", "accepted_source_paths": accepted, "rejected_source_records": rejected,
                            "outside_current_data_manifest_not_reused": outside_data_manifest,
                            "unqualified_source_records_not_reused": unqualified})
        if spec.get("require_strict_general_original_source_spec"):
            d13 = next(item for item in payload["sources"] if item["id"] == "D13")
            current = SOURCES[d13["path"]]
            assert (d13["sha256"], d13["bytes"], d13["lines"]) == (current["sha256"], current["bytes"], current["lines"])
            assert d13["full_semantic_observed"] is False and d13["raw_literal_full_observed"] is False
            assert d13["path"] not in accepted
            current.update({"reading_method": "FULL_TEXT_PLUS_TARGETED_SEMANTIC_REVIEW", "semantic_status": "TARGETED_REVIEW_ONLY_NOT_FULL_SEMANTIC",
                            "targeted_historical_current_authority_disposition": {"peer_evidence": {"path": spec["path"], "sha256": hashlib.sha256(raw).hexdigest(), "json_pointer": "/sources/12"},
                                "qualification": "ROOT_EXPLICIT_TARGETED_HISTORICAL_CURRENT_AUTHORITY_DISPOSITION_ONLY",
                                "original_source_logical_unknown_lines": 117, "original_source_raw_literal_full_observed": False,
                                "original_source_semantic_full_observed": False, "all_source_full_observed": False,
                                "current_authority_disposition_gap": 0, "current_required_source_or_runtime_qualification": "NOT_QUALIFIED",
                                "safe_source_observation_is_not_raw_or_original_source_full": True}})
    full_statuses = {"FULL_SEMANTIC_COMPLETE", "FULL_SEMANTIC_COMPLETE_BY_PEER"}
    late_path = "docs/testing/evidence/R26_20261225_feeb236f/inventory/docs/late-followup-disposition-data.json"
    late_review = {"path": late_path, "status": "MISSING_NOT_REUSED", "files": [], "full_semantic_sources_added": 0}
    if (ROOT / late_path).is_file():
        raw = (ROOT / late_path).read_bytes()
        payload = json.loads(raw.decode("utf-8-sig"))
        late_rows = payload.get("files", [])
        expected = {doc["path"] for doc in docs if doc["followup_plan_semantic_disposition_pending"]}
        assert len(late_rows) == 25 and {row["path"] for row in late_rows} == expected
        assert payload["summary"]["full_semantic_sources_added"] == 0
        assert payload["summary"]["source_denominator_change"] == 0
        assert payload["summary"]["runtime_cases_executed"] == 0
        for row in late_rows:
            current = SOURCES[row["path"]]
            assert row["sha256"] == current["sha256"] and row["line_count"] == current["lines"]
            assert row["full_semantic_observed"] is False and row["raw_full_observed"] is False
            assert row["runtime_test_status"] == "NOT_TESTED" and row["compliance_status"] == "UNVERIFIED"
            assert row["disposition"] == "TARGETED_COMPLETE_BUT_NOT_FULL"
            assert all(1 <= a <= b <= current["lines"] for a, b in row["observed_line_ranges"])
            item = {"ranges": row["observed_line_ranges"], "note": row["source_scope"] + "; " + "; ".join(row["current_constraints_retained"]),
                    "targeted_disposition_evidence": {"path": late_path, "sha256": hashlib.sha256(raw).hexdigest()}}
            ranges[row["path"]] = item
            if current["semantic_status"] not in full_statuses:
                current.update({"manual_semantic_ranges": item["ranges"], "manual_semantic_review_note": item["note"],
                                "semantic_status": "TARGETED_SEMANTIC_REVIEW_ONLY_NOT_FULL", "semantic_reviewer": "data-business-inventory"})
            current["late_followup_targeted_disposition"] = {"disposition": row["disposition"], **item["targeted_disposition_evidence"]}
            doc = next(doc for doc in docs if doc["path"] == row["path"])
            doc.update({"followup_plan_semantic_disposition_pending": False,
                        "followup_plan_targeted_disposition": row["disposition"],
                        "targeted_disposition_does_not_promote_full_semantic": True,
                        "targeted_disposition_evidence": item["targeted_disposition_evidence"]})
        late_review = {"path": late_path, "sha256": hashlib.sha256(raw).hexdigest(), "status": "HASH_AND_TARGETED_RANGES_VERIFIED_NOT_FULL",
                       "files": [row["path"] for row in late_rows], "summary": payload["summary"], "full_semantic_sources_added": 0}
    for doc in docs:
        doc["semantic_status"] = SOURCES[doc["path"]]["semantic_status"]
    for model in models:
        model["review_method"] = SOURCES[model["path"]]["reading_method"]
        model["definition_semantic_status"] = SOURCES[model["path"]]["semantic_status"]
        model["semantic_reviewer"] = SOURCES[model["path"]].get("semantic_reviewer")
        model["observed_line_ranges"] = SOURCES[model["path"]].get("manual_semantic_ranges", [])
        model["semantic_review_note"] = SOURCES[model["path"]].get("manual_semantic_review_note")
        model["peer_semantic_provenance"] = SOURCES[model["path"]].get("peer_semantic_provenance")
        model["callers_semantic_closure"] = "NOT_CLOSED_BY_THIS_SUBAGENT; reuse backend-inventory semantic evidence separately"
    for migration in migrations:
        current = SOURCES[migration["path"]]
        migration.update({"definition_semantic_status": current["semantic_status"], "semantic_reviewer": current.get("semantic_reviewer"),
                          "observed_line_ranges": current.get("manual_semantic_ranges", []), "semantic_review_note": current.get("manual_semantic_review_note"),
                          "peer_semantic_provenance": current.get("peer_semantic_provenance"), "execution_status": "NOT_EXECUTED"})
    excluded_roots = ("frontend/node_modules/", "backend/vendor/", "node_modules/", ".tools/", ".worktrees/", "backups/")
    deferred = []
    for path in TRACKED:
        if path in SOURCES:
            continue
        if path.startswith(excluded_roots) or any(part in path for part in ("/vendor/", "/node_modules/")) or path.endswith((".sqlite", ".sqlite3", ".db", ".zip")):
            deferred.append({"path": path, "status": "EXCLUDED_NOT_READ", "reason": "dependency/cache/binary/history, not current business denominator"})
        elif path.startswith("frontend/"):
            deferred.append({"path": path, "status": "DELEGATED_NOT_READ_BY_DATA_AGENT", "reason": "frontend/IAM-specific semantic and browser inventory handled by sibling agents"})
        elif path.startswith("backend/tests/"):
            deferred.append({"path": path, "status": "DELEGATED_NOT_READ_BY_DATA_AGENT", "reason": "backend test/assertion semantic inventory handled by backend-inventory; historical tests not R26 PASS"})
        else:
            deferred.append({"path": path, "status": "NOT_READ_BY_DATA_AGENT", "reason": "outside data/ORM/migration/current-document source extraction scope; no implied semantic completion"})
    current_read = [row for row in SOURCES.values() if row["status"] == "READ"]
    current_full = [row for row in current_read if row["semantic_status"] in full_statuses]
    nonraw_full = []
    for row in current_full:
        document = row.get("peer_document_observation_qualifiers", {})
        if (row.get("raw_literal_full_observed") is False or document.get("raw_full_observed") is False
                or document.get("literal_full_observed") is False):
            nonraw_full.append({"path": row["path"], "sha256": row["sha256"], "bytes": row["bytes"], "lines": row["lines"],
                                "source_semantic_status": row["semantic_status"], "raw_literal_full_observed": False,
                                "document_observation_qualifiers": document,
                                "semantic_only_nonlogical_literal_elision_not_a_raw_full_upgrade": True})
    stages = {"scope": "CURRENT_DATA_SOURCE_MANIFEST_ONLY_NOT_CORE_OR_FRONTEND_DENOMINATOR",
              "manifest_paths": len(SOURCES), "READ_fulltext_extraction_paths": len(current_read),
              "EXCLUDED_hash_only_paths": len(SOURCES) - len(current_read),
              "semantic_full_current_per_source_qualified_paths": len(current_full),
              "genuine_full_source_paths_without_recorded_nonraw_exception": len(current_full) - len(nonraw_full),
              "semantic_only_full_with_nonlogical_literal_raw_exception_paths": len(nonraw_full),
              "semantic_only_nonraw_records": nonraw_full,
              "READ_not_semantic_full_paths": len(current_read) - len(current_full),
              "pure_generated_raw_not_full_paths": ["backend/app/Modules/IAM/Authorization/pageActions.generated.php",
                                                     "backend/app/Modules/IAM/Authorization/registeredResources.generated.php",
                                                     "backend/app/Modules/IAM/Authorization/uiBusinessPermissions.generated.php"],
              "generated_exclusion_is_qualified_in_a_separate_current_input_chain_not_source_full": True,
              "current_retracted_grant_actual_source_gap_paths": sorted(path for path in RETRACTED_GRANT_REVIEW_FULL_SOURCE_PATHS
                                                                       if SOURCES[path]["semantic_status"] not in full_statuses),
              "READ_hash_metadata_or_machine_parser_is_not_raw_or_semantic_full": True,
              "stage_counts_come_from_current_per_source_admission_and_preserved_exceptions_not_aggregate_completion": True,
              "runtime_status": "NOT_RUN", "all_model_caller_chains_closed": False,
              "core_migration_api_unit_case_denominator_increment": 0}
    assert stages["READ_fulltext_extraction_paths"] == stages["semantic_full_current_per_source_qualified_paths"] + stages["READ_not_semantic_full_paths"]
    assert stages["semantic_full_current_per_source_qualified_paths"] == stages["genuine_full_source_paths_without_recorded_nonraw_exception"] + stages["semantic_only_full_with_nonlogical_literal_raw_exception_paths"]
    return {"source_reading_stages": stages,
            "full_semantic_complete_sources": [{"path": p, "sha256": SOURCES[p]["sha256"], "line_count": SOURCES[p]["lines"], "observed_line_ranges": SOURCES[p].get("manual_semantic_ranges", [[1, SOURCES[p]["lines"]]]), "reviewer": "data-business-inventory", "reason": note} for p, note in complete.items() if p in SOURCES],
            "verified_peer_full_semantic_sources": peer_full, "peer_review_inputs": peer_inputs,
            "targeted_semantic_ranges": [{"path": p, **item} for p, item in ranges.items() if p in SOURCES],
             "remaining_current_doc_semantic_sources": [d["path"] for d in docs if d["functional_denominator"] and d["semantic_status"] not in full_statuses],
             "remaining_required_document_semantic_prerequisites": [d["path"] for d in docs if d["semantic_prerequisite"] and d["semantic_status"] not in full_statuses],
             "followup_plans_remaining_semantic_disposition": [d["path"] for d in docs if d["followup_plan_semantic_disposition_pending"]],
             "late_followup_targeted_disposition": late_review,
            "remaining_migration_semantic_sources": [s["path"] for s in SOURCES.values() if "migration" in s.get("extraction_kinds", []) and s["semantic_status"] not in full_statuses],
            "remaining_model_semantic_sources": [m["path"] for m in models if m["definition_semantic_status"] not in full_statuses],
             "all_model_caller_chains_closed": False, "model_caller_closure_candidates": model_caller_closure_candidates(models, classes, full_statuses),
             "all_current_docs_fully_understood_by_this_agent": False,
            "deferred_or_out_of_scope_tracked_files": deferred, "reading_honesty": "READ means static full text consumed by extraction, not full manual semantic review. Only explicit FULL_SEMANTIC_COMPLETE or hash/all-line-verified FULL_SEMANTIC_COMPLETE_BY_PEER entries may be reused as full semantic reading; each still states caller closure separately."}


def join_backend_global_operation_ids(routes, modules, flows, cases):
    path = "docs/testing/evidence/R26_20261225_feeb236f/inventory/backend/operations-global-ids.json"
    raw = (ROOT / path).read_bytes()
    registered_methods = json.loads(raw.decode("utf-8-sig"))
    by_key = {row["method"] + " " + row["route"]: row for row in registered_methods}
    if len(by_key) != len(registered_methods) or len(registered_methods) != 650:
        raise ValueError("Backend global method denominator is not 650 unique methods")
    route_lookup = {row["id"]: row for row in routes}
    for route in routes:
        match = by_key.get(route["id"])
        if match is None:
            raise ValueError("Actual data route has no backend global ID: " + route["id"])
        route["backend_global_operation_id"] = match["id"]
        route["backend_global_method_ids"] = [match["id"]]
        head = by_key.get("HEAD " + route["path"]) if route["method"] == "GET" else None
        if head:
            route["backend_global_method_ids"].append(head["id"])
    directory = []
    for method in registered_methods:
        primary_key = ("GET" if method["method"] == "HEAD" else method["method"]) + " " + method["route"]
        primary = route_lookup.get(primary_key)
        if primary is None:
            raise ValueError("Global method cannot be classified through actual primary route: " + primary_key)
        directory.append({**method, "primary_operation_key": primary_key, "business_subdomain": primary["business_subdomain"],
                          "owner_module": primary["owner_module"], "capabilities": primary["capabilities"], "status": "NOT_TESTED",
                          "head_semantics": "Laravel registered HEAD counterpart; no extra functional route or runtime result inferred" if method["method"] == "HEAD" else None})
    for module in modules:
        selected = set(module["api_operation_ids"])
        module["backend_global_method_ids"] = [row["id"] for row in directory if row["primary_operation_key"] in selected]
    for flow in flows:
        flow["backend_global_operation_ids"] = [route_lookup[step["api"]]["backend_global_operation_id"] for step in flow["steps"]]
        for step in flow["steps"]:
            step["backend_global_operation_id"] = route_lookup[step["api"]]["backend_global_operation_id"]
    for case in cases:
        case["backend_global_operation_ids"] = [route_lookup[key]["backend_global_operation_id"] for key in case.get("apis", [])]
        for step in case.get("steps", []):
            if step.get("api") in route_lookup:
                step["backend_global_operation_id"] = route_lookup[step["api"]]["backend_global_operation_id"]
    return directory, {"path": path, "sha256": hashlib.sha256(raw).hexdigest(), "registered_method_count": len(directory),
                       "primary_route_count": len(routes), "matched_primary_routes": len(routes), "status": "STATIC_ID_JOIN_NOT_REQUEST_TESTED"}


def inventory_contract(routes: list[dict]) -> tuple[dict, list[dict]]:
    import yaml
    path = "docs/openapi/openapi.yaml"
    text = read(path, "openapi", "Full OpenAPI document parse for operation IDs, security, request/response and capability parity")
    doc = yaml.safe_load(text)
    operations = {}
    for url, row in doc.get("paths", {}).items():
        for method, operation in row.items():
            if method not in ("get", "post", "put", "patch", "delete", "head", "options"):
                continue
            key = method.upper() + " " + url
            operations[key] = {"operation_id": operation.get("operationId"), "summary": operation.get("summary"),
                               "capability": operation.get("x-capability"), "security": operation.get("security", doc.get("security")),
                               "request_body": operation.get("requestBody"), "parameters": operation.get("parameters", []),
                               "response_codes": sorted(operation.get("responses", {}).keys(), key=str)}
    mismatches = []
    for route in routes:
        operation = operations.get(route["id"])
        if operation is None:
            # Route/spec may name a placeholder differently; normalize names only.
            norm = re.sub(r"\{[^}]+\}", "{}", route["id"])
            found = [(k, v) for k, v in operations.items() if re.sub(r"\{[^}]+\}", "{}", k) == norm]
            if len(found) == 1:
                operation = found[0][1]
                route["openapi_path_template"] = found[0][0]
        route["openapi"] = operation
        if operation is None:
            mismatches.append({"status": "UNVERIFIED", "kind": "route_without_exact_or_normalized_openapi_operation", "route": route["id"], "source": route["source"]})
    return operations, mismatches


def inventory_pages(routes: list[dict]) -> tuple[list[dict], dict]:
    path = "docs/generated/registered-resources.json"
    generated = json.loads(read(path, "generated_contract", "Compiled page/action/resource catalog; not DB publication state"))
    source_path = "frontend/src/router/registry.ts"
    text = read(source_path, "frontend_registry", "Full live page registry static read and generated-page verification", True)
    components_path = "frontend/src/router/pageComponents.ts"
    components = read(components_path, "frontend_registry", "Live component dispatch map")
    component_imports = re.findall(r"import\(['\"]([^'\"]+)['\"]\)", components)
    for rel in component_imports:
        candidate = "frontend/src/" + rel[2:] if rel.startswith("@/") else None
        if candidate and candidate in TRACKED:
            read(candidate, "frontend_page", "Full current page static read; no browser execution")
    action_input = json.loads(read("docs/generated/action-input.json", "generated_contract", "Single-source action metadata parse"))
    actions = action_input.get("actions", [])
    pages = []
    for code, page in generated.get("pages", {}).items():
        candidate = dict(page)
        candidate["page_code"] = code
        line = next((i for i, l in enumerate(text.splitlines(), 1) if re.search(r"name:\s*['\"]" + re.escape(code) + r"['\"]", l)), None)
        candidate["source"] = ref(source_path, line) if line else {"path": path}
        registry_line = text.splitlines()[line - 1] if line else ""
        for prop in ("actorMode", "subjectMode", "layer", "primaryObject", "kind", "componentKey"):
            match = re.search(prop + r":\s*['\"]([^'\"]+)['\"]", registry_line)
            if match:
                candidate[prop] = match.group(1)
        related = [r for r in routes if r["id"] in page.get("required_apis", []) or any(a.get("api") == r["id"] for a in page.get("actions", []))]
        candidate["registered_operations"] = [r["id"] for r in related]
        candidate["runtime_publication_status"] = "UNVERIFIED"
        pages.append(candidate)
    return pages, {"actions": actions, "registry_digest": generated.get("registry_digest"), "compiled_service_apis": generated.get("service_apis", {}), "compiled_service_actions": generated.get("service_actions", {})}


def source_output(doc_index, migrations, models):
    directories = [
        {"path": p, "status": "EXCLUDED_DIRECTORY", "sha256": None, "reason": reason}
        for p, reason in [
            ("backend/vendor", "Third-party Composer dependencies; not business source"),
            ("node_modules", "Third-party workspace dependencies"),
            ("frontend/node_modules", "Third-party frontend dependencies"),
            (".tools", "Bundled runtimes/tools, not business implementation"),
            (".git", "Git internals; only read-only identity/list/diff commands used"),
            (".worktrees", "Historical/parallel worktrees; current checkout only"),
            ("backups", "Database/archive snapshots; no DB rows read"),
            ("dist-packages", "Packaged snapshots; not current checkout"),
            ("output", "Historical generated runtime artifacts"),
            ("evidence", "Historical evidence outside assigned R26 data scope"),
            ("analysis", "Historical analysis artifacts"),
            ("backend/.env", "Credentials/config excluded and never read"),
            ("backend/database/database.sqlite", "No SQLite-derived runtime DB assumptions; file never opened"),
        ]
    ]
    return {**META_BASE, "files": sorted(SOURCES.values(), key=lambda r: r["path"]), "excluded_directories_and_sensitive_paths": directories,
            "document_index": doc_index, "migrations": migrations, "models": models,
            "reading_integrity_note": "READ means entire UTF-8 source bytes were consumed by this static extractor; semantic review is separately labelled. EXCLUDED files were hashed only and their content was not used. No historical PASS is promoted to R26 PASS."}


def main():
    docs = inventory_docs()
    models, by_model, _ = inventory_models()
    tables, migrations, dynamic_schema = inventory_migrations(by_model)
    literal_declared_table_count = len(tables)
    routes, _ = inventory_routes()
    tables, retired_tables, routes, runtime_binding = merge_lead_runtime_schema(tables, migrations, routes, by_model)
    classes = inventory_services(routes, models)
    dictionary_inventory = inventory_dictionaries(classes, tables)
    physical_table_names = {t["name"] for t in tables}
    for route in routes:
        hints = route.get("data_tables_static_candidate", [])
        route["source_only_or_dynamic_table_hints"] = [t for t in hints if t not in physical_table_names]
        route["data_tables_static_candidate"] = [t for t in hints if t in physical_table_names]
    operations, contract_questions = inventory_contract(routes)
    pages, actions = inventory_pages(routes)
    from catalog_definitions import build_business_inventory
    modules, flows, cases, questions, priority_chains = build_business_inventory(ROOT, OUT, tables, routes, classes, pages, actions, SOURCES)
    global_methods, global_id_provenance = join_backend_global_operation_ids(routes, modules, flows, cases)
    physical_constraints = bind_physical_constraint_rules(tables)
    reading_provenance = finalize_reading_provenance(models, docs, migrations, classes)
    for t in tables:
        t["business_subdomains"] = [m["id"] for m in modules if t["name"] in m["tables"]]
        t["downstream_module_refs"] = sorted({m["id"] for m in modules if t["name"] in m.get("upstream_tables", [])})
    write_json("tables.json", {**META_BASE, "tables": tables, "retired_or_source_only_tables": retired_tables, "dynamic_schema_sites": dynamic_schema, "runtime_binding": runtime_binding,
                               "physical_constraint_rule_evidence": physical_constraints,
                               "schema_interpretation": "190 physical tables/2276 columns/indexes/FKs plus13 FK UPDATE/DELETE rules,7 CHECK clauses and0 trigger metadata rows were read by lead on MySQL. Data agent personally reviewed the complete165-line SELECT-only constraint evidence and bound exact names/clauses; it performed no DB access. ENFORCED was not selected; no actual business DML, deletion/update enforcement or runtime behavior is inferred."})
    write_json("modules.json", {**META_BASE, "modules": modules, "pages": pages, "api_operations": routes, "registered_global_api_methods": global_methods, "backend_global_id_provenance": global_id_provenance, "contract_questions": contract_questions, "dictionaries_and_enums": dictionary_inventory,
                                "binding_rules": ["One writer per table; cross-domain Contracts/projections only", "Actor is authenticated account; managed employment subject is explicit/record-derived", "No auto IAM account on employee create/import/candidate conversion", "single company; no tenant or legal entity", "UTC instants; company-calendar business dates except strict IAM UTC calendar-date validity per ADR43", "integer minor money and exact decimal-string rates", "V2.4 snapshots/ledger/approved payroll history immutable"]})
    write_json("flows.json", {**META_BASE, "flows": flows, "priority_cross_module_chains": priority_chains})
    write_json("cases.json", {**META_BASE, "cases": cases, "execution_policy": "All cases are NOT_TESTED. Real writes are prohibited in this subagent. Lead must use approved synthetic fixtures and disposable/authorized MySQL, API and browser evidence before assigning any result."})
    write_json("source-files.json", {**source_output(docs, migrations, models), "reading_provenance": reading_provenance})
    source_counts = collections.Counter(r["status"] for r in SOURCES.values())
    own_full_paths = {r["path"] for r in reading_provenance["full_semantic_complete_sources"]}
    peer_full_paths = {r["path"] for r in reading_provenance["verified_peer_full_semantic_sources"]}
    summary = {**META_BASE, "counts": {
        "tracked_repository_files": len(TRACKED), "source_manifest_files": len(SOURCES), "source_read_files": source_counts["READ"], "source_excluded_hash_only_files": source_counts["EXCLUDED"],
        "read_document_files": len(docs), "migration_files": len(migrations), "orm_models": len(models),
        "orm_models_in_models_directories": sum("/Models/" in m["path"] for m in models), "orm_models_outside_models_directories": sum("/Models/" not in m["path"] for m in models),
        "tables_total_literal_declared": literal_declared_table_count, "tables_mysql_present": len(tables), "tables_retired_or_source_only": len(retired_tables),
        "fields_mysql_present": sum(len(t["fields"]) for t in tables),
        "indexes_mysql_grouped": sum(c["kind"] in ("primary", "unique", "index") for t in tables for c in t["constraints"]),
        "foreign_keys_mysql_grouped": sum(c["kind"] == "foreign" for t in tables for c in t["constraints"]),
        "index_column_entries_mysql": runtime_binding["physical_index_column_entries"], "foreign_key_column_entries_mysql": runtime_binding["physical_foreign_key_column_entries"],
        "physical_fk_update_delete_rule_groups": physical_constraints["physical_fk_rule_groups"], "physical_check_groups": physical_constraints["physical_check_groups"], "physical_triggers": physical_constraints["physical_trigger_count"],
        "business_subdomains": len(modules), "compiled_pages": len(pages), "registered_route_operations": len(routes), "openapi_operations": len(operations),
        "business_enum_definitions_static": len(dictionary_inventory["business_enum_definitions"]), "validation_selector_literals_static": len(dictionary_inventory["literal_validation_selectors"]),
        "full_semantic_sources_by_this_agent": len(reading_provenance["full_semantic_complete_sources"]), "verified_peer_full_semantic_source_records": len(reading_provenance["verified_peer_full_semantic_sources"]),
        "unique_verified_peer_full_semantic_source_paths": len(peer_full_paths), "own_peer_full_semantic_source_path_overlap": len(own_full_paths & peer_full_paths), "unique_full_semantic_source_paths": len(own_full_paths | peer_full_paths),
        "registered_backend_global_api_methods": len(global_methods), "primary_routes_joined_to_backend_global_ids": len(routes),
        "migrations_remaining_not_full_semantic": len(reading_provenance["remaining_migration_semantic_sources"]), "models_remaining_not_full_semantic": len(reading_provenance["remaining_model_semantic_sources"]),
        "current_doc_candidates_remaining_not_full_semantic": len(reading_provenance["remaining_current_doc_semantic_sources"]),
        "required_document_semantic_prerequisite_candidates": sum(d["semantic_prerequisite"] for d in docs), "required_document_semantic_prerequisites_remaining_not_full": len(reading_provenance["remaining_required_document_semantic_prerequisites"]),
         "versioned_v24_v27_plan_semantic_candidates": sum(d.get("semantic_prerequisite_kind") == "V2_4_TO_V2_7_EFFECTIVE_PLAN_CANDIDATE" for d in docs), "late_followup_plans_pending_semantic_disposition": len(reading_provenance["followup_plans_remaining_semantic_disposition"]),
        "late_followup_plans_targeted_disposition_complete": len(reading_provenance["late_followup_targeted_disposition"]["files"]),
        "model_candidate_caller_paths_not_full_semantic": len(reading_provenance["model_caller_closure_candidates"]["candidate_caller_paths_not_full_semantic"]),
        "flows": len(flows), "cases": len(cases), "cases_not_tested": sum(c["status"] == "NOT_TESTED" for c in cases),
        "cases_pass": 0, "cases_fail": 0, "unverified_static_questions": len(questions) + len(contract_questions), "dynamic_schema_sites": len(dynamic_schema),
    }, "runtime_binding": runtime_binding, "reading_semantics": {k: v for k, v in reading_provenance.items() if k != "deferred_or_out_of_scope_tracked_files"},
        "counts_by_module": [{"module": m, "tables": sum(t["owner_module"] == m for t in tables), "models": sum(x["owner_module"] == m for x in models), "routes": sum(r["owner_module"] == m for r in routes)} for m in sorted({t["owner_module"] for t in tables if t["owner_module"]})],
       "cases_by_category": dict(collections.Counter(c["category"] for c in cases)), "cases_by_priority": dict(collections.Counter(c["priority"] for c in cases)),
        "unverified_questions": questions + contract_questions, "backend_global_id_provenance": global_id_provenance, "required_follow_up_conditions": [
            "Lead verifies running /v1/meta against deployed revision and confirms feeb236f..190ee518 is evidence/docs-only; source sha256 binds this checkout, not automatically the running process",
              "Before formal business execution, complete current required doc/model/migration/service semantic reading using explicit peer provenance; static text consumption alone never satisfies full understanding",
              "Required document candidates distinguish 13 current main docs, 41 lexical Accepted ADR markers awaiting actual header/amendment review, and 25 V2.4-V2.7 semantic-prerequisite plans with no functional-denominator promotion. Exact25 late non-versioned followups have independently SHA/range-verified targeted disposition only; no whole-file FULL or runtime result is promoted.",
             "Lead already supplied MySQL 190 table/2276 column/index/FK/137 migration metadata; CHECK/TRIGGER/on-delete/update still require authorized metadata review, never SQLite substitution",
            "Synthetic fixture identifiers and approved nonproduction write scope, with before/after per-table counts/hashes and no real PII or credentials in evidence",
            "Separate management actors, subjects and payroll roles; no implicit self subject or employee account provisioning",
            "Positive and negative API/DB/browser execution for every relevant case; initial NOT_TESTED must not be counted as PASS",
            "UTC server timestamps and company timezone business date boundary verified using shared Clock/calendar; report freshness/cutoff/source hashes inspected",
            "Worker/scheduler/outbox/notification/import retry evidence, concurrent idempotency/rollback and published/closed payroll immutable byte comparisons",
            "Dynamic migration loops and generated-column uniqueness manually checked on MySQL; static reconstructed fields/indexes are candidate structures only",
       ], "priority_cross_module_chains": priority_chains,
       "artifact_paths": [str((OUT / n).relative_to(ROOT)).replace('\\', '/') for n in ("source-files.json", "tables.json", "modules.json", "flows.json", "cases.json", "summary.json")],
       "no_business_writes_no_db_no_browser": True}
    write_json("summary.json", summary)
    print(json.dumps(summary["counts"], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
