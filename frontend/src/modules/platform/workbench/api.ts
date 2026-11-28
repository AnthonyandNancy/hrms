import { resourceGet } from '@/api/resourceClient'

/**
 * Workflow task projection used by the management workbench.
 *
 * Tasks are assignee-scoped by the server; the client never sends an assignee
 * or employee id. This module no longer contains a personal profile, payslip
 * or workspace projection: those self-service reads were retired in V2.5.
 */
type Raw = Record<string, unknown>

export type WorkspaceTask = {
  taskId: number
  caseId: number
  caseNo: string | null
  title: string | null
  nodeKey: string | null
  applicationStatus: string | null
  effectStatus: string | null
  dueAt: string | null
  slaState: string
}

function isRecord(value: unknown): value is Raw {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function nullableInteger(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const parsed = Number(value)
    if (Number.isSafeInteger(parsed)) return parsed
  }
  return null
}

function taskOf(value: Raw): WorkspaceTask | null {
  const taskId = nullableInteger(value.task_id)
  const caseId = nullableInteger(value.case_id)

  if (taskId === null || taskId <= 0 || caseId === null || caseId <= 0) return null

  return {
    taskId,
    caseId,
    caseNo: nullableText(value.case_no),
    title: nullableText(value.title),
    nodeKey: nullableText(value.node_key),
    applicationStatus: nullableText(value.application_status),
    effectStatus: nullableText(value.effect_status),
    dueAt: nullableText(value.due_at),
    slaState: nullableText(value.sla_state) ?? 'NONE',
  }
}

export async function loadMyTasks(): Promise<WorkspaceTask[]> {
  const payload = await resourceGet<unknown>('/v1/tasks/my')
  const rows = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.items)
      ? payload.items
      : null

  if (rows === null) {
    throw new Error('服务端返回的待办投影不符合契约。')
  }

  return rows.filter(isRecord).map(taskOf).filter((task): task is WorkspaceTask => task !== null)
}
