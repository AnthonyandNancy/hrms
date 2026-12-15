<?php

declare(strict_types=1);

namespace Tests\Feature\Talent;

use App\Modules\IAM\Http\Middleware\RequireCapability;
use App\Modules\IAM\Models\AuthorityBinding;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\SessionManager;
use App\Modules\Talent\Http\Controllers\RecruitmentController;
use App\Modules\Talent\Models\Requisition;
use App\Shared\Authorization\AnchorRef;
use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\Authorizer;
use App\Shared\Authorization\FieldProfile;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Http\Request;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Feature\Authorization\AuthorizationTestSupport;
use Tests\Support\PeopleScenario;

final class Step42RecruitmentScopeBoundaryTest extends AuthorizationTestSupport
{
    private PeopleScenario $peopleScenario;

    protected function setUp(): void
    {
        parent::setUp();
        $this->app['router']->aliasMiddleware('capability', RequireCapability::class);
        $this->peopleScenario = new PeopleScenario($this->clock);
    }

    public function test_non_wildcard_company_grant_passes_the_route_but_can_update_a_company_requisition(): void
    {
        [$user] = $this->actor(AnchorType::COMPANY, 'recruitment.requisition.manage');
        $org = $this->peopleScenario->orgUnit('SYNTH-Q10-REC-UPDATE');
        $row = $this->requisition((int) $org->id, 'SYNTH-Q10-REC-UPDATE');
        $principal = $this->app->make(\App\Modules\IAM\Contracts\Principal::class);
        $this->assertTrue(app(Authorizer::class)->allows($principal, 'recruitment.requisition.manage', AnchorRef::company(), '2026-11-23'));
        $this->assertSame(['recruitment.requisition.manage'], AuthorityBinding::query()->where('principal_id', $user->id)->pluck('capability_code')->all());

        $this->patchJson('/v1/recruitment/requisitions/'.$row->id, ['title' => 'Synthetic Q10 updated company requisition'], ['Idempotency-Key' => 'synthetic-q10-requisition-update'])
            ->assertOk()->assertJsonPath('data.title', 'Synthetic Q10 updated company requisition');

        $this->assertSame('Synthetic Q10 updated company requisition', $row->fresh()?->title);
    }

    public function test_non_wildcard_company_grant_can_close_a_company_requisition(): void
    {
        $this->actor(AnchorType::COMPANY, 'recruitment.requisition.manage');
        $org = $this->peopleScenario->orgUnit('SYNTH-Q10-REC-CLOSE');
        $row = $this->requisition((int) $org->id, 'SYNTH-Q10-REC-CLOSE');

        $this->postJson('/v1/recruitment/requisitions/'.$row->id.'/close', ['reason' => 'Synthetic Q10 closure.'], ['Idempotency-Key' => 'synthetic-q10-requisition-close'])
            ->assertOk()->assertJsonPath('data.status', 'CLOSED');

        $this->assertSame('CLOSED', $row->fresh()?->status);
    }

    /** @return iterable<string, array{string, string, bool}> */
    public static function writeScopes(): iterable
    {
        foreach (['COMPANY', 'ORG_UNIT', 'ORG_SUBTREE'] as $scope) {
            foreach (['root', 'child', 'other'] as $target) {
                yield $scope.' '.$target => [
                    $scope,
                    $target,
                    $scope === 'COMPANY' || $target === 'root' || ($scope === 'ORG_SUBTREE' && $target === 'child'),
                ];
            }
        }
    }

