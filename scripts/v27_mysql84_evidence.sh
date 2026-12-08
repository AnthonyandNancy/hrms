#!/usr/bin/env bash
#
# V2.7 IAM MySQL 8.4 isolation runner.
#
# This script is deliberately fail-closed: it only uses resources whose names
# contain a freshly generated run id, and it refuses to continue when a Compose
# project, container, network, volume or image already exists. Cleanup removes
# only resources whose run-id labels and names have been verified.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="${REPO_ROOT}/deploy/compose/mysql84-test.compose.yml"
DOCKERFILE="${REPO_ROOT}/deploy/docker/php-test.Dockerfile"
PHPUNIT_CONFIG="${REPO_ROOT}/backend/phpunit.mysql.xml"
BOOTSTRAP_FILE="${REPO_ROOT}/backend/tests/Support/MySql84/bootstrap.php"
SUPPORT_DIR="${REPO_ROOT}/backend/tests/Support/MySql84"
DEFAULT_PHPUNIT_CONFIG="${REPO_ROOT}/backend/phpunit.xml"
BASE_EVIDENCE_DIR="${REPO_ROOT}/evidence/v27-iam-mysql84"
PHP_BIN="${PHP_BIN:-${REPO_ROOT}/.tools/php/php.exe}"
if [[ ! -x "$PHP_BIN" ]]; then
  PHP_BIN="$(command -v php || true)"
fi

SELF_TEST=0
SELF_TEST_PROBE=0
SELF_TEST_JUNIT=0
SELF_TEST_PROVENANCE=0
GIT_PROVENANCE_STATUS="NOT CAPTURED"
PROVENANCE_HEAD="NOT AVAILABLE"
PROVENANCE_BRANCH="NOT AVAILABLE"
PROVENANCE_WORKTREE_STATE="NOT AVAILABLE"
SELF_TEST_TMP_DIR=""
RUN_ID=""
SUITE="${V27_MYSQL84_SUITE:-V27IamIntegration}"
LOG=""
CLEANUP_LOG=""
RUN_STARTED_CREATION=0
RUN_INITIALIZED=0
RUN_RESULT="IN_PROGRESS"
CLEANUP_RESULT="NOT RUN"
PASS_COUNT=0
FAIL_COUNT=0
BLOCKED_COUNT=0
MYSQL_VERSION=""
MYSQL_DATABASE_SEEN=""
MYSQL_SESSION_TIME_ZONE=""
MYSQL_TRANSACTION_ISOLATION=""
PROVENANCE_TMP_DIR=""
PHPUNIT_EXIT_CODE="NOT RUN"
PHPUNIT_RAN="false"
RUNNER_PHASE="NOT RUN"
JUNIT_STATUS="NOT RUN"
TRANSPORT_STATUS="NOT RUN"

