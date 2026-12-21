<?php

declare(strict_types=1);

namespace Tests\Contract;

use App\Modules\Platform\Http\Middleware\IdempotentCommand;
use Tests\TestCase;

/**
 * The idempotency ledger must never become an authorization oracle. A request
 * that lacks a required key, or would be denied by the current capability /
 * MFA / CSRF gate, must not be able to read a cached body.
 */
final class IdempotentRouteOrderingTest extends TestCase
{
    public function test_idempotent_routes_place_session_csrf_and_business_gates_before_the_ledger(): void
    {
        $violations = [];

        foreach (app('router')->getRoutes()->getRoutes() as $route) {
            $middleware = $route->gatherMiddleware();
            $ledgerIndex = $this->indexOf($middleware, IdempotentCommand::class);

            if ($ledgerIndex === null) {
                continue;
            }

            $label = strtoupper(implode(',', array_diff($route->methods(), ['HEAD', 'OPTIONS']))).' /'.$route->uri();

            foreach (['auth.session', 'csrf.header'] as $required) {
                $index = $this->indexOfPrefix($middleware, $required);
                if ($index === null) {
                    $violations[] = $label.' missing '.$required;
                } elseif ($index > $ledgerIndex) {
                    $violations[] = $label.' has '.$required.' after the ledger';
                }
            }

            $capabilityIndex = $this->indexOfPrefix($middleware, 'capability:');
            if ($capabilityIndex === null) {
                $violations[] = $label.' missing capability before ledger';
            } elseif ($capabilityIndex > $ledgerIndex) {
                $violations[] = $label.' has capability after the ledger';
            }

            foreach (['mfa.enrolled', 'mfa.step-up'] as $mfa) {
                $index = $this->indexOfPrefix($middleware, $mfa);
                if ($index !== null && $index > $ledgerIndex) {
                    $violations[] = $label.' has '.$mfa.' after the ledger';
                }
            }
        }

        $this->assertSame([], $violations, implode("\n", $violations));
    }

    public function test_high_risk_mutations_without_controller_runner_have_route_level_idempotency(): void
    {
        $requiredRoutes = [
            'DELETE /v1/delegations/{id}',
            'POST /v1/delegations',
            'DELETE /v1/employees/{employment_id}',
            'POST /v1/employees/{employment_id}/restore',
            'POST /v1/engagement/notifications/{notification}/read',
            'POST /v1/payroll/runs/{id}/members',
            'PUT /v1/platform/features/{flag}',
            'POST /v1/recruitment/requisitions/{id}/openings',
            'POST /v1/roles/{id}/member-changes',
            'POST /v1/time/punches/import',
            'POST /v1/time/attendance/corrections',
            'POST /v1/users',
            'PATCH /v1/users/{id}',
            'POST /v1/users/{id}/disable',
            'POST /v1/users/{id}/enable',
            'POST /v1/users/{id}/reset-password',
            'POST /v1/users/{id}/revoke-sessions',
            'PUT /v1/users/{id}/role-bindings',
        ];
        $routesBySignature = [];

        foreach (app('router')->getRoutes()->getRoutes() as $route) {
            foreach (array_diff($route->methods(), ['HEAD', 'OPTIONS']) as $method) {
                $signature = $method.' /'.$route->uri();
                $routesBySignature[$signature] = $route;
            }
        }

        $violations = [];
        foreach ($requiredRoutes as $signature) {
            $route = $routesBySignature[$signature] ?? null;
            if ($route === null) {
                $violations[] = $signature.' is not registered';
            } elseif ($this->indexOf($route->gatherMiddleware(), IdempotentCommand::class) === null) {
                $violations[] = $signature.' missing route idempotency';
            }
        }

        $this->assertSame([], $violations, implode("\n", $violations));
    }

    /** @param list<string> $middleware */
    private function indexOf(array $middleware, string $class): ?int
    {
        foreach ($middleware as $index => $entry) {
            if ($entry === $class) {
                return $index;
            }
        }

        return null;
    }

    /** @param list<string> $middleware */
    private function indexOfPrefix(array $middleware, string $prefix): ?int
    {
        foreach ($middleware as $index => $entry) {
            if (str_starts_with((string) $entry, $prefix)) {
                return $index;
            }
        }

        return null;
    }
}
