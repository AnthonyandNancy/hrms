<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Models\EmploymentTerms;
use Tests\Support\PeopleTestCase;

final class TermsVersionTest extends PeopleTestCase
{
    public function test_versions_increment_and_history_is_preserved(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();
        $employment = $scenario->employment($person, 'TV-1');

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-01-01',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ])->assertCreated()->assertJsonPath('data.version', 1);

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-06-01',
            'work_location' => 'Singapore',
            'work_schedule' => 'STANDARD',
        ])->assertCreated()->assertJsonPath('data.version', 2);

        $first = EmploymentTerms::query()->where('version', 1)->firstOrFail();
        $this->assertSame('Shanghai', $first->work_location);
        $this->assertSame('2026-06-01', $first->effective_to);
    }

    public function test_historical_terms_are_returned_as_of_the_requested_date(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();
        $employment = $scenario->employment($person, 'TV-2');
        $org = $scenario->orgUnit('TV-ORG');
        $scenario->assignment($employment, $org);

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-01-01',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ])->assertCreated();
        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-06-01',
            'work_location' => 'Singapore',
            'work_schedule' => 'STANDARD',
        ])->assertCreated();

        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-05-31")
            ->assertOk()
            ->assertJsonPath('data.terms.version', 1)
            ->assertJsonPath('data.terms.work_location', 'Shanghai');
        $this->getJson("/v1/employees/{$employment->id}?as_of=2026-06-01")
            ->assertOk()
            ->assertJsonPath('data.terms.version', 2)
            ->assertJsonPath('data.terms.work_location', 'Singapore');
    }

    public function test_terms_are_not_edited_in_place(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();
        $employment = $scenario->employment($person, 'TV-3');

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-01-01',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ])->assertCreated();

        $first = EmploymentTerms::query()->firstOrFail();
        $first->work_location = 'Tampered';

        try {
            $first->save();
            $this->fail('Historical terms must not be editable in place.');
        } catch (\DomainException $exception) {
            $this->assertStringContainsString('append-only', $exception->getMessage());
        }

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-02-01',
            'work_location' => 'Singapore',
            'work_schedule' => 'STANDARD',
        ])->assertCreated();

        $this->assertSame(2, EmploymentTerms::query()->count());
        $this->assertSame('Shanghai', EmploymentTerms::query()->where('version', 1)->value('work_location'));
    }

    public function test_non_monotonic_effective_date_is_a_conflict(): void
    {
        $scenario = $this->scenario();
        $person = $scenario->person();
        $employment = $scenario->employment($person, 'TV-4');
        $scenario->terms($employment, 1, ['effective_from' => '2026-06-01']);

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-06-01',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ])->assertConflict()->assertJsonPath('data.reason', 'TERMS_EFFECTIVE_DATE_NOT_MONOTONIC');
    }

    public function test_direct_terms_write_rejects_salary_fields_without_writing_a_version_or_audit(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'TV-SALARY-REJECT');
        $baseline = $scenario->terms($employment, 1, [
            'effective_from' => '2026-01-01',
            'base_salary_minor' => 900_000,
            'salary_currency' => 'CNY',
        ]);

        $payload = [
            'effective_from' => '2026-06-01',
            'work_location' => 'Shanghai',
            'work_schedule' => 'STANDARD',
        ];

        foreach ([
            'base_salary_cents' => 1_000_000,
            'base_salary_minor' => 1_000_000,
            'salary_currency' => 'USD',
        ] as $field => $value) {
            $this->postJson("/v1/employments/{$employment->id}/terms", [...$payload, $field => $value], [
                'Idempotency-Key' => 'terms-salary-reject-'.$field,
            ])->assertUnprocessable()
                ->assertJsonPath('code', 'VALIDATION_FAILED')
                ->assertJsonStructure(['data' => ['fields' => [$field]]]);
        }

        $this->assertSame(1, EmploymentTerms::query()->count());
        $this->assertSame('9999-12-31', (string) $baseline->fresh()->effective_to);
        $this->assertDatabaseCount('audit_events', 0);
        $this->assertDatabaseCount('outbox_events', 0);
    }

    public function test_terms_service_rejects_salary_fields_for_internal_callers(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'TV-SALARY-SERVICE');

        $exception = null;

        try {
            app(\App\Modules\People\Services\TermsService::class)->append($employment->id, [
                'effective_from' => '2026-06-01',
                'work_location' => 'Shanghai',
                'work_schedule' => 'STANDARD',
                'base_salary_minor' => 1_000_000,
                'salary_currency' => 'USD',
            ], 10);
        } catch (\App\Shared\Exceptions\ValidationException $exception) {
            // Expected: direct terms are not a salary write path.
        }

        $this->assertNotNull($exception);
        $this->assertArrayHasKey('base_salary_minor', (array) ($exception->details()['fields'] ?? []));
        $this->assertArrayHasKey('salary_currency', (array) ($exception->details()['fields'] ?? []));
        $this->assertDatabaseCount('employment_terms', 0);
        $this->assertDatabaseCount('audit_events', 0);
        $this->assertDatabaseCount('outbox_events', 0);
    }

    public function test_appending_non_salary_terms_inherits_legacy_compatibility_salary(): void
    {
        $scenario = $this->scenario();
        $employment = $scenario->employment($scenario->person(), 'TV-SALARY-INHERIT');
        $baseline = $scenario->terms($employment, 1, [
            'effective_from' => '2026-01-01',
            'base_salary_minor' => 1_234_567,
            'salary_currency' => 'CNY',
        ]);

        $this->postJson("/v1/employments/{$employment->id}/terms", [
            'effective_from' => '2026-06-01',
            'work_location' => 'Singapore',
            'work_schedule' => 'STANDARD',
            'salary_scheme_code' => 'SCHEME-B',
        ], ['Idempotency-Key' => 'terms-salary-inherit'])->assertCreated()
            ->assertJsonPath('data.version', 2)
            ->assertJsonPath('data.salary_scheme_code', 'SCHEME-B');

        $baseline->refresh();
        $this->assertSame('2026-06-01', (string) $baseline->effective_to);

        $appended = EmploymentTerms::query()->where('version', 2)->firstOrFail();
        $this->assertSame(1_234_567, (int) $appended->base_salary_minor);
        $this->assertSame('CNY', (string) $appended->salary_currency);
    }
}
