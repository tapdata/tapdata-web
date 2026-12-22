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
import { resolveFirstAccessibleMenuName } from '@/views/dashboard/dashboard-view'
import store from '@/vuex'
import { MENU } from './menu'
import { routes } from './routes'

function collectRouteCodes(
  list: readonly RouteRecordRaw[],
  out: Record<string, string | undefined> = {},
) {
  for (const r of list) {
    if (typeof r.name === 'string') {
      out[r.name] = r.meta?.code as string | undefined
    }
    if (r.children?.length) {
      collectRouteCodes(r.children, out)
    }
  }
  return out
}

const routeCodeByName = collectRouteCodes(routes as readonly RouteRecordRaw[])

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
    let matched = true
    if (to.meta.code) {
      matched = permissions?.some((p) => p.code === to.meta.code)
    }
    // 绕开权限判断
    if (matched) {
      if (to.name === 'login' || to.name === 'guide') {
        const isMenuEnabled = store.getters['feature/isMenuEnabled'] as
          | ((name: string) => boolean)
          | undefined
        const fallback = resolveFirstAccessibleMenuName(
          MENU,
          permissions,
          routeCodeByName,
          { isMenuEnabled },
        )
        next(fallback ? { name: fallback } : '/')
      } else {
        next()
      }
    } else if (
      from.name === 'login' ||
      (!from.name && (to.name === 'dashboard' || to.path === '/'))
    ) {
      const isMenuEnabled = store.getters['feature/isMenuEnabled'] as
        | ((name: string) => boolean)
        | undefined
      const fallback = resolveFirstAccessibleMenuName(
        MENU,
        permissions,
        routeCodeByName,
        { isMenuEnabled },
      )
      if (fallback && fallback !== to.name) {
        next({ name: fallback, replace: true })
        return
      }
      Message.error({
        message: i18n.global.t('app_signIn_permission_denied'),
      })
      next(false)
      return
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
