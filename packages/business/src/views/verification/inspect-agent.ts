export interface InspectAgent {
  processId: string
  agentName?: string
  hostName?: string
  status: string
  accessNodeName?: string
  accessNodeType?: string
  accessNodes?: InspectAgent[]
}

export const groupType = 'MANUALLY_SPECIFIED_BY_THE_USER_AGENT_GROUP'
export type AgentMode = 'auto' | 'manual' | 'group'

export function inspectAgentMode(node?: string, group?: string): AgentMode {
  return group ? 'group' : node ? 'manual' : 'auto'
}

// Keep an existing group visible until the user explicitly switches modes.
export function showAgentGroupOption(isDaas: boolean, mode: AgentMode) {
  return isDaas || mode === 'group'
}

export function inspectAgentOptions(nodes: InspectAgent[]) {
  const options = new Map<string, InspectAgent>()
  for (const node of nodes) {
    const members =
      node.accessNodeType === groupType ? node.accessNodes || [] : [node]
    for (const member of members) {
      if (member.processId) options.set(member.processId, member)
    }
  }
  return [...options.values()]
}

// Empty string explicitly clears a persisted preference in partial updates.
export function inspectAgentSettings(
  mode: AgentMode,
  node = '',
  group = '',
  priority = '',
) {
  return {
    agentId: undefined,
    preferredAgentId: mode === 'manual' ? node : '',
    preferredAgentGroupId: mode === 'group' ? group : '',
    priorityProcessId: mode === 'group' && group ? priority : '',
  }
}
