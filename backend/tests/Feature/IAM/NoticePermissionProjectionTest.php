<?php

declare(strict_types=1);

namespace Tests\Feature\IAM;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\Role;
use App\Modules\IAM\Models\RolePage;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Models\UserRole;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/**
 * Proves the notice page/action projection for the four least-privilege
 * profiles. Capability presence alone must not add pageless actions.
 */
final class NoticePermissionProjectionTest extends TestCase
{
    use RefreshDatabase;

    private FrozenClock $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = new FrozenClock('2026-11-30T10:00:00Z');
        $this->app->instance(Clock::class, $this->clock);
        $this->artisan('iam:sync-catalog', ['--reason' => 'synthetic notice projection baseline'])
            ->assertExitCode(0);
    }

    public function test_read_only_profile_gets_read_and_acknowledge_actions_only(): void
    {
        $user = $this->userWithNoticeRole('NOTICE_READER', [
            'engagement.notice.read' => FieldProfile::P1_INTERNAL,
        ], grantPage: true);

        $projection = $this->projection($user);
        $actions = $projection['page_actions']['notices'] ?? [];

        $this->assertContains('engagementNoticesAcknowledge', $actions);
        foreach ([
            'engagement.notices.create',
            'engagement.notices.update',
            'engagement.notices.submit',
            'engagement.notices.decide',
            'engagement.notices.publish-approved',
            'engagement.notices.retract',
            'engagement.notices.trash',
        ] as $denied) {
            $this->assertNotContains($denied, $actions);
        }
    }

    public function test_manager_profile_gets_draft_and_trash_actions_but_not_publish_or_retract(): void
    {
        $user = $this->userWithNoticeRole('NOTICE_MANAGER', [
            'engagement.notice.read' => FieldProfile::P1_INTERNAL,
            'engagement.notice.manage' => FieldProfile::P1_INTERNAL,
        ], grantPage: true);

        $actions = $this->projection($user)['page_actions']['notices'] ?? [];

        foreach ([
            'engagement.notices.create',
            'engagement.notices.update',
            'engagement.notices.create-revision',
            'engagement.notices.submit',
            'engagement.notices.archive',
            'engagement.notices.restore',
            'engagement.notices.trash',
            'engagement.notices.restore-trash',
        ] as $allowed) {
            $this->assertContains($allowed, $actions);
        }
        foreach ([
            'engagement.notices.decide',
            'engagement.notices.publish-approved',
            'engagement.notices.retract',
        ] as $denied) {
            $this->assertNotContains($denied, $actions);
        }
    }

    public function test_publisher_profile_gets_decide_publish_and_retract_without_manage_grants(): void
    {
        $user = $this->userWithNoticeRole('NOTICE_PUBLISHER', [
            'engagement.notice.read' => FieldProfile::P1_INTERNAL,
            'engagement.notice.publish' => FieldProfile::P1_INTERNAL,
        ], grantPage: true);

        $actions = $this->projection($user)['page_actions']['notices'] ?? [];

        foreach ([
            'engagement.notices.decide',
            'engagement.notices.publish-approved',
            'engagement.notices.retract',
        ] as $allowed) {
            $this->assertContains($allowed, $actions);
        }
        foreach ([
            'engagement.notices.create',
            'engagement.notices.update',
            'engagement.notices.submit',
            'engagement.notices.trash',
            'engagement.notices.restore-trash',
        ] as $denied) {
            $this->assertNotContains($denied, $actions);
        }
    }

    public function test_exporter_profile_does_not_inherit_notice_write_actions(): void
    {
        $user = $this->userWithNoticeRole('NOTICE_EXPORTER', [
            'engagement.notice.export' => FieldProfile::P1_INTERNAL,
        ], grantPage: false);

        $projection = $this->projection($user);

        $this->assertArrayNotHasKey('notices', $this->rowsByPageCode($projection['accessible_pages']));
        $this->assertArrayNotHasKey('notices', $projection['page_actions']);
        $this->assertContains('engagement.notice.export', $projection['actions']);
    }

    public function test_menu_group_and_capability_do_not_grant_notice_page_actions(): void
    {
        $user = $this->userWithNoticeRole('NOTICE_PAGE_ABSENT', [
            'engagement.notice.manage' => FieldProfile::P1_INTERNAL,
            'engagement.notice.publish' => FieldProfile::P1_INTERNAL,
        ], grantPage: false);

        $projection = $this->projection($user);

        $this->assertArrayNotHasKey('notices', $this->rowsByPageCode($projection['accessible_pages']));
        $this->assertArrayNotHasKey('notices', $projection['page_actions']);
        $this->assertContains('engagement.notice.manage', $projection['actions']);
        $this->assertContains('engagement.notice.publish', $projection['actions']);
    }

    /**
     * @param  array<string, FieldProfile>  $capabilities
     */
    private function userWithNoticeRole(string $roleCode, array $capabilities, bool $grantPage): User
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $role = Role::query()->create([
            'code' => $roleCode,
            'name' => 'Synthetic '.$roleCode,
            'kind' => 'NORMAL',
            'status' => 'ACTIVE',
            'purpose' => 'Synthetic notice projection role.',
            'expires_at' => null,
        ]);
        $assignment = UserRole::query()->create([
            'user_id' => (int) $user->id,
            'role_code' => $role->code,
            'valid_from' => '2026-01-01 00:00:00',
            'valid_to' => '2027-01-01 00:00:00',
            'granted_by' => null,
            'reason' => 'TEST',
            'auth_version' => (int) $user->auth_version,
            'created_at' => $this->clock->now(),
        ]);

        if ($grantPage) {
            RolePage::query()->create([
                'role_code' => $role->code,
                'page_code' => 'notices',
                'created_at' => $this->clock->now(),
            ]);
        }

        foreach ($capabilities as $capability => $profile) {
            AuthorityBinding::query()->create([
                'principal_id' => (int) $user->id,
                'capability_code' => $capability,
                'anchor_type' => AnchorType::COMPANY->value,
                'anchor_id' => null,
                'anchor_key' => 0,
                'field_profile' => $profile->value,
                'purpose_code' => $role->code,
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
                'source_type' => 'ROLE',
                'source_id' => (int) $assignment->id,
                'source_binding_key' => (string) $assignment->binding_key,
                'auth_version' => (int) $user->auth_version,
                'created_at' => $this->clock->now(),
            ]);
        }

        return $user;
    }

    /**
     * @return array<string, mixed>
     */
    private function projection(User $user): array
    {
        return app(\App\Modules\IAM\Authorization\PermissionProjection::class)
            ->forUser((int) $user->id, (int) $user->auth_version);
    }

    /**
     * @param  list<array<string, mixed>>  $rows
     * @return array<string, array<string, mixed>>
     */
    private function rowsByPageCode(array $rows): array
    {
        return array_column($rows, null, 'page_code');
    }
}
