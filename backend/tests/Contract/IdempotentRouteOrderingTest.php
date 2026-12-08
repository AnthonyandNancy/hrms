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
