export interface WebhookSwitchRow {
  id: string
  open: boolean
}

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
