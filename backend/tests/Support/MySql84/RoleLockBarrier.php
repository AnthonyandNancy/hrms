<?php

declare(strict_types=1);

namespace Tests\Support\MySql84;

use RuntimeException;

/**
 * Test-only coordination between the two R07 worker processes and the parent
 * test. Messages are published atomically (write + rename) so a reader can
 * never observe a partially written payload.
 */
final class RoleLockBarrier
{
    private const WAIT_POLL_MICROSECONDS = 20000;

    public static function create(string $baseDir): string
    {
        $path = rtrim($baseDir, '/').'/barrier-'.bin2hex(random_bytes(8));

        if (! mkdir($path, 0700, true) && ! is_dir($path)) {
            throw new RuntimeException('Unable to create role lock barrier directory.');
        }

        return $path;
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    public static function announce(string $barrier, string $name, array $payload): void
    {
        $target = self::path($barrier, $name);
        $tmp = $target.'.'.bin2hex(random_bytes(4)).'.tmp';

        if (file_put_contents($tmp, json_encode($payload, JSON_THROW_ON_ERROR)) === false) {
            throw new RuntimeException('Unable to write role lock barrier message.');
        }

        if (! rename($tmp, $target)) {
            @unlink($tmp);

            throw new RuntimeException('Unable to publish role lock barrier message.');
        }
    }

    /**
     * @return array<string, mixed>
     */
    public static function waitFor(string $barrier, string $name, float $timeoutSeconds): array
    {
        $path = self::path($barrier, $name);
        $deadline = microtime(true) + $timeoutSeconds;

        do {
            if (is_file($path)) {
                $decoded = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

                if (! is_array($decoded)) {
                    throw new RuntimeException('Role lock barrier message is not an object.');
                }

                return $decoded;
            }

            usleep(self::WAIT_POLL_MICROSECONDS);
        } while (microtime(true) < $deadline);

        throw new RuntimeException('Timed out waiting for role lock barrier message: '.$name);
    }

    public static function release(string $barrier, string $name): void
    {
        self::announce($barrier, $name, ['released_at' => microtime(true)]);
    }

    public static function released(string $barrier, string $name, float $timeoutSeconds): bool
    {
        $path = self::path($barrier, $name);
        $deadline = microtime(true) + $timeoutSeconds;

        do {
            if (is_file($path)) {
                return true;
            }

            usleep(self::WAIT_POLL_MICROSECONDS);
        } while (microtime(true) < $deadline);

        return false;
    }

    public static function destroy(string $barrier): void
    {
        $resolved = realpath($barrier);

        if ($resolved === false || ! is_dir($resolved)) {
            return;
        }

        $tempRoot = realpath(sys_get_temp_dir());

        if ($tempRoot === false || ! str_starts_with($resolved, $tempRoot.DIRECTORY_SEPARATOR)) {
            throw new RuntimeException('Refusing to remove a role lock barrier outside the temp directory.');
        }

        foreach (glob($resolved.'/*') ?: [] as $file) {
            if (is_file($file)) {
                unlink($file);
            }
        }

        rmdir($resolved);
    }

    private static function path(string $barrier, string $name): string
    {
        if (preg_match('/^[a-z][a-z0-9_.-]{0,63}$/', $name) !== 1) {
            throw new RuntimeException('Invalid role lock barrier message name.');
        }

        return $barrier.'/'.$name.'.json';
    }
}
