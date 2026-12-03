#!/usr/bin/env bash
# Git provenance regressions; use temporary repositories, never the real runner.
set -euo pipefail
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
RUNNER="${REPO_ROOT}/scripts/v27_mysql84_evidence.sh"

fail_test() {
  printf 'FAIL: %s\n' "$*" >&2
  exit 1
}

tmp_dir="$(mktemp -d)"
tmp_dir="$(realpath -- "$tmp_dir")"
[[ -d "$tmp_dir" && ! -L "$tmp_dir" && "$tmp_dir" != / ]] || exit 1
trap '[[ "$(realpath -- "$tmp_dir")" == "$tmp_dir" && ! -L "$tmp_dir" ]] && rm -rf -- "$tmp_dir"' EXIT

# Extract definitions only. A missing boundary must fail RED before source, and
# cannot fall through to Docker/DB/resource creation even if dispatch regresses.
awk '
  $0 == "if [[ \"$SELF_TEST_PROVENANCE\" -eq 1 ]]; then" { found = 1; exit }
  { print }
  END { if (!found) exit 1 }
' "$RUNNER" >"$tmp_dir/runner-functions.sh" \
  || fail_test 'provenance dispatch boundary missing; refusing normal runner entry'
# shellcheck source=/dev/null
source "$tmp_dir/runner-functions.sh"
docker() { fail_test 'Docker is forbidden in provenance regressions'; }
export -f docker fail_test
run_provenance_self_test

repo="$tmp_dir/prepared-run"
mkdir "$repo"
git -C "$repo" init -q -b provenance-test
git -C "$repo" config core.autocrlf false
git -C "$repo" config user.email test@example.invalid
git -C "$repo" config user.name 'Synthetic Test'
# Synthetic source fixtures let preparation exercise the real selected hashes.
while IFS= read -r path; do
  mkdir -p "$(dirname -- "$repo/$path")"
  printf 'synthetic source fixture: %s\n' "$path" >"$repo/$path"
done <<'SOURCE_PATHS'
scripts/v27_mysql84_evidence.sh
deploy/compose/mysql84-test.compose.yml
deploy/docker/php-test.Dockerfile
backend/phpunit.mysql.xml
backend/tests/Support/MySql84/bootstrap.php
deploy/scripts/docker_up.sh
deploy/scripts/lib/database_gate.sh
deploy/scripts/lib/laravel_database_probe.php
deploy/scripts/tests/docker_up_guard_test.sh
backend/tests/Support/MySql84/v27-iam-expected-tests.json
backend/tests/Integration/IAM/SyntheticTest.php
backend/app/Synthetic.php
backend/database/migrations/2026_12_02_000300_add_v27_iam_date_shadow_columns.php
docs/openapi/iam.yaml
docs/openapi/openapi.yaml
SOURCE_PATHS
# Commit only the disposable fixture, never the working repository.
git -C "$repo" add .
git -C "$repo" commit -qm baseline
[[ -z "$(git -C "$repo" status --porcelain=v1 --untracked-files=all)" ]] \
  || fail_test 'prepared-run fixture must start clean'

# Observe source-hash timing without replacing the real hashing implementation.
eval "$(declare -f write_run_start_source_hashes | sed '1s/write_run_start_source_hashes/write_actual_source_hashes/')"
write_run_start_source_hashes() {
  if [[ -e "$EVIDENCE_DIR" ]]; then
    printf 'after evidence output\n' >"$tmp_dir/hash-capture-point"
  else
    printf 'before evidence output\n' >"$tmp_dir/hash-capture-point"
  fi
  write_actual_source_hashes "$@"
}
REPO_ROOT="$repo"
BASE_EVIDENCE_DIR="$repo/evidence/v27-iam-mysql84"
RUN_ID='0123456789abcdef01234567'
SUITE=V27IamIntegration
prepare_run >"$tmp_dir/prepare.log"
manifest="$EVIDENCE_DIR/git-provenance.txt"
[[ "$PROVENANCE_WORKTREE_STATE" == CLEAN_COMMIT ]] \
  || fail_test "prepared run must snapshot CLEAN_COMMIT before its own output; got $PROVENANCE_WORKTREE_STATE"
grep -Fqx 'untracked_nonignored_path_count=0' "$manifest" \
  || fail_test 'prepared run counted its own evidence as untracked'
grep -Fq 'worktree_state=CLEAN_COMMIT' "$manifest" \
  || fail_test 'prepared-run manifest did not preserve clean run-start state'
[[ "$(cat "$tmp_dir/hash-capture-point")" == 'before evidence output' ]] \
  || fail_test 'selected sources were hashed after evidence creation'
expected_hash="$(sha256sum "$repo/backend/app/Synthetic.php" | awk '{print $1}')"
grep -F "$expected_hash" "$SOURCE_HASHES" | grep -Fq 'backend/app/Synthetic.php' \
  || { cat "$SOURCE_HASHES" >&2; fail_test 'prepared run did not capture the selected source hash'; }
! grep -Eq 'run\.log|cleanup\.log|git-provenance\.txt' "$SOURCE_HASHES" \
  || fail_test 'selected hashes included generated evidence'
[[ -s "$LOG" && -f "$CLEANUP_LOG" ]] || fail_test 'run logs were not published after capture'
echo 'PASS: prepared in-repository run artifacts snapshot CLEAN_COMMIT before own output and selected hashes'

manifest_hash="$(sha256sum "$manifest" | awk '{print $1}')"
source_hash="$(sha256sum "$SOURCE_HASHES" | awk '{print $1}')"
head_at_start="$PROVENANCE_HEAD"
branch_at_start="$PROVENANCE_BRANCH"
printf 'later source mutation\n' >>"$repo/backend/app/Synthetic.php"
note 'later run output' >"$tmp_dir/later.log"
write_summary 0
[[ "$PROVENANCE_WORKTREE_STATE" == CLEAN_COMMIT && "$PROVENANCE_HEAD" == "$head_at_start" && "$PROVENANCE_BRANCH" == "$branch_at_start" ]] \
  || fail_test 'later manifest writing rewrote in-memory run-start provenance'
[[ "$(sha256sum "$manifest" | awk '{print $1}')" == "$manifest_hash" ]] \
  || fail_test 'later manifest writing rewrote persisted run-start provenance'
[[ "$(sha256sum "$SOURCE_HASHES" | awk '{print $1}')" == "$source_hash" ]] \
  || fail_test 'later manifest writing rehashed changed sources'
! grep -Fq "$tmp_dir" "$manifest" "$SOURCE_HASHES" \
  || fail_test 'provenance persisted an absolute temporary path'
! grep -Fq "$MYSQL_PASSWORD" "$manifest" "$SOURCE_HASHES" \
  || fail_test 'provenance persisted an app credential'
! grep -Fq "$MYSQL_ROOT_PASSWORD" "$manifest" "$SOURCE_HASHES" \
  || fail_test 'provenance persisted a root credential'
echo 'PASS: later summary/log writing preserves run-start provenance and source hashes without private paths or credentials'
