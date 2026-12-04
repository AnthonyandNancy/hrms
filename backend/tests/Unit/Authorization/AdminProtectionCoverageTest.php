<?php

declare(strict_types=1);

namespace Tests\Unit\Authorization;

use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\AdminProtectionGuard;
use App\Modules\IAM\Services\AnchorCoverageService;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\BindingGrant;
use App\Shared\Authorization\FieldProfile;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use ReflectionMethod;
use Tests\TestCase;

/**
 * An open-ended authorization is stored as valid_to = NULL. Every consumer of
 * validity must read NULL as "never ends"; a single ->format() on NULL would
 * crash authorization at runtime.
 */
final class AdminProtectionCoverageTest extends TestCase
{
    use RefreshDatabase;

    /**
     * @param  array<string, mixed>  $attributes
     */
    private function binding(array $attributes): AuthorityBinding
    {
        return new AuthorityBinding(array_merge([
            'principal_id' => 1,
            'capability_code' => 'iam.role.manage',
            'anchor_type' => AnchorType::COMPANY->value,
            'anchor_id' => null,
            'anchor_key' => 0,
            'field_profile' => FieldProfile::P3_RESTRICTED->value,
            'purpose_code' => 'TEST',
            'source_type' => 'TEST',
            'source_binding_key' => '',
            'auth_version' => 1,
            'valid_from' => '2026-01-01 00:00:00',
            'created_at' => '2026-01-01 00:00:00',
        ], $attributes));
    }

    public function test_open_ended_grant_is_effective_on_any_later_date(): void
    {
        $grant = new BindingGrant(
            id: 1,
            principalId: 1,
            capabilityCode: 'iam.role.manage',
            anchorType: AnchorType::COMPANY,
            anchorId: null,
            fieldProfile: FieldProfile::P3_RESTRICTED,
            validFrom: '2026-01-01 00:00:00',
            validTo: null,
            authVersion: 1,
            purposeCode: 'TEST',
        );

        $this->assertTrue($grant->isEffectiveOn('2099-12-31'));
    }

    public function test_open_ended_target_is_covered_only_by_open_ended_holder(): void
    {
        $from = CarbonImmutable::parse('2026-01-01 00:00:00', 'UTC');
        $openEnded = $this->binding(['valid_to' => null]);
        $bounded = $this->binding(['valid_to' => '2027-01-01 00:00:00']);

        $guard = app(AdminProtectionGuard::class);
        $method = new ReflectionMethod($guard, 'holderCoversValidity');
        $method->setAccessible(true);

        $before = $from->subDay();
        $after = $from->addDay();
        $end = CarbonImmutable::parse('2027-01-01 00:00:00', 'UTC');
        $this->assertFalse($method->invoke($guard, $openEnded, $before, null));
        $this->assertTrue($method->invoke($guard, $openEnded, $after, null));
        $this->assertFalse($method->invoke($guard, $openEnded, $before, $end));
        $this->assertFalse($method->invoke($guard, $bounded, $before, $end));
        $this->assertTrue($method->invoke($guard, $bounded, $from, $end));
        $this->assertTrue($method->invoke($guard, $bounded, $after, $end));
        $this->assertTrue($method->invoke($guard, $openEnded, null, null));
        $this->assertTrue($method->invoke($guard, $bounded, null, null));
        $this->assertFalse($method->invoke($guard, $openEnded, null, $end));

        $this->assertTrue($method->invoke($guard, $openEnded, $from, null));
        $this->assertFalse($method->invoke($guard, $bounded, $from, null));
        $this->assertTrue($method->invoke($guard, $openEnded, $from, CarbonImmutable::parse('2029-01-01 00:00:00', 'UTC')));
        $this->assertFalse($method->invoke($guard, $bounded, $from, CarbonImmutable::parse('2028-01-01 00:00:00', 'UTC')));
    }

    public function test_anchor_coverage_reads_an_open_ended_grant_as_never_expiring(): void
    {
        $user = User::factory()->create(['auth_version' => 1]);
        $coverage = app(AnchorCoverageService::class);

        // AnchorCoverageService validates the holder against the live user and
        // the current auth_version before answering, so the holder must be real.
        $openEnded = AuthorityBinding::factory()->forPrincipal((int) $user->id)->openEnded()->create([
            'purpose_code' => 'TEST',
            'source_type' => 'TEST',
            'source_binding_key' => '',
        ]);

        $this->assertTrue($coverage->covers($openEnded, AnchorType::COMPANY, null));
    }

    public function test_admin_guard_activity_check_accepts_an_open_ended_binding(): void
    {
        $guard = app(AdminProtectionGuard::class);
        $method = new ReflectionMethod($guard, 'bindingActive');
        $method->setAccessible(true);

        $this->assertTrue($method->invoke($guard, $this->binding(['valid_to' => null])));
    }
}
