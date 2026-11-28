<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { ApiError, errorCopy } from '@/api/errors'
import FormDialog from '@/shared/ui/FormDialog.vue'
import {
  listPositionGrades,
  upsertPositionGrade,
  type PositionGrade,
  type PositionGradeInput,
} from '../api'

const props = defineProps<{
  asOf: string
  canManage: boolean
}>()

defineOptions({ name: 'PositionGradesPanel' })

type GradeDraft = {
  code: string
  name: string
  level: string
  active: boolean
}

const grades = ref<PositionGrade[]>([])
const loading = ref(false)
const loadError = ref<unknown>(null)
const saving = ref(false)
const saveError = ref<ApiError | null>(null)
const localError = ref('')
const editorOpen = ref(false)
const editorMode = ref<'create' | 'edit'>('create')

const draft = reactive<GradeDraft>({
  code: '',
  name: '',
  level: '',
  active: true,
})

let requestSequence = 0

const loadErrorMessage = computed(() =>
  loadError.value === null ? '职级目录暂时无法加载，请稍后重试。' : errorCopy(loadError.value),
)

const fieldErrors = computed<Record<string, string[]>>(() => saveError.value?.fieldErrors ?? {})

function firstFieldError(field: string): string {
  const messages = fieldErrors.value[field]
  return Array.isArray(messages) && messages.length > 0 ? messages[0] ?? '' : ''
}

function resetDraft(): void {
  draft.code = ''
  draft.name = ''
  draft.level = ''
  draft.active = true
  saveError.value = null
  localError.value = ''
}

