import type { Page } from '@playwright/test'

export type ApiResult = { status: number; body: Record<string, unknown> }

/**
 * Call the real API through the browser's own authenticated session and
 * CSRF token. A bare request context does not prove the session wiring that
 * the management UI actually uses.
 */
export async function browserFetch(
  page: Page,
  method: string,
  path: string,
  data?: unknown,
  key?: string,
): Promise<ApiResult> {
  return page.evaluate(async ({ method, path, data, key }) => {
    const csrfResponse = await fetch('/v1/auth/csrf', {
      headers: { Accept: 'application/json' },
      credentials: 'include',
    })
    const csrfBody = await csrfResponse.json() as { data?: { csrf_token?: string } }
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-CSRF-Token': String(csrfBody.data?.csrf_token ?? ''),
    }
    if (key !== undefined) headers['Idempotency-Key'] = key
    const response = await fetch(path, {
      method,
      credentials: 'include',
      headers,
      body: data === undefined ? undefined : JSON.stringify(data),
    })
    const text = await response.text()
    let body: Record<string, unknown> = {}
    try {
      body = text === '' ? {} : JSON.parse(text) as Record<string, unknown>
    } catch {
      body = { raw: text }
    }
    return { status: response.status, body }
  }, { method, path, data, key })
}

export const idempotency = (label: string): string =>
  `${label}-${Date.now()}-${Math.random().toString(16).slice(2)}`
