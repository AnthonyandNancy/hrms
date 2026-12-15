<?php

declare(strict_types=1);

namespace App\Modules\IAM\Contracts;

use App\Shared\Authorization\AnchorRef;

/**
 * Narrow IAM evidence bridge for scheduled notice publication. It exposes
 * only the concrete binding proof already used by CapabilityAuthorizer.
 */
interface NoticePublicationAuthorizationEvidenceReader
{
    /**
     * @param  list<AnchorRef>  $anchors
     * @return list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>
     */
    public function captureNoticePublicationEvidence(
        Principal $principal,
        array $anchors,
        string $businessDate,
    ): array;

    /**
     * @param  list<array{binding_id: int, capability: string, anchor_type: string, anchor_id: int|null, valid_to: string|null}>  $evidence
     * @param  list<AnchorRef>  $anchors
     */
    public function noticePublicationEvidenceIsCurrent(
        int $userId,
        int $authVersion,
        array $evidence,
        array $anchors,
        string $businessDate,
    ): bool;
}
