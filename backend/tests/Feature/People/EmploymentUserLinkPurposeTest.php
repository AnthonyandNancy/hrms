<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\IAM\Models\User;
use App\Modules\People\Authorization\EloquentPersonEmploymentDirectory;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\People\Contracts\PeopleEmploymentWriter;
use App\Modules\People\Models\EmploymentUserLink;
use App\Modules\People\Services\EloquentNoticeAudienceDirectory;
use App\Modules\People\Services\EmploymentLifecycleDirectoryService;
use Tests\Support\PeopleTestCase;

/**
 * REVIEW-P3-001 (approver-first): a WORKFLOW_APPROVER link must never hide a
 * real account/employment identity link created later for the same tuple.
 * The fix must preserve the historical approver link instead of silently
 * dropping it.
 */
final class EmploymentUserLinkPurposeTest extends PeopleTestCase
{
    public function test_link_user_creates_identity_semantics_when_approver_link_exists_first(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('PURPOSE-ORG');
        $employment = $scenario->employment($scenario->person(), 'PURPOSE-E001');
        $scenario->assignment($employment, $org);
        $user = User::factory()->create(['username' => 'purpose.approver', 'auth_version' => 1]);

        $approver = EmploymentUserLink::query()->create([
            'user_id' => (int) $user->id,
            'employment_id' => (int) $employment->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'DEMO_APPROVER_SEED',
            'link_purpose' => EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
        ]);

        app(PeopleEmploymentWriter::class)->linkUser(
            userId: (int) $user->id,
            employmentId: (int) $employment->id,
            validFrom: '2026-01-01',
            validTo: null,
            actorUserId: 1,
        );

        // Identity readers must now see the employment.
        $personDirectory = app(EloquentPersonEmploymentDirectory::class);
        $this->assertSame([(int) $employment->id], $personDirectory->employmentIdsForUser((int) $user->id, '2026-11-23'));
        $this->assertSame((int) $user->id, $personDirectory->findEmployment((int) $employment->id)?->userId);
        $this->assertSame((int) $employment->id, app(PeopleDirectory::class)->employmentForUser((int) $user->id));
        $this->assertSame([(int) $user->id], app(EmploymentLifecycleDirectoryService::class)
            ->linkedUserIds((int) $employment->id, '2026-11-23'));
        $this->assertSame([(int) $user->id], app(EloquentNoticeAudienceDirectory::class)
            ->userIdsForEmployments([(int) $employment->id], '2026-11-23'));

        // Historical approver evidence must remain intact.
        $this->assertDatabaseHas('employment_user_links', [
            'id' => (int) $approver->id,
            'link_purpose' => EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
            'source_type' => 'DEMO_APPROVER_SEED',
        ]);

        // The identity link must be a distinct row rather than a silent
        // mutation of the historical approver row.
        $identity = EmploymentUserLink::query()
            ->where('user_id', (int) $user->id)
            ->where('employment_id', (int) $employment->id)
            ->where('link_purpose', EmploymentUserLink::PURPOSE_IDENTITY)
            ->first();
        $this->assertNotNull($identity);
        $this->assertNotSame((int) $approver->id, (int) $identity->id);
    }

    public function test_link_user_is_idempotent_and_does_not_create_duplicate_identity_rows(): void
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('PURPOSE-IDEMP-ORG');
        $employment = $scenario->employment($scenario->person(), 'PURPOSE-E002');
        $scenario->assignment($employment, $org);
        $user = User::factory()->create(['username' => 'purpose.idemp', 'auth_version' => 1]);

        EmploymentUserLink::query()->create([
            'user_id' => (int) $user->id,
            'employment_id' => (int) $employment->id,
            'valid_from' => '2026-01-01',
            'valid_to' => '9999-12-31',
            'recorded_at' => $this->clock->now(),
            'source_type' => 'DEMO_APPROVER_SEED',
            'link_purpose' => EmploymentUserLink::PURPOSE_WORKFLOW_APPROVER,
        ]);

        app(PeopleEmploymentWriter::class)->linkUser((int) $user->id, (int) $employment->id, '2026-01-01', null, 1);
        app(PeopleEmploymentWriter::class)->linkUser((int) $user->id, (int) $employment->id, '2026-01-01', null, 1);

        $this->assertSame(1, EmploymentUserLink::query()
            ->where('user_id', (int) $user->id)
            ->where('employment_id', (int) $employment->id)
            ->where('link_purpose', EmploymentUserLink::PURPOSE_IDENTITY)
            ->count());
        $this->assertSame(2, EmploymentUserLink::query()
            ->where('user_id', (int) $user->id)
            ->where('employment_id', (int) $employment->id)
            ->count());
    }
}
