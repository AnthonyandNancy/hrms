import axios, { type AxiosInstance } from 'axios'
import { translateHttpError, type ApiError } from '@/api/errors'
import type { ApiEnvelope, ApiErrorCode } from '@/api/contracts'
import { useSessionStore } from '@/stores/session'

/**
 * Contract-driven resource client for registry pages.
 *
 * The legacy ApiAdapter remains for the mature vertical slices. New V1.1
 * pages declare their canonical API operations in the registry and use this
 * client, which preserves the same session/CSRF/error envelope semantics.
 */
let client: AxiosInstance | null = null

function http(): AxiosInstance {
  client ??= axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL ?? '/v1',
    withCredentials: true,
    timeout: 20_000,
    headers: { Accept: 'application/json' },
  })

  client.interceptors.request.use((config) => {
    config.headers.set('X-Requested-With', 'XMLHttpRequest')

    const method = (config.method ?? 'get').toLowerCase()
    if (!['get', 'head', 'options'].includes(method)) {
      const csrfToken = useSessionStore().csrfToken
      if (csrfToken !== null && csrfToken !== '') {
        config.headers.set('X-CSRF-Token', csrfToken)
      }
    }

    return config
  })

  return client
}

/**
 * Registry pages declare absolute API paths (`/v1/...`) while the axios
 * instance already has `/v1` as its base URL. Normalise both spellings so a
 * page can never accidentally produce `/v1/v1/...` (a real 404 found by the
 * Compose route audit).
 */
function apiPath(path: string): string {
  const trimmed = path.startsWith('/v1/') ? path.slice(3) : path
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

export async function resourceGet<T = unknown>(path: string, params?: Record<string, unknown>): Promise<T> {
  try {
    const response = await http().get<ApiEnvelope<T>>(apiPath(path), { params })
    return response.data.data
  } catch (error) {
    translateHttpError(error)
  }
}

export type ResourceRequestOptions = {
  /** Required by every backend write command. */
  body?: Record<string, unknown>
  idempotencyKey?: string
  headers?: Record<string, string>
}

export async function resourcePost<T = unknown>(
  path: string,
  body?: Record<string, unknown>,
  options: ResourceRequestOptions = {},
): Promise<T> {
  try {
    const headers: Record<string, string> = { ...(options.headers ?? {}) }
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

    const response = await http().post<ApiEnvelope<T>>(apiPath(path), body ?? {}, { headers })
    return response.data.data
  } catch (error) {
    translateHttpError(error)
  }
}

export async function resourcePatch<T = unknown>(
  path: string,
  body?: Record<string, unknown>,
  options: ResourceRequestOptions = {},
): Promise<T> {
  try {
    const headers: Record<string, string> = { ...(options.headers ?? {}) }
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

    const response = await http().patch<ApiEnvelope<T>>(apiPath(path), body ?? {}, { headers })
    return response.data.data
  } catch (error) {
    translateHttpError(error)
  }
}

export async function resourcePut<T = unknown>(
  path: string,
  body?: Record<string, unknown>,
  options: ResourceRequestOptions & { suppressErrorToast?: (error: ApiError) => boolean } = {},
): Promise<T> {
  try {
    const headers: Record<string, string> = { ...(options.headers ?? {}) }
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

    const response = await http().put<ApiEnvelope<T>>(apiPath(path), body ?? {}, { headers })
    return response.data.data
  } catch (error) {
    translateHttpError(error, options.suppressErrorToast)
  }
}

export async function resourceDelete<T = unknown>(
  path: string,
  options: ResourceRequestOptions = {},
): Promise<T> {
  try {
    const headers: Record<string, string> = { ...(options.headers ?? {}) }
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey

    const response = await http().delete<ApiEnvelope<T>>(apiPath(path), {
      data: options.body ?? {},
      headers,
    })
    return response.data.data
  } catch (error) {
    translateHttpError(error)
  }
}

/** Test seam. */
export function setResourceClient(next: AxiosInstance | null): void {
  client = next
}

/**
 * Binary GET for server-signed download URLs. Errors still flow through
 * translateHttpError, so expiry, download-cap and permission failures surface
 * as the same global toast as JSON API failures.
 */
function binaryErrorCode(value: unknown): value is ApiErrorCode {
  return value === 'UNAUTHENTICATED'
    || value === 'FORBIDDEN'
    || value === 'NOT_FOUND'
    || value === 'METHOD_NOT_ALLOWED'
    || value === 'CONFLICT'
    || value === 'NO_ACTIVE_EMPLOYMENT'
    || value === 'VALIDATION_FAILED'
    || value === 'CSRF_FAILED'
    || value === 'RATE_LIMITED'
    || value === 'INTERNAL'
    || value === 'SERVICE_UNAVAILABLE'
    || value === 'NETWORK_ERROR'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function jsonMediaType(body: Blob, headers: unknown): boolean {
  let contentType = body.type
  if (contentType === '' && isRecord(headers)) {
    const header = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1]
    contentType = typeof header === 'string' ? header : ''
  }

  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? ''
  return mediaType === 'application/json' || mediaType.endsWith('+json')
}

function readBlobText(body: Blob): Promise<string> {
  if (typeof body.text === 'function') {
    return body.text()
  }

  if (typeof FileReader === 'undefined') {
    return Promise.reject(new Error('Blob text reading is unavailable.'))
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Blob text could not be read.'))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error('Blob text could not be read.'))
    reader.readAsText(body)
  })
}

async function translateBlobHttpError(error: unknown): Promise<never> {
  const response = (error as {
    response?: { data?: unknown; status?: number; headers?: unknown; [key: string]: unknown }
  } | null)?.response
  const body = response?.data

  if (typeof Blob === 'undefined' || !(body instanceof Blob)) {
    translateHttpError(error)
  }

  if (body.size > 64 * 1024 || !jsonMediaType(body, response?.headers)) {
    translateHttpError(error)
  }

  let envelope: unknown
  try {
    envelope = JSON.parse(await readBlobText(body)) as unknown
  } catch {
    translateHttpError(error)
  }

  if (!isRecord(envelope)
    || !binaryErrorCode(envelope.code)
    || typeof envelope.message !== 'string'
    || !isRecord(envelope.data)
    || typeof envelope.request_id !== 'string') {
    translateHttpError(error)
  }

  const axiosError = isRecord(error) ? error : {}
  translateHttpError({
    ...axiosError,
    response: {
      ...response,
      data: {
        code: envelope.code,
        message: envelope.message,
        data: envelope.data,
        request_id: envelope.request_id,
      },
    },
  })
}

export async function resourceGetBlob(url: string): Promise<Blob> {
  try {
    const response = await http().get(url, { responseType: 'blob' })
    return response.data as Blob
  } catch (error) {
    return translateBlobHttpError(error)
  }
}
