# FactoryHR V2.5 — Step 1 Baseline Record

**Status:** COMPLETE

**Recorded:** 2026-11-28 (Asia/Singapore)

**Baseline HEAD:** `980c6de2054bae2a4d172ebb8f2fda3690362af3`

**Branch:** `main`

**Business authority:** `FactoryHR_V2.5整改包.zip`

> This record proves only the baseline and environment facts required by Step 1. It is not a V2.5 module acceptance, browser pass or GO decision.

## 1. Source and package identity

| Item | Value | Evidence |
|---|---|---|
| Git HEAD | `980c6de2054bae2a4d172ebb8f2fda3690362af3` | `00-baseline/head.txt` |
| HEAD subject | `fix(v2.4): backfill installation state for existing deployments` | `git log -1` |
| Branch | `main` | `git branch --show-current` |
| Pre-plan working tree | Only untracked `dist/` and the plan document | `00-baseline/git-status-baseline.txt` |
| V2.5 package SHA-256 | `16d05afe876de8dc6de1226cb6a0624f6755a99e2ab1c5a0d243ae9b2072bc49` | `00-baseline/v25-package.sha256` |
| Extracted specification files | 14 files, SHA-256 recorded individually | `00-baseline/v25-extracted.sha256` |
| Archive manifest | 212 Vue files / 37 routes / 1081 row candidates / 162 supplemental candidates | package table of contents and scans below |

The V2.5 archive was extracted outside the repository to an ASCII filename directory to avoid Windows console code-page corruption. The original archive remains in the repository root and is ignored by Git.

## 2. Reproducible scans at HEAD

Commands (run from the repository root, with UTF-8 forced on Windows):

```bash
PYTHONUTF8=1 python <archive>/11_可复现Vue静态审计脚本.py . \
  docs/implementation/v25/00-baseline/scan-head
PYTHONUTF8=1 python <archive>/13_补充静态审计脚本.py . \
  docs/implementation/v25/00-baseline/scan-head-supp
```

Both commands exited `0` with empty stderr (`scan-head.stderr.log`, `scan-supp.stderr.log`).

| Metric | Package baseline | HEAD rerun | Match |
|---|---:|---:|---|
| Vue files | 212 | 212 | YES |
| Registered routes | 37 | 37 | YES |
| Routes with mapped loaders | 37 | 37 | YES |
| Statically reachable Vue files | 176 | 176 | YES |
| Row candidates in `06/07` | 1081 | 1081 | YES |
| Supplemental candidates in `12` | 162 | 162 | YES |

Supplemental categories: 82 numeric/filter candidates, 62 backend actor/import candidates, 14 frontend self API/filter candidates, 4 overlay-style candidates.

Outputs:

- `00-baseline/scan-head/06_全量Vue文件扫描.csv`
- `00-baseline/scan-head/07_逐命中源码位置整改清单.csv`
- `00-baseline/scan-head/08_37路由组件依赖与整改矩阵.csv`
- `00-baseline/scan-head-supp/12_补充数值筛选_样式_后端主体调用清单.csv`
- `00-baseline/scan-head.stdout.json`
- `00-baseline/scan-supp.stdout.txt`

## 3. Exact-HEAD images

The running V2.4 image (`factoryhr/php-app:v24-main-d475670`) was one commit behind HEAD and was stopped before this build. Compose was invoked with explicit tag and SHA arguments.

| Image | Image ID | Build evidence |
|---|---|---|
| `factoryhr/php-app:v25-head-980c6de` | `sha256:e4e0864fcd9832ebe7d4e89cdae6235b0d7b9a81dcee7bbedf5b286332f0f815` | `../factoryhr-v25-build.log` |
| `factoryhr/frontend:v25-head-980c6de` | `sha256:96b9d2ab475bce3d1de54b997c7e7c9ce0a3175142d2bc44d3cbc9e3a35fdf2b` | `../factoryhr-v25-build.log` |

Runtime `/v1/meta` now returns:

```json
{"commit":"980c6de2054bae2a4d172ebb8f2fda3690362af3",
 "spa_build_sha":"980c6de2054bae2a4d172ebb8f2fda3690362af3"}
```

on both isolated stacks.

## 4. Isolated environments

Both environments are separate Docker Compose projects with separate named volumes, networks, databases, Redis instances, MinIO instances and private buckets. Non-secret settings are reproducible from the plan; credentials are stored only in Git-ignored `.review/v25/*.env` files.

