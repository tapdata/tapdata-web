import assert from 'node:assert/strict'
import test from 'node:test'
import {
  inspectAgentOptions,
  inspectAgentMode,
  inspectAgentSettings,
  showAgentGroupOption,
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
    const data = {
      agentId: 'A',
      ...inspectAgentSettings(inspectAgentMode(value), value || ''),
    }
    assert.deepEqual(JSON.parse(JSON.stringify(data)), {
      preferredAgentId: value || '',
      preferredAgentGroupId: '',
      priorityProcessId: '',
    })
  }
})

test('tag settings exclude stale pins and switching modes clears the previous scope', () => {
  assert.equal(inspectAgentMode('A', 'tag'), 'group')
  assert.equal(inspectAgentMode(undefined, ''), 'auto')
  assert.deepEqual(inspectAgentSettings('group', 'A', 'tag', 'B'), {
    agentId: undefined,
    preferredAgentId: '',
    preferredAgentGroupId: 'tag',
    priorityProcessId: 'B',
  })
  for (const mode of ['auto', 'manual'] as const) {
    const result = inspectAgentSettings(mode, 'A', 'tag', 'B')
    assert.equal(result.preferredAgentId, mode === 'manual' ? 'A' : '')
    assert.equal(result.preferredAgentGroupId, '')
    assert.equal(result.priorityProcessId, '')
  }
})

test('Cloud hides group allocation unless displaying an existing preference', () => {
  for (const mode of ['auto', 'manual'] as const) {
    assert.equal(showAgentGroupOption(false, mode), false)
    assert.equal(showAgentGroupOption(true, mode), true)
  }
  const mode = inspectAgentMode('', 'saved')
  assert.equal(showAgentGroupOption(false, mode), true)
  assert.equal(
    inspectAgentSettings(mode, '', 'saved').preferredAgentGroupId,
    'saved',
  )
})
