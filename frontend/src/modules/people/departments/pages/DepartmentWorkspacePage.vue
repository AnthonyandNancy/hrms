<script setup lang="ts">
import UiPermissionGate from '@/components/UiPermissionGate.vue'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useRoute, useRouter } from 'vue-router'
import { ApiError } from '@/api/errors'
import { useSessionStore } from '@/stores/session'
import {
  businessDateToday,
  buildDepartmentTree,
  canUseAsParent,
  createDepartment,
  departmentStatusLabel,
  errorMessage,
  fetchDepartmentMembers,
  fetchDepartmentPage,
  fetchDepartmentStaffing,
  fetchOrgTree,
  flattenDepartments,
  isForbidden,
  moveDepartment,
  previewDepartmentMove,
  publishDepartmentHeadcount,
  updateDepartment,
  type Department,
  type DepartmentCreateInput,
  type DepartmentMember,
  type DepartmentMoveImpact,
  type DepartmentNode,
  type DepartmentStaffing,
  type MemberPage,
  type OrgTreeNode,
} from '../api'
import DataTable, { type DataTableColumn } from '@/components/DataTable.vue'
import BusinessForm from '@/shared/ui/BusinessForm.vue'
import BusinessField from '@/shared/ui/BusinessField.vue'
import FormDialog from '@/shared/ui/FormDialog.vue'
import SearchField from '@/shared/ui/SearchField.vue'
import SearchPanel from '@/shared/ui/SearchPanel.vue'
import BusinessDatePicker from '@/shared/ui/BusinessDatePicker.vue'
import DepartmentTree from '../components/DepartmentTree.vue'
import DepartmentFormDrawer from '../components/DepartmentFormDrawer.vue'
import DepartmentMembersPanel from '../components/DepartmentMembersPanel.vue'
import { DISPLAY_CODES, translate } from '@/shared/display/dictionary'
import { nextIdempotencyKey } from '@/modules/people/peopleRead'

defineOptions({ name: 'DepartmentWorkspacePage' })

type DepartmentTab = 'overview' | 'list' | 'members' | 'staffing'

const DEPARTMENT_TABS: ReadonlyArray<{ value: DepartmentTab; label: string }> = [
  { value: 'overview', label: '概览' },
  { value: 'list', label: '列表' },
  { value: 'members', label: '成员' },
  { value: 'staffing', label: '编制' },
]

const DEPARTMENT_LIST_COLUMNS: DataTableColumn[] = [
  { key: 'code', label: '编码', width: '120px' },
  { key: 'name', label: '名称', minWidth: '160px' },
  { key: 'parentName', label: '上级部门', minWidth: '140px' },
  { key: 'managerLabel', label: '负责人', width: '120px' },
  { key: 'statusLabel', label: '状态', width: '100px' },
]

const departmentListRows = computed(() => sortedDepartments.value.map((row) => ({
  ...row,
  parentName: sortedDepartments.value.find((item) => item.id === row.parent_id)?.name ?? '无',
  managerLabel: row.manager_employment_id ? `#${row.manager_employment_id}` : '未设置',
  statusLabel: departmentStatusLabel(row.status),
})))

const route = useRoute()
const router = useRouter()

const session = useSessionStore()
// Page access, action execution and UI grants are independent decisions.
// A capability alone must not render a write control the operator's UI
// business grant does not include; otherwise a read-only operator sees
// controls the backend will reject.
const canManage = computed(
  () => session.can('org.unit.manage') && session.uiCan('people.department', 'update'),
)

const TYPE_LABELS: Record<string, string> = {
  COMPANY: '公司',
  DIVISION: '事业部',
  DEPARTMENT: '部门',
  TEAM: '团队',
  COST_CENTER: '成本中心',
  SHARED_SERVICE: '共享服务',
}

const ASSIGNMENT_LABELS: Record<string, string> = {
  PRIMARY: '主任职',
  SECONDMENT: '借调',
  MATRIX: '矩阵任职',
  PROJECT: '项目任职',
}

const defaultSearch = { asOf: businessDateToday(), q: '' }
/** Draft edited by the search panel; it never loads by itself. */
const searchDraft = reactive<{ asOf: string; q: string }>({ ...defaultSearch })
/** Applied business date read by every department query. */
const asOf = ref(defaultSearch.asOf)
/** Applied keyword used to filter the organisation tree. */
const appliedQuery = ref(defaultSearch.q)
const loading = ref(true)
const forbidden = ref(false)
const loadError = ref('')
const loadRequestId = ref<string | null>(null)
const partialReasons = ref<string[]>([])

const departments = ref<Department[]>([])
const treeRows = ref<OrgTreeNode[]>([])
const selectedId = ref<number | null>(null)
const activeTab = ref<DepartmentTab>('overview')

const members = ref<MemberPage | null>(null)
const membersLoading = ref(false)
const membersError = ref('')
const membersRequestId = ref<string | null>(null)

const staffing = ref<DepartmentStaffing | null>(null)
const staffingLoading = ref(false)
const staffingError = ref('')
const staffingRequestId = ref<string | null>(null)
const headcountOpen = ref(false)
const headcountLimit = ref('')
const headcountDate = ref('')
const headcountSaving = ref(false)
const headcountError = ref('')

