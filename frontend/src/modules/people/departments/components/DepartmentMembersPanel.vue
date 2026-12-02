<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import ActionGate from '@/components/ActionGate.vue'
import { ApiError } from '@/api/errors'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import EmployeePicker from '@/shared/ui/pickers/EmployeePicker.vue'
import { todayBusinessDate } from '@/utils/format'
import {
  addDepartmentMember,
  assignmentTypeLabel,
  errorMessage,
  removeDepartmentMember,
  type DepartmentMember,
  type MemberPage,
} from '../api'

const props = defineProps<{
  departmentId: number | null
  members: MemberPage | null
  loading: boolean
  error: string
  partialReason: string
  canManage: boolean
}>()

const emit = defineEmits<{
  refresh: []
}>()

defineOptions({ name: 'DepartmentMembersPanel' })

type AddDraft = {
  employmentId: number | null
  effectiveFrom: string
  reason: string
}

const draft = reactive<AddDraft>({ employmentId: null, effectiveFrom: '', reason: '' })
const pickerDate = todayBusinessDate()
const adding = ref(false)
/** The add-member form is a dialog, not a permanent page footer. */
const addOpen = ref(false)
const addError = ref<ApiError | null>(null)
const localError = ref('')

const pendingRemoval = ref<DepartmentMember | null>(null)
const removalDate = ref('')
const removalReason = ref('')
const removalError = ref('')
const removing = ref(false)

const fieldErrors = computed<Record<string, string[]>>(() => addError.value?.fieldErrors ?? {})
const addFormModel = computed<Record<string, unknown>>(() => ({ ...draft }))
const removalFormModel = computed<Record<string, unknown>>(() => ({
  effective_from: removalDate.value,
  reason: removalReason.value,
}))

const countLabel = computed(() => {
  if (props.loading || props.error !== '') return '—'
  return `${props.members?.total ?? 0} 人`
})

function firstFieldError(field: string): string {
  return fieldErrors.value[field]?.[0] ?? ''
}

watch(
  () => props.departmentId,
  () => {
    draft.employmentId = null
    draft.effectiveFrom = ''
    draft.reason = ''
    addError.value = null
    localError.value = ''
    pendingRemoval.value = null
    removalDate.value = ''
    removalReason.value = ''
    removalError.value = ''
  },
)

function validateAdd(): string {
  if (draft.employmentId === null) {
    return '请选择员工。'
  }
  if (draft.effectiveFrom === '') {
    return '请填写生效日期。'
  }
  if (draft.reason.trim().length < 3) {
    return '请填写至少 3 个字的调整原因。'
  }
  return ''
}

async function submitAdd(): Promise<void> {
  localError.value = ''
  addError.value = null
  if (props.departmentId === null) {
    localError.value = '请先选择部门。'
    return
  }
  const validation = validateAdd()
  if (validation !== '') {
    localError.value = validation
    return
  }

  adding.value = true
  try {
    await addDepartmentMember(props.departmentId, {
      employment_id: draft.employmentId as number,
      effective_from: draft.effectiveFrom,
      reason: draft.reason.trim(),
    })
    ElMessage.success('部门成员已调入；历史任职保留。')
    draft.employmentId = null
    draft.effectiveFrom = ''
    draft.reason = ''
    addOpen.value = false
    emit('refresh')
  } catch (error) {
    addError.value = error instanceof ApiError ? error : null
    if (addError.value === null) localError.value = errorMessage(error)
  } finally {
    adding.value = false
  }
}

function askRemove(member: DepartmentMember): void {
  removalDate.value = ''
  removalReason.value = ''
  removalError.value = ''
  pendingRemoval.value = member
}

function closeRemoval(): void {
  pendingRemoval.value = null
  removalDate.value = ''
  removalReason.value = ''
  removalError.value = ''
}

async function confirmRemoval(): Promise<void> {
  if (props.departmentId === null || pendingRemoval.value === null) return
  removalError.value = ''
  if (removalDate.value === '') {
    removalError.value = '请填写移除生效日期。'
    return
  }
  if (removalReason.value.trim().length < 3) {
    removalError.value = '请填写至少 3 个字的移除原因。'
    return
  }

  removing.value = true
  try {
    await removeDepartmentMember(props.departmentId, pendingRemoval.value.employment_id, {
      effective_from: removalDate.value,
      reason: removalReason.value.trim(),
    })
    ElMessage.success('部门成员已按生效日期移除；历史任职保留。')
    closeRemoval()
    emit('refresh')
  } catch (error) {
    removalError.value = errorMessage(error)
  } finally {
    removing.value = false
  }
}

