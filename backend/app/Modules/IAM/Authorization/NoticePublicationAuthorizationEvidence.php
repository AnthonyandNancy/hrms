<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Modules\IAM\Auth\CapabilityAuthorizer;
use App\Modules\IAM\Contracts\NoticePublicationAuthorizationEvidenceReader;
use App\Modules\IAM\Contracts\Principal;

/**
 * IAM-owned read-only projection of the same grant matching path used by the
 * public CapabilityAuthorizer. It has no independent authorization rules.
 */
final class NoticePublicationAuthorizationEvidence implements NoticePublicationAuthorizationEvidenceReader
{
    public function __construct(private readonly CapabilityAuthorizer $authorizer) {}

    public function captureNoticePublicationEvidence(
        Principal $principal,
        array $anchors,
        string $businessDate,
    ): array {
        return $this->authorizer->noticePublicationEvidence($principal, $anchors, $businessDate);
    }

    public function noticePublicationEvidenceIsCurrent(
        int $userId,
        int $authVersion,
        array $evidence,
        array $anchors,
        string $businessDate,
    ): bool {
        return $this->authorizer->noticePublicationEvidenceIsCurrent($userId, $authVersion, $evidence, $anchors, $businessDate);
    }
}
