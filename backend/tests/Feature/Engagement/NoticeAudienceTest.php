<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class NoticeAudienceTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_org_audience_is_resolved_through_organization_contracts_and_is_visible_only_to_targets(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(\App\Shared\Authorization\Authorizer::class, new \Tests\Support\EngagementAuthorizer($fixture['manager_id']));

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $created = $this->postJson('/v1/engagement/notices', [
            'title' => 'Org A safety briefing',
            'body' => "Synthetic safety notice for Org A.\nPlease read carefully.",
            'audience' => 'ORG',
            'audienceLabel' => 'Org A',
            'orgUnitIds' => [$fixture['org_a_id']],
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => true,
        ])->assertCreated()
            ->assertJsonPath('data.audienceLabel', 'Org A')
            ->assertJsonPath('data.status', 'DRAFT');

        $noticeId = (int) $created->json('data.id');
        $this->publishNotice($noticeId);

        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $this->getJson('/v1/engagement/notices')
            ->assertOk()
            ->assertJsonCount(1, 'data.items')
            ->assertJsonPath('data.items.0.id', $noticeId)
            ->assertJsonPath('data.items.0.acknowledged', false);

        $this->actAs($fixture['user_b_id'], $fixture['employment_b_id']);
        $this->getJson('/v1/engagement/notices')->assertOk()->assertJsonCount(0, 'data.items');
        $this->getJson('/v1/engagement/notices/'.$noticeId)->assertNotFound();
    }

    public function test_role_audience_and_acknowledgement_is_idempotent(): void
    {
        $fixture = $this->workforceFixture();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Employee handbook acknowledgement',
            'body' => 'Synthetic handbook acknowledgement body for the test.',
            'audience' => 'ROLE',
            'audienceLabel' => 'Employees',
            'roleCodes' => ['NOTICE_RECIPIENT'],
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => true,
        ])->assertCreated()->json('data.id');
        $this->publishNotice($noticeId);

        $this->actAs($fixture['user_b_id'], $fixture['employment_b_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/acknowledge")->assertOk();
        $this->postJson("/v1/engagement/notices/{$noticeId}/acknowledge")
            ->assertOk()
            ->assertJsonPath('data.acknowledged', true)
            ->assertJsonPath('data.acknowledgementCount', 1);

        $this->assertDatabaseCount('notice_acknowledgements', 1);
        $this->getJson('/v1/engagement/notices?filter=acknowledged')
            ->assertOk()
            ->assertJsonCount(1, 'data.items');
    }

    public function test_all_audience_reaches_notifications_created_for_target_users_without_cross_user_leakage(): void
    {
        $fixture = $this->workforceFixture();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Company all-hands notice',
            'body' => 'Synthetic all-hands notice body for notification testing.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => false,
        ])->assertCreated()->json('data.id');
        $this->publishNotice($noticeId);

        $this->assertDatabaseHas('notifications', [
            'user_id' => $fixture['user_a_id'],
            'type' => 'NOTICE_PUBLISHED',
        ]);
        $this->assertDatabaseHas('notifications', [
            'user_id' => $fixture['user_b_id'],
            'type' => 'NOTICE_PUBLISHED',
        ]);

        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $this->getJson('/v1/engagement/notifications')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.type', 'NOTICE_PUBLISHED')
            ->assertJsonPath('data.0.payload.notice_id', $noticeId);

        $notificationId = (int) $this->getJson('/v1/engagement/notifications')->json('data.0.id');
        $this->postJson("/v1/engagement/notifications/{$notificationId}/read")
            ->assertOk()
            ->assertJsonPath('data.read', true);

        $this->actAs($fixture['user_b_id'], $fixture['employment_b_id']);
        $this->postJson("/v1/engagement/notifications/{$notificationId}/read")->assertNotFound();
    }

    public function test_retraction_hides_notice_from_target_but_keeps_acknowledgements(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Retractable synthetic notice',
            'body' => 'Synthetic body that will be retracted shortly.',
            'audience' => 'ALL',
            'audienceLabel' => 'All employees',
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => true,
        ])->json('data.id');
        $this->publishNotice($noticeId);

        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/acknowledge")->assertOk();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->postJson("/v1/engagement/notices/{$noticeId}/retract")
            ->assertOk()
            ->assertJsonPath('data.status', 'RETRACTED');

        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $this->getJson('/v1/engagement/notices')->assertOk()->assertJsonCount(0, 'data.items');
        $this->assertDatabaseCount('notice_acknowledgements', 1);
    }

    public function test_cross_department_notice_detail_is_not_found(): void
    {
        $fixture = $this->workforceFixture();

        $this->app->instance(
            \App\Shared\Authorization\Authorizer::class,
            new \Tests\Support\EngagementAuthorizer($fixture['manager_id']),
        );

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $departmentNotice = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Org A only notice',
            'body' => 'Synthetic department-scoped notice body.',
            'audience' => 'ORG',
            'audienceLabel' => 'Org A only',
            'orgUnitIds' => [$fixture['org_a_id']],
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => false,
        ])->assertCreated()->json('data.id');
        $this->publishNotice($departmentNotice);

        $this->actAs($fixture['user_b_id'], $fixture['employment_b_id']);
        $this->getJson('/v1/engagement/notices/'.$departmentNotice)->assertNotFound();
    }

    public function test_notice_routes_reject_unauthenticated_and_missing_capability(): void
    {
        $fixture = $this->workforceFixture();

        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);
        $this->authorizer->deniedCapabilities = ['engagement.notice.read'];
        $this->getJson('/v1/engagement/notices')->assertForbidden()->assertJsonPath('code', 'FORBIDDEN');

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->authorizer->deniedCapabilities = ['engagement.notice.manage'];
        $this->postJson('/v1/engagement/notices', [
            'title' => 'Denied notice',
            'body' => 'Synthetic denied notice body.',
            'audience' => 'ALL',
            'audienceLabel' => 'All',
            'publishAt' => '2026-11-23T00:00:00Z',
            'requiresAck' => false,
        ])->assertForbidden();

        $this->forgetPrincipal();
        $this->getJson('/v1/engagement/notices')->assertUnauthorized()->assertJsonPath('code', 'UNAUTHENTICATED');
    }

    private function publishNotice(int $noticeId): void
    {
        \App\Modules\IAM\Models\Role::query()->firstOrCreate(
            ['code' => 'HR_ADMIN'],
            ['name' => 'Synthetic HR admin', 'purpose' => 'Notice lifecycle fixture', 'status' => 'ACTIVE'],
        );
        $managerId = (int) \App\Modules\Engagement\Models\Notice::query()->whereKey($noticeId)->value('created_by');
        $manager = \App\Modules\IAM\Models\User::query()->findOrFail($managerId);
        \App\Modules\IAM\Models\UserRole::query()->firstOrCreate(
            ['user_id' => $managerId, 'role_code' => 'HR_ADMIN', 'valid_from' => '2026-01-01 00:00:00'],
            ['valid_to' => '9999-12-31 00:00:00', 'granted_by' => null, 'reason' => 'TEST', 'auth_version' => (int) $manager->auth_version, 'created_at' => $this->clock->now()],
        );
        $this->postJson("/v1/engagement/notices/{$noticeId}/submit", [], ['Idempotency-Key' => 'publish-submit-'.bin2hex(random_bytes(4))])->assertCreated();
        $this->postJson("/v1/engagement/notices/{$noticeId}/decision", ['action' => 'APPROVE', 'comment' => 'Synthetic fixture approval.'], ['Idempotency-Key' => 'publish-approve-'.bin2hex(random_bytes(4))])->assertOk();
        $this->postJson("/v1/engagement/notices/{$noticeId}/publish", [], ['Idempotency-Key' => 'publish-final-'.bin2hex(random_bytes(4))])->assertOk();
    }
}
