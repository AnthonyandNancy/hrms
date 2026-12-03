<?php

declare(strict_types=1);

namespace Tests\Support;

use App\Modules\IAM\Contracts\Principal;
use App\Shared\Authorization\Authorizer;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

abstract class PeopleTestCase extends TestCase
{
    use RefreshDatabase;

    protected FrozenClock $clock;

    protected AllowAllAuthorizer $authorizer;

    protected function setUp(): void
    {
        parent::setUp();

        $this->app['router']->aliasMiddleware('capability', TestCapabilityMiddleware::class);
        $this->app['router']->aliasMiddleware('auth.session', TestSessionMiddleware::class);

        config()->set('hrms.default_timezone', 'Asia/Shanghai');
        config()->set('hrms.pii_hmac_key', 'test-pii-hmac-key');

        $this->clock = new FrozenClock('2026-11-23T01:00:00Z');
        $this->app->instance(Clock::class, $this->clock);

        $this->authorizer = new AllowAllAuthorizer;
        $this->app->instance(Authorizer::class, $this->authorizer);
        $this->artisan('iam:sync-catalog', ['--reason' => 'People authorization fixture baseline'])
            ->assertExitCode(0);

        $this->actAs();
    }

    protected function actAs(int $userId = 10, ?int $employmentId = null): TestPrincipal
    {
        $principal = new TestPrincipal(userId: $userId, employmentId: $employmentId);
        $this->app->instance(Principal::class, $principal);
        $this->app->instance(\App\Shared\Auth\AuthenticatedPrincipal::class, $principal);

        if ($this->app->bound(\App\Modules\IAM\Auth\AuthenticationContext::class)) {
            $this->app->make(\App\Modules\IAM\Auth\AuthenticationContext::class)->set($principal);
        }

        return $principal;
    }

    protected function forgetPrincipal(): void
    {
        $this->app->forgetInstance(Principal::class);
        $this->app->forgetInstance(\App\Shared\Auth\AuthenticatedPrincipal::class);
    }

    protected function scenario(): PeopleScenario
    {
        return new PeopleScenario($this->clock);
    }

    protected function contextWithMode(string $mode): \App\Modules\Platform\Contracts\ImportContext
    {
        return new \App\Modules\Platform\Contracts\ImportContext(
            principal: $this->actAs(),
            jobId: 9001,
            businessDate: '2026-11-23',
            scopeHash: hash('sha256', 'people-import-test'),
            mode: $mode,
        );
    }

    /**
     * Restrict the test authorizer to an explicit capability allowlist. Every
     * other capability is denied, which is how a route-level capability gate is
     * proven to be the thing that actually blocks the request.
     *
     * @param  list<string>  $allowed
     */
    protected function actingAsUserWithCapabilities(array $allowed): void
    {
        $denied = array_values(array_diff(
            app(\App\Modules\IAM\Authorization\CapabilityCatalog::class)->codes(),
            $allowed,
        ));

        $this->authorizer->deniedCapabilities = $denied;
    }

    /**
     * Post a multipart request carrying an Idempotency-Key and uploaded files.
     *
     * @param  array<string, mixed>  $fields
     * @param  array<string, string>  $headers
     */
    /**
     * @param  array<string, mixed>  $fields
     * @param  array<string, string>  $headers
     * @return \Illuminate\Testing\TestResponse<\Illuminate\Http\Response>
     */
    protected function postMultipart(string $uri, array $fields, array $headers = []): \Illuminate\Testing\TestResponse
    {
        return $this->call('POST', $uri, $fields, [], [], $this->transformHeadersToServerVars($headers));
    }

    /**
     * Multipart command carrying a real uploaded-file object. The plain
     * postMultipart() helper above only sends scalar fields; import/upload
     * routes must receive an UploadedFile, not a string path.
     *
     * @param  array<string, mixed>  $fields
     * @param  array<string, \Illuminate\Http\UploadedFile>  $files
     * @param  array<string, string>  $headers
     * @return \Illuminate\Testing\TestResponse<\Illuminate\Http\Response>
     */
    protected function postFiles(string $uri, array $fields, array $files, array $headers = []): \Illuminate\Testing\TestResponse
    {
        return $this->call('POST', $uri, $fields, [], $files, $this->transformHeadersToServerVars($headers));
    }

    /**
     * Build a synthetic uploaded file; never real personal data.
     */
    protected function fakeUpload(string $name, string $contents): \Illuminate\Http\UploadedFile
    {
        return \Illuminate\Http\UploadedFile::fake()->createWithContent($name, $contents);
    }
}
