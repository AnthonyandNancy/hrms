<?php

declare(strict_types=1);

namespace Tests\Unit\MySql84;

use PHPUnit\Framework\TestCase;
use RuntimeException;
use Tests\Support\MySql84\RealEntrypointClient;

/**
 * The R07 workers must reach production routes as an authenticated browser
 * would. A client that skips the session/CSRF/MFA handshake would prove
 * nothing about the real entrypoint, so unauthenticated dispatch is refused.
 */
final class RealEntrypointClientTest extends TestCase
{
    public function test_rejects_dispatch_without_an_authenticated_session(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('authenticated session');

        $client = new RealEntrypointClient(require __DIR__.'/../../../bootstrap/app.php');
        $client->put('/v1/users/1/role-bindings', [], '', '');
    }

    public function test_rejects_post_without_an_authenticated_session(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('authenticated session');

        $client = new RealEntrypointClient(require __DIR__.'/../../../bootstrap/app.php');
        $client->post('/v1/engagement/notices', [], '', '');
    }
}
