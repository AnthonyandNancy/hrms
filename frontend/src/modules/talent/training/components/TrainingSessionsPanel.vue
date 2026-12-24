<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import ActionGate from '@/components/ActionGate.vue'
import { computed, onMounted, ref, watch } from 'vue'
import { ApiError, errorCode, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import { formatBusinessDate, formatDateTimeInTimezone } from '@/utils/format'
import { localDateTimeToUtc, utcInstantToLocalTime } from '@/utils/timezone'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import LoadingState from '@/components/LoadingState.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import {
  businessDate,
  createSession,
  listCourses,
  listSessions,
  sessionStatusLabel,
  trainingActionErrorCopy,
  updateSession,
  type TrainingCourse,
  type TrainingPlan,
  type TrainingSession,
} from '../api'

const props = defineProps<{
  programId: number | null
  plans?: TrainingPlan[]
  selectedSessionId?: number | null
  asOf?: string
}>()

const emit = defineEmits<{
  'open-session': [session: TrainingSession]
}>()

defineOptions({ name: 'TrainingSessionsPanel' })

const session = useSessionStore()
const canManage = computed(() => session.can('training.session.manage'))
const canReadPlans = computed(() => session.can('training.plan.manage'))
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const errorCodeValue = ref('')
const errorRequestId = ref<string | null>(null)
const rows = ref<TrainingSession[]>([])

const columns: DataTableColumn[] = [
  { key: 'session', label: '场次', width: '90px' },
  { key: 'date', label: '日期', width: '130px' },
  { key: 'time', label: '时间', minWidth: '140px' },
  { key: 'location', label: '地点', minWidth: '150px' },
  { key: 'capacity', label: '容量', width: '80px' },
  { key: 'status', label: '状态', width: '100px' },
  { key: 'actions', label: '操作', minWidth: '260px' },
]
const courses = ref<TrainingCourse[]>([])

const formOpen = ref(false)
const formMode = ref<'create' | 'edit'>('create')
const editing = ref<TrainingSession | null>(null)
const submitting = ref(false)
const formError = ref('')
const draft = ref({
  planId: '' as string,
  courseId: '' as string,
  startsOn: businessDate(),
  endsOn: businessDate(),
  startsAt: '',
  endsAt: '',
  startsOffset: null as string | null,
  endsOffset: null as string | null,
  capacity: 10,
  location: '',
})

const tenantTimezone = computed(() => session.principal?.tenantTimezone ?? 'UTC')

function localInstant(date: string, time: string, offset: string | null): string {
  if (offset === null) {
    return localDateTimeToUtc(date, time, tenantTimezone.value)
  }

  try {
    return localDateTimeToUtc(date, time, tenantTimezone.value, offset)
  } catch {
    return localDateTimeToUtc(date, time, tenantTimezone.value)
  }
}

function localParts(value: string): { date: string; time: string; offset: string } {
  return utcInstantToLocalTime(value, tenantTimezone.value)
}

function displayTime(value: string): string {
  return formatDateTimeInTimezone(value, tenantTimezone.value).slice(11)
}

const isEmpty = computed(
  () => loaded.value && !loading.value && errorMessage.value === '' && rows.value.length === 0,
)

function captureError(reason: unknown): void {
  errorCodeValue.value = errorCode(reason)
  errorRequestId.value = reason instanceof ApiError ? reason.requestId : null
  errorMessage.value =
    reason instanceof ApiError && reason.code === 'FORBIDDEN'
      ? '无权读取培训场次。请确认已获得 training.session.manage 能力。'
      : trainingActionErrorCopy(reason) || errorCopy(reason)
}

async function load(): Promise<void> {
  loading.value = true
  loaded.value = false
  errorMessage.value = ''

  try {
    const [sessions, courseRows] = await Promise.all([
      listSessions(props.programId, undefined, props.asOf ?? businessDate()),
      canManage.value
        ? listCourses(null, businessDate()).catch(() => [])
        : Promise.resolve([] as TrainingCourse[]),
    ])
    rows.value = sessions
    courses.value = courseRows
  } catch (reason) {
    rows.value = []
    captureError(reason)
  } finally {
    loading.value = false
    loaded.value = true
  }
}

