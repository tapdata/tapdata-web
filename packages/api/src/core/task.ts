import { isPlainObj } from '@tap/shared'
import { downloadAuthenticated } from '../download'
import { requestClient, withPassive, type Page } from '../request'
import type { SchemaData } from './metadata-instances'

const BASE_URL = '/api/Task'

export interface Node {
  id: string
  type: string
  name: string
  attrs: {
    position: [number, number]
    [key: string]: any
  }
  [key: string]: any
}

export interface Edge {
  source: string
  target: string
  [key: string]: any
}

export interface Dag {
  edges: Edge[]
  nodes: Node[]
}

export interface Task {
  id: string
  name: string
  status: string
  editVersion?: string | null
  transformed?: boolean | null
  transformUuid?: string | null
  [key: string]: any
  dag: Dag
}

export interface TaskChart {
  chart1: {
    total: number
    items: {
      count: number
      _id: string
    }[]
  }
  chart3: {
    total: number
    items: {
      count: number
      _id: string
    }[]
  }
  chart5: {
    running: number
    total: number
    waiting: number
    stopping: number
    scheduling: number
    error: number
    done: number
  }
  chart6: {
    outputTotal: number
    inputTotal: number
    insertedTotal: number
    updatedTotal: number
    deletedTotal: number
  }
}

export function fetchTasks(filter?: any, config?: any) {
  return requestClient.get(BASE_URL, {
    params: { filter: filter ? JSON.stringify(filter) : undefined },
    ...config,
  })
}

export function copyTask(id: string, config?: any) {
  return requestClient.put(`${BASE_URL}/copy/${id}`, null, config)
}

export function pauseTask(id: string) {
  return requestClient.put(`${BASE_URL}/pause/${id}`)
}

export function batchDeleteTasks(ids: string[]) {
  return requestClient.delete(
    `${BASE_URL}/batchDelete?taskIds=${ids.join('&taskIds=')}`,
  )
}

export function batchRenewTasks(ids: string[]) {
  return requestClient.patch(
    `${BASE_URL}/batchRenew?taskIds=${ids.join('&taskIds=')}`,
  )
}

export function batchStopTasks(ids: string[]) {
  return requestClient.put(
    `${BASE_URL}/batchStop?taskIds=${ids.join('&taskIds=')}`,
  )
}

export function patchTask(params: any, config?: any) {
  return requestClient.patch(BASE_URL, params, config)
}

export function patchTaskById(id: string, params: any) {
  return requestClient.patch(`${BASE_URL}/${id}`, params)
}

export function findTaskDetailById(id: string) {
  return requestClient.get(`${BASE_URL}/findTaskDetailById/${id}`)
}

export function tranModelVersionControl(params: any) {
  return requestClient.post(`${BASE_URL}/tranModelVersionControl`, params)
}

export function getTaskById(id: string, params?: any, headers?: any) {
  if (Array.isArray(params)) {
    return requestClient.get<Task>(`${BASE_URL}/${id}${params.join('/')}`, {
      headers,
    })
  }
  params = params || {}
  return requestClient.get<Task>(`${BASE_URL}/${id}`, { params, headers })
}

export function editTask(params: any) {
  return requestClient.patch(`${BASE_URL}/confirm/${params.id}`, params)
}

export function exportTasks(ids: string[]) {
  return downloadAuthenticated(
    `${BASE_URL}/batch/load?taskId=${ids.join('&taskId=')}`,
  )
}

export function checkTaskRun(id: string) {
  return requestClient.get(`${BASE_URL}/checkRun/${id}`)
}

export function batchUpdateTaskListtags(params: any) {
  return requestClient.patch(`${BASE_URL}/batchUpdateListtags`, params)
}

export function batchApplyTaskListtags(params: any) {
  return requestClient.patch(`${BASE_URL}/batchApplyListtags`, params)
}

export function saveTask(params: any, config?: any) {
  return requestClient.patch(
    `${BASE_URL}/confirm/${params.id || ''}`,
    params,
    config,
  )
}

export function saveAndStartTask(params: any, config?: any) {
  return requestClient.patch(
    `${BASE_URL}/confirmStart/${params.id || ''}`,
    params,
    config,
  )
}

export function getTaskMetadata(params: any) {
  return requestClient.post(`${BASE_URL}/metadata`, params)
}

