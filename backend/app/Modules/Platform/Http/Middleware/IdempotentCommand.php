<?php

declare(strict_types=1);

namespace App\Modules\Platform\Http\Middleware;

use App\Modules\Platform\Services\IdempotencyService;
use App\Shared\Auth\AuthenticatedPrincipal;
use Closure;
use Illuminate\Contracts\Container\Container;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Applies the platform idempotency ledger to command routes when the client
 * supplies Idempotency-Key. Replays return the original status/body.
 *
 * The middleware deliberately depends on the Shared principal contract rather
 * than IAM: Platform must not import a business module.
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
            return $next($request);
        }

        if (mb_strlen($key) > 128) {
            return new JsonResponse([
                'code' => 'VALIDATION_FAILED',
                'message' => 'The given data was invalid.',
                'data' => ['fields' => ['Idempotency-Key' => ['The idempotency key may not exceed 128 characters.']]],
                'request_id' => (string) $request->attributes->get('request_id', ''),
            ], 422);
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

        $result = $this->idempotency->run(
            principalId: $principal->userId(),
            scope: $request->method().':'.$request->path(),
            key: $key,
            payload: $payload,
            operation: function () use ($request, $next): array {
                $response = $next($request);

                if (! $response instanceof JsonResponse) {
                    return ['http_status' => $response->getStatusCode(), 'body' => []];
                }

                /** @var array<string, mixed> $body */
                $body = (array) $response->getData(true);

                return ['http_status' => $response->getStatusCode(), 'body' => $body];
            },
        );

        $response = new JsonResponse($result->body, $result->replayed ? 200 : $result->status);

        if ($result->replayed) {
            $response->headers->set('Idempotency-Replayed', 'true');
        }

        return $response;
    }
}
