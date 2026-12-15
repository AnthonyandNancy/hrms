# Q10 Payroll Configuration Authorization Design

## Decision

The payroll catalog configuration surface is separated from payroll-run preparation and from rule publication.

Two code-owned capabilities are added:

- `payroll.configuration.manage`
  - Resource: `payroll_configuration`
  - Operations: item create, item version append, item retire, scheme create, rule draft create, rule version retire
  - Anchor: fixed `COMPANY`
  - Maximum field profile: `P2_SENSITIVE`
  - Risk: `critical`
- `payroll.configuration.publish`
  - Resource: `payroll_configuration`
  - Operation: publish a validated payroll rule version
  - Anchor: fixed `COMPANY`
  - Maximum field profile: `P2_SENSITIVE`
  - Risk: `critical`

The existing `payroll.run.prepare` capability remains responsible for payroll-run creation, input locking, calculation, cancellation and other run-scoped actions. It is not reused as a catalog configuration substitute.

## Role mapping

- `PAYROLL_SPECIALIST` receives `payroll.configuration.manage` at `COMPANY`.
- `PAYROLL_APPROVER` receives `payroll.configuration.publish` at `COMPANY`.
- No new role, user, wildcard grant, SELF grant, dynamic COMPANY resolver, second evaluator or second role writer is added.
- Existing run, payslip, export, compensation and statutory-parameter grants are unchanged by this decision. The specialist's existing run-scoped export and the separate `anchor_mode` OpenAPI wording are recorded residuals outside Q10-A.

## Route and command mapping

The seven catalog write routes use the selected capability:

| Route | Operation | Capability |
|---|---|---|
| `POST /payroll/items` | item create | `payroll.configuration.manage` |
| `POST /payroll/items/{id}/versions` | item version append | `payroll.configuration.manage` |
| `POST /payroll/items/{id}/retire` | item retire | `payroll.configuration.manage` |
| `POST /payroll/schemes` | scheme create | `payroll.configuration.manage` |
| `POST /payroll/scheme-items/{id}/rules` | rule draft create | `payroll.configuration.manage` |
| `POST /payroll/rules/{id}/publish` | rule publish | `payroll.configuration.publish` |
| `POST /payroll/rules/{id}/retire` | rule version retire | `payroll.configuration.manage` |

`PayrollCatalogController::definition()` must accept the capability as an explicit argument so command metadata and route middleware cannot drift.

## Data and field boundary

This adjustment changes authorization metadata only. It does not add a new read projection, modify payroll algorithms, change money handling, or alter formula/AST, rate, amount, base salary, effective-date, export or audit field behavior. The new capability ceiling is `P2_SENSITIVE`; existing payroll field schemas and P3 restrictions remain authoritative.

## SoD boundary

Q10-A does not add object-level creator/publisher enforcement. The existing Payroll run SoD rules remain unchanged. A future object-level configuration SoD policy would require a separate decision because schemes do not currently carry creator/publisher fields and rule publication currently records actors without a same-object conflict guard.

## Verification

TDD tests must prove:

1. Existing `payroll.run.prepare,COMPANY` alone cannot write catalog configuration.
2. Existing `payroll.parameters.manage,COMPANY` alone cannot write catalog configuration.
3. A `PAYROLL_SPECIALIST` or direct `payroll.configuration.manage,COMPANY` grant can execute manage operations.
4. A manage holder cannot publish a rule.
5. A `payroll.configuration.publish,COMPANY` holder can publish a validated draft rule.
6. Route middleware, `CommandDefinition`, capability catalog, role templates and compiled IAM artifacts agree on the selected mapping.
7. Existing run preparation behavior remains unchanged.

Tests use SQLite memory and synthetic fixtures. No live MySQL concurrency, worker, browser, deployment or production data operation is part of this decision.