| Item | Clean install | Upgraded V2.4 |
|---|---|---|
| Compose project | `factoryhr-v25-clean` | `factoryhr-v25-upgrade` |
| HTTP URL | `http://127.0.0.1:5181` | `http://127.0.0.1:5182` |
| Database | `factoryhr_v25_clean` | `factoryhr_v25_upgrade` |
| MySQL volume | `factoryhr-v25-clean_mysql-data` | `factoryhr-v25-upgrade_mysql-data` |
| Redis volume | `factoryhr-v25-clean_redis-data` | `factoryhr-v25-upgrade_redis-data` |
| MinIO volume | `factoryhr-v25-clean_minio-data` | `factoryhr-v25-upgrade_minio-data` |
| App storage volume | `factoryhr-v25-clean_app-storage` | `factoryhr-v25-upgrade_app-storage` |
| Private bucket | `factoryhr-v25-clean-private` | `factoryhr-v25-upgrade-private` |
| App images | both `factoryhr/{php-app,frontend}:v25-head-980c6de` | same |
| Service health | all seven services healthy | all seven services healthy |

### 4.1 Clean install

- Database created empty by MySQL; `php artisan migrate --force` ran all 101 migrations.
- `hrms:install` created the sole administrator `v25.clean.admin`.
- `--enable=payroll,time` only; employee self-service was not enabled.
- Statutory payroll parameters were deliberately not approved by the agent and remain absent. This is a recorded configuration gap, not a failed install.

Post-install counts (`00-baseline/clean-after-install-counts.txt`):

| Table | Rows |
|---|---:|
| `users` | 1 |
| `persons` | 0 |
| `employments` | 0 |
| `payroll_runs` | 0 |
| `payslips` | 0 |
| `employee_import_batches` | 0 |
| `migrations` | 101 |

Install log: `00-baseline/clean-install.log`. Migration log: `00-baseline/clean-migrate.log`; status: `00-baseline/clean-migrate-status.txt`.

### 4.2 Upgraded V2.4 database

The prior isolated runtime database at `d475670`/HEAD-1 carried 101 migration rows including the final V2.4 migration, so it could not prove that `2026_11_28_001520_backfill_installation_state_for_upgrades` replayed. It was captured with `mysqldump --single-transaction` before shutdown:

- Backup: `00-baseline/upgrade-source-v24-synthetic.sql.gz`
- SHA-256: `e197a0799d4718e401bafff065527a037a132381157b22a85fb5f7c6811a2447`
- Type: synthetic demo data only, never real personal data.

The backup was restored into the isolated upgrade MySQL. To create a genuine pre-upgrade state, only the final migration row and its derived installation marker were removed:

- Removed `migrations` row `2026_11_28_001520_backfill_installation_state_for_upgrades`
- Removed `platform_installation_states.instance_key = 'primary'`
- Result: 100 migrations, 0 installation marker (`00-baseline/upgrade-marker-reset.txt`)

`php artisan migrate --force` then replayed exactly one migration, and the marker was recreated (`00-baseline/upgrade-migrate-head.log`).

History comparison:

| Item | Before upgrade | After upgrade | Result |
|---|---|---|---|
| Users | 5 | 5 | unchanged |
| Persons | 12 | 12 | unchanged |
| Employments | 12 | 12 | unchanged |
| Payroll runs | 1 | 1 | unchanged |
| Payslips | 12 | 12 | unchanged |
| Payroll run 1 | `CALCULATED / 2026-10 / gross 12420000 / net 10227120 / DEMO-V1` | identical | unchanged |
| Installation marker | absent | `primary / COMPLETED / demo.admin` | backfilled |

Evidence: `00-baseline/upgrade-before-history.txt`, `00-baseline/upgrade-after-migrate-history.txt`, `00-baseline/upgrade-migrate-status.txt`.

## 5. Health and metadata

Both stacks returned HTTP 200 with `status=ok`, `db=true`, `cache=true`, `storage=true`:

- `00-baseline/health-clean.json`
- `00-baseline/health-upgrade.json`
- `00-baseline/meta-clean.json`
- `00-baseline/meta-upgrade.json`
- `00-baseline/services-final.txt`

## 6. Step 1 verdict

| Verification | Result |
|---|---|
| HEAD equals frozen baseline | PASS |
| Rerun scans match 212/37/1081/162 | PASS |
| Exact-HEAD images contain HEAD SHA | PASS |
| Clean install has one superadmin and zero business demo rows | PASS |
| Upgrade replays the pending HEAD migration | PASS |
| Upgrade preserves synthetic employee, payroll and payslip history | PASS |
| Both stacks healthy on real MySQL + Redis + MinIO | PASS |
| No pending migration in either environment | PASS |
| Browser/Playwright acceptance | NOT RUN — belongs to Steps 2–13 |

**Step 1 is COMPLETE.** No Step 1 check is represented as a browser or acceptance PASS.