function memberLabel(member: DepartmentMember | null): string {
  return member === null ? '' : `员工关系 #${member.employment_id}（任职 #${member.assignment_id}）`
}
</script>

<template>
  <section class="panel" data-testid="department-members">
    <header class="panel__header">
      <div>
        <h2 class="panel__title">部门成员</h2>
        <p class="panel__subtitle">
          成员来自实时任职投影；调整通过主任职迁移完成，历史任职不会被覆盖。
        </p>
      </div>
      <span class="department-members__count">共 {{ countLabel }}</span>
    </header>

    <div class="panel__body">
      <p v-if="loading" class="department-members__state" data-testid="members-loading">正在加载部门成员…</p>
      <p v-else-if="error !== ''" class="department-members__state department-members__state--error" data-testid="members-error">
        {{ error }}
        <el-button link type="primary" @click="emit('refresh')">重试</el-button>
      </p>
      <template v-else>
        <p v-if="partialReason !== ''" class="department-members__partial" data-testid="members-partial">
          部分数据：{{ partialReason }}
        </p>

        <div v-if="(members?.items.length ?? 0) === 0" class="department-members__empty" data-testid="members-empty">
          当前部门暂无生效成员。可通过下方调入员工建立主任职。
        </div>

        <el-table
          v-else
          :data="members?.items ?? []"
          row-key="assignment_id"
          class="department-members__table"
          size="small"
          border
        >
          <el-table-column label="员工关系" min-width="150">
            <template #default="{ row: member }">
              <router-link :to="`/hr/employees/${member.employment_id}`" class="department-link">
                员工关系 #{{ member.employment_id }}
              </router-link>
            </template>
          </el-table-column>
          <el-table-column label="任职类型" min-width="110">
            <template #default="{ row: member }">
              {{ assignmentTypeLabel(member.assignment_type) }}
              <span v-if="member.is_primary">（主）</span>
            </template>
          </el-table-column>
          <el-table-column prop="valid_from" label="生效日期" min-width="110" />
          <el-table-column label="失效日期" min-width="110">
            <template #default="{ row: member }">
              {{ member.valid_to === '9999-12-31' ? '长期' : member.valid_to }}
            </template>
          </el-table-column>
          <el-table-column label="操作" width="90">
            <template #default="{ row: member }">
              <el-button
                v-if="canManage"
                link
                type="danger"
                :data-testid="`member-remove-${member.assignment_id}`"
                @click="askRemove(member)"
              >
                移除
              </el-button>
              <span v-else class="department-members__readonly">只读</span>
            </template>
          </el-table-column>
        </el-table>
      </template>
    </div>

    <div v-if="canManage" class="department-members__entry">
      <ActionGate page-code="hr-departments" action-key="addDepartmentMember">
        <el-button type="primary" data-testid="member-add-open" @click="addOpen = true">调入成员</el-button>
      </ActionGate>
    </div>

    <FormDialog v-model="addOpen" title="调入成员" size="sm" :confirm-loading="adding">
      <BusinessForm
        class="department-member-form"
        :model="addFormModel"
        :columns="1"
        @submit="submitAdd"
      >
        <BusinessField label="员工" prop="employment_id" :error="firstFieldError('employment_id')" data-testid="member-field-error-employment">
          <EmployeePicker
            v-model="draft.employmentId"
            :as-of="pickerDate"
            data-testid="member-employment-picker"
            label="选择调入员工"
          />
        </BusinessField>
        <BusinessField label="成员生效日期" prop="effective_from" :error="firstFieldError('effective_from')" data-testid="member-field-error-date">
          <BusinessDatePicker v-model="draft.effectiveFrom" data-testid="member-effective-date" aria-label="成员生效日期" />
        </BusinessField>
        <BusinessField label="调整原因" prop="reason" :error="firstFieldError('reason')" data-testid="member-field-error-reason">
          <el-input v-model="draft.reason" maxlength="255" data-testid="member-reason" autocomplete="off" />
        </BusinessField>
      </BusinessForm>
      <template #footer="{ cancel, loading: confirmLoading }">
        <el-button :disabled="confirmLoading" @click="cancel">取消</el-button>
        <ActionGate page-code="hr-departments" action-key="addDepartmentMember">
          <el-button type="primary" :loading="confirmLoading" :disabled="confirmLoading" data-testid="member-add" @click="submitAdd">
            {{ adding ? '提交中…' : '调入成员' }}
          </el-button>
        </ActionGate>
      </template>

      <p v-if="addError" class="department-form__error" role="alert" data-testid="member-add-error">
        提交内容未通过校验：{{ addError.message }}
        <span v-if="addError.requestId">（请求编号 {{ addError.requestId }}）</span>
      </p>
      <p v-else-if="localError !== ''" class="department-form__error" role="alert" data-testid="member-add-error">
        {{ localError }}
      </p>
    </FormDialog>

    <FormDialog
      :model-value="pendingRemoval !== null"
      title="确认移除部门成员"
      size="sm"
      :confirm-loading="removing"
      data-testid="member-remove-dialog"
      @update:model-value="(open: boolean) => { if (!open) closeRemoval() }"
      @confirm="confirmRemoval"
    >
      <div class="department-confirm">
        <p>
          将从当前部门移除 <strong>{{ memberLabel(pendingRemoval) }}</strong>。
          历史任职记录会按生效日期结束，不会物理删除。
        </p>
        <BusinessForm :model="removalFormModel" :columns="1" @submit="confirmRemoval">
          <BusinessField label="移除生效日期" prop="effective_from">
            <span data-testid="member-remove-effective-date">
              <el-date-picker v-model="removalDate" type="date" value-format="YYYY-MM-DD" aria-label="移除生效日期" />
            </span>
          </BusinessField>
          <BusinessField label="移除原因 *" prop="reason">
            <el-input v-model="removalReason" maxlength="255" data-testid="member-remove-reason" />
          </BusinessField>
        </BusinessForm>
        <p v-if="removalError !== ''" class="department-form__error" role="alert" data-testid="member-remove-error">
          {{ removalError }}
        </p>
      </div>
      <template #footer="{ confirm, cancel, loading: confirmLoading }">
        <el-button :disabled="confirmLoading" @click="cancel">取消</el-button>
        <el-button
          type="danger"
          :disabled="removalDate === '' || loading"
          :loading="confirmLoading"
          data-testid="member-remove-confirm-final"
          @click="confirm"
        >
          确认移除
        </el-button>
      </template>
    </FormDialog>
  </section>
