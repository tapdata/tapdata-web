export interface TopTaskLike {
  taskId?: string | null
  taskName?: string
  syncType?: string | null
  restricted?: boolean
}

export interface AgentNodeLike {
  status?: string
  engine?: {
    status?: string
    serviceStatus?: string
  } | null
  metricValues?: {
    CpuUsage?: string | number | null
    HeapMemoryUsage?: string | number | null
  } | null
}

export interface PermissionLike {
  code?: string
}

export interface MenuItemLike {
  name?: string
  code?: string
  hidden?: boolean
  children?: MenuItemLike[]
}

export interface AgentMetricValues {
  CpuUsage: string
  HeapMemoryUsage: string
}

export interface RawWorkerMetricValues {
  CpuUsage?: string | number | null
  HeapMemoryUsage?: string | number | null
}

export interface ResolveMenuOptions {
  isMenuEnabled?: (menuName: string) => boolean
  hideMenuMap?: Record<string, boolean>
}

export const TASK_MONITOR_ROUTE_MAP: Record<string, string> = {
  sync: 'TaskMonitor',
  migrate: 'MigrationMonitor',
  logCollector: 'SharedMiningMonitor',
  mem_cache: 'SharedCacheMonitor',
  connHeartbeat: 'HeartbeatMonitor',
}

export function isRestrictedTopTask(
  task: TopTaskLike | null | undefined,
): boolean {
  return Boolean(task?.restricted || !task?.taskId)
}

export function getTopTaskRowKey(
  task: TopTaskLike | null | undefined,
  idx: number,
): string {
  if (task?.taskId) return task.taskId
  return `restricted-${idx}`
}

export function isAgentEngineRunning(
  node: AgentNodeLike | null | undefined,
): boolean {
  if (!node || node.status !== 'running') return false
  const engineStatus = node.engine?.serviceStatus || node.engine?.status
  if (!engineStatus) return true
  return engineStatus === 'running'
}

/**
 * 将 Worker 返回的 0~1 使用率（或已是百分比字符串）格式化为 `xx.xx%`；
 * 缺测（null / undefined / 空串 / NaN）统一返回 `'-'`，不回退为 `0.00%`。
 */
export function formatWorkerUsageRatio(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return '-'
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed || trimmed === '-') return '-'
    if (trimmed.endsWith('%')) {
      const pct = Number.parseFloat(trimmed)
      return Number.isFinite(pct) ? `${pct.toFixed(2)}%` : '-'
    }
    const ratio = Number(trimmed)
    return Number.isFinite(ratio) ? `${(ratio * 100).toFixed(2)}%` : '-'
  }
  const ratio = Number(raw)
  if (!Number.isFinite(ratio)) return '-'
  return `${(ratio * 100).toFixed(2)}%`
}

/**
 * 统一 Dashboard 与集群管理页的引擎 CPU / 内存展示口径：
 * 节点离线、引擎心跳异常（serviceStatus 非 running）或指标缺失时统一返回 `'-'`。
 */
export function formatAgentMetricValues(
  node: AgentNodeLike | null | undefined,
  rawMetrics?: RawWorkerMetricValues | null,
): AgentMetricValues {
  if (!isAgentEngineRunning(node) || !rawMetrics) {
    return {
      CpuUsage: '-',
      HeapMemoryUsage: '-',
    }
  }
  return {
    CpuUsage: formatWorkerUsageRatio(rawMetrics.CpuUsage),
    HeapMemoryUsage: formatWorkerUsageRatio(rawMetrics.HeapMemoryUsage),
  }
}

/**
 * 对齐 Cluster.vue 口径：离线或引擎非 running 状态、或无指标值时返回 null（页面展示 '-'），
 * 不回退为 0%。
 */
export function getAgentUsagePercent(
  node: AgentNodeLike | null | undefined,
  field: 'CpuUsage' | 'HeapMemoryUsage',
): number | null {
  if (!isAgentEngineRunning(node)) return null
  const raw = node?.metricValues?.[field]
  if (raw === undefined || raw === null || raw === '' || raw === '-') {
    return null
  }
  const parsed = Number.parseFloat(String(raw))
  if (!Number.isFinite(parsed)) return null
  return Number(parsed.toFixed(2))
}

/**
 * 依据实际目标监控路由的 meta.code 判断是否允许打开对应任务类型的运行监控页，
 * 避免与 routes.ts 权限定义漂移。
 */
export function canOpenTaskMonitorForSyncType(
  syncType: string | undefined,
  hasPermission: (code: string) => boolean,
  resolveRouteCode: (routeName: string) => string | undefined,
): boolean {
  if (!syncType) return false
  const routeName = TASK_MONITOR_ROUTE_MAP[syncType]
  if (!routeName) return false
  const requiredCode = resolveRouteCode(routeName)
  if (!requiredCode) return true
  return Boolean(hasPermission(requiredCode))
}

export function shouldFallbackToMenu(
  fromName: string | symbol | null | undefined,
  toName: string | symbol | null | undefined,
  toPath: string,
): boolean {
  if (fromName === 'login') return true
  const isLandingPage = toName === 'dashboard' || toPath === '/'
  return isLandingPage && (!fromName || fromName === 'ssoCallback')
}

/**
 * 复用 Sidebar.vue 过滤规则（hidden、hideMenuMap、父/子节点路由 meta.code 优先于 menu.code、
 * feature isMenuEnabled），从实际可见菜单中选择首个落点。
 */
export function resolveFirstAccessibleMenuName(
  menuItems: MenuItemLike[],
  permissions: PermissionLike[] | null | undefined,
  routeCodeByName: Record<string, string | undefined> = {},
  options: ResolveMenuOptions = {},
): string | null {
  const permSet = new Set(
    (permissions || []).map((p) => p?.code).filter(Boolean),
  )
  const hideMenuMap = options.hideMenuMap || {}
  const isMenuEnabled = options.isMenuEnabled

  const walk = (items: MenuItemLike[]): string | null => {
    for (const item of items) {
      if (!item || item.hidden) continue
      const name = item.name
      if (name && hideMenuMap[name]) continue
      if (name && isMenuEnabled && !isMenuEnabled(name)) continue
      const code =
        name && name in routeCodeByName ? routeCodeByName[name] : item.code
      if (code && !permSet.has(code)) continue

      if (item.children?.length) {
        const found = walk(item.children)
        if (found) return found
        continue
      }
      if (name) {
        return name
      }
    }
    return null
  }
  return walk(menuItems)
}