export function startTask(id: string, config?: any) {
  return requestClient.put(`${BASE_URL}/start/${id}`, null, config)
}

export function batchStartTasks(taskIds: string[], config?: any) {
  return requestClient.put(
    `${BASE_URL}/batchStart?taskIds=${taskIds.join('&taskIds=')}`,
    null,
    config,
  )
}

export function stopTask(id: string) {
  return requestClient.put(`${BASE_URL}/stop/${id}`)
}

export function forceStopTask(id: string) {
  return requestClient.put(`${BASE_URL}/stop/${id}?force=true`)
}

export function resetTask(id: string) {
  return requestClient.put(`${BASE_URL}/renew/${id}`)
}

export function getTaskChart(id?: string) {
  if (id) {
    return requestClient.get<TaskChart>(`${BASE_URL}/chart?user_id=${id}`)
  } else {
    return requestClient.get<TaskChart>(`${BASE_URL}/chart`)
  }
}

export function checkTaskName(params: any = {}) {
  return requestClient.post(`${BASE_URL}/checkName`, params)
}

export function getNodeTableInfo(params: any = {}) {
  const config = { params }
  if (isPlainObj(params)) {
    Object.assign(config, params)
  }
  return requestClient.get(`${BASE_URL}/getNodeTableInfo`, config)
}

export function getTableStatus(connectionId: string, tableName: string) {
  return requestClient.get(
    `${BASE_URL}/table/status?connectionId=${connectionId}&tableName=${tableName}`,
  )
}

export function getTaskConsole(params: any) {
  return requestClient.get('/api/task-console', { params })
}

export function testRunJs(params: any) {
  return requestClient.post('/api/task/migrate-js/test-run', params)
}

export function testRunJsRpc(params: any) {
  return requestClient.post('/api/task/migrate-js/test-run-rpc', params)
}

export function getRunJsResult(params: any) {
  return requestClient.get('/api/task/migrate-js/get-result', { params })
}

export function getJsMockData(params: any) {
  return requestClient.post('/api/task/migrate-js/mock-data', params)
}

export function testRunPythonRpc(params: any) {
  return requestClient.post('/api/task/migrate-python/test-run-rpc', params)
}

export function getTaskRecords(id: string, params: any) {
  return requestClient.get(`${BASE_URL}/records/${id}`, { params })
}

export function autoInspectResultsGroupByTable(params: any) {
  return requestClient.post(
    `${BASE_URL}/auto-inspect-results-group-by-table`,
    params,
  )
}

export function getAutoInspectResults(taskId: string, params: any) {
  return requestClient.get(`${BASE_URL}/${taskId}/auto-inspect-results`, {
    params,
  })
}

export function getAutoInspectTotals(params: any) {
  return requestClient.post(`${BASE_URL}/auto-inspect-totals`, params)
}

export function getTaskStats() {
  return requestClient.get(`${BASE_URL}/stats`)
}

export function autoInspectAgain(taskId: string, params: any) {
  return requestClient.post(`${BASE_URL}/${taskId}/auto-inspect-again`, params)
}

export function putTaskLogSetting(taskId: string, params: any) {
  return requestClient.put(`${BASE_URL}/logSetting/${taskId}`, params)
}

export function taskConsoleRelations(params: any) {
  return requestClient.post('/api/task-console/relations', params)
}

export function renameTask(taskId: string, newName: string) {
  return requestClient.patch(
    `${BASE_URL}/rename/${taskId}?newName=${encodeURIComponent(newName)}`,
  )
}

export function getTaskByConnection(params: any) {
  return requestClient.get(`${BASE_URL}/targetNode/connectionIds`, { params })
}

export function getTaskByTableName(params: any, config?: any) {
  return requestClient.get(`${BASE_URL}/stats/task`, { params, ...config })
}

export function getParentTaskSign(id: string, parentId: string) {
  return requestClient.get(`${BASE_URL}/${id}/parent-task-sign`, {
    params: {
      parentId,
    },
  })
}

export function checkCloudTaskLimit(taskId: string) {
  return requestClient.get(`${BASE_URL}/checkCloudTaskLimit/${taskId}`)
}

export function skipErrorEvents(taskId: string, ids: any) {
  return requestClient.post(`${BASE_URL}/skipErrorEvents/${taskId}`, ids)
}

