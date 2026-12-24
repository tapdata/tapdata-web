export interface InspectAgent {
  processId: string
  agentName?: string
  hostName?: string
  status: string
  accessNodeType?: string
  accessNodes?: InspectAgent[]
}

export function inspectAgentOptions(nodes: InspectAgent[]) {
  const options = new Map<string, InspectAgent>()
  for (const node of nodes) {
    const members =
      node.accessNodeType === 'MANUALLY_SPECIFIED_BY_THE_USER_AGENT_GROUP'
        ? node.accessNodes || []
        : [node]
    for (const member of members) {
      if (member.processId) options.set(member.processId, member)
    }
  }
  return [...options.values()]
}

// Empty string explicitly clears a persisted preference in partial updates.
export function inspectAgentSettings(preferredAgentId?: string | null) {
  return { agentId: undefined, preferredAgentId: preferredAgentId || '' }
}