usage() {
  cat <<'USAGE'
Usage: scripts/v27_mysql84_evidence.sh [--self-test | --self-test-probe | --self-test-junit | --self-test-provenance] [--run-id ID] [--suite NAME]

  --self-test      Validate the static MySQL 8.4 harness without Docker resources.
  --self-test-probe Validate only the runner probe adapter, without Docker calls.
  --self-test-junit Validate verifier transport integration without Docker.
  --self-test-provenance Validate run-start Git provenance capture using temporary repositories.
  --run-id ID      Override the generated run id (24-32 lowercase alphanumeric
                   characters). Any existing matching project/container/
                   volume/network/image makes the command fail before resources
                   are changed.
  --suite NAME     PHPUnit suite to run (default: V27IamIntegration; MySql84 is
                   the infrastructure-only suite).

The real run writes evidence under evidence/v27-iam-mysql84/<run-id>/.
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --self-test) SELF_TEST=1; shift ;;
    --self-test-probe) SELF_TEST_PROBE=1; shift ;;
    --self-test-junit) SELF_TEST_JUNIT=1; shift ;;
    --self-test-provenance) SELF_TEST_PROVENANCE=1; shift ;;
    --run-id)
      [[ $# -ge 2 ]] || { echo "FAIL: --run-id requires a value" >&2; exit 2; }
      RUN_ID="$2"
      shift 2
      ;;
    --suite)
      [[ $# -ge 2 ]] || { echo "FAIL: --suite requires a value" >&2; exit 2; }
      SUITE="$2"
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) echo "FAIL: unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done

random_hex() {
  local bytes="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$bytes"
  elif [[ -r /dev/urandom ]]; then
    od -An -N "$bytes" -tx1 /dev/urandom | tr -d ' \n'
  else
    echo "FAIL: no entropy source available for run-scoped credentials" >&2
    return 1
  fi
}

require_file() {
  local path="$1"
  [[ -f "$path" ]] || { echo "FAIL: missing required file: $path" >&2; return 1; }
}

fail_self_test() {
  echo "FAIL: $*" >&2
  return 1
}

# Write sanitized, run-start repository provenance. Paths are represented by
# SHA-256 identifiers; content is never copied into the evidence directory.
capture_git_provenance() {
  local repo_root="$1" manifest="$2" git_root head branch branch_hex
  local status_file staged_hash unstaged_hash tracked_staged=0 tracked_unstaged=0
  local staged_paths_file unstaged_paths_file scratch_dir
  local untracked_count=0 path record x y path_id content_hash symlink_target branch_kind
  local unavailable_reason=""

  if ! command -v git >/dev/null 2>&1; then
    unavailable_reason="git executable unavailable"
  elif ! git_root="$(git -C "$repo_root" rev-parse --show-toplevel 2>/dev/null)"; then
    unavailable_reason="repository root unavailable"
  elif [[ -n "$(git -C "$repo_root" rev-parse --show-prefix 2>/dev/null)" ]]; then
    unavailable_reason="runner root is not the Git repository root"
  elif ! head="$(git -C "$repo_root" rev-parse --verify HEAD 2>/dev/null)" || [[ ! "$head" =~ ^[0-9a-fA-F]{40,64}$ ]]; then
    unavailable_reason="HEAD unavailable"
  fi

  if [[ -n "$unavailable_reason" ]]; then
    {
      printf 'schema_version=1\n'
      printf 'capture_status=UNAVAILABLE\n'
      printf 'reason=%s\n' "$unavailable_reason"
      printf 'repository_root=runner repository root; absolute path intentionally omitted\n'
      printf 'HEAD=NOT AVAILABLE\nbranch=NOT AVAILABLE\n'
      printf 'worktree_state=NOT AVAILABLE; provenance is not claimed\n'
    } >"$manifest"
    GIT_PROVENANCE_STATUS="UNAVAILABLE"
    PROVENANCE_HEAD="NOT AVAILABLE"
    PROVENANCE_BRANCH="NOT AVAILABLE"
    PROVENANCE_WORKTREE_STATE="NOT AVAILABLE"
    return 1
  fi

  branch="$(git -C "$repo_root" symbolic-ref --quiet --short HEAD 2>/dev/null || printf 'DETACHED')"
  if [[ "$branch" == DETACHED ]]; then
    branch_kind="DETACHED"
  else
    branch_kind="ATTACHED"
  fi
  branch_hex="$(printf '%s' "$branch" | od -An -tx1 | tr -d ' \n')"
  scratch_dir="$(mktemp -d)"
  scratch_dir="$(realpath -- "$scratch_dir")"
  [[ -d "$scratch_dir" && ! -L "$scratch_dir" && "$scratch_dir" != / ]] || return 1
  status_file="${scratch_dir}/status"
  staged_paths_file="${scratch_dir}/staged-paths"
  unstaged_paths_file="${scratch_dir}/unstaged-paths"
  if ! git -C "$repo_root" status --porcelain=v1 -z --untracked-files=all --ignored=no >"$status_file" 2>/dev/null || \
      ! git -C "$repo_root" diff --cached --name-only -z HEAD -- >"$staged_paths_file" 2>/dev/null || \
      ! git -C "$repo_root" diff --name-only -z -- >"$unstaged_paths_file" 2>/dev/null || \
      ! staged_hash="$(git -C "$repo_root" diff --cached --binary HEAD -- 2>/dev/null | sha256sum | awk '{print $1}')" || \
      ! unstaged_hash="$(git -C "$repo_root" diff --binary -- 2>/dev/null | sha256sum | awk '{print $1}')" || \
      [[ ! "$staged_hash" =~ ^[0-9a-f]{64}$ || ! "$unstaged_hash" =~ ^[0-9a-f]{64}$ ]]; then
    rm -rf -- "$scratch_dir"
    {
      printf 'schema_version=1\n'
      printf 'capture_status=UNAVAILABLE\nreason=Git worktree status or tracked diff unavailable\n'
      printf 'repository_root=runner repository root; absolute path intentionally omitted\n'
      printf 'HEAD=%s\nbranch_hex=%s\nbranch_encoding=hex\n' "$head" "$branch_hex"
      printf 'worktree_state=NOT AVAILABLE; provenance is not claimed\n'
    } >"$manifest"
    GIT_PROVENANCE_STATUS="UNAVAILABLE"
    PROVENANCE_HEAD="$head"
    PROVENANCE_BRANCH="NOT AVAILABLE"
    PROVENANCE_WORKTREE_STATE="NOT AVAILABLE"
    return 1
  fi

  {
    printf 'schema_version=1\n'
    printf 'capture_status=CAPTURED\n'
    printf 'capture_point=run start before Docker availability checks, builds, or resource creation\n'
    printf 'repository_root=runner repository root; absolute path intentionally omitted\n'
    printf 'HEAD=%s\n' "$head"
    printf 'branch_hex=%s\nbranch_kind=%s\nbranch_encoding=hex (UTF-8 bytes)\n' "$branch_hex" "$branch_kind"
    printf 'staged_tracked_diff_sha256=%s\n' "$staged_hash"
    printf 'unstaged_tracked_diff_sha256=%s\n' "$unstaged_hash"
    printf 'tracked_entries_begin\n'
    while IFS= read -r -d '' record; do
      x="${record:0:1}"
      y="${record:1:1}"
      path="${record:3}"
      path_id="$(printf '%s' "$path" | sha256sum | awk '{print $1}')"
      if [[ "$x$y" == '??' ]]; then
        untracked_count=$((untracked_count + 1))
        if [[ -L "$repo_root/$path" ]]; then
          symlink_target="$(readlink -- "$repo_root/$path" 2>/dev/null || true)"
          content_hash="$(printf '%s' "$symlink_target" | sha256sum | awk '{print $1}')"
        elif [[ -f "$repo_root/$path" ]]; then
          content_hash="$(sha256sum -- "$repo_root/$path" 2>/dev/null | awk '{print $1}')"
        else
          content_hash="UNAVAILABLE"
        fi
        printf 'untracked_path_id=%s content_sha256=%s\n' "$path_id" "$content_hash"
      else
        printf 'tracked_path_id=%s index_status=%s worktree_status=%s staged=%s unstaged=%s\n' \
          "$path_id" "$x" "$y" \
          "$(grep -Fzxq -- "$path" "$staged_paths_file" && printf yes || printf no)" \
          "$(grep -Fzxq -- "$path" "$unstaged_paths_file" && printf yes || printf no)"
        if grep -Fzxq -- "$path" "$staged_paths_file"; then tracked_staged=$((tracked_staged + 1)); fi
        if grep -Fzxq -- "$path" "$unstaged_paths_file"; then tracked_unstaged=$((tracked_unstaged + 1)); fi
      fi
      if [[ "$x$y" == *R* || "$x$y" == *C* ]]; then
        IFS= read -r -d '' path || path=''
        if [[ -n "$path" ]]; then
          path_id="$(printf '%s' "$path" | sha256sum | awk '{print $1}')"
          printf 'rename_or_copy_path_id=%s status=%s%s\n' "$path_id" "$x" "$y"
        fi
      fi
    done <"$status_file"
    printf 'tracked_entries_end\n'
    printf 'staged_tracked_entry_count=%s\n' "$tracked_staged"
    printf 'unstaged_tracked_entry_count=%s\n' "$tracked_unstaged"
    printf 'untracked_nonignored_path_count=%s\n' "$untracked_count"
    if [[ "$tracked_staged" -eq 0 && "$tracked_unstaged" -eq 0 && "$untracked_count" -eq 0 ]]; then
      printf 'worktree_state=CLEAN_COMMIT (no staged, unstaged, or untracked nonignored paths)\n'
    else
      printf 'worktree_state=DIRTY_NOT_A_CLEAN_COMMIT\n'
    fi
  } >"$manifest"
  rm -rf -- "$scratch_dir"
  GIT_PROVENANCE_STATUS="CAPTURED"
  PROVENANCE_HEAD="$head"
  PROVENANCE_BRANCH="$branch"
  if [[ "$tracked_staged" -eq 0 && "$tracked_unstaged" -eq 0 && "$untracked_count" -eq 0 ]]; then
    PROVENANCE_WORKTREE_STATE="CLEAN_COMMIT"
  else
    PROVENANCE_WORKTREE_STATE="DIRTY_NOT_A_CLEAN_COMMIT"
  fi
  return 0
}

run_provenance_self_test() (
  set -euo pipefail
  local tmp_dir repo manifest status
  tmp_dir="$(mktemp -d)"
  tmp_dir="$(realpath -- "$tmp_dir")"
  [[ -d "$tmp_dir" && ! -L "$tmp_dir" && "$tmp_dir" != / ]] || exit 1
  trap '[[ "$(realpath -- "$tmp_dir")" == "$tmp_dir" && ! -L "$tmp_dir" ]] && rm -rf -- "$tmp_dir"' EXIT

  repo="$tmp_dir/clean"
  mkdir "$repo"
  git -C "$repo" init -q -b provenance-test
  git -C "$repo" config core.autocrlf false
  git -C "$repo" config user.email test@example.invalid
  git -C "$repo" config user.name 'Synthetic Test'
  printf 'base\n' >"$repo/tracked.txt"
  git -C "$repo" add tracked.txt
  git -C "$repo" commit -qm baseline
  manifest="$tmp_dir/clean.manifest"
  capture_git_provenance "$repo" "$manifest"
  grep -Fq 'capture_status=CAPTURED' "$manifest"
  grep -Fq "HEAD=$(git -C "$repo" rev-parse HEAD)" "$manifest"
  grep -Fq 'branch_hex=70726f76656e616e63652d74657374' "$manifest"
  grep -Fq 'worktree_state=CLEAN_COMMIT' "$manifest"
  echo 'PASS: clean repository records exact HEAD/branch and clean commit status'

  printf 'unstaged\n' >>"$repo/tracked.txt"
  manifest="$tmp_dir/dirty.manifest"
  capture_git_provenance "$repo" "$manifest"
  grep -Fq 'unstaged_tracked_entry_count=1' "$manifest"
  grep -Fq 'worktree_state=DIRTY_NOT_A_CLEAN_COMMIT' "$manifest"
  ! grep -Fq 'tracked.txt' "$manifest"
  ! grep -Fq "$tmp_dir" "$manifest"
  echo 'PASS: unstaged tracked changes are marked dirty with sanitized paths'

  git -C "$repo" add tracked.txt
  printf 'unstaged again\n' >>"$repo/tracked.txt"
  manifest="$tmp_dir/staged.manifest"
  capture_git_provenance "$repo" "$manifest"
  grep -Fq 'staged_tracked_entry_count=1' "$manifest"
  grep -Fq 'unstaged_tracked_entry_count=1' "$manifest"
  grep -Fq 'worktree_state=DIRTY_NOT_A_CLEAN_COMMIT' "$manifest"
  echo 'PASS: staged and unstaged tracked state are independently counted'

  printf 'SYNTHETIC_PRIVATE_SECRET_DO_NOT_RECORD\n' >"$repo/private-secret-path.txt"
  manifest="$tmp_dir/untracked.manifest"
  capture_git_provenance "$repo" "$manifest"
  grep -Fq 'untracked_nonignored_path_count=1' "$manifest"
  grep -Fq 'content_sha256=' "$manifest"
  ! grep -Fq 'private-secret-path.txt' "$manifest"
  ! grep -Fq 'SYNTHETIC_PRIVATE_SECRET_DO_NOT_RECORD' "$manifest"
  ! grep -Fq "$tmp_dir" "$manifest"
  echo 'PASS: untracked path and secret content are represented only by hashes'

  mkdir "$repo/nested"
  manifest="$tmp_dir/unknown-root.manifest"
  status=0
  capture_git_provenance "$repo/nested" "$manifest" || status=$?
  [[ "$status" -ne 0 ]]
  grep -Fq 'capture_status=UNAVAILABLE' "$manifest"
  ! grep -Fq "$tmp_dir" "$manifest"
  echo 'PASS: unknown runner root is unavailable without path leakage'

  manifest="$tmp_dir/no-git.manifest"
  status=0
  PATH="$tmp_dir/no-git-bin" capture_git_provenance "$repo" "$manifest" || status=$?
  [[ "$status" -ne 0 ]]
  grep -Fq 'capture_status=UNAVAILABLE' "$manifest"
  grep -Fq 'provenance is not claimed' "$manifest"
  ! grep -Fq "$tmp_dir" "$manifest"
  echo 'PASS: unavailable Git provenance is explicit and never claimed'
  echo 'PASS: run-start Git provenance self-test'
)

# Runner-only transport for the unchanged production verifier. Preserve all
# one-off environment arguments; substitute only the unavailable service/path.
# Other calls (including the exported GNU-timeout SQL wrapper) stay scoped.
database_gate_runner_compose() {
  if [[ "$#" -ge 3 && "${@: -3:1}" == bootstrap && "${@: -2:1}" == php && \
      "${@: -1}" == deploy/scripts/lib/laravel_database_probe.php ]]; then
    local runner_command
    runner_command="$(cat <<'RUNNER_PROBE'
set -euo pipefail
umask 077
stage="$(mktemp -d /tmp/v27-iam-probe.XXXXXXXXXX)"
[[ "$stage" == /tmp/v27-iam-probe.* && -d "$stage" && ! -L "$stage" ]] || exit 1
stage="$(realpath -- "$stage")"
trap '[[ "$(realpath -- "$stage")" == "$stage" && -d "$stage" && ! -L "$stage" ]] && rm -rf -- "$stage"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -p "$stage/deploy/scripts/lib"
ln -s /var/www/html/backend "$stage/backend"
cat >"$stage/deploy/scripts/lib/laravel_database_probe.php"
php "$stage/deploy/scripts/lib/laravel_database_probe.php"
RUNNER_PROBE
)"
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "${@:1:$#-3}" \
      integration-test bash -c "$runner_command" \
      <"${REPO_ROOT}/deploy/scripts/lib/laravel_database_probe.php"
  else
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "$@"
  fi
}

# Exercises the real adapter and unchanged verifier; docker/php are shell fakes.
run_probe_self_test() (
  set -euo pipefail
  local tmp_dir status runner_command first_stage second_stage
  local -a actual_args
  tmp_dir="$(mktemp -d)"
  tmp_dir="$(realpath -- "$tmp_dir")"
  [[ -d "$tmp_dir" && ! -L "$tmp_dir" && "$tmp_dir" != / ]] || exit 1
  trap '[[ "$(realpath -- "$tmp_dir")" == "$tmp_dir" && ! -L "$tmp_dir" ]] && rm -rf -- "$tmp_dir"' EXIT

  declare -F database_gate_runner_compose >/dev/null \
    || fail_self_test "runner probe compose adapter is missing"
  # shellcheck source=../deploy/scripts/lib/common.sh
  source "${REPO_ROOT}/deploy/scripts/lib/common.sh"
  # shellcheck source=../deploy/scripts/lib/database_gate.sh
  source "${REPO_ROOT}/deploy/scripts/lib/database_gate.sh"
  export PROJECT='v27-iam-mysql84-261202120000abcd1234ef56'
  export COMPOSE_FILE
  export PROBE_TEST_DIR="$tmp_dir"
  export PROBE_TEST_DATABASE='v27_iam_mysql84_test_261202120000abcd1234ef56'
  export PROBE_TEST_UUID='12345678-1234-1234-1234-123456789abc'
  export PROBE_TEST_SOURCE="${REPO_ROOT}/deploy/scripts/lib/laravel_database_probe.php"
  export PROBE_TEST_MODE=metadata
  mkdir -p "$PROBE_TEST_DIR/backend"
  compose() { database_gate_runner_compose "$@"; }
  docker() {
    printf '%s\0' "$@" >"$PROBE_TEST_DIR/args"
    if [[ " $* " == *' integration-test bash -c '* ]]; then
      cat >"$PROBE_TEST_DIR/source.php"
      if [[ "$PROBE_TEST_MODE" == metadata ]]; then
        printf 'mysql\tmysql\t3306\t%s\t%s\t%s\n' "$PROBE_TEST_DATABASE" "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID"
      else
        bash -c "${@: -1}" <"$PROBE_TEST_DIR/source.php"
      fi
    elif [[ " $* " == *' exec -T mysql '* ]]; then
      printf '0\t0\t%s\t%s\n' "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID"
    else
      return 91
    fi
  }
  ln() {
    [[ "$1" == -s && "$2" == /var/www/html/backend ]] || return 97
    printf '%s
' "$2" >"$PROBE_TEST_DIR/backend-target"
    mkdir "$3"
  }
  php() {
    local stage="${1%/deploy/scripts/lib/laravel_database_probe.php}"
    [[ "$stage" != "$1" && -d "$stage/backend" ]] || return 92
    [[ "$(cat "$PROBE_TEST_DIR/backend-target")" == /var/www/html/backend ]] || return 93
    [[ "$(stat -c '%a' "$stage")" == 700 ]] || return 94
    [[ "$(stat -c '%a' "$1")" == 600 ]] || return 95
    cmp -s -- "$1" "$PROBE_TEST_SOURCE" || return 96
    printf '%s\n' "$stage" >>"$PROBE_TEST_DIR/stages"
    if [[ "$PROBE_TEST_MODE" == failure ]]; then
      printf 'PRIVATE_PROBE_EXCEPTION_MUST_NOT_ESCAPE\n' >&2
      return 17
    fi
    printf 'mysql\tmysql\t3306\t%s\t%s\t%s\n' "$PROBE_TEST_DATABASE" "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID"
  }
  export -f compose database_gate_runner_compose docker php ln

  database_gate_preflight "$PROBE_TEST_DATABASE" >"$tmp_dir/root.log" 2>&1
  [[ "$DATABASE_GATE_RESULT" == FRESH_EMPTY && "$DATABASE_GATE_SERVER_UUID" == "$PROBE_TEST_UUID" ]] \
    || fail_self_test "adapter changed fresh SQL identity"
  printf '%s\0' compose -p "$PROJECT" -f "$COMPOSE_FILE" exec -T mysql sh -c \
    'MYSQL_PWD="${MYSQL_ROOT_PASSWORD:?}" exec mysql -uroot --batch --skip-column-names --database="$1" -e "$2"' \
    sh "$PROBE_TEST_DATABASE" "$DATABASE_GATE_SQL" >"$tmp_dir/expected-args"
  cmp -s "$tmp_dir/args" "$tmp_dir/expected-args" \
    || fail_self_test "exported timeout wrapper lost isolated SQL compose arguments"
  echo "PASS: exported timeout wrapper preserves isolated SQL compose arguments"

  database_gate_verify_laravel_target "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID" >"$tmp_dir/probe.log" 2>&1
  mapfile -d '' -t actual_args <"$tmp_dir/args"
  runner_command="${actual_args[${#actual_args[@]}-1]}"
  printf '%s\0' compose -p "$PROJECT" -f "$COMPOSE_FILE" run --rm --no-deps -T \
    -e DB_CONNECTION=mysql -e DB_HOST=mysql -e DB_PORT=3306 -e "DB_DATABASE=$PROBE_TEST_DATABASE" \
    -e DB_URL= -e DB_SOCKET= -e APP_CONFIG_CACHE=/tmp/factoryhr-config-cache-disabled.php \
    integration-test bash -c "$runner_command" >"$tmp_dir/expected-args"
  cmp -s "$tmp_dir/args" "$tmp_dir/expected-args" \
    || fail_self_test "probe adapter did not preserve the exact verifier environment/compose contract"
  echo "PASS: bootstrap probe maps only to isolated integration-test with identical overrides"
  cmp -s "$tmp_dir/source.php" "$PROBE_TEST_SOURCE" \
    || fail_self_test "probe adapter did not stream the exact PHP source"
  echo "PASS: adapter forwards exact probe PHP source on stdin"

  PROBE_TEST_MODE=staging
  status=0
  database_gate_verify_laravel_target "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID" >"$tmp_dir/probe.log" 2>&1 || status=$?
  [[ "$status" == 0 ]] || fail_self_test "staging self-test failed with status $status"
  database_gate_verify_laravel_target "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID" >"$tmp_dir/probe.log" 2>&1
  { read -r first_stage; read -r second_stage; } <"$tmp_dir/stages"
  [[ "$first_stage" != "$second_stage" && ! -e "$first_stage" && ! -e "$second_stage" ]] \
    || fail_self_test "probe staging was not unique or was not cleaned"
  echo "PASS: private staging layout contract and cleanup checked by fake runner"

  PROBE_TEST_MODE=failure
  status=0
  database_gate_verify_laravel_target "$PROBE_TEST_DATABASE" "$PROBE_TEST_UUID" >"$tmp_dir/probe.log" 2>&1 || status=$?
  [[ "$status" == 3 ]] || fail_self_test "runner probe failure was not fail-closed"
  ! grep -Fq PRIVATE_PROBE_EXCEPTION_MUST_NOT_ESCAPE "$tmp_dir/probe.log" \
    || fail_self_test "raw probe exception escaped"
  first_stage="$(tail -n 1 "$tmp_dir/stages")"
  [[ ! -e "$first_stage" ]] || fail_self_test "failed probe staging was not cleaned"
  echo "PASS: probe failure stays generic, fail-closed, and cleans private staging"

  PROBE_TEST_MODE=metadata
  status=0
  database_gate_verify_laravel_target "$PROBE_TEST_DATABASE" 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' >"$tmp_dir/probe.log" 2>&1 || status=$?
  [[ "$status" == 3 ]] || fail_self_test "unchanged verifier accepted a mismatched write-PDO server"
  echo "PASS: unchanged verifier rejects mismatched write-PDO server identity"
  echo "PASS: runner probe adapter self-test (6 checks; no Docker calls)"
)

build_runner_command() {
  cat <<'RUNNER_COMMAND'
set -uo pipefail
set +e
suite="$1"
run_id="$2"
phase=preparation
phase_status=0
phpunit_status=125
phpunit_ran=false
(php -r 'if (PHP_VERSION_ID < 80400 || PHP_VERSION_ID >= 80500) exit(1); foreach (["pdo_mysql","pdo_sqlite","pcntl"] as $e) { if (!extension_loaded($e)) exit(1); }' && php tests/Support/MySql84/bootstrap.php && php artisan migrate --force) >/dev/null 2>&1
prep_status=$?
if [[ "$suite" == "MySql84" ]]; then
  [[ "$prep_status" -eq 0 ]] || exit "$prep_status"
  vendor/bin/phpunit -c phpunit.mysql.xml --testsuite MySql84 --fail-on-empty-test-suite --fail-on-skipped --fail-on-incomplete >/dev/null 2>&1
  exit $?
fi
if [[ "$prep_status" -ne 0 ]]; then
  phase_status="$prep_status"
else
  phase=complete
  phpunit_ran=true
  # Publish only structural failure identities/classes, SQLSTATE and fixed markers.
  vendor/bin/phpunit -c phpunit.mysql.xml --testsuite V27IamIntegration --fail-on-empty-test-suite --fail-on-skipped --fail-on-incomplete --log-junit /tmp/v27-iam-junit.xml 2>&1 | awk '
    /^[0-9]+\) Tests\\Integration\\IAM\\MySql84(AuthorizationCeiling|CatalogPublicationRace|DateShadow|FrontendBusinessPermission|IamMutationConcurrency|RoleReferenceDeleteConcurrency|RoleWriterServiceConcurrency)Test::test_[a-z0-9_]+( with data set "[A-Za-z ]+")?$/ {
      identity=$0; sub(/^[0-9]+\) /, "", identity); print "PHPUNIT_FAILURE=" identity
    }
    /^(RuntimeException|PDOException|TypeError|Error|Illuminate\\Database\\QueryException|PHPUnit\\Framework\\AssertionFailedError):/ {
      exception=$0; sub(/:.*/, "", exception); print "PHPUNIT_EXCEPTION=" exception
    }
    match($0, /SQLSTATE(\[|=)[A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]/) {
      state=substr($0, RSTART, RLENGTH); sub(/^SQLSTATE(\[|=)/, "", state); print "PHPUNIT_SQLSTATE=" state
    }
    /^RuntimeException: BLOCKED: R07 app-account Role lock observer unavailable \(SQLSTATE=42000; native=1142\)\.[[:space:]]*$/ { denied=1 }
    /^V27_R07_ROLE_PRIMARY_WAIT_OBSERVED[[:space:]]*$/ { role_waits++ }
    /^V27_CATALOG_LOCK_OBSERVED=iam_catalog_publication_guard[[:space:]]*$/ { guard_waits++ }
    /^V27_CATALOG_LOCK_OBSERVED=iam_catalog_revisions[[:space:]]*$/ { revision_waits++ }
    END {
      if (denied) print "R07_OBSERVER_DIAGNOSTIC=SELECT_DENIED"
      if (role_waits) print "R07_ROLE_PRIMARY_WAITS=" role_waits
      if (guard_waits) print "CATALOG_GUARD_WAITS=" guard_waits
      if (revision_waits) print "CATALOG_REVISION_WAITS=" revision_waits
    }
  '
  phpunit_status=${PIPESTATUS[0]}
  if [[ "$phpunit_status" -ne 0 ]]; then
    phase=phpunit
    phase_status="$phpunit_status"
  fi
fi
php tests/Support/MySql84/verify_junit.php --junit /tmp/v27-iam-junit.xml V27IamIntegration "$phpunit_status" --emit "$run_id" "$phase" "$phase_status" "$phpunit_ran"
verify_status=$?
if [[ "$phase" == "complete" ]]; then exit "$verify_status"; fi
exit "$phase_status"
RUNNER_COMMAND
}


run_junit_self_test() (
  set -euo pipefail
  local tmp_dir transport_file result_file bad_status run_id runner_command case_name
  tmp_dir="$(mktemp -d)"
  tmp_dir="$(realpath -- "$tmp_dir")"
  [[ -d "$tmp_dir" && ! -L "$tmp_dir" && "$tmp_dir" != / ]] || exit 1
  trap '[[ "$(realpath -- "$tmp_dir")" == "$tmp_dir" && ! -L "$tmp_dir" ]] && rm -rf -- "$tmp_dir"' EXIT
  transport_file="$tmp_dir/runner.log"
  result_file="$tmp_dir/test-results.txt"
  run_id='0123456789abcdef01234567'

  "$PHP_BIN" "$SUPPORT_DIR/verify_junit.php" --self-test

  # Build a synthetic XML fixture from the independently reviewed manifest. The
  # real verifier (not a fabricated transport schema) creates the positive record.
  cat >"$tmp_dir/fixture.php" <<'PHP'
<?php
$manifest = json_decode(file_get_contents($argv[1]), true, 512, JSON_THROW_ON_ERROR);
$cases = '';
foreach ($manifest['classes'] as $group) {
    foreach ($group['cases'] as $case) {
        $name = $case['dataset'] === null ? $case['method'] : $case['method'].' with data set "'.$case['dataset'].'"';
        $cases .= '<testcase class="'.htmlspecialchars($group['class'], ENT_XML1 | ENT_QUOTES).'" name="'.htmlspecialchars($name, ENT_XML1 | ENT_QUOTES).'" assertions="1"/>';
    }
}
echo '<?xml version="1.0"?><testsuites><testsuite name="V27IamIntegration" tests="36" assertions="36" failures="0" errors="0" skipped="0">'.$cases.'</testsuite></testsuites>';
PHP
  "$PHP_BIN" "$tmp_dir/fixture.php" "$SUPPORT_DIR/v27-iam-expected-tests.json" >"$tmp_dir/good.xml"
  "$PHP_BIN" "$SUPPORT_DIR/verify_junit.php" --junit "$tmp_dir/good.xml" V27IamIntegration 0 --emit "$run_id" complete 0 true >"$tmp_dir/valid-record"
  cat "$tmp_dir/valid-record" >"$transport_file"
  "$PHP_BIN" "$SUPPORT_DIR/verify_junit.php" --transport "$transport_file" "$run_id" 0 >"$result_file"
  "$PHP_BIN" -r '$j=json_decode(file_get_contents($argv[1]),true,32,JSON_THROW_ON_ERROR); if (($j["status"]??null)!=="PASS" || ($j["tests"]??null)!==36 || ($j["run_id"]??null)!==$argv[2]) exit(1);' "$result_file" "$run_id"
  echo "PASS: runner extracts and revalidates a unique run-id-tagged transport record"

  for case_name in missing duplicate wrong-id corrupt; do
    case "$case_name" in
      missing) : >"$transport_file" ;;
      duplicate) cat "$tmp_dir/valid-record" "$tmp_dir/valid-record" >"$transport_file" ;;
      wrong-id) sed "s/^V27_JUNIT_RESULT:${run_id}:/V27_JUNIT_RESULT:fedcba9876543210fedcba98:/" "$tmp_dir/valid-record" >"$transport_file" ;;
      corrupt) printf 'V27_JUNIT_RESULT:%s:not-base64!