export function getTaskTimeRange(data: any, params: any) {
  return requestClient.get(`${BASE_URL}/calculatedTimeRange`, {
    data: JSON.stringify(data),
    params,
  })
}

export function getCurrentEngineTime() {
  return requestClient.get(`${BASE_URL}/getCurrentEngineTime`)
}

export function getTaskErrorEvents(taskId: string) {
  return requestClient.get(`${BASE_URL}/errors/${taskId}`)
}

export function downloadTaskAnalyze(taskId: string, params: any) {
  return requestClient.post(`${BASE_URL}/analyze/${taskId}`, null, {
    ...params,
    responseType: 'blob',
    responseReturn: 'raw',
    skipErrorHandler: true,
  })
}

export function refreshTaskSchema(taskId: string, params?: any) {
  return requestClient.put(`${BASE_URL}/${taskId}/re-schemas`, null, {
    params,
  })
}

interface FileSchemaRefreshRequest {
  requestId: string
  expectedEditVersion: string
}

interface FileSchemaRefreshReceipt {
  requestId: string
  operationId: string
  statusUrl: string
}

interface PublishedFileSchema {
  operationId: string
  modelVersion: string
  model: SchemaData
}

export type FileSchemaRefreshOperation = FileSchemaRefreshReceipt &
  (
    | { status: 'PENDING' | 'RUNNING'; transformId?: string }
    | { status: 'SUCCEEDED'; transformId: string; modelVersion: string }
    | {
        status: 'FAILED' | 'SUPERSEDED'
        transformId?: string
        errorCode: string
      }
  )

function fileSchemaRefreshPath(taskId: string, nodeId: string) {
  return `/api/task/${encodeURIComponent(taskId)}/nodes/${encodeURIComponent(nodeId)}/file-schema-refresh`
}

export function startFileSchemaRefresh(
  taskId: string,
  nodeId: string,
  request: FileSchemaRefreshRequest,
) {
  return requestClient.post<
    FileSchemaRefreshReceipt & { status: FileSchemaRefreshOperation['status'] }
  >(fileSchemaRefreshPath(taskId, nodeId), request, {
    timeout: 15_000,
    silenceMessage: true,
  })
}

function fileSchemaRefreshStatusPath(
  taskId: string,
  nodeId: string,
  { operationId, statusUrl }: FileSchemaRefreshReceipt,
) {
  const path = `${fileSchemaRefreshPath(taskId, nodeId)}/${encodeURIComponent(operationId)}`
  if (statusUrl !== path) throw new Error('Invalid file schema refresh URL')
  return path
}

export function getFileSchemaRefreshStatus(
  taskId: string,
  nodeId: string,
  receipt: FileSchemaRefreshReceipt,
) {
  const path = fileSchemaRefreshStatusPath(taskId, nodeId, receipt)
  return withPassive(() =>
    requestClient.get<FileSchemaRefreshOperation>(path, {
      timeout: 15_000,
      silenceMessage: true,
    }),
  )
}

export function getFileSchemaRefreshModel(
  taskId: string,
  nodeId: string,
  receipt: FileSchemaRefreshReceipt,
) {
  const path = fileSchemaRefreshStatusPath(taskId, nodeId, receipt)
  return requestClient.get<PublishedFileSchema>(`${path}/model`, {
    timeout: 15_000,
    silenceMessage: true,
  })
}

// Base Http methods that are used in the codebase
export function countTasks(params: any) {
  return requestClient.get(`${BASE_URL}/count`, { params })
}

export function deleteTask(id: string) {
  return requestClient.delete(`${BASE_URL}/${id}`)
}

export function createTask(params: any) {
  return requestClient.post(BASE_URL, params)
}

export function findOneTask(params: any) {
  params = params || {}
  return requestClient.get(`${BASE_URL}/findOne`, { params })
}

export function updateTask(where: any, attributes: any) {
  let queryStr = ''
  if (typeof where === 'object') {
    queryStr = JSON.stringify(where)
  }
  if (typeof where === 'string') {
    queryStr = where
  }
  return requestClient.post(
    `${BASE_URL}/execute?where=${encodeURIComponent(queryStr)}`,
    attributes,
  )
}

export function updateTaskInfo(taskId: string, newName: string, desc: string) {
  return requestClient.patch(`${BASE_URL}/updateInfo/${taskId}`, undefined, {
    params: {
      newName,
      desc,
    },
  })
}

