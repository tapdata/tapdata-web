import assert from 'node:assert/strict'
import test from 'node:test'
import {
  inspectAgentOptions,
  inspectAgentSettings,
} from '../src/views/verification/inspect-agent.ts'

test('only individual nodes are offered, including offline selections for display', () => {
  const a = { processId: 'A', status: 'running' }
  const b = { processId: 'B', status: 'stopped' }
  const group = {
    processId: 'group',
    status: 'running',
    accessNodeType: 'MANUALLY_SPECIFIED_BY_THE_USER_AGENT_GROUP',
    accessNodes: [a, b],
  }
  assert.deepEqual(inspectAgentOptions([a, group]), [a, b])
  assert.deepEqual(inspectAgentOptions([{ ...group, accessNodes: [] }]), [])
})

test('editing a legacy task or clearing the preference never sends its last runner', () => {
  for (const value of [undefined, null, '', 'B']) {
    const data = { agentId: 'A', ...inspectAgentSettings(value) }
    assert.deepEqual(JSON.parse(JSON.stringify(data)), {
      preferredAgentId: value || '',
    })
  }
})