' "$run_id" >"$transport_file" ;;
    esac
    bad_status=0
    "$PHP_BIN" "$SUPPORT_DIR/verify_junit.php" --transport "$transport_file" "$run_id" 0 >"$result_file" || bad_status=$?
    [[ "$bad_status" -ne 0 ]] || fail_self_test "transport self-test accepted ${case_name} record"
    "$PHP_BIN" -r '$j=json_decode(file_get_contents($argv[1]),true,32,JSON_THROW_ON_ERROR); if (($j["status"]??null)!=="FAIL" || ($j["identities"]??null)!==[] || !array_key_exists("tests",$j) || $j["tests"]!==null || isset($j["message"])) exit(1);' "$result_file"
    echo "PASS: ${case_name} transport rejected with sanitized fail result"
  done

  declare -F build_runner_command >/dev/null || fail_self_test "runner command builder is missing"
  runner_command="$(build_runner_command)"
  export JUNIT_TEST_DIR="$tmp_dir" JUNIT_TEST_PHP="$PHP_BIN" JUNIT_TEST_SUPPORT="$SUPPORT_DIR"
  php() {
    if [[ "${1:-}" == *tests/Support/MySql84/verify_junit.php ]]; then
      shift
      "$JUNIT_TEST_PHP" "$JUNIT_TEST_SUPPORT/verify_junit.php" "$1" "$JUNIT_TEST_DIR/current.xml" "${@:3}"
      return
    fi
    printf 'PRIVATE_PREP_OUTPUT_MUST_NOT_ESCAPE
'
    case "${1:-}:${2:-}" in
      -r:*) [[ "$JUNIT_TEST_MODE" != extension ]] || return 17 ;;
      tests/Support/MySql84/bootstrap.php:*) [[ "$JUNIT_TEST_MODE" != bootstrap ]] || return 18 ;;
      artisan:migrate) [[ "$JUNIT_TEST_MODE" != migrate ]] || return 19 ;;
      *) return 90 ;;
    esac
  }
  export -f php
  mkdir -p "$tmp_dir/vendor/bin"
  cat >"$tmp_dir/vendor/bin/phpunit" <<'FAKE_PHPUNIT'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\0' "$@" >"$JUNIT_TEST_DIR/phpunit-args"
printf 'PRIVATE_PHPUNIT_OUTPUT_MUST_NOT_ESCAPE
'
if [[ "$JUNIT_TEST_MODE" == verification ]]; then
  printf '<broken>PRIVATE_XML_MUST_NOT_ESCAPE' >"$JUNIT_TEST_DIR/current.xml"
else
  cp "$JUNIT_TEST_DIR/good.xml" "$JUNIT_TEST_DIR/current.xml"
fi
if [[ "$JUNIT_TEST_MODE" == phpunit ]]; then
  printf '%s\n' \
    '1) Tests\Integration\IAM\MySql84RoleWriterServiceConcurrencyTest::test_real_writer_first_then_real_role_delete_sees_reference_without_orphan with data set "HTTP role binding replacement"' \
    'RuntimeException: BLOCKED: R07 app-account Role lock observer unavailable (SQLSTATE=42000; native=1142).' \
    'Illuminate\Database\QueryException: SQLSTATE[42S22]: PRIVATE_SQL_MUST_NOT_ESCAPE' \
    '2) Tests\Integration\IAM\PRIVATE_TEST_MUST_NOT_ESCAPE::test_private' \
    '3) Tests\Integration\IAM\MySql84RoleWriterServiceConcurrencyTest::test_private with data set "PRIVATE_DATASET_MUST_NOT_ESCAPE/path"'
  exit 23