const drawerOpen = ref(false)
const drawerMode = ref<'create' | 'edit'>('create')
const createParentId = ref<number | null>(null)
const saving = ref(false)
const saveError = ref<ApiError | null>(null)

const moveOpen = ref(false)
const moveParentId = ref('')
const moveDate = ref('')
const moveStep = ref<'choose' | 'confirm'>('choose')
const moveSaving = ref(false)
const moveError = ref('')
const movePreview = ref<DepartmentMoveImpact | null>(null)
const movePreviewing = ref(false)
const moveIdempotencyKey = ref('')
function querySearch(value: Record<string, unknown>): void {
  applySearch(value)
}

function resetSearch(value: Record<string, unknown>): void {
  applySearch(value)
}

/** Query and reset each load the workspace exactly once. */
function applySearch(value: Record<string, unknown>): void {
  asOf.value = typeof value.asOf === 'string' && value.asOf !== '' ? value.asOf : defaultSearch.asOf
  appliedQuery.value = typeof value.q === 'string' ? value.q : ''
  searchDraft.asOf = asOf.value
  searchDraft.q = appliedQuery.value
  void loadWorkspace()
}
const moveFormModel = computed<Record<string, unknown>>(() => ({
  parentId: moveParentId.value,
  effectiveDate: moveDate.value,
}))
const headcountFormModel = computed<Record<string, unknown>>(() => ({
  headcountLimit: headcountLimit.value,
  effectiveDate: headcountDate.value,
}))

const tree = computed<DepartmentNode[]>(() => buildDepartmentTree(treeRows.value, departments.value))
const sortedDepartments = computed(() => flattenDepartments(departments.value))

const selectedDepartment = computed<Department | null>(() => {
  if (selectedId.value === null) return null
  return departments.value.find((department) => department.id === selectedId.value) ?? null
})

function findNode(nodes: readonly DepartmentNode[], id: number): DepartmentNode | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const child = findNode(node.children, id)
    if (child !== null) return child
  }
  return null
}

const selectedNode = computed<DepartmentNode | null>(() => {
  if (selectedId.value === null) return null
  return findNode(tree.value, selectedId.value)
})

const selectedTypeLabel = computed(() =>
  selectedNode.value === null ? '—' : TYPE_LABELS[selectedNode.value.type] ?? '未知类型',
)

const selectedStatusLabel = computed(() =>
  selectedNode.value?.status === DISPLAY_CODES.departmentStatus.inactive
    ? translate('people', 'departmentStatus', selectedNode.value.status).label
    : selectedNode.value?.status === DISPLAY_CODES.departmentStatus.active
      ? translate('people', 'departmentStatus', selectedNode.value.status).label
      : '—',
)

const selectedParentName = computed(() => {
  const parentId = selectedNode.value?.parent_id ?? null
  if (parentId === null) return '无（根节点）'
  return sortedDepartments.value.find((candidate) => candidate.id === parentId)?.name ?? `#${parentId}`
})

const memberCount = computed(() => members.value?.total ?? 0)

const memberPreview = computed<DepartmentMember[]>(() => (members.value?.items ?? []).slice(0, 5))

const parentOptions = computed(() => {
  if (drawerMode.value === 'create') return sortedDepartments.value
  const editingId = selectedDepartment.value?.id ?? null
  return sortedDepartments.value.filter((candidate) => {
    if (editingId === null) return true
    return canUseAsParent(departments.value, candidate.id, editingId)
  })
})

const moveCandidateParents = computed(() => {
  const movingId = selectedNode.value?.id ?? null
  if (movingId === null) return []
  return sortedDepartments.value.filter(
    (candidate) => candidate.id !== movingId && canUseAsParent(departments.value, candidate.id, movingId),
  )
})

const moveTargetParent = computed<Department | null>(() => {
  if (moveParentId.value === '') return null
  const id = Number(moveParentId.value)
  return sortedDepartments.value.find((candidate) => candidate.id === id) ?? null
})

const moveDescendantRefused = computed(() => {
  if (selectedNode.value === null || moveTargetParent.value === null) return false
  return !canUseAsParent(departments.value, moveTargetParent.value.id, selectedNode.value.id)
})

function readTab(raw: unknown): DepartmentTab {
  return typeof raw === 'string' && DEPARTMENT_TABS.some((tab) => tab.value === raw)
    ? (raw as DepartmentTab)
    : 'overview'
}

function readDept(raw: unknown): number | null {
  const value = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : NaN
  return Number.isSafeInteger(value) && value > 0 ? value : null
}

function writeQuery(): void {
  const query: Record<string, string | string[]> = {}

  for (const [key, value] of Object.entries(route.query)) {
    if (value === null || value === undefined) continue
    query[key] = typeof value === 'string' ? value : value.map(String)
  }

  query.tab = activeTab.value
  if (selectedId.value === null) delete query.dept
  else query.dept = String(selectedId.value)

  if (route.query.dept === query.dept && route.query.tab === query.tab) return
  void router.replace({ query }).catch(() => undefined)
}

