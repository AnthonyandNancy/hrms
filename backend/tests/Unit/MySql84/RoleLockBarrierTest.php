<?php

declare(strict_types=1);

namespace Tests\Unit\MySql84;

use PHPUnit\Framework\TestCase;
use RuntimeException;
use Tests\Support\MySql84\RoleLockBarrier;

/**
 * The barrier is the only coordination seam between the two worker processes
 * and the parent test. A silent failure here would turn a missing lock wait
 * into a passing test, so the protocol is pinned directly.
 */
final class RoleLockBarrierTest extends TestCase
{
    private string $base;

    private string $barrier;

    protected function setUp(): void
    {
        parent::setUp();
        $this->base = sys_get_temp_dir().'/v27-barrier-'.bin2hex(random_bytes(6));
        mkdir($this->base, 0700, true);
        $this->barrier = RoleLockBarrier::create($this->base);
    }

    protected function tearDown(): void
    {
        RoleLockBarrier::destroy($this->barrier);
        @rmdir($this->base);
        parent::tearDown();
    }

    public function test_publishes_messages_and_release(): void
    {
        RoleLockBarrier::announce($this->barrier, 'writer.ready', ['connection_id' => 42]);

        $this->assertSame(
            ['connection_id' => 42],
            RoleLockBarrier::waitFor($this->barrier, 'writer.ready', 1.0),
        );

        RoleLockBarrier::release($this->barrier, 'release');
        $this->assertTrue(RoleLockBarrier::released($this->barrier, 'release', 1.0));
    }

    public function test_missing_message_times_out_instead_of_returning_empty(): void
    {
        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('Timed out waiting for role lock barrier message');

        RoleLockBarrier::waitFor($this->barrier, 'never.arrives', 0.2);
    }

    public function test_rejects_unsafe_message_names(): void
    {
        $this->expectException(RuntimeException::class);

        RoleLockBarrier::announce($this->barrier, '../escape', ['x' => 1]);
    }
}
