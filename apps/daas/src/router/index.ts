import { setPageTitle } from '@tap/shared'
import Cookie from '@tap/shared/src/cookie'
import { getSettingByKey } from '@tap/shared/src/settings'
import { ElMessage as Message } from 'element-plus'

import {
  createRouter,
  createWebHashHistory,
  type RouteRecordRaw,
} from 'vue-router'

import i18n from '@/i18n'
import { ensurePermissions, signOut } from '@/utils/util'
import { resolvePermissionGuard } from '@/utils/webhook-alerts'
import { routes } from './routes'

const router = createRouter({
  history: createWebHashHistory(),
  routes: routes as readonly RouteRecordRaw[],
})

router.beforeEach(async (to, from, next) => {
  if (!to.matched.length) {
    Message.error({
      message: 'Page not found!',
    })
    next(false)
    return
  }
  if (to.meta.title && getSettingByKey('SHOW_PAGE_TITLE')) {
    setPageTitle(i18n.global.t(to.meta.title as string))
  }
  const token = Cookie.get('access_token')
  if (token) {
    let permissions: Awaited<ReturnType<typeof ensurePermissions>> = []

    try {
      permissions = await ensurePermissions()
    } catch {
      signOut()
      return
    }

    //判断当前路由的页面是否有权限，无权限则不跳转，有权限则执行跳转
    const decision = resolvePermissionGuard(to, from, permissions)
    if (decision.action === 'allow') {
      next()
    } else if (decision.action === 'redirect') {
      if (decision.showDeniedMessage) {
        Message.error({
          message: i18n.global.t('app_signIn_permission_denied'),
        })
      }
      next(decision.to)
    } else {
      Message.error({
        message: i18n.global.t('app_signIn_permission_denied'),
      })
      next(false)
    }
  } else if (
    [
      'login',
      'ssoCallback',
      'registry',
      'passwordReset',
      'verificationEmail',
      'registyResult',
    ].includes(to.name as string)
  ) {
    if (to.name === 'login' && to.query?.sso === '1') {
      sessionStorage.setItem('samlManualLogin', '1')
      next({ name: 'login' })
    } else {
      next()
    }
  } else {
    sessionStorage.setItem('lastLocationHref', location.href)
    const ssoFromRoute = to.query?.sso === '1'
    const ssoFromUrl =
      new URLSearchParams(window.location.search).get('sso') === '1'
    if (ssoFromRoute || ssoFromUrl) {
      // Keep the control flag out of the visible login URL. The login page
      // consumes this one-time flag and stays available for manual SSO.
      sessionStorage.setItem('samlManualLogin', '1')
    }
    next('/login')
  }
})

export default router