function changeTab(tab: DepartmentTab): void {
  activeTab.value = tab
  writeQuery()
  if (tab === 'members' && selectedId.value !== null) void loadMembers(selectedId.value)
  if (tab === 'staffing' && selectedId.value !== null) void loadStaffing(selectedId.value)
}

async function loadWorkspace(): Promise<void> {
  loading.value = true
  forbidden.value = false
  loadError.value = ''
  loadRequestId.value = null
  partialReasons.value = []

  try {
    const [departmentPage, orgTree] = await Promise.all([
      fetchDepartmentPage(asOf.value)
        .then((page) => ({ ok: true as const, page }))
        .catch((error: unknown) => ({ ok: false as const, error })),
      fetchOrgTree(asOf.value)
        .then((page) => ({ ok: true as const, page }))
        .catch((error: unknown) => ({ ok: false as const, error })),
    ])

    if (!departmentPage.ok && !orgTree.ok) throw departmentPage.error

    if (!departmentPage.ok) {
      if (isForbidden(departmentPage.error)) throw departmentPage.error
      departments.value = []
      partialReasons.value.push(
        `部门在编投影加载失败：${errorMessage(departmentPage.error)}；组织层级仍可浏览，在编人数显示为 —。`,
      )
      if (departmentPage.error instanceof ApiError) loadRequestId.value = departmentPage.error.requestId
    } else {
      departments.value = departmentPage.page.items
      if (departmentPage.page.partial) {
        partialReasons.value.push(
          departmentPage.page.partialReason ?? '部门在编投影只返回了部分结果。',
        )
      }
    }

    if (!orgTree.ok) {
      if (isForbidden(orgTree.error)) throw orgTree.error
      treeRows.value = departments.value.map(({ id, parent_id, code, name, type }) => ({
        id,
        parent_id,
        code,
        name,
        type,
      }))
      partialReasons.value.push(`组织树加载失败：${errorMessage(orgTree.error)}；仅展示部门投影。`)
    } else {
      treeRows.value = orgTree.page.items
      if (orgTree.page.partial) partialReasons.value.push('组织树只返回了部分结果。')
    }

    const available = new Set([
      ...treeRows.value.map((row) => row.id),
      ...departments.value.map((row) => row.id),
    ])
    if (selectedId.value === null || !available.has(selectedId.value)) {
      const first = sortedDepartments.value[0]
      const firstTreeRow = treeRows.value[0]
      selectedId.value = first?.id ?? firstTreeRow?.id ?? null
    }

    if (selectedId.value !== null) {
      if (activeTab.value === 'members' || activeTab.value === 'overview') await loadMembers(selectedId.value)
      if (activeTab.value === 'staffing') await loadStaffing(selectedId.value)
    } else {
      members.value = null
      staffing.value = null
    }
    writeQuery()
  } catch (error) {
    if (isForbidden(error)) forbidden.value = true
    else {
      loadError.value = errorMessage(error)
      if (error instanceof ApiError) loadRequestId.value = error.requestId
    }
    departments.value = []
    treeRows.value = []
    members.value = null
  } finally {
    loading.value = false
  }
}

async function loadMembers(id: number): Promise<void> {
  membersLoading.value = true
  membersError.value = ''
  membersRequestId.value = null
  try {
    members.value = await fetchDepartmentMembers(id, asOf.value)
  } catch (error) {
    members.value = null
    membersError.value = errorMessage(error)
    if (error instanceof ApiError) membersRequestId.value = error.requestId
  } finally {
    membersLoading.value = false
  }
}

async function loadStaffing(id: number): Promise<void> {
  staffingLoading.value = true
  staffingError.value = ''
  staffingRequestId.value = null
  try {
    staffing.value = await fetchDepartmentStaffing(id, asOf.value)
  } catch (error) {
    staffing.value = null
    staffingError.value = errorMessage(error)
    if (error instanceof ApiError) staffingRequestId.value = error.requestId
  } finally {
    staffingLoading.value = false
  }
}

async function selectDepartment(id: number): Promise<void> {
  selectedId.value = id
  closeMove()
  writeQuery()
  if (activeTab.value === 'members' || activeTab.value === 'overview') await loadMembers(id)
  if (activeTab.value === 'staffing') await loadStaffing(id)
}

function openCreate(parentId: number | null = null): void {
  drawerMode.value = 'create'
  createParentId.value = parentId
  saveError.value = null
  drawerOpen.value = true
}

function openEdit(): void {
  if (selectedDepartment.value === null) return
  drawerMode.value = 'edit'
  saveError.value = null
  drawerOpen.value = true
}

async function saveDepartment(input: DepartmentCreateInput): Promise<void> {
  saving.value = true
  saveError.value = null
  try {
    if (drawerMode.value === 'create') {
      await createDepartment(input)
      ElMessage.success('部门已创建。')
    } else {
      const current = selectedDepartment.value
      if (current === null) return
      await updateDepartment(current.id, input)
      ElMessage.success('部门信息已保存。')
    }
    drawerOpen.value = false
    await loadWorkspace()
  } catch (error) {
    saveError.value = error instanceof ApiError ? error : null
    if (saveError.value === null) ElMessage.error(errorMessage(error))
  } finally {
    saving.value = false
  }
}