function openCreate(): void {
  if (!canManage.value || props.programId === null) return
  formMode.value = 'create'
  editing.value = null
  formError.value = ''
  draft.value = {
    planId: '',
    courseId: '',
    startsOn: businessDate(),
    endsOn: businessDate(),
    startsAt: '',
    endsAt: '',
    startsOffset: null,
    endsOffset: null,
    capacity: 10,
    location: '',
  }
  formOpen.value = true
}

function openEdit(item: TrainingSession): void {
  if (!canManage.value) return
  formMode.value = 'edit'
  editing.value = item
  formError.value = ''
  draft.value = {
    planId: item.planId === null ? '' : String(item.planId),
    courseId: item.courseId === null ? '' : String(item.courseId),
    startsOn: item.startsOn,
    endsOn: item.endsOn,
    startsAt: item.startsAt === null ? '' : localParts(item.startsAt).time,
    endsAt: item.endsAt === null ? '' : localParts(item.endsAt).time,
    startsOffset: item.startsAt === null ? null : localParts(item.startsAt).offset,
    endsOffset: item.endsAt === null ? null : localParts(item.endsAt).offset,
    capacity: item.capacity,
    location: item.location ?? '',
  }
  formOpen.value = true
}

async function submit(): Promise<void> {
  formError.value = ''
  if (props.programId === null) {
    formError.value = '请先在项目筛选器中选择培训项目。'
    return
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.value.startsOn) || !/^\d{4}-\d{2}-\d{2}$/.test(draft.value.endsOn)) {
    formError.value = '请填写有效的开始与结束日期。'
    return
  }
  if (draft.value.startsAt === '' || draft.value.endsAt === '') {
    formError.value = '请填写场次开始与结束时间。'
    return
  }
  let startsAt: string
  let endsAt: string
  try {
    startsAt = localInstant(draft.value.startsOn, draft.value.startsAt, draft.value.startsOffset)
    endsAt = localInstant(draft.value.endsOn, draft.value.endsAt, draft.value.endsOffset)
  } catch (reason) {
    formError.value = reason instanceof Error ? reason.message : '请填写有效的公司本地时间。'
    return
  }
  if (endsAt <= startsAt) {
    formError.value = '结束时间必须晚于开始时间。'
    return
  }
  if (!Number.isSafeInteger(draft.value.capacity) || draft.value.capacity < 1) {
    formError.value = '容量必须为不小于 1 的整数。'
    return
  }

  const planId = draft.value.planId === '' ? null : Number(draft.value.planId)
  const courseId = draft.value.courseId === '' ? null : Number(draft.value.courseId)

  submitting.value = true
  try {
    if (formMode.value === 'edit' && editing.value !== null) {
      const updated = await updateSession(editing.value.id, {
        ...(canReadPlans.value ? { planId } : {}),
        courseId,
        startsOn: draft.value.startsOn,
        endsOn: draft.value.endsOn,
        startsAt,
        endsAt,
        capacity: draft.value.capacity,
        location: draft.value.location === '' ? null : draft.value.location,
      })
      rows.value = rows.value.map((row) => (row.id === updated.id ? updated : row))
    } else {
      const created = await createSession({
        programId: props.programId,
        planId: canReadPlans.value ? planId : null,
        courseId,
        startsOn: draft.value.startsOn,
        endsOn: draft.value.endsOn,
        startsAt,
        endsAt,
        capacity: draft.value.capacity,
        location: draft.value.location,
      })
      rows.value = [created, ...rows.value.filter((row) => row.id !== created.id)]
    }
    formOpen.value = false
  } catch (reason) {
    formError.value = trainingActionErrorCopy(reason)
  } finally {
    submitting.value = false
  }
}

async function finish(item: TrainingSession, status: 'COMPLETED' | 'CANCELLED'): Promise<void> {
  if (!canManage.value) return
  try {
    const updated = await updateSession(item.id, { status })
    rows.value = rows.value.map((row) => (row.id === updated.id ? updated : row))
  } catch (reason) {
    captureError(reason)
  }
}

