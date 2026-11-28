<script setup lang="ts">
import FormDrawer from '@/shared/ui/FormDrawer.vue'
import ImportWizard from '@/shared/ui/ImportWizard.vue'
import type { ImportJob } from '@/modules/platform/imports/api'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    canImport?: boolean
  }>(),
  { canImport: false },
)

const emit = defineEmits<{
  'update:modelValue': [open: boolean]
  imported: [job: ImportJob]
}>()

function close(): void {
  emit('update:modelValue', false)
}

function completed(job: ImportJob): void {
  emit('imported', job)
  emit('update:modelValue', false)
}
</script>

<template>
  <FormDrawer
    v-if="!props.canImport"
    :model-value="props.modelValue"
    title="导入候选人"
    size="lg"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <section data-testid="candidate-import-drawer">
      <div data-testid="candidate-import-forbidden">
        <p role="alert">当前账号没有 recruitment.candidate.import 能力，无法导入候选人。</p>
        <el-button @click="close">关闭</el-button>
      </div>
    </section>
  </FormDrawer>
  <ImportWizard
    v-else
    :model-value="props.modelValue"
    default-type="candidates"
    title="导入候选人"
    data-testid="candidate-import-drawer"
    @update:model-value="emit('update:modelValue', $event)"
    @completed="completed"
  />
</template>
