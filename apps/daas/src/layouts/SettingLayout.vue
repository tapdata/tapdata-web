<script setup lang="ts">
import { useI18n } from '@tap/i18n'
import { Cookie } from '@tap/shared'
import { ElMessage } from 'element-plus'
import { computed, inject, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useStore } from 'vuex'
import { SettingList } from '@/router/menu'
import { canAccessSettingMenu } from '@/utils/webhook-alerts'
import Wrapper from './Wrapper.vue'

const store = useStore()
const router = useRouter()
const route = useRoute()
const { t } = useI18n()
const hasPermissionByCode = inject<(code: string) => boolean>(
  'hasPermissionByCode',
)

watch(
  () => [route.name, route.query.from],
  () => {
    if (
      route.name !== 'alarmSetting' ||
      route.query.from !== 'notificationSetting'
    )
      return
    ElMessage.info(t('notification_setting_offline_notice'))
    const query = { ...route.query }
    delete query.from
    router.replace({ name: 'alarmSetting', query })
  },
  { immediate: true },
)

const isMenuEnabled = computed(() => store.getters['feature/isMenuEnabled'])

const settingList = computed(() => {
  const list = []

  if (Cookie.get('isAdmin')) {
    list.push({
      icon: 'setting',
      name: 'account_systemSetting',
      key: 'settings',
      size: 20,
    })
  }

  return list.concat(
    SettingList.filter(
      (item) =>
        !item.hidden &&
        isMenuEnabled.value(item.key) &&
        canAccessSettingMenu(item.key, hasPermissionByCode),
    ),
  )
})

const handleSelectMenu = (name: string) => {
  router.push({
    name,
  })
}
</script>

<template>
  <Wrapper>
    <template #sidebar>
      <div style="flex: 0 0 220px" />
      <el-aside
        class="layout-side position-fixed"
        width="220px"
        style="margin-top: 64px"
      >
        <el-menu
          unique-opened
          class="flex flex-column flex-1 gap-2 border-end-0"
          :default-active="route.name"
          :collapse-transition="false"
          @select="handleSelectMenu"
        >
          <el-menu-item index="dashboard">
            <VIcon size="18">left</VIcon>
            <template #title>
              <span class="ml-2 fs-6 fw-sub">{{
                $t('public_button_back')
              }}</span>
            </template>
          </el-menu-item>
          <div class="px-4"><el-divider class="my-0" /></div>
          <el-menu-item
            v-for="menu in settingList"
            :key="menu.key"
            :index="menu.key"
          >
            <VIcon size="16" class="menu-icon">{{ menu.icon }}</VIcon>
            <template #title>
              <span class="ml-4 title">{{ $t(menu.name) }}</span>
            </template>
          </el-menu-item>
        </el-menu>
      </el-aside>
    </template>

    <template #content>
      <RouterView />
    </template>
  </Wrapper>
</template>
