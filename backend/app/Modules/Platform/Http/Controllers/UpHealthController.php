<?php

declare(strict_types=1);

namespace App\Modules\Platform\Http\Controllers;

use Illuminate\Foundation\Events\DiagnosingHealth;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Event;
use Throwable;

/**
 * Minimal, dependency-free health probe for container orchestration.
 *
 * Laravel's default /up response is an HTML page that references public CDN
 * assets. The deployment contract only needs a machine-readable status while
 * preserving the DiagnosingHealth event for application-level checks and
 * never exposing diagnostic exception text to the caller.
 */
final class UpHealthController
{
    public function __invoke(Request $request): JsonResponse|Response
    {
        $healthy = true;

        try {
            Event::dispatch(new DiagnosingHealth);
        } catch (Throwable $exception) {
            $healthy = false;
            report($exception);
        }

        if ($request->expectsJson()) {
            return response()->json(
                ['status' => $healthy ? 'up' : 'down'],
                $healthy ? 200 : 500,
            );
        }

        return response(
            $healthy ? "OK\n" : "DOWN\n",
            $healthy ? 200 : 500,
            ['Content-Type' => 'text/plain; charset=UTF-8'],
        );
    }
}