    #[DataProvider('writeScopes')]
    public function test_local_organization_scope_does_not_widen_the_company_write_route_contract(string $scope, string $target, bool $allowed): void
    {
        $root = $this->peopleScenario->orgUnit('SYNTH-Q10-WRITE-ROOT');
        $child = $this->peopleScenario->orgUnit('SYNTH-Q10-WRITE-CHILD', $root);
        $other = $this->peopleScenario->orgUnit('SYNTH-Q10-WRITE-OTHER');
        $this->organization->knownUnits = [(int) $root->id => true, (int) $child->id => true, (int) $other->id => true];
        $this->organization->descendants[(int) $root->id] = [(int) $root->id, (int) $child->id];
        $anchor = AnchorType::from($scope);
        $this->actor($anchor, 'recruitment.requisition.manage', $anchor === AnchorType::COMPANY ? null : (int) $root->id);
        $targetOrgId = (int) match ($target) {
            'root' => $root->id,
            'child' => $child->id,
            'other' => $other->id,
            default => throw new \UnexpectedValueException('Unknown synthetic target organization: '.$target),
        };
        $targetRow = $this->requisition($targetOrgId, 'SYNTH-Q10-WRITE-TARGET');
        $rootRow = $this->requisition((int) $root->id, 'SYNTH-Q10-WRITE-MOVE');
        $principal = $this->app->make(\App\Modules\IAM\Contracts\Principal::class);
        $controller = $this->app->make(RecruitmentController::class);
        $scopeCheck = new \ReflectionMethod(RecruitmentController::class, 'allow');
        $helperAllowed = true;
        try {
            $scopeCheck->invoke($controller, $principal, 'recruitment.requisition.manage', AnchorRef::orgUnit($targetOrgId));
        } catch (AuthorizationException) {
            $helperAllowed = false;
        }
        $this->assertSame($allowed, $helperAllowed);

        $update = $this->patchJson('/v1/recruitment/requisitions/'.$targetRow->id, [
            'title' => 'Synthetic Q10 scoped update',
        ], ['Idempotency-Key' => 'synthetic-q10-scoped-update']);
        $move = $this->patchJson('/v1/recruitment/requisitions/'.$rootRow->id, [
            'org_unit_id' => $targetOrgId,
        ], ['Idempotency-Key' => 'synthetic-q10-scoped-move']);
        $close = $this->postJson('/v1/recruitment/requisitions/'.$targetRow->id.'/close', [
            'reason' => 'Synthetic Q10 scoped closure.',
        ], ['Idempotency-Key' => 'synthetic-q10-scoped-close']);

        $httpAllowed = $scope === 'COMPANY';
        if ($httpAllowed) {
            $update->assertOk()->assertJsonPath('data.title', 'Synthetic Q10 scoped update');
            $move->assertOk()->assertJsonPath('data.org_unit_id', $targetOrgId);
            $close->assertOk()->assertJsonPath('data.status', 'CLOSED');
        } else {
            $update->assertForbidden();
            $move->assertForbidden();
            $close->assertForbidden();
        }

        $freshTarget = $targetRow->fresh();
        $freshRoot = $rootRow->fresh();
        $this->assertNotNull($freshTarget);
        $this->assertNotNull($freshRoot);
        $this->assertSame($httpAllowed ? 'Synthetic Q10 scoped update' : 'Synthetic Q10 requisition', $freshTarget->title);
        $this->assertSame($httpAllowed ? 'CLOSED' : 'OPEN', $freshTarget->status);
        $this->assertSame($httpAllowed ? $targetOrgId : (int) $root->id, (int) $freshRoot->org_unit_id);
    }

    /** @return iterable<string, array{string}> */
    public static function readScopes(): iterable
    {
        yield 'COMPANY' => ['COMPANY'];
        yield 'ORG_UNIT' => ['ORG_UNIT'];
        yield 'ORG_SUBTREE' => ['ORG_SUBTREE'];
    }