</template>

<style scoped>
.department-members__count {
  color: var(--color-ink-muted);
  font-size: 12px;
}
.department-members__state,
.department-members__empty {
  padding: 12px 0;
  color: var(--color-ink-muted);
  font-size: 12px;
}
.department-members__state--error {
  color: var(--color-danger);
}
.department-members__partial {
  margin: 0 0 10px;
  padding: 7px 9px;
  color: #8a5a00;
  font-size: 11px;
  background: #fff7e6;
  border-radius: var(--radius-sm);
}
.department-members__table {
  width: 100%;
  font-size: 12px;
}
.department-members__readonly {
  color: var(--color-ink-muted);
  font-size: 11px;
}
.department-members__footer {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: flex-end;
}
.department-member-form {
  flex: 1;
}
.department-member-form :deep(.business-form__grid) {
  align-items: end;
}
.department-member-form :deep(.el-form-item),
.department-confirm :deep(.el-form-item) {
  margin-bottom: 0;
}
.department-field__control {
  display: flex;
  width: 100%;
}
.department-field__control :deep(.el-date-editor) {
  width: 100%;
}
.department-form__error {
  flex-basis: 100%;
  padding: 8px 10px;
  color: var(--color-danger);
  font-size: 12px;
  background: var(--color-danger-soft);
  border-radius: var(--radius-sm);
}
.department-link {
  color: var(--color-brand);
  font-size: 12px;
}

.department-confirm {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 12px;
}
</style>