fi
FAKE_PHPUNIT
  chmod +x "$tmp_dir/vendor/bin/phpunit"
  local expected_runner expected_phpunit expected_phase expected_ran expected_verdict status transport_status
  for case_name in pass extension bootstrap migrate phpunit verification; do
    export JUNIT_TEST_MODE="$case_name"
    expected_runner=0 expected_phpunit=0 expected_phase=complete expected_ran=true expected_verdict=PASS
    case "$case_name" in
      extension) expected_runner=17 expected_phpunit=125 expected_phase=preparation expected_ran=false expected_verdict=FAIL ;;
      bootstrap) expected_runner=18 expected_phpunit=125 expected_phase=preparation expected_ran=false expected_verdict=FAIL ;;
      migrate) expected_runner=19 expected_phpunit=125 expected_phase=preparation expected_ran=false expected_verdict=FAIL ;;
      phpunit) expected_runner=23 expected_phpunit=23 expected_phase=phpunit expected_verdict=FAIL ;;
      verification) expected_runner=1 expected_phase=verification expected_verdict=FAIL ;;
    esac
    status=0
    (cd "$tmp_dir" && bash -c "$runner_command" bash V27IamIntegration "$run_id") >"$transport_file" 2>&1 || status=$?
    [[ "$status" == "$expected_runner" ]] || fail_self_test "${case_name} runner status ${status}, expected ${expected_runner}"
    [[ "$(grep -c '^V27_JUNIT_RESULT:' "$transport_file")" == 1 ]] || fail_self_test "${case_name} did not preserve exactly one result"
    ! grep -Fq PRIVATE_ "$transport_file" || fail_self_test "${case_name} leaked private runner output"
    if [[ "$case_name" == phpunit ]]; then
      grep -Fxq 'R07_OBSERVER_DIAGNOSTIC=SELECT_DENIED' "$transport_file" || fail_self_test 'runner did not classify the observer access denial on failed PHPUnit'
      grep -Fxq 'PHPUNIT_FAILURE=Tests\Integration\IAM\MySql84RoleWriterServiceConcurrencyTest::test_real_writer_first_then_real_role_delete_sees_reference_without_orphan with data set "HTTP role binding replacement"' "$transport_file" || fail_self_test 'runner did not expose the sanitized failed test identity'
      grep -Fxq 'PHPUNIT_EXCEPTION=Illuminate\Database\QueryException' "$transport_file" || fail_self_test 'runner did not expose the exception class without its private message'
      grep -Fxq 'PHPUNIT_SQLSTATE=42S22' "$transport_file" || fail_self_test 'runner did not expose the SQLSTATE without SQL or credentials'
    fi
    transport_status=0
    "$PHP_BIN" "$SUPPORT_DIR/verify_junit.php" --transport "$transport_file" "$run_id" "$status" >"$result_file" || transport_status=$?
    [[ "$transport_status" == 0 && "$expected_verdict" == PASS || "$transport_status" == 1 && "$expected_verdict" == FAIL ]] || fail_self_test "${case_name} transport status mismatch"
    "$PHP_BIN" -r '$j=json_decode(file_get_contents($argv[1]),true,32,JSON_THROW_ON_ERROR); if ($j["status"]!==$argv[2] || $j["phase"]!==$argv[3] || $j["phase_exit_code"]!==(int)$argv[4] || $j["phpunit_exit_code"]!==(int)$argv[5] || $j["phpunit_ran"]!==($argv[6]==="true")) exit(1);' "$result_file" "$expected_verdict" "$expected_phase" "$expected_runner" "$expected_phpunit" "$expected_ran"       || fail_self_test "${case_name} lost exact phase/status metadata"
    echo "PASS: ${case_name} wrapper phase/status preserved without raw output"
  done
  printf '%s\0' -c phpunit.mysql.xml --testsuite V27IamIntegration --fail-on-empty-test-suite --fail-on-skipped --fail-on-incomplete --log-junit /tmp/v27-iam-junit.xml >"$tmp_dir/expected-args"
  cmp -s "$tmp_dir/phpunit-args" "$tmp_dir/expected-args" || fail_self_test "IAM PHPUnit flags differ from the exact plan command"
  echo "PASS: IAM runner uses exact fail-closed PHPUnit/JUnit flags"

  status=0
  export JUNIT_TEST_MODE=pass
  (cd "$tmp_dir" && bash -c "$runner_command" bash MySql84 "$run_id") >"$transport_file" 2>&1 || status=$?
  [[ "$status" == 0 && ! -s "$transport_file" ]] || fail_self_test "infra suite emitted an IAM acceptance record"
  echo "PASS: MySql84 remains infrastructure-only, without an IAM PASS record"
  echo "PASS: runner JUnit integration self-test (13 checks; no Docker or database calls)"
)

run_self_test() {
  run_probe_self_test
  run_junit_self_test
  run_provenance_self_test
  local tmp_dir
  local config_json
  local checker
  local guard_out

  tmp_dir="$(mktemp -d)"
  SELF_TEST_TMP_DIR="$tmp_dir"
  trap 'rm -rf "$SELF_TEST_TMP_DIR"' EXIT

  require_file "$COMPOSE_FILE"
  require_file "$DOCKERFILE"
  require_file "$PHPUNIT_CONFIG"
  require_file "$BOOTSTRAP_FILE"
  require_file "$DEFAULT_PHPUNIT_CONFIG"
  [[ -n "$PHP_BIN" ]] || fail_self_test "PHP CLI is required"
  local compose_fake_dir="${tmp_dir}/compose-fake-bin"
  mkdir -p "$compose_fake_dir"
  cat >"${compose_fake_dir}/docker" <<'FAKE_COMPOSE'
#!/usr/bin/env bash
set -euo pipefail
[[ "${1:-}" == compose ]] || exit 90
shift
if [[ "${1:-}" == version ]]; then
  echo 'Docker Compose self-test shim'
  exit 0
fi
if [[ " ${*} " == *' config --quiet '* ]]; then
  [[ "${V27_MYSQL84_PROJECT:-}" == "${2:-}" && -n "${V27_MYSQL84_RUN_ID:-}" && -n "${V27_MYSQL84_DATABASE:-}" && -n "${V27_MYSQL84_USER:-}" && -n "${V27_MYSQL84_PASSWORD:-}" && -n "${V27_MYSQL84_ROOT_PASSWORD:-}" && -n "${V27_MYSQL84_IMAGE:-}" && -n "${V27_MYSQL84_VOLUME:-}" && -n "${V27_MYSQL84_NETWORK:-}" ]]
  exit
fi
if [[ " ${*} " == *' config --format json '* ]]; then
  "$V27_SELF_TEST_PHP" -r '
    $run = getenv("V27_MYSQL84_RUN_ID");
    $project = getenv("V27_MYSQL84_PROJECT");
    $database = getenv("V27_MYSQL84_DATABASE");
    $volume = getenv("V27_MYSQL84_VOLUME");
    $network = getenv("V27_MYSQL84_NETWORK");
    $image = getenv("V27_MYSQL84_IMAGE");
    $services = [];
    foreach (["mysql", "integration-test"] as $service) {
      $services[$service] = ["labels" => ["com.factoryhr.v27.run-id" => $run, "com.factoryhr.v27.project" => $project]];
    }
    $services["mysql"]["image"] = "mysql:8.4";
    $services["mysql"]["command"] = ["--default-time-zone=+00:00", "--transaction-isolation=REPEATABLE-READ"];
    $services["mysql"]["environment"]["MYSQL_DATABASE"] = $database;
    $services["integration-test"]["image"] = $image;
    $services["integration-test"]["build"]["dockerfile"] = "deploy/docker/php-test.Dockerfile";
    $services["integration-test"]["environment"]["DB_DATABASE"] = $database;
    $services["integration-test"]["environment"]["V27_MYSQL84_RUN_ID"] = $run;
    echo json_encode(["name" => $project, "services" => $services,
      "volumes" => ["mysql84-data" => ["name" => $volume]],
      "networks" => ["mysql84-test" => ["name" => $network, "internal" => true]]], JSON_THROW_ON_ERROR);
  '
  exit
fi
exit 91
FAKE_COMPOSE
  chmod +x "${compose_fake_dir}/docker"
  export V27_SELF_TEST_PHP="$PHP_BIN"
  PATH="${compose_fake_dir}:${PATH}"
  export PATH
  echo "PASS: required files and Docker-free Compose test shim are available"

  bash -n "$0" || fail_self_test "evidence runner has a shell syntax error"
  "$PHP_BIN" -l "$BOOTSTRAP_FILE" >/dev/null || fail_self_test "bootstrap.php has a PHP syntax error"
  "$PHP_BIN" -l "$SUPPORT_DIR/MySql84Environment.php" >/dev/null || fail_self_test "MySql84Environment.php has a PHP syntax error"
  "$PHP_BIN" -l "$SUPPORT_DIR/MySql84ConnectionTest.php" >/dev/null || fail_self_test "MySql84ConnectionTest.php has a PHP syntax error"
  echo "PASS: shell and PHP syntax checks"

  "$PHP_BIN" -r '
    $document = new DOMDocument();
    if (! $document->load($argv[1])) { exit(1); }
    $xpath = new DOMXPath($document);
    if ($xpath->query("/phpunit[@bootstrap=\"tests/Support/MySql84/bootstrap.php\"]")->length !== 1) { exit(2); }
    if ($xpath->query("//env[@name=\"DB_CONNECTION\" and @value=\"mysql\"]")->length !== 1) { exit(3); }
    if ($xpath->query("//testsuite[@name=\"MySql84\"]")->length !== 1) { exit(4); }
    if ($xpath->query("//testsuite[@name=\"Integration\"]")->length !== 1) { exit(5); }
    if ($xpath->query("//testsuite[@name=\"V27IamIntegration\"]")->length !== 1) { exit(7); }
    if ($xpath->query("//env[@name=\"DB_CONNECTION\" and @value=\"sqlite\"]")->length !== 0) { exit(6); }
  ' "$PHPUNIT_CONFIG" || fail_self_test "phpunit.mysql.xml does not declare the MySQL runner contract"
  grep -Fq '<env name="DB_CONNECTION" value="sqlite"/>' "$DEFAULT_PHPUNIT_CONFIG" \
    || fail_self_test "default SQLite phpunit.xml was not preserved"
  grep -Fq 'force="true"' "$PHPUNIT_CONFIG" \
    || fail_self_test "MySQL PHPUnit config must pin its static environment"
  grep -Fq 'tests/Support/MySql84' "$PHPUNIT_CONFIG" \
    || fail_self_test "MySQL PHPUnit config does not include the support test"
  echo "PASS: PHPUnit MySQL config and default SQLite config checks"

  grep -Fq 'FROM php:8.4-cli' "$DOCKERFILE" || fail_self_test "runner must use a PHP 8.4 CLI base"
  grep -Fq 'backend/composer.lock' "$DOCKERFILE" || fail_self_test "runner must copy the Composer lock file"
  grep -Fq 'composer install' "$DOCKERFILE" || fail_self_test "runner must install Composer dependencies"
  grep -Eq '^[[:space:]]*--no-dev([[:space:]]|$)' "$DOCKERFILE" && fail_self_test "runner must install development dependencies"
  for extension in pdo_mysql pdo_sqlite pcntl; do
    grep -Fq "$extension" "$DOCKERFILE" || fail_self_test "runner Dockerfile is missing extension $extension"
  done
  grep -Fq 'COPY --from=vendor --chown=app:app /app/backend/vendor ./vendor' "$DOCKERFILE" \
    || fail_self_test "runner must copy the Composer-installed vendor tree"
  echo "PASS: runner Dockerfile contract checks"
  grep -Fq 'GRANT SELECT ON performance_schema.data_lock_waits TO' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh"     || fail_self_test "observer grant for data_lock_waits is missing"
  grep -Fq 'GRANT SELECT ON performance_schema.data_locks TO' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh"     || fail_self_test "observer grant for data_locks is missing"
  grep -Fq 'GRANT SELECT ON performance_schema.threads TO' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh"     || fail_self_test "observer grant for threads is missing"
  if grep -Eq '^[[:space:]]*(GRANT[[:space:]]+[^#]*PROCESS)' "$REPO_ROOT/scripts/v27_mysql84_evidence.sh"; then
    fail_self_test "observer grant must not include PROCESS"
  fi
  echo "PASS: observer grants are limited to three Performance Schema SELECTs"

  grep -Fq 'mysql:8.4' "$COMPOSE_FILE" || fail_self_test "Compose file must pin MySQL 8.4"
  grep -Fq 'mysql84-data:/var/lib/mysql' "$COMPOSE_FILE" || fail_self_test "Compose file must use the dedicated test volume"
  if grep -Eq '^include:|^[[:space:]]+-[[:space:]]*(mysql-data|app-storage):' "$COMPOSE_FILE"; then
    fail_self_test "Compose file must not include or mount the business stack"
  fi
  if grep -Eiq '(MYSQL_DATABASE|DB_DATABASE)[[:space:]]*:[[:space:]]*.*factoryhr' "$COMPOSE_FILE"; then
    fail_self_test "Compose file must not reference the factoryhr database"
  fi
  grep -Fq -- '--default-time-zone=+00:00' "$COMPOSE_FILE" || fail_self_test "MySQL must default to UTC"
  grep -Fq -- '--transaction-isolation=REPEATABLE-READ' "$COMPOSE_FILE" || fail_self_test "MySQL must use REPEATABLE-READ"
  echo "PASS: Compose source contract checks"

  export V27_MYSQL84_RUN_ID='261202120000abcd1234ef56'
  export V27_MYSQL84_PROJECT="v27-iam-mysql84-${V27_MYSQL84_RUN_ID}"
  export V27_MYSQL84_DATABASE="v27_iam_mysql84_test_${V27_MYSQL84_RUN_ID}"
  export V27_MYSQL84_USER="v27u_${V27_MYSQL84_RUN_ID}"
  export V27_MYSQL84_PASSWORD="$(random_hex 16)"
  export V27_MYSQL84_ROOT_PASSWORD="$(random_hex 16)"
  export V27_MYSQL84_IMAGE="factoryhr/v27-mysql84-runner:${V27_MYSQL84_RUN_ID}"
  export V27_MYSQL84_NETWORK="v27-iam-mysql84-${V27_MYSQL84_RUN_ID}-net"
  export V27_MYSQL84_VOLUME="v27-iam-mysql84-${V27_MYSQL84_RUN_ID}-data"
  if env -u V27_MYSQL84_PROJECT docker compose -p "$V27_MYSQL84_PROJECT" -f "$COMPOSE_FILE" config --quiet >/dev/null 2>&1; then
    fail_self_test "docker compose config accepted a missing required run-scoped project"
  fi
  echo "PASS: compose config fails closed when required run-scoped environment is missing"

  config_json="$tmp_dir/compose.json"
  export COMPOSE_SELFTEST_CONFIG="$config_json"
  docker compose -p "$V27_MYSQL84_PROJECT" -f "$COMPOSE_FILE" config --quiet \
    || fail_self_test "docker compose config rejected the isolated stack"
  docker compose -p "$V27_MYSQL84_PROJECT" -f "$COMPOSE_FILE" config --format json >"$config_json" \
    || fail_self_test "docker compose config --format json failed"

  checker="$tmp_dir/check-compose.php"
  cat >"$checker" <<'PHP'
<?php
declare(strict_types=1);

$config = json_decode(file_get_contents($argv[1]), true, 512, JSON_THROW_ON_ERROR);
$project = $argv[2];
$database = $argv[3];
$runId = $argv[4];
$volume = $argv[5];
$network = $argv[6];
$image = $argv[7];

$services = array_keys($config['services'] ?? []);
sort($services);
if ($services !== ['integration-test', 'mysql']) { fwrite(STDERR, "unexpected services\n"); exit(1); }
$mysql = $config['services']['mysql'];
$runner = $config['services']['integration-test'];
if (($config['name'] ?? null) !== $project) { fwrite(STDERR, "unexpected project\n"); exit(2); }
if (($mysql['image'] ?? null) !== 'mysql:8.4') { fwrite(STDERR, "unexpected MySQL image\n"); exit(3); }
if (! empty($mysql['ports']) || ! empty($runner['ports'])) { fwrite(STDERR, "published ports are forbidden\n"); exit(4); }
if (($config['volumes']['mysql84-data']['name'] ?? null) !== $volume) { fwrite(STDERR, "unexpected volume\n"); exit(5); }
if (($config['networks']['mysql84-test']['name'] ?? null) !== $network) { fwrite(STDERR, "unexpected network\n"); exit(6); }
if (($config['networks']['mysql84-test']['internal'] ?? false) !== true) { fwrite(STDERR, "network must be internal\n"); exit(7); }
if (($runner['build']['dockerfile'] ?? null) !== 'deploy/docker/php-test.Dockerfile') { fwrite(STDERR, "unexpected Dockerfile\n"); exit(8); }
if (($runner['image'] ?? null) !== $image) { fwrite(STDERR, "unexpected runner image\n"); exit(9); }
if (($runner['environment']['DB_DATABASE'] ?? null) !== $database) { fwrite(STDERR, "unexpected runner DB\n"); exit(10); }
if (($runner['environment']['V27_MYSQL84_RUN_ID'] ?? null) !== $runId) { fwrite(STDERR, "unexpected runner run id\n"); exit(11); }
if (($mysql['environment']['MYSQL_DATABASE'] ?? null) !== $database) { fwrite(STDERR, "unexpected MySQL DB\n"); exit(12); }
if (array_search('--default-time-zone=+00:00', $mysql['command'], true) === false) { fwrite(STDERR, "UTC command argument missing\n"); exit(13); }
if (array_search('--transaction-isolation=REPEATABLE-READ', $mysql['command'], true) === false) { fwrite(STDERR, "isolation command argument missing\n"); exit(14); }
foreach (['mysql', 'integration-test'] as $service) {
    $labels = $config['services'][$service]['labels'] ?? [];
    if (($labels['com.factoryhr.v27.run-id'] ?? null) !== $runId) { fwrite(STDERR, "service run-id label missing\n"); exit(15); }
    if (($labels['com.factoryhr.v27.project'] ?? null) !== $project) { fwrite(STDERR, "service project label missing\n"); exit(16); }
}
if (str_contains($database, 'factoryhr') || ! str_starts_with($database, 'v27_iam_mysql84_test_')) { fwrite(STDERR, "unsafe database name\n"); exit(17); }
echo "PASS: normalized Compose services, images, labels, names, ports and MySQL flags\n";
PHP
  "$PHP_BIN" "$checker" "$config_json" "$V27_MYSQL84_PROJECT" "$V27_MYSQL84_DATABASE" "$V27_MYSQL84_RUN_ID" "$V27_MYSQL84_VOLUME" "$V27_MYSQL84_NETWORK" "$V27_MYSQL84_IMAGE" \
    || fail_self_test "normalized Compose contract check failed"

  guard_out="$tmp_dir/bootstrap-guard.log"
  if env -u V27_MYSQL84_RUN_ID "$PHP_BIN" "$BOOTSTRAP_FILE" >"$guard_out" 2>&1; then
    fail_self_test "bootstrap accepted a missing run id"
  fi
  grep -Fq 'V27_MYSQL84_RUN_ID' "$guard_out" || fail_self_test "bootstrap did not fail for the missing run id with the expected error"
  echo "PASS: bootstrap fails closed without a run id"

  if env \
      V27_MYSQL84_RUN_ID="$V27_MYSQL84_RUN_ID" \
      DB_DATABASE='factoryhr' \
      DB_CONNECTION='mysql' \
      DB_HOST='mysql' \
      DB_PORT='3306' \
      APP_TIMEZONE='UTC' \
      DB_USERNAME='guard-user' \
      DB_PASSWORD='guard-password' \
      "$PHP_BIN" "$BOOTSTRAP_FILE" >"$guard_out" 2>&1; then
    fail_self_test "bootstrap accepted the factoryhr database"
  fi
  grep -Fq 'database mismatch' "$guard_out" || fail_self_test "bootstrap did not reject the factoryhr database for the expected reason"
  echo "PASS: bootstrap fails closed for factoryhr"

  if env \
      V27_MYSQL84_RUN_ID="$V27_MYSQL84_RUN_ID" \
      DB_DATABASE="$V27_MYSQL84_DATABASE" \
      DB_CONNECTION='mysql' \
      DB_HOST='127.0.0.1' \
      DB_PORT='3306' \
      APP_TIMEZONE='UTC' \
      DB_USERNAME='guard-user' \
      DB_PASSWORD='guard-password' \
      "$PHP_BIN" "$BOOTSTRAP_FILE" >"$guard_out" 2>&1; then
    fail_self_test "bootstrap accepted a non-Compose database host"
  fi
  grep -Fq 'DB_HOST=mysql' "$guard_out" || fail_self_test "bootstrap did not reject the non-Compose database host for the expected reason"
  echo "PASS: bootstrap fails closed for non-Compose hosts"

  local guarded_bin="${tmp_dir}/guarded-bin"
  mkdir -p "$guarded_bin"
  cat >"${guarded_bin}/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
printf 'docker: command not found
' >&2
exit 127
FAKE_DOCKER
  chmod +x "${guarded_bin}/docker"
  local state=0
  PATH="${guarded_bin}:${PATH}" docker_resource_state volume test-volume >/dev/null 2>&1 || state=$?
  [[ "$state" -eq 2 ]] || fail_self_test "docker_resource_state treated command-not-found as absent"
  echo "PASS: docker resource query failure is not treated as absence"

  cat >"${guarded_bin}/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
printf 'Error response from daemon: get test-volume: no such volume
' >&2
exit 1
FAKE_DOCKER
  chmod +x "${guarded_bin}/docker"
  state=0
  PATH="${guarded_bin}:${PATH}" docker_resource_state volume test-volume >/dev/null 2>&1 || state=$?
  [[ "$state" -eq 1 ]] || fail_self_test "docker_resource_state did not recognize an explicit absent volume"
  echo "PASS: explicit absent volume is recognized without fail-open"

  cat >"${guarded_bin}/docker" <<'FAKE_DOCKER'
#!/usr/bin/env bash
printf 'Error response from daemon: network test-network not found
' >&2
exit 1
FAKE_DOCKER
  chmod +x "${guarded_bin}/docker"
  state=0
  PATH="${guarded_bin}:${PATH}" docker_resource_state network test-network >/dev/null 2>&1 || state=$?
  [[ "$state" -eq 1 ]] || fail_self_test "docker_resource_state did not recognize an explicit absent network"
  echo "PASS: explicit absent network is recognized without fail-open"

  trap - EXIT
  rm -rf "$SELF_TEST_TMP_DIR"
  echo "PASS: MySQL 8.4 harness self-test"
}