    #[DataProvider('readScopes')]
    public function test_existing_read_scope_returns_only_covered_requisitions(string $scope): void
    {
        $root = $this->peopleScenario->orgUnit('SYNTH-Q10-REC-ROOT');
        $child = $this->peopleScenario->orgUnit('SYNTH-Q10-REC-CHILD', $root);
        $other = $this->peopleScenario->orgUnit('SYNTH-Q10-REC-OTHER');
        $rootRow = $this->requisition((int) $root->id, 'SYNTH-Q10-ROOT');
        $childRow = $this->requisition((int) $child->id, 'SYNTH-Q10-CHILD');
        $otherRow = $this->requisition((int) $other->id, 'SYNTH-Q10-OTHER');
        $this->organization->knownUnits = [(int) $root->id => true, (int) $child->id => true, (int) $other->id => true];
        $this->organization->descendants[(int) $root->id] = [(int) $root->id, (int) $child->id];
        $anchor = AnchorType::from($scope);
        $this->actor($anchor, 'recruitment.requisition.read', $anchor === AnchorType::COMPANY ? null : (int) $root->id);

        $response = $this->getJson('/v1/recruitment/requisitions')->assertOk();
        $ids = array_map('intval', array_column($response->json('data.items'), 'requisition_id'));
        $expected = match ($anchor) {
            AnchorType::COMPANY => [(int) $rootRow->id, (int) $childRow->id, (int) $otherRow->id],
            AnchorType::ORG_UNIT => [(int) $rootRow->id],
            AnchorType::ORG_SUBTREE => [(int) $rootRow->id, (int) $childRow->id],
            default => [],
        };
        $this->assertSame($expected, $ids);
    }

    /** @return iterable<string, array{string}> */
    public static function invalidCompanyGrants(): iterable
    {
        yield 'expired' => ['expired'];
        yield 'not yet valid' => ['future'];
        yield 'stale auth version' => ['stale'];
    }

    #[DataProvider('invalidCompanyGrants')]
    public function test_invalid_company_authority_does_not_write(string $invalidity): void
    {
        [, $binding] = $this->actor(AnchorType::COMPANY, 'recruitment.requisition.manage');
        $binding->forceFill(match ($invalidity) {
            'expired' => ['valid_to' => '2026-11-23 00:00:00'],
            'future' => ['valid_from' => '2027-01-01 00:00:00', 'valid_to' => '2028-01-01 00:00:00'],
            'stale' => ['auth_version' => 2],
            default => throw new \UnexpectedValueException('Unknown synthetic grant invalidity: '.$invalidity),
        })->save();
        $org = $this->peopleScenario->orgUnit('SYNTH-Q10-INVALID');
        $row = $this->requisition((int) $org->id, 'SYNTH-Q10-INVALID');

        $this->patchJson('/v1/recruitment/requisitions/'.$row->id, ['title' => 'Must not persist'], ['Idempotency-Key' => 'synthetic-q10-invalid-requisition'])
            ->assertForbidden()->assertJsonPath('data.reason', 'CAPABILITY_DENIED');

        $this->assertSame('Synthetic Q10 requisition', $row->fresh()?->title);
    }

    /** @return array{User, AuthorityBinding} */
    private function actor(AnchorType $anchor, string $code, ?int $anchorId = null): array
    {
        $user = User::factory()->create(['auth_version' => 1, 'is_privileged' => false]);
        $binding = AuthorityBinding::factory()->forPrincipal((int) $user->id, 1)
            ->anchor($anchor, $anchorId, FieldProfile::P2_SENSITIVE)
            ->create([
                'capability_code' => $code, 'valid_from' => '2026-01-01 00:00:00', 'valid_to' => '2027-01-01 00:00:00',
                'source_type' => 'TEST', 'purpose_code' => 'SYNTHETIC_Q10',
            ]);
        $issued = app(SessionManager::class)->issue($user, Request::create('/v1/recruitment/requisitions', 'POST'));
        $this->withHeader('X-CSRF-Token', $issued['csrf_token']);
        $principal = $this->actingAsUser($user, sessionId: (string) $issued['session']->id);
        $this->app->instance(\App\Modules\IAM\Contracts\Principal::class, $principal);

        return [$user, $binding];
    }

    private function requisition(int $orgUnitId, string $number): Requisition
    {
        return Requisition::query()->create([
            'org_unit_id' => $orgUnitId, 'requisition_no' => $number, 'title' => 'Synthetic Q10 requisition',
            'headcount' => 1, 'status' => 'OPEN', 'recorded_at' => $this->clock->now(),
        ]);
    }
}
