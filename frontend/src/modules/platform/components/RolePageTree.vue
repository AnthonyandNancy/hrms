<script setup lang="ts">
import { computed, ref } from 'vue'

export type RolePageOption = {
  page_code: string
  path: string
  menu_group?: string | null
  menu_label?: string | null
  order?: number | null
  required_capability?: string
  required_read_code?: string
  detail_of?: string | null
  shared_capability?: boolean
}

export type RolePageGroup = {
  key: string
  label: string
  pages: RolePageOption[]
  selectedCount: number
  state: 'checked' | 'partial' | 'unchecked'
}

const props = defineProps<{ pages: RolePageOption[]; modelValue: string[]; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()
const query = ref('')
const pageTree = computed(() => {
  const groups = new Map<string, RolePageOption[]>()
  const visible = props.pages.filter((page) => `${page.menu_label ?? ''} ${page.page_code} ${page.path} ${page.menu_group ?? ''}`.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase()))
  for (const page of visible) {
    const key = page.menu_group?.trim() || '其他页面'
    const bucket = groups.get(key) ?? []
    bucket.push(page)
    groups.set(key, bucket)
  }
  return [...groups].map(([label, children]) => ({
    id: `group:${label}`, label, selectable: false,
    children: children.sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || a.page_code.localeCompare(b.page_code)).map((page) => ({
      id: page.page_code,
      label: `${page.menu_label ?? page.page_code} · ${page.page_code}`,
      page,
      selectable: true,
      children: [],
    })),
  }))
})
const keys = computed(() => props.pages.map((page) => page.page_code))
const pageNames = computed(() => new Map(props.pages.map((page) => [page.page_code, page.menu_label || page.page_code])))
function change(node: { id?: string; children?: Array<{ id: string; page?: RolePageOption }> }, state: { checkedKeys: Array<string | number> }) {
  if (props.disabled) return
  const checkedKeys = state.checkedKeys.filter((key): key is string => typeof key === 'string' && keys.value.includes(key))
  const group = node.id?.startsWith('group:') ? pageTree.value.find((entry) => entry.id === node.id) : undefined
  const next = new Set(checkedKeys)
  if (group) {
    for (const child of group.children) {
      if (state.checkedKeys.includes(group.id)) next.add(child.id)
      else next.delete(child.id)
    }
  }
  emit('update:modelValue', [...next].sort())
}
</script>

<template>
  <section class="role-page-tree" data-testid="role-page-tree">
    <p class="inline-note" data-testid="page-action-separation-note">页面授权只决定能否进入页面；目录和父级仅用于组织及批量选择，不会授予业务动作或隐含子页面权限。</p>
    <el-input v-model="query" clearable placeholder="搜索页面名称、编号或路径" aria-label="搜索页面" data-testid="page-tree-search" />
    <p v-if="props.pages.length === 0" class="empty-inline">没有可授权页面或无法读取页面目录。</p>
    <el-tree
      v-else
      :data="pageTree"
      node-key="id"
      show-checkbox
      check-strictly
      :default-expanded-keys="[]"
      :default-checked-keys="props.modelValue"
      :checked-keys="props.modelValue"
      :props="{ label: 'label', children: 'children', disabled: (node: { selectable: boolean }) => !node.selectable }"
      :check-on-click-node="false"
      :expand-on-click-node="true"
      :disabled="props.disabled"
      class="role-page-tree__tree"
      data-testid="role-page-tree-control"
      @check="(node: { id?: string; children?: Array<{ id: string; page?: RolePageOption }> }, state: { checkedKeys: Array<string | number> }) => change(node, state)"
    >
      <template #default="{ data }">
        <span v-if="data.page" class="role-page-tree__node">
          <span>{{ data.page.menu_label ?? data.page.page_code }}</span>
          <code>{{ data.page.page_code }}</code>
          <span class="muted small">{{ data.page.path }}</span>
          <el-tag v-if="data.page.detail_of" size="small" effect="plain">依赖 {{ pageNames.get(data.page.detail_of) ?? data.page.detail_of }}</el-tag>
          <el-tag v-if="data.page.shared_capability" size="small" type="info" effect="plain">共享查看能力</el-tag>
          <span v-if="data.page.required_capability && data.page.required_capability !== 'public'" class="muted small">查看：{{ data.page.required_capability }}</span>
        </span>
        <span v-else class="role-page-tree__group">{{ data.label }} <span class="muted small">（仅目录）</span></span>
      </template>
    </el-tree>
  </section>
</template>

<style scoped>
.role-page-tree { display: grid; gap: 12px; min-width: 0; }
.role-page-tree__tree { min-width: 0; }
.role-page-tree__node { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
.role-page-tree__node code { overflow-wrap: anywhere; }
.role-page-tree__group { font-weight: 600; }
.inline-note { margin: 0; padding: 8px 12px; border-left: 3px solid var(--el-color-info); background: var(--el-color-info-light-9); }
</style>
