<?php

declare(strict_types=1);

use Tests\Support\MySql84\MySql84Environment;

require __DIR__.'/../../../vendor/autoload.php';

/** @param array<string, mixed> $payload */
function respond(array $payload): void
{
    fwrite(STDOUT, json_encode($payload, JSON_THROW_ON_ERROR)."\n");
    fflush(STDOUT);
}

$pdo = MySql84Environment::connect();
$lockedRole = null;

while (($line = fgets(STDIN)) !== false) {
    $command = json_decode(trim($line), true, 512, JSON_THROW_ON_ERROR);

    try {
        switch ((string) ($command['cmd'] ?? '')) {
            case 'begin':
                $pdo->beginTransaction();
                respond(['ok' => true, 'phase' => 'begun']);
                break;

            case 'lock_role':
                $roleCode = (string) ($command['role'] ?? '');
                respond(['ok' => true, 'phase' => 'attempting']);
                $statement = $pdo->prepare('SELECT code FROM roles WHERE code = ? FOR UPDATE');
                $statement->execute([$roleCode]);
                $lockedRole = $statement->fetchColumn();
                $lockedRole = $lockedRole === false ? null : (string) $lockedRole;
                respond(['ok' => true, 'phase' => 'locked', 'locked' => $lockedRole !== null]);
                break;

            case 'insert_user_role':
                if ($lockedRole !== (string) ($command['role'] ?? '')) {
                    throw new RuntimeException('Writer must hold the matching role lock.');
                }
                $pdo->prepare(
                    'INSERT INTO user_roles '
                    .'(binding_key, user_id, role_code, valid_from, valid_to, granted_by, reason, auth_version, state, row_version, created_at, updated_at) '
                    .'VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?, 1, NOW(), NOW())',
                )->execute([
                    substr(strtoupper(hash('sha256', (string) ($command['marker'] ?? 'synthetic'))), 0, 26),
                    (int) ($command['user_id'] ?? 1),
                    $lockedRole,
                    '2026-12-01 00:00:00',
                    null,
                    'Synthetic MySQL concurrency writer',
                    'ACTIVE',
                ]);
                respond(['ok' => true, 'phase' => 'inserted']);
                break;

            case 'insert_workflow_ref':
                if ($lockedRole !== (string) ($command['role'] ?? '')) {
                    throw new RuntimeException('Writer must hold the matching role lock.');
                }
                $pdo->prepare(
                    'INSERT INTO workflow_templates (code, name, version, status, definition_json, created_at) VALUES (?, ?, 1, ?, ?, NOW())',
                )->execute([
                    (string) ($command['marker'] ?? ''),
                    'Synthetic concurrent workflow',
                    'PUBLISHED',
                    json_encode([
                        'nodes' => [[
                            'key' => 'approval',
                            'type' => 'APPROVAL',
                            'assignee_rule' => ['type' => 'ROLE', 'role_code' => $lockedRole],
                        ]],
                    ], JSON_THROW_ON_ERROR),
                ]);
                respond(['ok' => true, 'phase' => 'inserted']);
                break;

            case 'insert_notice_ref':
                if ($lockedRole !== (string) ($command['role'] ?? '')) {
                    throw new RuntimeException('Writer must hold the matching role lock.');
                }
                $pdo->prepare(
                    'INSERT INTO notices '
                    .'(title, body, audience_json, publish_at, created_by, status, requires_ack, audience_count, created_at, updated_at) '
                    .'VALUES (?, ?, ?, NOW(), 1, ?, 0, 0, NOW(), NOW())',
                )->execute([
                    (string) ($command['marker'] ?? ''),
                    'Synthetic concurrent notice',
                    json_encode(['type' => 'ROLE', 'label' => 'Synthetic roles', 'role_codes' => [$lockedRole]], JSON_THROW_ON_ERROR),
                    'DRAFT',
                ]);
                respond(['ok' => true, 'phase' => 'inserted']);
                break;

            case 'count_refs':
                $roleCode = (string) ($command['role'] ?? '');
                $counts = [
                    'user_roles' => (int) $pdo->query(
                        'SELECT COUNT(*) FROM user_roles WHERE role_code = '.$pdo->quote($roleCode),
                    )->fetchColumn(),
                    'workflow' => (int) $pdo->query(
                        'SELECT COUNT(*) FROM workflow_templates WHERE JSON_SEARCH(definition_json, \'one\', '.$pdo->quote($roleCode).') IS NOT NULL',
                    )->fetchColumn(),
                    'notices' => (int) $pdo->query(
                        'SELECT COUNT(*) FROM notices WHERE JSON_SEARCH(audience_json, \'one\', '.$pdo->quote($roleCode).') IS NOT NULL',
                    )->fetchColumn(),
                ];
                respond(['ok' => true, 'phase' => 'counted', 'references' => $counts]);
                break;

            case 'delete_role':
                if ($lockedRole !== (string) ($command['role'] ?? '')) {
                    throw new RuntimeException('Deleter must hold the matching role lock.');
                }
                $pdo->prepare('DELETE FROM roles WHERE code = ?')->execute([$lockedRole]);
                respond(['ok' => true, 'phase' => 'deleted']);
                break;

            case 'commit':
                $pdo->commit();
                respond(['ok' => true, 'phase' => 'committed']);
                break;

            case 'rollback':
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                respond(['ok' => true, 'phase' => 'rolled_back']);
                break;

            default:
                throw new RuntimeException('Unknown concurrency worker command.');
        }
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        respond(['ok' => false, 'phase' => 'failed', 'error' => $exception->getMessage()]);
    }
}
