import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALARM_SETTINGS_PERMISSION,
  canAccessSettingMenu,
  resolvePermissionGuard,
  toggleWebhookSwitch,
} from '../src/utils/webhook-alerts.ts'

test('toggleWebhookSwitch flips open state only after request succeeds', async () => {
  const row = { id: 'hook-1', open: false }
  const calls: string[] = []

  await toggleWebhookSwitch(
    row,
    async (id) => {
      calls.push(`close:${id}`)
    },
    async (id) => {
      calls.push(`open:${id}`)
    },
  )

  assert.equal(row.open, true)
  assert.deepEqual(calls, ['open:hook-1'])

  await toggleWebhookSwitch(
    row,
    async (id) => {
      calls.push(`close:${id}`)
    },
    async (id) => {
      calls.push(`open:${id}`)
    },
  )

  assert.equal(row.open, false)
  assert.deepEqual(calls, ['open:hook-1', 'close:hook-1'])
})

test('toggleWebhookSwitch keeps original open state when request fails', async () => {
  const closedRow = { id: 'hook-2', open: false }
  await assert.rejects(
    () =>
      toggleWebhookSwitch(
        closedRow,
        async () => undefined,
        async () => {
          throw new Error('webhook.reOpen.failed')
        },
      ),
    /webhook\.reOpen\.failed/,
  )
  assert.equal(closedRow.open, false)

  const openRow = { id: 'hook-3', open: true }
  await assert.rejects(
    () =>
      toggleWebhookSwitch(
        openRow,
        async () => {
          throw new Error('close failed')
        },
        async () => undefined,
      ),
    /close failed/,
  )
  assert.equal(openRow.open, true)
})

test('canAccessSettingMenu gates both alarmSetting and webhookAlerts by v2_alarm_settings_menu', () => {
  const allowAlarm = (code: string) => code === ALARM_SETTINGS_PERMISSION
  const denyAll = () => false

  assert.equal(canAccessSettingMenu('alarmSetting', allowAlarm), true)
  assert.equal(canAccessSettingMenu('webhookAlerts', allowAlarm), true)
  assert.equal(canAccessSettingMenu('accountSetting', allowAlarm), true)

  assert.equal(canAccessSettingMenu('alarmSetting', denyAll), false)
  assert.equal(canAccessSettingMenu('webhookAlerts', denyAll), false)
  assert.equal(canAccessSettingMenu('accountSetting', denyAll), true)
  assert.equal(canAccessSettingMenu('webhookAlerts', undefined), false)
})

test('resolvePermissionGuard allows direct navigation when user has alarm permission', () => {
  const webhookRoute = {
    name: 'webhookAlerts',
    path: '/settingCenter/webhook-alerts',
    meta: { code: ALARM_SETTINGS_PERMISSION },
    matched: [{ name: 'settingCenter' }, { name: 'webhookAlerts' }],
  }
  const startLocation = { name: undefined, path: '/', matched: [] }

  const decision = resolvePermissionGuard(webhookRoute, startLocation, [
    { code: ALARM_SETTINGS_PERMISSION },
  ])

  assert.deepEqual(decision, { action: 'allow' })
})

test('resolvePermissionGuard redirects initial unauthorized navigation to avoid blank screen', () => {
  const webhookRoute = {
    name: 'webhookAlerts',
    path: '/settingCenter/webhook-alerts',
    meta: { code: ALARM_SETTINGS_PERMISSION },
    matched: [{ name: 'settingCenter' }, { name: 'webhookAlerts' }],
  }
  const startLocation = { name: undefined, path: '/', matched: [] }

  assert.deepEqual(
    resolvePermissionGuard(webhookRoute, startLocation, [
      { code: 'v2_dashboard' },
    ]),
    {
      action: 'redirect',
      to: { name: 'accountSetting', replace: true },
      showDeniedMessage: true,
    },
  )

  const roleRoute = {
    name: 'roleList',
    path: '/roles',
    meta: { code: 'v2_role_management' },
    matched: [{ name: 'roleList' }],
  }
  assert.deepEqual(resolvePermissionGuard(roleRoute, startLocation, []), {
    action: 'redirect',
    to: '/',
    showDeniedMessage: true,
  })
})

test('resolvePermissionGuard blocks in-app unauthorized navigation and preserves login redirect', () => {
  const webhookRoute = {
    name: 'webhookAlerts',
    path: '/settingCenter/webhook-alerts',
    meta: { code: ALARM_SETTINGS_PERMISSION },
    matched: [{ name: 'settingCenter' }, { name: 'webhookAlerts' }],
  }
  const dashboardRoute = {
    name: 'dashboard',
    path: '/dashboard',
    matched: [{ name: 'layout' }, { name: 'dashboard' }],
  }

  assert.deepEqual(
    resolvePermissionGuard(webhookRoute, dashboardRoute, [
      { code: 'v2_dashboard' },
    ]),
    {
      action: 'block',
      showDeniedMessage: true,
    },
  )

  const loginRoute = {
    name: 'login',
    path: '/login',
    matched: [{ name: 'login' }],
  }
  assert.deepEqual(resolvePermissionGuard(webhookRoute, loginRoute, []), {
    action: 'redirect',
    to: '/',
    showDeniedMessage: false,
  })
})
