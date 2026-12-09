import { ElMessage } from 'element-plus'

type ToastHandler = (message: string) => void

const DEDUPE_WINDOW_MS = 1200

let handler: ToastHandler | null = null
let lastMessage = ''
let lastAt = 0

/**
 * Backend failures must surface as a toast regardless of which page or store
 * observed them first. Element Plus renders only after the app is mounted, so
 * bootstrap registers the real emitter; tests can register a spy instead.
 */
export function registerErrorToast(next: ToastHandler): void {
  handler = next
}

export function resetErrorToastForTests(): void {
  handler = null
  lastMessage = ''
  lastAt = 0
}

/**
 * Emit at most one toast for the same copy within the dedupe window. A single
 * request may be observed by several watchers; the user should see one message.
 */
export function emitErrorToast(message: string): void {
  const now = Date.now()

  if (message === lastMessage && now - lastAt < DEDUPE_WINDOW_MS) {
    return
  }

  lastMessage = message
  lastAt = now

  if (handler !== null) {
    handler(message)
    return
  }

  ElMessage.error(message)
}