watch(() => [props.programId, props.asOf] as const, () => void load())
onMounted(load)
</script>

<template>
  <section class="training-panel" data-testid="training-sessions-panel">
    <header class="training-panel__header">
      <div>
        <h2>培训场次</h2>
        <p>场次必须有项目和容量；结束时间、日期与讲师重叠由服务端再次校验。</p>
      </div>
      <ActionGate page-code="training" action-key="trainingSessionsStore">
        <el-button
          v-if="canManage"
          type="primary"
          class="training-panel__primary"
          :disabled="programId === null"
          data-testid="training-session-create"
          @click="openCreate"
        >
          新建场次
        </el-button>
      </ActionGate>
    </header>

    <EmptyState
      v-if="programId === null"
      title="请选择培训项目"
      description="场次、报名、签到、考试和反馈都按具体场次加载；请先在上方选择计划或项目。"
    />
    <LoadingState v-else-if="loading" :rows="5" label="正在加载培训场次" />
    <ErrorState
      v-else-if="errorMessage !== ''"
      title="培训场次暂时无法加载"
      :description="errorMessage"
      :code="errorCodeValue"
      :request-id="errorRequestId"
      @retry="load"
    />
    <EmptyState
      v-else-if="isEmpty"
      title="该项目还没有培训场次"
      description="具备 training.session.manage 的账号可以新建第一个场次。"
    />
    <DataTable
      v-else
      :columns="columns"
      :rows="rows as unknown as Array<Record<string, unknown>>"
      :total="rows.length"
      :page="1"
      :page-size="Math.max(1, rows.length)"
      row-key="id"
      :row-test-id="(row) => `training-session-row-${String(row.id)}`"
      data-testid="training-sessions-table"
      empty-title="该项目还没有培训场次"
    >
      <template #cell-session="{ row }"><span class="mono">#{{ row.id }}</span></template>
      <template #cell-date="{ row }">{{ formatBusinessDate(String(row.startsOn)) }}</template>
      <template #cell-time="{ row }">
        {{ row.startsAt === null ? '—' : displayTime(String(row.startsAt)) }}
        <template v-if="row.endsAt !== null">–{{ displayTime(String(row.endsAt)) }}</template>
      </template>
      <template #cell-location="{ row }">{{ row.location ?? '未设置地点' }}</template>
      <template #cell-capacity="{ row }">{{ row.capacity }}</template>
      <template #cell-status="{ row }">{{ sessionStatusLabel(String(row.status)) }}</template>
      <template #cell-actions="{ row }">
        <div v-if="row.id !== undefined" class="training-panel__actions">
          <el-button link class="training-panel__secondary" :data-testid="`training-session-open-${String(row.id)}`" @click="emit('open-session', row as unknown as TrainingSession)">
            操作中心
          </el-button>
          <el-button v-if="canManage" link class="training-panel__secondary" :data-testid="`training-session-edit-${String(row.id)}`" @click="openEdit(row as unknown as TrainingSession)">
            编辑
          </el-button>
          <el-button
            v-if="canManage && row.status === 'SCHEDULED'"
            link
            class="training-panel__secondary"
            :data-testid="`training-session-complete-${String(row.id)}`"
            @click="finish(row as unknown as TrainingSession, 'COMPLETED')"
          >
            结束
          </el-button>
          <el-button
            v-if="canManage && row.status === 'SCHEDULED'"
            link
            type="danger"
            class="training-panel__secondary is-danger"
            :data-testid="`training-session-cancel-${String(row.id)}`"
            @click="finish(row as unknown as TrainingSession, 'CANCELLED')"
          >
            取消
          </el-button>
        </div>
      </template>
    </DataTable>

    <FormDialog v-model="formOpen" :title="formMode === 'create' ? '新建培训场次' : '编辑培训场次'" size="sm" data-testid="training-session-dialog">
      <BusinessForm :model="draft" :columns="1" @submit="submit">
        <p v-if="programId !== null" class="training-panel__meta">培训项目 #{{ programId }}</p>
        <BusinessField v-if="canReadPlans" label="关联计划" prop="planId">
          <el-select :model-value="draft.planId" filterable clearable placeholder="不关联计划" data-testid="training-session-plan" @update:model-value="(value: string | null | undefined) => { draft.planId = value ?? '' }">
            <el-option value="" label="不关联计划" />
            <el-option v-for="plan in plans ?? []" :key="plan.id" :value="String(plan.id)" :label="`${plan.code} · ${plan.title}`" />
            <el-option
              v-if="draft.planId !== '' && !(plans ?? []).some((plan) => String(plan.id) === draft.planId)"
              :value="draft.planId"
              :label="`未知选项 #${draft.planId}`"
              disabled
            />
          </el-select>
        </BusinessField>
        <p v-else-if="editing?.planId != null" class="training-panel__meta" data-testid="training-session-plan-readonly">
          已关联计划 #{{ editing.planId }}；当前账号无计划读取权限，保存时保留原关联。
        </p>
        <BusinessField label="关联课程" prop="courseId">
          <el-select v-model="draft.courseId" clearable data-testid="training-session-course">
            <el-option value="" label="不关联课程" />
            <el-option v-for="course in courses" :key="course.id" :value="String(course.id)" :label="`${course.code} · ${course.title}`" />
          </el-select>
        </BusinessField>
        <BusinessField label="开始日期" prop="training_session_starts_on">
          <BusinessDatePicker v-model="draft.startsOn" data-testid="training-session-starts-on" />
        </BusinessField>
        <BusinessField label="结束日期" prop="training_session_ends_on">
          <BusinessDatePicker v-model="draft.endsOn" data-testid="training-session-ends-on" />
        </BusinessField>
        <BusinessField label="开始时间" prop="training_session_starts_at">
          <el-time-picker v-model="draft.startsAt" format="HH:mm" value-format="HH:mm" data-testid="training-session-starts-at" />
        </BusinessField>
        <BusinessField label="结束时间" prop="training_session_ends_at">
          <el-time-picker v-model="draft.endsAt" format="HH:mm" value-format="HH:mm" data-testid="training-session-ends-at" />
        </BusinessField>
        <BusinessField label="容量" prop="capacity"><el-input v-model.number="draft.capacity" type="number" data-testid="training-session-capacity" /></BusinessField>
        <BusinessField label="地点" prop="location"><el-input v-model="draft.location" maxlength="160" data-testid="training-session-location" /></BusinessField>
        <p v-if="formError !== ''" class="training-panel__error" role="alert" data-testid="training-session-error">{{ formError }}</p>
      </BusinessForm>
      <template #footer>
        <el-button @click="formOpen = false">取消</el-button>
        <el-button type="primary" :loading="submitting" data-testid="training-session-submit" @click="submit">保存</el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.training-panel { display: flex; flex-direction: column; gap: 12px; }
