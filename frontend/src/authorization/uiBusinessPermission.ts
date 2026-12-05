import type { PermissionPage, UiBusinessPermissionGrant } from '@/api/contracts'

/** Exact server-projected UI operation. Never infer sibling operations. */
export function hasUiOperation(
  grants: readonly UiBusinessPermissionGrant[],
  permissionKey: string,
  operation: string,
): boolean {
  const key = permissionKey.trim()
  const op = operation.trim()
  if (key === '' || op === '') return false
  return grants.some((grant) => grant.permission_key === key && grant.operations.includes(op))
}

/** Effective page access is server-projected; only ACTIVE pages are usable. */
export function hasUiPageAccess(
  pages: readonly PermissionPage[],
  pageCodeOrPath: string | undefined,
): boolean {
  const identity = pageCodeOrPath?.trim() ?? ''
  if (identity === '') return false
  const page = pages.find((candidate) => candidate.page_code === identity || candidate.path === identity)
  return page !== undefined && page.state === 'ACTIVE'
}
