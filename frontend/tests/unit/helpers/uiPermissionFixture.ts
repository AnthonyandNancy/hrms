import { createPinia, setActivePinia } from 'pinia'
import { useSessionStore } from '@/stores/session'

export function authenticatedWithUi(
  pageCode: string,
  operations: string[] = ['read'],
  capabilities: string[] = [],
): ReturnType<typeof createPinia> {
  const pinia = createPinia()
  setActivePinia(pinia)
  const session = useSessionStore()
  session.$patch({ status: 'authenticated', capabilities })
  session.uiBusinessPermissions = [
    { permission_key: pageCode, page_code: pageCode, operations },
  ]
  return pinia
}

export function grantUi(pageCode: string, operations: string[] = ['read']): void {
  useSessionStore().uiBusinessPermissions = [
    { permission_key: pageCode, page_code: pageCode, operations },
  ]
}
