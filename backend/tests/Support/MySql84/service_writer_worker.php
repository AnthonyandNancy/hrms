<?php

declare(strict_types=1);

/**
 * R07 service-writer worker.
 *
 * Runs one production write entrypoint in its own process and its own MySQL
 * connection, then pauses at the exact point where the `roles` row lock is
 * held so the parent test can observe a real InnoDB wait from a second
 * connection. Progress is reported through the RoleLockBarrier filesystem
 * protocol; the parent never guesses from timings.
 */

use App\Modules\IAM\Services\RoleAdminService;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\Support\MySql84\RoleLockBarrier;

require __DIR__.'/../../../vendor/autoload.php';

$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$payloadPath = $argv[1] ?? '';
$payload = is_file($payloadPath)
    ? json_decode((string) file_get_contents($payloadPath), true, 512, JSON_THROW_ON_ERROR)
    : [];

$barrier = (string) ($payload['barrier'] ?? '');
$slot = (string) ($payload['slot'] ?? 'writer');
$role = (string) ($payload['role'] ?? '');
$action = (string) ($payload['action'] ?? '');
$roleCode = (string) ($payload['role_code'] ?? '');

try {
    if ($barrier === '' || ! is_dir($barrier) || ! is_writable($barrier)) {
        throw new RuntimeException('R07 worker requires an existing writable barrier directory.');
    }

    if (! in_array($role, ['writer', 'deleter'], true)) {
        throw new RuntimeException('R07 worker role must be writer or deleter.');
    }

    $httpActions = ['http_replace', 'workflow_create', 'notice_create', 'patch_expiry', 'replace_bindings', 'replace_members', 'delete_http'];
    if (! in_array($action, [...$httpActions, 'cli_bind', 'delete'], true)) {
        throw new RuntimeException('Unknown R07 worker action.');
    }

    if ($role === 'deleter' && ! in_array($action, ['delete', 'delete_http'], true)) {
        throw new RuntimeException('R07 deleter must use the delete action.');
    }

    if ($role === 'writer' && $action === 'delete') {
        throw new RuntimeException('R07 writer must use a production write action.');
    }

    if ($roleCode === '') {
        throw new RuntimeException('R07 worker requires a role code.');
    }

    $connectionId = (int) DB::connection()->getPdo()->query('SELECT CONNECTION_ID()')->fetchColumn();

    RoleLockBarrier::announce($barrier, $slot.'.ready', [
        'connection_id' => $connectionId,
        'action' => $action,
    ]);

    // Both roles take the same `roles` row lock. QueryExecuted fires only after
    // the locking statement has completed, i.e. while the transaction owns the
    // lock, so pausing there keeps a real InnoDB lock open for observation.
    $captured = false;

    DB::listen(function (QueryExecuted $query) use (&$captured, $barrier, $slot, $roleCode, $action, $connectionId): void {
        if ($captured) {
            return;
        }

        if (! locks_roles_row($query, $roleCode)) {
            return;
        }

        $captured = true;

        RoleLockBarrier::announce($barrier, $slot.'.locked', [
            'connection_id' => $connectionId,
            'role_code' => $roleCode,
            'action' => $action,
        ]);

        RoleLockBarrier::waitFor($barrier, 'release', 40.0);
    });

    // For the CLI pair the command opens and closes its own transaction, so a
    // QueryExecuted pause cannot hold the row. Open an explicit outer
    // transaction that takes the same `roles` row lock, publish it, and keep it
    // open until the parent releases; the command's own transaction then nests
    // as a savepoint inside it.
    if (($payload['hold'] ?? '') === 'explicit') {
        DB::beginTransaction();

        $held = DB::table('roles')->where('code', $roleCode)->lockForUpdate()->first();

        if ($held === null) {
            throw new RuntimeException('R07 explicit hold found no role row to lock.');
        }

        RoleLockBarrier::announce($barrier, $slot.'.locked', [
            'connection_id' => $connectionId,
            'role_code' => $roleCode,
            'action' => $action,
        ]);

        RoleLockBarrier::waitFor($barrier, 'release', 40.0);
        DB::commit();
    }

    $result = match ($action) {
        'cli_bind' => run_cli_bind($payload),
        'http_replace' => run_http_replace($app, $payload),
        'workflow_create' => run_workflow_create($app, $payload),
        'notice_create' => run_notice_create($app, $payload),
        'patch_expiry', 'replace_bindings', 'replace_members' => run_iam_mutation($app, $payload),
        'delete_http' => run_iam_mutation($app, $payload),
        'delete' => run_delete($app, $payload),
    };

    if (in_array($action, $httpActions, true) && $result['status'] >= 400) {
        RoleLockBarrier::announce($barrier, $slot.'.result', [
            'ok' => false,
            'status' => $result['status'],
            'reason' => $result['body']['data']['reason'] ?? null,
            'code' => $result['body']['code'] ?? null,
        ]);
        exit(1);
    }

    RoleLockBarrier::announce($barrier, $slot.'.result', ['ok' => true, 'result' => $result]);
    exit(0);
} catch (Throwable $exception) {
    $detail = [
        'ok' => false,
        'class' => $exception::class,
        'error' => $exception->getMessage(),
        'reason' => method_exists($exception, 'details')
            ? ($exception->details()['reason'] ?? null)
            : null,
    ];

    fwrite(STDERR, json_encode($detail, JSON_THROW_ON_ERROR)."\n");

    if ($barrier !== '' && is_dir($barrier) && in_array($role, ['writer', 'deleter'], true)) {
        try {
            RoleLockBarrier::announce($barrier, $slot.'.result', $detail);
        } catch (Throwable) {
            // The result file is best-effort; stderr already carries the detail.
        }
    }

    exit(1);
}

