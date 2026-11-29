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

        $this->expectException(ImportRowException::class);
        $this->resolver->intent(['name' => '__CLEAR__'], 'name', false, 'create');
    }

    public function test_required_field_cannot_be_cleared(): void
    {
        $this->expectException(ImportRowException::class);
        $this->resolver->intent(['name' => '__CLEAR__'], 'name', true, 'update');
    }

    public function test_blank_in_create_mode_is_absent(): void
    {
        $this->assertSame('absent', $this->resolver->intent(['name' => '  '], 'name', false, 'create')->kind);
    }

    public function test_whitespace_padded_clear_marker_is_clear_in_update_mode(): void
    {
        $this->assertSame('clear', $this->resolver->intent(['name' => '  __CLEAR__  '], 'name', false, 'update')->kind);
    }
}
