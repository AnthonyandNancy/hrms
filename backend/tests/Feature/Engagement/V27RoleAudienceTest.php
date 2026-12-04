<?php

declare(strict_types=1);

namespace Tests\Feature\Engagement;

use App\Modules\Engagement\Contracts\NoticeWorkspaceDirectory;
use App\Modules\Engagement\Models\Notice;
use App\Modules\Engagement\Models\NoticeAudienceSnapshot;
use App\Modules\Engagement\Models\Notification;
use App\Modules\Engagement\Services\NoticeAccessPolicy;
use App\Modules\IAM\Contracts\UserAudienceDirectory;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\AllowAllAuthorizer;
use Tests\Support\EngagementAuthorizer;
use Tests\Support\EngagementFixture;
use Tests\Support\PeopleTestCase;

final class V27RoleAudienceTest extends PeopleTestCase
{
    use EngagementFixture;

    /**
     * @param  array<string, mixed>  $userData
     * @param  array<string, mixed>  $roleData
     * @param  array<string, mixed>  $bindingData
     */
    #[DataProvider('membershipCases')]
    public function test_both_audience_lookups_use_only_effective_role_membership(
        bool $effective,
        array $userData = [],
        array $roleData = [],
        array $bindingData = [],
    ): void {
        $user = User::factory()->create($userData + ['auth_version' => 3]);
        $role = Role::query()->create($roleData + ['code' => 'V27_NOTICE_TEST', 'name' => 'Synthetic notice role', 'purpose' => 'Test']);
        $this->bindRole($user->id, $role->code, $bindingData);

        $directory = app(UserAudienceDirectory::class);
        $this->assertSame(
            [$effective ? [$user->id] : [], $effective ? [$role->code] : []],
            [$directory->userIdsWithRoles([$role->code], '2026-11-24'), $directory->roleCodesForUser($user->id, '2026-11-24')],
        );
    }

    /** @return iterable<string, list<mixed>> */
    public static function membershipCases(): iterable
    {
        yield 'role expiry remains active through the preceding UTC date' => [true, [], ['expires_at' => '2026-11-25 12:00:00']];
        yield 'non-midnight binding starts within the requested UTC day' => [true, [], [], ['valid_from' => '2026-11-24 10:00:00']];
        yield 'open-ended binding' => [true, [], [], ['valid_to' => null]];
        yield 'old auth version' => [false, [], [], ['auth_version' => 2]];
        yield 'disabled user' => [false, ['status' => User::STATUS_DISABLED]];
        yield 'disabled role' => [false, [], ['status' => 'DISABLED']];
        yield 'role expiry date is the first invalid UTC date at midnight' => [false, [], ['expires_at' => '2026-11-24 00:00:00']];
        yield 'legacy role expiry later on the first invalid UTC date is still invalid' => [false, [], ['expires_at' => '2026-11-24 12:00:00']];
        yield 'role expiry before the requested UTC date' => [false, [], ['expires_at' => '2026-11-23 00:59:59']];
        yield 'binding ended at start of requested day' => [false, [], [], ['valid_to' => '2026-11-24 00:00:00']];
        yield 'binding starts at end of requested day' => [false, [], [], ['valid_from' => '2026-11-25 00:00:00']];
        yield 'revoked state' => [false, [], [], ['state' => 'REVOKED']];
        yield 'revocation timestamp' => [false, [], [], ['revoked_at' => '2026-11-23 00:00:00']];
    }

    public function test_empty_role_snapshot_does_not_grant_later_members_notice_access_or_delivery(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $role = Role::query()->create(['code' => 'V27_EMPTY_SNAPSHOT', 'name' => 'Synthetic empty snapshot role', 'purpose' => 'Test']);
        $member = User::factory()->create(['auth_version' => 4]);

        $created = $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic empty snapshot announcement',
            'body' => 'A later role member must not enter this frozen recipient set.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()
            ->assertJsonPath('data.audienceCount', 0);
        $noticeId = (int) $created->json('data.id');
        $this->publishNoticeFixture($noticeId);

        $this->assertSame(0, NoticeAudienceSnapshot::query()->where('notice_id', $noticeId)->count());
        $this->assertSame(0, Notification::query()->where('type', 'NOTICE_PUBLISHED')->count());

        $this->bindRole($member->id, $role->code, ['auth_version' => $member->auth_version]);

        $this->actAs($member->id);
        $listed = $this->getJson('/v1/engagement/notices')->assertOk();
        $this->assertNotContains($noticeId, array_column($listed->json('data.items'), 'id'), json_encode($listed->json('data'), JSON_THROW_ON_ERROR));
        $this->getJson('/v1/engagement/notices/'.$noticeId)->assertNotFound();

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/audience')
            ->assertOk()
            ->assertJsonPath('data.recipientCount', 1);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 0);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads/export?fields=user_id')
            ->assertOk()
            ->assertJsonPath('data.row_count', 0);
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/remind')
            ->assertOk()
            ->assertJsonPath('data.reminded_count', 0);
        $this->assertSame(0, Notification::query()->where('type', 'NOTICE_REMINDER')->count());

