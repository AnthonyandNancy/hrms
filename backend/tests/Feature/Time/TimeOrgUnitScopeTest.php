<?php

declare(strict_types=1);

namespace Tests\Feature\Time;

use App\Modules\IAM\Auth\AuthenticationContext;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\Time\Contracts\TimeActorResolver;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\FieldProfile;
use App\Shared\Time\Clock;
use App\Shared\Time\FrozenClock;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Tests\Fakes\FakeOrganizationScopeDirectory;
use Tests\Fakes\FakePersonEmploymentDirectory;
use Tests\Support\SeedsCapabilityStates;
use Tests\Support\TestPrincipal;
use Tests\TestCase;

/**
 * Step 3 / BUG-0155 (P1): TimeActorBridge must resolve ORG_UNIT/ORG_SUBTREE
 * per capability instead of collapsing any organization grant into COMPANY.
 */
final class TimeOrgUnitScopeTest extends TestCase
{
    use RefreshDatabase;
    use SeedsCapabilityStates;

    protected function setUp(): void
    {
        parent::setUp();

        $this->app->instance(Clock::class, new FrozenClock('2026-11-23T09:00:00Z'));
        config()->set('hrms.default_timezone', 'Asia/Shanghai');
        $this->artisan('iam:sync-catalog', ['--reason' => 'time org unit scope regression'])
            ->assertSuccessful();
        $this->seedActiveCapabilityStates();
    }

    public function test_org_unit_time_grants_are_not_collapsed_into_company_scope(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $people = $this->fakePeople();
        $organization = $this->fakeOrganization();
        $people->employmentByUser[(int) $user->id] = [1003];
        $people->employmentByOrgUnit[3] = [1003];
        $people->employmentByOrgUnit[4] = [1008];
        $organization->knownUnits[3] = true;
        $organization->knownUnits[4] = true;

        $this->grant($user, 'time.attendance.read', AnchorType::ORG_UNIT, 3);
        $this->grant($user, 'time.leave.read', AnchorType::ORG_UNIT, 3);

        $actor = $this->resolveActor($user, 1003);

        $this->assertNotSame('COMPANY', $actor->scope);
        $this->assertSame([1003], $actor->scopeFor('time.attendance.read'));
        $this->assertFalse($actor->canAccessEmployment('time.attendance.read', 1008));
        $this->assertTrue($actor->canAccessEmployment('time.attendance.read', 1003));
        $this->assertFalse($actor->canReadCompanyScope('time.attendance.read'));
        $this->assertSame([1003], $actor->scopeFor('time.leave.read'));
    }

    public function test_different_capabilities_keep_independent_scopes_and_manage_does_not_widen_read(): void
    {
        $people = $this->fakePeople();
        $organization = $this->fakeOrganization();
        $user = User::factory()->create(['auth_version' => 1]);
        $people->employmentByUser[(int) $user->id] = [1003];
        $people->employmentByOrgUnit[3] = [1003];
        $people->employmentByOrgUnit[4] = [1008];
        $people->managedByUser[(int) $user->id] = [2001];
        $organization->knownUnits[3] = true;
        $organization->knownUnits[4] = true;

        $this->grant($user, 'time.attendance.read', AnchorType::ORG_UNIT, 3);
        $this->grant($user, 'time.travel.read', AnchorType::MANAGED, null);
        $this->grant($user, 'time.attendance.manage', AnchorType::COMPANY, null);

        $actor = $this->resolveActor($user, 1003);

        $this->assertSame([1003], $actor->scopeFor('time.attendance.read'));
        $this->assertSame([2001], $actor->scopeFor('time.travel.read'));
        $this->assertNull($actor->scopeFor('time.attendance.manage'));
        $this->assertFalse($actor->canReadCompanyScope('time.attendance.read'));
        $this->assertFalse($actor->canAccessEmployment('time.attendance.read', 2001));
        $this->assertFalse($actor->canAccessEmployment('time.travel.read', 1003));
        $this->assertTrue($actor->canReadCompanyScope('time.attendance.manage'));
    }

    public function test_company_grant_yields_company_scope_for_that_capability_only(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $people = $this->fakePeople();
        $people->employmentByUser[(int) $user->id] = [1003];

        $this->grant($user, 'time.attendance.read', AnchorType::COMPANY, null);

        $actor = $this->resolveActor($user, 1003);

        $this->assertNull($actor->scopeFor('time.attendance.read'));
        $this->assertTrue($actor->canAccessEmployment('time.attendance.read', 9999));
        $this->assertFalse($actor->canReadCompanyScope('time.leave.read'));
    }

    private function grant(User $user, string $capability, AnchorType $anchor, ?int $anchorId): void
    {
        AuthorityBinding::factory()
            ->forPrincipal((int) $user->id, (int) $user->auth_version)
            ->anchor($anchor, $anchorId, FieldProfile::P1_INTERNAL)
            ->create([
                'capability_code' => $capability,
                'purpose_code' => 'TEST_TIME_SCOPE',
                'valid_from' => '2026-01-01 00:00:00',
                'valid_to' => '2027-01-01 00:00:00',
            ]);
    }

    private function resolveActor(User $user, int $employmentId): \App\Modules\Time\Contracts\TimeActor
    {
        $principal = new TestPrincipal(userId: (int) $user->id, employmentId: $employmentId, authVersion: (int) $user->auth_version);
        $this->app->make(AuthenticationContext::class)->set($principal);

        $actor = app(TimeActorResolver::class)->resolve(Request::create('/v1/time/attendance', 'GET'));
        $this->assertNotNull($actor);

        return $actor;
    }

    private function fakePeople(): FakePersonEmploymentDirectory
    {
        $people = $this->app->make(\App\Shared\Authorization\Contracts\PersonEmploymentDirectory::class);
        $this->assertInstanceOf(FakePersonEmploymentDirectory::class, $people);

        return $people;
    }

    private function fakeOrganization(): FakeOrganizationScopeDirectory
    {
        $organization = $this->app->make(\App\Shared\Authorization\Contracts\OrganizationScopeDirectory::class);
        $this->assertInstanceOf(FakeOrganizationScopeDirectory::class, $organization);

        return $organization;
    }
}
