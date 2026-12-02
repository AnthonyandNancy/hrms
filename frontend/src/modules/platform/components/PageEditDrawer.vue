<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import type { PlatformRow } from '../platformRead'

export type PageEditMode = 'create-directory' | 'create-page' | 'edit'

export type RegisteredPageResource = {
  page_code: string
  route_key: string
  path: string
  component_key: string
  type: string
  required_read_code: string
  publication_state: string
}

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    mode: PageEditMode
    page: PlatformRow | null
    resources: RegisteredPageResource[]
    directories: PlatformRow[]
    catalogVersion: number
    saving?: boolean
    fieldErrors?: Record<string, string> | null
  }>(),
  {
    saving: false,
    fieldErrors: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  save: [payload: Record<string, unknown>]
}>()

const form = reactive({
  resource: '',
  name: '',
  parentId: null as number | null,
  sortOrder: 0,
  icon: '',
  description: '',
  menuVisible: true,
})

const selectedResource = computed(() => props.resources.find((entry) => entry.page_code === form.resource) ?? null)
const isCreate = computed(() => props.mode !== 'edit')
const isDirectory = computed(() => props.mode === 'create-directory')
const title = computed(() => {
  if (props.mode === 'create-directory') return '新增目录'
  if (props.mode === 'create-page') return '新增页面'
  return '编辑页面'
})
const dirty = computed(() => {
  const initial = initialSnapshot()
  return initial.name !== form.name
    || initial.parentId !== form.parentId
    || initial.sortOrder !== form.sortOrder
    || initial.icon !== form.icon
    || initial.description !== form.description
    || initial.menuVisible !== form.menuVisible
    || initial.resource !== form.resource
})

function text(row: PlatformRow | null, key: string, fallback = ''): string {
  const value = row?.[key]
  return typeof value === 'string' ? value : fallback
}

function initialSnapshot() {
  if (props.mode === 'create-directory') {
    return { resource: '', name: '', parentId: null, sortOrder: 0, icon: '', description: '', menuVisible: true }
  }
  if (props.mode === 'create-page') {
    return { resource: '', name: '', parentId: null, sortOrder: 0, icon: '', description: '', menuVisible: true }
  }
  return {
    resource: text(props.page, 'page_code'),
    name: text(props.page, 'name_zh'),
    parentId: typeof props.page?.parent_id === 'number' ? props.page.parent_id : null,
    sortOrder: typeof props.page?.sort_order === 'number' ? props.page.sort_order : 0,
    icon: text(props.page, 'icon_key'),
    description: text(props.page, 'description'),
    menuVisible: props.page?.menu_visible !== false,
  }
}

function reset(): void {
  const snapshot = initialSnapshot()
  form.resource = snapshot.resource
  form.name = snapshot.name
  form.parentId = snapshot.parentId
  form.sortOrder = snapshot.sortOrder
  form.icon = snapshot.icon
  form.description = snapshot.description
  form.menuVisible = snapshot.menuVisible
}

watch(
  () => [props.modelValue, props.mode, props.page?.page_code, props.page?.version] as const,
  ([open]) => {
    if (open) reset()
  },
  { immediate: true },
)

watch(
  () => form.resource,
  () => {
    const resource = selectedResource.value
    if (resource === null || props.mode !== 'create-page') return
    const label = resource.page_code
    if (form.name.trim() === '') form.name = label
    if (form.icon.trim() === '') form.icon = 'Document'
  },
)

function close(): void {
  if (props.saving) return
  emit('update:modelValue', false)
}

function submit(): void {
  if (props.saving) return
  if (props.mode === 'edit') {
    emit('save', {
      expected_version: Number(props.page?.version ?? 0),
      catalog_version: props.catalogVersion,
      name_zh: form.name.trim(),
      menu_visible: form.menuVisible,
      parent_id: form.parentId,
      sort_order: form.sortOrder,
      icon_key: form.icon.trim() === '' ? null : form.icon.trim(),
      description: form.description.trim() === '' ? null : form.description.trim(),
    })
    return
  }

  if (props.mode === 'create-directory') {
    emit('save', {
      type: 'DIRECTORY',
      name_zh: form.name.trim(),
      parent_id: form.parentId,
      sort_order: form.sortOrder,
      icon_key: form.icon.trim() === '' ? null : form.icon.trim(),
      menu_visible: form.menuVisible,
      catalog_version: props.catalogVersion,
    })
    return
  }

  const resource = selectedResource.value
  if (resource === null) return
  emit('save', {
    type: 'PAGE',
    page_code: resource.page_code,
    route_key: resource.route_key,
    component_key: resource.component_key,
    required_read_code: resource.required_read_code,
    name_zh: form.name.trim(),
    parent_id: form.parentId,
    sort_order: form.sortOrder,
    icon_key: form.icon.trim() === '' ? null : form.icon.trim(),
    menu_visible: form.menuVisible,
    description: form.description.trim() === '' ? null : form.description.trim(),
    catalog_version: props.catalogVersion,
  })
}
</script>

