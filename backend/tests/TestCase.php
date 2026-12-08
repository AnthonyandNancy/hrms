<?php

declare(strict_types=1);

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use RuntimeException;

abstract class TestCase extends BaseTestCase
{
    /** Disable the convenience key for tests that prove the missing-key contract. */
    protected bool $autoIdempotencyTestKeys = false;

    protected function setUp(): void
    {
        parent::setUp();

        // Test seam: replace the production session gate with one that reads
        // the explicitly bound TestPrincipal, and keep the capability alias
        // testable. Production bootstrap aliases still apply to app code.
        $this->app['router']->aliasMiddleware('auth.session', Support\TestSessionMiddleware::class);
        $this->app['router']->aliasMiddleware('capability', Support\TestCapabilityMiddleware::class);
    }

    /**
     * The production Idempotency-Key is mandatory for every ledger-backed
     * command. Existing business tests focus on the owner behavior, so omit a
     * key only for those routes; tests that prove the missing-key contract
     * call the HTTP kernel through a dedicated helper and pass an explicit
     * empty value where needed.
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, string>  $headers
     * @return \Illuminate\Testing\TestResponse<\Illuminate\Http\Response>
     */
    public function json($method, $uri, array $data = [], array $headers = [], $options = 0)
    {
        try {
            $route = $this->app['router']->getRoutes()->match(Request::create($uri, $method));
        } catch (\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface) {
            return parent::json($method, $uri, $data, $headers, $options);
        }

        if (in_array('App\\Modules\\Platform\\Http\\Middleware\\IdempotentCommand', $route->gatherMiddleware(), true)
            && ! array_key_exists('Idempotency-Key', $headers)
            && $this->autoIdempotencyTestKeys) {
            $headers['Idempotency-Key'] = 'test-'.bin2hex(random_bytes(16));
        }

        return parent::json($method, $uri, $data, $headers, $options);
    }

    /**
     * Register HTTP fixtures used to exercise framework exception mapping.
     * These routes exist only in the in-memory test application.
     */
    protected function defineExceptionFixtureRoutes(): void
    {
        Route::middleware('api')->prefix('v1')->group(function (): void {
            Route::post('/test-validation', function (Request $request): never {
                $request->validate(['name' => ['required', 'string']]);

                throw new RuntimeException('Validation route should not reach this point.');
            });

            Route::get('/test-throttle', function (): never {
                throw new ThrottleRequestsException('Too Many Attempts.');
            });

            Route::get('/test-boom', function (): never {
                throw new RuntimeException('SQLSTATE[HY000] secret query in D:/srv/app/Private.php at line 42');
            });
        });
    }
}