.training-panel__header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.training-panel__header h2 { margin: 0 0 4px; font-size: 15px; color: #0f172a; }
.training-panel__header p { margin: 0; color: #64748b; font-size: 12px; line-height: 1.6; }
.training-panel__primary { padding: 7px 12px; border: 1px solid #1d4ed8; border-radius: 8px; background: #1d4ed8; color: #fff; font-size: 12px; cursor: pointer; }
.training-panel__primary:disabled { background: #94a3b8; border-color: #94a3b8; }
.training-panel__table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 10px; }
.training-panel__table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.training-panel__table th, .training-panel__table td { padding: 9px 11px; text-align: left; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
.training-panel__table th { background: #f8fafc; color: #64748b; font-weight: 600; }
.training-panel__table tr.is-selected td { background: #eff6ff; }
.training-panel__actions { display: flex; gap: 6px; flex-wrap: wrap; }
.training-panel__secondary { padding: 4px 8px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; color: #1d4ed8; font-size: 11px; cursor: pointer; }
.training-panel__secondary.is-danger { color: #b91c1c; border-color: #fecaca; }
.training-panel__form { display: flex; flex-direction: column; gap: 10px; }
.training-panel__form label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: #334155; }
.training-panel__meta { margin: 0; color: #64748b; font-size: 12px; }
.training-panel__error { margin: 0; color: #b91c1c; font-size: 12px; }
.mono { font-variant-numeric: tabular-nums; }
</style>