/**
 * @param  array<string, mixed>  $payload
 * @return array{status: int, body: array<string, mixed>}
 */
function run_iam_mutation(Application $app, array $payload): array
{
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);
    $role = (string) $payload['role_code'];
    $data = (array) ($payload['data'] ?? []);
    $key = (string) $payload['marker'];

    return match ((string) $payload['action']) {
        'patch_expiry' => $client->patch('/v1/roles/'.$role, $data, $auth['cookie'], $auth['csrf'], $key, true),
        'delete_http' => $client->delete('/v1/roles/'.$role, $auth['cookie'], $auth['csrf'], 'delete-'.$key, true),
        'replace_bindings' => $client->put('/v1/users/'.(int) $payload['target_user_id'].'/role-bindings', $data, $auth['cookie'], $auth['csrf'], $key, true),
        'replace_members' => $client->post('/v1/roles/'.$role.'/member-changes', $data, $auth['cookie'], $auth['csrf'], $key, true),
        default => throw new RuntimeException('Unknown IAM mutation worker action.'),
    };
}

/**
 * Matches only a real `roles` row lock for the target code.
 *
 * The table name is quoted (backticks on MySQL, double quotes on SQLite), so
 * match on the quoted form instead of a loose substring that would also hit
 * `user_roles`.
 */
function locks_roles_row(QueryExecuted $query, string $roleCode): bool
{
    $sql = strtolower((string) preg_replace('/\s+/', ' ', $query->sql));

    $fromRoles = str_contains($sql, 'from `roles`') || str_contains($sql, 'from "roles"');

    if (! $fromRoles || ! str_contains($sql, 'for update')) {
        return false;
    }

    foreach ($query->bindings as $binding) {
        if (is_string($binding) && strtoupper($binding) === strtoupper($roleCode)) {
            return true;
        }
    }

    return false;
}

/**
 * @param  array<string, mixed>  $payload
 * @return array<string, mixed>
 */
function run_cli_bind(array $payload): array
{
    $status = Artisan::call('iam:bind-role', [
        '--user' => (int) $payload['target_user_id'],
        '--role' => (string) $payload['role_code'],
    ]);
    $output = trim(Artisan::output());

    if ($status !== 0) {
        throw new RuntimeException('CLI bind-role rejected the role: '.$output);
    }

    return ['status' => $status, 'output' => $output];
}

/**
 * @param  array<string, mixed>  $payload
 * @return array<string, mixed>
 */
function run_http_replace(Application $app, array $payload): array
{
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);

    return $client->put('/v1/users/'.(int) $payload['target_user_id'].'/role-bindings', [
        'expected_version' => (int) $payload['expected_version'],
        'catalog_version' => (int) $payload['catalog_version'],
        'bindings' => [[
            'role_code' => (string) $payload['role_code'],
            'parameters' => [],
            'valid_from' => (string) $payload['business_date'],
            'valid_to' => null,
        ]],
        'reason' => 'Synthetic R07 real HTTP replacement',
    ], $auth['cookie'], $auth['csrf'], 'r07-http-'.(string) $payload['marker'], allowErrorResponse: true);
}

/**
 * @param  array<string, mixed>  $payload
 * @return array<string, mixed>
 */
function run_workflow_create(Application $app, array $payload): array
{
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);

    return $client->post('/v1/workflow/templates', [
        'code' => (string) $payload['marker'],
        'name' => 'Synthetic R07 workflow template',
        'version' => 1,
        'status' => 'PUBLISHED',
        'definition' => [
            'nodes' => [
                ['key' => 'start', 'name' => 'Start', 'type' => 'START', 'sequence' => 1],
                [
                    'key' => 'approval',
                    'name' => 'Role approval',
                    'type' => 'APPROVAL',
                    'sequence' => 2,
                    'assignee_rule' => ['type' => 'ROLE', 'role_code' => (string) $payload['role_code']],
                    'required_count' => 1,
                ],
                ['key' => 'end', 'name' => 'End', 'type' => 'END', 'sequence' => 3],
            ],
            'effects' => [],
        ],
    ], $auth['cookie'], $auth['csrf'], 'r07-workflow-'.(string) $payload['marker'], allowErrorResponse: true);
}

/**
 * @param  array<string, mixed>  $payload
 * @return array<string, mixed>
 */
function run_notice_create(Application $app, array $payload): array
{
    $client = new RealEntrypointClient($app);
    $auth = $client->login((string) $payload['username'], (string) $payload['password']);
    $client->stepUp($auth['cookie'], $auth['csrf']);

    return $client->post('/v1/engagement/notices', [
        'title' => (string) $payload['marker'],
        'body' => 'Synthetic R07 notice role audience.',
        'audience' => 'ROLE',
        'roleCodes' => [(string) $payload['role_code']],
        'publishAt' => (string) $payload['business_date'].'T00:00:00Z',
        'business_date' => (string) $payload['business_date'],
        // R07 measures the audience-resolution role lock, not the approval
        // workflow. Submitting for approval would add an unrelated role-binding
        // preflight that rejects synthetic roles.
        'approval_required' => false,
    ], $auth['cookie'], $auth['csrf'], 'r07-notice-'.(string) $payload['marker'], allowErrorResponse: true);
}

/**
 * @param  array<string, mixed>  $payload
 * @return array<string, mixed>
 */
function run_delete(Application $app, array $payload): array
{
    // RoleAdminService::delete() owns its transaction and takes the role row
    // lock inside it; the DB listener above holds that transaction open.
    return $app->make(RoleAdminService::class)->delete((string) $payload['role_code']);
}
