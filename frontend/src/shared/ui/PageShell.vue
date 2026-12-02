<script setup lang="ts">
import { computed } from 'vue'

export type PageShellState = 'ready' | 'loading' | 'empty' | 'error' | 'forbidden' | 'partial'

const props = withDefaults(
  defineProps<{
    title: string
    description?: string
    breadcrumb?: string[]
    state?: PageShellState
    stateTitle?: string
    stateDescription?: string
    partialReason?: string
    loadingLabel?: string
    requestId?: string | null
  }>(),
  {
    description: undefined,
    breadcrumb: () => [],
    state: 'ready',
    stateTitle: undefined,
    stateDescription: undefined,
    partialReason: undefined,
    loadingLabel: '正在加载',
    requestId: null,
  },
)

const emit = defineEmits<{
  retry: []
  'go-back': []
}>()

const stateCopy = computed(() => {
  const titles: Record<Exclude<PageShellState, 'ready'>, string> = {
    loading: props.loadingLabel,
    empty: '暂无数据',
    error: '暂时无法加载',
    forbidden: '没有访问此页面的权限',
    partial: '部分数据暂不可用',
  }
  const descriptions: Record<Exclude<PageShellState, 'ready'>, string> = {
    loading: '请稍候，数据加载完成后会自动显示。',
    empty: '当前条件下没有记录，可以调整筛选条件后再试。',
    error: '请求未成功，请重试。若持续失败，请记录请求编号并联系管理员。',
    forbidden: '当前账号缺少访问该页面所需的授权，请联系权限管理员。',
    partial: props.partialReason ?? '部分数据源不可用，已加载内容仍可查看。',
  }
  if (props.state === 'ready') return { title: '', description: '' }
  return {
    title: props.stateTitle ?? titles[props.state],
    description: props.stateDescription ?? descriptions[props.state],
  }
})
</script>

<template>
  <section class="page-shell" :aria-busy="props.state === 'loading' ? 'true' : undefined">
    <header class="page-shell__header">
      <div class="page-shell__copy">
        <nav v-if="props.breadcrumb.length > 0" class="page-shell__breadcrumb" aria-label="面包屑">
          <span v-for="(part, index) in props.breadcrumb" :key="`${part}-${index}`">
            <span v-if="index > 0" class="page-shell__breadcrumb-separator" aria-hidden="true">/</span>
            {{ part }}
          </span>
        </nav>
        <h1 class="page-shell__title">{{ props.title }}</h1>
        <p v-if="props.description" class="page-shell__description">{{ props.description }}</p>
      </div>
      <div class="page-shell__actions"><slot name="actions" /></div>
    </header>

    <el-alert
      v-if="props.state === 'partial'"
      type="warning"
      :closable="false"
      show-icon
      class="page-shell__partial"
      data-testid="page-shell-partial"
    >
      <template #title>{{ stateCopy.description }}</template>
    </el-alert>

    <div v-if="props.state === 'ready' || props.state === 'partial'" class="page-shell__body"><slot /></div>

    <section v-else-if="props.state === 'loading'" class="page-shell__state" role="status" aria-live="polite">
      <el-skeleton :rows="5" animated />
      <span class="visually-hidden">{{ stateCopy.title }}</span>
    </section>

    <section v-else-if="props.state === 'empty'" class="page-shell__state empty-state" aria-live="polite">
      <div class="page-shell__state-mark" aria-hidden="true">—</div>
      <h2>{{ stateCopy.title }}</h2>
      <p>{{ stateCopy.description }}</p>
      <slot name="empty-action">
        <slot name="actions-empty" />
      </slot>
    </section>

    <section v-else-if="props.state === 'error'" class="page-shell__state page-shell__state--error error-state" role="alert">
      <div class="page-shell__state-mark" aria-hidden="true">!</div>
      <h2>{{ stateCopy.title }}</h2>
      <p>{{ stateCopy.description }}</p>
      <p v-if="props.requestId" class="page-shell__request" data-testid="request-id">请求编号：{{ props.requestId }}</p>
      <el-button type="primary" plain @click="emit('retry')">重试</el-button>
    </section>

    <section v-else class="page-shell__state page-shell__state--forbidden" role="alert" data-testid="page-shell-forbidden">
      <div class="page-shell__state-mark" aria-hidden="true">!</div>
      <h2>{{ stateCopy.title }}</h2>
      <p>{{ stateCopy.description }}</p>
      <el-button plain @click="emit('go-back')">返回上一页</el-button>
    </section>
  </section>
</template>

<style scoped>
.page-shell {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
}

.page-shell__header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--v25-space-4);
}

.page-shell__copy {
  min-width: 0;
}

.page-shell__breadcrumb {
  margin-bottom: var(--v25-space-1);
  color: var(--v25-text-muted);
  font-size: var(--v25-font-size-small);
}

.page-shell__breadcrumb-separator {
  padding: 0 var(--v25-space-1);
  color: var(--v25-border-strong);
}

.page-shell__title {
  color: var(--v25-text);
  font-size: var(--v25-font-size-title);
  font-weight: var(--v25-font-weight-heading);
  letter-spacing: -0.01em;
}

.page-shell__description {
  max-width: 780px;
  margin-top: var(--v25-space-1);
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-base);
}

.page-shell__actions {
  display: flex;
  gap: var(--v25-space-2);
  flex-wrap: wrap;
}

.page-shell__body {
  display: flex;
  flex-direction: column;
  gap: var(--v25-space-4);
  min-width: 0;
}

.page-shell__partial {
  border-radius: var(--v25-radius-card);
}

.page-shell__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--v25-space-3);
  padding: var(--v25-space-8);
  text-align: center;
  background: var(--v25-surface);
  border: 1px solid var(--v25-border);
  border-radius: var(--v25-radius-card);
}

.page-shell__state h2 {
  font-size: var(--v25-font-size-base);
  font-weight: var(--v25-font-weight-heading);
}

.page-shell__state p {
  max-width: 560px;
  color: var(--v25-text-secondary);
  font-size: var(--v25-font-size-base);
}

.page-shell__state-mark {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  color: var(--v25-text-muted);
  background: var(--v25-layout);
  border-radius: 50%;
}

.page-shell__state--error .page-shell__state-mark {
  color: var(--v25-danger);
  background: var(--v25-danger-soft);
}

.page-shell__state--forbidden .page-shell__state-mark {
  color: var(--v25-warning);
  background: var(--v25-warning-soft);
}

@media (max-width: 640px) {
  .page-shell__header {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
