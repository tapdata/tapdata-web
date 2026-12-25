<script setup lang="ts">
import {
  fetchClusterStates,
  type ClusterState,
} from '@tap/api/src/core/cluster'
import {
  fetchTaskDashboardNodes,
  fetchTaskDashboard,
  type TaskDashboardNodeOption,
  type TaskDashboardParams,
  type TaskDashboardTopTask,
  type TaskDashboardVo,
} from '@tap/api/src/core/task'
import {
  getTaskThrottleRanking,
  type TaskThrottleRankingItem,
  type TaskThrottleRankingResponse,
  type ThrottleDirection,
} from '@tap/api/src/core/task-throttle'
import { fetchWorkers, getProcessInfo } from '@tap/api/src/core/workers'
import { withPassiveAsync } from '@tap/api/src/request'
import PageContainer from '@tap/business/src/components/PageContainer.vue'
import TaskThrottleBadge from '@tap/business/src/components/task-throttle/TaskThrottleBadge.vue'
import TaskThrottleMetricsDialog from '@tap/business/src/components/task-throttle/TaskThrottleMetricsDialog.vue'
import { THROTTLE_METER_VERSION } from '@tap/business/src/components/task-throttle/utils'
import { useHas } from '@tap/business/src/composables/useHas'
import Chart from '@tap/component/src/chart/Chart.vue'
import CountUp from '@tap/component/src/CountUp.vue'
import { useI18n } from '@tap/i18n'
import { calcTimeUnit, calcUnit } from '@tap/shared/src/number'
import dayjs from 'dayjs'
import { ElMessage } from 'element-plus'
import { isNumber } from 'lodash-es'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { STATUS_MAP as DASHBOARD_STATUS_MAP } from './const'
import {
  formatAgentMetricValues,
  getAgentUsagePercent,
  getTopTaskRowKey,
  isRestrictedTopTask,
  TASK_MONITOR_ROUTE_MAP,
  type RawWorkerMetricValues,
  type TopTaskLike,
} from './dashboard-view'

const router = useRouter()
const { t } = useI18n()
const $has = useHas()

const canViewCluster = computed(() => $has('v2_cluster-management_menu'))
const canViewMigrateList = computed(() => $has('v2_data_replication'))
const canViewSyncList = computed(() => $has('v2_data_flow'))

// ── State ──────────────────────────────────────────────
const loading = ref(false)
const lastUpdated = ref(t('dashboard_odh_just_now'))
const dashboardData = ref<TaskDashboardVo | null>(null)
let refreshTimer: ReturnType<typeof setInterval> | null = null
let isRefreshing = false

// API Requests card time range
const apiTimeRange = ref<'5m' | '1h' | '24h'>('1h')

// System Trends time range
type TrendsTimeRange = '5min' | '1h' | '24h' | '7d' | 'custom'
type CustomTrendTimeIssue =
  | 'select_custom_range'
  | 'invalid_custom_range'
  | 'future_range'
  | 'range_over_7_days'
const trendsTimeRange = ref<TrendsTimeRange>('24h')
// Element Plus 把空字符串视为未选择，用非空哨兵值让“全部节点”正常显示为已选项
const ALL_NODES_VALUE = '__all_nodes__'
const customTrendTime = ref<[number, number] | null>(null)
const manualTrendTimeIssue = ref<CustomTrendTimeIssue | null>(null)
const manualTrendTimePending = ref(false)
const selectedPhysicalNodeId = ref(ALL_NODES_VALUE)
const trendNodes = ref<TaskDashboardNodeOption[]>([])
const trendNodeListError = ref(false)
const trendLoading = ref(false)
const trendRequestErrorKey = ref<string | null>(null)
const trendsResult = ref<{
  data: TaskDashboardVo['trends']
  query: TaskDashboardVo['query']
  selectionKey: string
} | null>(null)
let trendRequestId = 0
const browserTimezone =
  Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const trendsTimeRangeOptions = computed(() => [
  { label: t('dashboard_odh_range_5min'), value: '5min' },
  { label: t('dashboard_odh_range_1h'), value: '1h' },
  { label: t('dashboard_odh_range_24h'), value: '24h' },
  { label: t('dashboard_odh_range_7d'), value: '7d' },
  { label: t('dashboard_odh_range_custom'), value: 'custom' },
])
const trendSelectionKey = computed(() => {
  const customRange =
    customTrendTime.value?.map((value) => Math.floor(Number(value) / 1000)) ??
    []
  return JSON.stringify([
    trendsTimeRange.value,
    selectedPhysicalNodeId.value,
    customRange,
  ])
})
const visibleTrendsResult = computed(() => {
  if (
    customTrendTimeIssue.value ||
    trendsResult.value?.selectionKey !== trendSelectionKey.value ||
    trendRequestErrorKey.value === trendSelectionKey.value
  ) {
    return null
  }
  return trendsResult.value
})

// Top Tasks state
const topTaskTab = ref<'lagging' | 'throughput' | 'dataRate'>('lagging')
const topTaskTabOptions = computed(() => [
  { label: t('dashboard_odh_most_lagging'), value: 'lagging' },
  { label: t('dashboard_odh_highest_throughput'), value: 'throughput' },
  { label: t('dashboard_odh_estimated_data_rate'), value: 'dataRate' },
])
const topTaskLimit = ref<5 | 10 | 20>(5)
const topTaskLimitOptions = computed(() => [
  { label: t('dashboard_odh_top_n', [5]), value: 5 },
  { label: t('dashboard_odh_top_n', [10]), value: 10 },
  { label: t('dashboard_odh_top_n', [20]), value: 20 },
])
const dataRateDirection = ref<ThrottleDirection>('OUTPUT')
const dataRateWindow = ref<300 | 3600>(300)
const dataRateDirectionOptions = computed(() => [
  { label: t('dashboard_odh_direction_output'), value: 'OUTPUT' },
  { label: t('dashboard_odh_direction_input'), value: 'INPUT' },
])
const dataRateWindowOptions = computed(() => [
  { label: t('dashboard_odh_window_5m'), value: 300 },
  { label: t('dashboard_odh_window_1h'), value: 3600 },
])
const dataRateRanking = ref<TaskThrottleRankingResponse | null>(null)
const dataRateLoading = ref(false)
const dataRateError = ref(false)
const throttleMetricsDialogVisible = ref(false)
let dataRateRequestSeq = 0

// Cluster / Agent data
interface AgentNode extends ClusterState {
  processId?: string
  runningTaskNum?: { migrate?: number; sync?: number }
}
const agentNodes = ref<AgentNode[]>([])

// ── KPI: Active Tasks ──────────────────────────────────
const activeTasks = computed(() => dashboardData.value?.summary?.activeTasks)

function formatLag(ms: number): string {
  if (!ms || ms <= 0) return '0s'
  if (ms < 1000) return `${ms}ms`
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const remainder = s % 60
  return remainder > 0 ? `${m}m ${remainder}s` : `${m}m`
}

// ── KPI: Total Throughput ──────────────────────────────
const throughput = computed(() => dashboardData.value?.summary?.totalThroughput)

// ── KPI: Connected DBs ────────────────────────────────
const connectedDbs = computed(() => dashboardData.value?.summary?.connectedDbs)

// ── KPI: API Requests ──────────────────────────────────
const apiRequests = computed(() => dashboardData.value?.summary?.apiRequests)

