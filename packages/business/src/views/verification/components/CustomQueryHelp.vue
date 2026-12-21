<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <el-tooltip
    :content="text"
    placement="top"
    :trigger="['hover', 'focus']"
    :show-after="150"
    :popper-style="{ maxWidth: '360px' }"
  >
    <button
      type="button"
      class="custom-query-help inline-flex ml-1 align-middle"
      :aria-label="$t('public_button_help')"
    >
      <el-icon><i-lucide-circle-help /></el-icon>
    </button>
  </el-tooltip>
</template>

<style scoped>
.custom-query-help {
  appearance: none;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.custom-query-help:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
</style>
