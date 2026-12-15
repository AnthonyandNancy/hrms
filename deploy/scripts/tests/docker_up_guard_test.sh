#!/usr/bin/env bash
# Fake-Docker contract tests. No daemon, database or reference project is used.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
DOCKER_UP="${REPO_ROOT}/deploy/scripts/docker_up.sh"
TMP_DIR="$(mktemp -d)"
[[ "${TMP_DIR}" == /* && -d "${TMP_DIR}" ]] || exit 1
TMP_DIR="$(cd "${TMP_DIR}" && pwd)"
trap 'if [[ "${PRESERVE_FAKE_TEST_TMP:-0}" == 1 ]]; then printf "PRESERVED_TEST_TMP=%s\\n" "${TMP_DIR}" >&2; else rm -rf -- "${TMP_DIR}"; fi' EXIT
FAKE_BIN="${TMP_DIR}/bin"
DOCKER_LOG="${TMP_DIR}/docker.log"
ENV_LOG="${TMP_DIR}/environment.log"
mkdir -p "${FAKE_BIN}" "${TMP_DIR}/locks"

cat >"${FAKE_BIN}/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf 'docker %s\n' "$*" >>"${FAKE_DOCKER_LOG}"
printf '%s|%s|%s|%s|%s|%s|%s\n' "${DB_CONNECTION:-}" "${DB_HOST:-}" "${DB_PORT:-}" "${DB_DATABASE:-}" "${DB_URL:-}" "${DB_SOCKET:-}" "${APP_CONFIG_CACHE:-}" >>"${FAKE_ENV_LOG}"
[[ "$1" == compose ]] || exit 97
shift
[[ "$1" != -f ]] || shift 2
subcommand="$1"; shift
signal_owner() {
    local pidfile
    for pidfile in "${XDG_RUNTIME_DIR}"/*.lockdir/pid; do
        [[ -f "$pidfile" ]] || continue
        kill -s "${FAKE_SIGNAL}" "$(cat "$pidfile")"
    done
}
case "$subcommand" in
    config)
        if [[ -n "${FAKE_COMPOSE_FAILURE:-}" && "${FAKE_COMPOSE_FAILURE}" == "${1:-}" ]]; then echo 'secret-compose-failure' >&2; exit 1; fi
        [[ "${1:-}" != --quiet ]] || exit 0
        if [[ "${FAKE_OMIT_DB_DATABASE:-0}" != 1 ]]; then printf 'DB_DATABASE=%s\n' "${FAKE_COMPOSE_DB_DATABASE}"; fi
        printf 'APP_ENV=%s\nMYSQL_ROOT_PASSWORD=secret-compose-root\nOTHER_SECRET=secret-compose-unrelated\n' "${APP_ENV}"
        echo 'secret-compose-stderr' >&2 ;;
    build) echo 'secret-build-output'; echo 'secret-build-stderr' >&2 ;;
    ps)
        [[ -z "${FAKE_SIGNAL:-}" || "${FAKE_SIGNAL_AT:-}" != ps ]] || signal_owner
        [[ -z "${FAKE_PREEXISTING_WORKLOAD:-}" ]] || printf '%s\n' "${FAKE_PREEXISTING_WORKLOAD}"
        ;;
    up)
        echo 'secret-up-output'; echo 'secret-up-stderr' >&2
        case "$*" in
            *php-app*) [[ "${FAKE_FAIL_STAGE:-}" != full-up ]] || { echo 'secret-full-up-error' >&2; exit 1; } ;;
            *redis*) [[ "${FAKE_FAIL_STAGE:-}" != dependencies ]] || exit 1 ;;
            *) [[ "${FAKE_FAIL_STAGE:-}" != mysql ]] || exit 1 ;;
        esac ;;
    exec)
        [[ "$1" == -T && "$2" == mysql ]] || exit 96
        shift 2
        # Execute the real helper's shell command with a container-owned password.
        # Fake mysql below checks MYSQL_PWD; caller/shell password must not win.
        MYSQL_ROOT_PASSWORD='secret-container-root' "$@" ;;
    run)
        env_args=''
        while [[ "${1:-}" == -* ]]; do
            option="$1"; shift
            case "$option" in -e) env_args+=" $1"; shift ;; esac
        done
        service="$1"; shift
        [[ "$service" == bootstrap || "$service" == minio-init ]] || exit 95
        if [[ "$service" == minio-init || "$*" == *'artisan migrate'* || "$*" == *'artisan hrms:install'* || "$*" == *'artisan '*':seed-demo'* ]]; then
            echo 'secret-mutator-success-stdout'
            echo 'secret-mutator-success-stderr' >&2
        fi
        if [[ "$service" == minio-init && "${FAKE_FAIL_STAGE:-}" == minio-init ]]; then echo 'secret-minio-init-exception' >&2; exit 1; fi
        if [[ "$*" == *'artisan hrms:install'* && "${FAKE_FAIL_STAGE:-}" == install ]]; then echo 'secret-install-exception' >&2; exit 1; fi
        if [[ "$*" == *'artisan iam:seed-demo'* && "${FAKE_FAIL_STAGE:-}" == seed ]]; then echo 'secret-seed-exception' >&2; exit 1; fi
        if [[ "$*" == *'artisan migrate'* && "${FAKE_FAIL_STAGE:-}" == migrate ]]; then echo 'secret-migrate-exception' >&2; exit 1; fi
        case "$*" in
            *laravel_database_probe.php*)
                printf 'probe-env:%s\n' "$env_args" >>"${FAKE_DOCKER_LOG}"
                case "${FAKE_PROBE_STATE}" in
                    fresh) printf 'mysql\tmysql\t3306\tfactoryhr\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
                    failure) echo 'secret-probe-exception' >&2; exit 1 ;;
                    malformed) echo 'secret-malformed-probe-output' ;;
                    extra) printf 'mysql\tmysql\t3306\tfactoryhr\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\textra\n' ;;
                    driver) printf 'pgsql\tmysql\t3306\tfactoryhr\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
                    host) printf 'mysql\tother\t3306\tfactoryhr\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
                    port) printf 'mysql\tmysql\t3307\tfactoryhr\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
                    configured-schema) printf 'mysql\tmysql\t3306\tother\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
                    actual-schema) printf 'mysql\tmysql\t3306\tfactoryhr\tother\t123e4567-e89b-12d3-a456-426614174000\n' ;;
                    uuid) printf 'mysql\tmysql\t3306\tfactoryhr\tfactoryhr\t123e4567-e89b-12d3-a456-426614174001\n' ;;
                    *) exit 94 ;;
                esac ;;
            *'artisan migrate'*)
                if [[ -n "${FAKE_BLOCK_FILE:-}" ]]; then
                    touch "${FAKE_BLOCK_FILE}.ready"
                    while [[ ! -f "${FAKE_BLOCK_FILE}.release" ]]; do sleep 0.1; done
                fi
                if [[ -n "${FAKE_SIGNAL:-}" && "${FAKE_SIGNAL_AT:-}" == migrate ]]; then
                    # Model a disconnected client with a still-running daemon-side job.
                    (sleep 1; touch "${FAKE_REMOTE_MARKER}") >/dev/null 2>&1 &
                    signal_owner
                    exit 143
                fi
                [[ "${FAKE_FAIL_STAGE:-}" != migrate ]] || { echo 'secret-migrate-exception' >&2; exit 1; } ;;
            *'artisan hrms:install'*) [[ "${FAKE_FAIL_STAGE:-}" != install ]] || { echo 'secret-install-exception' >&2; exit 1; } ;;
            *'artisan '*':seed-demo'*) [[ "${FAKE_FAIL_STAGE:-}" != seed ]] || { echo 'secret-seed-exception' >&2; exit 1; } ;;
        esac ;;
    *) exit 93 ;;
esac
FAKE_DOCKER
cat >"${FAKE_BIN}/mysql" <<'FAKE_MYSQL'
#!/usr/bin/env bash
set -euo pipefail
[[ "${MYSQL_PWD:-}" == secret-container-root ]] || { echo 'secret-wrong-root-password' >&2; exit 92; }
printf 'root-container-credential-ok\n' >>"${FAKE_DOCKER_LOG}"
case "${FAKE_DB_STATE}" in
    fresh) printf '0\t0\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
    existing) printf '7\t1\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
    partial) printf '1\t0\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
    schema) printf '0\t0\tother\t123e4567-e89b-12d3-a456-426614174000\n' ;;
    uuid) printf '0\t0\tfactoryhr\tbad-uuid\n' ;;
    extra) printf '0\t0\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\textra\n' ;;
    overflow) printf '18446744073709551616\t0\tfactoryhr\t123e4567-e89b-12d3-a456-426614174000\n' ;;
    empty) printf '\n' ;;
    error) echo 'secret-root-driver-exception' >&2; exit 1 ;;
    timeout)
        printf '%s\n' "$$" >"${FAKE_TIMEOUT_PID_FILE}"
        if [[ "${FAKE_SIGNAL_AT:-}" == root-gate ]]; then
            for pidfile in "${XDG_RUNTIME_DIR}"/*.lockdir/pid; do
                [[ -f "$pidfile" ]] || continue
                kill -s "${FAKE_SIGNAL}" "$(cat "$pidfile")"
            done
        fi
        exec sleep 3
        ;;
    *) exit 91 ;;
esac
FAKE_MYSQL
cat >"${FAKE_BIN}/curl" <<'FAKE_CURL'
#!/usr/bin/env bash
printf 'curl %s\n' "$*" >>"${FAKE_DOCKER_LOG}"
case "$*" in *'/v1/auth/login'*) printf '202' ;; *) printf '{"status":"ok"}' ;; esac
FAKE_CURL
chmod +x "${FAKE_BIN}/docker" "${FAKE_BIN}/mysql" "${FAKE_BIN}/curl"

run_script() {
    local state="$1"
    shift
    PATH="${FAKE_BIN}:${PATH}" FAKE_DOCKER_LOG="${DOCKER_LOG}" FAKE_ENV_LOG="${ENV_LOG}" \
        XDG_RUNTIME_DIR="${TMP_DIR}/locks" TMPDIR="${TMP_DIR}" FAKE_DB_STATE="${state}" \
        DB_DATABASE="${TEST_DATABASE-factoryhr}" APP_ENV="${TEST_APP_ENV-local}" \
        FAKE_COMPOSE_DB_DATABASE="${TEST_COMPOSE_DATABASE-factoryhr}" \
        APP_CONFIG_CACHE="${TEST_CONFIG_CACHE-}" DB_URL="${TEST_DB_URL-}" DB_SOCKET="${TEST_DB_SOCKET-}" \
        DB_CONNECTION=pgsql DB_HOST=wrong-host DB_PORT=9999 MYSQL_ROOT_PASSWORD='secret-caller-root' FAKE_OMIT_DB_DATABASE="${TEST_OMIT_DB_DATABASE-0}" \
        ADMIN_PASSWORD="${TEST_PASSWORD-Synthetic-Admin-9!}" COMPANY_CODE=SYNTHETIC-CO COMPANY_NAME='Synthetic Company' \
        ADMIN_USERNAME=synthetic.admin ADMIN_EMAIL=synthetic.admin@example.test ANNUAL_DAYS=15.00 LEGAL_BASIS='Synthetic fixture' \
        DEMO_SEED_PASSWORD='Synthetic-Demo-9!' FAKE_PROBE_STATE="${TEST_PROBE-fresh}" FAKE_FAIL_STAGE="${TEST_FAIL_STAGE-}" \
        FAKE_PREEXISTING_WORKLOAD="${TEST_WORKLOAD-}" DATABASE_PREFLIGHT_TIMEOUT_SECONDS=1 \
        FAKE_COMPOSE_FAILURE="${TEST_COMPOSE_FAILURE-}" FAKE_SIGNAL="${TEST_SIGNAL-}" FAKE_SIGNAL_AT="${TEST_SIGNAL_AT-}" \
        FAKE_REMOTE_MARKER="${TMP_DIR}/remote-finished" FAKE_BLOCK_FILE="${TEST_BLOCK_FILE-}" \
        FAKE_TIMEOUT_PID_FILE="${TMP_DIR}/timeout-child.pid" \
        bash "${DOCKER_UP}" "$@"
}
reset_log() { : >"${DOCKER_LOG}"; : >"${ENV_LOG}"; }
fail_test() { echo "FAIL: $*" >&2; cat "${TMP_DIR}/stdout" "${TMP_DIR}/stderr" "${DOCKER_LOG}" >&2; exit 1; }
contains() { grep -Fq -- "$1" "${DOCKER_LOG}" || fail_test "missing stage $1"; }
absent() { ! grep -Fq -- "$1" "${DOCKER_LOG}" || fail_test "unexpected stage $1"; }
diagnostic() { grep -Fq -- "$1" "${TMP_DIR}/stderr" || fail_test "missing diagnostic $1"; }
sanitized() { ! grep -Eiq 'secret-|OTHER_SECRET|MYSQL_ROOT_PASSWORD=' "${TMP_DIR}/stdout" "${TMP_DIR}/stderr" || fail_test 'unsanitized output'; }
reject() {
    local captures_before capture
    captures_before="$(find "${TMP_DIR}" -maxdepth 1 -type f -name 'tmp.*' -print | sort)"
    reset_log
    STATUS=0
    run_script "$@" >"${TMP_DIR}/stdout" 2>"${TMP_DIR}/stderr" || STATUS=$?
    [[ "$STATUS" -ne 0 ]] || fail_test 'expected nonzero exit'
    sanitized
    while IFS= read -r capture; do
        [[ -n "${capture}" ]] || continue
        grep -Fxq -- "${capture}" <<<"${captures_before}" || fail_test 'private output capture survived terminal path'
    done < <(find "${TMP_DIR}" -maxdepth 1 -type f -name 'tmp.*' -print | sort)
}
no_writes() { absent 'artisan migrate'; absent 'artisan hrms:install'; absent 'DROP DATABASE'; absent 'php-app php-worker'; absent 'redis minio'; absent 'minio-init'; }
only_config() { ! grep '^docker ' "${DOCKER_LOG}" | grep -v ' config ' || fail_test 'non-config Docker call'; }
no_docker() { [[ ! -s "${DOCKER_LOG}" ]] || fail_test 'unexpected Docker call'; }
order() {
    local first second
    first="$(grep -Fn -- "$1" "${DOCKER_LOG}" | head -1 | cut -d: -f1)"
    second="$(grep -Fn -- "$2" "${DOCKER_LOG}" | head -1 | cut -d: -f1)"
    [[ -n "$first" && -n "$second" && "$first" -lt "$second" ]] || fail_test "wrong order $1 / $2"
}
reject_timeout_signal() {
    local signal="$1" signal_code="$2" pid owner_pid
    reset_log
    STATUS=0
    TEST_SIGNAL="$signal" TEST_SIGNAL_AT=root-gate run_script timeout >"${TMP_DIR}/stdout" 2>"${TMP_DIR}/stderr" || STATUS=$?
    [[ "${STATUS}" -eq "${signal_code}" ]] || fail_test "root-gate ${signal} exit was ${STATUS}"
    diagnostic 'cancelled by'
    [[ -f "${TMP_DIR}/timeout-child.pid" ]] || fail_test 'root-gate signal missed fake query process'
    pid="$(cat "${TMP_DIR}/timeout-child.pid")"
    if kill -0 "${pid}" 2>/dev/null; then fail_test "root-gate ${signal} left query child alive"; fi
    [[ -n "$(find "${TMP_DIR}/locks" -name pid -print)" ]] || fail_test "root-gate ${signal} released deployment lock"
    [[ -z "$(find "${TMP_DIR}" -maxdepth 1 -name 'tmp.*' -type f -print)" ]] || fail_test "root-gate ${signal} left private result file"
    owner_pid="$(cat "$(find "${TMP_DIR}/locks" -name pid -print -quit)")"
    kill -0 "${owner_pid}" 2>/dev/null && fail_test "root-gate ${signal} left fake deployment process alive"
    reconcile_test_lock
}
reconcile_test_lock() {
    # Test-only fixtures, never a deployment lock. Verify exact temp root first.
    [[ "${TMP_DIR}" == /* && -d "${TMP_DIR}/locks" ]] || exit 1
    local pidfile owner
    for pidfile in "${TMP_DIR}/locks"/*.lockdir/pid; do
        [[ -f "${pidfile}" ]] || continue
        owner="$(cat "${pidfile}")"
        # This private harness has already ended the exact fake docker_up child.
        # The test suite never reconciles a lock outside TMP_DIR.
        kill -0 "${owner}" 2>/dev/null && fail_test "fake deployment owner ${owner} still runs; cannot reconcile test lock"
        rm -f -- "${pidfile}"
        rmdir "${pidfile%/pid}" 2>/dev/null || fail_test 'could not reconcile private fake lock directory'
    done
}

reject fresh --reset; diagnostic '--reset is disabled'; no_docker
reject fresh --typo; diagnostic 'unknown argument'; no_docker
TEST_COMPOSE_DATABASE=other_schema reject fresh
contains 'config --environment'; diagnostic 'DB_DATABASE differs between shell and Compose environment'; only_config
TEST_OMIT_DB_DATABASE=1 reject fresh; diagnostic 'DB_DATABASE differs between shell and Compose environment'; only_config
TEST_APP_ENV=production reject fresh --demo; diagnostic '--demo is local-only'; only_config
for setting in password config-cache url socket database; do
    case "$setting" in
        password) TEST_PASSWORD=short reject fresh; diagnostic 'ADMIN_PASSWORD must be at least' ;;
        config-cache) TEST_CONFIG_CACHE=/host/cache.php reject fresh; diagnostic 'absolute APP_CONFIG_CACHE' ;;
        url) TEST_DB_URL='mysql://secret-url/other' reject fresh; diagnostic 'DB_URL and DB_SOCKET' ;;
        socket) TEST_DB_SOCKET=/tmp/socket reject fresh; diagnostic 'DB_URL and DB_SOCKET' ;;
        database) TEST_DATABASE='bad-name' reject fresh; diagnostic 'database name must be' ;;
    esac
    no_docker
done
for state in existing partial schema uuid overflow empty error timeout; do
    reject "$state"; contains 'exec -T mysql'; contains 'root-container-credential-ok'; no_writes; absent 'laravel_database_probe.php'
    case "$state" in
        existing|partial|overflow) diagnostic 'database is existing or partially initialised' ;;
        schema|uuid) diagnostic 'incomplete or mismatched identity' ;;
        empty) diagnostic 'unknown result' ;;
        error) diagnostic 'could not read target identity' ;;
        timeout)
            diagnostic 'preflight timed out after 1s'
            [[ -f "${TMP_DIR}/timeout-child.pid" ]] || fail_test 'timeout child was not started'
            timeout_pid="$(cat "${TMP_DIR}/timeout-child.pid")"
            if kill -0 "${timeout_pid}" 2>/dev/null; then
                sleep 0.1
                kill -0 "${timeout_pid}" 2>/dev/null && fail_test 'database timeout left client child running'
            fi
            ;;
    esac
done
for state in failure malformed driver host port configured-schema actual-schema uuid; do
    TEST_PROBE="$state" reject fresh; contains 'laravel_database_probe.php'; no_writes
    case "$state" in failure) diagnostic 'Laravel database probe failed' ;; *) diagnostic 'Laravel write target did not match' ;; esac
done
for service in php-app php-worker php-scheduler nginx bootstrap; do
    TEST_WORKLOAD="$service" reject fresh; contains 'ps --all'; diagnostic "existing ${service} container found"; absent ' build'; no_writes
done

for mode in ordinary demo; do
    reset_log
    if [[ "$mode" == demo ]]; then run_script fresh --demo; else run_script fresh; fi >"${TMP_DIR}/stdout" 2>"${TMP_DIR}/stderr"
    sanitized
    contains 'up -d --wait --wait-timeout 120 --no-deps --no-recreate mysql'
    contains 'root-container-credential-ok'
    contains 'run --rm --no-deps -T minio-init'
    contains 'bootstrap php backend/artisan migrate --force'
    contains 'bootstrap php backend/artisan hrms:install'
    order 'root-container-credential-ok' 'laravel_database_probe.php'
    order 'laravel_database_probe.php' 'redis minio'
    order 'minio-init' 'artisan migrate'
    order 'artisan migrate' 'artisan hrms:install'
    order 'artisan hrms:install' 'php-app php-worker php-scheduler nginx'
    absent 'DROP DATABASE'
    if [[ "$mode" == demo ]]; then
        contains 'artisan hrms:install'
        contains '--approved-by=1'
        contains '--payroll-year=2026'
        for seed in iam people talent; do contains "artisan ${seed}:seed-demo"; order "artisan ${seed}:seed-demo" 'php-app php-worker'; done
        contains 'artisan time:seed-demo'
        contains 'artisan people:seed-demo-approvers'
        order 'artisan talent:seed-demo' 'artisan time:seed-demo'
        order 'artisan time:seed-demo' 'artisan people:seed-demo-approvers'
        order 'artisan people:seed-demo-approvers' 'php-app php-worker'
        contains '/v1/auth/login'
    else absent ':seed-demo'; absent '--approved-by='; absent '--payroll-year='; absent '/v1/auth/login'; fi
    [[ -z "$(find "${TMP_DIR}/locks" -name '*.lockdir' -print)" ]] || fail_test 'successful invocation retained lock'
done

# Regression tests added after the false-green harness was repaired.
for stage in minio-init migrate install seed full-up; do
    if [[ "$stage" == seed ]]; then TEST_FAIL_STAGE="$stage" reject fresh --demo; else TEST_FAIL_STAGE="$stage" reject fresh; fi
    case "$stage" in
        minio-init) contains 'run --rm --no-deps -T minio-init'; diagnostic 'MinIO bucket initialization failed'; absent 'artisan migrate' ;;
        migrate) contains 'artisan migrate'; diagnostic 'migrations failed'; absent 'artisan hrms:install' ;;
        install) contains 'artisan hrms:install'; diagnostic 'hrms:install failed' ;;
        seed) contains 'artisan iam:seed-demo'; diagnostic 'iam:seed-demo failed' ;;
        full-up) contains 'php-app php-worker'; diagnostic 'application services did not become healthy' ;;
    esac
    [[ "$stage" == full-up ]] || absent 'php-app php-worker'
    absent 'curl '
    reconcile_test_lock
done
TEST_COMPOSE_FAILURE=--quiet reject fresh; diagnostic 'compose configuration is invalid'; only_config
TEST_COMPOSE_FAILURE=--environment reject fresh; diagnostic 'could not be resolved safely'; only_config
reject extra; diagnostic 'incomplete or mismatched identity'; no_writes
TEST_PROBE=extra reject fresh; diagnostic 'Laravel write target did not match the pinned MySQL schema and server'; no_writes
TEST_PROBE=fresh
reset_log; run_script fresh >"${TMP_DIR}/stdout" 2>"${TMP_DIR}/stderr"
contains 'probe-env: DB_CONNECTION=mysql DB_HOST=mysql DB_PORT=3306 DB_DATABASE=factoryhr DB_URL= DB_SOCKET= APP_CONFIG_CACHE=/tmp/factoryhr-config-cache-disabled.php'

# Concurrent second process must reach the lock rejection, not an earlier error.
reset_log
TEST_BLOCK_FILE="${TMP_DIR}/block" run_script fresh >"${TMP_DIR}/first.out" 2>"${TMP_DIR}/first.err" &
first_pid=$!
for ((i=0; i<200; i++)); do [[ ! -f "${TMP_DIR}/block.ready" ]] || break; sleep 0.1; done
[[ -f "${TMP_DIR}/block.ready" ]] || fail_test 'first invocation did not reach blocked migrate'
reject fresh; diagnostic 'refusing concurrent first-install'; only_config
[[ -n "$(find "${TMP_DIR}/locks" -name pid -print)" ]] || fail_test 'contender released owner lock'
touch "${TMP_DIR}/block.release"
for ((i=0; i<200; i++)); do ! kill -0 "$first_pid" 2>/dev/null && break; sleep 0.1; done
kill -0 "$first_pid" 2>/dev/null && fail_test 'first invocation did not finish after migration release'
wait "$first_pid" || fail_test 'first invocation failed'
[[ -z "$(find "${TMP_DIR}/locks" -name '*.lockdir' -print)" ]] || fail_test 'normal exit did not release lock'

# Signals are terminal; cancellation keeps a reconciliation lock even if a
# Compose client disconnects while a remote mutator may still be running.
for signal in INT TERM; do
    for stage in ps migrate; do
        TEST_SIGNAL="$signal" TEST_SIGNAL_AT="$stage" reject fresh
        [[ "$STATUS" -eq 130 && "$signal" == INT || "$STATUS" -eq 143 && "$signal" == TERM ]] || fail_test "wrong signal exit $STATUS"
        diagnostic 'cancelled'; [[ "$stage" != ps ]] || absent ' build'
        [[ "$stage" != migrate ]] || { contains 'artisan migrate'; absent 'artisan hrms:install'; }
        [[ -n "$(find "${TMP_DIR}/locks" -name pid -print)" ]] || fail_test 'cancelled invocation released lock'
        owner_pid="$(cat "$(find "${TMP_DIR}/locks" -name pid -print -quit)")"
        reject fresh; diagnostic 'refusing concurrent first-install'; only_config
        kill -0 "${owner_pid}" 2>/dev/null && fail_test 'cancelled fake deployment process remained alive'
        reconcile_test_lock
    done
    reject_timeout_signal "$signal" "$([[ "$signal" == INT ]] && echo 130 || echo 143)"
done
printf 'PASS: docker_up first-install guard scenarios (arguments, stages, secrets, parity, concurrency, signals)\n'
