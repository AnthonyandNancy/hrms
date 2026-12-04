<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\AuthenticatesRequests;
use Tests\Support\MySql84\RealEntrypointClient;
use Tests\TestCase;

final class RealEntrypointClientLoginTest extends TestCase
{
    use AuthenticatesRequests;
    use RefreshDatabase;

    public function test_client_completes_real_login_with_mfa_challenge(): void
    {
        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => true]);
        $this->enableMfa($user);

        $client = new RealEntrypointClient($this->app);
        $auth = $client->login((string) $user->username, 'Correct-Horse-9!');

        $this->assertNotSame('', $auth['cookie']);
        $this->assertNotSame('', $auth['csrf']);
    }
}
