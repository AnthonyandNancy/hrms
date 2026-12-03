<?php

declare(strict_types=1);

use App\Modules\Engagement\Services\NoticeService;
use App\Modules\IAM\Auth\AuthenticatedPrincipal;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Modules\Workflow\Services\TemplateService;
use App\Shared\Authorization\Authorizer;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Tests\Support\AllowAllAuthorizer;

require __DIR__.'/../../../vendor/autoload.php';

$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$payloadPath = $argv[1] ?? '';
$payload = is_file($payloadPath)
    ? json_decode((string) file_get_contents($payloadPath), true, 512, JSON_THROW_ON_ERROR)
    : [];

try {
    $result = match ((string) ($payload['action'] ?? '')) {
        'cli_bind' => (static function () use ($payload): array {
            $status = Artisan::call('iam:bind-role', [
                '--user' => (int) $payload['user_id'],
                '--role' => (string) $payload['role_code'],
            ]);

            $output = Artisan::output();
            if ($status !== 0) {
                throw new RuntimeException(trim($output) !== '' ? trim($output) : 'CLI bind-role failed.');
            }

            return ['artisan_status' => $status, 'output' => $output];
        })(),
        'workflow_create' => (static function () use ($payload, $app): array {
            $template = $app->make(TemplateService::class)->create((int) $payload['actor_user_id'], [
                'code' => (string) $payload['marker'],
                'name' => 'Synthetic concurrent role template',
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
            ]);

            return ['template_id' => (int) $template->id];
        })(),
        'notice_create' => (static function () use ($payload, $app): array {
            $app->instance(Authorizer::class, new AllowAllAuthorizer);
            $principal = new AuthenticatedPrincipal(
                userId: (int) $payload['actor_user_id'],
                employmentId: null,
                authVersion: (int) $payload['auth_version'],
                privileged: false,
                mfa: true,
            );
            $notice = $app->make(NoticeService::class)->create($principal, [
                'title' => (string) $payload['marker'],
                'body' => 'Synthetic concurrent role audience notice.',
                'audience' => 'ROLE',
                'roleCodes' => [(string) $payload['role_code']],
                'publishAt' => '2026-12-01T00:00:00Z',
                'approval_required' => true,
            ], '2026-12-01');

            return ['notice_id' => (int) $notice['id']];
        })(),
        'http_replace' => (static function () use ($payload, $app): array {
            $result = $app->make(UserRoleBindingService::class)->replace(
                userId: (int) $payload['user_id'],
                expectedVersion: (int) $payload['expected_version'],
                catalogVersion: (int) $payload['catalog_version'],
                bindings: [[
                    'role_code' => (string) $payload['role_code'],
                    'valid_from' => '2026-12-01',
                    'valid_to' => null,
                    'parameters' => [],
                ]],
                reason: 'Synthetic MySQL HTTP assignment concurrency writer.',
                actorUserId: (int) $payload['actor_user_id'],
                request: Request::create('/v1/users/'.$payload['user_id'].'/role-bindings', 'PUT'),
            );

            return ['auth_version' => (int) $result['auth_version']];
        })(),
        default => throw new RuntimeException('Unknown service writer action.'),
    };

    fwrite(STDOUT, json_encode(['ok' => true, 'result' => $result], JSON_THROW_ON_ERROR)."\n");
    exit(0);
} catch (Throwable $exception) {
    fwrite(STDOUT, json_encode([
        'ok' => false,
        'error' => $exception->getMessage(),
        'class' => $exception::class,
    ], JSON_THROW_ON_ERROR)."\n");
    exit(1);
}
