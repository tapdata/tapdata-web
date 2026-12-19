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
 * 对齐 Cluster.vue 口径：离线或引擎非 running 状态、或无指标值时返回 null（页面展示 '-'），
 * 不回退为 0%。
 */
export function getAgentUsagePercent(
  node: AgentNodeLike | null | undefined,
  field: 'CpuUsage' | 'HeapMemoryUsage',
): number | null {
  if (!isAgentEngineRunning(node)) return null
  const raw = node?.metricValues?.[field]
  if (raw === undefined || raw === null || raw === '') return null
  const parsed = Number.parseFloat(String(raw))
  if (Number.isNaN(parsed)) return null
  return Number(parsed.toFixed(2))
}

export function resolveFirstAccessibleMenuName(
  menuItems: MenuItemLike[],
  permissions: PermissionLike[] | null | undefined,
  routeCodeByName: Record<string, string | undefined> = {},
): string | null {
  const permSet = new Set(
    (permissions || []).map((p) => p?.code).filter(Boolean),
  )
  const walk = (items: MenuItemLike[]): string | null => {
    for (const item of items) {
      if (!item || item.hidden) continue
      if (item.children?.length) {
        const found = walk(item.children)
        if (found) return found
        continue
      }
      if (!item.name) continue
      const code =
        item.name in routeCodeByName ? routeCodeByName[item.name] : item.code
      if (!code || permSet.has(code)) {
        return item.name
      }
    }
    return null
  }
  return walk(menuItems)
}
