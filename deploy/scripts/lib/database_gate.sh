#!/usr/bin/env bash
# Read-only deployment database preflight. Source after lib/common.sh.
#
# The regular docker_up.sh path may run schema migrations and the installer
# only when this gate proves the target database is completely empty. Existing,
# partial, unreadable or identity-mismatched databases must fail closed before
# any migration or installer command is started.

readonly DATABASE_GATE_SQL="SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()),
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'migrations'),
    DATABASE();"

database_gate_validate_name() {
    local database_name="${1:-}"

    if [[ ! "${database_name}" =~ ^[A-Za-z0-9_]+$ ]]; then
        fail 'database name must be a non-empty identifier using only letters, digits and underscores'
        return 2
    fi

    case "${database_name}" in
        mysql|information_schema|performance_schema|sys)
            fail "refusing to deploy into MySQL system database: ${database_name}"
            return 2
            ;;
    esac
}

# Usage: database_gate_preflight <expected-database-name>
# Success: DATABASE_GATE_RESULT=FRESH_EMPTY and return 0.
# Existing/partial: return 2. Unknown/unreadable/timeout: return 3.
database_gate_preflight() {
    local expected_database="${1:-}"
    local timeout_seconds="${DATABASE_PREFLIGHT_TIMEOUT_SECONDS:-30}"
    local output_file pid waited=0 output table_count migration_count actual_database

    DATABASE_GATE_RESULT='UNKNOWN'

    if ! database_gate_validate_name "${expected_database}"; then
        return 3
    fi

    if [[ ! "${timeout_seconds}" =~ ^[1-9][0-9]*$ ]]; then
        fail 'DATABASE_PREFLIGHT_TIMEOUT_SECONDS must be a positive integer'
        return 3
    fi

    log "database preflight: checking whether ${expected_database} is a fresh empty database"
    output_file="$(mktemp)"

    (
        compose exec -T \
            -e MYSQL_PWD="${MYSQL_ROOT_PASSWORD:-change-me-root}" \
            mysql mysql -uroot --batch --skip-column-names --database="${expected_database}" -e "${DATABASE_GATE_SQL}"
    ) >"${output_file}" 2>&1 &
    pid=$!

    while kill -0 "${pid}" 2>/dev/null; do
        if ((waited >= timeout_seconds)); then
            kill "${pid}" 2>/dev/null || true
            wait "${pid}" 2>/dev/null || true
            output="$(cat "${output_file}" 2>/dev/null || true)"
            rm -f "${output_file}"
            fail "database preflight timed out after ${timeout_seconds}s; refusing automatic migration/install${output:+: ${output}}"
            return 3
        fi
        sleep 1
        waited=$((waited + 1))
    done

    if ! wait "${pid}"; then
        output="$(cat "${output_file}" 2>/dev/null || true)"
        rm -f "${output_file}"
        fail "database preflight could not read the target schema; refusing automatic migration/install${output:+: ${output}}"
        return 3
    fi

    output="$(cat "${output_file}")"
    rm -f "${output_file}"

    if [[ -z "${output}" || "${output}" == *$'\n'* ]]; then
        fail 'database preflight returned an unknown result; refusing automatic migration/install'
        return 3
    fi

    IFS=$'\t' read -r table_count migration_count actual_database <<<"${output}"

    if [[ ! "${table_count}" =~ ^[0-9]+$ || ! "${migration_count}" =~ ^[0-9]+$ || -z "${actual_database}" ]]; then
        fail 'database preflight returned an unparseable result; refusing automatic migration/install'
        return 3
    fi

    if [[ "${actual_database}" != "${expected_database}" ]]; then
        fail "database identity mismatch: expected ${expected_database}, connected to ${actual_database}"
        return 3
    fi

    if ((table_count > 0 || migration_count > 0)); then
        fail "database is existing or partially initialised (tables=${table_count}, migrations_table=${migration_count}); automatic migrate/install is disabled"
        return 2
    fi

    DATABASE_GATE_RESULT='FRESH_EMPTY'
    pass "database preflight: ${expected_database} is a fresh empty database"
    return 0
}
