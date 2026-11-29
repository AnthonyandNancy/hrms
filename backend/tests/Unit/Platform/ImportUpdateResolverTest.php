<?php

declare(strict_types=1);

namespace Tests\Unit\Platform;

use App\Modules\Platform\Contracts\Concerns\ResolvesImportUpdates;
use App\Modules\Platform\Contracts\ImportRowException;
use App\Modules\Platform\Contracts\ImportUpdateIntent;
use PHPUnit\Framework\TestCase;

final class ImportUpdateResolverTest extends TestCase
{
    private object $resolver;

    protected function setUp(): void
    {
        $this->resolver = new class
        {
            use ResolvesImportUpdates;

            /**
             * @param  array<string, string>  $row
             */
            public function intent(array $row, string $key, bool $required, string $mode): ImportUpdateIntent
            {
                return $this->importIntent($row, $key, $required, $mode);
            }
        };
    }

    public function test_blank_is_absent_and_text_is_a_value(): void
    {
        $this->assertSame('absent', $this->resolver->intent(['name' => '  '], 'name', false, 'update')->kind);
        $this->assertSame('value', $this->resolver->intent(['name' => 'Synthetic'], 'name', false, 'update')->kind);
        $this->assertSame('Synthetic', $this->resolver->intent(['name' => 'Synthetic'], 'name', false, 'update')->value);
    }

    public function test_clear_marker_is_only_valid_in_update_mode(): void
    {
        $this->assertSame('clear', $this->resolver->intent(['name' => '__CLEAR__'], 'name', false, 'update')->kind);

        try {
            $this->resolver->intent(['name' => '__CLEAR__'], 'name', false, 'create');
            $this->fail('Create mode accepted the clear marker.');
        } catch (ImportRowException $exception) {
            $this->assertSame('IMPORT_CLEAR_IN_CREATE', $exception->errorCode);
            $this->assertSame('name', $exception->field);
        }
    }

    public function test_required_field_cannot_be_cleared(): void
    {
        try {
            $this->resolver->intent(['name' => '__CLEAR__'], 'name', true, 'update');
            $this->fail('A required field accepted the clear marker.');
        } catch (ImportRowException $exception) {
            $this->assertSame('IMPORT_CLEAR_NOT_ALLOWED', $exception->errorCode);
            $this->assertSame('name', $exception->field);
        }
    }

    public function test_blank_in_create_mode_is_absent(): void
    {
        $this->assertSame('absent', $this->resolver->intent(['name' => '  '], 'name', false, 'create')->kind);
    }

    public function test_whitespace_padded_clear_marker_is_clear_in_update_mode(): void
    {
        $this->assertSame('clear', $this->resolver->intent(['name' => '  __CLEAR__  '], 'name', false, 'update')->kind);
    }

    public function test_clear_marker_comparison_is_case_sensitive(): void
    {
        $intent = $this->resolver->intent(['name' => '__clear__'], 'name', false, 'update');

        $this->assertSame('value', $intent->kind);
        $this->assertSame('__clear__', $intent->value);
    }

    public function test_values_are_trimmed(): void
    {
        $intent = $this->resolver->intent(['name' => '  Synthetic  '], 'name', false, 'update');

        $this->assertSame('value', $intent->kind);
        $this->assertSame('Synthetic', $intent->value);
    }
}
