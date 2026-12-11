import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getAgentUsagePercent,
  getTopTaskRowKey,
  isRestrictedTopTask,
  resolveFirstAccessibleMenuName,
} from '../src/views/dashboard/dashboard-view.ts'

test('isRestrictedTopTask identifies restricted flag or missing taskId', () => {
  assert.equal(
    isRestrictedTopTask({
      taskId: null,
      taskName: '受限任务',
      restricted: true,
    }),
    true,
  )
  assert.equal(isRestrictedTopTask({ taskId: null, taskName: 'x' }), true)
  assert.equal(
    isRestrictedTopTask({
      taskId: 't1',
      taskName: 'visible',
      restricted: false,
    }),
    false,
  )
})

test('getTopTaskRowKey avoids duplicate keys when restricted taskId is null', () => {
  assert.equal(getTopTaskRowKey({ taskId: 'abc' }, 0), 'abc')
  assert.equal(
    getTopTaskRowKey({ taskId: null, restricted: true }, 0),
    'restricted-0',
  )
  assert.equal(
    getTopTaskRowKey({ taskId: null, restricted: true }, 1),
    'restricted-1',
  )
})

test('getAgentUsagePercent returns null for offline or non-running engine', () => {
  assert.equal(
    getAgentUsagePercent(
      {
        status: 'stopped',
        engine: { status: 'running' },
        metricValues: { CpuUsage: '45.12%' },
      },
      'CpuUsage',
    ),
    null,
  )
  assert.equal(
    getAgentUsagePercent(
      {
        status: 'running',
        engine: { status: 'stopped', serviceStatus: 'stopped' },
        metricValues: { HeapMemoryUsage: '66.5%' },
      },
      'HeapMemoryUsage',
    ),
    null,
  )
  assert.equal(
    getAgentUsagePercent(
      {
        status: 'running',
        engine: { status: 'running' },
        metricValues: {},
      },
      'CpuUsage',
    ),
    null,
  )
  assert.equal(
    getAgentUsagePercent(
      {
        status: 'running',
        engine: { status: 'running', serviceStatus: 'running' },
        metricValues: { CpuUsage: '12.345%', HeapMemoryUsage: '50%' },
      },
      'CpuUsage',
    ),
    12.35,
  )
})

test('resolveFirstAccessibleMenuName skips dashboard when v2_dashboard is absent', () => {
  const menu = [
    { name: 'dashboard', code: 'v2_dashboard' },
    { name: 'hiddenPage', code: 'v2_cluster-management_menu', hidden: true },
    {
      name: 'group',
      children: [
        { name: 'migrateList', code: 'v2_data_replication' },
        { name: 'clusterManagement', code: 'v2_cluster-management_menu' },
      ],
    },
  ]
  assert.equal(
    resolveFirstAccessibleMenuName(menu, [
      { code: 'v2_cluster-management_menu' },
    ]),
    'clusterManagement',
  )
  assert.equal(
    resolveFirstAccessibleMenuName(menu, [{ code: 'v2_dashboard' }], {
      dashboard: 'v2_dashboard',
    }),
    'dashboard',
  )
  assert.equal(resolveFirstAccessibleMenuName(menu, []), null)
})
