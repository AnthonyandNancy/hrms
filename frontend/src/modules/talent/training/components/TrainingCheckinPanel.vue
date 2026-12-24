<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import ActionGate from '@/components/ActionGate.vue'
import { computed, ref, watch } from 'vue'
import { ApiError, errorCode, errorCopy } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import LoadingState from '@/components/LoadingState.vue'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { businessDate, checkIn, listCheckins, listEnrollments, trainingActionErrorCopy, type TrainingCheckin } from '../api'
import { formatDateTimeInTimezone } from '@/utils/format'
import { localDateTimeToUtc } from '@/utils/timezone'

const props = defineProps<{ sessionId: number; asOf?: string }>()

defineOptions({ name: 'TrainingCheckinPanel' })

const session = useSessionStore()
const tenantTimezone = computed(() => session.principal?.tenantTimezone ?? 'UTC')
const canManage = computed(() => session.can('training.checkin.manage'))
const canRecord = computed(() => canManage.value
  && session.canAction('training', 'trainingSessionCheckinsStore')
  && (session.uiBusinessPermissions.length === 0 || session.uiCan('talent.training', 'update')),
)
const loading = ref(false)
const loaded = ref(false)
const errorMessage = ref('')
const errorCodeValue = ref('')
const errorRequestId = ref<string | null>(null)
const rows = ref<TrainingCheckin[]>([])

const columns: DataTableColumn[] = [
  { key: 'checkinId', label: '签到编号', width: '100px' },
  { key: 'employmentId', label: '员工', width: '100px' },
  { key: 'checkedInAt', label: '签到', minWidth: '170px' },
  { key: 'checkedOutAt', label: '签退', minWidth: '170px' },
  { key: 'studyMinutes', label: '学时', width: '100px' },
  { key: 'actions', label: '操作', width: '140px' },
]
const enrolledIds = ref<number[]>([])
const success = ref('')

const formOpen = ref(false)
const checkout = ref<TrainingCheckin | null>(null)
const employmentId = ref<number | null>(null)
const checkedInAt = ref('')
const checkedOutAt = ref('')
const submitting = ref(false)
const formError = ref('')
const lastInsertedId = ref<number | null>(null)
let operationToken = 0
let loadToken = 0

const empty = computed(
  () => loaded.value && !loading.value && errorMessage.value === '' && rows.value.length === 0,
)
const totalStudyMinutes = computed(() => rows.value.reduce((sum, row) => sum + row.studyMinutes, 0))

function captureError(reason: unknown): void {
  errorCodeValue.value = errorCode(reason)
  errorRequestId.value = reason instanceof ApiError ? reason.requestId : null
  errorMessage.value =
    reason instanceof ApiError && reason.code === 'FORBIDDEN'
      ? '无权读取签到台账。请确认已获得 training.checkin.manage 能力。'
      : trainingActionErrorCopy(reason) || errorCopy(reason)
}

async function load(): Promise<void> {
  const requestSessionId = props.sessionId
  const requestToken = ++loadToken
  const isCurrentRequest = (): boolean => requestToken === loadToken && props.sessionId === requestSessionId

  if (!canManage.value) {
    loaded.value = true
    return
  }

  loading.value = true
  loaded.value = false
  errorMessage.value = ''

  try {
    const [checkins, enrollments] = await Promise.all([
      listCheckins(requestSessionId),
      listEnrollments(requestSessionId, undefined, props.asOf ?? businessDate()).catch(() => []),
    ])
    if (!isCurrentRequest()) return

    rows.value = checkins
    enrolledIds.value = enrollments
      .filter((row) => row.status === 'ENROLLED' || row.status === 'ATTENDED' || row.status === 'COMPLETED')
      .map((row) => row.employmentId)
  } catch (reason) {
    if (!isCurrentRequest()) return

    rows.value = []
    captureError(reason)
  } finally {
    if (isCurrentRequest()) {
      loading.value = false
      loaded.value = true
    }
  }
}

function openCreate(): void {
  if (!canRecord.value) return
  checkout.value = null
  employmentId.value = enrolledIds.value[0] ?? null
  checkedInAt.value = ''
  checkedOutAt.value = ''
  formError.value = ''
  formOpen.value = true
}

function openCheckout(item: TrainingCheckin): void {
  if (!canRecord.value || item.checkedOutAt !== null || item.sessionId !== props.sessionId) return
  checkout.value = item
  employmentId.value = item.employmentId
  checkedInAt.value = ''
  checkedOutAt.value = ''
  formError.value = ''
  formOpen.value = true
}

