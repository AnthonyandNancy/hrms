# V2.7 IAM permission remediation

Status: Step 1 governance baseline accepted. This index starts the V2.7 implementation record; it
does not claim that the schema, routes or UI described below are implemented.

V2.7 uses one code-owned executable IAM contract and one database-published runtime catalog. The
ADR and the architecture governance test are the source of the stable invariants; the fixed paths
below are where later approved steps record the resource contract, permission matrix, migration
mapping, evidence and release state.

## Fixed artifact paths

| Artifact | Fixed path | Purpose |
| --- | --- | --- |
| Approved plan | `docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md` | Authoritative step scope and sequence. |
| Architecture decision | `docs/adr/0042-v27-iam-resource-catalog-and-role-governance.md` | Accepted contract/metadata split, role limits and five independent authorization questions. |
| Resource contract | `docs/implementation/v27/resource-contract.md` | Code-owned page/action/API/capability/scope/field contract and published metadata mapping. |
| Permission matrix | `docs/implementation/v27/permission-matrix.md` | Resource, action, capability, allowed anchors, field ceiling and role-template mapping. |
| Migration mapping | `docs/implementation/v27/migration-map.md` | Legacy capability, page, role, grant and menu-row mappings to V2.7 records. |
| Evidence index | `docs/implementation/v27/evidence/` | Per-step evidence and final `NOT RUN`/`FAIL`/`PASS` disposition; add the index there when evidence starts. |
| Release checklist | `docs/implementation/v27/release-checklist.md` | Publication, protected-superadmin recovery, rollback/forward-fix and release verification checks. |
| Governance test | `backend/tests/Architecture/V27IamGovernanceTest.php` | Deterministic repository-relative enforcement of the Step 1 ADR and documentation invariants. |

A path change requires a plan adjustment, the ADR/index update and the governance-test update in
the same commit. Do not create a parallel V2.7 directory or a second catalog.

## Scope boundaries

- No employee self-service, tenant/SaaS control plane, forced MFA or external authorization
  service.
- No second IAM, permission evaluator, page catalog or role-write path.
- No new-page execution from arbitrary database components, scripts, URLs, SQL or controllers.
- No change to payroll algorithms, payroll publication state, approval/workflow state, money
  handling or business data.
- Unexecuted checks are `NOT RUN`; focused/fast-path checks are not real integration evidence and
  are never reported as `PASS`.
