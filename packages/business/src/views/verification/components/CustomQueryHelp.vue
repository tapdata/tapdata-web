<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <el-tooltip
    :content="text"
    placement="top"
    :show-after="150"
    :popper-style="{ maxWidth: '360px' }"
  >
    <button
      type="button"
      class="inline-flex ml-1 align-middle"
      :aria-label="text"
    >
      <el-icon><i-lucide-circle-help /></el-icon>
    </button>
  </el-tooltip>
</template>
