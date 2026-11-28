<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { resourceGet } from '@/api/resourceClient'
import { ApiError } from '@/api/errors'
import { usePageError } from '@/composables/usePageError'
import PageShell from '@/shared/ui/PageShell.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import LoadingState from '@/components/LoadingState.vue'
import MyTasks from '@/modules/platform/workbench/MyTasks.vue'
import { loadMyTasks, type WorkspaceTask } from '@/modules/platform/workbench/api'
import { formatDateTimeInTimezone } from '@/utils/format'

type Shortcut = {
  key: string
  label: string
  path: string
  capability: string
}

type WorkspaceNotice = {
  id: number
  title: string
  publishedAt: string | null
  requiresAck: boolean
  acknowledged: boolean
  authorName: string | null
}

type ManagementWorkspace = {
  employment_linked: boolean
  actor: {
    userId: number
    username: string | null
    roles: string[]
  }
  businessDate: string
  shortcuts: Shortcut[]
  notices: WorkspaceNotice[]
  freshness: string
}

const router = useRouter()
const session = useSessionStore()
const loading = ref(true)
const pageError = usePageError()
const data = ref<ManagementWorkspace | null>(null)
const tasks = ref<WorkspaceTask[]>([])
const tasksLoading = ref(false)
const tasksError = ref<{ message: string; requestId: string | null } | null>(null)
const canReadWorkflow = computed(() => session.can('workflow.case.read'))

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value !== '' ? value : fallback
}

function shortcutOf(value: unknown): Shortcut | null {
  if (!isRecord(value)) return null
  const key = text(value.key)
  const label = text(value.label)
  const path = text(value.path)
  const capability = text(value.capability)
  if (key === '' || label === '' || path === '' || capability === '') return null
  return { key, label, path, capability }
}

function noticeOf(value: unknown): WorkspaceNotice | null {
  if (!isRecord(value) || typeof value.id !== 'number') return null
  return {
    id: value.id,
    title: text(value.title, '未命名公告'),
    publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : null,
    requiresAck: value.requiresAck === true,
    acknowledged: value.acknowledged === true,
    authorName: typeof value.authorName === 'string' ? value.authorName : null,
  }
}

function normalise(payload: unknown): ManagementWorkspace {
  const root = isRecord(payload) ? payload : {}
  const actor = isRecord(root.actor) ? root.actor : {}
  const roles = Array.isArray(actor.roles) ? actor.roles.filter((role): role is string => typeof role === 'string') : []
  const shortcuts = Array.isArray(root.shortcuts)
    ? root.shortcuts.map(shortcutOf).filter((entry): entry is Shortcut => entry !== null)
    : []
  const notices = Array.isArray(root.notices)
    ? root.notices.map(noticeOf).filter((entry): entry is WorkspaceNotice => entry !== null)
    : []

  return {
    employment_linked: root.employment_linked === true,
    actor: {
      userId: typeof actor.userId === 'number' ? actor.userId : 0,
      username: typeof actor.username === 'string' ? actor.username : null,
      roles,
    },
    businessDate: text(root.businessDate),
    shortcuts,
    notices,
    freshness: text(root.freshness),
  }
}

function requestIdOf(reason: unknown): string | null {
  return reason instanceof ApiError ? reason.requestId : null
}

function taskErrorMessage(reason: unknown): string {
  if (reason instanceof ApiError && reason.code === 'FORBIDDEN') {
    return '无权查看待办列表。当前账号没有流程查看能力。'
  }
  return '待办列表暂时无法加载，请稍后重试。'
}

async function loadTasks(): Promise<void> {
  if (!canReadWorkflow.value) {
    tasks.value = []
    tasksError.value = null
    tasksLoading.value = false
    return
  }

  tasksLoading.value = true
  tasksError.value = null
  try {
    tasks.value = await loadMyTasks()
  } catch (reason) {
    tasks.value = []
    tasksError.value = {
      message: taskErrorMessage(reason),
      requestId: requestIdOf(reason),
    }
  } finally {
    tasksLoading.value = false
  }
}

async function load(): Promise<void> {
  loading.value = true
  pageError.clear()
  try {
    data.value = normalise(await resourceGet<unknown>('/v1/me/workspace'))
  } catch (reason) {
    data.value = null
    pageError.capture(reason)
  } finally {
    loading.value = false
  }
  await loadTasks()
}

function go(path: string): void {
  void router.push(path)
}

onMounted(load)
</script>

