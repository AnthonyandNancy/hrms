<?php

declare(strict_types=1);

namespace Tests\Contract;

use Symfony\Component\Yaml\Yaml;
use Tests\TestCase;

final class AuthenticatedUnsafeRouteProtectionTest extends TestCase
{
    /** Public login/challenge routes have no prior session to protect. */
    private const PUBLIC_UNSAFE = [
        'v1/auth/login',
        'v1/auth/mfa/challenge',
    ];

    public function test_every_authenticated_unsafe_route_declares_csrf_after_session_auth(): void
    {
        $violations = [];

        foreach (app('router')->getRoutes()->getRoutes() as $route) {
            $uri = $route->uri();

            if (! str_starts_with($uri, 'v1/') || in_array($uri, self::PUBLIC_UNSAFE, true)) {
                continue;
            }

            $unsafeMethods = array_values(array_diff($route->methods(), ['GET', 'HEAD', 'OPTIONS']));

            if ($unsafeMethods === []) {
                continue;
            }

            $middleware = $route->gatherMiddleware();
            $authIndex = $this->indexOfPrefix($middleware, 'auth.session');
            $csrfIndex = $this->indexOfPrefix($middleware, 'csrf.header');

            if ($authIndex === null && $csrfIndex === null) {
                continue;
            }

            if ($csrfIndex === null) {
                $violations[] = $uri.' ['.implode(',', $unsafeMethods).'] missing csrf.header';

                continue;
            }

            if ($authIndex === null) {
                $violations[] = $uri.' ['.implode(',', $unsafeMethods).'] csrf.header without auth.session';

                continue;
            }

            if ($csrfIndex < $authIndex) {
                $violations[] = $uri.' ['.implode(',', $unsafeMethods).'] csrf.header before auth.session';
            }
        }

        $this->assertSame([], $violations, implode("\n", $violations));
    }

    public function test_every_authenticated_unsafe_openapi_operation_documents_csrf_419(): void
    {
        $spec = Yaml::parseFile(base_path('../docs/openapi/openapi.yaml'));
        $this->assertIsArray($spec);
        $missing = [];

        foreach ($spec['paths'] as $path => $operations) {
            if (! is_array($operations)) {
                continue;
            }

            foreach ($operations as $method => $operation) {
                if (! is_array($operation) || in_array(strtolower((string) $method), ['get', 'head', 'options', 'parameters'], true)) {
                    continue;
                }

                $operationSecurity = $operation['security'] ?? ($spec['security'] ?? []);
                $requiresCsrf = false;
                foreach ((array) $operationSecurity as $requirement) {
                    if (is_array($requirement) && array_key_exists('csrfHeader', $requirement)) {
                        $requiresCsrf = true;
                    }
                }

                if (! $requiresCsrf || in_array($path, ['/v1/auth/login', '/v1/auth/mfa/challenge'], true)) {
                    continue;
                }

                if (! array_key_exists('419', (array) ($operation['responses'] ?? []))) {
                    $missing[] = strtoupper((string) $method).' '.$path;
                }
            }
        }

        $this->assertSame([], $missing, 'Missing documented CSRF 419: '.implode(', ', $missing));
    }

    public function test_public_login_routes_are_not_wrapped_by_session_csrf(): void
    {
        foreach (self::PUBLIC_UNSAFE as $uri) {
            $routes = collect(app('router')->getRoutes()->getRoutes())
                ->filter(fn ($route): bool => $route->uri() === $uri && in_array('POST', $route->methods(), true))
                ->values();
            $this->assertCount(1, $routes, $uri);

            $middleware = $routes->first()->gatherMiddleware();
            $this->assertNull($this->indexOfPrefix($middleware, 'csrf.header'), $uri.' must remain reachable before a session exists.');
            $this->assertNull($this->indexOfPrefix($middleware, 'auth.session'), $uri.' must remain public.');
        }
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
