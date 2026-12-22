export interface NodeTaskSummary {
  total: number
  visible: number
}

export interface AccessNodeLike {
  processId?: string
  agentName?: string
  hostName?: string
  status?: string
  accessNodeType?: string
  accessNodes?: AccessNodeLike[]
}

export interface AccessNodeOption {
  label: string
  value: string
  status?: string
}

export function extractNodeTaskSummary(
  agentId: unknown,
  response: { total?: number; nodeTotal?: number | null } | null | undefined,
): NodeTaskSummary | null {
  if (typeof agentId !== 'string' || !agentId.trim()) return null
  if (
    typeof response?.nodeTotal !== 'number' ||
    Number.isNaN(response.nodeTotal)
  ) {
    return null
  }
  const visible =
    typeof response.total === 'number' && !Number.isNaN(response.total)
      ? response.total
      : 0
  return {
    total: response.nodeTotal,
    visible,
  }
}

export function flattenAccessNodeOptions(
  nodes: AccessNodeLike[] | null | undefined,
): AccessNodeOption[] {
  const result: AccessNodeOption[] = []
  const seen = new Set<string>()
  const pushNode = (node: AccessNodeLike | null | undefined) => {
    if (!node) return
    if (
      Array.isArray(node.accessNodes) ||
      node.accessNodeType === 'MANUALLY_SPECIFIED_BY_THE_USER_AGENT_GROUP'
    ) {
      for (const child of node.accessNodes || []) {
        pushNode(child)
      }
      return
    }
    const id = node.processId
    if (!id || seen.has(id)) return
    seen.add(id)
    result.push({
      label: node.agentName || node.hostName || id,
      value: id,
      status: node.status,
    })
  }
  for (const item of nodes || []) {
    pushNode(item)
  }
  return result
}
