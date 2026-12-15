<?php

declare(strict_types=1);

namespace Tests\Feature\Workflow;

use App\Modules\IAM\Contracts\Principal;
use App\Modules\IAM\Contracts\PrincipalAuthorityReader;
use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Modules\Workflow\Contracts\WorkflowCaseGateway;
use App\Modules\Workflow\Models\CaseEvent;
use App\Modules\Workflow\Models\Decision;
use App\Modules\Workflow\Models\Effect;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Support\TestPrincipal;
use Tests\Support\WorkflowTestHelpers;
use Tests\TestCase;

final class WorkflowCaseGatewayViewerTest extends TestCase
{
    use RefreshDatabase;
    use WorkflowTestHelpers;

    /** @var array<int, string> */
    private array $names = [
        10 => 'demo.approver',
        11 => 'demo.nonhandler',
        12 => 'demo.requester',
        99 => 'demo.admin',
    ];

    protected function setUp(): void
    {
        parent::setUp();

        $this->app->instance(PrincipalAuthorityReader::class, new class implements PrincipalAuthorityReader
        {
            public function grants(Principal $principal, string $businessDate): array
            {
                return $principal->userId() === 99 ? [[
                    'capability' => 'workflow.case.admin',
                    'anchor_type' => 'COMPANY',
                    'anchor_id' => null,
                    'field_profile' => 'P3_RESTRICTED',
                ]] : [];
            }
        });

        $names = $this->names;
        $this->app->instance(UserAudienceDirectory::class, new class($names) implements UserAudienceDirectory
        {
            /** @param  array<int, string>  $names */
            public function __construct(private array $names) {}

            public function activeUserIds(): array
            {
                return array_keys($this->names);
            }

            public function userIdsWithRoles(array $roleCodes, string $businessDate): array
            {
                return [];
            }

            public function roleCodesForUser(int $userId, string $businessDate): array
            {
                return [];
            }

            public function displayName(int $userId): ?string
            {
                return $this->names[$userId] ?? null;
            }
        });
    }

    public function test_projection_reads_viewer_authority_as_of_the_current_utc_date(): void
    {
        $this->bootWorkflow(userId: 10);
        $template = $this->createTemplate();
        $case = $this->submittedCaseForIndependentApprover($template, 12);
        $this->assertSame('2026-11-23', (string) $case->business_date);

        $this->clock->setNow(CarbonImmutable::parse('2026-12-12T15:00:00Z'));

        $authorityReader = new class implements PrincipalAuthorityReader
        {
            /** @var list<string> */
            public array $receivedDates = [];

            public function grants(Principal $principal, string $businessDate): array
            {
                $this->receivedDates[] = $businessDate;

                return [];
            }
        };
        $this->app->instance(PrincipalAuthorityReader::class, $authorityReader);

        app(WorkflowCaseGateway::class)->projection((int) $case->id, new TestPrincipal(userId: 12, authVersion: 3));

        $this->assertSame(['2026-12-12'], $authorityReader->receivedDates);
    }

    public function test_projection_uses_the_supplied_requester_assignee_nonhandler_and_admin_viewers(): void
    {
        $this->bootWorkflow(userId: 10);
        $template = $this->createTemplate([], $this->singleApprovalDefinition([], 'USER', ['user_id' => 10]));
        $case = $this->submittedCaseForIndependentApprover($template, 12);
        $gateway = app(WorkflowCaseGateway::class);

        $requester = new TestPrincipal(userId: 12, authVersion: 3);
        $requesterProjection = $gateway->projection((int) $case->id, $requester);
        $this->assertNotNull($requesterProjection);
        $this->assertTrue($requesterProjection['is_mine']);
        $this->assertFalse($requesterProjection['is_awaiting_me']);
        $this->assertSame(10, $requesterProjection['current_assignee_user_id']);

        $assigned = $this->app->make(Principal::class);
        $assignedProjection = $gateway->projection((int) $case->id, $assigned);
        $this->assertNotNull($assignedProjection);
        $this->assertFalse($assignedProjection['is_mine']);
        $this->assertTrue($assignedProjection['is_awaiting_me']);
        $this->assertSame('demo.requester', $assignedProjection['requester_display_name']);
        $this->assertSame('demo.approver', $assignedProjection['current_assignee_display_name']);

        $this->actAs(11, ['workflow.case.read']);
        $nonhandler = $this->app->make(Principal::class);
        $nonhandlerProjection = $gateway->projection((int) $case->id, $nonhandler);
        $this->assertNotNull($nonhandlerProjection);
        $this->assertFalse($nonhandlerProjection['is_mine']);
        $this->assertFalse($nonhandlerProjection['is_awaiting_me']);

        $this->actAs(99);
        $admin = $this->app->make(Principal::class);
        $adminProjection = $gateway->projection((int) $case->id, $admin);
        $this->assertNotNull($adminProjection);
        $this->assertFalse($adminProjection['is_mine']);
        $this->assertFalse($adminProjection['is_awaiting_me']);
        $this->assertTrue($adminProjection['decision_context']['can_admin_override']);
    }

    public function test_closed_and_missing_projection_reads_preserve_null_semantics_and_do_not_write(): void
    {
        $this->bootWorkflow(userId: 10);
        $template = $this->createTemplate();
        $case = $this->submittedCaseForIndependentApprover($template, 12);
        $this->decideThroughApi($case->id, 'gateway-viewer-close')->assertOk();

        $gateway = app(WorkflowCaseGateway::class);
        $viewer = $this->app->make(Principal::class);
        $before = [
            'decisions' => Decision::query()->count(),
            'effects' => Effect::query()->count(),
            'events' => CaseEvent::query()->count(),
        ];

        $closed = $gateway->projection((int) $case->id, $viewer);
        $this->assertNotNull($closed);
        $this->assertFalse($closed['is_awaiting_me']);
        $this->assertNotNull($closed['closed_at']);
        $this->assertSame($before['decisions'], Decision::query()->count());
        $this->assertSame($before['effects'], Effect::query()->count());
        $this->assertSame($before['events'], CaseEvent::query()->count());

        $this->assertNull($gateway->projection((int) $case->id, null));
        $this->assertSame($before['decisions'], Decision::query()->count());
        $this->assertSame($before['effects'], Effect::query()->count());
        $this->assertSame($before['events'], CaseEvent::query()->count());

        $this->assertNull($gateway->projection(999999, $viewer));
        $this->assertSame($before['decisions'], Decision::query()->count());
        $this->assertSame($before['effects'], Effect::query()->count());
        $this->assertSame($before['events'], CaseEvent::query()->count());
    }
}
