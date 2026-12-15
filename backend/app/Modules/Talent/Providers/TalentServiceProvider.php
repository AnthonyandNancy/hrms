<?php

declare(strict_types=1);

namespace App\Modules\Talent\Providers;

use App\Modules\Payroll\Contracts\PerformanceBonusDirectory;
use App\Modules\Platform\Contracts\ImportHandlerRegistrar;
use App\Modules\Talent\Console\SeedTalentWorkflowTemplatesCommand;
use App\Modules\Talent\Contracts\OfferIntegrityReader;
use App\Modules\Talent\Contracts\RecruitmentFunnelDirectory;
use App\Modules\Talent\Imports\CandidateImportHandler;
use App\Modules\Talent\Services\EloquentRecruitmentFunnelDirectory;
use App\Modules\Talent\Services\OfferIntegrityReaderService;
use App\Modules\Talent\Services\PerformanceBonusDirectoryService;
use App\Modules\Workflow\Contracts\DomainEffectHandler;
use Illuminate\Support\ServiceProvider;

final class TalentServiceProvider extends ServiceProvider
{
    /** @var list<class-string<DomainEffectHandler>> */
    public const EFFECT_HANDLERS = [
        \App\Modules\Talent\EffectHandlers\RequisitionApprovalEffectHandler::class,
        \App\Modules\Talent\EffectHandlers\OfferApprovalEffectHandler::class,
        \App\Modules\Talent\EffectHandlers\PerformanceAppealCloseEffectHandler::class,
    ];

    /** @var list<string> */
    public const EFFECT_TYPES = [
        'talent.requisition.approve',
        'talent.offer.approve',
        'talent.performance_appeal.close',
    ];

    public function register(): void
    {
        $this->app->bind(OfferIntegrityReader::class, OfferIntegrityReaderService::class);
        $this->app->bind(PerformanceBonusDirectory::class, PerformanceBonusDirectoryService::class);
        $this->app->bindIf(RecruitmentFunnelDirectory::class, EloquentRecruitmentFunnelDirectory::class);

        /** @var list<string> $existing */
        $existing = (array) config('workflow.domain_effect_handlers', []);
        config()->set('workflow.domain_effect_handlers', array_values(array_unique([...$existing, ...self::EFFECT_HANDLERS])));

        /** @var list<string> $types */
        $types = (array) config('workflow.effect_types', []);
        config()->set('workflow.effect_types', array_values(array_unique([...$types, ...self::EFFECT_TYPES])));
    }

    public function boot(): void
    {
        if ($this->app->runningInConsole()) {
            $this->commands([
                \App\Modules\Talent\Console\SeedTalentProgramsCommand::class,
                SeedTalentWorkflowTemplatesCommand::class,
            ]);
        }

        $registrar = $this->app->make(ImportHandlerRegistrar::class);
        $registrar->registerLazy(CandidateImportHandler::TYPE, fn (): CandidateImportHandler => $this->app->make(CandidateImportHandler::class));
    }
}