// ── System Trends: ECharts options ─────────────────────
const throughputChartOption = computed(() => {
  const result = visibleTrendsResult.value
  const series = result?.data.throughput
  if (!result || !series) {
    return buildAreaChartOption([], [], [], '#6366f1', '', '')
  }
  const xData = series.ts.map((ts) => formatTrendAxisLabel(ts, result.query))
  return buildAreaChartOption(
    xData,
    series.ts,
    normalizeTrendValues(series.values),
    '#6366f1',
    t('dashboard_odh_throughput_chart'),
    t('dashboard_odh_events_sec'),
  )
})

const apiChartOption = computed(() => {
  const result = visibleTrendsResult.value
  const series = result?.data.apiRequests
  if (!result || !series) {
    return buildLineChartOption([], [], [], '#a855f7', '', '')
  }
  const xData = series.ts.map((ts) => formatTrendAxisLabel(ts, result.query))
  return buildLineChartOption(
    xData,
    series.ts,
    normalizeTrendValues(series.values),
    '#a855f7',
    t('dashboard_odh_api_chart'),
    t('dashboard_odh_requests_sec'),
  )
})

const throughputTrendHasData = computed(() =>
  hasTrendValues(visibleTrendsResult.value?.data.throughput),
)
const apiTrendHasData = computed(() =>
  hasTrendValues(visibleTrendsResult.value?.data.apiRequests),
)
const throughputTrendMessage = computed(() =>
  getTrendSeriesMessage(
    visibleTrendsResult.value?.data.throughput,
    t('dashboard_odh_throughput_chart'),
  ),
)
const apiTrendMessage = computed(() =>
  getTrendSeriesMessage(
    visibleTrendsResult.value?.data.apiRequests,
    t('dashboard_odh_api_chart'),
  ),
)
const customTrendTimeIssue = computed(() =>
  trendsTimeRange.value === 'custom'
    ? manualTrendTimeIssue.value ||
      (manualTrendTimePending.value
        ? 'select_custom_range'
        : getCustomTrendTimeIssue())
    : null,
)
const customTrendTimeMessage = computed(() => {
  switch (customTrendTimeIssue.value) {
    case 'select_custom_range':
      return t('dashboard_odh_trend_select_custom_range')
    case 'invalid_custom_range':
      return t('dashboard_odh_trend_invalid_custom_range')
    case 'future_range':
      return t('dashboard_odh_trend_future_range')
    case 'range_over_7_days':
      return t('dashboard_odh_trend_range_over_7_days')
    default:
      return ''
  }
})

function normalizeTrendValues(
  values: Array<number | null>,
): Array<number | null> {
  return values.map((value) =>
    typeof value === 'number' && Number.isFinite(value)
      ? Number(value.toFixed(2))
      : null,
  )
}

function hasTrendValues(series?: TaskDashboardVo['trends']['throughput']) {
  return Boolean(
    series?.values.some(
      (value) => typeof value === 'number' && Number.isFinite(value),
    ),
  )
}

function getTrendSeriesMessage(
  series: TaskDashboardVo['trends']['throughput'] | undefined,
  seriesName: string,
) {
  if (trendRequestErrorKey.value === trendSelectionKey.value) {
    return t('dashboard_odh_trend_request_failed')
  }
  if (customTrendTimeIssue.value) {
    return customTrendTimeMessage.value
  }
  if (!series) {
    return trendLoading.value
      ? t('dashboard_odh_trend_loading')
      : t('dashboard_odh_no_data_in_range')
  }
  if (series.status === 'component_not_deployed') {
    return t('dashboard_odh_trend_component_not_deployed', {
      component: seriesName,
    })
  }
  if (series.traceability === 'untraceable') {
    return t('dashboard_odh_trend_untraceable')
  }
  if (series.traceability === 'partial' || series.hasUnattributedData) {
    return t('dashboard_odh_trend_partial')
  }
  if (series.coverage === 'partial') {
    return t('dashboard_odh_trend_coverage_partial')
  }
  if (series.coverage === 'unknown') {
    return t('dashboard_odh_trend_coverage_unknown')
  }
  if (series.status === 'no_data' || !hasTrendValues(series)) {
    return t('dashboard_odh_no_data_in_range')
  }
  return ''
}

function getCustomTrendTimeIssue(): CustomTrendTimeIssue | null {
  if (!customTrendTime.value) return 'select_custom_range'
  const [startValue, endValue] = customTrendTime.value
  const startAt = Math.floor(Number(startValue) / 1000)
  const endAt = Math.floor(Number(endValue) / 1000)
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || startAt <= 0) {
    return 'invalid_custom_range'
  }
  if (startAt >= endAt) return 'invalid_custom_range'
  if (endAt > Math.floor(Date.now() / 1000)) return 'future_range'
  if (endAt - startAt > 604800) return 'range_over_7_days'
  return null
}

