<script setup lang="ts">
import FormDrawer from '@/shared/ui/FormDrawer.vue'

const props = defineProps<{ roleCode: string; roleName: string; open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean] }>()
</script>

<template>
  <FormDrawer :model-value="props.open" title="角色成员" size="lg" @update:model-value="emit('update:open', $event)">
    <section class="role-members-drawer" data-testid="role-members-drawer">
      <h2>{{ props.roleName }} <code>{{ props.roleCode }}</code></h2>
      <el-alert type="warning" :closable="false" title="成员查询与维护尚未接入">
        <p>当前 API 基线没有 GET /v1/roles/{code}/members 或 POST /v1/roles/{code}/member-changes。为避免绕开 Step 10 的原子角色绑定，本抽屉不读取或修改成员。</p>
        <p>Step 9B/10 接口交付后再接入账号、绑定范围、有效期及授予人。</p>
      </el-alert>
      <el-table :data="[]" row-key="binding_id" table-layout="fixed" aria-label="当前角色成员">
        <el-table-column prop="username" label="用户账号" min-width="180" />
        <el-table-column prop="scope" label="范围" min-width="150" />
        <el-table-column prop="validity" label="有效期" min-width="190" />
        <el-table-column prop="granted_by" label="授予人" min-width="140" />
      </el-table>
    </section>
    <template #footer><div class="form-drawer__footer"><el-button @click="emit('update:open', false)">关闭</el-button><el-button disabled title="等待 Step 10 原子成员接口">添加用户</el-button></div></template>
  </FormDrawer>
</template>

<style scoped>
.role-members-drawer { display: grid; gap: 16px; min-width: 0; }
.role-members-drawer h2 { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; margin: 0; font-size: 16px; }
.role-members-drawer code { overflow-wrap: anywhere; }
.role-members-drawer p { margin: 8px 0 0; line-height: 1.55; }
</style>
