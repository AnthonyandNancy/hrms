<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Models\Notice;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

/**
 * Proves the notice lifecycle authorization chain: a manage-only actor cannot
 * publish/retract/decide, and every lifecycle action denies without the
 * capability even when the object is otherwise in a valid state.
 */
final class NoticeLifecycleAuthorizationTest extends PeopleTestCase
{
    use EngagementFixture;

    public function test_publish_and_retract_deny_a_manage_only_capability_actor(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new class implements Authorizer
        {
            public function constrain(\Illuminate\Database\Eloquent\Builder $query, \App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): \Illuminate\Database\Eloquent\Builder
            {
                return $query;
            }

            public function permits(\App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): bool
            {
                return $capability === 'engagement.notice.manage';
            }

            public function allows(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\AnchorRef $anchor, string $businessDate): bool
            {
                return $capability === 'engagement.notice.manage';
            }

            public function fields(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\ResourceRef $row): \App\Shared\Authorization\FieldSet
            {
                return new \App\Shared\Authorization\FieldSet(['*' => FieldProfile::P1_INTERNAL], exportUnlocked: false);
            }
        });
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $notice = $this->publishedNotice($fixture['manager_id']);

        $this->postJson('/v1/engagement/notices/'.$notice->id.'/retract')
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
        $this->postJson('/v1/engagement/notices/'.$notice->id.'/publish')
            ->assertForbidden()
            ->assertJsonPath('data.reason', 'CAPABILITY_DENIED');
    }

    public function test_manage_only_actor_can_trash_a_retracted_revision_but_not_archive_a_published_one(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new class implements Authorizer
        {
            public function constrain(\Illuminate\Database\Eloquent\Builder $query, \App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): \Illuminate\Database\Eloquent\Builder
            {
                return $query;
            }

            public function permits(\App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): bool
            {
                return $capability === 'engagement.notice.manage';
            }

            public function allows(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\AnchorRef $anchor, string $businessDate): bool
            {
                return $capability === 'engagement.notice.manage';
            }

            public function fields(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\ResourceRef $row): \App\Shared\Authorization\FieldSet
            {
                return new \App\Shared\Authorization\FieldSet(['*' => FieldProfile::P1_INTERNAL], exportUnlocked: false);
            }
        });
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $retracted = $this->publishedNotice($fixture['manager_id']);
        $retracted->forceFill(['status' => Notice::STATUS_RETRACTED])->save();

        $this->deleteJson('/v1/engagement/notices/'.$retracted->id, ['reason' => 'Synthetic manage-only trash'])
            ->assertOk();

        $published = $this->publishedNotice($fixture['manager_id']);
        $this->deleteJson('/v1/engagement/notices/'.$published->id)
            ->assertStatus(409)
            ->assertJsonPath('data.reason', 'NOTICE_NOT_TRASHABLE');
    }

    public function test_publish_only_non_author_can_retract_and_publish_within_object_scope(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new class implements Authorizer
        {
            public function constrain(\Illuminate\Database\Eloquent\Builder $query, \App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): \Illuminate\Database\Eloquent\Builder
            {
                return $query;
            }

            public function permits(\App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): bool
            {
                return in_array($capability, ['engagement.notice.read', 'engagement.notice.publish'], true);
            }

            public function allows(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\AnchorRef $anchor, string $businessDate): bool
            {
                return in_array($capability, ['engagement.notice.read', 'engagement.notice.publish'], true);
            }

            public function fields(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\ResourceRef $row): \App\Shared\Authorization\FieldSet
            {
                return new \App\Shared\Authorization\FieldSet(['*' => FieldProfile::P1_INTERNAL], exportUnlocked: false);
            }
        });
        $this->actAs($fixture['user_a_id'], $fixture['employment_a_id']);

        $published = $this->publishedNotice($fixture['manager_id']);
        $this->postJson('/v1/engagement/notices/'.$published->id.'/retract')
            ->assertOk()
            ->assertJsonPath('data.status', 'RETRACTED');

        $approved = $this->publishedNotice($fixture['manager_id']);
        $approved->forceFill(['status' => Notice::STATUS_APPROVED])->save();
        $this->postJson('/v1/engagement/notices/'.$approved->id.'/publish')
            ->assertOk()
            ->assertJsonPath('data.status', 'PUBLISHED');
    }

    public function test_publish_only_non_author_cannot_publish_outside_the_notice_object_scope(): void
    {
        $fixture = $this->workforceFixture();
        $notice = Notice::query()->create([
            'title' => 'Org-scoped publication authority',
            'body' => 'Synthetic body for object-scope publication authority.',
            'audience_json' => ['type' => 'ORG', 'label' => 'Org A', 'org_unit_ids' => [$fixture['org_a_id']]],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_APPROVED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);
        $this->app->instance(Authorizer::class, new class implements Authorizer
        {
            public function constrain(\Illuminate\Database\Eloquent\Builder $query, \App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): \Illuminate\Database\Eloquent\Builder
            {
                return $query;
            }

            public function permits(\App\Modules\IAM\Contracts\Principal $principal, string $capability, string $businessDate): bool
            {
                return $capability === 'engagement.notice.publish';
            }

            public function allows(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\AnchorRef $anchor, string $businessDate): bool
            {
                // The principal holds publish only over an unrelated org, so
                // the notice's audience and the principal's own org are both
                // outside that grant.
                return $capability === 'engagement.notice.publish'
                    && $anchor->type === \App\Shared\Authorization\AnchorType::ORG_UNIT
                    && $anchor->id === 999999;
            }

            public function fields(\App\Modules\IAM\Contracts\Principal $principal, string $capability, \App\Shared\Authorization\ResourceRef $row): \App\Shared\Authorization\FieldSet
            {
                return new \App\Shared\Authorization\FieldSet(['*' => FieldProfile::P1_INTERNAL], exportUnlocked: false);
            }
        });
        $this->actAs($fixture['user_b_id'], $fixture['employment_b_id']);

        $policy = $this->app->make(\App\Modules\Engagement\Services\NoticeAccessPolicy::class);
        $this->assertFalse($policy->canPublish($this->app->make(\App\Modules\IAM\Contracts\Principal::class), $notice, '2026-11-23'));
        $this->assertSame(Notice::STATUS_APPROVED, (string) $notice->refresh()->status);
    }

    private function publishedNotice(int $managerId): Notice
    {
        $notice = Notice::query()->create([
            'title' => 'Synthetic published lifecycle authorization notice',
            'body' => 'Synthetic body used to prove lifecycle authorization.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All employees'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $managerId,
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);
        $notice->forceFill(['status' => Notice::STATUS_PUBLISHED])->save();

        return $notice;
    }
}
