#!/usr/bin/env bash
#
# Shell-level deployment gate tests. These never start Docker or touch a real
# database: PATH is replaced with fake docker/curl executables and the fake
# Docker records the command sequence for assertions.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
DOCKER_UP="${REPO_ROOT}/deploy/scripts/docker_up.sh"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

FAKE_BIN="${TMP_DIR}/bin"
DOCKER_LOG="${TMP_DIR}/docker.log"
mkdir -p "${FAKE_BIN}"
: >"${DOCKER_LOG}"

cat >"${FAKE_BIN}/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf 'docker %s\n' "$*" >>"${FAKE_DOCKER_LOG}"

[[ "${1:-}" == "compose" ]] || exit 0
shift
if [[ "${1:-}" == "-f" ]]; then
    shift 2
fi
subcommand="${1:-}"
shift || true

case "${subcommand}" in
    config|build|up)
        exit 0
        ;;
    ps)
        printf 'mysql healthy\nphp-app healthy\n'
        exit 0
        ;;
    exec)
        while [[ "${1:-}" == -* ]]; do
            option="${1:-}"
            shift || true
            if [[ "${option}" == "-e" ]]; then
                shift || true
            fi
        done
        service="${1:-}"
        shift || true
        if [[ "${service}" == "mysql" ]]; then
            case "${FAKE_DB_STATE:-fresh}" in
                fresh) printf '0\t0\tfactoryhr\n' ;;
                existing) printf '7\t1\tfactoryhr\n' ;;
                partial) printf '1\t0\tfactoryhr\n' ;;
                unknown-db) printf '0\t0\tsome_other_database\n' ;;
                empty) printf '\n' ;;
                error) printf 'simulated information_schema failure\n' >&2; exit 1 ;;
                *) printf 'unexpected fake DB state\n' >&2; exit 2 ;;
            esac
        fi
        exit 0
        ;;
    *)
        exit 0
        ;;
esac
FAKE_DOCKER

cat >"${FAKE_BIN}/curl" <<'FAKE_CURL'
#!/usr/bin/env bash
set -euo pipefail
printf 'curl %s\n' "$*" >>"${FAKE_DOCKER_LOG}"
case "$*" in
    *"/v1/auth/login"*) printf '202' ;;
    *) printf '{"status":"ok"}' ;;
esac
FAKE_CURL

chmod +x "${FAKE_BIN}/docker" "${FAKE_BIN}/curl"

run_script() {
    local state="$1"
    shift
    : >"${DOCKER_LOG}"
    PATH="${FAKE_BIN}:${PATH}" \
        FAKE_DOCKER_LOG="${DOCKER_LOG}" \
        FAKE_DB_STATE="${state}" \
        ADMIN_PASSWORD='Synthetic-Admin-9!' \
        COMPANY_CODE='SYNTHETIC-CO' \
        COMPANY_NAME='Synthetic Company' \
        ADMIN_USERNAME='synthetic.admin' \
        ADMIN_EMAIL='synthetic.admin@example.test' \
        ANNUAL_DAYS='15.00' \
        LEGAL_BASIS='Synthetic policy fixture' \
        DEMO_SEED_PASSWORD='Synthetic-Demo-9!' \
        bash "${DOCKER_UP}" "$@"
}

assert_log_contains() {
    local needle="$1"
    grep -Fq -- "${needle}" "${DOCKER_LOG}" || {
        printf 'Expected log to contain: %s\nActual log:\n' "${needle}" >&2
        cat "${DOCKER_LOG}" >&2
        exit 1
    }
}

assert_log_not_contains() {
    local needle="$1"
    if grep -Fq -- "${needle}" "${DOCKER_LOG}"; then
        printf 'Expected log not to contain: %s\nActual log:\n' "${needle}" >&2
        cat "${DOCKER_LOG}" >&2
        exit 1
    fi
}

assert_order() {
    local first="$1"
    local second="$2"
    local first_line second_line
    first_line="$(grep -Fn -- "${first}" "${DOCKER_LOG}" | head -1 | cut -d: -f1)"
    second_line="$(grep -Fn -- "${second}" "${DOCKER_LOG}" | head -1 | cut -d: -f1)"
    [[ -n "${first_line}" && -n "${second_line}" && "${first_line}" -lt "${second_line}" ]] || {
        printf 'Expected order: %s before %s\nActual log:\n' "${first}" "${second}" >&2
        cat "${DOCKER_LOG}" >&2
        exit 1
    }
}

# Empty database: preflight must run before the first schema mutation and
# install, then the normal fresh-install path must still work.
run_script fresh >/dev/null
assert_log_contains 'exec -T -e MYSQL_PWD'
assert_log_contains 'php backend/artisan migrate --force'
assert_log_contains 'php backend/artisan hrms:install'
assert_order 'exec -T -e MYSQL_PWD' 'php backend/artisan migrate --force'
assert_log_not_contains 'DROP DATABASE'

# Existing, partially migrated, unknown and unreadable databases all reject
# before migrations/install. The fake Docker still answers health checks.
for state in existing partial unknown-db empty error; do
    if run_script "${state}" >/dev/null 2>"${TMP_DIR}/${state}.err"; then
        printf 'Expected %s preflight to fail closed.\n' "${state}" >&2
        exit 1
    fi
    assert_log_contains 'exec -T -e MYSQL_PWD'
    assert_log_not_contains 'php backend/artisan migrate'
    assert_log_not_contains 'php backend/artisan hrms:install'
    assert_log_not_contains 'DROP DATABASE'
done

# Demo mode shares the same first-install gate and still installs exactly once
# after the empty-database proof.
run_script fresh --demo >/dev/null
assert_log_contains 'php backend/artisan hrms:install'
assert_log_contains 'php backend/artisan iam:seed-demo'
assert_order 'exec -T -e MYSQL_PWD' 'php backend/artisan hrms:install'
assert_log_not_contains 'DROP DATABASE'

printf 'PASS: docker_up database guard scenarios\n'