async function load(): Promise<void> {
  if (!props.canManage) {
    grades.value = []
    loadError.value = null
    return
  }

  const sequence = ++requestSequence
  loading.value = true
  loadError.value = null

  try {
    const next = await listPositionGrades(props.asOf, { pageSize: 100 })
    if (sequence !== requestSequence) return
    grades.value = next
  } catch (error) {
    if (sequence !== requestSequence) return
    grades.value = []
    loadError.value = error
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

function openCreate(): void {
  if (!props.canManage) return
  editorMode.value = 'create'
  resetDraft()
  editorOpen.value = true
}

function openEdit(grade: PositionGrade): void {
  if (!props.canManage) return
  editorMode.value = 'edit'
  saveError.value = null
  localError.value = ''
  draft.code = grade.code
  draft.name = grade.name
  draft.level = String(grade.level)
  draft.active = grade.active
  editorOpen.value = true
}

function validate(): boolean {
  const level = Number(draft.level)
  if (draft.code.trim() === '' || draft.name.trim() === '') {
    localError.value = '请填写职级代码与名称。'
    return false
  }
  if (!/^\d+$/.test(draft.level.trim()) || !Number.isSafeInteger(level) || level > 9999) {
    localError.value = '职级序号必须是 0 到 9999 的整数。'
    return false
  }
  return true
}

async function save(): Promise<void> {
  localError.value = ''
  saveError.value = null

  if (!props.canManage || !validate()) return

  const payload: PositionGradeInput = {
    code: draft.code.trim(),
    name: draft.name.trim(),
    level: Number(draft.level),
    active: draft.active,
  }

  saving.value = true
  try {
    await upsertPositionGrade(payload)
    ElMessage.success(editorMode.value === 'create' ? '职级已创建。' : '职级已更新。')
    editorOpen.value = false
    await load()
  } catch (error) {
    saveError.value = error instanceof ApiError ? error : null
    if (saveError.value === null) {
      localError.value = error instanceof Error ? error.message : '职级保存失败。'
    }
  } finally {
    saving.value = false
  }
}

watch(
  () => [props.asOf, props.canManage] as const,
  () => {
    void load()
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  requestSequence += 1
})
</script>

<template>
  <section class="grades-panel" data-testid="position-grades-panel">
    <p v-if="!canManage" class="grades-panel__state" data-testid="position-grades-gap">
      当前账号缺少 org.position.grade.manage 能力，无法查看或维护职级目录。
    </p>

    <template v-else>
      <header class="grades-panel__header">
        <div>
          <h3 class="grades-panel__title">职级 / 职等</h3>
          <p class="grades-panel__subtitle">
            职级由公司统一维护；岗位引用职级代码。停用职级不会改写既有岗位。
          </p>
        </div>
        <div class="grades-panel__actions">
          <el-button
            data-testid="position-grades-refresh"
            :disabled="loading"
            @click="load"
          >
            刷新
          </el-button>
          <el-button
            type="primary"
            data-testid="position-grade-create"
            @click="openCreate"
          >
            新增职级
          </el-button>
        </div>
      </header>

      <p v-if="loading" class="grades-panel__state" data-testid="position-grades-loading">
        正在加载职级目录…
      </p>
      <p
        v-else-if="loadError !== null"
        class="grades-panel__state grades-panel__state--error"
        data-testid="position-grades-error"
      >
        {{ loadErrorMessage }}
        <el-button link type="primary" @click="load">重试</el-button>
      </p>
      <p
        v-else-if="grades.length === 0"
        class="grades-panel__state"
        data-testid="position-grades-empty"
      >
        尚未维护职级目录。新增职级后，岗位表单即可选择。
      </p>

      <el-table
        v-else
        :data="grades"
        row-key="id"
        data-testid="position-grades-table"
        border
        size="small"
      >
        <el-table-column label="职级代码" min-width="110">
          <template #default="{ row: grade }">
            <span class="mono" :data-testid="`position-grade-row-${grade.code}`">{{ grade.code }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="name" label="名称" min-width="130" />
        <el-table-column prop="level" label="序号" width="90" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <span :class="row.active ? 'grades-panel__active' : 'grades-panel__inactive'">
              {{ row.active ? '启用' : '停用' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="90">
          <template #default="{ row: grade }">
            <el-button
              link
              type="primary"
              :data-testid="`position-grade-edit-${grade.code}`"
              @click="openEdit(grade)"
            >
              编辑
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <FormDialog
        :model-value="editorOpen"
        :title="editorMode === 'create' ? '新增职级' : '编辑职级'"
        size="sm"
        :confirm-loading="saving"
        data-testid="position-grade-editor"
        @update:model-value="(open: boolean) => { if (!open) editorOpen = false }"
        @confirm="save"
      >
        <div class="grades-panel__editor">
          <label class="grades-panel__field">
            <span>职级代码 *</span>
            <el-input
              v-model="draft.code"
              data-testid="position-grade-code"
              maxlength="32"
              :disabled="editorMode === 'edit'"
              autocomplete="off"
            />
            <small v-if="firstFieldError('code') !== ''" class="grades-panel__error">
              {{ firstFieldError('code') }}
            </small>
          </label>
          <label class="grades-panel__field">
            <span>名称 *</span>
            <el-input v-model="draft.name" data-testid="position-grade-name" maxlength="120" autocomplete="off" />
            <small v-if="firstFieldError('name') !== ''" class="grades-panel__error">
              {{ firstFieldError('name') }}
            </small>
          </label>
          <label class="grades-panel__field">
            <span>序号 *</span>
            <el-input v-model="draft.level" data-testid="position-grade-level" inputmode="numeric" autocomplete="off" />
            <small v-if="firstFieldError('level') !== ''" class="grades-panel__error">
              {{ firstFieldError('level') }}
            </small>
          </label>
          <label class="grades-panel__field grades-panel__field--inline">
            <el-switch v-model="draft.active" data-testid="position-grade-active" />
            <span>启用</span>
          </label>

          <p v-if="localError !== ''" class="grades-panel__state grades-panel__state--error" role="alert">
            {{ localError }}
          </p>
          <p v-if="saveError !== null" class="grades-panel__state grades-panel__state--error" role="alert">
            提交内容未通过校验：{{ saveError.message }}
          </p>
        </div>
        <template #footer="{ confirm, cancel, loading: confirmLoading }">
          <el-button :disabled="confirmLoading" @click="cancel">取消</el-button>
          <el-button
            type="primary"
            data-testid="position-grade-save"
            :loading="confirmLoading"
            :disabled="confirmLoading"
            @click="confirm"
          >
            {{ confirmLoading ? '保存中…' : '保存' }}
          </el-button>
        </template>
      </FormDialog>
    </template>
  </section>
</template>

<style scoped>
.grades-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  background: #fff;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.grades-panel__header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.grades-panel__title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.grades-panel__subtitle {
  margin: 3px 0 0;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.grades-panel__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.grades-panel__state {
  margin: 0;
  padding: 10px 12px;
  color: var(--color-ink-muted);
  font-size: 12px;
  background: var(--color-canvas);
  border-radius: var(--radius-sm);
}

.grades-panel__state--error {
  color: var(--color-danger);
  background: var(--color-danger-soft);
}

.grades-panel__active {
  color: var(--color-success);
}

.grades-panel__inactive {
  color: var(--color-ink-muted);
}

.grades-panel__editor {
  display: grid;
  gap: 10px;
  padding: 12px;
  background: var(--color-canvas);
  border-radius: var(--radius-sm);
}

.grades-panel__editor h4 {
  margin: 0;
  font-size: 12px;
}

.grades-panel__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--color-ink-muted);
  font-size: 11px;
}

.grades-panel__field--inline {
  flex-direction: row;
  gap: 6px;
  align-items: center;
}

.grades-panel__error {
  color: var(--color-danger);
  font-size: 11px;
}
</style>
