export interface WebhookSwitchRow {
  id: string
  open: boolean
}

export interface PermissionItem {
  code?: string
}

export interface GuardRouteLike {
  name?: string | symbol | null
  path?: string
  meta?: Record<PropertyKey, unknown>
  matched?: readonly { name?: string | symbol | null }[]
}

export type PermissionGuardDecision =
  | { action: 'allow' }
  | {
      action: 'redirect'
      to: string | { name: string; replace: true }
      showDeniedMessage: boolean
    }
  | { action: 'block'; showDeniedMessage: true }

export const ALARM_SETTINGS_PERMISSION = 'v2_alarm_settings_menu'

const ALARM_SETTING_MENU_KEYS = new Set(['alarmSetting', 'webhookAlerts'])

export function canAccessSettingMenu(
  key: string,
  hasPermissionByCode?: (code: string) => boolean,
): boolean {
  if (!ALARM_SETTING_MENU_KEYS.has(key)) {
    return true
  }
  return Boolean(hasPermissionByCode?.(ALARM_SETTINGS_PERMISSION))
}

export function resolvePermissionGuard(
  to: GuardRouteLike,
  from: GuardRouteLike,
  permissions?: readonly PermissionItem[] | null,
): PermissionGuardDecision {
  const requiredCode = to.meta?.code
  const matched = requiredCode
    ? Boolean(permissions?.some((p) => p.code === requiredCode))
    : true

  if (matched) {
    if (to.name === 'login' || to.name === 'guide') {
      return { action: 'redirect', to: '/', showDeniedMessage: false }
    }
    return { action: 'allow' }
  }

  if (from.name === 'login') {
    return { action: 'redirect', to: '/', showDeniedMessage: false }
  }

  const isInitialNavigation = !from.matched?.length
  if (isInitialNavigation) {
    const inSettingCenter =
      to.path?.startsWith('/settingCenter') ||
      Boolean(to.matched?.some((record) => record.name === 'settingCenter'))
    return {
      action: 'redirect',
      to: inSettingCenter ? { name: 'accountSetting', replace: true } : '/',
      showDeniedMessage: true,
    }
  }

  return { action: 'block', showDeniedMessage: true }
}

export async function toggleWebhookSwitch(
  row: WebhookSwitchRow,
  closeFn: (id: string) => Promise<unknown>,
  openFn: (id: string) => Promise<unknown>,
): Promise<boolean> {
  const method = row.open ? closeFn : openFn
  await method(row.id)
  row.open = !row.open
  return row.open
}