async function submit(): Promise<void> {
  formError.value = ''
  if (!canRecord.value || submitting.value) return
  if (employmentId.value === null || employmentId.value <= 0) {
    formError.value = '请选择员工。'
    return
  }
  if (checkout.value === null && !enrolledIds.value.includes(employmentId.value)) {
    formError.value = '该员工尚未报名此场次，不能登记签到。'
    return
  }
  if (checkout.value === null && rows.value.some((row) => row.employmentId === employmentId.value)) {
    formError.value = '该员工已签到；请在台账使用“补登记签退”，原签到记录不可重写。'
    return
  }
  if (checkout.value !== null && checkedOutAt.value === '') {
    formError.value = '请填写签退时间。'
    return
  }

  let checkedInInstant: string | null = null
  let checkedOutInstant: string | null = null
  try {
    const toInstant = (value: string): string => {
      const [date, time = ''] = value.split('T')
      return localDateTimeToUtc(date ?? '', time, tenantTimezone.value)
    }
    checkedInInstant = checkout.value !== null || checkedInAt.value === '' ? null : toInstant(checkedInAt.value)
    checkedOutInstant = checkedOutAt.value === '' ? null : toInstant(checkedOutAt.value)
  } catch (reason) {
    formError.value = reason instanceof Error ? reason.message : '请填写有效的公司本地时间。'
    return
  }

  const originalCheckin = checkout.value?.checkedInAt ?? checkedInInstant
  if (originalCheckin !== null && checkedOutInstant !== null && Date.parse(checkedOutInstant) < Date.parse(originalCheckin)) {
    formError.value = checkout.value === null ? '签退时间不得早于签到时间。' : '签退时间不得早于原签到时间。'
    return
  }

  const requestSessionId = props.sessionId
  const requestEmploymentId = employmentId.value
  const requestIsCheckout = checkout.value !== null
  const requestToken = ++operationToken
  const isCurrentRequest = (): boolean => requestToken === operationToken && props.sessionId === requestSessionId

  submitting.value = true
  try {
    const created = await checkIn(
      requestSessionId,
      requestEmploymentId,
      checkedInInstant,
      checkedOutInstant,
    )
    if (!isCurrentRequest()) return

    rows.value = [created, ...rows.value.filter((row) => row.id !== created.id)]
    lastInsertedId.value = created.id
    formOpen.value = false
    success.value = !requestIsCheckout
      ? '签到已记录；学时由签到/签退时间派生。'
      : '签退已记录；原签到保留，学时由服务端时间证据派生。'
  } catch (reason) {
    if (!isCurrentRequest()) return

    formError.value = trainingActionErrorCopy(reason)
  } finally {
    if (isCurrentRequest()) submitting.value = false
  }
}

watch(() => [props.sessionId, props.asOf] as const, () => {
  operationToken += 1
  formOpen.value = false
  checkout.value = null
  submitting.value = false
  success.value = ''
  lastInsertedId.value = null
  void load()
}, { immediate: true })
</script>

