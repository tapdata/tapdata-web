import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  canOpenTaskMonitorForSyncType,
  formatAgentMetricValues,
  formatWorkerUsageRatio,
  getAgentUsagePercent,
  getTopTaskRowKey,
  isRestrictedTopTask,
  resolveFirstAccessibleMenuName,
  shouldFallbackToMenu,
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

test('formatAgentMetricValues and getAgentUsagePercent align Dashboard and Cluster for heartbeat expiry and missing metrics', () => {
  // Heartbeat expired: status=running, engine.status=running, engine.serviceStatus=stopped
  const heartbeatExpiredNode = {
    status: 'running',
    engine: { status: 'running', serviceStatus: 'stopped' },
  }
  const expiredFormatted = formatAgentMetricValues(heartbeatExpiredNode, {
    CpuUsage: 0.4512,
    HeapMemoryUsage: 0.665,
  })
  assert.deepEqual(expiredFormatted, { CpuUsage: '-', HeapMemoryUsage: '-' })
  assert.equal(
    getAgentUsagePercent(
      { ...heartbeatExpiredNode, metricValues: expiredFormatted },
      'CpuUsage',
    ),
    null,
  )
  assert.equal(
    getAgentUsagePercent(
      { ...heartbeatExpiredNode, metricValues: { CpuUsage: '45.12%' } },
      'CpuUsage',
    ),
    null,
  )

  // Offline node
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

  // Partial missing metrics: missing HeapMemoryUsage stays '-' / null instead of 0%
  const healthyNode = {
    status: 'running',
    engine: { status: 'running', serviceStatus: 'running' },
  }
  const partialFormatted = formatAgentMetricValues(healthyNode, {
    CpuUsage: 0.12345,
    HeapMemoryUsage: undefined,
  })
  assert.deepEqual(partialFormatted, {
    CpuUsage: '12.35%',
    HeapMemoryUsage: '-',
  })
  assert.equal(
    getAgentUsagePercent(
      { ...healthyNode, metricValues: partialFormatted },
      'CpuUsage',
    ),
    12.35,
  )
  assert.equal(
    getAgentUsagePercent(
      { ...healthyNode, metricValues: partialFormatted },
      'HeapMemoryUsage',
    ),
    null,
  )
  assert.equal(formatWorkerUsageRatio(null), '-')
  assert.equal(formatWorkerUsageRatio(''), '-')
  assert.equal(formatWorkerUsageRatio(0), '0.00%')
  assert.equal(formatWorkerUsageRatio('45.12%'), '45.12%')
})

test('denied SSO landing uses the menu fallback without redirecting normal navigation', () => {
  for (const from of ['ssoCallback', 'login', undefined]) {
    assert.equal(shouldFallbackToMenu(from, 'dashboard', '/dashboard'), true)
  }
  assert.equal(shouldFallbackToMenu('ssoCallback', 'layout', '/'), true)
  assert.equal(shouldFallbackToMenu('ssoCallback', 'users', '/users'), false)
  assert.equal(shouldFallbackToMenu('users', 'dashboard', '/dashboard'), false)
  assert.equal(shouldFallbackToMenu(undefined, 'users', '/users'), false)
})

test('resolveFirstAccessibleMenuName aligns with Sidebar parent permission and feature filtering', () => {
  const realLikeMenu = [
    { name: 'dashboard', code: 'v2_dashboard' },
    { name: 'hiddenPage', code: 'v2_cluster-management_menu', hidden: true },
    {
      name: 'messageCenter',
      children: [{ name: 'notificationRecords' }, { name: 'alarmEvents' }],
    },
    {
      name: 'advancedFeatures',
      code: 'v2_advanced_features',
      children: [
        { name: 'dataEncryption' },
        { name: 'taskRebalanceHistory', code: 'v2_task_rebalance' },
      ],
    },
    {
      name: 'system',
      code: 'v2_system-management',
      children: [
        { name: 'roleList', code: 'v2_role_management' },
        { name: 'operationAudit' },
        { name: 'clusterManagement', code: 'v2_cluster-management_menu' },
      ],
    },
  ]
  const routeCodeByName: Record<string, string | undefined> = {
    dashboard: 'v2_dashboard',
    notificationRecords: 'v2_notification_record',
    alarmEvents: 'v2_alarm_event',
    dataEncryption: undefined,
    operationAudit: 'v2_audit_log',
    clusterManagement: 'v2_cluster-management_menu',
  }

  // Cluster-only user must NOT land on dataEncryption because parent advancedFeatures lacks v2_advanced_features
  assert.equal(
    resolveFirstAccessibleMenuName(
      realLikeMenu,
      [
        { code: 'v2_system-management' },
        { code: 'v2_cluster-management_menu' },
      ],
      routeCodeByName,
    ),
    'clusterManagement',
  )

  // Feature-disabled menu must be skipped just like Sidebar.vue
  assert.equal(
    resolveFirstAccessibleMenuName(
      realLikeMenu,
      [
        { code: 'v2_dashboard' },
        { code: 'v2_system-management' },
        { code: 'v2_cluster-management_menu' },
      ],
      routeCodeByName,
      { isMenuEnabled: (name) => name !== 'dashboard' },
    ),
    'clusterManagement',
  )

  // Missing parent system permission hides clusterManagement child too
  assert.equal(
    resolveFirstAccessibleMenuName(
      realLikeMenu,
      [{ code: 'v2_cluster-management_menu' }],
      routeCodeByName,
    ),
    null,
  )

  assert.equal(
    resolveFirstAccessibleMenuName(
      realLikeMenu,
      [{ code: 'v2_dashboard' }],
      routeCodeByName,
    ),
    'dashboard',
  )
  assert.equal(
    resolveFirstAccessibleMenuName(realLikeMenu, [], routeCodeByName),
    null,
  )
})

