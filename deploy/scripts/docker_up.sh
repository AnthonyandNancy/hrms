#!/usr/bin/env bash
# One-command, fail-closed first-install path for the reference Compose stack.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "${SCRIPT_DIR}/lib/common.sh"
# shellcheck source=lib/database_gate.sh
source "${SCRIPT_DIR}/lib/database_gate.sh"

COMPOSE_FILE="${REPO_ROOT}/deploy/compose/docker-compose.yml"
DB_DATABASE="${DB_DATABASE:-factoryhr}"
DEMO=0
for arg in "$@"; do
    case "${arg}" in
        --reset) die "--reset is disabled: exclusive disposable database ownership cannot be proven; no Docker action was performed" ;;
        --demo) DEMO=1 ;;
        *) die "unknown argument: ${arg}" ;;
    esac
done

database_gate_validate_name "${DB_DATABASE}" || exit 1
require_cmd docker

if [[ "${APP_CONFIG_CACHE:-}" == /* || "${APP_CONFIG_CACHE:-}" == \\\\* ]]; then
    die "absolute APP_CONFIG_CACHE override is not allowed on the first-install path"
fi
if [[ -n "${DB_URL:-}" || -n "${DB_SOCKET:-}" ]]; then
    die "DB_URL and DB_SOCKET overrides are not allowed on the first-install path"
fi

# Validate installer inputs before even asking Docker for Compose config.
if [[ "${DEMO}" -eq 1 ]]; then
    : "${DEMO_SEED_PASSWORD:?DEMO_SEED_PASSWORD must be set (>=12 chars)}"
    [[ "${#DEMO_SEED_PASSWORD}" -ge 12 ]] || die "DEMO_SEED_PASSWORD must be at least 12 characters"
else
    : "${ADMIN_PASSWORD:?ADMIN_PASSWORD must be set (>=12 chars)}"
    [[ "${#ADMIN_PASSWORD}" -ge 12 ]] || die "ADMIN_PASSWORD must be at least 12 characters"
    : "${COMPANY_CODE:?COMPANY_CODE must be set}"
    : "${COMPANY_NAME:?COMPANY_NAME must be set}"
    : "${ADMIN_USERNAME:?ADMIN_USERNAME must be set}"
    : "${ADMIN_EMAIL:?ADMIN_EMAIL must be set}"
    : "${ANNUAL_DAYS:?ANNUAL_DAYS must be set (statutory entitlement is a legal decision)}"
    : "${LEGAL_BASIS:?LEGAL_BASIS must be set}"
fi

compose() { docker compose -f "${COMPOSE_FILE}" "$@"; }

# Resolve each whitelisted Compose value independently. Never retain or print
# the complete interpolation environment, which can include credentials.
log "validating compose configuration"
compose config --quiet 2>/dev/null || die "compose configuration is invalid"
COMPOSE_DB_DATABASE="$(set -o pipefail; compose config --environment 2>/dev/null | awk -F= '$1 == "DB_DATABASE" {sub(/^[^=]*=/, ""); print; exit}')" || die "Compose database configuration could not be resolved safely"
COMPOSE_APP_ENV="$(set -o pipefail; compose config --environment 2>/dev/null | awk -F= '$1 == "APP_ENV" {sub(/^[^=]*=/, ""); print; exit}')" || die "Compose application environment could not be resolved safely"
[[ -n "${COMPOSE_DB_DATABASE}" && "${COMPOSE_DB_DATABASE}" == "${DB_DATABASE}" ]] || die "DB_DATABASE differs between shell and Compose environment or could not be resolved"

if [[ "${DEMO}" -eq 1 ]]; then
    normalized_app_env="${COMPOSE_APP_ENV:-production}"
    # Laravel's Dotenv Env parser removes matching quotes. Treat quoted values
    # equivalently and fail closed on anything outside the known non-prod set.
    if (( ${#normalized_app_env} >= 2 )); then
        first_char="${normalized_app_env:0:1}"
        last_char="${normalized_app_env: -1}"
        if [[ ("${first_char}" == '"' && "${last_char}" == '"') || ("${first_char}" == "'" && "${last_char}" == "'") ]]; then
            normalized_app_env="${normalized_app_env:1:${#normalized_app_env}-2}"
        fi
    fi
    case "${normalized_app_env,,}" in
        local|development|testing) ;;
        *) die "--demo is local-only and requires APP_ENV=local, development or testing" ;;
    esac
fi

# Keep this lock for this script's overlapping invocations. It does not claim
# to exclude unrelated DB clients. Fail if an application service already has
# a project container, including a stopped container that `--no-recreate` might
# otherwise retain with stale configuration.
LOCK_ROOT="${XDG_RUNTIME_DIR:-/tmp}"
LOCK_PROJECT="${COMPOSE_PROJECT_NAME:-factoryhr}"
LOCK_KEY="$(printf '%s' "${LOCK_PROJECT}" | cksum | awk '{print $1}')"
LOCK_DIR="${LOCK_ROOT%/}/factoryhr-docker-up-${LOCK_KEY}.lockdir"
mkdir_lock="$(command -v mkdir)"
if ! "${mkdir_lock}" "${LOCK_DIR}" 2>/dev/null; then
    die "another docker_up invocation or an unreconciled stale lock exists; refusing concurrent first-install (lock directory: ${LOCK_DIR})"
fi
printf '%s\n' "$$" >"${LOCK_DIR}/pid"
LOCK_RETAIN=0
ACTIVE_CAPTURE=''
ACTIVE_CLIENT_PID=''
cleanup_lock() {
    local lock_owner
    if [[ -n "${ACTIVE_CAPTURE}" ]]; then
        rm -f -- "${ACTIVE_CAPTURE}"
        ACTIVE_CAPTURE=''
    fi
    [[ "${LOCK_RETAIN}" == 0 ]] || return 0
    lock_owner="$(cat "${LOCK_DIR}/pid" 2>/dev/null || true)"
    if [[ "${lock_owner}" == "$$" ]]; then
        rm -f -- "${LOCK_DIR}/pid"
        rmdir "${LOCK_DIR}" 2>/dev/null || true
    fi
}
handle_cancel() {
    local signal="$1" exit_code="$2"
    LOCK_RETAIN=1
    trap - INT TERM HUP
    if [[ -n "${ACTIVE_CLIENT_PID}" ]]; then
        # GNU timeout runs its command in a dedicated process group. Kill the
        # client process group boundedly; this cannot establish whether Docker
        # already dispatched a daemon-side mutator, so retain the lock.
        kill -TERM -- "-${ACTIVE_CLIENT_PID}" 2>/dev/null || kill -TERM "${ACTIVE_CLIENT_PID}" 2>/dev/null || true
        sleep 1
        kill -KILL -- "-${ACTIVE_CLIENT_PID}" 2>/dev/null || kill -KILL "${ACTIVE_CLIENT_PID}" 2>/dev/null || true
        wait "${ACTIVE_CLIENT_PID}" 2>/dev/null || true
        ACTIVE_CLIENT_PID=''
    fi
    fail "cancelled by ${signal}; retaining deployment lock for manual reconciliation"
    exit "${exit_code}"
}
trap cleanup_lock EXIT
trap 'handle_cancel INT 130' INT
trap 'handle_cancel TERM 143' TERM
trap 'handle_cancel HUP 129' HUP

compose_mutation_silently() {
    local safe_failure="$1"
    local output_file status
    shift

    # Compose/application output may contain credentials, TOTP provisioning
    # data, recovery codes or exception details. Keep it private and never
    # print or parse it; clean it on every exit path.
    if ! output_file="$(umask 077; mktemp)"; then
        fail "${safe_failure}; could not create private command-output capture"
        return 1
    fi
    ACTIVE_CAPTURE="${output_file}"
    if ! chmod 600 -- "${ACTIVE_CAPTURE}"; then
        if rm -f -- "${ACTIVE_CAPTURE}"; then ACTIVE_CAPTURE=''; fi
        fail "${safe_failure}; could not secure command-output capture"
        return 1
    fi

    # A Compose client can be interrupted while the daemon-side mutation is
    # still running. Keep the lock until a zero exit and capture cleanup.
    LOCK_RETAIN=1
    local timeout_bin
    timeout_bin="$(command -v timeout || true)"
    if [[ -z "${timeout_bin}" ]]; then
        fail "${safe_failure}; bounded Compose execution requires timeout; lock retained"
        return 1
    fi
    "${timeout_bin}" --signal=TERM --kill-after=5 1800s docker compose -f "${COMPOSE_FILE}" "$@" >"${ACTIVE_CAPTURE}" 2>&1 &
    ACTIVE_CLIENT_PID=$!
    if wait "${ACTIVE_CLIENT_PID}"; then
        ACTIVE_CLIENT_PID=''
        if ! rm -f -- "${ACTIVE_CAPTURE}"; then
            fail "${safe_failure}; private command-output capture could not be removed"
            return 1
        fi
        ACTIVE_CAPTURE=''
        LOCK_RETAIN=0
        return 0
    else
        status=$?
        ACTIVE_CLIENT_PID=''
    fi

    if rm -f -- "${ACTIVE_CAPTURE}"; then ACTIVE_CAPTURE=''; fi
    fail "${safe_failure}; deployment lock retained for manual reconciliation"
    return "${status}"
}

# Preflight the set of all project containers before touching services.
PROJECT_CONTAINERS="$(compose ps --all --format '{{.Service}}')" || die "could not inspect project containers safely"
for service in php-app php-worker php-scheduler nginx bootstrap; do
    if grep -Fxq "${service}" <<<"${PROJECT_CONTAINERS}"; then
        die "existing ${service} container found; refusing the first-install path without stopping or recreating existing workloads"
    fi
done

# Ensure only pinned DB env reaches every Laravel CLI process and suppress any
# existing config cache path. APP_CONFIG_CACHE path above is forcibly overridden
# for one-off processes and in the bootstrap service definition.
DATABASE_ENV=(
    -e DB_CONNECTION=mysql
    -e DB_HOST=mysql
    -e DB_PORT=3306
    -e "DB_DATABASE=${DB_DATABASE}"
    -e DB_URL=
    -e DB_SOCKET=
    -e APP_CONFIG_CACHE=/tmp/factoryhr-config-cache-disabled.php
)
export DB_CONNECTION=mysql DB_HOST=mysql DB_PORT=3306 DB_DATABASE DB_URL= DB_SOCKET= APP_CONFIG_CACHE=/tmp/factoryhr-config-cache-disabled.php

log "building images (first run downloads base images)"
compose_mutation_silently "image build failed" build

log "starting only MySQL for the database gate"
compose_mutation_silently "MySQL did not become healthy; refusing automatic migration/install" up -d --wait --wait-timeout 120 --no-deps --no-recreate mysql

if ! database_gate_preflight "${DB_DATABASE}"; then
    log "automatic deployment stopped before any schema mutation or installer command"
    log "follow the controlled upgrade process in README.md; this path does not support existing databases"
    exit 1
fi

if [[ "${DATABASE_GATE_RESULT}" != FRESH_EMPTY ]]; then
    die "database preflight did not prove a fresh empty database"
fi

database_gate_verify_laravel_target "${DB_DATABASE}" "${DATABASE_GATE_SERVER_UUID}" || exit 1

# Bring up only dependencies needed by installation and initialize the bucket
# in a one-shot run; avoid starting any persistent PHP/web process yet.
log "starting install dependencies"
compose_mutation_silently "install dependencies did not become healthy" up -d --wait --wait-timeout 120 --no-deps --no-recreate redis minio
compose_mutation_silently "MinIO bucket initialization failed" run --rm --no-deps -T minio-init

log "running migrations"
compose_mutation_silently "migrations failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan migrate --force

if [[ "${DEMO}" -eq 1 ]]; then
    log "installing the demo baseline plus the synthetic dataset"
    # A demo deployment must be able to run the payroll lock/calculate loop
    # immediately. DEMO statutory parameters are synthetic, explicitly marked
    # is_demo=true, and never written by the production reference path unless
    # the operator supplies APPROVED_BY and PAYROLL_YEAR (BUG-0138).
    DEMO_PAYROLL_YEAR="${PAYROLL_YEAR:-2026}"
    DEMO_APPROVED_BY="${APPROVED_BY:-1}"
    [[ "${DEMO_PAYROLL_YEAR}" =~ ^[0-9]{4}$ ]] || die "PAYROLL_YEAR must be a four-digit year"
    [[ "${DEMO_APPROVED_BY}" =~ ^[1-9][0-9]*$ ]] || die "APPROVED_BY must be a positive user id"
    compose_mutation_silently "demo hrms:install failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" -e "DEMO_SEED_PASSWORD=${DEMO_SEED_PASSWORD}" bootstrap \
        php backend/artisan hrms:install \
        --company-code=DEMO-CN \
        --company-name="Demo China Co Ltd" \
        --country=CN --timezone=Asia/Shanghai --currency=CNY \
        --admin-username=demo.admin --admin-email=demo.admin@example.test \
        --admin-password="${DEMO_SEED_PASSWORD}" \
        --annual-days=15.00 --legal-basis="Synthetic demo policy, not legal advice" \
        --enable=payroll,time,self_service \
        --approved-by="${DEMO_APPROVED_BY}" \
        --payroll-year="${DEMO_PAYROLL_YEAR}"
    compose_mutation_silently "iam:seed-demo failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan iam:seed-demo
    compose_mutation_silently "people:seed-demo failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan people:seed-demo
    compose_mutation_silently "talent:seed-demo failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan talent:seed-demo
    compose_mutation_silently "time:seed-demo failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan time:seed-demo
    compose_mutation_silently "people:seed-demo-approvers failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan people:seed-demo-approvers
else
    log "installing the production reference baseline"
    # Production statutory parameters are never fabricated by default. Supply
    # both APPROVED_BY and PAYROLL_YEAR only after the legal/statutory schedule
    # has been approved and seeded, or run payroll:seed-parameters explicitly.
    compose_mutation_silently "hrms:install failed" run --rm --no-deps -T "${DATABASE_ENV[@]}" bootstrap php backend/artisan hrms:install \
        --company-code="${COMPANY_CODE}" \
        --company-name="${COMPANY_NAME}" \
        --country="${COUNTRY:-CN}" \
        --timezone="${TIMEZONE:-Asia/Shanghai}" \
        --currency="${CURRENCY:-CNY}" \
        --admin-username="${ADMIN_USERNAME}" \
        --admin-email="${ADMIN_EMAIL}" \
        --admin-password="${ADMIN_PASSWORD}" \
        --annual-days="${ANNUAL_DAYS}" \
        --legal-basis="${LEGAL_BASIS}" \
        ${HOLIDAYS_FILE:+--holidays-file="${HOLIDAYS_FILE}"} \
        ${ENABLE_FLAGS:+--enable="${ENABLE_FLAGS}"} \
        ${APPROVED_BY:+--approved-by="${APPROVED_BY}"} \
        ${PAYROLL_YEAR:+--payroll-year="${PAYROLL_YEAR}"}
fi

# Explicit persistent services only. Exclude the `bootstrap` and `minio-init`
# one-shot services from Compose --wait's service health contract.
log "starting application services after successful installation"
compose_mutation_silently "application services did not become healthy after installation" up -d --wait --wait-timeout 120 --no-recreate mysql redis minio php-app php-worker php-scheduler nginx

log "verifying the deployment"
health="$(curl -fsS "http://127.0.0.1:${HTTP_PORT:-5174}/v1/health" || true)"
if ! grep -q '"status":"ok"' <<<"${health}"; then
    die "health check did not report ok: ${health}"
fi

if [[ "${DEMO}" -eq 1 ]]; then
    login_code="$(curl -s -o /dev/null -w '%{http_code}' -X POST \
        "http://127.0.0.1:${HTTP_PORT:-5174}/v1/auth/login" \
        -H 'Content-Type: application/json' -H 'Accept: application/json' \
        -d "{\"username\":\"demo.admin\",\"password\":\"${DEMO_SEED_PASSWORD}\"}")"
    if [[ "${login_code}" != 202 && "${login_code}" != 200 ]]; then
        die "demo.admin login failed with HTTP ${login_code}"
    fi
fi

pass "stack is up: http://localhost:${HTTP_PORT:-5174}/v1/health (status ok)"
log "deployment complete: TLS termination and secret management are environment responsibilities"
