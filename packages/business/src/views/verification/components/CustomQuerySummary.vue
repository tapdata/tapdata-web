<script setup lang="ts">
import { computed } from 'vue'
interface MatchedField {
  sourceField: string
  targetField: string
  sourceValue: unknown
  targetValue: unknown
  withinTolerance: boolean
}
interface MatchedRow {
  resultKey: Record<string, unknown>
  fields?: MatchedField[] | null
}
const props = defineProps<{ stats: any; details?: any[] }>()
const sampleFields = computed(() =>
  ((props.stats.matchedSamples || []) as MatchedRow[]).flatMap(
    (sample, index) =>
      (sample.fields || []).map((field) => ({
        ...field,
        resultKey: sample.resultKey,
        sampleNumber: index + 1,
      })),
  ),
)
function displayValue(value: unknown) {
  return value === null ? 'NULL' : (JSON.stringify(value) ?? '—')
}
function displaySampleValue(value: unknown) {
  return typeof value === 'string' ? value : displayValue(value)
}
const states: Record<string, string> = {
  success: 'success',
  pending: 'pending',
  running: 'running',
  cancelled: 'cancelled',
  timeout: 'timeoutState',
  error: 'error',
}
function display(
  record: Record<string, unknown> | null | undefined,
  field?: string,
) {
  if (!record) return '—'
  const value = field ? record[field] : record
  return displayValue(value)
}
</script>

<template>
  <div class="p-3">
    <h4 class="mb-3">{{ $t('packages_business_verification_cq_summary') }}</h4>
    <el-table
      :data="[
        { label: $t('public_source_connection'), ...stats.sourceQuery },
        { label: $t('public_target_connection'), ...stats.targetQuery },
      ]"
      border
    >
      <el-table-column
        prop="label"
        :label="$t('packages_business_verification_cq_connection')"
      />
      <el-table-column :label="$t('packages_business_verification_cq_status')"
        ><template #default="{ row }">{{
          $t(
            `packages_business_verification_cq_${states[row.status] || 'pending'}`,
          )
        }}</template></el-table-column
      >
      <el-table-column
        prop="rows"
        :label="$t('packages_business_verification_cq_rows')"
      />
      <el-table-column
        prop="durationMillis"
        :label="$t('packages_business_verification_cq_duration')"
      />
    </el-table>
    <el-alert
      v-if="stats.bothEmpty"
      class="my-2"
      type="success"
      :closable="false"
      :title="$t('packages_business_verification_cq_bothEmpty')"
    />
    <el-descriptions
      v-if="stats.status === 'done'"
      class="my-3"
      :column="3"
      border
    >
      <el-descriptions-item
        :label="$t('packages_business_verification_cq_matched')"
        >{{ stats.row_passed }}</el-descriptions-item
      >
      <el-descriptions-item
        :label="$t('packages_business_verification_cq_sourceOnly')"
        >{{ stats.source_only }}</el-descriptions-item
      >
      <el-descriptions-item
        :label="$t('packages_business_verification_cq_targetOnly')"
        >{{ stats.target_only }}</el-descriptions-item
      >
      <el-descriptions-item
        :label="$t('packages_business_verification_cq_differentRows')"
        >{{ stats.row_failed }}</el-descriptions-item
      >
      <el-descriptions-item
        :label="$t('packages_business_verification_cq_differentFields')"
        >{{ stats.differentFields }}</el-descriptions-item
      >
    </el-descriptions>
    <template v-if="stats.status === 'done' && stats.matchedSamples?.length">
      <h4 class="my-3">
        {{ $t('packages_business_verification_cq_samples') }}
      </h4>
      <p class="my-2">
        {{
          $t('packages_business_verification_cq_sampleCount', {
            total: stats.row_passed,
            shown: stats.matchedSamples.length,
          })
        }}
      </p>
      <el-table :data="sampleFields" border max-height="480">
        <el-table-column
          prop="sampleNumber"
          :label="$t('packages_business_verification_cq_sampleRow')"
          width="90"
        />
        <el-table-column
          :label="$t('packages_business_verification_cq_resultKey')"
        >
          <template #default="{ row }">{{
            displayValue(row.resultKey)
          }}</template>
        </el-table-column>
        <el-table-column :label="$t('packages_business_verification_cq_field')">
          <template #default="{ row }"
            >{{ row.sourceField }} / {{ row.targetField }}</template
          >
        </el-table-column>
        <el-table-column
          :label="$t('packages_business_verification_cq_sourceValue')"
        >
          <template #default="{ row }">{{
            displaySampleValue(row.sourceValue)
          }}</template>
        </el-table-column>
        <el-table-column
          :label="$t('packages_business_verification_cq_targetValue')"
        >
          <template #default="{ row }">{{
            displaySampleValue(row.targetValue)
          }}</template>
        </el-table-column>
        <el-table-column
          :label="$t('packages_business_verification_cq_compareResult')"
        >
          <template #default="{ row }">{{
            $t(
              row.withinTolerance
                ? 'packages_business_verification_cq_withinTolerance'
                : 'packages_business_verification_cq_exactMatch',
            )
          }}</template>
        </el-table-column>
      </el-table>
    </template>
    <el-alert
      v-else-if="
        stats.status === 'done' &&
        stats.row_passed > 0 &&
        !stats.matchedSamplesOmitted
      "
      class="my-2"
      type="info"
      :closable="false"
      :title="
        $t(
          stats.matchedSamples
            ? 'packages_business_verification_cq_samplesEmpty'
            : 'packages_business_verification_cq_samplesUnavailable',
        )
      "
    />
    <el-alert
      v-if="stats.status === 'done' && stats.matchedSamplesOmitted"
      class="my-2"
      type="info"
      :closable="false"
      :title="$t('packages_business_verification_cq_samplesOmitted')"
    />
    <p class="my-2">
      {{ $t('packages_business_verification_cq_ignored') }}:
      {{
        stats.customQueryConfig?.mappings
          ?.filter((m: any) => m.role === 'ignore')
          .map((m: any) => [m.source, m.target].filter(Boolean).join(' / '))
          .join(', ') || '—'
      }}
    </p>
    <el-table v-if="details?.length" :data="details" border>
      <el-table-column
        :label="$t('packages_business_verification_cq_resultKey')"
        ><template #default="{ row }">{{
          row.resultKey
        }}</template></el-table-column
      >
      <el-table-column :label="$t('packages_business_verification_cq_role')"
        ><template #default="{ row }">{{
          $t(`packages_business_verification_cq_${row.differenceType}`)
        }}</template></el-table-column
      >
      <el-table-column :label="$t('packages_business_verification_cq_field')"
        ><template #default="{ row }"
          >{{ row.sourceField }} / {{ row.targetField }}</template
        ></el-table-column
      >
      <el-table-column
        :label="$t('packages_business_verification_cq_sourceValue')"
        ><template #default="{ row }">{{
          display(row.source, row.sourceField)
        }}</template></el-table-column
      >
      <el-table-column
        :label="$t('packages_business_verification_cq_targetValue')"
        ><template #default="{ row }">{{
          display(row.target, row.targetField)
        }}</template></el-table-column
      >
    </el-table>
  </div>
</template>
