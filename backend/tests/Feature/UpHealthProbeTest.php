<?php

declare(strict_types=1);

namespace Tests\Feature;

use Illuminate\Foundation\Events\DiagnosingHealth;
use Illuminate\Support\Facades\Event;
use RuntimeException;
use Tests\TestCase;

class UpHealthProbeTest extends TestCase
{
    public function test_up_probe_returns_minimal_text_without_external_assets(): void
    {
        $response = $this->get('/up');

        $response->assertOk()
            ->assertHeader('content-type', 'text/plain; charset=UTF-8');
        $this->assertSame("OK\n", $response->getContent());
        $this->assertStringNotContainsString('cdn.jsdelivr.net', (string) $response->getContent());
        $this->assertStringNotContainsString('fonts.bunny.net', (string) $response->getContent());
        $this->assertStringNotContainsString('<html', (string) $response->getContent());
    }

    public function test_up_probe_supports_json_clients_without_html_fallback(): void
    {
        $response = $this->getJson('/up');

        $response->assertOk()
            ->assertExactJson(['status' => 'up']);
        $this->assertStringNotContainsString('cdn.jsdelivr.net', (string) $response->getContent());
    }

    public function test_up_probe_returns_500_without_leaking_diagnostics_when_health_event_fails(): void
    {
        Event::listen(DiagnosingHealth::class, static function (): never {
            throw new RuntimeException('sensitive diagnostic message');
        });

        $response = $this->get('/up');

        $response->assertStatus(500)
            ->assertHeader('content-type', 'text/plain; charset=UTF-8');
        $this->assertSame("DOWN\n", $response->getContent());
        $this->assertStringNotContainsString('sensitive diagnostic message', (string) $response->getContent());
        $this->assertStringNotContainsString('<html', (string) $response->getContent());
    }

    public function test_up_probe_is_never_blocked_by_maintenance_mode_exception(): void
    {
        $this->app->maintenanceMode()->activate(['except' => []]);

        try {
            $this->get('/up')
                ->assertOk()
                ->assertHeader('content-type', 'text/plain; charset=UTF-8');
            $this->getJson('/v1/meta')->assertStatus(503);
        } finally {
            $this->app->maintenanceMode()->deactivate();
        }
    }

    public function test_up_probe_json_failure_reports_only_status(): void
    {
        Event::listen(DiagnosingHealth::class, static function (): never {
            throw new RuntimeException('sensitive diagnostic message');
        });

        $this->getJson('/up')
            ->assertStatus(500)
            ->assertExactJson(['status' => 'down']);
    }
}
