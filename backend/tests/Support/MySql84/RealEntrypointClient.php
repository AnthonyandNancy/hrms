<?php

declare(strict_types=1);

namespace Tests\Support\MySql84;

use App\Modules\IAM\Models\MfaFactor;
use App\Modules\IAM\Models\Session;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\TotpService;
use App\Shared\Time\Clock;
use Illuminate\Contracts\Foundation\Application;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;

/**
 * Drives the production HTTP routes as an authenticated browser would: real
 * login, real MFA challenge completion, real CSRF token, real kernel dispatch.
 * It never bypasses middleware or calls controllers directly.
 */
final class RealEntrypointClient
{
    public function __construct(private readonly Application $app) {}

    /**
     * @return array{cookie: string, csrf: string}
     */
    public function login(string $username, string $password): array
    {
        $response = $this->dispatch('POST', '/v1/auth/login', [
            'username' => $username,
            'password' => $password,
        ]);

        if ($response->getStatusCode() === 202) {
            $challenge = $this->body($response);
            $response = $this->dispatch('POST', '/v1/auth/mfa/challenge', [
                'challenge_id' => (string) ($challenge['data']['challenge_id'] ?? ''),
                'factor_type' => 'TOTP',
                'code' => $this->totpCodeForUsername($username),
            ]);
        }

        if ($response->getStatusCode() !== 200) {
            throw new RuntimeException('Real login failed with status '.$response->getStatusCode().'.');
        }

        $body = $this->body($response);
        $cookie = $this->cookieValue($response, (string) config('iam.session.cookie'));
        $csrf = (string) ($body['data']['csrf_token'] ?? '');

        if ($cookie === '' || $csrf === '') {
            throw new RuntimeException('Real login did not return a session cookie and CSRF token.');
        }

        return ['cookie' => $cookie, 'csrf' => $csrf];
    }

    /** @return array{status: int, body: array<string, mixed>} */
    public function get(string $uri, string $cookie, string $csrf, bool $allowErrorResponse = false): array
    {
        return $this->send('GET', $uri, [], $cookie, $csrf, null, $allowErrorResponse);
    }

    public function stepUp(string $cookie, string $csrf): void
    {
        $response = $this->dispatch('POST', '/v1/auth/mfa/step-up', [
            'factor_type' => 'TOTP',
            'code' => $this->totpCodeForSession($cookie),
        ], $cookie, $csrf);

        if ($response->getStatusCode() !== 200) {
            throw new RuntimeException(
                'Real MFA step-up failed with status '.$response->getStatusCode().' body '.$response->getContent().'.',
            );
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    public function put(string $uri, array $payload, string $cookie, string $csrf, ?string $idempotencyKey = null, bool $allowErrorResponse = false): array
    {
        return $this->send('PUT', $uri, $payload, $cookie, $csrf, $idempotencyKey, $allowErrorResponse);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    public function post(string $uri, array $payload, string $cookie, string $csrf, ?string $idempotencyKey = null, bool $allowErrorResponse = false): array
    {
        return $this->send('POST', $uri, $payload, $cookie, $csrf, $idempotencyKey, $allowErrorResponse);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    public function patch(string $uri, array $payload, string $cookie, string $csrf, string $idempotencyKey, bool $allowErrorResponse = false): array
    {
        return $this->send('PATCH', $uri, $payload, $cookie, $csrf, $idempotencyKey, $allowErrorResponse);
    }

    /** @return array{status: int, body: array<string, mixed>} */
    public function delete(string $uri, string $cookie, string $csrf, string $idempotencyKey, bool $allowErrorResponse = false): array
    {
        return $this->send('DELETE', $uri, [], $cookie, $csrf, $idempotencyKey, $allowErrorResponse);
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: int, body: array<string, mixed>}
     */
    private function send(
        string $method,
        string $uri,
        array $payload,
        string $cookie,
        string $csrf,
        ?string $idempotencyKey = null,
        bool $allowErrorResponse = false,
    ): array {
        if ($cookie === '' || $csrf === '') {
            throw new RuntimeException('Real HTTP entrypoint requires an authenticated session and CSRF token.');
        }

        $response = $this->dispatch($method, $uri, $payload, $cookie, $csrf, $idempotencyKey);
        $status = $response->getStatusCode();
        $body = $this->body($response);

        if ($status >= 400 && ! $allowErrorResponse) {
            $reason = (string) ($body['reason'] ?? $body['data']['reason'] ?? '');
            $errors = json_encode($body['errors'] ?? $body['data']['errors'] ?? null);

            throw new RuntimeException(
                'Real HTTP entrypoint failed with status '.$status.' reason '.$reason.' errors '.$errors.'.',
            );
        }

        return ['status' => $status, 'body' => $body];
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function dispatch(
        string $method,
        string $uri,
        array $payload,
        string $cookie = '',
        string $csrf = '',
        ?string $idempotencyKey = null,
    ): Response {
        $server = ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json'];
        $request = Request::create($uri, $method, [], [], [], $server, json_encode($payload, JSON_THROW_ON_ERROR));
        $request->headers->set('Accept', 'application/json');

        if ($cookie !== '') {
            $request->cookies->set((string) config('iam.session.cookie'), $cookie);
        }

        if ($csrf !== '') {
            $request->headers->set('X-CSRF-Token', $csrf);
        }

        if ($idempotencyKey !== null && $idempotencyKey !== '') {
            $request->headers->set('Idempotency-Key', $idempotencyKey);
        }

        return $this->app->make(HttpKernel::class)->handle($request);
    }

    /**
     * @return array<string, mixed>
     */
    private function body(Response $response): array
    {
        $decoded = json_decode((string) $response->getContent(), true, 512, JSON_THROW_ON_ERROR);

        if (! is_array($decoded)) {
            throw new RuntimeException('Real HTTP entrypoint returned a non-object body.');
        }

        return $decoded;
    }

    private function cookieValue(Response $response, string $name): string
    {
        foreach ($response->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $name) {
                return (string) $cookie->getValue();
            }
        }

        return '';
    }

    private function totpCodeForUsername(string $username): string
    {
        $userId = User::query()->where('username', $username)->value('id');

        if ($userId === null) {
            throw new RuntimeException('Real HTTP user was not found for MFA challenge.');
        }

        return $this->totpCodeForUserId((int) $userId);
    }

    private function totpCodeForSession(string $cookie): string
    {
        // The session cookie value is stored hashed; mirror the production
        // lookup rather than trusting the raw cookie.
        $session = Session::query()
            ->where('token_hash', hash('sha256', $cookie))
            ->orWhere('token_hash', $cookie)
            ->first();

        if ($session === null) {
            throw new RuntimeException('Real session was not found for MFA step-up.');
        }

        return $this->totpCodeForUserId((int) $session->user_id);
    }

    private function totpCodeForUserId(int $userId): string
    {
        $factor = MfaFactor::query()
            ->where('user_id', $userId)
            ->whereNotNull('confirmed_at')
            ->whereNull('disabled_at')
            ->latest('id')
            ->first();

        if ($factor === null) {
            throw new RuntimeException('No confirmed MFA factor exists for the real HTTP user.');
        }

        $secret = Crypt::decryptString((string) $factor->secret_ciphertext);

        return $this->app->make(TotpService::class)->code(
            $secret,
            $this->app->make(Clock::class)->now()->getTimestamp(),
        );
    }
}
