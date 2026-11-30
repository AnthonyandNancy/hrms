<script setup lang="ts">
import BusinessField from '@/shared/ui/BusinessField.vue'
import { onMounted, reactive, ref, watch } from 'vue'
import { ApiError, errorCopy } from '@/api/errors'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import {
  candidateStatusLabel,
  createApplication,
  listApplications,
  listRequisitionOpenings,
  listRequisitions,
  type CandidateApplication,
  type Requisition,
  type RequisitionOpening,
} from '../api'

const props = defineProps<{
  candidateId: number
  canManage: boolean
}>()

const emit = defineEmits<{
  changed: []
}>()

const columns: DataTableColumn[] = [
  { key: 'applicationLabel', label: '申请', width: '90px' },
  { key: 'requisitionLabel', label: '需求', minWidth: '220px' },
  { key: 'stage', label: '阶段', width: '110px' },
  { key: 'statusLabel', label: '状态', width: '100px' },
  { key: 'sourceLabel', label: '来源', width: '120px' },
]

const applications = ref<CandidateApplication[]>([])
const requisitions = ref<Requisition[]>([])
const openings = ref<RequisitionOpening[]>([])
const loading = ref(false)
const error = ref('')
const formError = ref('')
const saving = ref(false)
const form = reactive({ requisitionId: '', openingId: '', source: '' })

const applicationRows = () => applications.value.map((application) => ({
  ...application,
  applicationLabel: `#${application.id}`,
  requisitionLabel: `${application.requisitionNo ?? application.requisitionId} · ${application.requisitionTitle ?? ''}`,
  statusLabel: candidateStatusLabel(application.status),
  sourceLabel: application.source ?? '—',
}))

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const [items, requisitionPage] = await Promise.all([
      listApplications(props.candidateId),
      listRequisitions({}, 1, 100),
    ])
    applications.value = items
    requisitions.value = requisitionPage.items
  } catch (failure) {
    applications.value = []
    error.value = failure instanceof ApiError && failure.message !== '' ? failure.message : '应聘申请加载失败。'
  } finally {
    loading.value = false
  }
}

async function loadOpenings(): Promise<void> {
  openings.value = []
  if (form.requisitionId === '') return
  const requisitionId = Number(form.requisitionId)
  if (!Number.isSafeInteger(requisitionId) || requisitionId <= 0) return
  try {
    openings.value = await listRequisitionOpenings(requisitionId)
  } catch {
    openings.value = []
  }
}

watch(() => form.requisitionId, () => {
  form.openingId = ''
  void loadOpenings()
})

async function submit(): Promise<void> {
  formError.value = ''
  const requisitionId = Number(form.requisitionId)
  if (!Number.isSafeInteger(requisitionId) || requisitionId <= 0) {
    formError.value = '请选择招聘需求。'
    return
  }

  saving.value = true
  try {
    const openingId = form.openingId === '' ? null : Number(form.openingId)
    await createApplication(props.candidateId, {
      requisitionId,
      openingId: openingId !== null && Number.isSafeInteger(openingId) ? openingId : null,
      source: form.source.trim() || null,
    })
    form.requisitionId = ''
    form.openingId = ''
    form.source = ''
    await load()
    emit('changed')
  } catch (failure) {
    formError.value = failure instanceof ApiError && failure.message !== '' ? failure.message : errorCopy(failure)
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <section data-testid="candidate-tab-applications">
    <h3>应聘申请</h3>
    <p v-if="loading" class="panel-muted">正在加载应聘申请。</p>
    <p v-else-if="error !== ''" class="panel-error" role="alert">{{ error }}</p>
    <p v-else-if="applications.length === 0" class="panel-muted">该候选人还没有应聘申请；每个候选人每个需求只能有一条申请。</p>
    <DataTable
      v-else
      :columns="columns"
      :rows="applicationRows() as unknown as Array<Record<string, unknown>>"
      :total="applications.length"
      :page="1"
      :page-size="Math.max(1, applications.length)"
      row-key="id"
      :row-test-id="(row) => `application-row-${String(row.id)}`"
      data-testid="application-table"
      empty-title="该候选人还没有应聘申请"
    />

    <BusinessForm
      v-if="canManage"
      :model="form as unknown as Record<string, unknown>"
      :columns="1"
      :loading="saving"
      :submit-error="formError"
      class="panel-form"
      data-testid="application-form"
      @submit="submit"
    >
      <h4>新增应聘申请</h4>
      <BusinessField label="招聘需求" prop="requisitionId">
        <el-select v-model="form.requisitionId" data-testid="application-requisition">
          <el-option value="" label="请选择已批准需求" />
          <el-option
            v-for="requisition in requisitions"
            :key="requisition.id"
            :value="String(requisition.id)"
            :label="`${requisition.requisitionNo} · ${requisition.title}（${requisition.statusLabel}）`"
            :disabled="requisition.status !== 'APPROVED'"
          />
        </el-select>
      </BusinessField>
      <BusinessField label="岗位开放（可选）" prop="openingId">
        <el-select v-model="form.openingId" data-testid="application-opening" clearable placeholder="请选择该需求的岗位渠道">
          <el-option
            v-for="opening in openings"
            :key="opening.id"
            :value="String(opening.id)"
            :label="`${opening.channel} · ${opening.status}`"
          />
        </el-select>
      </BusinessField>
      <BusinessField label="来源（可选）" prop="source">
        <el-input v-model="form.source" data-testid="application-source" maxlength="32" />
      </BusinessField>
      <el-button type="primary" native-type="submit" :loading="saving" data-testid="application-submit" @click.prevent="submit">
        {{ saving ? '提交中…' : '新增申请' }}
      </el-button>
    </BusinessForm>
  </section>
</template>

<style scoped>
.panel-muted { color: #64748b; font-size: 12px; }
.panel-error { color: #b91c1c; font-size: 12px; }
.panel-form { display: flex; flex-direction: column; gap: 10px; max-width: 560px; margin-top: 16px; }
.panel-form h4 { margin: 0; font-size: 13px; }
.panel-form label { display: flex; flex-direction: column; gap: 4px; color: #475569; font-size: 12px; }
</style>