function openMove(): void {
  moveParentId.value = ''
  moveDate.value = asOf.value
  moveStep.value = 'choose'
  moveError.value = ''
  movePreview.value = null
  moveIdempotencyKey.value = ''
  moveOpen.value = true
}

function closeMove(): void {
  moveOpen.value = false
}

async function enterMoveConfirmation(): Promise<void> {
  moveError.value = ''
  movePreview.value = null
  if (moveDate.value === '') {
    moveError.value = '请填写迁移生效日期。'
    return
  }
  if (moveTargetParent.value === null) {
    moveError.value = '请选择新的上级部门。'
    return
  }
  if (moveDescendantRefused.value) {
    moveError.value = `${moveTargetParent.value.name} 是当前部门或其后代，不能作为上级；已拒绝提交。`
    return
  }
  if (selectedNode.value === null) return

  movePreviewing.value = true
  try {
    const preview = await previewDepartmentMove(
      selectedNode.value.id,
      moveTargetParent.value.id,
      moveDate.value,
    )
    movePreview.value = preview
    if (preview.cycle_refused) {
      moveError.value = '影响预览检测到组织环，已拒绝进入确认。'
      return
    }
    moveIdempotencyKey.value = nextIdempotencyKey('department-move-confirm')
    moveStep.value = 'confirm'
  } catch (error) {
    moveError.value = errorMessage(error)
  } finally {
    movePreviewing.value = false
  }
}

async function confirmMove(): Promise<void> {
  if (selectedNode.value === null || moveTargetParent.value === null) return
  if (moveDescendantRefused.value) {
    moveError.value = `${moveTargetParent.value.name} 是 ${selectedNode.value.name} 的下级部门，不能作为上级；已拒绝提交。`
    return
  }

  moveSaving.value = true
  moveError.value = ''
  try {
    await moveDepartment(selectedNode.value.id, {
      parent_id: moveTargetParent.value.id,
      effective_from: moveDate.value,
      idempotencyKey: moveIdempotencyKey.value,
    })
    ElMessage.success('部门迁移已提交；历史组织路径保留。')
    moveOpen.value = false
    await loadWorkspace()
    if (selectedId.value !== null) {
      if (activeTab.value === 'members' || activeTab.value === 'overview') await loadMembers(selectedId.value)
      if (activeTab.value === 'staffing') await loadStaffing(selectedId.value)
    }
  } catch (error) {
    moveError.value =
      error instanceof ApiError && Object.keys(error.fieldErrors).length > 0
        ? Object.values(error.fieldErrors)[0]?.[0] ?? error.message
        : errorMessage(error)
  } finally {
    moveSaving.value = false
  }
}

function refreshMembers(): void {
  if (selectedId.value === null) return
  void loadMembers(selectedId.value)
}

function refreshStaffing(): void {
  if (selectedId.value === null) return
  void loadStaffing(selectedId.value)
}

function openHeadcount(): void {
  headcountLimit.value =
    staffing.value?.headcount_limit === null || staffing.value?.headcount_limit === undefined
      ? ''
      : String(staffing.value.headcount_limit)
  headcountDate.value = asOf.value
  headcountError.value = ''
  headcountOpen.value = true
}

async function submitHeadcount(): Promise<void> {
  headcountError.value = ''
  if (selectedId.value === null) return
  const limit = Number(headcountLimit.value)
  if (!Number.isSafeInteger(limit) || limit < 0) {
    headcountError.value = '编制上限必须是大于等于 0 的整数。'
    return
  }
  if (headcountDate.value === '') {
    headcountError.value = '请填写编制版本生效日期。'
    return
  }

  headcountSaving.value = true
  try {
    await publishDepartmentHeadcount(selectedId.value, {
      headcount_limit: limit,
      effective_from: headcountDate.value,
    })
    ElMessage.success('编制版本已追加。')
    headcountOpen.value = false
    await loadStaffing(selectedId.value)
    await loadWorkspace()
  } catch (error) {
    headcountError.value = errorMessage(error)
  } finally {
    headcountSaving.value = false
  }
}

onMounted(() => {
  activeTab.value = readTab(route.query.tab)
  selectedId.value = readDept(route.query.dept)
  void loadWorkspace()
})

watch(
  () => route.query,
  (query) => {
    const nextTab = readTab(query.tab)
    const nextDept = readDept(query.dept)

    if (nextTab !== activeTab.value) {
      activeTab.value = nextTab
      if (nextTab === 'members' && selectedId.value !== null) void loadMembers(selectedId.value)
      if (nextTab === 'staffing' && selectedId.value !== null) void loadStaffing(selectedId.value)
    }

    if (nextDept !== null && nextDept !== selectedId.value) {
      void selectDepartment(nextDept)
    }
  },
)
</script>

