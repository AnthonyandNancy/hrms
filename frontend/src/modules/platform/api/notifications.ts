import { resourceGet, resourcePost } from '@/api/resourceClient'
import { ApiError } from '@/api/errors'
import type { components } from '@/generated/api'
import type { PageResult } from './index'

/**
 * Caller-scoped in-app notifications.
 *
 * The backend exposes an inbox list plus a single-item mark-read command. It
 * deliberately has no bulk-read route and no channel-preference route; the
 * page must not pretend either exists. `valid` and `invalidReason` are live
 * re-authorization facts: an invalid row keeps its inbox identity but carries
 * no payload and cannot be marked read.
 */

type Raw = Record<string, unknown>

export type InboxNotification = {
  id: number
  type: string
  payload: Raw
  read: boolean
  valid: boolean
  invalidReason: string | null
  createdAt: string | null
}

function isRecord(value: unknown): value is Raw {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function contractError(field: string): never {
  throw new ApiError('INTERNAL', `服务端返回的数据不符合契约：${field}。`, {
    status: 502,
    details: { reason: 'RESPONSE_CONTRACT_MISMATCH', field },
  })
}

function record(value: unknown, field: string): Raw {
  if (isRecord(value)) return value
  contractError(field)
}

function integer(value: unknown, field: string): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  contractError(field)
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function notificationOf(value: unknown): InboxNotification {
  const row = record(value, '站内通知')
  const valid = row.valid !== false
  return {
    id: integer(row.id, '通知编号'),
    type: String(row.type ?? ''),
    payload: valid && isRecord(row.payload) ? row.payload : {},
    read: row.read === true,
    valid,
    invalidReason: nullableText(row.invalidReason),
    createdAt: nullableText(row.createdAt) ?? nullableText(row.created_at),
  }
}

export async function listInboxNotifications(): Promise<InboxNotification[]> {
  const payload = await resourceGet<unknown>('/v1/engagement/notifications')
  if (!Array.isArray(payload)) contractError('通知列表')
  return payload.filter(isRecord).map(notificationOf)
}

export async function markInboxNotificationRead(id: number): Promise<InboxNotification> {
  return notificationOf(await resourcePost<unknown>(
    `/v1/engagement/notifications/${id}/read`,
    {},
    { idempotencyKey: `notification-read-${id}` },
  ))
}

export type NotificationTemplateChannel = components['schemas']['NotificationTemplate']['channel']
export type NotificationDeliveryChannel = components['schemas']['NotificationDelivery']['channel']
export type DeliveryStatus = 'PENDING' | 'SENT' | 'FAILED'
export type NotificationTemplate = {
  id: number; code: string; channel: NotificationTemplateChannel; subject: string; body: string; version: number; active: boolean
}
export type NotificationDelivery = {
  id: number; templateCode: string; recipientUserId: number; channel: NotificationDeliveryChannel
  status: DeliveryStatus; attempts: number; lastError: string | null; sentAt: string | null
}
export type NotificationRecipient = { id: number; label: string }

function text(value: unknown, field: string): string {
  if (typeof value === 'string' && value !== '') return value
  contractError(field)
}

const templateChannels: Record<NotificationTemplateChannel, true> = {
  IN_APP: true,
  EMAIL: true,
  WECHAT_WORK: true,
}

const deliveryChannels: Record<NotificationDeliveryChannel, true> = {
  IN_APP: true,
  EMAIL: true,
  WECHAT_WORK: true,
  UNCONFIGURED: true,
}

function templateChannel(value: unknown): NotificationTemplateChannel {
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(templateChannels, value)) {
    return value as NotificationTemplateChannel
  }
  contractError('通知渠道')
}

function deliveryChannel(value: unknown): NotificationDeliveryChannel {
  if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(deliveryChannels, value)) {
    return value as NotificationDeliveryChannel
  }
  contractError('通知渠道')
}