export function uploadTask(data: any) {
  return requestClient.post(`${BASE_URL}/batch/import`, data, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  })
}

export function fetchMergeTaskCache(
  taskId: string,
  nodeId: string,
  check?: boolean,
) {
  return requestClient.get(`${BASE_URL}/getMergeTaskCacheManager`, {
    params: {
      taskId,
      nodeId,
      check,
    },
  })
}

export interface SkipErrorTableParams {
  tableFilter?: string
  skip?: number
  limit?: number
  order?: string
}

export interface SkipErrorTable {
  id: string
  status: 'SKIPPED' | 'RECOVERING'
  created: string
  updated: string
  taskId: string
  sourceTable: string
  targetTable: string
  skipStage: string
  skipDate: string
  cdcDate: string
  errorMessage: string
  errorStack?: string
  errorTitle?: string
  errorContent?: string
  errorCode: string
  fullErrorCode?: string
}

export function fetchSkipErrorTable(
  taskId: string,
  params: SkipErrorTableParams,
) {
  return requestClient.get<Page<SkipErrorTable>>(
    `${BASE_URL}/${taskId}/skip-error-table`,
    {
      params,
    },
  )
}

export function recoverSkipErrorTable(taskId: string, sourceTable: string) {
  return requestClient.put(
    `${BASE_URL}/${taskId}/skip-error-table-recovering?sourceTables=${sourceTable}`,
  )
}

export function checkTaskMemoryHeap(taskId: string) {
  return requestClient.get<{
    isSafe: boolean
  }>(`${BASE_URL}/checkTaskMemoryHeap/${taskId}`)
}

// ── Task Dashboard ──────────────────────────────────────────────────

export interface TaskDashboardQuery {
  type: string
  step: number
  dashboardType: string
  top: number
  startAt: number
  endAt: number
  physicalNodeId?: string
  intervalSeconds?: number
  trendSchemaVersion?: number
}

export interface TaskDashboardActiveTasks {
  total: number
  running: number
  error: number
  maxLag: number
  minLag: number
}

export interface TaskDashboardThroughput {
  current: number
  peak: number
  dataRate: number
  changeRate: number
}

export interface TaskDashboardConnectedDb {
  id: string
  name: string
  tableCount: number
}

export interface TaskDashboardApiRequests {
  total: number
  failed: number
  errorRate: number
  avgTime: number
}

export interface TaskDashboardTrendSeries {
  ts: number[]
  values: Array<number | null>
  status?: 'ok' | 'no_data' | 'component_not_deployed'
  traceability?: 'complete' | 'partial' | 'untraceable'
  coverage?: 'complete' | 'partial' | 'unknown'
  hasUnattributedData?: boolean
}

export interface TaskDashboardNodeOption {
  physicalNodeId: string
  label: string
  status: 'running' | 'offline'
  engineDeployed: boolean
  apiServerDeployed: boolean
}

export interface TaskDashboardTopTask {
  taskId: string | null
  taskName: string
  syncType?: string | null
  restricted?: boolean
  latency: number
  throughput: number
}

export interface TaskDashboardVo {
  query: TaskDashboardQuery
  summary: {
    activeTasks: TaskDashboardActiveTasks
    totalThroughput: TaskDashboardThroughput
    connectedDbs: {
      total: number
      items: TaskDashboardConnectedDb[]
    }
    apiRequests: TaskDashboardApiRequests
  }
  trends: {
    throughput: TaskDashboardTrendSeries
    apiRequests: TaskDashboardTrendSeries
  }
  tops: {
    topLaggingTasks: TaskDashboardTopTask[]
    topThroughputTasks: TaskDashboardTopTask[]
  }
}

export interface TaskDashboardParams {
  type?: 'minute' | 'hours' | 'days' | 'range'
  step?: number
  dashboardType?: string
  top?: number
  physicalNodeId?: string
  startAt?: number
  endAt?: number
  trendSchemaVersion?: 2
}

export function fetchTaskDashboard(params?: TaskDashboardParams) {
  return requestClient.get<TaskDashboardVo>(`${BASE_URL}/dashboard`, {
    params,
  })
}

export function fetchTaskDashboardNodes() {
  return requestClient.get<TaskDashboardNodeOption[]>(
    `${BASE_URL}/dashboard/nodes`,
  )
}