function formatTrendAxisLabel(
  ts: number,
  query?: TaskDashboardVo['query'],
): string {
  const d = new Date(ts * 1000)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const showDate = Boolean(
    query?.startAt &&
      query.endAt &&
      new Date(query.startAt * 1000).toDateString() !==
        new Date((query.endAt - 1) * 1000).toDateString(),
  )
  const intervalSeconds = query?.intervalSeconds ?? 60
  let time = `${hh}:${mm}`
  if (intervalSeconds < 60) {
    const ss = String(d.getSeconds()).padStart(2, '0')
    time = `${time}:${ss}`
  }
  if (!showDate) return time
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${month}-${day} ${time}`
}

function formatTrendTooltipTime(ts: number): string {
  const dateTime = new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZone: browserTimezone,
  }).format(new Date(ts * 1000))
  return `${dateTime} (${browserTimezone})`
}

function buildTrendTooltipFormatter(
  timestamps: number[],
  seriesName: string,
  unit: string,
) {
  return (params: any) => {
    const items = Array.isArray(params) ? params : [params]
    const index = Number(items[0]?.dataIndex ?? 0)
    const ts = timestamps[index]
    if (typeof ts !== 'number' || !Number.isFinite(ts)) return ''
    const rows = items.map((item) => {
      const value = item.value ?? item.data
      return typeof value === 'number' && Number.isFinite(value)
        ? t('dashboard_odh_trend_tooltip_value', {
            series: seriesName,
            value: value.toFixed(2),
            unit,
          })
        : t('dashboard_odh_trend_tooltip_missing', {
            series: seriesName,
            state: t('dashboard_odh_trend_no_sample'),
          })
    })
    return `${formatTrendTooltipTime(ts)}<br/>${rows.join('<br/>')}`
  }
}

function buildAreaChartOption(
  x: string[],
  timestamps: number[],
  y: Array<number | null>,
  color: string,
  seriesName: string,
  unit: string,
) {
  return {
    backgroundColor: 'transparent',
    grid: { top: 20, right: 16, bottom: 28, left: 50 },
    tooltip: {
      trigger: 'axis',
      formatter: buildTrendTooltipFormatter(timestamps, seriesName, unit),
      backgroundColor: '#fff',
      borderColor: '#e2e8f0',
      borderRadius: 8,
      textStyle: { color: '#334155', fontSize: 12 },
      axisPointer: { type: 'cross', crossStyle: { color: '#94a3b8' } },
    },
    xAxis: {
      type: 'category',
      data: x,
      boundaryGap: false,
      axisLine: { lineStyle: { color: '#e2e8f0' } },
      axisLabel: { color: '#94a3b8', fontSize: 11 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
      axisLabel: { color: '#94a3b8', fontSize: 11 },
    },
    series: [
      {
        type: 'line',
        name: seriesName,
        data: y,
        smooth: false,
        connectNulls: false,
        symbol: 'circle',
        symbolSize: 3,
        lineStyle: { width: 2, color },
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: `${color}33` },
              { offset: 1, color: `${color}05` },
            ],
          },
        },
      },
    ],
  }
}

function buildLineChartOption(
  x: string[],
  timestamps: number[],
  y: Array<number | null>,
  color: string,
  seriesName: string,
  unit: string,
) {
  return {
    backgroundColor: 'transparent',
    grid: { top: 20, right: 16, bottom: 28, left: 50 },
    tooltip: {
      trigger: 'axis',
      formatter: buildTrendTooltipFormatter(timestamps, seriesName, unit),
      backgroundColor: '#fff',
      borderColor: '#e2e8f0',
      borderRadius: 8,
      textStyle: { color: '#334155', fontSize: 12 },
    },
    xAxis: {
      type: 'category',
      data: x,
      boundaryGap: false,
      axisLine: { lineStyle: { color: '#e2e8f0' } },
      axisLabel: { color: '#94a3b8', fontSize: 11 },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
      axisLabel: { color: '#94a3b8', fontSize: 11 },
    },
    series: [
      {
        type: 'line',
        name: seriesName,
        data: y,
        smooth: false,
        connectNulls: false,
        symbol: 'circle',
        symbolSize: 3,
        lineStyle: { width: 2, color },
      },
    ],
  }
}

// ── Top Tasks ──────────────────────────────────────────
const topTasks = computed<TaskDashboardTopTask[]>(() => {
  const tops = dashboardData.value?.tops
  if (!tops) return []
  const list =
    topTaskTab.value === 'lagging'
      ? tops.topLaggingTasks
      : tops.topThroughputTasks
  return (list || []).slice(0, topTaskLimit.value)
})

type RankedTask = TopTaskLike & { taskKind?: string }

function resolveTaskMonitor(task: RankedTask) {
  if (isRestrictedTopTask(task) || !task.taskId) return
  const kind = task.syncType ?? task.taskKind
  const name = kind && TASK_MONITOR_ROUTE_MAP[kind]
  if (!name) return
  const route = router.resolve({ name, params: { id: task.taskId } })
  const code = route.meta.code as string | undefined
  if (code && !$has(code)) return
  return route
}

function goToMonitor(task: RankedTask) {
  const route = resolveTaskMonitor(task)
  if (route) window.open(route.href, '_blank')
}

function taskKindLabel(kind?: string): string {
  if (kind === 'migrate') return t('dashboard_odh_kind_migrate')
  if (kind === 'logCollector') return t('dashboard_odh_kind_logCollector')
  return t('dashboard_odh_kind_sync')
}

function excludedReasonLabel(reason: string): string {
  if (reason === 'COVERAGE_BELOW_90_PERCENT') {
    return t('dashboard_odh_excluded_coverage')
  }
  if (reason === 'CLOCK_UNALIGNED') {
    return t('dashboard_odh_excluded_clock')
  }
  return t('dashboard_odh_excluded_sample')
}

const dataRateItems = computed<TaskThrottleRankingItem[]>(
  () => dataRateRanking.value?.items || [],
)

async function fetchDataRateRanking() {
  const direction = dataRateDirection.value
  const windowSeconds = dataRateWindow.value
  const top = topTaskLimit.value
  const reqId = ++dataRateRequestSeq
  dataRateLoading.value = true
  dataRateError.value = false
  try {
    const res = await getTaskThrottleRanking(
      {
        direction,
        windowSeconds,
        top,
      },
      { skipErrorMessage: true, skipErrorHandler: true, skipAuthExpire: true },
    )
    if (
      reqId !== dataRateRequestSeq ||
      dataRateDirection.value !== direction ||
      dataRateWindow.value !== windowSeconds ||
      topTaskLimit.value !== top
    ) {
      return
    }
    dataRateRanking.value = res
  } catch {
    if (
      reqId === dataRateRequestSeq &&
      dataRateDirection.value === direction &&
      dataRateWindow.value === windowSeconds &&
      topTaskLimit.value === top
    ) {
      dataRateRanking.value = null
      dataRateError.value = true
    }
  } finally {
    if (reqId === dataRateRequestSeq) {
      dataRateLoading.value = false
    }
  }
}

watch([topTaskTab, dataRateDirection, dataRateWindow], () => {
  if (topTaskTab.value === 'dataRate') {
    fetchDataRateRanking()
  }
})

function latencyClass(ms: number): string {
  const s = ms / 1000
  if (s > 60) return 'badge--red'
  if (s > 10) return 'badge--amber'
  return 'badge--green'
}

function formatLatency(ms: number): string {
  if (!ms || ms <= 0) return '0s'
  const s = Math.floor(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const remainder = s % 60
  return remainder > 0 ? `${m}m ${remainder}s` : `${m}m`
}

function formatThroughput(n: number): string {
  if (!n && n !== 0) return '0/s'
  return `${n.toLocaleString()}/s`
}

// ── Agent Cluster ──────────────────────────────────────
function getAgentStatus(node: AgentNode) {
  if (node.status === 'running') return 'online'
  if (node.status === 'stopped') return 'offline'
  return 'warning'
}

function getCpuUsage(node: AgentNode): number | null {
  return getAgentUsagePercent(node, 'CpuUsage')
}

function getMemUsage(node: AgentNode): number | null {
  return getAgentUsagePercent(node, 'HeapMemoryUsage')
}

function usageBarColor(pct: number) {
  if (pct > 80) return '#ef4444'
  if (pct > 60) return '#f59e0b'
  return '#22c55e'
}

function navigateToTaskList(node: AgentNode, syncType: 'migrate' | 'sync') {
  if (!node.processId) return
  if (syncType === 'migrate' && !canViewMigrateList.value) return
  if (syncType === 'sync' && !canViewSyncList.value) return
  const routeName = syncType === 'migrate' ? 'migrateList' : 'dataflowList'
  router.push({
    name: routeName,
    query: { agentId: node.processId, status: 'running' },
  })
}

function getStatusLabel(type: string) {
  return (DASHBOARD_STATUS_MAP as any)[type] || '-'
}

// ── Helpers ────────────────────────────────────────────
function rangeToTimeParams(range: string): {
  type: 'minute' | 'hours' | 'days'
} {
  if (range === '5m' || range === '5min') return { type: 'minute' }
  if (range === '1h') return { type: 'hours' }
  return { type: 'days' }
}

function getTrendRequestParams(): TaskDashboardParams | null {
  const params: TaskDashboardParams = {
    dashboardType: 'trends',
    trendSchemaVersion: 2,
  }
  if (selectedPhysicalNodeId.value !== ALL_NODES_VALUE) {
    params.physicalNodeId = selectedPhysicalNodeId.value
  }

  if (trendsTimeRange.value === '5min') {
    params.type = 'minute'
    return params
  }
  if (trendsTimeRange.value === '1h') {
    params.type = 'hours'
    return params
  }
  if (trendsTimeRange.value === '24h') {
    params.type = 'days'
    return params
  }

  if (trendsTimeRange.value === '7d') {
    params.type = 'range'
    params.endAt = Math.floor(Date.now() / 1000)
    params.startAt = params.endAt - 604800
    return params
  }

  if (!customTrendTime.value || customTrendTimeIssue.value) return null
  params.type = 'range'
  params.startAt = Math.floor(Number(customTrendTime.value[0]) / 1000)
  params.endAt = Math.floor(Number(customTrendTime.value[1]) / 1000)
  return params
}

function invalidateTrendRequest() {
  trendRequestId += 1
  trendLoading.value = false
  trendRequestErrorKey.value = null
  trendsResult.value = null
}

async function fetchTrends() {
  const selectionKey = trendSelectionKey.value
  const params = getTrendRequestParams()
  if (!params) {
    invalidateTrendRequest()
    return
  }

  const requestId = ++trendRequestId
  trendLoading.value = true
  trendRequestErrorKey.value = null
  try {
    const result = await fetchTaskDashboard(params)
    if (
      requestId !== trendRequestId ||
      selectionKey !== trendSelectionKey.value
    ) {
      return
    }
    if (!result?.trends || !result.query) {
      trendRequestErrorKey.value = selectionKey
      return
    }
    trendsResult.value = {
      data: result.trends,
      query: result.query,
      selectionKey,
    }
  } catch {
    if (
      requestId === trendRequestId &&
      selectionKey === trendSelectionKey.value
    ) {
      trendRequestErrorKey.value = selectionKey
    }
  } finally {
    if (requestId === trendRequestId) trendLoading.value = false
  }
}

function getTrendNodeLabel(node: TaskDashboardNodeOption) {
  const statusKey =
    node.status === 'running'
      ? 'dashboard_odh_node_online'
      : 'dashboard_odh_node_offline'
  return `${node.label} (${t(statusKey)})`
}

async function fetchTrendNodes() {
  try {
    const response = await fetchTaskDashboardNodes()
    if (!Array.isArray(response)) throw new Error('Invalid trend node response')
    const nodes = [...response]
    if (
      selectedPhysicalNodeId.value !== ALL_NODES_VALUE &&
      !nodes.some(
        (node) => node.physicalNodeId === selectedPhysicalNodeId.value,
      )
    ) {
      const previousNode = trendNodes.value.find(
        (node) => node.physicalNodeId === selectedPhysicalNodeId.value,
      )
      nodes.push(
        previousNode ?? {
          physicalNodeId: selectedPhysicalNodeId.value,
          label: selectedPhysicalNodeId.value,
          status: 'offline',
          engineDeployed: false,
          apiServerDeployed: false,
        },
      )
    }
    trendNodes.value = nodes
    trendNodeListError.value = false
  } catch {
    trendNodeListError.value = true
  }
}

function onTrendsTimeChange() {
  if (trendsTimeRange.value === 'custom' && customTrendTimeIssue.value) {
    invalidateTrendRequest()
    return
  }
  return fetchTrends()
}

function onTrendNodeChange() {
  return fetchTrends()
}

function onManualTrendInput() {
  manualTrendTimeIssue.value = null
  manualTrendTimePending.value = true
  invalidateTrendRequest()
}

function onManualTrendKeydown(event: KeyboardEvent) {
  if (event.key !== 'Enter') return
  const inputs = (event.currentTarget as HTMLElement).querySelectorAll('input')
  if (inputs.length !== 2) return
  const [startText, endText] = Array.from(inputs, (input) => input.value.trim())
  let issue: CustomTrendTimeIssue | null = null
  if (!startText || !endText) {
    issue = 'select_custom_range'
  } else {
    const format = 'YYYY-MM-DD HH:mm:ss'
    const start = dayjs(startText)
    const end = dayjs(endText)
    if (
      !start.isValid() ||
      !end.isValid() ||
      start.format(format) !== startText ||
      end.format(format) !== endText ||
      !start.isBefore(end)
    ) {
      issue = 'invalid_custom_range'
    } else if (end.valueOf() > Date.now()) {
      issue = 'future_range'
    } else if (end.valueOf() - start.valueOf() > 604800000) {
      issue = 'range_over_7_days'
    }
  }
  if (issue) {
    event.preventDefault()
    event.stopPropagation()
    manualTrendTimeIssue.value = issue
    invalidateTrendRequest()
    ElMessage.warning(customTrendTimeMessage.value)
  } else {
    manualTrendTimeIssue.value = null
    // The picker does not emit change when the user restores the committed range.
    if (
      customTrendTime.value?.every(
        (value, index) =>
          dayjs(Number(value)).format('YYYY-MM-DD HH:mm:ss') ===
          [startText, endText][index],
      )
    ) {
      return onCustomTrendTimeChange()
    }
  }
}

function onCustomTrendTimeChange() {
  manualTrendTimeIssue.value = null
  manualTrendTimePending.value = false
  if (customTrendTimeIssue.value) {
    ElMessage.warning(customTrendTimeMessage.value)
    invalidateTrendRequest()
    return
  }
  return fetchTrends()
}

function disableFutureTrendDate(time: Date) {
  return time.getTime() > Date.now()
}

// ── Data fetching ──────────────────────────────────────
async function fetchClusterData() {
  const clusterData = await fetchClusterStates({ type: 'dashboard' }).catch(
    () => null,
  )
  if (!clusterData) return

  const processIds: string[] = []
  const items: AgentNode[] = (clusterData?.items || []).map((item: any) => {
    const node: AgentNode = { ...item }
    if (node.status !== 'running') {
      for (const svc of ['management', 'engine', 'apiServer'] as const) {
        if ((node as any)[svc]) {
          ;(node as any)[svc].status = 'stopped'
          ;(node as any)[svc].serviceStatus = 'stopped'
        }
      }
    }
    if (node.systemInfo?.process_id) {
      node.processId = node.systemInfo.process_id
      processIds.push(node.systemInfo.process_id)
    }
    return node
  })

  if (processIds.length > 0) {
    try {
      const [workerResponse, processData] = await Promise.all([
        fetchWorkers({
          where: { process_id: { inq: processIds }, worker_type: 'connector' },
        }).catch(() => null),
        getProcessInfo(processIds).catch(() => null),
      ])

      const rawMetricMap: Record<string, RawWorkerMetricValues> = {}
      if (workerResponse?.items?.length) {
        for (const w of workerResponse.items) {
          if (w.metricValues && (w as any).process_id) {
            rawMetricMap[(w as any).process_id] =
              w.metricValues as RawWorkerMetricValues
          }
        }
      }

      for (const node of items) {
        if (node.processId) {
          node.metricValues = formatAgentMetricValues(
            node,
            rawMetricMap[node.processId],
          )
          if (processData && (processData as any)[node.processId]) {
            node.runningTaskNum = (processData as any)[
              node.processId
            ].runningTaskNum
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  agentNodes.value = items
}

async function fetchDashboardData() {
  loading.value = true
  try {
    await refreshAll()
    lastUpdated.value = new Date().toLocaleTimeString()
  } finally {
    loading.value = false
  }
}

// ── Partial fetchers (only re-fetch the changed section) ──
async function fetchPartial(
  dashboardType: string,
  range: string,
  top?: number,
) {
  try {
    const result = await fetchTaskDashboard({
      ...rangeToTimeParams(range),
      dashboardType,
      ...(top != null ? { top } : {}),
    })
    if (!result) return
    // Merge partial result into existing data
    const prev = dashboardData.value
    if (!prev) {
      dashboardData.value = result
      return
    }
    switch (dashboardType) {
      case 'activeTasks':
        if (result.summary?.activeTasks) {
          prev.summary.activeTasks = result.summary.activeTasks
        }
        break
      case 'totalThroughput':
        if (result.summary?.totalThroughput) {
          prev.summary.totalThroughput = result.summary.totalThroughput
        }
        break
      case 'connectedDbs':
        if (result.summary?.connectedDbs) {
          prev.summary.connectedDbs = result.summary.connectedDbs
        }
        break
      case 'apiRequests':
        if (result.summary?.apiRequests) {
          prev.summary.apiRequests = result.summary.apiRequests
        }
        break
      case 'tops':
        if (result.tops) {
          prev.tops = result.tops
        }
        break
    }
  } catch {
    /* ignore */
  }
}

function onApiTimeRangeChange() {
  fetchPartial('apiRequests', apiTimeRange.value)
}

function onTopTaskLimitChange() {
  fetchPartial('tops', trendsTimeRange.value, topTaskLimit.value)
  if (topTaskTab.value === 'dataRate') {
    fetchDataRateRanking()
  }
}

// ── Navigation ─────────────────────────────────────────
function navigateToCluster() {
  if (!canViewCluster.value) return
  router.push({ name: 'clusterManagement' })
}

function formatNum(val: any) {
  if (isNumber(val)) return val.toFixed(2)
  return val
}

// ── Refresh ────────────────────────────────────────────
async function refreshAll() {
  if (isRefreshing) return
  isRefreshing = true
  try {
    await Promise.all([
      fetchPartial('activeTasks', trendsTimeRange.value),
      fetchPartial('totalThroughput', trendsTimeRange.value),
      fetchPartial('connectedDbs', trendsTimeRange.value),
      fetchPartial('apiRequests', apiTimeRange.value),
      fetchTrends(),
      fetchTrendNodes(),
      fetchPartial('tops', trendsTimeRange.value, topTaskLimit.value),
      topTaskTab.value === 'dataRate'
        ? fetchDataRateRanking()
        : Promise.resolve(),
      fetchClusterData(),
    ])
  } finally {
    isRefreshing = false
  }
}

// ── Lifecycle ──────────────────────────────────────────
onMounted(() => {
  fetchDashboardData()
  refreshTimer = setInterval(() => withPassiveAsync(refreshAll), 60_000)
})

onBeforeUnmount(() => {
  trendRequestId += 1
  dataRateRequestSeq += 1
  if (refreshTimer) clearInterval(refreshTimer)
})
</script>

<template>
  <PageContainer hide-header mode="blank">
    <section class="dashboard h-100 overflow-auto">
      <div class="dashboard__container">
        <!-- ═══ Header ═══ -->
        <!-- <div class="flex justify-content-between align-items-center mb-6">
          <h1 class="dashboard__title m-0">ODH Operations Dashboard</h1>
          <span class="text-secondary fs-7"
            >Last updated: {{ lastUpdated }}</span
          >
        </div> -->

        <!-- ═══ KPI Cards (4 columns) ═══ -->
        <div class="grid grid-cols-4 gap-5 mb-6">
          <!-- 1) Active Tasks -->
          <div class="dashboard__card bg-card p-5">
            <div class="flex justify-content-between align-items-start mb-3">
              <span class="fs-7 lh-6 text-secondary fw-sub">{{
                t('dashboard_odh_active_tasks')
              }}</span>
              <div class="p-2 bg-gray-50 rounded-lg mt-n2">
                <el-icon size="20" class="text-blue-500 align-top">
                  <i-lucide-activity />
                </el-icon>
              </div>
            </div>
            <div class="din-font fs-2 font-semibold lh-1 mb-4">
              <CountUp :end-val="activeTasks?.total ?? 0" :duration="2" />
            </div>
            <div class="flex flex-wrap gap-2">
              <span class="dashboard__tag dashboard__tag--emerald"
                >{{ t('dashboard_odh_running') }}
                {{ activeTasks?.running ?? 0 }}</span
              >
              <span class="dashboard__tag dashboard__tag--red"
                >{{ t('dashboard_odh_error') }}
                {{ activeTasks?.error ?? 0 }}</span
              >
              <span class="dashboard__tag dashboard__tag--slate"
                >{{ t('dashboard_odh_max_lag') }}
                {{ formatLag(activeTasks?.maxLag ?? 0) }}</span
              >
              <span class="dashboard__tag dashboard__tag--slate"
                >{{ t('dashboard_odh_min_lag') }}
                {{ formatLag(activeTasks?.minLag ?? 0) }}</span
              >
            </div>
          </div>

          <!-- 2) Total Throughput -->
          <div class="dashboard__card bg-card p-5">
            <div class="flex justify-content-between align-items-start mb-3">
              <span class="fs-7 lh-6 text-secondary fw-sub">{{
                t('dashboard_odh_total_throughput')
              }}</span>
              <div class="p-2 bg-gray-50 rounded-lg mt-n2">
                <el-icon class="text-indigo-500 align-top" size="20">
                  <i-lucide-trending-up />
                </el-icon>
              </div>
            </div>
            <div class="din-font lh-1 mb-1">
              <CountUp
                class="fs-2 font-semibold"
                :end-val="throughput?.current ?? 0"
                :duration="2"
                :decimals="2"
              />
              <span class="fs-7 text-secondary ml-1">{{
                t('dashboard_odh_events_sec')
              }}</span>
            </div>
            <div class="flex flex-wrap gap-2 mt-3">
              <span class="dashboard__tag dashboard__tag--amber"
                >{{ t('dashboard_odh_peak') }}
                {{ (throughput?.peak ?? 0).toFixed(2) }}</span
              >
              <span class="dashboard__tag dashboard__tag--indigo"
                >{{ t('dashboard_odh_data') }}
                {{
                  calcUnit(Number((throughput?.dataRate ?? 0).toFixed(2)), 'b')
                }}/s</span
              >
            </div>
            <p
              v-if="throughput?.changeRate"
              class="fs-7 mt-3 mb-0"
              :class="
                throughput.changeRate > 0 ? 'text-success' : 'text-danger'
              "
            >
              {{ throughput.changeRate > 0 ? '+' : ''
              }}{{ throughput.changeRate.toFixed(2) }}%
              {{ t('dashboard_odh_vs_last_hour') }}
            </p>
          </div>

          <!-- 3) Connected DBs -->
          <div class="dashboard__card bg-card p-5">
            <div class="flex justify-content-between align-items-start mb-3">
              <span class="fs-7 lh-6 text-secondary fw-sub">{{
                t('dashboard_odh_connected_dbs')
              }}</span>
              <div class="p-2 bg-gray-50 rounded-lg mt-n2">
                <el-icon class="text-teal-500 align-top" size="20">
                  <i-lucide-database />
                </el-icon>
              </div>
            </div>
            <div class="din-font lh-1 mb-1">
              <CountUp
                class="fs-2 font-semibold"
                :end-val="connectedDbs?.total ?? 0"
                :duration="2"
              />
              <span class="fs-7 text-secondary ml-1">{{
                t('dashboard_odh_sources')
              }}</span>
            </div>
            <div class="flex flex-wrap gap-2 mt-3">
              <span
                v-for="db in (connectedDbs?.items || []).slice(0, 3)"
                :key="db.id"
                class="dashboard__tag dashboard__tag--blue break-all"
                >{{ db.name }}
                <strong
                  >{{ db.tableCount }} {{ t('dashboard_odh_tbls') }}</strong
                ></span
              >
            </div>
          </div>

          <!-- 4) API Requests -->
          <div class="dashboard__card bg-card p-5">
            <div class="flex justify-content-between align-items-start mb-3">
              <div class="flex align-items-center gap-2">
                <span class="fs-7 lh-6 text-secondary fw-sub">{{
                  t('dashboard_odh_api_requests')
                }}</span>
                <el-segmented
                  v-model="apiTimeRange"
                  :options="['5m', '1h', '24h']"
                  size="small"
                  @change="onApiTimeRangeChange"
                />
              </div>
              <div class="p-2 bg-gray-50 rounded-lg mt-n2">
                <el-icon class="text-purple-500 align-top" size="20">
                  <i-lucide-server />
                </el-icon>
              </div>
            </div>
            <div class="din-font fs-2 font-semibold lh-1 mb-4">
              <CountUp :end-val="apiRequests?.total ?? 0" :duration="2" />
            </div>
            <div class="flex flex-wrap gap-2">
              <span class="dashboard__tag dashboard__tag--red"
                >{{ t('dashboard_odh_failed') }}
                {{ apiRequests?.failed ?? 0 }}</span
              >
              <span class="dashboard__tag dashboard__tag--amber"
                >{{ t('dashboard_odh_rate') }}
                {{ formatNum(apiRequests?.errorRate ?? 0) }}%</span
              >
              <span class="dashboard__tag dashboard__tag--indigo"
                >{{ t('dashboard_odh_avg_time') }}
                {{ calcTimeUnit(apiRequests?.avgTime ?? 0) }}</span
              >
            </div>
          </div>
        </div>

        <!-- ═══ System Trends ═══ -->
        <div class="dashboard__card bg-card p-5 mb-6">
          <div
            class="flex justify-content-between align-items-center gap-3 flex-wrap mb-4"
          >
            <h2 class="fs-5 lh-6 font-semibold m-0">
              {{ t('dashboard_odh_system_trends') }}
            </h2>
            <div class="flex align-items-center gap-3 flex-wrap">
              <el-select
                v-model="selectedPhysicalNodeId"
                size="small"
                style="width: 220px"
                @change="onTrendNodeChange"
              >
                <el-option
                  :label="t('dashboard_odh_all_nodes')"
                  :value="ALL_NODES_VALUE"
                />
                <el-option
                  v-for="node in trendNodes"
                  :key="node.physicalNodeId"
                  :label="getTrendNodeLabel(node)"
                  :value="node.physicalNodeId"
                />
              </el-select>
              <el-segmented
                v-model="trendsTimeRange"
                :options="trendsTimeRangeOptions"
                size="small"
                @change="onTrendsTimeChange"
              />
            </div>
          </div>
          <div
            v-if="trendsTimeRange === 'custom'"
            class="flex align-items-center justify-content-end gap-3 flex-wrap mb-5"
          >
            <div
              @keydown.capture="onManualTrendKeydown"
              @input.capture="onManualTrendInput"
            >
              <el-date-picker
                v-model="customTrendTime"
                type="datetimerange"
                :range-separator="t('dashboard_odh_time_range_to')"
                :start-placeholder="t('dashboard_odh_start_time')"
                :end-placeholder="t('dashboard_odh_end_time')"
                :disabled-date="disableFutureTrendDate"
                format="YYYY-MM-DD HH:mm:ss"
                value-format="x"
                size="small"
                style="width: 380px"
                @change="onCustomTrendTimeChange"
              />
            </div>
          </div>
          <p v-if="customTrendTimeIssue" class="dashboard__trend-notice mb-4">
            {{ customTrendTimeMessage }}
          </p>
          <p v-if="trendNodeListError" class="dashboard__trend-notice mb-4">
            {{ t('dashboard_odh_node_list_refresh_failed') }}
          </p>
          <div class="grid grid-cols-2 gap-6">
            <div>
              <p class="fs-7 text-secondary mb-3 mt-0">
                {{ t('dashboard_odh_throughput_chart') }}
              </p>
              <p
                v-if="throughputTrendHasData && throughputTrendMessage"
                class="dashboard__trend-notice mb-2"
              >
                {{ throughputTrendMessage }}
              </p>
              <div class="dashboard__trend-chart">
                <Chart
                  v-if="throughputTrendHasData"
                  type="line"
                  :extend="throughputChartOption"
                />
                <div
                  v-else
                  class="flex align-items-center justify-content-center h-100 text-secondary fs-7"
                >
                  {{ throughputTrendMessage }}
                </div>
              </div>
            </div>
            <div>
              <p class="fs-7 text-secondary mb-3 mt-0">
                {{ t('dashboard_odh_api_chart') }}
              </p>
              <p
                v-if="apiTrendHasData && apiTrendMessage"
                class="dashboard__trend-notice mb-2"
              >
                {{ apiTrendMessage }}
              </p>
              <div class="dashboard__trend-chart">
                <Chart
                  v-if="apiTrendHasData"
                  type="line"
                  :extend="apiChartOption"
                />
                <div
                  v-else
                  class="flex align-items-center justify-content-center h-100 text-secondary fs-7"
                >
                  {{ apiTrendMessage }}
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- ═══ Top Tasks ═══ -->
        <div class="dashboard__card bg-card p-5 mb-6">
          <div
            class="flex justify-content-between align-items-center mb-4 flex-wrap gap-3"
          >
            <div class="flex align-items-center gap-3 flex-wrap">
              <h2 class="fs-5 font-semibold m-0">
                {{ t('dashboard_odh_top_tasks') }}
              </h2>
              <el-segmented
                v-model="topTaskTab"
                :options="topTaskTabOptions"
                size="small"
              />
              <template v-if="topTaskTab === 'dataRate'">
                <el-segmented
                  v-model="dataRateDirection"
                  :options="dataRateDirectionOptions"
                  size="small"
                />
                <el-segmented
                  v-model="dataRateWindow"
                  :options="dataRateWindowOptions"
                  size="small"
                />
              </template>
            </div>
            <el-segmented
              v-model="topTaskLimit"
              :options="topTaskLimitOptions"
              size="small"
              @change="onTopTaskLimitChange"
            />
          </div>

          <template v-if="topTaskTab === 'dataRate'">
            <div v-loading="dataRateLoading">
              <div v-if="dataRateItems.length" class="dashboard__table-wrap">
                <table class="dashboard__table w-100">
                  <thead>
                    <tr>
                      <th class="text-start">#</th>
                      <th class="text-start">
                        {{ t('dashboard_odh_task_name') }}
                      </th>
                      <th class="text-start">
                        {{ t('dashboard_odh_task_type') }}
                      </th>
                      <th class="text-end">
                        {{ t('dashboard_odh_estimated_data_rate') }}
                      </th>
                      <th class="text-end">
                        {{ t('dashboard_odh_coverage') }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(item, idx) in dataRateItems"
                      :key="getTopTaskRowKey(item, idx)"
                    >
                      <td class="text-secondary">{{ idx + 1 }}</td>
                      <td class="font-semibold">
                        <div class="inline-flex align-center gap-2 flex-wrap">
                          <span
                            v-if="isRestrictedTopTask(item)"
                            class="text-secondary"
                            >{{ t('dashboard_odh_restricted_task') }}</span
                          >
                          <a
                            v-else-if="resolveTaskMonitor(item)"
                            class="color-primary cursor-pointer text-decoration-none"
                            @click="goToMonitor(item)"
                            >{{ item.taskName }}</a
                          >
                          <span v-else>{{ item.taskName }}</span>
                          <TaskThrottleBadge
                            v-if="item.liveStatus"
                            :task-status="
                              item.liveStatus?.throttlingActive ||
                              item.liveStatus?.statusUnknown
                                ? 'running'
                                : ''
                            "
                            :live-status="item.liveStatus"
                            compact
                          />
                        </div>
                      </td>
                      <td class="text-secondary">
                        {{ taskKindLabel(item.taskKind) }}
                      </td>
                      <td class="text-end font-mono">
                        {{
                          `${Number(item.estimatedMbPerSec ?? 0).toFixed(3)} MB/s`
                        }}
                      </td>
                      <td class="text-end font-mono">
                        {{ `${Math.round((item.coverageRatio ?? 0) * 100)}%` }}
                        <span
                          v-if="Number(item.estimatedMbPerSec ?? 0) === 0"
                          class="text-secondary fs-8 ml-1"
                        >
                          · {{ t('dashboard_odh_valid_zero') }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <el-alert
                v-else-if="dataRateError"
                type="error"
                :closable="false"
                show-icon
                class="my-2"
              >
                <div class="flex align-center justify-content-between gap-2">
                  <span>{{ t('dashboard_odh_trend_request_failed') }}</span>
                  <el-button
                    size="small"
                    type="primary"
                    link
                    @click="fetchDataRateRanking"
                  >
                    {{ t('public_button_refresh') }}
                  </el-button>
                </div>
              </el-alert>
              <el-empty
                v-else
                :description="t('dashboard_odh_no_task_data')"
                :image-size="60"
              />
              <div
                class="mt-3 flex justify-content-between align-items-center gap-2 flex-wrap fs-8 text-secondary"
              >
                <span>
                  {{
                    t('dashboard_odh_data_rate_rule', {
                      version:
                        dataRateRanking?.meterVersion || THROTTLE_METER_VERSION,
                      pct: Math.round(
                        (dataRateRanking?.minCoverageRatio ?? 0.9) * 100,
                      ),
                    })
                  }}
                </span>
                <el-button
                  text
                  type="primary"
                  size="small"
                  class="p-0 h-auto"
                  @click="throttleMetricsDialogVisible = true"
                >
                  {{ t('packages_business_task_throttle_metrics_btn') }}
                </el-button>
              </div>
              <TaskThrottleMetricsDialog
                v-model="throttleMetricsDialogVisible"
              />
              <el-collapse
                v-if="dataRateRanking?.excluded?.length"
                class="mt-2"
              >
                <el-collapse-item
                  name="excluded"
                  :title="
                    t('dashboard_odh_data_rate_excluded_title', {
                      count: dataRateRanking.excluded.length,
                    })
                  "
                >
                  <div class="flex flex-column gap-1 fs-8 text-secondary">
                    <div
                      v-for="(ex, idx) in dataRateRanking.excluded"
                      :key="getTopTaskRowKey(ex, idx)"
                      class="flex justify-content-between"
                    >
                      <span
                        v-if="isRestrictedTopTask(ex)"
                        class="text-secondary"
                        >{{ t('dashboard_odh_restricted_task') }}</span
                      >
                      <a
                        v-else-if="resolveTaskMonitor(ex)"
                        class="color-primary cursor-pointer text-decoration-none"
                        @click="goToMonitor(ex)"
                        >{{ ex.taskName || ex.taskId }}</a
                      >
                      <span v-else>{{ ex.taskName || ex.taskId }}</span>
                      <span>
                        {{ excludedReasonLabel(ex.reason) }} ({{
                          `${Math.round((ex.coverageRatio ?? 0) * 100)}%`
                        }})
                      </span>
                    </div>
                  </div>
                </el-collapse-item>
              </el-collapse>
            </div>
          </template>
          <template v-else>
            <div v-if="topTasks.length" class="dashboard__table-wrap">
              <table class="dashboard__table w-100">
                <thead>
                  <tr>
                    <th class="text-start">#</th>
                    <th class="text-start">
                      {{ t('dashboard_odh_task_name') }}
                    </th>
                    <th class="text-end">{{ t('dashboard_odh_latency') }}</th>
                    <th class="text-end">
                      {{ t('dashboard_odh_throughput') }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="(task, idx) in topTasks"
                    :key="getTopTaskRowKey(task, idx)"
                  >
                    <td class="text-secondary">{{ idx + 1 }}</td>
                    <td class="font-semibold">
                      <span
                        v-if="isRestrictedTopTask(task)"
                        class="text-secondary"
                        >{{ t('dashboard_odh_restricted_task') }}</span
                      >
                      <a
                        v-else-if="resolveTaskMonitor(task)"
                        class="color-primary cursor-pointer text-decoration-none"
                        @click="goToMonitor(task)"
                        >{{ task.taskName }}</a
                      >
                      <span v-else>{{ task.taskName }}</span>
                    </td>
                    <td class="text-end">
                      <span
                        class="dashboard__badge"
                        :class="latencyClass(task.latency ?? 0)"
                        >{{ calcTimeUnit(task.latency ?? 0) }}</span
                      >
                    </td>
                    <td class="text-end font-mono">
                      {{ formatThroughput(task.throughput ?? 0) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <el-empty
              v-else
              :description="t('dashboard_odh_no_task_data')"
              :image-size="60"
            />
          </template>
        </div>

        <!-- ═══ Agent Cluster Status ═══ -->
        <div class="dashboard__card bg-card p-5">
          <div class="flex justify-content-between align-items-center mb-4">
            <h2 class="fs-5 font-semibold m-0">
              {{ t('dashboard_odh_agent_cluster') }}
            </h2>
            <el-tag type="primary" size="small" round>
              {{ t('dashboard_odh_nodes_total', [agentNodes.length]) }}
            </el-tag>
          </div>

          <div v-if="agentNodes.length" class="dashboard__table-wrap">
            <table class="dashboard__table w-100">
              <thead>
                <tr>
                  <th class="text-start">
                    {{ t('dashboard_odh_agent_name') }}
                  </th>
                  <th class="text-start">{{ t('dashboard_odh_status') }}</th>
                  <th class="text-start">{{ t('dashboard_odh_cpu_usage') }}</th>
                  <th class="text-start">
                    {{ t('dashboard_odh_memory_usage') }}
                  </th>
                  <th class="text-end">
                    {{ t('public_task_type_migrate') }}
                  </th>
                  <th class="text-end">
                    {{ t('public_task_type_sync') }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="node in agentNodes"
                  :key="node.id"
                  :class="{ 'cursor-pointer': canViewCluster }"
                  @click="navigateToCluster"
                >
                  <td>
                    <div class="flex align-items-center gap-2">
                      <i-lucide-server
                        class="text-secondary"
                        style="width: 16px; height: 16px"
                      />
                      <span class="font-semibold">{{
                        node.agentName || node.systemInfo?.hostname || '-'
                      }}</span>
                    </div>
                  </td>
                  <td>
                    <span
                      class="dashboard__status-badge"
                      :class="`dashboard__status-badge--${getAgentStatus(node)}`"
                    >
                      <i-lucide-check-circle
                        v-if="getAgentStatus(node) === 'online'"
                        style="width: 14px; height: 14px"
                      />
                      <i-lucide-alert-triangle
                        v-else-if="getAgentStatus(node) === 'warning'"
                        style="width: 14px; height: 14px"
                      />
                      <i-lucide-x-circle
                        v-else
                        style="width: 14px; height: 14px"
                      />
                      {{ getStatusLabel(node.status) }}
                    </span>
                  </td>
                  <td>
                    <div
                      v-if="getCpuUsage(node) !== null"
                      class="flex align-items-center gap-2"
                    >
                      <span class="fs-7 font-semibold" style="min-width: 36px"
                        >{{ getCpuUsage(node) }}%</span
                      >
                      <div class="dashboard__usage-bar">
                        <div
                          class="dashboard__usage-bar-fill"
                          :style="{
                            width: `${Math.min(getCpuUsage(node) ?? 0, 100)}%`,
                            backgroundColor: usageBarColor(
                              getCpuUsage(node) ?? 0,
                            ),
                          }"
                        />
                      </div>
                    </div>
                    <span v-else class="text-secondary">-</span>
                  </td>
                  <td>
                    <div
                      v-if="getMemUsage(node) !== null"
                      class="flex align-items-center gap-2"
                    >
                      <span class="fs-7 font-semibold" style="min-width: 36px"
                        >{{ getMemUsage(node) }}%</span
                      >
                      <div class="dashboard__usage-bar">
                        <div
                          class="dashboard__usage-bar-fill"
                          :style="{
                            width: `${Math.min(getMemUsage(node) ?? 0, 100)}%`,
                            backgroundColor: usageBarColor(
                              getMemUsage(node) ?? 0,
                            ),
                          }"
                        />
                      </div>
                    </div>
                    <span v-else class="text-secondary">-</span>
                  </td>
                  <td class="text-end font-mono font-semibold">
                    <el-button
                      v-if="
                        canViewMigrateList &&
                        node.runningTaskNum?.migrate &&
                        node.runningTaskNum?.migrate > 0
                      "
                      type="primary"
                      plain
                      round
                      size="small"
                      @click.stop="navigateToTaskList(node, 'migrate')"
                    >
                      <span class="font-mono font-semibold">
                        {{ node.runningTaskNum?.migrate || 0 }}
                      </span>
                    </el-button>
                    <span
                      v-else-if="
                        node.runningTaskNum?.migrate &&
                        node.runningTaskNum?.migrate > 0
                      "
                      class="font-mono font-semibold"
                    >
                      {{ node.runningTaskNum.migrate }}
                    </span>
                    <span v-else>-</span>
                  </td>
                  <td class="text-end font-mono font-semibold">
                    <el-button
                      v-if="
                        canViewSyncList && (node.runningTaskNum?.sync ?? 0) > 0
                      "
                      type="primary"
                      plain
                      round
                      size="small"
                      @click.stop="navigateToTaskList(node, 'sync')"
                    >
                      <span class="font-mono font-semibold">
                        {{ node.runningTaskNum?.sync || 0 }}
                      </span>
                    </el-button>
                    <span
                      v-else-if="(node.runningTaskNum?.sync ?? 0) > 0"
                      class="font-mono font-semibold"
                    >
                      {{ node.runningTaskNum?.sync }}
                    </span>
                    <span v-else>-</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <el-empty
            v-else
            :description="t('dashboard_odh_no_agents')"
            :image-size="60"
          />
        </div>
      </div>
    </section>
  </PageContainer>
</template>

<style lang="scss" scoped>
.dashboard {
  &__title {
    font-size: 1.5rem;
    font-weight: 600;
    color: #0f172a;
  }

  // ── Cards ──────────────────────────────────────────────
  &__card {
    border-radius: 0.75rem;
    // border: 1px solid #f1f5f9;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    transition: box-shadow 0.2s ease;

    &:hover {
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
    }
  }

  &__card-icon {
    width: 20px;
    height: 20px;
    opacity: 0.7;
  }

  // ── Tags (KPI sub-metrics) ─────────────────────────────
  &__tag {
    display: inline-block;
    padding: 0.125rem 0.625rem;
    border-radius: 0.375rem;
    font-size: 0.75rem;
    font-weight: 500;
    line-height: 1.5;
    border: 1px solid transparent;

    &--emerald {
      color: #065f46;
      background-color: #ecfdf5;
      border-color: #a7f3d0;
    }

    &--red {
      color: #991b1b;
      background-color: #fef2f2;
      border-color: #fecaca;
    }

    &--amber {
      color: #92400e;
      background-color: #fffbeb;
      border-color: #fde68a;
    }

    &--slate {
      color: #475569;
      background-color: #f8fafc;
      border-color: #e2e8f0;
    }

    &--blue {
      color: #1e40af;
      background-color: #eff6ff;
      border-color: #bfdbfe;
    }

    &--indigo {
      color: #3730a3;
      background-color: #eef2ff;
      border-color: #c7d2fe;
    }
  }

  // ── Latency badges ─────────────────────────────────────
  &__badge {
    display: inline-block;
    padding: 0.125rem 0.5rem;
    border-radius: 0.25rem;
    font-size: 0.75rem;
    font-weight: 500;
  }

  // ── Nodes badge ────────────────────────────────────────
  &__nodes-badge {
    display: inline-block;
    padding: 0.125rem 0.625rem;
    border-radius: 9999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: #1e40af;
    background-color: #eff6ff;
  }

  // ── Trend charts ───────────────────────────────────────
  &__trend-chart {
    height: 220px;
  }

  &__trend-notice {
    margin-top: 0;
    font-size: 0.75rem;
    color: var(--el-color-warning);
  }

  // ── Tables ─────────────────────────────────────────────
  &__table-wrap {
    overflow-x: auto;
  }

  &__table {
    border-collapse: separate;
    border-spacing: 0;

    th {
      padding: 0.625rem 1rem;
      font-size: 0.75rem;
      font-weight: 600;
      color: var(--el-text-color-secondary);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      border-bottom: 1px solid var(--el-border-color-lighter);
      white-space: nowrap;
    }

    td {
      padding: 0.75rem 1rem;
      font-size: 0.8125rem;
      border-bottom: 1px solid var(--el-border-color-lighter);
      white-space: nowrap;
    }

    tbody tr:hover {
      background-color: var(--el-fill-color-light);
    }
  }

  // ── Status badge ───────────────────────────────────────
  &__status-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 9999px;
    font-size: 0.75rem;
    font-weight: 500;

    &--online {
      color: #16a34a;
      background-color: #f0fdf4;
    }

    &--warning {
      color: #d97706;
      background-color: #fffbeb;
    }

    &--offline {
      color: #dc2626;
      background-color: #fef2f2;
    }
  }

  // ── Usage bar ──────────────────────────────────────────
  &__usage-bar {
    flex: 1;
    height: 6px;
    background-color: var(--el-fill-color);
    border-radius: 3px;
    overflow: hidden;
    min-width: 60px;
  }

  &__usage-bar-fill {
    height: 100%;
    border-radius: 3px;
    transition: width 0.6s ease;
  }
}

// ── Badge color variants (latency) ────────────────────
.badge--red {
  color: #991b1b;
  background-color: #fef2f2;
}

.badge--amber {
  color: #92400e;
  background-color: #fffbeb;
}

.badge--green {
  color: #065f46;
  background-color: #ecfdf5;
}
</style>