<template>
  <section class="training-panel" data-testid="training-checkins-panel">
    <header class="training-panel__header">
      <div>
        <h2>场次签到</h2>
        <p>同一场次与同一任职只保留一条签到；学时只从服务端时间证据派生，页面不接受手工学时。</p>
      </div>
      <ActionGate page-code="training" action-key="trainingSessionCheckinsStore">
        <el-button v-if="canManage" type="primary" class="training-panel__primary" data-testid="training-checkin-create" @click="openCreate">
          登记签到
        </el-button>
      </ActionGate>
    </header>

    <section v-if="!canManage" class="training-panel__forbidden" role="alert" data-testid="training-checkins-forbidden">
      <h3>无权查看签到</h3>
      <p>当前账号缺少 training.checkin.manage 能力，不会发起签到读取。</p>
    </section>
    <template v-else>
      <p v-if="success !== ''" class="training-panel__success" role="status">{{ success }}</p>
      <LoadingState v-if="loading" :rows="4" label="正在加载签到" />
      <ErrorState
        v-else-if="errorMessage !== ''"
        title="签到暂时无法加载"
        :description="errorMessage"
        :code="errorCodeValue"
        :request-id="errorRequestId"
        @retry="load"
      />
      <EmptyState
        v-else-if="empty"
        title="该场次还没有签到"
        description="必须已有有效报名才能登记签到；学时在签退后由服务端计算。"
      />
      <div v-else class="training-panel__table-wrap">
        <p class="training-panel__summary">
          签到 {{ rows.length }} 条 · 学时合计 {{ totalStudyMinutes }} 分钟（由签到/签退派生）
        </p>
        <DataTable
          :columns="columns"
          :rows="rows as unknown as Array<Record<string, unknown>>"
          :total="rows.length"
          :page="1"
          :page-size="Math.max(1, rows.length)"
          row-key="id"
          :row-test-id="(row) => `training-checkin-row-${String(row.id)}`"
          data-testid="training-checkins-table"
          empty-title="该场次还没有签到"
        >
          <template #cell-checkinId="{ row }"><span class="mono">#{{ row.id }}</span></template>
          <template #cell-employmentId="{ row }">#{{ row.employmentId }}</template>
          <template #cell-checkedInAt="{ row }">
            {{ row.checkedInAt === null ? '—' : formatDateTimeInTimezone(String(row.checkedInAt), tenantTimezone) }}
          </template>
          <template #cell-checkedOutAt="{ row }">
            {{ row.checkedOutAt === null ? '未签退' : formatDateTimeInTimezone(String(row.checkedOutAt), tenantTimezone) }}
          </template>
          <template #cell-studyMinutes="{ row }">
            <span :data-testid="row.id === lastInsertedId ? 'training-checkin-study-minutes' : undefined">{{ row.studyMinutes }} 分钟</span>
          </template>
          <template #cell-actions="{ row }">
            <ActionGate page-code="training" action-key="trainingSessionCheckinsStore">
              <el-button
                v-if="canManage && row.checkedOutAt === null"
                link
                :data-testid="`training-checkout-${String(row.id)}`"
                @click="openCheckout(row as unknown as TrainingCheckin)"
              >
                补登记签退
              </el-button>
            </ActionGate>
          </template>
        </DataTable>
      </div>
    </template>

    <FormDialog v-model="formOpen" :title="checkout === null ? '登记签到' : '补登记签退'" size="sm" data-testid="training-checkin-dialog">
      <BusinessForm
        :model="{ employmentId, checkedInAt, checkedOutAt }"
        :columns="1"
        @submit="submit"
      >
        <p class="training-panel__meta">场次 #{{ sessionId }}</p>
        <BusinessField v-if="checkout === null" label="已报名员工" prop="training_checkin_employment">
          <EmployeePicker
            v-model="employmentId"
            :as-of="businessDate()"
            data-testid="training-checkin-employment"
            label="选择已报名员工"
          />
        </BusinessField>
        <template v-else>
          <BusinessField label="已签到员工" prop="employmentId"><span>#{{ checkout.employmentId }}</span></BusinessField>
          <BusinessField label="原签到时间" prop="checkedInAt">
            <span>{{ checkout.checkedInAt === null ? '—' : formatDateTimeInTimezone(checkout.checkedInAt, tenantTimezone) }}</span>
          </BusinessField>
        </template>
        <p v-if="checkout === null" class="training-panel__hint">员工来自授权目录；只有本场次有效报名的员工可以登记签到。</p>
        <BusinessField v-if="checkout === null" label="签到时间" prop="checkedInAt"><el-date-picker v-model="checkedInAt" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" data-testid="training-checkin-in" /></BusinessField>
        <BusinessField label="签退时间" prop="checkedOutAt"><el-date-picker v-model="checkedOutAt" type="datetime" value-format="YYYY-MM-DDTHH:mm:ss" data-testid="training-checkin-out" /></BusinessField>
        <p class="training-panel__hint">
          {{ checkout === null ? '签到时间留空时由服务端时钟记录；签退前学时为 0。' : '仅补登记尚未记录的签退时间；原签到与登记信息保留，已签退时间不可改。' }}
          时间按公司时区 {{ tenantTimezone }} 填写。
        </p>
        <p v-if="formError !== ''" class="training-panel__error" role="alert" data-testid="training-checkin-error">{{ formError }}</p>
      </BusinessForm>
      <template #footer>
        <el-button @click="formOpen = false">取消</el-button>
        <ActionGate page-code="training" action-key="trainingSessionCheckinsStore">
          <el-button v-if="canManage" type="primary" :loading="submitting" data-testid="training-checkin-submit" @click="submit">保存</el-button>
        </ActionGate>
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
.training-panel__table-wrap { overflow-x: auto; border: 1px solid #e2e8f0; border-radius: 10px; }
.training-panel__summary { margin: 0; padding: 8px 11px; border-bottom: 1px solid #e2e8f0; color: #475569; font-size: 11.5px; }
.training-panel__table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.training-panel__table th, .training-panel__table td { padding: 9px 11px; text-align: left; border-bottom: 1px solid #e2e8f0; white-space: nowrap; }
.training-panel__table th { background: #f8fafc; color: #64748b; font-weight: 600; }
.training-panel__form { display: flex; flex-direction: column; gap: 10px; }
.training-panel__form label { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: #334155; }
.training-panel__meta, .training-panel__hint { margin: 0; color: #64748b; font-size: 12px; }
.training-panel__error { margin: 0; color: #b91c1c; font-size: 12px; }
.training-panel__success { margin: 0; padding: 9px 12px; border-radius: 8px; background: #ecfdf5; color: #166534; font-size: 12px; }
.training-panel__forbidden { padding: 20px; border: 1px solid #fecaca; border-radius: 10px; background: #fef2f2; color: #991b1b; }
.training-panel__forbidden h3 { margin: 0 0 6px; font-size: 14px; }
.training-panel__forbidden p { margin: 0; font-size: 12px; }
.mono { font-variant-numeric: tabular-nums; }
</style>
