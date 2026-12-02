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

usage() {
  cat <<'USAGE'
Usage: scripts/v27_mysql84_evidence.sh [--self-test] [--run-id ID] [--suite NAME]

  --self-test      Validate the static MySQL 8.4 harness without Docker resources.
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

run_self_test() {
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
  command -v docker >/dev/null || fail_self_test "docker CLI is required"
  docker compose version >/dev/null || fail_self_test "docker compose is required"
  echo "PASS: required files and CLI tools are present"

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


prepare_run() {
  if [[ -z "$RUN_ID" ]]; then
    RUN_ID="$(random_hex 12)"
  fi
  if [[ ! "$RUN_ID" =~ ^[a-z0-9]{24,32}$ ]]; then
    echo "FAIL: run id must be 24-32 lowercase alphanumeric characters" >&2
    exit 2
  fi
  if [[ ! "$SUITE" =~ ^[A-Za-z0-9_-]+$ ]]; then
    echo "FAIL: suite name contains unsupported characters" >&2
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

  export V27_MYSQL84_RUN_ID="$RUN_ID"
  export V27_MYSQL84_PROJECT="$PROJECT"
  export V27_MYSQL84_DATABASE="$DATABASE"
  export V27_MYSQL84_USER="$MYSQL_USER"
  export V27_MYSQL84_PASSWORD="$MYSQL_PASSWORD"
  export V27_MYSQL84_ROOT_PASSWORD="$MYSQL_ROOT_PASSWORD"
  export V27_MYSQL84_IMAGE="$IMAGE"
  export V27_MYSQL84_NETWORK="$NETWORK"
  export V27_MYSQL84_VOLUME="$VOLUME"

  mkdir -p "$BASE_EVIDENCE_DIR"
  if [[ -e "$EVIDENCE_DIR" ]]; then
    echo "FAIL: evidence directory already exists for run id ${RUN_ID}: ${EVIDENCE_DIR}" >&2
    exit 1
  fi
  mkdir "$EVIDENCE_DIR"
  RUN_INITIALIZED=1
  LOG="${EVIDENCE_DIR}/run.log"
  CLEANUP_LOG="${EVIDENCE_DIR}/cleanup.log"
  : >"$LOG"
  : >"$CLEANUP_LOG"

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

section "4. MySQL identity, UTC and isolation preflight"
query_mysql_preflight || exit 1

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
    compose() { docker compose -p "$PROJECT" -f "$COMPOSE_FILE" "$@"; }
    MYSQL_ROOT_PASSWORD="$V27_MYSQL84_ROOT_PASSWORD"
    gate_status=0
    database_gate_preflight "$DATABASE" || gate_status=$?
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

  pass "Real MySQL database gate ${mode} returned the expected fail-closed result"
}

run_real_database_gate fresh 0 database-gate-fresh.log

section "5. Migrations and PHPUnit ${SUITE} suite in runner"
SOURCE_HASHES="${EVIDENCE_DIR}/source-hashes.txt"
{
  echo "run_id=${RUN_ID}"
  echo "image=${IMAGE}"
  echo "image_id=$(docker image inspect -f '{{.Id}}' "$IMAGE" 2>&1)"
  sha256sum "$0" "$COMPOSE_FILE" "$DOCKERFILE" "$PHPUNIT_CONFIG" "$BOOTSTRAP_FILE"
  sha256sum "$REPO_ROOT/deploy/scripts/docker_up.sh" "$REPO_ROOT/deploy/scripts/lib/database_gate.sh" "$REPO_ROOT/deploy/scripts/tests/docker_up_guard_test.sh"
  find "$SUPPORT_DIR" -maxdepth 1 -type f -name '*.php' -print0 | sort -z | xargs -0 sha256sum
  find "$REPO_ROOT/backend/tests/Integration/IAM" -maxdepth 1 -type f -name '*.php' -print0 | sort -z | xargs -0 sha256sum
  find "$REPO_ROOT/backend/app" -type f -name '*.php' -print0 | sort -z | xargs -0 sha256sum
  sha256sum "$REPO_ROOT/backend/database/migrations/2026_12_02_000300_add_v27_iam_date_shadow_columns.php"
  sha256sum "$REPO_ROOT/docs/openapi/iam.yaml" "$REPO_ROOT/docs/openapi/openapi.yaml"
} >"$SOURCE_HASHES"
pass "Recorded runner image and source hashes in ${SOURCE_HASHES}"
RUNNER_COMMAND="set -euo pipefail
php -r 'echo \"PHP_VERSION=\".PHP_VERSION.\"\\n\"; foreach ([\"pdo_mysql\",\"pdo_sqlite\",\"pcntl\"] as \$extension) { if (! extension_loaded(\$extension)) { fwrite(STDERR, \"missing extension: \".\$extension.\"\\n\"); exit(1); } echo \"EXTENSION_\".strtoupper(\$extension).\"=loaded\\n\"; }'
php tests/Support/MySql84/bootstrap.php
php artisan migrate --force
vendor/bin/phpunit -c phpunit.mysql.xml --testsuite '${SUITE}'"
RUNNER_LOG="${EVIDENCE_DIR}/runner.log"
: >"$RUNNER_LOG"
set +e
compose run --rm --no-deps -T integration-test bash -lc "$RUNNER_COMMAND" 2>&1 | tee -a "$LOG" "$RUNNER_LOG"
RUNNER_STATUS="${PIPESTATUS[0]}"
set -e
if [[ "$RUNNER_STATUS" -ne 0 ]]; then
  fail "Migration or PHPUnit ${SUITE} suite failed in the MySQL 8.4 runner (exit ${RUNNER_STATUS})"
  exit 1
fi
pass "Migrations and PHPUnit ${SUITE} suite passed in the MySQL 8.4 runner"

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