<template>
  <FormDrawer
    :model-value="props.modelValue"
    :title="title"
    size="lg"
    :dirty="dirty"
    :confirm-loading="props.saving"
    :field-errors="props.fieldErrors"
    confirm-text="保存"
    data-testid="page-edit-drawer"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <BusinessForm :model="form" :columns="1" :disabled="props.saving">
      <BusinessField v-if="isCreate && !isDirectory" label="注册页面资源" prop="resource">
        <el-select
          v-model="form.resource"
          filterable
          placeholder="从已编译、已注册的页面资源中选择"
          data-testid="page-edit-resource"
          style="width: 100%"
        >
          <el-option
            v-for="resource in props.resources"
            :key="resource.page_code"
            :label="`${resource.page_code} · ${resource.path}`"
            :value="resource.page_code"
          />
        </el-select>
      </BusinessField>

      <BusinessField v-if="selectedResource !== null" label="页面身份" prop="identity">
        <div class="page-edit__identity">
          <p><span class="muted">访问路径</span> <span class="mono" data-testid="page-edit-path">{{ selectedResource.path }}</span></p>
          <p><span class="muted">组件</span> <span class="mono" data-testid="page-edit-component">{{ selectedResource.component_key }}</span></p>
          <p><span class="muted">读取能力</span> <span class="mono" data-testid="page-edit-read-code">{{ selectedResource.required_read_code }}</span></p>
          <p class="muted">页面身份来自编译注册表，发布前不可手工修改。</p>
        </div>
      </BusinessField>

      <BusinessField label="页面名称" prop="name">
        <el-input
          v-model="form.name"
          maxlength="160"
          show-word-limit
          placeholder="中文名称"
          data-testid="page-edit-name"
        />
      </BusinessField>

      <BusinessField label="所属目录" prop="parentId">
        <el-select
          v-model="form.parentId"
          clearable
          filterable
          placeholder="根目录"
          data-testid="page-edit-parent"
          style="width: 100%"
        >
          <el-option
            v-for="directory in props.directories"
            :key="String(directory.id)"
            :label="String(directory.name_zh ?? directory.label ?? directory.page_code)"
            :value="Number(directory.id)"
          />
        </el-select>
      </BusinessField>

      <BusinessField label="排序" prop="sortOrder">
        <el-input-number
          v-model="form.sortOrder"
          :min="0"
          :max="100000"
          controls-position="right"
          data-testid="page-edit-sort"
        />
      </BusinessField>

      <BusinessField label="图标" prop="icon">
        <el-input
          v-model="form.icon"
          maxlength="64"
          placeholder="Element Plus 图标名"
          data-testid="page-edit-icon"
        />
      </BusinessField>

      <BusinessField label="菜单显示" prop="menuVisible">
        <el-switch v-model="form.menuVisible" data-testid="page-edit-menu-visible" />
        <p class="muted small">隐藏菜单不影响合法深链；页面停用才会阻止访问。</p>
      </BusinessField>

      <BusinessField label="说明" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          maxlength="2000"
          show-word-limit
          data-testid="page-edit-description"
        />
      </BusinessField>
    </BusinessForm>

    <template #footer>
      <el-button :disabled="props.saving" @click="close">取消</el-button>
      <el-button
        type="primary"
        :loading="props.saving"
        :disabled="props.saving || form.name.trim() === '' || (props.mode === 'create-page' && form.resource === '')"
        data-testid="page-edit-save"
        @click="submit"
      >
        保存
      </el-button>
    </template>
  </FormDrawer>
</template>

<style scoped>
.page-edit__identity {
  display: grid;
  gap: var(--v25-space-1);
  padding: var(--v25-space-3);
  background: var(--v25-layout);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.page-edit__identity p {
  margin: 0;
  overflow-wrap: anywhere;
}
</style>
