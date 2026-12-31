<?php

declare(strict_types=1);

namespace App\Modules\Engagement\Services;

use App\Modules\Engagement\Contracts\ExternalNotificationChannel;
use App\Modules\Engagement\Models\Notification;
use App\Modules\IAM\Contracts\Principal;
use App\Modules\People\Contracts\PeopleDirectory;
use App\Modules\Platform\Contracts\NotificationDeliveryLedger;
use App\Modules\Reporting\Contracts\ReportSubscriptionAccessChecker;
use App\Shared\Exceptions\NotFoundException;
use App\Shared\Notifications\NotificationDeliveryRecord;
use App\Shared\Notifications\NotificationDeliveryRetry;
use App\Shared\Notifications\NotificationDeliveryStatus;
use App\Shared\Notifications\NotificationReceipt;
use App\Shared\Observability\AuditRecorder;
use App\Shared\Observability\OutboxRecorder;
use App\Shared\Time\Clock;
use App\Shared\Time\CompanyBusinessDate;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class NotificationService implements NotificationDeliveryRetry
{
    private const UNCONFIGURED = 'UNCONFIGURED';

    public function __construct(
        private readonly ExternalNotificationChannel $external,
        private readonly OutboxRecorder $outbox,
        private readonly Clock $clock,
        private readonly ?AuditRecorder $audit = null,
        private readonly ?NotificationDeliveryLedger $deliveries = null,
        private readonly ?PeopleDirectory $people = null,
        private readonly ?CompanyBusinessDate $businessDates = null,
        private readonly ?ReportSubscriptionAccessChecker $reportAccess = null,
    ) {}

    public function supportsChannel(string $channel): bool
    {
        return $channel === self::UNCONFIGURED
            || hash_equals($this->external->channel(), $channel);
    }

    /**
     * Notice notification payloads are an identifier boundary, never a copy of
     * the notice. Payslip notifications are likewise identifiers only.
     *
     * @param  array<string, mixed>  $payload
     */
    private function assertPayloadShape(string $type, array $payload): void
    {
        if (str_starts_with($type, 'NOTICE_')) {
            $allowed = ['notice_id', 'requires_ack'];
            $unexpected = array_values(array_diff(array_keys($payload), $allowed));

            if ($unexpected !== [] || ! isset($payload['notice_id'])) {
                throw new \InvalidArgumentException(
                    'Notice notifications may contain only notice_id and requires_ack; received: '.implode(',', $unexpected),
                );
            }

            return;
        }

        if ($type === 'PAYSLIP_PUBLISHED') {
            $allowed = ['payslip_id'];
            $unexpected = array_values(array_diff(array_keys($payload), $allowed));

            if ($unexpected !== [] || ! isset($payload['payslip_id'])) {
                throw new \InvalidArgumentException(
                    'Payslip notifications may contain only payslip_id; received: '.implode(',', $unexpected),
                );
            }

            return;
        }

        if ($type === 'REPORT_READY') {
            $allowed = ['execution_id'];
            $unexpected = array_values(array_diff(array_keys($payload), $allowed));
            $executionId = $payload['execution_id'] ?? null;

            if ($unexpected !== []
                || ! is_int($executionId)
                || $executionId <= 0) {
                throw new \InvalidArgumentException(
                    'Report notifications may contain only a positive integer execution_id; received: '.implode(',', $unexpected),
                );
            }
        }
    }

    /**
     * Persist the inbox row and the PENDING delivery reservation in one
     * transaction, then send only after commit. A duplicate caller that loses
     * the claim race cannot send a second time.
     *
     * @param  list<int>  $userIds
     * @param  array<string, mixed>  $payload  IDs only.
     * @return list<int>
     */
    public function notify(array $userIds, string $type, array $payload, ?string $eventKey = null): array
    {
        $this->assertPayloadShape($type, $payload);
        $recipients = array_values(array_unique(array_map('intval', $userIds)));
        sort($recipients);
        $eventKey = $this->eventKey($eventKey, $type, $payload, $recipients);
        $ids = [];
        $reservations = [];
        $now = $this->clock->now();
        $created = [];
        $ledger = $this->ledger();
        $channel = $this->external->channel();

        DB::transaction(function () use ($recipients, $type, $payload, $eventKey, $channel, $now, $ledger, &$ids, &$created, &$reservations): void {
            foreach ($recipients as $userId) {
                $notification = Notification::query()
                    ->where('event_key', $eventKey)
                    ->where('user_id', $userId)
                    ->first();

                if ($notification === null) {
                    try {
                        $notification = Notification::query()->create([
                            'event_key' => $eventKey,
                            'user_id' => $userId,
                            'type' => $type,
                            'payload_json' => $payload,
                            'read_at' => null,
                            'created_at' => $now,
                            'updated_at' => $now,
                        ]);
                        $created[] = (int) $notification->id;
                    } catch (\Illuminate\Database\UniqueConstraintViolationException) {
                        $notification = Notification::query()
                            ->where('event_key', $eventKey)
                            ->where('user_id', $userId)
                            ->firstOrFail();
                    }
                }

                $notificationId = (int) $notification->id;
                $ids[] = $notificationId;
                $reservations[] = $ledger->reserve(
                    notificationId: $notificationId,
                    recipientUserId: $userId,
                    eventKey: $eventKey.':'.$notificationId,
                    channel: $channel,
                    notificationType: $type,
                    payload: $payload,
                );
            }

            if ($created !== []) {
                $this->outbox->record(
                    eventType: 'engagement.notification.external.requested',
                    aggregateType: 'notification',
                    aggregateId: (string) $created[0],
                    aggregateVersion: 1,
                    payload: ['notification_ids' => $created, 'type' => $type, 'channel' => $channel],
                );
            }
        });

        DB::afterCommit(function () use ($reservations): void {
            foreach ($reservations as $reservation) {
                if ($reservation->status === NotificationDeliveryStatus::SENT) {
                    continue;
                }

                $this->attempt($reservation);
            }
        });

        return $ids;
    }

    /**
     * Owning-module retry. The stored type/channel/payload are authoritative;
     * Platform never substitutes its template transport for an Engagement row.
     */
    public function retryDelivery(int $deliveryId): ?NotificationDeliveryRecord
    {
        $delivery = $this->ledger()->find($deliveryId);

        if ($delivery === null
            || $delivery->status === NotificationDeliveryStatus::SENT
            || ! $this->supportsChannel($delivery->channel)) {
            return null;
        }

        return $this->attempt($delivery);
    }

    private function attempt(NotificationDeliveryRecord $reservation): ?NotificationDeliveryRecord
    {
        $ledger = $this->ledger();
        $claimToken = Str::uuid()->toString();
        $claimed = $ledger->claim($reservation->id, $claimToken);

        if ($claimed === null) {
            return null;
        }

        $type = $claimed->notificationType ?? '';
        $payload = $claimed->payload;
        $receipt = $this->sendReceipt($claimed->recipientUserId, $type, $payload);

        // Completion happens only after the provider call. If this write fails,
        // the reservation remains PENDING and no receipt evidence is recorded.
        try {
            return $ledger->complete(
                $claimed->id,
                $claimToken,
                $receipt,
                $this->external->channel(),
            );
        } catch (\Throwable $exception) {
            report($exception);

            return null;
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function sendReceipt(int $userId, string $type, array $payload): NotificationReceipt
    {
        if ($userId <= 0 || $type === '') {
            return NotificationReceipt::failed('INVALID_RETRY_EVIDENCE');
        }

        try {
            return $this->external->send($type, $userId, $payload);
        } catch (\Throwable $exception) {
            return NotificationReceipt::failed(mb_substr($exception->getMessage(), 0, 255));
        }
    }

    /**
     * @param  array<string, mixed>  $payload
     * @param  list<int>  $recipients
     */
    private function eventKey(?string $eventKey, string $type, array $payload, array $recipients): string
    {
        if ($eventKey !== null && trim($eventKey) !== '') {
            return mb_substr(trim($eventKey), 0, 190);
        }

        return mb_substr($type.':'.hash('sha256', json_encode([$payload, $recipients], JSON_THROW_ON_ERROR)), 0, 190);
    }

    private function ledger(): NotificationDeliveryLedger
    {
        return $this->deliveries ?? app(NotificationDeliveryLedger::class);
    }

    /**
     * Re-authorize every notification on each list. A stale notice or payslip
     * link keeps its inbox row but loses its payload and cannot be marked read.
     *
     * @return list<array<string, mixed>>
     */
    public function listForUser(Principal $principal): array
    {
        $notifications = Notification::query()
            ->where('user_id', $principal->userId())
            ->orderByDesc('id')
            ->get();

        $deliveries = [];
        $ids = $notifications->pluck('id')->map(static fn (mixed $id): int => (int) $id)->all();

        foreach ($this->ledger()->forNotifications($ids) as $delivery) {
            $deliveries[$delivery->notificationId] = $delivery;
        }

        $visible = [];

        foreach ($notifications as $notification) {
            $invalidReason = $this->invalidReason($principal, $notification);

            if ($invalidReason === null) {
                $visible[] = $this->payload(
                    $notification,
                    $deliveries[(int) $notification->id] ?? null,
                    null,
                );
            }
        }

        return $visible;
    }

    /**
     * @return array<string, mixed>
     */
    public function markRead(Principal $principal, int $notificationId): array
    {
        $notification = Notification::query()
            ->where('user_id', $principal->userId())
            ->whereKey($notificationId)
            ->first();

        if ($notification === null || ($invalidReason = $this->invalidReason($principal, $notification)) !== null) {
            throw new NotFoundException;
        }

        if ($notification->read_at === null) {
            $notification->forceFill(['read_at' => $this->clock->now()])->save();

            ($this->audit ?? app(AuditRecorder::class))->record(
                actorUserId: $principal->userId(),
                action: 'engagement.notification.read',
                aggregateType: 'notification',
                aggregateId: (int) $notification->id,
                after: ['read' => true],
                metadata: ['type' => (string) $notification->type],
            );
        }

        return $this->payload($notification->refresh());
    }

    /**
     * @return array<string, mixed>
     */
    public function payload(Notification $notification, ?NotificationDeliveryRecord $delivery = null, ?string $invalidReason = null): array
    {
        return [
            'id' => (int) $notification->id,
            'type' => (string) $notification->type,
            'payload' => $invalidReason === null ? (array) $notification->payload_json : [],
            'read' => $notification->read_at !== null,
            'valid' => $invalidReason === null,
            'invalidReason' => $invalidReason,
            'delivery' => $delivery?->toArray(),
            'createdAt' => $notification->created_at?->toIso8601ZuluString(),
        ];
    }

    /**
     * Perform a live re-authorization for the notification's referenced target.
     * Only implemented identifier types are treated as valid; unknown types do
     * not get to synthesize content.
     */
    private function invalidReason(Principal $principal, Notification $notification): ?string
    {
        $type = (string) $notification->type;
        $payload = (array) $notification->payload_json;

        if (str_starts_with($type, 'NOTICE_')) {
            $noticeId = isset($payload['notice_id']) ? (int) $payload['notice_id'] : 0;

            return $noticeId > 0 && app(NoticeAccessPolicy::class)->canOpenNoticeNotification(
                $principal,
                $noticeId,
                ($this->businessDates ?? app(CompanyBusinessDate::class))->today()->value(),
            ) ? null : '公告已撤回、过期或不再属于有效受众，原通知内容不可查看。';
        }

        if ($type === 'PAYSLIP_PUBLISHED') {
            $payslipId = isset($payload['payslip_id']) ? (int) $payload['payslip_id'] : 0;
            $payslip = app(\App\Modules\Payroll\Contracts\PayslipNotificationDirectory::class)->publishedPayslip($payslipId);

            if ($payslip === null) {
                return '工资条尚未发布或已不可用，原通知内容不可查看。';
            }

            $employmentId = $principal->employmentId()
                ?? ($this->people ?? app(PeopleDirectory::class))->employmentForUser($principal->userId());

            return $employmentId !== null && $payslip->employmentId === $employmentId
                ? null
                : '该工资条不属于当前账号，原通知内容不可查看。';
        }

        if ($type === 'REPORT_READY') {
            $executionId = isset($payload['execution_id']) ? (int) $payload['execution_id'] : 0;
            $checker = $this->reportAccess ?? app(ReportSubscriptionAccessChecker::class);

            return $executionId > 0 && $checker->canOpen($executionId, (int) $principal->userId())
                ? null
                : '订阅报表不可访问或您已不再拥有查看权限。';
        }

        return null;
    }
}
