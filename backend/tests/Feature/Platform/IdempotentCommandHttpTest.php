<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Modules\People\Models\Person;
use Illuminate\Support\Facades\Route;
use Tests\Support\PeopleTestCase;

final class IdempotentCommandHttpTest extends PeopleTestCase
{
    public function test_a_required_command_without_a_key_is_422_and_writes_nothing(): void
    {
        $this->postJson('/v1/persons', ['legal_name' => 'No Key Person'], ['Idempotency-Key' => ''])
            ->assertUnprocessable()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_KEY_REQUIRED');

        $this->assertSame(0, Person::query()->count());
        $this->assertDatabaseCount('idempotency_keys', 0);
    }

    public function test_a_transient_failure_is_not_cached_as_a_successful_replay(): void
    {
        $headers = ['Idempotency-Key' => 'platform-transient-0001'];
        $this->postJson('/v1/persons', ['legal_name' => ''], $headers)->assertUnprocessable();

        $this->assertSame(0, \App\Modules\Platform\Models\IdempotencyKey::query()->count());

        $first = $this->postJson('/v1/persons', ['legal_name' => 'Retry Person'], $headers)->assertCreated();
        $second = $this->postJson('/v1/persons', ['legal_name' => 'Retry Person'], $headers)->assertOk();

        $this->assertSame($first->json('data.id'), $second->json('data.id'));
        $this->assertSame(1, Person::query()->count());
    }

    public function test_a_non_json_success_body_is_never_stored_as_an_empty_success(): void
    {
        Route::post('/v1/testing/non-json-command', function (): \Illuminate\Http\Response {
            return response('plain text', 201);
        })->middleware([\App\Modules\Platform\Http\Middleware\IdempotentCommand::class]);

        $headers = ['Idempotency-Key' => 'platform-non-json-0001'];
        $first = $this->postJson('/v1/testing/non-json-command', [], $headers);
        $first->assertCreated();
        $this->assertSame('plain text', $first->getContent());
        $this->assertSame(0, \App\Modules\Platform\Models\IdempotencyKey::query()->count());

        $second = $this->postJson('/v1/testing/non-json-command', [], $headers);
        $second->assertCreated();
        $this->assertSame('plain text', $second->getContent());
    }

    public function test_the_original_status_is_replayed_and_a_changed_payload_conflicts(): void
    {
        $headers = ['Idempotency-Key' => 'platform-status-0001'];
        $first = $this->postJson('/v1/persons', ['legal_name' => 'Original Person'], $headers)->assertCreated();
        $id = $first->json('data.id');

        $this->postJson('/v1/persons', ['legal_name' => 'Original Person'], $headers)
            ->assertOk()
            ->assertHeader('Idempotency-Replayed', 'true')
            ->assertJsonPath('data.id', $id);

        $this->postJson('/v1/persons', ['legal_name' => 'Changed Person'], $headers)
            ->assertConflict()
            ->assertJsonPath('data.reason', 'IDEMPOTENCY_PAYLOAD_MISMATCH');
        $this->assertSame(1, Person::query()->count());
    }
}