log() {
  printf '%s\n' "$*" | tee -a "$LOG"
}

section() {
  printf '\n######## %s ########\n' "$*" | tee -a "$LOG"
}

pass() {
  PASS_COUNT=$((PASS_COUNT + 1))
  log "PASS: $*"
}

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  log "FAIL: $*"
}

blocked() {
  BLOCKED_COUNT=$((BLOCKED_COUNT + 1))
  log "BLOCKED: $*"
}

note() {
  log "NOTE: $*"
}

compose() {
  docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "$@"
}

# Returns 0 when the exact resource exists, 1 when Docker positively reports
# absence, and 2 when the query itself failed. Cleanup must never infer absence
# from a daemon/CLI error.
docker_resource_state() {
  local kind="$1"
  shift
  local output
  if output="$(docker "$kind" inspect "$@" 2>&1)"; then
    return 0
  fi
  case "${kind}:${output}" in
    volume:*"No such volume"*|volume:*"no such volume"*|volume:*"volume "*" not found"*) return 1 ;;
    network:*"No such network"*|network:*"no such network"*|network:*"network "*" not found"*) return 1 ;;
    image:*"No such image"*|image:*"no such image"*|image:*"image "*" not found"*) return 1 ;;
    *) echo "$output" >&2; return 2 ;;
  esac
}


write_run_start_source_hashes() {
  local target="$1"
  {
    printf 'capture_point=run start before Docker availability checks, builds, or resource creation\n'
    printf 'path_format=repository-relative\n'
    (
      cd "$REPO_ROOT"
      sha256sum scripts/v27_mysql84_evidence.sh deploy/compose/mysql84-test.compose.yml deploy/docker/php-test.Dockerfile backend/phpunit.mysql.xml backend/tests/Support/MySql84/bootstrap.php
      sha256sum deploy/scripts/docker_up.sh deploy/scripts/lib/database_gate.sh deploy/scripts/lib/laravel_database_probe.php deploy/scripts/tests/docker_up_guard_test.sh
      find backend/tests/Support/MySql84 -maxdepth 1 -type f -name '*.php' -print0 | sort -z | xargs -0 sha256sum
      sha256sum backend/tests/Support/MySql84/v27-iam-expected-tests.json
      find backend/tests/Integration/IAM -maxdepth 1 -type f -name '*.php' -print0 | sort -z | xargs -0 sha256sum
      find backend/app -type f -name '*.php' -print0 | sort -z | xargs -0 sha256sum
      sha256sum backend/database/migrations/2026_12_02_000300_add_v27_iam_date_shadow_columns.php docs/openapi/iam.yaml docs/openapi/openapi.yaml
    )
  } >"$target"
}

cleanup_provenance_stage() {
  [[ -n "${PROVENANCE_TMP_DIR:-}" ]] || return 0
  local resolved repo_device stage_device
  resolved="$(realpath -- "$PROVENANCE_TMP_DIR" 2>/dev/null)" || {
    echo 'FAIL: unable to verify private provenance staging directory during cleanup' >&2
    return 1
  }
  [[ "$resolved" == "$PROVENANCE_TMP_DIR" && -d "$resolved" && ! -L "$resolved" && "$resolved" != / ]] || {
    echo 'FAIL: refusing unsafe provenance staging cleanup' >&2
    return 1
  }
  if [[ "$resolved" == "$REPO_ROOT" || "$resolved" == "$REPO_ROOT/"* ]]; then
    echo 'FAIL: refusing provenance staging cleanup inside the repository' >&2
    return 1
  fi
  rm -rf -- "$resolved"
  PROVENANCE_TMP_DIR=""
}

create_provenance_stage() {
  local repo_real parent stage_real repo_device stage_device
  repo_real="$(realpath -- "$REPO_ROOT")"
  parent="$(dirname -- "$repo_real")"
  PROVENANCE_TMP_DIR="$(mktemp -d "${parent}/.v27-iam-provenance.XXXXXXXXXX")"
  PROVENANCE_TMP_DIR="$(realpath -- "$PROVENANCE_TMP_DIR")"
  [[ -d "$PROVENANCE_TMP_DIR" && ! -L "$PROVENANCE_TMP_DIR" && "$PROVENANCE_TMP_DIR" != / ]] || {
    echo 'FAIL: private provenance staging directory is unavailable' >&2
    return 1
  }
  [[ "$PROVENANCE_TMP_DIR" != "$repo_real" && "$PROVENANCE_TMP_DIR" != "$repo_real/"* ]] || {
    echo 'FAIL: private provenance staging directory must be outside the repository' >&2
    return 1
  }
  repo_device="$(stat -c '%d' -- "$repo_real")"
  stage_device="$(stat -c '%d' -- "$PROVENANCE_TMP_DIR")"
  [[ "$repo_device" == "$stage_device" ]] || {
    echo 'FAIL: provenance staging and evidence must share a filesystem for atomic publication' >&2
    return 1
  }
  chmod 700 -- "$PROVENANCE_TMP_DIR"
}

