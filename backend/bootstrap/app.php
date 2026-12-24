<?php

declare(strict_types=1);

use App\Modules\IAM\Http\Middleware\AuthenticateSession;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Http\Middleware\RequireMfaEnrollment;
use App\Modules\IAM\Http\Middleware\RequireMfaStepUp;
use App\Modules\IAM\Http\Middleware\VerifyCsrfHeader;
use App\Modules\Platform\Features\EnsureFeatureEnabled;
use App\Modules\Platform\Http\Controllers\UpHealthController;
use App\Modules\Platform\Logging\RequestLogMiddleware;
use App\Shared\Exceptions\ExceptionRenderer;
use App\Shared\RequestId;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

return Application::configure(basePath: dirname(__DIR__))
    ->withCommands([
        App\Modules\Workflow\Console\RunDueEffectsCommand::class,
        App\Modules\Workflow\Console\ReassignWorkflowTasksCommand::class,
        App\Modules\Workflow\Console\CheckWorkflowCommand::class,
        App\Modules\Workflow\Console\SeedWorkflowTemplatesCommand::class,
        App\Modules\Time\Console\LedgerReconcileCommand::class,
        App\Modules\Reporting\Console\RunDueSubscriptionsCommand::class,
        App\Console\Commands\CrudAuditCommand::class,
        App\Console\Commands\CompanyPreflightCommand::class,
    ])
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        apiPrefix: 'v1',
        then: function (): void {
            Route::get('/up', UpHealthController::class);
        },
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->prepend(RequestId::class);
        $middleware->append(RequestLogMiddleware::class);
        $middleware->alias([
            'feature' => EnsureFeatureEnabled::class,
            'auth.session' => AuthenticateSession::class,
            'csrf.header' => VerifyCsrfHeader::class,
            'capability' => RequireCapability::class,
            'mfa.enrolled' => RequireMfaEnrollment::class,
            'mfa.step-up' => RequireMfaStepUp::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->is('v1/*') || $request->expectsJson(),
        );

        $exceptions->render(function (Throwable $exception, Request $request) {
            if (! $request->is('api/*') && ! $request->is('v1/*') && ! $request->expectsJson()) {
                return null;
            }

            return app(ExceptionRenderer::class)->render($exception);
        });

        $exceptions->respond(function ($response, Throwable $exception, Request $request) {
            if (($request->is('api/*') || $request->is('v1/*') || $request->expectsJson())
                && method_exists($response, 'headers')
                && $request->attributes->has(RequestId::ATTRIBUTE)) {
                $response->headers->set(RequestId::HEADER, (string) $request->attributes->get(RequestId::ATTRIBUTE));
            }

            return $response;
        });
    })->create();
