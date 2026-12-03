#!/usr/bin/env bash
# Read-only deployment database preflight. Source after lib/common.sh.
#
# The fresh-install path may migrate/install only after the MySQL root client
# proves the target schema empty. docker_up.sh then compares this identity to
# Laravel's effective write-PDO identity using the same one-off app image.

readonly DATABASE_GATE_SQL="SELECT
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()),
    (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'migrations'),
    DATABASE(),
    @@server_uuid;"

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
    local output_file pid waited=0 output table_count migration_count actual_database server_uuid timeout_bin

    DATABASE_GATE_RESULT='UNKNOWN'
    DATABASE_GATE_SERVER_UUID=''

    if ! database_gate_validate_name "${expected_database}"; then
        return 3
    fi

    if [[ ! "${timeout_seconds}" =~ ^[1-9][0-9]*$ ]]; then
        fail 'DATABASE_PREFLIGHT_TIMEOUT_SECONDS must be a positive integer'
        return 3
    fi

    log "database preflight: checking whether ${expected_database} is a fresh empty database"
    if ! output_file="$(umask 077; mktemp)"; then
        fail 'database preflight could not create a private result file; refusing automatic migration/install'
        return 3
    fi
    chmod 600 -- "${output_file}" || {
        if rm -f -- "${output_file}"; then
            [[ "${ACTIVE_CAPTURE:-}" != "${output_file}" ]] || ACTIVE_CAPTURE=''
        fi
        fail 'database preflight could not secure its result file; refusing automatic migration/install'
        return 3
    }
    # When called by docker_up.sh, share its EXIT cleanup path so a deferred
    # signal trap cannot strand this private identity result file.
    if [[ -n "${ACTIVE_CAPTURE+x}" ]]; then
        ACTIVE_CAPTURE="${output_file}"
        LOCK_RETAIN=1
    fi
    timeout_bin="$(command -v timeout || true)"
    if [[ -z "${timeout_bin}" ]]; then
        if rm -f -- "${output_file}"; then
            [[ "${ACTIVE_CAPTURE:-}" != "${output_file}" ]] || ACTIVE_CAPTURE=''
        fi
        if [[ -n "${ACTIVE_CAPTURE+x}" ]]; then LOCK_RETAIN=0; fi
        fail 'bounded database preflight requires the timeout utility; refusing automatic migration/install'
        return 3
    fi
    export -f compose
    export COMPOSE_FILE PROJECT
    if "${timeout_bin}" --signal=TERM --kill-after=2 "${timeout_seconds}s" \
        bash -c 'compose exec -T mysql sh -c "$1" sh "$2" "$3"' _ \
            'MYSQL_PWD="${MYSQL_ROOT_PASSWORD:?}" exec mysql -uroot --batch --skip-column-names --database="$1" -e "$2"' \
            "${expected_database}" "${DATABASE_GATE_SQL}" >"${output_file}" 2>/dev/null; then
        :
    else
        local command_status=$?
        if rm -f -- "${output_file}"; then
            [[ "${ACTIVE_CAPTURE:-}" != "${output_file}" ]] || ACTIVE_CAPTURE=''
            output_file=''
        fi
        if [[ -n "${ACTIVE_CAPTURE+x}" ]]; then LOCK_RETAIN=0; fi
        if [[ "${command_status}" == 124 || "${command_status}" == 137 ]]; then
            fail "database preflight timed out after ${timeout_seconds}s; refusing automatic migration/install"
        else
            fail 'database preflight could not read target identity; refusing automatic migration/install'
        fi
        return 3
    fi

    output="$(cat "${output_file}")"
    if ! rm -f -- "${output_file}"; then
        fail 'database preflight could not remove its private result file; refusing automatic migration/install'
        return 3
    fi
    if [[ -n "${ACTIVE_CAPTURE+x}" ]]; then
        [[ "${ACTIVE_CAPTURE}" != "${output_file}" ]] || ACTIVE_CAPTURE=''
        LOCK_RETAIN=0
    fi

    if [[ -z "${output}" || "${output}" == *$'\n'* ]]; then
        fail 'database preflight returned an unknown result; refusing automatic migration/install'
        return 3
    fi

    IFS=$'\t' read -r table_count migration_count actual_database server_uuid <<<"${output}"

    if [[ ! "${table_count}" =~ ^(0|[1-9][0-9]*)$ || ! "${migration_count}" =~ ^(0|[1-9][0-9]*)$ || \
        "${actual_database}" != "${expected_database}" || \
        ! "${server_uuid}" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
        fail 'database preflight returned incomplete or mismatched identity metadata; refusing automatic migration/install'
        return 3
    fi

    DATABASE_GATE_SERVER_UUID="${server_uuid,,}"

    # Never feed server-provided count strings to Bash arithmetic: overflow can
    # wrap a non-empty schema to zero and create a false FRESH_EMPTY result.
    if [[ "${table_count}" != '0' || "${migration_count}" != '0' ]]; then
        fail "database is existing or partially initialised (tables=${table_count}, migrations_table=${migration_count}); automatic migrate/install is disabled"
        return 2
    fi

    DATABASE_GATE_RESULT='FRESH_EMPTY'
    pass "database preflight: ${expected_database} is fresh and empty on the verified MySQL server"
    return 0
}

# Compare the safe, tab-delimited output of laravel_database_probe.php with the
# root client metadata and the pinned Compose target. No exception text escapes.
database_gate_verify_laravel_target() {
    local expected_database="${1:-}"
    local expected_server_uuid="${2:-}"
    local output driver host port configured_database actual_database server_uuid

    output="$(compose run --rm --no-deps -T \
        -e DB_CONNECTION=mysql \
        -e DB_HOST=mysql \
        -e DB_PORT=3306 \
        -e "DB_DATABASE=${expected_database}" \
        -e DB_URL= \
        -e DB_SOCKET= \
        -e APP_CONFIG_CACHE=/tmp/factoryhr-config-cache-disabled.php \
        bootstrap php deploy/scripts/lib/laravel_database_probe.php 2>/dev/null)" || {
        fail 'Laravel database probe failed; refusing automatic migration/install'
        return 3
    }

    if [[ -z "${output}" || "${output}" == *$'\n'* ]]; then
        fail 'Laravel database probe returned incomplete identity metadata; refusing automatic migration/install'
        return 3
    fi

    IFS=$'\t' read -r driver host port configured_database actual_database server_uuid <<<"${output}"
    if [[ "${driver}" != 'mysql' || "${host}" != 'mysql' || "${port}" != '3306' || \
        "${configured_database}" != "${expected_database}" || "${actual_database}" != "${expected_database}" || \
        "${server_uuid,,}" != "${expected_server_uuid,,}" ]]; then
        fail 'Laravel write target did not match the pinned MySQL schema and server; refusing automatic migration/install'
        return 3
    fi

    pass 'Laravel write PDO matches the verified MySQL database and server'
}