        $notification = Notification::query()->create([
            'user_id' => (int) $member->id,
            'type' => 'NOTICE_PUBLISHED',
            'payload_json' => ['notice_id' => $noticeId, 'requires_ack' => false],
        ]);
        $this->actAs($member->id);
        $this->getJson('/v1/engagement/notifications')
            ->assertOk()
            ->assertJsonPath('data.0.valid', false)
            ->assertJsonPath('data.0.payload', []);
        $this->postJson('/v1/engagement/notifications/'.$notification->id.'/read')->assertNotFound();
    }

    public function test_archived_published_notice_keeps_empty_snapshot_read_and_export_counts(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_ARCHIVED_SNAPSHOT', 'name' => 'Synthetic archive role', 'purpose' => 'Test']);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic archived empty snapshot notice',
            'body' => 'This notice was published without a role recipient.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->assertJsonPath('data.audienceCount', 0)->json('data.id');
        $this->publishNoticeFixture($noticeId);

        $this->postJson('/v1/engagement/notices/'.$noticeId.'/archive', ['reason' => 'Synthetic empty-snapshot archive.'], [
            'Idempotency-Key' => 'v27-empty-snapshot-archive',
        ])->assertOk()->assertJsonPath('data.status', 'ARCHIVED');
        $notice = Notice::query()->findOrFail($noticeId);
        $this->bindRole($recipient->id, $role->code, ['auth_version' => $recipient->auth_version]);

        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 0);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads/export?fields=user_id')
            ->assertOk()
            ->assertJsonPath('data.row_count', 0);
        $this->assertSame(0, (int) $notice->fresh()->audience_count);
        $this->assertSame(0, NoticeAudienceSnapshot::query()->where('notice_id', $noticeId)->count());
    }

    public function test_archived_notices_without_publication_provenance_do_not_fall_back_to_live_membership(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_UNKNOWN_ARCHIVE', 'name' => 'Synthetic unknown archive role', 'purpose' => 'Test']);
        $member = User::query()->findOrFail($fixture['user_a_id']);
        $this->bindRole($member->id, $role->code, ['auth_version' => $member->auth_version]);

        $historicalArchive = Notice::query()->create([
            'title' => 'Synthetic archive with unknown publication history',
            'body' => 'No historical recipient snapshot or archive provenance exists.',
            'audience_json' => ['type' => 'ROLE', 'label' => 'Unknown history', 'role_codes' => [$role->code]],
            'publish_at' => '2026-11-22 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_ARCHIVED,
            'requires_ack' => true,
            'audience_count' => 1,
        ]);
        $archivedDraft = Notice::query()->create([
            'title' => 'Synthetic archived draft with scheduled publication',
            'body' => 'A draft schedule does not prove publication.',
            'audience_json' => ['type' => 'ROLE', 'label' => 'Archived draft', 'role_codes' => [$role->code]],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_ARCHIVED,
            'archive_previous_status' => Notice::STATUS_DRAFT,
            'requires_ack' => true,
            'audience_count' => 1,
        ]);

        $this->assertSame([], NoticeAudienceSnapshot::query()->whereIn('notice_id', [$historicalArchive->id, $archivedDraft->id])->pluck('user_id')->all());
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        foreach ([$historicalArchive, $archivedDraft] as $notice) {
            $this->getJson('/v1/engagement/notices/'.$notice->id.'/reads')
                ->assertOk()
                ->assertJsonPath('data.read_count', 0)
                ->assertJsonPath('data.unread_count', 0)
                ->assertJsonPath('data.read_user_ids', [])
                ->assertJsonPath('data.unread_user_ids', []);
        }
    }

    public function test_archived_published_notice_uses_frozen_recipient_ids_after_live_role_change(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_ARCHIVED_RECIPIENT', 'name' => 'Synthetic archived recipient role', 'purpose' => 'Test']);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);
        $this->bindRole($recipient->id, $role->code, ['auth_version' => $recipient->auth_version]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic archived frozen recipient notice',
            'body' => 'The published recipient remains frozen after live role changes.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->assertJsonPath('data.audienceCount', 1)->json('data.id');
        $this->publishNoticeFixture($noticeId);
        $snapshotBefore = NoticeAudienceSnapshot::query()
            ->where('notice_id', $noticeId)
            ->get()
            ->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())
            ->all();

        $this->postJson('/v1/engagement/notices/'.$noticeId.'/archive', ['reason' => 'Synthetic archival regression.'])
            ->assertOk()
            ->assertJsonPath('data.status', 'ARCHIVED');
        UserRole::query()->where('user_id', $recipient->id)->where('role_code', $role->code)->delete();

        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 1)
            ->assertJsonPath('data.unread_user_ids.0', $recipient->id);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads/export?fields=user_id')
            ->assertOk()
            ->assertJsonPath('data.row_count', 0);
        $this->assertSame($snapshotBefore, NoticeAudienceSnapshot::query()->where('notice_id', $noticeId)->get()->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())->all());
        $this->assertSame(1, (int) Notice::query()->whereKey($noticeId)->value('audience_count'));
    }

    public function test_archive_restore_and_fresh_key_republish_keep_published_snapshot_immutable(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_ARCHIVE_RESTORE', 'name' => 'Synthetic archive restore role', 'purpose' => 'Test']);
        $firstRecipient = User::query()->findOrFail($fixture['user_a_id']);
        $laterRecipient = User::query()->findOrFail($fixture['user_b_id']);
        $this->bindRole($firstRecipient->id, $role->code, ['auth_version' => $firstRecipient->auth_version]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic archived restored immutable notice',
            'body' => 'Archive and restore must not turn publication into a new audience resolution.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->assertJsonPath('data.audienceCount', 1)->json('data.id');
        $this->publishNoticeFixture($noticeId);
        $snapshotBefore = NoticeAudienceSnapshot::query()
            ->where('notice_id', $noticeId)
            ->orderBy('user_id')
            ->get()
            ->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())
            ->all();

        $noticeQueries = [];
        DB::listen(static function (QueryExecuted $query) use (&$noticeQueries): void {
            if (str_contains(strtolower($query->sql), 'notices') && str_starts_with(ltrim(strtolower($query->sql)), 'select')) {
                $noticeQueries[] = ['sql' => strtolower($query->sql), 'transaction_level' => DB::transactionLevel()];
            }
        });
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/archive', ['reason' => 'Synthetic archive lock test.'], [
            'Idempotency-Key' => 'v27-archive-lock-test',
        ])->assertOk()->assertJsonPath('data.status', 'ARCHIVED');
        $this->assertSame(Notice::STATUS_PUBLISHED, (string) Notice::query()->whereKey($noticeId)->value('archive_previous_status'));
        $this->assertNotEmpty($noticeQueries);
        $archiveSelectLevels = array_column(array_slice($noticeQueries, 0, 2), 'transaction_level');
        $this->assertGreaterThanOrEqual(3, min($archiveSelectLevels));
        $queriesAfterArchive = count($noticeQueries);

        $this->postJson('/v1/engagement/notices/'.$noticeId.'/restore', [], [
            'Idempotency-Key' => 'v27-restore-lock-test',
        ])->assertOk()->assertJsonPath('data.status', 'PUBLISHED');
        $this->assertGreaterThan($queriesAfterArchive, count($noticeQueries));
        $restoreSelectLevels = array_column(array_slice($noticeQueries, $queriesAfterArchive, 2), 'transaction_level');
        $this->assertGreaterThanOrEqual(3, min($restoreSelectLevels));

        $this->bindRole($laterRecipient->id, $role->code, ['auth_version' => $laterRecipient->auth_version]);
        $republishAudienceQueries = [];
        DB::listen(static function (QueryExecuted $query) use (&$republishAudienceQueries): void {
            if (str_contains(strtolower($query->sql), 'user_roles')) {
                $republishAudienceQueries[] = $query->sql;
            }
        });
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/publish', [], [
            'Idempotency-Key' => 'v27-republish-after-restore',
        ])->assertOk()->assertJsonPath('data.audienceCount', 1);
        $this->assertSame([], $republishAudienceQueries);
        $snapshotAfter = NoticeAudienceSnapshot::query()
            ->where('notice_id', $noticeId)
            ->orderBy('user_id')
            ->get()
            ->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())
            ->all();
        $this->assertSame($snapshotBefore, $snapshotAfter);
        $this->assertSame(1, (int) Notice::query()->whereKey($noticeId)->value('audience_count'));
        $this->assertSame(0, Notification::query()->where('user_id', $laterRecipient->id)->where('type', 'NOTICE_PUBLISHED')->count());
    }

    public function test_archived_retracted_publication_keeps_frozen_recipients_after_live_role_change(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_ARCHIVED_RETRACTED', 'name' => 'Synthetic archived retracted role', 'purpose' => 'Test']);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);
        $this->bindRole($recipient->id, $role->code, ['auth_version' => $recipient->auth_version]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic archived retracted frozen recipient notice',
            'body' => 'The frozen audience survives retraction and archive.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->assertJsonPath('data.audienceCount', 1)->json('data.id');
        $this->publishNoticeFixture($noticeId);
        $snapshotBefore = NoticeAudienceSnapshot::query()
            ->where('notice_id', $noticeId)
            ->get()
            ->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())
            ->all();

        $this->postJson('/v1/engagement/notices/'.$noticeId.'/retract', [], [
            'Idempotency-Key' => 'v27-retract-before-archive',
        ])->assertOk()->assertJsonPath('data.status', 'RETRACTED');
        UserRole::query()->where('user_id', $recipient->id)->where('role_code', $role->code)->delete();

        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 1)
            ->assertJsonPath('data.unread_user_ids.0', $recipient->id);

        $this->postJson('/v1/engagement/notices/'.$noticeId.'/archive', ['reason' => 'Synthetic archive after retraction.'], [
            'Idempotency-Key' => 'v27-archive-after-retract',
        ])->assertOk()->assertJsonPath('data.status', 'ARCHIVED');
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 1)
            ->assertJsonPath('data.unread_user_ids.0', $recipient->id);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads/export?fields=user_id')
            ->assertOk()
            ->assertJsonPath('data.row_count', 0);
        $this->assertSame($snapshotBefore, NoticeAudienceSnapshot::query()->where('notice_id', $noticeId)->get()->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())->all());
        $this->assertSame(1, (int) Notice::query()->whereKey($noticeId)->value('audience_count'));
    }

    public function test_retracted_published_notice_keeps_empty_snapshot_read_and_export_counts(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_RETRACTED_SNAPSHOT', 'name' => 'Synthetic retraction role', 'purpose' => 'Test']);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic retracted empty snapshot notice',
            'body' => 'This notice was published without a role recipient.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->assertJsonPath('data.audienceCount', 0)->json('data.id');
        $this->publishNoticeFixture($noticeId);
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/retract', [], [
            'Idempotency-Key' => 'v27-empty-snapshot-retract',
        ])->assertOk()->assertJsonPath('data.status', 'RETRACTED');
        $this->bindRole($recipient->id, $role->code, ['auth_version' => $recipient->auth_version]);

        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 0);

        $this->postJson('/v1/engagement/notices/'.$noticeId.'/archive', ['reason' => 'Synthetic archive after retraction.'], [
            'Idempotency-Key' => 'v27-empty-snapshot-archive-after-retract',
        ])->assertOk()->assertJsonPath('data.status', 'ARCHIVED');

        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads')
            ->assertOk()
            ->assertJsonPath('data.read_count', 0)
            ->assertJsonPath('data.unread_count', 0);
        $this->getJson('/v1/engagement/notices/'.$noticeId.'/reads/export?fields=user_id')
            ->assertOk()
            ->assertJsonPath('data.row_count', 0);
    }

    public function test_workspace_and_dashboard_teasers_require_a_frozen_all_recipient_snapshot(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new AllowAllAuthorizer);
        $emptyMember = User::query()->findOrFail($fixture['user_a_id']);
        $frozenMember = User::query()->findOrFail($fixture['user_b_id']);
        $emptyNotice = Notice::query()->create([
            'title' => 'Synthetic empty snapshot teaser',
            'body' => 'This historical ALL notice has no frozen recipients.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 0,
        ]);
        $frozenNotice = Notice::query()->create([
            'title' => 'Synthetic frozen recipient teaser',
            'body' => 'This historical ALL notice has a frozen recipient.',
            'audience_json' => ['type' => 'ALL', 'label' => 'All'],
            'publish_at' => '2026-11-23 00:00:00',
            'created_by' => $fixture['manager_id'],
            'status' => Notice::STATUS_PUBLISHED,
            'requires_ack' => false,
            'audience_count' => 1,
        ]);
        NoticeAudienceSnapshot::query()->create([
            'notice_id' => (int) $frozenNotice->id,
            'user_id' => (int) $frozenMember->id,
            'recorded_at' => '2026-11-23 00:00:00',
        ]);

        $directory = app(NoticeWorkspaceDirectory::class);
        $emptyTeasers = $directory->forUser((int) $emptyMember->id);
        $this->assertNotContains((int) $emptyNotice->id, array_column($emptyTeasers, 'id'));
        $this->assertContains((int) $frozenNotice->id, array_column($directory->forUser((int) $frozenMember->id), 'id'));

        $this->actAs($emptyMember->id, $fixture['employment_a_id']);
        $this->grantWorkspaceNoticeRead($emptyMember);
        $workspace = $this->getJson('/v1/me/workspace')->assertOk();
        $this->assertNotContains((int) $emptyNotice->id, array_column($workspace->json('data.notices'), 'id'));

        $dashboard = $this->getJson('/v1/reporting/dashboard?as_of=2026-11-23')->assertOk();
        $this->assertNotContains((int) $emptyNotice->id, array_column($dashboard->json('data.recentNotices'), 'id'));
    }

    public function test_publish_resolves_recipients_inside_the_publication_transaction(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_PUBLISH_TX', 'name' => 'Synthetic transaction role', 'purpose' => 'Test']);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);
        $this->bindRole($recipient->id, $role->code, ['auth_version' => $recipient->auth_version]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic publish transaction notice',
            'body' => 'Audience resolution and snapshot commit must share a transaction.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->json('data.id');
        Notice::query()->whereKey($noticeId)->update(['status' => Notice::STATUS_APPROVED]);
        $this->assertSame(0, NoticeAudienceSnapshot::query()->where('notice_id', $noticeId)->count());
        $this->assertSame(0, Notification::query()->where('type', 'NOTICE_PUBLISHED')->count());

        $resolutionTransactionLevels = [];
        $noticeLockQueries = [];
        DB::listen(static function (QueryExecuted $query) use (&$resolutionTransactionLevels, &$noticeLockQueries): void {
            $sql = strtolower($query->sql);
            if (str_contains($sql, 'user_roles')) {
                $resolutionTransactionLevels[] = DB::transactionLevel();
            }
            if (str_contains($sql, 'notices') && str_starts_with(ltrim($sql), 'select')) {
                $noticeLockQueries[] = ['sql' => $sql, 'transaction_level' => DB::transactionLevel()];
            }
        });

        $transactionLevelBeforeRequest = DB::transactionLevel();
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/publish', [], [
            'Idempotency-Key' => 'v27-publish-transaction-level',
        ])->assertOk()->assertJsonPath('data.audienceCount', 1);

        $this->assertNotEmpty($resolutionTransactionLevels);
        $this->assertGreaterThanOrEqual($transactionLevelBeforeRequest + 2, min($resolutionTransactionLevels));
        $this->assertNotEmpty($noticeLockQueries);
        $this->assertSame('sqlite', DB::connection()->getDriverName());
        $this->assertGreaterThanOrEqual($transactionLevelBeforeRequest + 2, min(array_column($noticeLockQueries, 'transaction_level')));
        $this->assertStringNotContainsString('for update', implode(' ', array_column($noticeLockQueries, 'sql')));
    }

    public function test_republishing_with_a_new_idempotency_key_does_not_expand_frozen_recipients(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_REPUBLISH_TEST', 'name' => 'Synthetic republish role', 'purpose' => 'Test']);
        $firstRecipient = User::query()->findOrFail($fixture['user_a_id']);
        $laterRecipient = User::query()->findOrFail($fixture['user_b_id']);
        $this->bindRole($firstRecipient->id, $role->code, ['auth_version' => $firstRecipient->auth_version]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic frozen announcement',
            'body' => 'A newly added role member must not enter on republish.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->json('data.id');
        $this->publishNoticeFixture($noticeId);

        $snapshotBefore = NoticeAudienceSnapshot::query()
            ->where('notice_id', $noticeId)
            ->orderBy('user_id')
            ->get()
            ->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())
            ->all();
        $this->assertSame([$firstRecipient->id], array_column($snapshotBefore, 'user_id'));
        $this->assertSame(1, (int) Notice::query()->whereKey($noticeId)->value('audience_count'));
        $this->assertSame(1, Notification::query()->where('type', 'NOTICE_PUBLISHED')->count());

        $this->bindRole($laterRecipient->id, $role->code, ['auth_version' => $laterRecipient->auth_version]);

        $roleResolutionQueries = [];
        DB::listen(static function (QueryExecuted $query) use (&$roleResolutionQueries): void {
            if (str_contains(strtolower($query->sql), 'user_roles')) {
                $roleResolutionQueries[] = $query->sql;
            }
        });

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/publish', [], [
            'Idempotency-Key' => 'v27-republish-with-different-key',
        ])->assertOk()->assertJsonPath('data.audienceCount', 1);
        $this->assertSame([], $roleResolutionQueries);

        $snapshotAfter = NoticeAudienceSnapshot::query()
            ->where('notice_id', $noticeId)
            ->orderBy('user_id')
            ->get()
            ->map(static fn (NoticeAudienceSnapshot $row): array => $row->getAttributes())
            ->all();
        $this->assertSame($snapshotBefore, $snapshotAfter);
        $this->assertSame(1, (int) Notice::query()->whereKey($noticeId)->value('audience_count'));
        $this->assertSame(0, Notification::query()->where('user_id', $laterRecipient->id)->where('type', 'NOTICE_PUBLISHED')->count());

        $this->actAs($laterRecipient->id, $fixture['employment_b_id']);
        $this->getJson('/v1/engagement/notices/'.$noticeId)->assertNotFound();
    }

    public function test_disabling_a_role_hides_published_notice_without_rewriting_recipient_snapshot(): void
    {
        $fixture = $this->workforceFixture();
        $this->app->instance(Authorizer::class, new EngagementAuthorizer($fixture['manager_id']));
        $role = Role::query()->create(['code' => 'V27_SNAPSHOT_TEST', 'name' => 'Synthetic snapshot role', 'purpose' => 'Test']);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);
        $this->bindRole($recipient->id, $role->code, ['auth_version' => $recipient->auth_version]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $noticeId = (int) $this->postJson('/v1/engagement/notices', [
            'title' => 'Synthetic role audience notice',
            'body' => 'The recipient snapshot survives the removal of live audience access.',
            'audience' => 'ROLE',
            'roleCodes' => [$role->code],
            'publishAt' => '2026-11-23T00:00:00Z',
        ])->assertCreated()->json('data.id');
        $this->publishNoticeFixture($noticeId);

        $this->actAs($recipient->id, $fixture['employment_a_id']);
        $this->getJson('/v1/engagement/notices/'.$noticeId)->assertOk();
        $snapshotRows = NoticeAudienceSnapshot::query()->where('notice_id', $noticeId);
        $before = $snapshotRows->sole();
        $this->assertSame($recipient->id, $before->user_id);

        $role->update(['status' => 'DISABLED']);

        $this->getJson('/v1/engagement/notices/'.$noticeId)->assertNotFound();
        $this->assertSame($before->getAttributes(), $snapshotRows->sole()->getAttributes());
    }

    public function test_notice_manage_authorizer_uses_utc_iam_date_while_business_date_remains_explicit(): void
    {
        $this->clock->set('2026-11-23T16:30:00Z');
        $fixture = $this->workforceFixture();
        $principal = $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);

        $allowed = app(NoticeAccessPolicy::class)
            ->canManageAudience($principal, ['type' => 'ALL'], '2026-11-24');

        $this->assertTrue($allowed);
        $dates = array_column($this->authorizer->calls, 'on');
        $this->assertContains('2026-11-23', $dates);
        $this->assertNotContains('2026-11-24', $dates);
    }

    public function test_role_audience_uses_utc_iam_date_while_resolved_on_keeps_the_company_business_date(): void
    {
        $fixture = $this->workforceFixture();
        $this->clock->set('2026-11-23T16:30:00Z');
        $role = Role::query()->create([
            'code' => 'V27_UTC_AUDIENCE',
            'name' => 'Synthetic UTC audience role',
            'purpose' => 'Synthetic notice audience UTC date separation.',
        ]);
        $recipient = User::query()->findOrFail($fixture['user_a_id']);
        UserRole::query()->create([
            'user_id' => (int) $recipient->id,
            'role_code' => (string) $role->code,
            'valid_from' => '2026-11-23 00:00:00',
            'valid_to' => '2026-11-24 00:00:00',
            'granted_by' => null,
            'reason' => 'Synthetic UTC audience fixture',
            'auth_version' => (int) $recipient->auth_version,
            'state' => 'ACTIVE',
            'created_at' => $this->clock->now(),
        ]);

        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $this->postJson('/v1/engagement/notices/audience-preview', [
            'audience' => 'ROLE',
            'roleCodes' => [(string) $role->code],
            'business_date' => '2026-11-24',
        ])
            ->assertOk()
            ->assertJsonPath('data.recipientCount', 1)
            ->assertJsonPath('data.resolvedOn', '2026-11-24');
    }

    public function test_role_audience_creation_rejects_unknown_or_inactive_roles_without_owner_writes(): void
    {
        $fixture = $this->workforceFixture();
        $this->actAs($fixture['manager_id'], $fixture['employment_a_id']);
        $beforeNotices = (int) Notice::query()->count();
        $beforeSnapshots = NoticeAudienceSnapshot::query()->count();

        $payload = [
            'title' => 'Synthetic invalid role audience',
            'body' => 'Mutable role references must be active and lockable.',
            'audience' => 'ROLE',
            'roleCodes' => ['MISSING_NOTICE_ROLE'],
            'publishAt' => '2026-11-23T00:00:00Z',
        ];
        $this->postJson('/v1/engagement/notices', $payload)->assertUnprocessable();
        $this->assertDatabaseCount('notices', $beforeNotices);

        Role::query()->create([
            'code' => 'INACTIVE_NOTICE_ROLE',
            'name' => 'Synthetic inactive notice role',
            'status' => 'DISABLED',
            'purpose' => 'Synthetic inactive role audience fixture',
        ]);
        $payload['roleCodes'] = ['INACTIVE_NOTICE_ROLE'];
        $this->postJson('/v1/engagement/notices', $payload)->assertUnprocessable();

        $this->assertDatabaseCount('notices', $beforeNotices);
        $this->assertSame($beforeSnapshots, NoticeAudienceSnapshot::query()->count());
    }

    private function grantWorkspaceNoticeRead(User $user): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor(AnchorType::COMPANY, null, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => 'engagement.notice.read',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }

    /** @param array<string, mixed> $data */
    private function bindRole(int $userId, string $roleCode, array $data): void
    {
        UserRole::query()->create($data + [
            'user_id' => $userId,
            'role_code' => $roleCode,
            'valid_from' => '2026-11-20 00:00:00',
            'valid_to' => '2026-11-26 00:00:00',
            'auth_version' => 3,
            'reason' => 'Synthetic test binding',
        ]);
    }

    private function publishNoticeFixture(int $noticeId): void
    {
        Role::query()->firstOrCreate(
            ['code' => 'HR_ADMIN'],
            ['name' => 'Synthetic HR admin', 'purpose' => 'V27 notice fixture', 'status' => 'ACTIVE'],
        );
        $managerId = (int) Notice::query()->whereKey($noticeId)->value('created_by');
        $manager = User::query()->findOrFail($managerId);
        UserRole::query()->firstOrCreate(
            ['user_id' => $managerId, 'role_code' => 'HR_ADMIN', 'valid_from' => '2026-01-01 00:00:00'],
            ['valid_to' => '9999-12-31 00:00:00', 'granted_by' => null, 'reason' => 'TEST', 'auth_version' => (int) $manager->auth_version, 'created_at' => $this->clock->now()],
        );
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/submit', [], ['Idempotency-Key' => 'v27-submit-'.bin2hex(random_bytes(4))])->assertCreated();
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/decision', ['action' => 'APPROVE', 'comment' => 'Synthetic V27 approval.'], ['Idempotency-Key' => 'v27-approve-'.bin2hex(random_bytes(4))])->assertOk();
        $this->postJson('/v1/engagement/notices/'.$noticeId.'/publish', [], ['Idempotency-Key' => 'v27-publish-'.bin2hex(random_bytes(4))])->assertOk();
    }
}