test('resolveFirstAccessibleMenuName lands cluster-only user on clusterManagement using real MENU and routes.ts', async () => {
  const [menuSource, routesSource] = await Promise.all([
    readFile(new URL('../src/router/menu.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/router/routes.ts', import.meta.url), 'utf8'),
  ])
  const patchedMenu = menuSource.replaceAll(
    'import.meta.env',
    '({ VUE_APP_MODE: "daas", MODE: "production" })',
  )
  const menuMod = await import(
    `data:text/javascript;base64,${Buffer.from(patchedMenu).toString('base64')}`
  )
  const routeCodeByName: Record<string, string | undefined> = {}
  const routeBlocks = routesSource.matchAll(
    /name:\s*'([^']+)'[\s\S]{0,300}?meta:\s*\{([\s\S]{0,200}?)\}/g,
  )
  for (const match of routeBlocks) {
    const [, name, metaBody] = match
    const codeMatch = metaBody.match(/(?<!\/\/\s*)code:\s*'([^']+)'/)
    routeCodeByName[name] = codeMatch ? codeMatch[1] : undefined
  }

  assert.equal(
    resolveFirstAccessibleMenuName(
      menuMod.MENU,
      [
        { code: 'v2_system-management' },
        { code: 'v2_cluster-management_menu' },
      ],
      routeCodeByName,
    ),
    'clusterManagement',
  )
})

test('canOpenTaskMonitorForSyncType matches actual routes.ts meta.code for replication-only and flow-only roles', async () => {
  const routesSource = await readFile(
    new URL('../src/router/routes.ts', import.meta.url),
    'utf8',
  )
  const extractRouteCode = (routeName: string): string | undefined => {
    const pattern = new RegExp(
      `name:\\s*'${routeName}'[\\s\\S]{0,240}?code:\\s*'([^']+)'`,
    )
    return routesSource.match(pattern)?.[1]
  }

  const replicationOnly = (code: string) =>
    code === 'v2_data_replication_monitor'
  const flowOnly = (code: string) => code === 'v2_data_flow_monitor'

  // Replication-monitor-only role can open migrate, logCollector, mem_cache, connHeartbeat, NOT sync
  assert.equal(
    canOpenTaskMonitorForSyncType('migrate', replicationOnly, extractRouteCode),
    true,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType(
      'logCollector',
      replicationOnly,
      extractRouteCode,
    ),
    true,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType(
      'mem_cache',
      replicationOnly,
      extractRouteCode,
    ),
    true,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType(
      'connHeartbeat',
      replicationOnly,
      extractRouteCode,
    ),
    true,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType('sync', replicationOnly, extractRouteCode),
    false,
  )

  // Data-flow-monitor-only role can ONLY open sync, NOT logCollector / mem_cache / connHeartbeat / migrate
  assert.equal(
    canOpenTaskMonitorForSyncType('sync', flowOnly, extractRouteCode),
    true,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType('migrate', flowOnly, extractRouteCode),
    false,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType('logCollector', flowOnly, extractRouteCode),
    false,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType('mem_cache', flowOnly, extractRouteCode),
    false,
  )
  assert.equal(
    canOpenTaskMonitorForSyncType('connHeartbeat', flowOnly, extractRouteCode),
    false,
  )
})
