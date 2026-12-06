<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Shared\Authorization\AnchorType;

/**
 * Code-owned whitelist of anchors that are resolved at authorization time from
 * a business object's membership rather than from a concrete id stored on the
 * role. A role may therefore declare the scope shape without naming the
 * departments, cases or payroll runs it will cover.
 *
 * Publishing only selects from this list; it can never invent a resolver.
 */
final class DynamicAnchorCatalog
{
    public const ASSIGNED_CASE = 'assigned_case';

    public const ASSIGNED_RUN = 'assigned_run';

    /**
     * Anchor types each resolver is allowed to expand. A resolver is bound to
     * one object family: cases expand to cases, payroll runs to payroll runs.
     *
     * @var array<string, list<AnchorType>>
     */
    private const RESOLVERS = [
        self::ASSIGNED_CASE => [AnchorType::CASE],
        self::ASSIGNED_RUN => [AnchorType::PAYROLL_RUN],
    ];

    /**
     * @return list<string>
     */
    public static function keys(): array
    {
        return array_keys(self::RESOLVERS);
    }

    public static function supports(string $anchorKey): bool
    {
        return array_key_exists($anchorKey, self::RESOLVERS);
    }

    public static function allows(string $anchorKey, AnchorType $anchorType): bool
    {
        return in_array($anchorType, self::RESOLVERS[$anchorKey] ?? [], true);
    }
}
