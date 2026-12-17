<?php

declare(strict_types=1);

namespace App\Modules\Platform\Http\Middleware;

use App\Modules\Platform\Services\IdempotencyService;
use App\Shared\ApiResponse;
use App\Shared\Auth\AuthenticatedPrincipal;
use Closure;
use Illuminate\Contracts\Container\Container;
use Illuminate\Database\ConcurrencyErrorDetector;
use Illuminate\Database\DeadlockException;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Applies the platform idempotency ledger to command routes.
 *
 * The route declares this middleware after session, CSRF, capability and MFA
 * gates, so a denied request can never read a previously cached body. A key is
 * mandatory for these command routes. Only successful JSON responses are
 * stored; errors and non-JSON responses release the reservation so the client
 * can retry the actual operation.
 */
final class IdempotentCommand
{
    public function __construct(
        private readonly IdempotencyService $idempotency,
        private readonly Container $container,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        $key = $request->headers->get('Idempotency-Key');

        if ($key === null || trim($key) === '') {
            return ApiResponse::error(
                'VALIDATION_FAILED',
                'A valid Idempotency-Key header is required.',
                422,
                ['reason' => 'IDEMPOTENCY_KEY_REQUIRED', 'fields' => ['Idempotency-Key' => ['A valid Idempotency-Key header is required (1-128 characters).']]],
            );
        }

        if (mb_strlen($key) > 128) {
            return ApiResponse::error(
                'VALIDATION_FAILED',
                'The given data was invalid.',
                422,
                ['reason' => 'IDEMPOTENCY_KEY_REQUIRED', 'fields' => ['Idempotency-Key' => ['The idempotency key may not exceed 128 characters.']]],
            );
        }

        // The IAM session middleware aliases its request-scoped principal into
        // the shared identity seam. Platform depends only on that seam.
        if (! $this->container->bound(AuthenticatedPrincipal::class)) {
            return $next($request);
        }

        $bound = $this->container->make(AuthenticatedPrincipal::class);
        $principal = $bound instanceof AuthenticatedPrincipal ? $bound : null;

        if ($principal === null) {
            return $next($request);
        }

        // Uploads are command input too. Hash the file bytes and identifying
        // metadata instead of putting an UploadedFile object into JSON so the
        // same file and fields replay deterministically.
        $payload = $request->all();
        // Route targets are part of the command identity. Without them the
        // same key could replay a body that was created for a different
        // employment, item or run. Capture them before the controller runs.
        $routeParameters = $request->route()?->parameters() ?? [];
        $routeParameters = array_map(
            static fn (mixed $value): mixed => is_object($value) && method_exists($value, 'getKey') ? $value->getKey() : $value,
            $routeParameters,
        );
        ksort($routeParameters);
        $payload['__route_parameters'] = $routeParameters;
        foreach ($request->allFiles() as $field => $uploaded) {
            $files = is_array($uploaded) ? $uploaded : [$uploaded];
            $payload[$field] = array_map(static function ($file): array {
                if (! $file instanceof \Illuminate\Http\UploadedFile) {
                    return ['invalid' => true];
                }

                $path = (string) $file->getRealPath();

                return [
                    'name' => (string) $file->getClientOriginalName(),
                    'size' => (int) $file->getSize(),
                    'sha256' => is_file($path) ? (string) hash_file('sha256', $path) : '',
                ];
            }, $files);
        }

        $passthrough = null;
        $result = $this->idempotency->run(
            principalId: $principal->userId(),
            scope: $request->method().':'.((string) ($request->route()?->uri() ?? $request->path())),
            key: trim($key),
            payload: $payload,
            operation: function () use ($request, $next, &$passthrough): array {
                $response = $next($request);
                $status = $response->getStatusCode();
                $exception = $response instanceof JsonResponse ? $response->exception : null;

                if ($exception instanceof Throwable
                    && ($status >= 500 || $this->isConcurrencyFailure($exception))) {
                    throw $exception;
                }

                if ($status >= 500) {
                    throw new RuntimeException('The command failed with a server error response.');
                }

                // The operation must expose a stable JSON body. A binary or
                // streaming response cannot be replayed byte-for-byte from the
                // ledger, so return it unchanged and let the service release
                // the reservation below.
                if (! $response instanceof JsonResponse || $status < 200 || $status >= 300) {
                    $passthrough = $response;

                    return [
                        'http_status' => $status,
                        'body' => [],
                        'replayable' => false,
                    ];
                }

                /** @var array<string, mixed> $body */
                $body = (array) $response->getData(true);

                return [
                    'http_status' => $status,
                    'body' => $body,
                    'replayable' => true,
                ];
            },
            retryOnDeadlock: true,
        );

        if ($passthrough !== null) {
            return $passthrough;
        }

        $response = $result->replayed
            ? new JsonResponse($result->body, 200)
            : new JsonResponse($result->body, $result->status);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }

    private function isConcurrencyFailure(Throwable $exception): bool
    {
        if ($exception instanceof DeadlockException) {
            return true;
        }

        if ($exception instanceof QueryException) {
            $sqlState = (string) ($exception->errorInfo[0] ?? $exception->getCode());
            $driverCode = (int) ($exception->errorInfo[1] ?? 0);

            if ($sqlState === '40001' || $driverCode === 1213 || (int) $exception->getCode() === 40001) {
                return true;
            }
        }

        return (new ConcurrencyErrorDetector)->causedByConcurrencyError($exception)
            || ($exception->getPrevious() !== null && $this->isConcurrencyFailure($exception->getPrevious()));
    }
}
