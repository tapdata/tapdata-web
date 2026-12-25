import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  extractNodeTaskSummary,
  flattenAccessNodeOptions,
} from '../src/shared/node-task-summary.ts'

async function loadLocale(name: string): Promise<Record<string, string>> {
  const url = new URL(`../src/locale/lang/${name}.js`, import.meta.url)
  const source = (await readFile(url, 'utf8')).replaceAll(
    'import.meta.env',
    '({})',
  )
  const mod = await import(
    `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
  )
  return mod.default
}

test('extractNodeTaskSummary returns total and visible counts when agentId and nodeTotal exist', () => {
  assert.deepEqual(
    extractNodeTaskSummary('agent-1', { total: 1, nodeTotal: 12 }),
    { total: 12, visible: 1 },
  )
  assert.deepEqual(
    extractNodeTaskSummary('agent-1', { total: 0, nodeTotal: 5 }),
    { total: 5, visible: 0 },
  )
  assert.equal(extractNodeTaskSummary('', { total: 1, nodeTotal: 12 }), null)
  assert.equal(extractNodeTaskSummary('agent-1', { total: 1 }), null)
  assert.equal(
    extractNodeTaskSummary('agent-1', { total: 1, nodeTotal: null }),
    null,
  )
})

test('flattenAccessNodeOptions flattens plain and grouped nodes without duplicates', () => {
  const options = flattenAccessNodeOptions([
    {
      processId: 'p1',
      agentName: 'Node-A',
      hostName: 'host-a',
      status: 'running',
    },
    {
      processId: 'group-1',
      accessNodes: [
        { processId: 'p1', agentName: 'Node-A', status: 'running' },
        { processId: 'p2', hostName: 'host-b', status: 'stopped' },
      ],
    },
  ])
  assert.deepEqual(options, [
    { label: 'Node-A', value: 'p1', status: 'running' },
    { label: 'host-b', value: 'p2', status: 'stopped' },
  ])
})

test('flattenAccessNodeOptions ignores empty engine groups instead of exposing group ids as physical nodes', () => {
  const options = flattenAccessNodeOptions([
    {
      processId: 'demo-group',
      agentName: 'Empty Group',
      accessNodes: [],
    },
    {
      processId: 'typed-empty-group',
      agentName: 'Typed Empty Group',
      accessNodeType: 'MANUALLY_SPECIFIED_BY_THE_USER_AGENT_GROUP',
    },
    {
      processId: 'worker-1',
      agentName: 'Node A',
      status: 'running',
    },
  ])
  assert.deepEqual(options, [
    { label: 'Node A', value: 'worker-1', status: 'running' },
  ])
})

test('node task visibility summary i18n key uses named interpolation in all locales', async () => {
  const [zhCN, zhTW, en] = await Promise.all(
    ['zh-CN', 'zh-TW', 'en'].map((l) => loadLocale(l)),
  )
  assert.equal(
    zhCN.packages_business_node_task_visibility_summary,
    '节点共 {total} 个任务，你可查看其中 {visible} 个',
  )
  assert.equal(
    zhTW.packages_business_node_task_visibility_summary,
    '節點共 {total} 個任務，你可查看其中 {visible} 個',
  )
  assert.match(
    en.packages_business_node_task_visibility_summary,
    /\{total\}[\s\S]*\{visible\}/,
  )
})