prepare_run() {
  if [[ -z "$RUN_ID" ]]; then
    RUN_ID="$(random_hex 12)"
  fi
  if [[ ! "$RUN_ID" =~ ^[a-z0-9]{24,32}$ ]]; then
    echo "FAIL: run id must be 24-32 lowercase alphanumeric characters" >&2
    exit 2
  fi
  if [[ "$SUITE" != "V27IamIntegration" && "$SUITE" != "MySql84" ]]; then
    echo "FAIL: only V27IamIntegration and MySql84 suites are accepted" >&2
    exit 2
  fi

  PROJECT="v27-iam-mysql84-${RUN_ID}"
  DATABASE="v27_iam_mysql84_test_${RUN_ID}"
  MYSQL_USER="v27u_${RUN_ID}"
  VOLUME="v27-iam-mysql84-${RUN_ID}-data"
  NETWORK="v27-iam-mysql84-${RUN_ID}-net"
  IMAGE="factoryhr/v27-mysql84-runner:${RUN_ID}"
  EVIDENCE_DIR="${BASE_EVIDENCE_DIR}/${RUN_ID}"
  MYSQL_PASSWORD="$(random_hex 24)"
  MYSQL_ROOT_PASSWORD="$(random_hex 24)"
  # Test-only Laravel key for the isolated runner. The R07 HTTP entrypoints
  # encrypt MFA factor secrets, so the application needs a key. It is
  # generated per run and never leaves this disposable container.
  APP_KEY="base64:$(printf %s "$(random_hex 16)" | base64)"

  export V27_MYSQL84_RUN_ID="$RUN_ID"
  export V27_MYSQL84_PROJECT="$PROJECT"
  export V27_MYSQL84_DATABASE="$DATABASE"
  export V27_MYSQL84_USER="$MYSQL_USER"
  export V27_MYSQL84_PASSWORD="$MYSQL_PASSWORD"
  export V27_MYSQL84_ROOT_PASSWORD="$MYSQL_ROOT_PASSWORD"
  export V27_MYSQL84_IMAGE="$IMAGE"
  export V27_MYSQL84_NETWORK="$NETWORK"
  export V27_MYSQL84_VOLUME="$VOLUME"
  export V27_MYSQL84_APP_KEY="$APP_KEY"

  # Snapshot before creating even the evidence parent: fresh-run output must
  # not contaminate the provenance status or any selected source hash.
  create_provenance_stage
  # Keep direct calls under errexit/pipefail; conditional function calls could
  # disable errexit and conceal failed provenance or source hashing.
  capture_git_provenance "$REPO_ROOT" "${PROVENANCE_TMP_DIR}/git-provenance.txt"
  write_run_start_source_hashes "${PROVENANCE_TMP_DIR}/source-hashes.txt"

  mkdir -p "$BASE_EVIDENCE_DIR"
  if [[ -e "$EVIDENCE_DIR" ]]; then
    echo "FAIL: evidence directory already exists for run id ${RUN_ID}: ${EVIDENCE_DIR}" >&2
    exit 1
  fi
  mkdir "$EVIDENCE_DIR"
  mv -- "${PROVENANCE_TMP_DIR}/git-provenance.txt" "${EVIDENCE_DIR}/git-provenance.txt"
  mv -- "${PROVENANCE_TMP_DIR}/source-hashes.txt" "${EVIDENCE_DIR}/source-hashes.txt"
  cleanup_provenance_stage

  LOG="${EVIDENCE_DIR}/run.log"
  CLEANUP_LOG="${EVIDENCE_DIR}/cleanup.log"
  : >"$LOG"
  : >"$CLEANUP_LOG"
  SOURCE_HASHES="${EVIDENCE_DIR}/source-hashes.txt"
  RUN_INITIALIZED=1

  section "0. Run identity"
  note "run_id=${RUN_ID}"
  note "project=${PROJECT}"
  note "database=${DATABASE}"
  note "volume=${VOLUME}"
  note "network=${NETWORK}"
  note "image=${IMAGE}"
  note "suite=${SUITE}"
}

write_summary() {
  local exit_code="$1"
  {
    printf 'STATUS=%s\n' "$RUN_RESULT"
    printf 'EXIT_CODE=%s\n' "$exit_code"
    printf 'RUN_ID=%s\n' "$RUN_ID"
    printf 'PROJECT=%s\n' "$PROJECT"
    printf 'DATABASE=%s\n' "$DATABASE"
    printf 'VOLUME=%s\n' "$VOLUME"
    printf 'NETWORK=%s\n' "$NETWORK"
    printf 'IMAGE=%s\n' "$IMAGE"
    printf 'SUITE=%s\n' "$SUITE"
    printf 'HARNESS_PASS_COUNT=%s\n' "$PASS_COUNT"
    printf 'HARNESS_FAIL_COUNT=%s\n' "$FAIL_COUNT"
    printf 'HARNESS_BLOCKED_COUNT=%s\n' "$BLOCKED_COUNT"
    printf 'MYSQL_VERSION=%s\n' "$MYSQL_VERSION"
    printf 'MYSQL_DATABASE_SEEN=%s\n' "$MYSQL_DATABASE_SEEN"
    printf 'MYSQL_SESSION_TIME_ZONE=%s\n' "$MYSQL_SESSION_TIME_ZONE"
    printf 'MYSQL_TRANSACTION_ISOLATION=%s\n' "$MYSQL_TRANSACTION_ISOLATION"
    if [[ "$SUITE" == "V27IamIntegration" && -s "${EVIDENCE_DIR}/test-results.txt" ]]; then
      "$PHP_BIN" -r '
        $j = json_decode(file_get_contents($argv[1]), true, 32, JSON_THROW_ON_ERROR);
        foreach (["status" => "JUNIT_STATUS", "phase" => "RUNNER_PHASE", "phase_exit_code" => "PHASE_EXIT_CODE", "phpunit_ran" => "PHPUNIT_RAN", "phpunit_exit_code" => "PHPUNIT_EXIT_CODE", "tests" => "PHPUNIT_TESTS", "assertions" => "PHPUNIT_ASSERTIONS", "failures" => "PHPUNIT_FAILURES", "errors" => "PHPUNIT_ERRORS", "skipped" => "PHPUNIT_SKIPPED", "incomplete" => "PHPUNIT_INCOMPLETE", "skipped_or_incomplete" => "PHPUNIT_SKIPPED_OR_INCOMPLETE"] as $key => $label) {
          $value = $j[$key] ?? "NOT VERIFIED";
          if (is_bool($value)) $value = $value ? "true" : "false";
          echo $label."=".$value."\n";
        }
      ' "${EVIDENCE_DIR}/test-results.txt"
    else
      printf 'JUNIT_STATUS=%s\nPHPUNIT_RAN=%s\nPHPUNIT_EXIT_CODE=%s\nRUNNER_PHASE=%s\n' "$JUNIT_STATUS" "$PHPUNIT_RAN" "$PHPUNIT_EXIT_CODE" "$RUNNER_PHASE"
    fi
    printf 'TRANSPORT_STATUS=%s\n' "$TRANSPORT_STATUS"
    printf 'CLEANUP=%s\n' "$CLEANUP_RESULT"
  } >"${EVIDENCE_DIR}/summary.txt"
}

container_run_label() {
  local id="$1"
  docker inspect -f '{{ index .Config.Labels "com.factoryhr.v27.run-id" }}' "$id" 2>/dev/null || true
}

container_project_label() {
  local id="$1"
  docker inspect -f '{{ index .Config.Labels "com.factoryhr.v27.project" }}' "$id" 2>/dev/null || true
}

container_purpose_label() {
  local id="$1"
  docker inspect -f '{{ index .Config.Labels "com.factoryhr.v27.purpose" }}' "$id" 2>/dev/null || true
}

container_name() {
  local id="$1"
  docker inspect -f '{{.Name}}' "$id" 2>/dev/null | sed 's#^/##'
}

check_preflight_resources() {
  local conflicts=0

  section "1. Fail-closed resource preflight"
  {
    echo "project=${PROJECT}"
    echo "database=${DATABASE}"
    echo "volume=${VOLUME}"
    echo "network=${NETWORK}"
    echo "image=${IMAGE}"
    echo "--- containers with project label ---"
    docker ps -a --filter "label=com.docker.compose.project=${PROJECT}" --format '{{.Names}}\t{{.Label "com.factoryhr.v27.run-id"}}'
    echo "--- project-prefixed containers ---"
    docker ps -a --filter "name=^/${PROJECT}" --format '{{.Names}}\t{{.Label "com.factoryhr.v27.run-id"}}'
    echo "--- volumes with project label ---"
    docker volume ls --filter "label=com.docker.compose.project=${PROJECT}" --format '{{.Name}}\t{{.Label "com.factoryhr.v27.run-id"}}'
    echo "--- networks with project label ---"
    docker network ls --filter "label=com.docker.compose.project=${PROJECT}" --format '{{.Name}}\t{{.Label "com.factoryhr.v27.run-id"}}'
    echo "--- exact resource checks ---"
    for resource_kind in volume network image; do
      resource_name="$VOLUME"
      [[ "$resource_kind" == "network" ]] && resource_name="$NETWORK"
      [[ "$resource_kind" == "image" ]] && resource_name="$IMAGE"
      if docker_resource_state "$resource_kind" "$resource_name"; then
        echo "${resource_kind}: present ${resource_name}"
      else
        resource_state=$?
        if [[ "$resource_state" -eq 1 ]]; then
          echo "${resource_kind}: absent ${resource_name}"
        else
          echo "${resource_kind}: query-failed ${resource_name} (state=${resource_state})"
        fi
      fi
    done
  } >"${EVIDENCE_DIR}/preflight-resources.txt"

  local project_containers named_containers project_volumes project_networks state
  if ! project_containers="$(docker ps -aq --filter "label=com.docker.compose.project=${PROJECT}" 2>&1)"; then
    fail "Unable to query project containers; refusing to reuse or create resources: ${project_containers}"
    conflicts=1
    project_containers=''
  fi
  if [[ -n "$project_containers" ]]; then
    fail "Compose project already has containers: ${PROJECT}"
    conflicts=1
  fi
  if ! named_containers="$(docker ps -aq --filter "name=^/${PROJECT}" 2>&1)"; then
    fail "Unable to query project-prefixed containers; refusing to reuse or create resources: ${named_containers}"
    conflicts=1
    named_containers=''
  fi
  if [[ -n "$named_containers" ]]; then
    fail "Container name already uses run-scoped project prefix: ${PROJECT}"
    conflicts=1
  fi
  if ! project_volumes="$(docker volume ls -q --filter "label=com.docker.compose.project=${PROJECT}" 2>&1)"; then
    fail "Unable to query project volumes; refusing to reuse or create resources: ${project_volumes}"
    conflicts=1
    project_volumes=''
  fi
  if [[ -n "$project_volumes" ]]; then
    fail "Compose project already has volumes: ${PROJECT}"
    conflicts=1
  fi
  if docker_resource_state volume "$VOLUME"; then
    fail "Run-scoped volume already exists: ${VOLUME}"
    conflicts=1
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      fail "Unable to query run-scoped volume; refusing to reuse or create resources: ${VOLUME}"
      conflicts=1
    fi
  fi
  if ! project_networks="$(docker network ls -q --filter "label=com.docker.compose.project=${PROJECT}" 2>&1)"; then
    fail "Unable to query project networks; refusing to reuse or create resources: ${project_networks}"
    conflicts=1
    project_networks=''
  fi
  if [[ -n "$project_networks" ]]; then
    fail "Compose project already has networks: ${PROJECT}"
    conflicts=1
  fi
  if docker_resource_state network "$NETWORK"; then
    fail "Run-scoped network already exists: ${NETWORK}"
    conflicts=1
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      fail "Unable to query run-scoped network; refusing to reuse or create resources: ${NETWORK}"
      conflicts=1
    fi
  fi
  if docker_resource_state image "$IMAGE"; then
    fail "Run-scoped runner image already exists: ${IMAGE}"
    conflicts=1
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      fail "Unable to query run-scoped runner image; refusing to reuse or create resources: ${IMAGE}"
      conflicts=1
    fi
  fi

  if [[ "$conflicts" -ne 0 ]]; then
    fail "Refusing to reuse an existing project or resource; no stop/remove/down command was issued"
    return 1
  fi

  pass "No conflicting project, container, volume, network or image exists"
  compose config --quiet || {
    fail "docker compose config rejected the isolated stack"
    return 1
  }
  pass "docker compose config accepts the isolated stack"
}

wait_for_mysql_health() {
  local id="$1"
  local i status

  for ((i = 1; i <= 90; i++)); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || true)"
    case "$status" in
      healthy)
        pass "MySQL container became healthy"
        return 0
        ;;
      exited|dead)
        fail "MySQL container stopped before becoming healthy (status=${status})"
        return 1
        ;;
    esac
    sleep 2
  done
  fail "Timed out waiting for MySQL container health"
  return 1
}

verify_container_ownership() {
  local id="$1"
  local name run_label project_label purpose
  name="$(container_name "$id")"
  run_label="$(container_run_label "$id")"
  project_label="$(container_project_label "$id")"
  purpose="$(container_purpose_label "$id")"

  {
    echo "container=${name}"
    echo "run_id_label=${run_label}"
    echo "project_label=${project_label}"
    echo "purpose_label=${purpose}"
  } >>"${EVIDENCE_DIR}/resource-labels.txt"

  [[ "$name" == *"$RUN_ID"* ]] || { fail "Container name lacks run id: ${name}"; return 1; }
  [[ "$run_label" == "$RUN_ID" ]] || { fail "Container run-id label mismatch: ${name}"; return 1; }
  [[ "$project_label" == "$PROJECT" ]] || { fail "Container project label mismatch: ${name}"; return 1; }
  [[ "$purpose" == "mysql84-test" ]] || { fail "Container purpose label mismatch: ${name}"; return 1; }
  return 0
}

