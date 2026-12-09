#!/usr/bin/env bash
# Fail when the PHP service containers do not run identical application code.
#
# php-app serves requests while php-worker and php-scheduler consume queues and
# timers. Rebuilding only php-app leaves the workers on an older image, which
# silently changes business results (observed: exports truncated from 18 rows
# to 1 row with no error). This check makes that drift loud.
set -euo pipefail

compose_file="${COMPOSE_FILE:-deploy/compose/docker-compose.yml}"
services=(php-app php-worker php-scheduler)
probe_paths=(
  "app/Modules/IAM/Auth/CapabilityAuthorizer.php"
  "app/Modules/People/Queries/AsOfEmployeeQuery.php"
  "app/Modules/Reporting/Services/ExportService.php"
)

declare -A digests=()
failed=0

for service in "${services[@]}"; do
  container="$(docker compose -f "$compose_file" ps -q "$service" 2>/dev/null || true)"

  if [[ -z "$container" ]]; then
    echo "SKIP  $service (not running)" >&2
    continue
  fi

  combined=""
  for path in "${probe_paths[@]}"; do
    # MSYS_NO_PATHCONV keeps Git Bash on Windows from rewriting the absolute
    # container path into a host path.
    sum="$(MSYS_NO_PATHCONV=1 docker exec "$container" sha256sum "/var/www/html/backend/$path" 2>/dev/null | awk '{print $1}')"

    if [[ -z "$sum" ]]; then
      echo "FAIL  $service cannot read $path" >&2
      failed=1
      continue
    fi

    combined+="$path:$sum;"
  done

  digests["$service"]="$combined"
done

mapfile -t names < <(printf '%s\n' "${!digests[@]}" | sort)

if (( ${#names[@]} < 2 )); then
  echo "SKIP  fewer than two PHP services are running; parity not checked"
  exit 0
fi

reference_name="${names[0]}"

for name in "${names[@]}"; do
  if [[ "${digests[$name]}" != "${digests[$reference_name]}" ]]; then
    echo "FAIL  $name code differs from $reference_name" >&2
    failed=1
  fi
done

if (( failed != 0 )); then
  echo "" >&2
  echo "Rebuild every PHP service together, e.g.:" >&2
  echo "  docker compose -f $compose_file build php-app php-worker php-scheduler" >&2
  echo "  docker compose -f $compose_file up -d php-app php-worker php-scheduler" >&2
  exit 1
fi

echo "OK    php-app, php-worker and php-scheduler run identical application code"
