<script setup lang="ts">
import { useI18n } from '@tap/i18n'
import { computed } from 'vue'
import { THROTTLE_METER_VERSION } from './utils'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const { t } = useI18n()

const visible = computed({
  get: () => props.modelValue,
  set: (val: boolean) => emit('update:modelValue', val),
})

const metricRows = computed(() => [
  {
    name: t('packages_business_task_throttle_metrics_full_name'),
    desc: t('packages_business_task_throttle_metrics_full_desc'),
  },
  {
    name: t('packages_business_task_throttle_metrics_cdc_name'),
    desc: t('packages_business_task_throttle_metrics_cdc_desc'),
  },
  {
    name: t('packages_business_task_throttle_metrics_qps_name'),
    desc: t('packages_business_task_throttle_metrics_qps_desc'),
  },
  {
    name: t('packages_business_task_throttle_metrics_rank_name'),
    desc: t('packages_business_task_throttle_metrics_rank_desc'),
  },
])
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="t('packages_business_task_throttle_metrics_dialog_title')"
    width="620px"
    append-to-body
  >
    <div class="flex flex-column gap-3">
      <div class="fs-8 font-color-light">
        {{
          t('packages_business_task_throttle_metrics_dialog_subtitle', {
            version: THROTTLE_METER_VERSION,
          })
        }}
      </div>
      <el-table :data="metricRows" size="small" border>
        <el-table-column
          prop="name"
          :label="t('packages_business_task_throttle_metrics_col_metric')"
          width="148"
        />
        <el-table-column
          prop="desc"
          :label="t('packages_business_task_throttle_metrics_col_formula')"
          min-width="320"
        />
      </el-table>
      <div class="fs-8 font-color-light lh-base">
        {{ t('packages_business_task_throttle_metrics_dialog_footnote') }}
      </div>
    </div>
    <template #footer>
      <el-button type="primary" @click="visible = false">
        {{ t('public_button_close') }}
      </el-button>
    </template>
  </el-dialog>
</template>