query_mysql_preflight() {
  local mysql_id output line version database tz isolation global_isolation table_count schemas schema
  mysql_id="$(compose ps -q mysql)"
  [[ -n "$mysql_id" ]] || { fail "Unable to resolve the run-scoped MySQL container"; return 1; }
  verify_container_ownership "$mysql_id" || return 1

  local sql
  sql="SELECT VERSION(), DATABASE(), @@session.time_zone, @@session.transaction_isolation, @@global.transaction_isolation;"
  sql+=" SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE();"
  sql+=" SELECT COALESCE(GROUP_CONCAT(schema_name ORDER BY schema_name), '') FROM information_schema.schemata WHERE schema_name NOT IN ('mysql','information_schema','performance_schema','sys');"

  if ! output="$(compose exec -T -e MYSQL_PWD="$MYSQL_PASSWORD" mysql \
      mysql --protocol=TCP -h 127.0.0.1 -u "$MYSQL_USER" --batch --skip-column-names --raw "$DATABASE" -e "$sql" 2>>"$LOG")"; then
    fail "Unable to execute the MySQL 8.4 identity/isolation preflight query"
    return 1
  fi

  printf '%s\n' "$output" >"${EVIDENCE_DIR}/mysql-preflight.txt"
  log "MySQL preflight output:"
  printf '%s\n' "$output" | tee -a "$LOG"

  {
    IFS=$'\t' read -r version database tz isolation global_isolation <<<"$(printf '%s\n' "$output" | sed -n '1p')"
    table_count="$(printf '%s\n' "$output" | sed -n '2p')"
    schemas="$(printf '%s\n' "$output" | sed -n '3p')"
  }

  [[ "$version" =~ ^8\.4\.[0-9]+ ]] || { fail "Expected MySQL 8.4.x, got ${version:-<empty>}"; return 1; }
  [[ "$database" == "$DATABASE" ]] || { fail "Connected database ${database:-<empty>} does not match ${DATABASE}"; return 1; }
  case "${tz^^}" in
    UTC|+00:00) ;;
    *) fail "Expected UTC session time zone, got ${tz:-<empty>}"; return 1 ;;
  esac
  [[ "$isolation" == "REPEATABLE-READ" ]] || { fail "Expected session REPEATABLE-READ, got ${isolation:-<empty>}"; return 1; }
  [[ "$global_isolation" == "REPEATABLE-READ" ]] || { fail "Expected global REPEATABLE-READ, got ${global_isolation:-<empty>}"; return 1; }
  [[ "$table_count" == "0" ]] || { fail "Expected an empty test schema before migrations, found ${table_count:-<empty>} table(s)"; return 1; }

  IFS=',' read -r -a schema_list <<<"$schemas"
  for schema in "${schema_list[@]}"; do
    [[ -z "$schema" || "$schema" == "$DATABASE" ]] && continue
    fail "Unexpected non-system schema visible to the isolated runner: ${schema}"
    return 1
  done

  MYSQL_VERSION="$version"
  MYSQL_DATABASE_SEEN="$database"
  MYSQL_SESSION_TIME_ZONE="$tz"
  MYSQL_TRANSACTION_ISOLATION="$isolation"
  pass "MySQL is ${version}, database is ${database}, session time zone is ${tz}, isolation is ${isolation}"
  pass "Test schema was empty before migrations (information_schema table count = 0)"

  if compose exec -T -e MYSQL_PWD="$MYSQL_PASSWORD" mysql \
      mysql --protocol=TCP -h 127.0.0.1 -u "$MYSQL_USER" --batch --skip-column-names \
      --database=factoryhr -e "SELECT 1" >"${EVIDENCE_DIR}/factoryhr-denied.txt" 2>&1; then
    fail "App user unexpectedly connected to the factoryhr database"
    return 1
  fi
  pass "App user cannot connect to factoryhr; isolated test database is the only accessible schema"
}