<template>
  <PageShell
    data-testid="management-workspace"
    title="管理工作台"
    description="当前账号的管理入口、待办和公告。员工档案与业务操作均在各自的管理页面完成，工作台不展示员工个人数据。"
    :state="loading ? 'loading' : pageError.error.value !== null ? 'error' : 'ready'"
    :request-id="pageError.requestId.value"
    @retry="load"
  >
    <template #actions>
      <el-button :disabled="loading" @click="load">刷新</el-button>
    </template>

    <ErrorState
      v-if="pageError.error.value !== null"
      title="管理工作台暂时无法加载"
      :description="pageError.message.value"
      :request-id="pageError.requestId.value"
      @retry="load"
    />

    <template v-else-if="data">
      <section class="panel" aria-labelledby="workspace-actor-title">
        <div class="panel__header">
          <div>
            <h2 id="workspace-actor-title" class="panel__title">当前账号</h2>
            <p class="panel__subtitle">
              管理操作以服务端会话中的账号为执行人；如页面涉及员工，均需明确选择被管理员工。
            </p>
          </div>
          <span class="plain-chip plain-chip--muted">
            {{ data.employment_linked ? '已关联员工业务档案' : '未关联员工业务档案' }}
          </span>
        </div>
        <div class="panel__body workspace-account">
          <div>
            <span class="workspace-account__label">账号</span>
            <strong data-testid="workspace-username">{{ data.actor.username ?? `用户 #${data.actor.userId}` }}</strong>
          </div>
          <div>
            <span class="workspace-account__label">有效角色</span>
            <strong>{{ data.actor.roles.length > 0 ? data.actor.roles.join('、') : '未分配角色' }}</strong>
          </div>
          <div>
            <span class="workspace-account__label">业务日期</span>
            <strong>{{ data.businessDate || '—' }}</strong>
          </div>
        </div>
        <p class="workspace-account__note">
          {{ data.employment_linked
            ? '账号关联员工档案只用于账号身份记录，不会把管理页面变成员工自助页面。'
            : '账号未关联员工档案不影响管理工作台；管理页面选择员工时应使用员工对象选择器。' }}
        </p>
      </section>

      <section class="panel" aria-labelledby="workspace-shortcuts-title" data-testid="workspace-shortcuts">
        <div class="panel__header">
          <div>
            <h2 id="workspace-shortcuts-title" class="panel__title">管理入口</h2>
            <p class="panel__subtitle">只显示当前账号已获授权的页面；接口仍会逐次校验能力和数据范围。</p>
          </div>
        </div>

        <EmptyState
          v-if="data.shortcuts.length === 0"
          title="暂无管理入口"
          description="当前角色只包含账号安全权限。请联系系统管理员授予业务管理角色。"
        />
        <div v-else class="workspace-shortcut-grid">
          <el-button
            v-for="shortcut in data.shortcuts"
            :key="shortcut.key"
            class="workspace-shortcut"
            :data-testid="`workspace-shortcut-${shortcut.key}`"
            @click="go(shortcut.path)"
          >
            <strong>{{ shortcut.label }}</strong>
            <span>{{ shortcut.path }}</span>
          </el-button>
        </div>
      </section>

      <div class="workspace-columns">
        <MyTasks
          :tasks="tasks"
          :loading="tasksLoading"
          :can-read-workflow="canReadWorkflow"
          :error-message="tasksError?.message ?? ''"
          :error-request-id="tasksError?.requestId ?? null"
          @retry="loadTasks"
        />

        <section class="panel" aria-labelledby="workspace-notices-title" data-testid="workspace-notices">
          <div class="panel__header">
            <div>
              <h2 id="workspace-notices-title" class="panel__title">管理公告</h2>
              <p class="panel__subtitle">来自公告服务的真实记录；工作台不推断未返回的受众。</p>
            </div>
          </div>
          <p v-if="data.notices.length === 0" class="muted workspace-notices-empty">暂无公告。</p>
          <ul v-else class="workspace-notice-list">
            <li v-for="notice in data.notices" :key="notice.id">
              <strong>{{ notice.title }}</strong>
              <span class="muted small">
                {{ notice.publishedAt ? formatDateTimeInTimezone(notice.publishedAt) : '发布时间未返回' }}
                <template v-if="notice.requiresAck">
                  · {{ notice.acknowledged ? '已确认' : '待确认' }}
                </template>
              </span>
            </li>
          </ul>
        </section>
      </div>

      <p class="muted small" data-testid="workspace-freshness">
        数据时间：{{ data.freshness ? formatDateTimeInTimezone(data.freshness) : '—' }}
      </p>
    </template>

    <LoadingState v-else :rows="5" label="正在加载管理工作台" />
  </PageShell>
</template>

<style scoped>
.workspace-account {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--v25-space-4);
}

.workspace-account > div {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-1);
}

.workspace-account__label,
.workspace-shortcut span,
.workspace-notice-list .muted {
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.workspace-account__note {
  margin: 0;
  padding: 0 var(--v25-space-5) var(--v25-space-4);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.workspace-shortcut-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--v25-space-3);
  padding: 0 var(--v25-space-5) var(--v25-space-5);
}

.workspace-shortcut {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-1);
  width: 100%;
  height: auto;
  padding: var(--v25-space-3);
  color: var(--v25-text);
  text-align: left;
  white-space: normal;
}

.workspace-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: var(--v25-space-4);
}

.workspace-notice-list {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-3);
  margin: 0;
  padding: 0 var(--v25-space-5) var(--v25-space-5);
  list-style: none;
}

.workspace-notice-list li {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-1);
}

.workspace-notices-empty {
  padding: 0 var(--v25-space-5) var(--v25-space-5);
}
</style>