<template>
  <div class="page department-workspace-page">
    <header class="page-header">
      <div class="page-header__copy">
        <h1 class="page-header__title visually-hidden">部门工作台</h1>
        <p class="page-header__description">
          左树浏览组织层级与在编人数，右侧维护部门、负责人缺口、成员与部门迁移；全部数据来自实时接口。
        </p>
      </div>
      <div class="page-header__actions">
        <el-button :disabled="loading" data-testid="department-refresh" @click="loadWorkspace">刷新</el-button>
        <UiPermissionGate permission-key="people.department" operation="create">
          <el-button
            v-if="canManage && !forbidden"
            type="primary"
            data-testid="department-create"
            @click="openCreate()"
          >
            新增部门
          </el-button>
        </UiPermissionGate>
      </div>
    </header>

    <SearchPanel
      v-if="!forbidden"
      :model-value="searchDraft"
      :defaults="defaultSearch"
      :loading="loading"
      submit-test-id="department-as-of-submit"
      reset-test-id="department-as-of-reset"
      class="department-asof-form"
      @query="querySearch"
      @reset="resetSearch"
    >
      <SearchField label="搜索部门" prop="q">
        <el-input v-model="searchDraft.q" data-testid="department-search" clearable placeholder="部门名称或编码" aria-label="搜索部门" />
      </SearchField>
      <SearchField label="业务日期" prop="asOf">
        <BusinessDatePicker v-model="searchDraft.asOf" data-testid="department-as-of" aria-label="业务日期" placeholder="选择业务日期" />
      </SearchField>
    </SearchPanel>

    <section
      v-if="forbidden"
      class="state-panel error-state"
      role="alert"
      data-testid="departments-forbidden"
    >
      <div class="state-panel__mark" aria-hidden="true">!</div>
      <div class="state-panel__content">
        <h2 class="state-panel__title">无权限查看部门工作台</h2>
        <p class="state-panel__body">
          当前账号缺少 org.unit.read（或数据范围不含该组织子树）。联系管理员授权后再试。
        </p>
      </div>
      <el-button type="primary" plain @click="loadWorkspace">重试</el-button>
    </section>

    <section
      v-else-if="loadError !== ''"
      class="state-panel error-state"
      role="alert"
      data-testid="departments-error"
    >
      <div class="state-panel__mark" aria-hidden="true">!</div>
      <div class="state-panel__content">
        <h2 class="state-panel__title">部门工作台暂时无法加载</h2>
        <p class="state-panel__body">{{ loadError }}</p>
        <p v-if="loadRequestId" class="state-panel__request">
          请求编号：<span class="mono">{{ loadRequestId }}</span>
        </p>
      </div>
      <el-button type="primary" plain @click="loadWorkspace">重试</el-button>
    </section>

    <div
      v-else-if="loading"
      class="loading-state"
      role="status"
      aria-live="polite"
      aria-label="正在加载部门工作台"
    >
      <div class="loading-state__rows" aria-hidden="true">
        <span
          v-for="index in 6"
          :key="index"
          class="loading-state__row"
          :style="{ width: `${92 - index * 6}%` }"
        />
      </div>
      <span class="visually-hidden">正在加载部门工作台</span>
    </div>

    <template v-else>
      <el-alert
        v-for="(reason, index) in partialReasons"
        :key="index"
        type="warning"
        :closable="false"
        show-icon
        class="department-partial"
        data-testid="departments-partial"
      >
        <template #title>部分数据：{{ reason }}</template>
      </el-alert>

      <div class="department-workspace">
        <section class="panel department-workspace__tree">
          <header class="panel__header">
            <div>
              <h2 class="panel__title">组织架构</h2>
              <p class="panel__subtitle">业务日期 {{ asOf }}；节点显示直属在编人数。</p>
            </div>
          </header>
          <div class="panel__body panel__body--flush">
            <p
              v-if="tree.length === 0"
              class="department-workspace__empty"
              data-testid="departments-empty"
            >
              暂无部门。业务日期 {{ asOf }} 没有生效的组织节点。
              <UiPermissionGate permission-key="people.department" operation="create">
                <el-button
                  v-if="canManage"
                  link
                  type="primary"
                  data-testid="department-empty-create"
                  @click="openCreate()"
                >
                  新增部门
                </el-button>
              </UiPermissionGate>
            </p>
            <DepartmentTree
              v-else
              :nodes="tree"
              :selected-id="selectedId"
              :filter="appliedQuery"
              @select="selectDepartment"
            />
          </div>
        </section>

        <div class="department-workspace__detail">
          <template v-if="selectedNode !== null">
            <section class="panel" data-testid="department-detail">
              <header class="panel__header">
                <div>
                  <p class="page-header__breadcrumb">部门详情</p>
                  <h2 class="panel__title">{{ selectedNode.name }}</h2>
                  <p class="panel__subtitle">
                    {{ selectedNode.code }} · {{ selectedTypeLabel }}
                  </p>
                </div>
                <div class="department-detail__actions">
                  <UiPermissionGate permission-key="people.department" operation="create">
                    <el-button
                      v-if="canManage"
                      type="primary"
                      data-testid="department-add-child"
                      @click="openCreate(selectedNode.id)"
                    >
                      添加下级
                    </el-button>
                  </UiPermissionGate>
                  <UiPermissionGate permission-key="people.department" operation="update">
                    <el-button
                      v-if="canManage"
                      data-testid="department-edit"
                      @click="openEdit"
                    >
                      编辑部门
                    </el-button>
                  </UiPermissionGate>
                  <UiPermissionGate permission-key="people.department" operation="update">
                    <el-button
                      v-if="canManage"
                      data-testid="department-move"
                      @click="openMove"
                    >
                      迁移部门
                    </el-button>
                  </UiPermissionGate>
                </div>
              </header>

              <nav class="department-tabs" role="tablist" aria-label="部门视图" data-testid="department-tabs">
                <el-button
                  v-for="tab in DEPARTMENT_TABS"
                  :key="tab.value"
                  text
                  role="tab"
                  class="department-tab"
                  :class="{ 'department-tab--active': activeTab === tab.value }"
                  :aria-selected="activeTab === tab.value"
                  :data-testid="`department-tab-${tab.value}`"
                  @click="changeTab(tab.value)"
                >
                  {{ tab.label }}
                </el-button>
              </nav>

              <div v-if="activeTab === 'overview'" class="panel__body" data-testid="department-overview-tab">
                <dl class="department-facts">
                  <div class="department-facts__item">
                    <dt>部门编码</dt>
                    <dd>{{ selectedNode.code }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>组织类型</dt>
                    <dd>{{ selectedTypeLabel }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>状态</dt>
                    <dd>{{ selectedStatusLabel }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>上级部门</dt>
                    <dd>{{ selectedParentName }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>在编人数</dt>
                    <dd>{{ selectedNode.headcount === null ? '—' : `${selectedNode.headcount} 人` }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>编制上限</dt>
                    <dd>{{ selectedNode.headcount_limit === null ? '未设置' : `${selectedNode.headcount_limit} 人` }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>成员数</dt>
                    <dd data-testid="department-member-count">
                      {{ membersLoading ? '加载中…' : membersError !== '' ? '—' : `${memberCount} 人` }}
                    </dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>有效期</dt>
                    <dd>
                      {{ selectedNode.valid_from || '—' }} 至
                      {{
                        selectedNode.valid_to === '9999-12-31' || selectedNode.valid_to === ''
                          ? '长期'
                          : selectedNode.valid_to
                      }}
                    </dd>
                  </div>
                </dl>

                <div class="department-manager" data-testid="department-manager">
                  <strong>负责人：</strong>
                  <span v-if="selectedNode.manager_employment_id">
                    员工关系 #{{ selectedNode.manager_employment_id }}
                  </span>
                  <span v-else>未设置</span>
                  <small>负责人引用员工关系编号；页面不展开联系方式。</small>
                </div>
              </div>

              <div v-else-if="activeTab === 'list'" class="panel__body" data-testid="department-list-tab">
                <p class="department-detail__state">
                  列表视图与左侧组织树来自同一份部门事实，不额外请求第二套数据。
                </p>
                <DataTable
                  :columns="DEPARTMENT_LIST_COLUMNS"
                  :rows="departmentListRows as unknown as Array<Record<string, unknown>>"
                  :total="departmentListRows.length"
                  :page="1"
                  :page-size="Math.max(1, departmentListRows.length)"
                  row-key="id"
                  data-testid="department-list-table"
                  empty-title="当前组织没有可展示的部门"
                >
                  <template #cell-name="{ row }">
                    <el-button link type="primary" @click="selectDepartment(Number(row.id))">
                      {{ row.name }}
                    </el-button>
                  </template>
                </DataTable>
              </div>
            </section>

            <section v-if="activeTab === 'overview'" class="panel">
              <header class="panel__header">
                <div>
                  <h2 class="panel__title">成员概览</h2>
                  <p class="panel__subtitle">仅展示实时任职投影，联系方式不在此页面渲染。</p>
                </div>
                <el-button
                  link
                  type="primary"
                  data-testid="department-members-refresh"
                  @click="refreshMembers"
                >
                  刷新成员
                </el-button>
              </header>
              <div class="panel__body">
                <p
                  v-if="membersError !== ''"
                  class="department-detail__state department-detail__state--error"
                  data-testid="department-members-error"
                >
                  {{ membersError }}
                  <span v-if="membersRequestId">（请求编号 {{ membersRequestId }}）</span>
                </p>
                <p v-else-if="membersLoading" class="department-detail__state">正在加载成员…</p>
                <p
                  v-else-if="memberPreview.length === 0"
                  class="department-detail__state"
                  data-testid="department-members-empty"
                >
                  当前部门暂无生效成员。
                </p>
                <ul v-else class="department-member-preview">
                  <li v-for="member in memberPreview" :key="member.assignment_id">
                    <span>员工关系 #{{ member.employment_id }}</span>
                    <span>{{ ASSIGNMENT_LABELS[member.assignment_type] ?? '未知任职' }}</span>
                    <span>{{ member.valid_from }} 起</span>
                  </li>
                </ul>
              </div>
            </section>

            <DepartmentMembersPanel
              v-if="activeTab === 'members'"
              :department-id="selectedId"
              :members="members"
              :loading="membersLoading"
              :error="membersError"
              :partial-reason="members?.partialReason ?? ''"
              :can-manage="canManage"
              @refresh="refreshMembers"
            />

            <section v-if="activeTab === 'staffing'" class="panel" data-testid="department-staffing-tab">
              <header class="panel__header">
                <div>
                  <h2 class="panel__title">部门编制</h2>
                  <p class="panel__subtitle">
                    编制是追加式版本事实；在岗数来自有效任职投影，两者不会互相覆盖。
                  </p>
                </div>
                <div class="department-detail__actions">
                  <el-button link type="primary" data-testid="staffing-refresh" @click="refreshStaffing">
                    刷新编制
                  </el-button>
                  <UiPermissionGate permission-key="people.department" operation="update">
                    <el-button
                      v-if="canManage"
                      type="primary"
                      data-testid="staffing-maintain"
                      @click="openHeadcount"
                    >
                      追加编制版本
                    </el-button>
                  </UiPermissionGate>
                </div>
              </header>
              <div class="panel__body">
                <p v-if="staffingLoading" class="department-detail__state">正在加载编制…</p>
                <p v-else-if="staffingError !== ''" class="department-detail__state department-detail__state--error" data-testid="staffing-error">
                  {{ staffingError }}
                  <span v-if="staffingRequestId">（请求编号 {{ staffingRequestId }}）</span>
                </p>
                <dl v-else class="department-facts" data-testid="staffing-facts">
                  <div class="department-facts__item">
                    <dt>编制上限</dt>
                    <dd>{{ staffing?.headcount_limit === null || staffing?.headcount_limit === undefined ? '未设置' : `${staffing.headcount_limit} 人` }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>在岗人数</dt>
                    <dd>{{ staffing === null ? '—' : `${staffing.staffed} 人` }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>缺编</dt>
                    <dd>{{ staffing?.vacancies === null || staffing?.vacancies === undefined ? '—' : `${staffing.vacancies} 人` }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>超编</dt>
                    <dd>{{ staffing?.overstaffed === true ? '是' : '否' }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>版本</dt>
                    <dd>{{ staffing?.version ?? '—' }}</dd>
                  </div>
                  <div class="department-facts__item">
                    <dt>版本生效日</dt>
                    <dd>{{ staffing?.effective_from ?? '—' }}</dd>
                  </div>
                </dl>
              </div>
            </section>
          </template>
          <section v-else class="panel">
            <div
              class="panel__body department-workspace__empty"
              data-testid="department-detail-empty"
            >
              请从左侧组织树选择一个部门查看详情。
            </div>
          </section>
        </div>
      </div>
    </template>

    <DepartmentFormDrawer
      v-model="drawerOpen"
      :mode="drawerMode"
      :department="selectedDepartment"
      :parent-options="parentOptions"
      :preselected-parent-id="createParentId"
      :saving="saving"
      :server-error="saveError"
      @save="saveDepartment"
    />

    <FormDialog
      v-model="moveOpen"
      title="迁移部门"
      size="sm"
      data-testid="department-move-dialog"
    >
      <div v-if="selectedNode !== null" class="department-move">
        <p>
          将 <strong>{{ selectedNode.name }}</strong> 迁移到新的上级部门。系统会先校验目标，若目标为当前部门或其后代则拒绝提交。
        </p>

        <BusinessForm :model="moveFormModel" :columns="1" @submit="enterMoveConfirmation">
          <BusinessField
            label="新的上级部门"
            prop="parentId"
            help="当前部门及其下级部门不会出现在可选项；后端也会以 422 拒绝成环。"
          >
            <el-select v-model="moveParentId" data-testid="move-parent" :disabled="moveStep === 'confirm'">
              <el-option value="" label="请选择上级部门" />
              <el-option
                v-for="candidate in moveCandidateParents"
                :key="candidate.id"
                :value="String(candidate.id)"
                :label="`${candidate.name}（${candidate.code}）`"
              />
            </el-select>
          </BusinessField>

          <BusinessField label="迁移生效日期" prop="effectiveDate">
            <span data-testid="move-effective-date">
              <el-date-picker v-model="moveDate" type="date" value-format="YYYY-MM-DD" aria-label="迁移生效日期" :disabled="moveStep === 'confirm'" />
            </span>
          </BusinessField>
        </BusinessForm>

        <p
          v-if="moveStep === 'confirm'"
          class="department-move__confirm"
          data-testid="move-confirmation"
        >
          确认将部门 <strong>{{ selectedNode.name }}</strong>（{{ selectedNode.code }}）
          迁移到 <strong>{{ moveTargetParent?.name }}</strong>（{{ moveTargetParent?.code }}）？
          生效日期：{{ moveDate }}。目标若是当前部门的下级部门会被拒绝。
        </p>

        <div v-if="moveStep === 'confirm' && movePreview !== null" class="department-move__impact" data-testid="move-impact">
          <p><strong>影响预览</strong></p>
          <ul>
            <li>受影响员工：{{ movePreview.affected_employee_count }} 人</li>
            <li>受影响主管：{{ movePreview.affected_manager_count }} 人</li>
            <li>薪资成本中心：{{ movePreview.payroll_cost_center_count }} 个</li>
            <li>{{ movePreview.cross_entity_warning ? '存在跨公司影响，请核对。' : '无跨公司影响。' }}</li>
            <li>{{ movePreview.cycle_refused ? '将形成组织环，已拒绝。' : '未检测到组织环。' }}</li>
            <li v-if="movePreview.authorization_warning">{{ movePreview.authorization_warning }}</li>
          </ul>
        </div>

        <p v-if="moveError !== ''" class="department-form__error" role="alert" data-testid="move-error">
          {{ moveError }}
        </p>
      </div>

      <template #footer>
        <el-button @click="closeMove">取消</el-button>
        <el-button
          v-if="moveStep === 'choose'"
          type="primary"
          data-testid="move-confirm"
          :disabled="moveTargetParent === null || moveDate === ''"
          :loading="movePreviewing"
          @click="enterMoveConfirmation"
        >
          预览影响
        </el-button>
        <el-button
          v-else
          type="danger"
          :loading="moveSaving"
          data-testid="move-confirm-final"
          @click="confirmMove"
        >
          确认迁移
        </el-button>
      </template>
    </FormDialog>

    <FormDialog
      v-model="headcountOpen"
      title="追加编制版本"
      size="sm"
      :confirm-loading="headcountSaving"
      data-testid="department-headcount-dialog"
      @confirm="submitHeadcount"
    >
      <div class="department-move">
        <p>编制上限会作为新的历史版本追加；在岗人数仍由有效任职实时计算，不会被手工写入。</p>
        <BusinessForm :model="headcountFormModel" :columns="1" @submit="submitHeadcount">
          <BusinessField label="编制上限 *" prop="headcountLimit">
            <el-input v-model="headcountLimit" inputmode="numeric" data-testid="headcount-limit" />
          </BusinessField>
          <BusinessField label="编制版本生效日期" prop="effectiveDate">
            <span data-testid="headcount-effective-date">
              <el-date-picker v-model="headcountDate" type="date" value-format="YYYY-MM-DD" aria-label="编制版本生效日期" />
            </span>
          </BusinessField>
        </BusinessForm>
        <p v-if="headcountError !== ''" class="department-form__error" role="alert" data-testid="headcount-error">
          {{ headcountError }}
        </p>
      </div>
      <template #footer>
        <el-button @click="headcountOpen = false">取消</el-button>
        <el-button
          type="primary"
          :loading="headcountSaving"
          data-testid="headcount-confirm"
          @click="submitHeadcount"
        >
          保存编制版本
        </el-button>
      </template>
    </FormDialog>
  </div>
</template>

<style scoped>
.department-asof-form :deep(.el-form-item) {
  margin-bottom: 0;
}
.department-tabs {
  display: flex;
  gap: 6px;
  padding: 0 14px;
  border-bottom: 1px solid var(--color-line);
}
.department-tab {
  padding: 8px 12px;
  color: var(--color-ink-muted);
  font-size: 12px;
  font-weight: 600;
  border-bottom: 2px solid transparent;
}
.department-tab--active {
  color: var(--color-brand);
  border-bottom-color: var(--color-brand);
}
.department-move__impact {
  padding: 9px 10px;
  font-size: 12px;
  background: var(--color-brand-soft);
  border-radius: var(--radius-sm);
}
.department-move__impact ul {
  margin: 6px 0 0;
  padding-left: 18px;
}
.department-workspace {
  display: grid;
  grid-template-columns: minmax(280px, 360px) minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}
.department-workspace__tree {
  position: sticky;
  top: 12px;
  overflow: hidden;
}
.department-workspace__detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.department-workspace__empty {
  padding: 18px 14px;
  color: var(--color-ink-muted);
  font-size: 12px;
}
.department-detail__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.department-facts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}
.department-facts__item {
  min-width: 0;
}
.department-facts__item dt {
  color: var(--color-ink-muted);
  font-size: 11px;
}
.department-facts__item dd {
  margin: 3px 0 0;
  color: var(--color-ink);
  font-size: 13px;
  font-weight: 600;
}
.department-manager {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: baseline;
  margin-top: 16px;
  padding: 9px 10px;
  font-size: 12px;
  background: #fff7e6;
  border-radius: var(--radius-sm);
}
.department-manager small {
  flex-basis: 100%;
  color: #8a5a00;
  font-size: 10px;
}
.department-detail__state {
  padding: 8px 0;
  color: var(--color-ink-muted);
  font-size: 12px;
}
.department-detail__state--error {
  color: var(--color-danger);
}
.department-member-preview {
  margin: 0;
  padding: 0;
  list-style: none;
}
.department-member-preview li {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  padding: 7px 0;
  font-size: 12px;
  border-bottom: 1px solid var(--color-line);
}
.department-partial {
  margin-bottom: 12px;
}
.department-move {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 12px;
}
.department-move__confirm {
  padding: 9px 10px;
  font-size: 12px;
  background: var(--color-brand-soft);
  border-radius: var(--radius-sm);
}
.department-move :deep(.el-form-item) {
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
  padding: 8px 10px;
  color: var(--color-danger);
  font-size: 12px;
  background: var(--color-danger-soft);
  border-radius: var(--radius-sm);
}
@media (max-width: 900px) {
  .department-workspace {
    grid-template-columns: minmax(0, 1fr);
  }
  .department-workspace__tree {
    position: static;
  }
  .department-facts {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