function templateOf(value: unknown): NotificationTemplate {
  const row = record(value, '通知模板')
  if (typeof row.active !== 'boolean') contractError('模板启用状态')
  const id = integer(row.id, '模板编号')
  const version = integer(row.version, '模板版本')
  if (id < 1 || version < 1) contractError('模板编号或版本范围')
  return { id, code: text(row.code, '模板代码'), channel: templateChannel(row.channel),
    subject: text(row.subject, '模板标题'), body: text(row.body, '模板正文'),
    version, active: row.active }
}

function deliveryOf(value: unknown): NotificationDelivery {
  const row = record(value, '通知投递')
  if (row.status !== 'PENDING' && row.status !== 'SENT' && row.status !== 'FAILED') contractError('投递状态')
  const id = integer(row.id, '投递编号')
  const recipientUserId = integer(row.recipient_user_id, '收件账号')
  const attempts = integer(row.attempts, '投递次数')
  if (id < 1 || recipientUserId < 1 || attempts < 0) contractError('投递编号或次数范围')
  if (row.last_error !== null && typeof row.last_error !== 'string') contractError('投递错误')
  if (row.sent_at !== null && typeof row.sent_at !== 'string') contractError('投递时间')
  return { id, templateCode: text(row.template_code, '模板代码'), recipientUserId, channel: deliveryChannel(row.channel), status: row.status,
    attempts, lastError: row.last_error, sentAt: row.sent_at }
}

function pageOf<T>(value: unknown, decode: (row: unknown) => T): PageResult<T> {
  const payload = record(value, '通知管理分页')
  if (!Array.isArray(payload.items)) contractError('通知管理列表')
  const page = integer(payload.page, '当前页')
  const pageSize = integer(payload.page_size, '每页行数')
  const total = integer(payload.total, '总行数')
  if (page < 1 || pageSize < 1 || total < 0) contractError('通知管理分页范围')
  return { items: payload.items.map(decode), page, pageSize, total }
}

export async function listNotificationDeliveries(query: { status?: DeliveryStatus | ''; page: number; pageSize: number }): Promise<PageResult<NotificationDelivery>> {
  const params: Raw = { page: query.page, page_size: query.pageSize }
  if (query.status) params.status = query.status
  return pageOf(await resourceGet<unknown>('/v1/notifications/deliveries', params), deliveryOf)
}

export async function listNotificationTemplates(query: { page: number; pageSize: number }): Promise<PageResult<NotificationTemplate>> {
  return pageOf(await resourceGet<unknown>('/v1/notification-templates', { page: query.page, page_size: query.pageSize }), templateOf)
}

export async function createNotificationTemplate(body: { code: string; channel: NotificationTemplateChannel; subject: string; body: string }, idempotencyKey: string): Promise<NotificationTemplate> {
  return templateOf(await resourcePost<unknown>('/v1/notification-templates', body, { idempotencyKey }))
}

export async function dispatchNotification(body: { event_key: string; template_code: string; recipient_user_id: number; variables: Record<string, string | number | boolean | null> }, idempotencyKey: string): Promise<NotificationDelivery> {
  return deliveryOf(await resourcePost<unknown>('/v1/notifications/dispatch', body, { idempotencyKey }))
}

export async function retryNotificationDelivery(id: number, idempotencyKey: string): Promise<NotificationDelivery> {
  return deliveryOf(await resourcePost<unknown>('/v1/notifications/deliveries/' + id + '/retry', {}, { idempotencyKey }))
}

export async function listNotificationRecipients(q: string, page: number): Promise<PageResult<NotificationRecipient>> {
  return pageOf(await resourceGet<unknown>('/v1/users', { q, status: 'ACTIVE', page, page_size: 100 }), (value) => {
    const row = record(value, '收件账号')
    return { id: integer(row.id, '收件账号编号'), label: text(row.display_name || row.username, '收件账号名称') }
  })
}