cleanup_resources() {
  local validation_failed=0
  local ids_output volumes_output networks_output post_ids_output
  local id name run_label project_label purpose state
  local ids=() volumes=() networks=()

  section "Cleanup" >>"$CLEANUP_LOG"
  if [[ "$RUN_STARTED_CREATION" -ne 1 ]]; then
    CLEANUP_RESULT="NOT RUN (no resources were created by this invocation)"
    printf 'NOT RUN: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
    return 0
  fi

  if ! ids_output="$(docker ps -aq --filter "label=com.docker.compose.project=${PROJECT}" 2>&1)"; then
    printf 'FAIL: unable to query project containers during cleanup: %s\n' "$ids_output" >>"$CLEANUP_LOG"
    validation_failed=1
    ids_output=''
  fi
  while IFS= read -r id; do
    [[ -z "$id" ]] && continue
    ids+=("$id")
  done <<<"$ids_output"

  for id in "${ids[@]}"; do
    if ! name="$(container_name "$id")"; then
      name="UNKNOWN"
      validation_failed=1
    fi
    if ! run_label="$(container_run_label "$id")"; then
      run_label="UNREADABLE"
      validation_failed=1
    fi
    if ! project_label="$(container_project_label "$id")"; then
      project_label="UNREADABLE"
      validation_failed=1
    fi
    if ! purpose="$(container_purpose_label "$id")"; then
      purpose="UNREADABLE"
      validation_failed=1
    fi
    printf 'container=%s run_id=%s project=%s purpose=%s\n' "$name" "$run_label" "$project_label" "$purpose" >>"$CLEANUP_LOG"
    if [[ "$name" != *"$RUN_ID"* || "$run_label" != "$RUN_ID" || "$project_label" != "$PROJECT" || "$purpose" != "mysql84-test" ]]; then
      validation_failed=1
    fi
  done

  if ! volumes_output="$(docker volume ls -q --filter "label=com.docker.compose.project=${PROJECT}" 2>&1)"; then
    printf 'FAIL: unable to query project volumes during cleanup: %s\n' "$volumes_output" >>"$CLEANUP_LOG"
    validation_failed=1
    volumes_output=''
  fi
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    volumes+=("$name")
  done <<<"$volumes_output"

  for name in "${volumes[@]}"; do
    if ! run_label="$(docker volume inspect -f '{{ index .Labels "com.factoryhr.v27.run-id" }}' "$name" 2>&1)"; then
      run_label="UNREADABLE"
      validation_failed=1
    fi
    if ! project_label="$(docker volume inspect -f '{{ index .Labels "com.factoryhr.v27.project" }}' "$name" 2>&1)"; then
      project_label="UNREADABLE"
      validation_failed=1
    fi
    if ! purpose="$(docker volume inspect -f '{{ index .Labels "com.factoryhr.v27.purpose" }}' "$name" 2>&1)"; then
      purpose="UNREADABLE"
      validation_failed=1
    fi
    printf 'volume=%s run_id=%s project=%s purpose=%s\n' "$name" "$run_label" "$project_label" "$purpose" >>"$CLEANUP_LOG"
    if [[ "$name" != "$VOLUME" || "$run_label" != "$RUN_ID" || "$project_label" != "$PROJECT" || "$purpose" != "mysql84-test" ]]; then
      validation_failed=1
    fi
  done

  if docker_resource_state volume "$VOLUME"; then
    if [[ " ${volumes[*]:-} " != *" $VOLUME "* ]]; then
      printf 'volume=%s exists but was absent from the project-labelled query\n' "$VOLUME" >>"$CLEANUP_LOG"
      validation_failed=1
    fi
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      printf 'FAIL: unable to verify exact run-scoped volume during cleanup: %s\n' "$VOLUME" >>"$CLEANUP_LOG"
      validation_failed=1
    fi
  fi

  if ! networks_output="$(docker network ls --filter "label=com.docker.compose.project=${PROJECT}" --format '{{.Name}}' 2>&1)"; then
    printf 'FAIL: unable to query project networks during cleanup: %s\n' "$networks_output" >>"$CLEANUP_LOG"
    validation_failed=1
    networks_output=''
  fi
  while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    networks+=("$name")
  done <<<"$networks_output"

  for name in "${networks[@]}"; do
    if ! run_label="$(docker network inspect -f '{{ index .Labels "com.factoryhr.v27.run-id" }}' "$name" 2>&1)"; then
      run_label="UNREADABLE"
      validation_failed=1
    fi
    if ! project_label="$(docker network inspect -f '{{ index .Labels "com.factoryhr.v27.project" }}' "$name" 2>&1)"; then
      project_label="UNREADABLE"
      validation_failed=1
    fi
    if ! purpose="$(docker network inspect -f '{{ index .Labels "com.factoryhr.v27.purpose" }}' "$name" 2>&1)"; then
      purpose="UNREADABLE"
      validation_failed=1
    fi
    printf 'network=%s run_id=%s project=%s purpose=%s\n' "$name" "$run_label" "$project_label" "$purpose" >>"$CLEANUP_LOG"
    if [[ "$name" != "$NETWORK" || "$run_label" != "$RUN_ID" || "$project_label" != "$PROJECT" || "$purpose" != "mysql84-test" ]]; then
      validation_failed=1
    fi
  done

  if docker_resource_state network "$NETWORK"; then
    if [[ " ${networks[*]:-} " != *" $NETWORK "* ]]; then
      printf 'network=%s exists but was absent from the project-labelled query\n' "$NETWORK" >>"$CLEANUP_LOG"
      validation_failed=1
    fi
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      printf 'FAIL: unable to verify exact run-scoped network during cleanup: %s\n' "$NETWORK" >>"$CLEANUP_LOG"
      validation_failed=1
    fi
  fi

  if [[ "$validation_failed" -ne 0 ]]; then
    CLEANUP_RESULT="REFUSED (resource ownership could not be fully verified for run id ${RUN_ID})"
    printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
    return 1
  fi

  if [[ ${#ids[@]} -gt 0 || ${#volumes[@]} -gt 0 || ${#networks[@]} -gt 0 ]]; then
    if compose down -v --remove-orphans >>"$CLEANUP_LOG" 2>&1; then
      printf 'PASS: docker compose down -v completed\n' >>"$CLEANUP_LOG"
    else
      CLEANUP_RESULT="FAIL (docker compose down -v failed)"
      printf 'FAIL: docker compose down -v failed\n' >>"$CLEANUP_LOG"
      return 1
    fi
  fi

  if ! post_ids_output="$(docker ps -aq --filter "label=com.docker.compose.project=${PROJECT}" 2>&1)"; then
    CLEANUP_RESULT="FAIL (unable to verify post-cleanup containers)"
    printf 'FAIL: %s: %s\n' "$CLEANUP_RESULT" "$post_ids_output" >>"$CLEANUP_LOG"
    return 1
  fi
  if [[ -n "$post_ids_output" ]]; then
    CLEANUP_RESULT="FAIL (run-scoped containers survived compose down)"
    printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
    return 1
  fi

  if docker_resource_state volume "$VOLUME"; then
    CLEANUP_RESULT="FAIL (run-scoped volume survived compose down)"
    printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
    return 1
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      CLEANUP_RESULT="FAIL (unable to verify run-scoped volume removal)"
      printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
      return 1
    fi
  fi

  if docker_resource_state network "$NETWORK"; then
    CLEANUP_RESULT="FAIL (run-scoped network survived compose down)"
    printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
    return 1
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      CLEANUP_RESULT="FAIL (unable to verify run-scoped network removal)"
      printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
      return 1
    fi
  fi

  if docker_resource_state image "$IMAGE"; then
    if ! run_label="$(docker image inspect -f '{{ index .Config.Labels "com.factoryhr.v27.run-id" }}' "$IMAGE" 2>&1)"; then
      CLEANUP_RESULT="REFUSED (runner image ownership label unreadable)"
      printf 'FAIL: %s: %s\n' "$CLEANUP_RESULT" "$run_label" >>"$CLEANUP_LOG"
      return 1
    fi
    if ! project_label="$(docker image inspect -f '{{ index .Config.Labels "com.factoryhr.v27.project" }}' "$IMAGE" 2>&1)"; then
      CLEANUP_RESULT="REFUSED (runner image project label unreadable)"
      printf 'FAIL: %s: %s\n' "$CLEANUP_RESULT" "$project_label" >>"$CLEANUP_LOG"
      return 1
    fi
    if ! purpose="$(docker image inspect -f '{{ index .Config.Labels "com.factoryhr.v27.purpose" }}' "$IMAGE" 2>&1)"; then
      CLEANUP_RESULT="REFUSED (runner image purpose label unreadable)"
      printf 'FAIL: %s: %s\n' "$CLEANUP_RESULT" "$purpose" >>"$CLEANUP_LOG"
      return 1
    fi
    printf 'image=%s run_id=%s project=%s purpose=%s\n' "$IMAGE" "$run_label" "$project_label" "$purpose" >>"$CLEANUP_LOG"
    if [[ "$IMAGE" != *"$RUN_ID"* || "$run_label" != "$RUN_ID" || "$project_label" != "$PROJECT" || "$purpose" != "mysql84-test" ]]; then
      CLEANUP_RESULT="REFUSED (runner image ownership label or name did not match run id ${RUN_ID})"
      printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
      return 1
    fi
    if docker image rm "$IMAGE" >>"$CLEANUP_LOG" 2>&1; then
      printf 'PASS: run-scoped runner image removed\n' >>"$CLEANUP_LOG"
    else
      CLEANUP_RESULT="FAIL (run-scoped runner image could not be removed)"
      printf 'FAIL: runner image removal failed\n' >>"$CLEANUP_LOG"
      return 1
    fi
  else
    state=$?
    if [[ "$state" -ne 1 ]]; then
      CLEANUP_RESULT="FAIL (unable to verify run-scoped runner image absence)"
      printf 'FAIL: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
      return 1
    fi
  fi

  CLEANUP_RESULT="PASS (containers, network, volume and runner image verified/removed by run-scoped ownership)"
  printf 'PASS: %s\n' "$CLEANUP_RESULT" >>"$CLEANUP_LOG"
  return 0
}

finish() {
  local incoming_code="$?"
  trap - EXIT INT TERM
  set +e

  if [[ -n "${PROVENANCE_TMP_DIR:-}" ]]; then
    if ! cleanup_provenance_stage; then
      echo 'FAIL: private provenance staging cleanup failed' >&2
      incoming_code=1
    fi
  fi
  if [[ "${RUN_INITIALIZED:-0}" -ne 1 ]]; then
    echo 'FINAL: FAIL (run was not initialised; no evidence was written)' >&2
    exit "$incoming_code"
  fi

  if [[ "$incoming_code" -ne 0 ]]; then
    if [[ "$BLOCKED_COUNT" -gt 0 ]]; then
      RUN_RESULT="BLOCKED"
    else
      RUN_RESULT="FAIL"
    fi
  elif [[ "$FAIL_COUNT" -gt 0 ]]; then
    RUN_RESULT="FAIL"
  elif [[ "$BLOCKED_COUNT" -gt 0 ]]; then
    RUN_RESULT="BLOCKED"
  else
    RUN_RESULT="PASS"
  fi

  if [[ "$RUN_STARTED_CREATION" -eq 1 ]]; then
    if ! cleanup_resources; then
      FAIL_COUNT=$((FAIL_COUNT + 1))
      RUN_RESULT="FAIL"
      printf '\nCLEANUP FAILED. Inspect %s and remove only manually verified run-scoped resources.\n' "$CLEANUP_LOG" | tee -a "$LOG"
    fi
  else
    CLEANUP_RESULT="NOT RUN (preflight refused before resource creation)"
  fi

  if [[ "$RUN_RESULT" == "PASS" && "$incoming_code" -ne 0 ]]; then
    RUN_RESULT="FAIL"
  fi
  if [[ "$RUN_RESULT" == "BLOCKED" ]]; then
    incoming_code=3
  elif [[ "$RUN_RESULT" == "FAIL" ]]; then
    incoming_code=1
  else
    incoming_code=0
  fi

  write_summary "$incoming_code"
  printf '\nFINAL: %s\n' "$RUN_RESULT" | tee -a "$LOG"
  printf 'Evidence: %s\n' "$EVIDENCE_DIR" | tee -a "$LOG"
  exit "$incoming_code"
}

if [[ "$SELF_TEST_PROVENANCE" -eq 1 ]]; then
  run_provenance_self_test
  exit 0
fi

if [[ "$SELF_TEST_PROBE" -eq 1 ]]; then
  run_probe_self_test
  exit 0
fi

if [[ "$SELF_TEST_JUNIT" -eq 1 ]]; then
  run_junit_self_test
  exit 0
fi

if [[ "$SELF_TEST" -eq 1 ]]; then
  run_self_test
  exit 0
fi

trap finish EXIT INT TERM

[[ -n "$PHP_BIN" ]] || { echo "FAIL: PHP CLI is required" >&2; exit 2; }
prepare_run

section "Environment / Docker availability"
if ! docker info >"${EVIDENCE_DIR}/docker-info.txt" 2>&1; then
  blocked "Docker daemon is unavailable; no resources were created"
  exit 3
fi
pass "Docker daemon is available"

check_preflight_resources || exit 1

RUN_STARTED_CREATION=1
section "2. Build PHP 8.4 integration runner"
if ! compose build integration-test 2>&1 | tee -a "$LOG"; then
  fail "PHP 8.4 integration runner build failed"
  exit 1
fi
pass "PHP 8.4 integration runner image built"

section "3. Start isolated MySQL 8.4"
if ! compose up -d mysql 2>&1 | tee -a "$LOG"; then
  fail "MySQL 8.4 container failed to start"
  exit 1
fi
pass "MySQL 8.4 container started"

MYSQL_CONTAINER_ID="$(compose ps -q mysql)"
if [[ -z "$MYSQL_CONTAINER_ID" ]]; then
  fail "Unable to resolve MySQL container after startup"
  exit 1
fi
verify_container_ownership "$MYSQL_CONTAINER_ID" || exit 1
wait_for_mysql_health "$MYSQL_CONTAINER_ID" || exit 1

grant_observer_permissions() {
  local sql
  # The application account must be able to read lock metadata from the three
  # Performance Schema tables. This is SELECT only: no PROCESS, no SUPER, and
  # it is granted exclusively to the disposable run-scoped account.
  sql="GRANT SELECT ON performance_schema.data_lock_waits TO '${MYSQL_USER}'@'%';"
  sql+="GRANT SELECT ON performance_schema.data_locks TO '${MYSQL_USER}'@'%';"
  sql+="GRANT SELECT ON performance_schema.threads TO '${MYSQL_USER}'@'%';"

  if ! compose exec -T -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql \
      mysql --protocol=TCP -h 127.0.0.1 -uroot --batch --skip-column-names \
      -e "$sql" >>"$LOG" 2>&1; then
    fail "Unable to grant run-scoped observer SELECT permissions"
    return 1
  fi

  if ! compose exec -T -e MYSQL_PWD="$MYSQL_PASSWORD" mysql \
      mysql --protocol=TCP -h 127.0.0.1 -u "$MYSQL_USER" --batch --skip-column-names \
      "$DATABASE" \
      -e "SELECT COUNT(*) AS waits FROM performance_schema.data_lock_waits; SELECT COUNT(*) AS locks FROM performance_schema.data_locks; SELECT COUNT(*) AS threads FROM performance_schema.threads;" \
      >"${EVIDENCE_DIR}/observer-preflight.txt" 2>>"$LOG"; then
    fail "Run-scoped app account cannot read the Performance Schema observer tables"
    return 1
  fi

  if grep -Fq 'ERROR ' "${EVIDENCE_DIR}/observer-preflight.txt"; then
    fail "Observer preflight returned an error despite success exit"
    return 1
  fi

  pass "Run-scoped app account can read the observer tables with SELECT only (no PROCESS)"
}

section "4. MySQL identity, UTC and isolation preflight"
query_mysql_preflight || exit 1
grant_observer_permissions || exit 1

run_real_database_gate() {
  local mode="$1"
  local expected_status="$2"
  local log_name="$3"
  local output status

  set +e
  output="$(
    exec 2>&1
    set +e
    # shellcheck source=../deploy/scripts/lib/common.sh
    source "${REPO_ROOT}/deploy/scripts/lib/common.sh"
    # shellcheck source=../deploy/scripts/lib/database_gate.sh
    source "${REPO_ROOT}/deploy/scripts/lib/database_gate.sh"
    compose() { database_gate_runner_compose "$@"; }
    export -f database_gate_runner_compose
    export COMPOSE_FILE PROJECT REPO_ROOT
    MYSQL_ROOT_PASSWORD="$V27_MYSQL84_ROOT_PASSWORD"
    gate_status=0
    database_gate_preflight "$DATABASE" || gate_status=$?
    if [[ "$gate_status" -eq 0 && "$mode" == fresh ]]; then
      database_gate_verify_laravel_target "$DATABASE" "$DATABASE_GATE_SERVER_UUID" || gate_status=$?
    fi
    printf 'GATE_STATUS=%s\n' "$gate_status"
    printf 'GATE_RESULT=%s\n' "${DATABASE_GATE_RESULT:-UNKNOWN}"
    exit "$gate_status"
  )" 2>&1
  status=$?
  set -e

  printf '%s\n' "$output" >"${EVIDENCE_DIR}/${log_name}"
  printf 'exit=%s expected=%s\n' "$status" "$expected_status" >>"${EVIDENCE_DIR}/${log_name}"

  if [[ "$status" -ne "$expected_status" ]]; then
    fail "Real MySQL database gate ${mode} expectation failed (exit=${status}, expected=${expected_status})"
    return 1
  fi

  if [[ "$mode" == "fresh" ]]; then
    grep -Fq 'GATE_RESULT=FRESH_EMPTY' "${EVIDENCE_DIR}/${log_name}" \
      || { fail "Real MySQL fresh database gate did not prove FRESH_EMPTY"; return 1; }
  else
    grep -Fq 'existing or partially initialised' "${EVIDENCE_DIR}/${log_name}" \
      || { fail "Real MySQL existing database gate did not reject the migrated schema"; return 1; }
  fi

  if [[ "$mode" == fresh ]]; then
    pass "Real Laravel write-PDO probe matched the run-scoped MySQL target (integration-test image only)"
  fi
  pass "Real MySQL database gate ${mode} returned the expected fail-closed result"
}

run_real_database_gate fresh 0 database-gate-fresh.log

section "5. Migrations and PHPUnit ${SUITE} suite in runner"
RUNNER_IMAGE_ID="$(docker image inspect -f '{{.Id}}' "$IMAGE" 2>/dev/null)" || {
  fail "Unable to record the built runner image identity"
  exit 1
}
[[ "$RUNNER_IMAGE_ID" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  fail "Built runner image identity has an unexpected format"
  exit 1
}
{
  printf 'run_id=%s\n' "$RUN_ID"
  printf 'image=%s\n' "$IMAGE"
  printf 'image_id=%s\n' "$RUNNER_IMAGE_ID"
} >>"$SOURCE_HASHES"
pass "Recorded built runner image identity in ${SOURCE_HASHES}"
RUNNER_LOG="${EVIDENCE_DIR}/runner.log"
TEST_RESULTS="${EVIDENCE_DIR}/test-results.txt"
: >"$RUNNER_LOG"
: >"$TEST_RESULTS"
RUNNER_COMMAND="$(build_runner_command)"
set +e
compose run --rm --no-deps -T integration-test bash -lc "$RUNNER_COMMAND" runner "$SUITE" "$RUN_ID" 2>&1 | tee -a "$LOG" "$RUNNER_LOG"
RUNNER_STATUS="${PIPESTATUS[0]}"
set -e
if [[ "$SUITE" == "V27IamIntegration" ]]; then
  set +e
  "$PHP_BIN" "$SUPPORT_DIR/verify_junit.php" --transport "$RUNNER_LOG" "$RUN_ID" "$RUNNER_STATUS" >"$TEST_RESULTS"
  TRANSPORT_STATUS=$?
  set -e
  if [[ "$TRANSPORT_STATUS" -ne 0 ]]; then
    JUNIT_STATUS="FAIL"
    fail "JUnit identity or execution gate rejected suite (runner exit=${RUNNER_STATUS})"
    exit 1
  fi
  JUNIT_STATUS="PASS"
  PHPUNIT_RAN="true"
  PHPUNIT_EXIT_CODE="0"
  RUNNER_PHASE="complete"
  pass "PHPUnit V27IamIntegration passed exact identity and result verification (36 expected cases)"
else
  printf 'schema_version=1\nstatus=INFRA_ONLY\nsuite=MySql84\nrunner_exit_code=%s\nIAM_ACCEPTANCE=NOT RUN\n' "$RUNNER_STATUS" >"$TEST_RESULTS"
  JUNIT_STATUS="NOT APPLICABLE (infra only)"
  PHPUNIT_RAN="unknown"
  PHPUNIT_EXIT_CODE="NOT CLAIMED"
  RUNNER_PHASE="INFRA_ONLY"
  [[ "$RUNNER_STATUS" -eq 0 ]] || { fail "MySql84 infrastructure suite failed (exit ${RUNNER_STATUS})"; exit 1; }
  pass "MySql84 infrastructure suite passed; IAM acceptance is not claimed"
fi

run_real_database_gate existing 2 database-gate-existing.log

section "6. Final ownership and isolation checks"
NETWORK_CONTAINER_OUTPUT=''
if ! NETWORK_CONTAINER_OUTPUT="$(docker ps -q --filter "network=${NETWORK}" 2>&1)"; then
  fail "Unable to query containers on the isolated network; ownership is unverified: ${NETWORK_CONTAINER_OUTPUT}"
  exit 1
fi
NETWORK_CONTAINER_IDS=()
while IFS= read -r network_container_id; do
  [[ -z "$network_container_id" ]] && continue
  NETWORK_CONTAINER_IDS+=("$network_container_id")
done <<<"$NETWORK_CONTAINER_OUTPUT"
if [[ ${#NETWORK_CONTAINER_IDS[@]} -eq 0 ]]; then
  fail "No run-scoped MySQL container was found on the isolated network"
  exit 1
fi
for network_container_id in "${NETWORK_CONTAINER_IDS[@]}"; do
  verify_container_ownership "$network_container_id" || exit 1
done
pass "Only label- and run-id-verified containers are present on the isolated network"

if [[ "$FAIL_COUNT" -eq 0 ]]; then
  pass "MySQL 8.4 isolation acceptance completed"
fi
