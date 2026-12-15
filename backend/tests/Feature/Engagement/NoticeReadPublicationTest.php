<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Contracts\NoticeApprovalPort;
use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use App\Modules\Engagement\Services\NoticeGovernanceService;
use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class NoticeReadPublicationTest extends PeopleTestCase
{
    use EngagementFixture;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->app->bind(Authorizer::class, CapabilityAuthorizer::class);
        $this->app->forgetInstance(Authorizer::class);
    }

    public function test_read_only_recipient_can_acknowledge_without_manage_and_receives_object_allowed_projection(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['user_a_id'], ['engagement.notice.read']);
        $notice = $this->notice($fixture['manager_id']);
        $this->recipient($notice, $fixture['user_a_id']);
        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);

        $this->postJson('/v1/engagement/notices/'.$notice->id.'/acknowledge', [], ['Idempotency-Key' => 'read-only-recipient-ack'])
            ->assertOk()->assertJsonPath('data.acknowledged', true);
        $this->postJson('/v1/engagement/notices/'.$notice->id.'/acknowledge', [], ['Idempotency-Key' => 'read-only-recipient-ack'])
            ->assertOk()->assertHeader('Idempotency-Replayed', 'true');
        $this->assertDatabaseCount('notice_acknowledgements', 1);
        $this->patchJson('/v1/engagement/notices/'.$notice->id, [])->assertForbidden();
        $this->getJson('/v1/engagement/notices/'.$notice->id.'/revisions')->assertNotFound();
        $this->getJson('/v1/engagement/notices/'.$notice->id)->assertOk()
            ->assertJsonPath('data.allowed.history', false)
            ->assertJsonPath('data.allowed.acknowledge', false);
    }

    public function test_creator_read_shortcut_does_not_allow_acknowledging_a_notice_without_recipient_evidence(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read']);
        $notice = $this->notice($fixture['manager_id']);
        $this->recipient($notice, $fixture['user_a_id']);
        $this->actAs($fixture['manager_id']);

        $this->getJson('/v1/engagement/notices/'.$notice->id)->assertOk();
        $this->postJson('/v1/engagement/notices/'.$notice->id.'/acknowledge')->assertNotFound();
        $this->assertDatabaseCount('notice_acknowledgements', 0);
    }

    /** @return iterable<string, array{string}> */
    public static function unpublishedStatuses(): iterable
    {
        foreach (['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'RETRACTED', 'ARCHIVED'] as $status) {
            yield $status => [$status];
        }
    }

    #[DataProvider('unpublishedStatuses')]
    public function test_even_a_recorded_recipient_cannot_acknowledge_an_unpublished_revision(string $status): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read']);
        $notice = $this->notice($fixture['manager_id'], ['status' => $status]);
        $this->recipient($notice, $fixture['manager_id']);
        $this->actAs($fixture['manager_id']);

        $this->postJson('/v1/engagement/notices/'.$notice->id.'/acknowledge')->assertNotFound();
        $this->assertDatabaseCount('notice_acknowledgements', 0);
    }

    public function test_history_projection_rechecks_capability_instead_of_trusting_creator_read_shortcut(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read']);
        $notice = $this->notice($fixture['manager_id']);
        $this->actAs($fixture['manager_id']);

        $this->getJson('/v1/engagement/notices/'.$notice->id.'/revisions')->assertNotFound();
        $this->getJson('/v1/engagement/notices/'.$notice->id)->assertOk()
            ->assertJsonPath('data.allowed.history', false);
    }

    public function test_object_manager_receives_history_allowance_but_nonrecipient_still_has_no_ack_allowance(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read', 'engagement.notice.manage']);
        $notice = $this->notice($fixture['manager_id']);
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $this->getJson('/v1/engagement/notices/'.$notice->id)->assertOk()
            ->assertJsonPath('data.allowed.history', true)
            ->assertJsonPath('data.allowed.acknowledge', false);
        $this->getJson('/v1/engagement/notices/'.$notice->id.'/revisions')->assertOk()->assertJsonCount(1, 'data.items');
    }

    public function test_explicit_plan_survives_draft_update_without_a_plan_input_and_approval_submission(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read', 'engagement.notice.manage', 'engagement.notice.publish']);
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $planned = '2026-11-30T08:00:00Z';
        $input = ['title' => 'Synthetic planned notice', 'body' => 'Synthetic planned notice body.', 'audience' => 'ALL', 'publishAt' => $planned];
        $id = (int) $this->postJson('/v1/engagement/notices', $input)->assertCreated()->assertJsonPath('data.scheduledAt', $planned)->json('data.id');
        unset($input['publishAt']);
        $this->clock->advanceSeconds(7200);
        $this->patchJson('/v1/engagement/notices/'.$id, $input)->assertOk()->assertJsonPath('data.scheduledAt', $planned)->assertJsonPath('data.publishedAt', null);

        $approval = $this->mock(NoticeApprovalPort::class);
        $approval->shouldReceive('open')->once()->andReturn(['case_id' => 78001, 'case_no' => 'SYNTHETIC-NOTICE-78001', 'status' => 'SUBMITTED']);
        $approval->shouldReceive('find')->andReturn(['status' => 'SUBMITTED', 'payload' => ['notice_id' => $id]]);
        $approval->shouldReceive('statuses')->andReturn([78001 => 'SUBMITTED']);
        app(NoticeGovernanceService::class)->submit($principal, $id, '2026-11-23');
        $this->getJson('/v1/engagement/notices/'.$id)->assertOk()->assertJsonPath('data.scheduledAt', $planned)->assertJsonPath('data.publishedAt', null);
    }

    public function test_publication_keeps_explicit_planned_time_distinct_from_actual_time(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read', 'engagement.notice.manage', 'engagement.notice.publish']);
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $planned = '2026-11-30T08:00:00Z';
        $id = (int) $this->postJson('/v1/engagement/notices', ['title' => 'Synthetic distinct times', 'body' => 'Synthetic distinct publication facts.', 'audience' => 'ALL', 'publishAt' => $planned])->assertCreated()->json('data.id');
        Notice::query()->whereKey($id)->update(['status' => Notice::STATUS_APPROVED]);
        $published = app(NoticeGovernanceService::class)->publish($principal, $id, '2026-11-23');

        $this->assertSame($planned, $published['scheduledAt']);
        $this->assertSame($this->clock->now()->toIso8601ZuluString(), $published['publishedAt']);
        $this->assertNotSame($published['scheduledAt'], $published['publishedAt']);
        $this->assertSame(1, DB::table('notices')->count());
    }

    public function test_ordinary_draft_has_no_explicit_planned_time(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read', 'engagement.notice.manage']);
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $this->postJson('/v1/engagement/notices', ['title' => 'Synthetic ordinary draft', 'body' => 'Synthetic body without an explicit plan.', 'audience' => 'ALL'])
            ->assertCreated()->assertJsonPath('data.scheduledAt', null)->assertJsonPath('data.publishedAt', null);
    }

    public function test_explicit_null_clears_only_the_draft_plan_and_legacy_time_is_not_inferred_as_a_plan(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read', 'engagement.notice.manage']);
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $input = ['title' => 'Synthetic cancellable plan', 'body' => 'Synthetic body with a removable draft plan.', 'audience' => 'ALL'];
        $id = (int) $this->postJson('/v1/engagement/notices', $input + ['publishAt' => '2026-11-30T09:00:00Z'])->assertCreated()->json('data.id');

        $this->patchJson('/v1/engagement/notices/'.$id, $input + ['publishAt' => null])->assertOk()
            ->assertJsonPath('data.scheduledAt', null)->assertJsonPath('data.publishedAt', null);
        $this->assertDatabaseHas('notices', ['id' => $id, 'status' => Notice::STATUS_DRAFT, 'planned_publish_at' => null]);
        $legacy = $this->notice($fixture['manager_id'], ['status' => Notice::STATUS_DRAFT, 'publish_at' => '2026-12-01 01:00:00']);
        $this->getJson('/v1/engagement/notices/'.$legacy->id)->assertOk()
            ->assertJsonPath('data.scheduledAt', null)->assertJsonPath('data.publishedAt', null);
    }

    /** @return iterable<string, array{string}> */
    public static function invalidRecipientStates(): iterable
    {
        foreach (['expired', 'future-publication', 'trashed', 'historical'] as $state) {
            yield $state => [$state];
        }
    }

    #[DataProvider('invalidRecipientStates')]
    public function test_recipient_acknowledgement_fails_closed_for_invalid_object_state(string $state): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['manager_id'], ['engagement.notice.read']);
        $notice = $this->notice($fixture['manager_id']);
        $this->recipient($notice, $fixture['manager_id']);
        if ($state === 'expired') {
            $notice->forceFill(['expires_at' => $this->clock->now()])->save();
        } elseif ($state === 'future-publication') {
            $notice->forceFill(['publish_at' => $this->clock->now()->addDay()])->save();
        } elseif ($state === 'trashed') {
            $notice->aggregate->forceFill(['trashed_at' => $this->clock->now()])->save();
        } else {
            $notice->aggregate->forceFill(['current_revision_id' => 987654])->save();
        }
        $this->actAs($fixture['manager_id']);

        $this->getJson('/v1/engagement/notices/'.$notice->id)->assertOk()->assertJsonPath('data.allowed.acknowledge', false);
        $this->postJson('/v1/engagement/notices/'.$notice->id.'/acknowledge')->assertNotFound();
        $this->assertDatabaseCount('notice_acknowledgements', 0);
    }

    public function test_published_recipient_with_no_ack_requirement_keeps_the_stable_conflict_and_zero_receipts(): void
    {
        $fixture = $this->workforceFixture();
        $this->grant($fixture['user_a_id'], ['engagement.notice.read']);
        $notice = $this->notice($fixture['manager_id'], ['requires_ack' => false]);
        $this->recipient($notice, $fixture['user_a_id']);
        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);

        $this->postJson('/v1/engagement/notices/'.$notice->id.'/acknowledge')->assertConflict()->assertJsonPath('data.reason', 'ACK_NOT_REQUIRED');
        $this->assertDatabaseCount('notice_acknowledgements', 0);
    }

    /** @param list<string> $capabilities */
    private function grant(int $userId, array $capabilities): void
    {
        foreach ($capabilities as $capability) {
            AuthorityBinding::factory()->forPrincipal($userId)->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
                ->create(['capability_code' => $capability, 'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00']);
        }
    }

    /** @param array<string, mixed> $attributes */
    private function notice(int $ownerId, array $attributes = []): Notice
    {
        return Notice::query()->create($attributes + ['title' => 'Synthetic notice read boundary', 'body' => 'Synthetic notice body.', 'audience_json' => ['type' => 'ALL', 'label' => '全体员工'], 'publish_at' => '2026-11-23 00:00:00', 'created_by' => $ownerId, 'status' => Notice::STATUS_PUBLISHED, 'requires_ack' => true, 'audience_count' => 1]);
    }

    private function recipient(Notice $notice, int $userId): void
    {
        NoticeAudienceSnapshot::query()->create(['notice_id' => (int) $notice->id, 'user_id' => $userId, 'recorded_at' => $this->clock->now()]);
    }
}
