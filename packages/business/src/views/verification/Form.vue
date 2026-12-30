<script setup lang="ts">
import {
  type InspectAgent,
  type AgentMode,
  groupType,
  inspectAgentMode,
  inspectAgentOptions,
  inspectAgentSettings,
  showAgentGroupOption,
} from './inspect-agent'
import { findAccessNodeInfo } from '@tap/api/src/core/cluster'
import { fetchDatabaseTypes } from '@tap/api/src/core/database-types'
import {
  findOneInspect,
  getTaskList,
  patchInspect,
  postInspect,
} from '@tap/api/src/core/inspects'
import {
  fetchInspectReceiverPreview,
  type AlarmReceiver,
  type AlarmReceiverPreviewEmail,
} from '@tap/api/src/core/alarm'
import { getTaskById } from '@tap/api/src/core/task'
import { useRequest } from '@tap/api/src/request'
import { Modal } from '@tap/component/src/modal'
import { useI18n } from '@tap/i18n'
import SystemAlarmDependencyNotice from '../../components/SystemAlarmDependencyNotice.vue'
import AlarmReceiverSelector from '../../components/AlarmReceiverSelector.vue'
import { useSystemAlarmStatus } from '../../composables/useSystemAlarmStatus'
import Time from '@tap/shared/src/time.js'
import { cloneDeep } from 'lodash-es'
import {
  computed,
  onBeforeUnmount,
  onMounted,
  provide,
  reactive,
  ref,
  useTemplateRef,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'

import PageContainer from '../../components/PageContainer.vue'
import ConditionBox from './components/ConditionBox.vue'
import { TABLE_PARAMS } from './components/const.js'
import { inspectMethod as inspectMethodMap } from './const.js'
import {
  formatInspectReceiverPreviewSource,
  initialInspectAlarm,
  inspectReceiverPreviewEmailCount,
  inspectReceiverPreviewRequest,
  shouldResetInspectReceivers,
} from './alarm-receivers'

import type { SelectV2Instance } from 'element-plus'

interface Timing {
  intervals: number
  intervalsUnit: string
  start: number
  end: number
}

interface Limit {
  keep: number
}

interface AlarmSetting {
  type: string
  key: string
  notify: string[]
  open: boolean
  params?: {
    maxDifferentialRows?: number
    maxDifferentialValues?: number
  }
}

interface FormData {
  flowId: string
  name: string
  mode: 'manual' | 'cron'
  inspectDifferenceMode: string
  inspectMethod: string
  cdcBeginDate: string
  cdcEndDate: string
  cdcDuration: string
  timing: Timing
  limit: Limit
  enabled: boolean
  tasks: any[]
  taskMode: 'pipeline' | 'random'
  errorNotifys: string[]
  inconsistentNotifys: string[]
  checkTableThreadNum: number
  alarmSettings: AlarmSetting[]
  alarmReceivers: AlarmReceiver[] | null
  emailReceivers?: string[] | null
  ignoreTimePrecision?: boolean
  treatEmptyStringAsNull?: boolean
}

interface Task {
  taskId: string
  source: any
  target: any
  fullMatch: boolean
  showAdvancedVerification?: boolean
  script?: string
  webScript?: string
  jsEngineName?: string
}

const router = useRouter()
const route = useRoute()
const { locale, t } = useI18n()
useSystemAlarmStatus(
  () => (route.params.id ? String(route.params.id) : undefined),
  'inspect',
)

const loading = ref(false)
const timeUnitOptions = ['second', 'minute', 'hour', 'day', 'week', 'month']
const isDbClone = ref(false)
const taskName = ref('')
const defaultTime = ref([
  new Date(2025, 1, 1, 0, 0, 0),
  new Date(2025, 2, 1, 23, 59, 59),
])
const conditionList = ref([])

const taskSelect = useTemplateRef<SelectV2Instance>('taskSelect')

const SyncTypeMap = {
  migrate: t('public_task_type_migrate'),
  sync: t('public_task_type_sync'),
}

const TaskTypeMap = {
  initial_sync: t('public_task_type_initial_sync'),
  cdc: t('public_task_type_cdc'),
  'initial_sync+cdc': t('public_task_type_initial_sync_and_cdc'),
}

const STATUS_MAP = {
  edit: {
    text: t('public_status_edit'),
    type: 'info',
  },
  wait_start: {
    text: t('public_status_wait_run'),
  },
  starting: {
    text: t('public_status_starting'),
    in: ['preparing', 'scheduling', 'wait_run'],
  },
  running: {
    text: t('public_status_running'),
    type: 'primary',
  },
  complete: {
    text: t('public_status_finished'),
    type: 'success',
  },
  stopping: {
    text: t('public_status_stopping'),
    type: '',
  },
  stop: {
    text: t('public_status_stop'),
    type: 'info',
  },
  error: {
    text: t('public_status_error'),
    type: 'danger',
  },
  renewing: {
    text: t('public_status_renewing'),
  },
  renew_failed: {
    text: t('public_status_renew_failed'),
  },
  deleting: {
    text: t('public_status_deleting'),
  },
  delete_failed: {
    text: t('public_status_delete_failed'),
  },
  deleted: {
    text: t('public_status_deleted'),
  },
}

const agentLabel = (agent: InspectAgent) => {
  const name = agent.agentName || agent.hostName || agent.processId
  return agent.status === 'running'
    ? name
    : `${name} (${t('public_agent_status_offline')})`
}

const isDaas = import.meta.env.VUE_APP_PLATFORM === 'DAAS'
const agentMode = ref<AgentMode>('auto')
const agents = ref<InspectAgent[]>([])
const agentGroups = ref<InspectAgent[]>([])
const groupMembers = computed(
  () =>
    agentGroups.value.find((g) => g.processId === form.preferredAgentGroupId)
      ?.accessNodes || [],
)
function changeAgentMode(mode: AgentMode) {
  agentMode.value = mode
  form.preferredAgentId = ''
  form.preferredAgentGroupId = ''
  form.priorityProcessId = ''
  if (mode !== 'auto') loadAgents()
}
const loadingAgents = ref(false)
const loadAgents = async () => {
  if (loadingAgents.value) return
  loadingAgents.value = true
  try {
    const nodes: InspectAgent[] = await findAccessNodeInfo({})
    agents.value = inspectAgentOptions(nodes)
    agentGroups.value = nodes.filter((n) => n.accessNodeType === groupType)
  } catch {
    agents.value = []
    agentGroups.value = []
    ElMessage.error(t('packages_business_inspect_agent_load_failed'))
  } finally {
    loadingAgents.value = false
  }
}

const form = reactive({
  id: undefined as string | undefined,
  preferredAgentId: '',
  preferredAgentGroupId: '',
  priorityProcessId: '',
  flowId: '',
  name: '',
  mode: 'manual',
  inspectDifferenceMode: 'All',
  inspectMethod: 'row_count',
  cdcBeginDate: '',
  cdcEndDate: '',
  cdcDuration: '',
  timing: {
    intervals: 24 * 60,
    intervalsUnit: 'minute',
    start: Time.now(),
    end: Time.now() + 24 * 60 * 60 * 1000,
  },
  limit: {
    keep: 100,
  },
  enabled: true,
  // tasks: [],
  taskMode: 'pipeline',
  errorNotifys: ['SYSTEM', 'EMAIL'],
  inconsistentNotifys: ['SYSTEM', 'EMAIL'],
  checkTableThreadNum: 10,
  roundingMode: 'HALF_UP',
  treatEmptyStringAsNull: true,
  alarmSettings: [
    {
      type: 'INSPECT',
      key: 'INSPECT_TASK_ERROR',
      notify: ['SYSTEM', 'EMAIL'],
      open: true,
    },
    {
      type: 'INSPECT',
      key: 'INSPECT_COUNT_ERROR',
      notify: ['SYSTEM', 'EMAIL'],
      open: true,
      params: {
        maxDifferentialRows: 0,
      },
    },
    {
      type: 'INSPECT',
      key: 'INSPECT_VALUE_ERROR',
      notify: ['SYSTEM', 'EMAIL'],
      open: true,
      params: {
        maxDifferentialValues: 0,
      },
    },
  ],
  // null means system default; [] is an explicit custom selection with no receivers.
  alarmReceivers: null as AlarmReceiver[] | null,
  emailReceivers: null as string[] | null,
})

const alarmReceiverMode = computed({
  get: () => (form.alarmReceivers === null ? 'SYSTEM_DEFAULT' : 'CUSTOM'),
  set: (mode: 'SYSTEM_DEFAULT' | 'CUSTOM') => {
    if (mode === 'SYSTEM_DEFAULT') {
      alarmReceiverInvalid.value = false
      resetInspectReceivers.value = Boolean(form.id)
      form.alarmReceivers = null
      form.emailReceivers = null
    } else if (form.alarmReceivers === null) {
      resetInspectReceivers.value = false
      form.alarmReceivers = []
      form.emailReceivers = []
    }
  },
})
const customAlarmReceivers = computed({
  get: () => form.alarmReceivers || [],
  set: (receivers: AlarmReceiver[]) => {
    form.alarmReceivers = receivers
    form.emailReceivers = null
  },
})

const requiredValidator = (msg: string, check?: () => boolean) => {
  return (rule: any, value: any, callback: any) => {
    const valid = check ? check() : true
    if (valid && !value) {
      callback(new Error(msg))
    } else {
      callback()
    }
  }
}

const checkMode = () => {
  return form.mode === 'cron'
}

const rules = ref({
  flowId: [
    {
      validator: requiredValidator(
        t('packages_business_verification_tasksDataFlow'),
      ),
    },
  ],
  name: [
    {
      validator: requiredValidator(
        t('packages_business_verification_tasksJobName'),
      ),
    },
  ],
  'timing.start': [
    {
      validator: requiredValidator(
        t('packages_business_verification_tasksTime'),
        checkMode,
      ),
    },
  ],
  'timing.intervals': [
    {
      validator: requiredValidator(
        t('packages_business_verification_tasksVerifyInterval'),
        checkMode,
      ),
    },
  ],
  cdcBeginDate: [
    {
      validator: requiredValidator(
        t('packages_business_verification_form_qingshurukaishi'),
        () => {
          return form.inspectMethod === 'cdcCount'
        },
      ),
    },
  ],
})

const edges = ref([])
const allStages = ref([])
const typTipMap = ref({
  row_count: t('packages_business_verification_fastCountTip'),
  field: t('packages_business_verification_contentVerifyTip'),
  jointField: t('packages_business_verification_jointFieldTip'),
  hash: t('packages_business_verification_hashVerifyTip'),
  custom_query: t('packages_business_verification_custom_query_tip'),
})
const jointErrorMessage = ref('')
const errorMessageLevel = ref('')
const autoAddTableLoading = ref(false)
const taskOptionCache = ref(null)
const baseForm = ref(null)
const conditionBox = ref(null)
const activePanel = ref('condition')
const alarmReceiverInvalid = ref(false)
const resetInspectReceivers = ref(false)
const receiverPreviewCount = ref<number | null>(null)
const receiverPreviewEmails = ref<AlarmReceiverPreviewEmail[]>([])
const receiverPreviewDetailsOpen = ref(false)
const receiverPreviewFailed = ref(false)
const receiverPreviewRestricted = ref(false)
const receiverPreviewStale = ref(false)
const receiverPreviewReady = ref(false)
const receiverPreviewRows = computed(() => {
  const formatter = new Intl.ListFormat(locale.value)
  return receiverPreviewEmails.value.map(({ email, sources }) => ({
    email,
    sourceLabel: formatter.format(
      (sources ?? []).map((source) =>
        formatInspectReceiverPreviewSource(source, t),
      ),
    ),
  }))
})
let receiverPreviewTimer: ReturnType<typeof setTimeout> | undefined
let receiverPreviewVersion = 0

const loadReceiverPreview = async () => {
  const version = ++receiverPreviewVersion
  receiverPreviewFailed.value = false
  receiverPreviewRestricted.value = false
  try {
    const preview = await fetchInspectReceiverPreview(
      inspectReceiverPreviewRequest(form),
    )
    if (version !== receiverPreviewVersion) return
    receiverPreviewCount.value = inspectReceiverPreviewEmailCount(preview)
    receiverPreviewEmails.value = Array.isArray(preview?.emails)
      ? preview.emails
      : []
    receiverPreviewFailed.value = false
    receiverPreviewStale.value = false
  } catch (error) {
    if (version !== receiverPreviewVersion) return
    const code =
      (error as any)?.response?.data?.code ||
      (error as any)?.response?.data?.errorCode ||
      (error as any)?.code
    receiverPreviewRestricted.value = code === 'insufficient.permissions'
    if (!receiverPreviewRestricted.value) console.error(error)
    receiverPreviewCount.value = null
    receiverPreviewEmails.value = []
    receiverPreviewFailed.value = true
    receiverPreviewStale.value = false
  }
}

watch(
  () => [form.id, form.flowId, form.alarmReceivers, form.emailReceivers],
  () => {
    if (!receiverPreviewReady.value) return
    // Invalidate an in-flight request immediately; its response must not win during debounce.
    receiverPreviewVersion += 1
    receiverPreviewStale.value = true
    if (receiverPreviewTimer) clearTimeout(receiverPreviewTimer)
    receiverPreviewTimer = setTimeout(() => {
      loadReceiverPreview()
    }, 300)
  },
  { deep: true, immediate: true },
)

let disposed = false
onBeforeUnmount(() => {
  disposed = true
  if (receiverPreviewTimer) clearTimeout(receiverPreviewTimer)
  receiverPreviewVersion += 1
})

const isCurrentInspect = () =>
  !disposed && (form.id || '') === (route.params.id || '')

const saveDisabled = computed(() => {
  return (
    !isCurrentInspect() ||
    ['error', 'incomplete'].includes(errorMessageLevel.value) ||
    (alarmReceiverMode.value === 'CUSTOM' && alarmReceiverInvalid.value) ||
    autoAddTableLoading.value ||
    loading.value
  )
})

const isCountOrHash = computed(() => {
  return form.inspectMethod === 'row_count' || form.inspectMethod === 'hash'
})

onMounted(() => {
  // 设置form.taskMode
  const taskMode = route.query.taskMode
  if (taskMode) {
    form.taskMode = taskMode
  }

  const id = route.params.id
  if (id) {
    getData(id).finally(() => {
      receiverPreviewReady.value = true
      loadReceiverPreview()
    })
  } else {
    receiverPreviewReady.value = true
    loadReceiverPreview()
  }
})

const {
  data: taskOptions,
  loading: taskOptionsLoading,
  run: runFetchTaskOptions,
} = useRequest<[]>(
  () => {
    return getTaskList()
  },
  {
    manual: true,
    initialData: [],
  },
)

const getData = async (id: string) => {
  try {
    const data = await findOneInspect({
      filter: JSON.stringify({
        where: {
          id,
        },
      }),
    })

    if (data) {
      if (form.taskMode === 'pipeline' && data.flowId) {
        taskName.value = data.taskDto.name
        applyTask(data.taskDto, undefined, false)
      }

      data.tasks = data.tasks.map((t) => {
        t.source = Object.assign({}, TABLE_PARAMS, t.source)
        t.target = Object.assign({}, TABLE_PARAMS, t.target)

        if (t.source.nodeId) {
          t.source.currentLabel = `${t.source.nodeName} / ${t.source.connectionName}`
          t.target.currentLabel = `${t.target.nodeName} / ${t.target.connectionName}`
        }
        t.id = t.taskId
        t.modeType = t.source.columns ? 'custom' : 'all'
        t.fieldMappingText = Object.entries(t.fieldMapping || {})
          .map(([source, target]) => `${source}=${target}`)
          .join('\n')

        return t
      })

      if (!data.timing) {
        data.timing = form.timing
      }
      data.taskMode = data.flowId ? 'pipeline' : 'random'

      // 历史数据，默认不打开；新数据默认打开
      const { alarmSettings = [] } = data
      data.alarmSettings =
        form.alarmSettings?.map((t) => {
          const f = alarmSettings.find((item) => item.key === t.key)
          if (f) return Object.assign(t, f)
          t.notify = []
          t.open = false
          return t
        }) || []

      conditionList.value = data.tasks

      delete data.tasks

      Object.assign(form, data)
      form.preferredAgentId = data.preferredAgentId || ''
      form.preferredAgentGroupId = data.preferredAgentGroupId || ''
      form.priorityProcessId = data.priorityProcessId || ''
      agentMode.value = inspectAgentMode(
        form.preferredAgentId,
        form.preferredAgentGroupId,
      )
      if (agentMode.value !== 'auto') await loadAgents()
    }
  } catch (error) {
    console.error(error)
  }
}

const getFlowStages = async (id: string, cb?: () => void) => {
  loading.value = true
  try {
    id = id || form.flowId
    const data = await getTaskById(id)
    loading.value = false
    applyTask(data, cb)
  } catch {
    loading.value = false
  }
}

const applyTask = (task: any, cb?: () => void, inheritReceivers = true) => {
  isDbClone.value = task.syncType === 'migrate'
  if (inheritReceivers && !form.id && form.taskMode === 'pipeline') {
    const alarm = initialInspectAlarm(task)
    resetInspectReceivers.value = false
    form.alarmReceivers = cloneDeep(alarm.alarmReceivers)
    form.emailReceivers = alarm.emailReceivers
  }
  const dagEdges = task.dag?.edges || []
  const nodes = task.dag?.nodes || []

  if (!dagEdges.length) {
    if (cb) {
      setTimeout(() => {
        cb()
        loading.value = false
      }, 800)
    } else {
      loading.value = false
    }
    return { items: [], total: 0 }
  }
  const stages = []
  nodes.forEach((n) => {
    const outputLanes = []
    const inputLanes = []
    dagEdges.forEach((e) => {
      if (e.source === n.id) {
        outputLanes.push(e.target)
      }
      if (e.target === n.id) {
        inputLanes.push(e.source)
      }
    })
    stages.push(
      Object.assign({}, n, {
        outputLanes,
        inputLanes,
      }),
    )
  })

  edges.value = dagEdges
  allStages.value = stages

  if (cb) {
    setTimeout(() => {
      cb()
      loading.value = false
    }, 800)
  }
}

const timingChangeHandler = (times: any) => {
  form.timing.start = times?.[0] || ''
  form.timing.end = times?.[1] || ''
}

const goBack = async () => {
  const confirmed = await Modal.confirm(
    t('packages_business_verification_backConfirmTitle'),
    t('packages_business_verification_backConfirmMessage'),
  )

  if (confirmed) {
    router.back()
  }
}

const save = async (saveOnly = false) => {
  await baseForm.value.validate(async (valid: boolean) => {
    if (valid && isCurrentInspect()) {
      if (agentMode.value === 'manual' && !form.preferredAgentId)
        return ElMessage.error(t('packages_business_choose_agent'))
      if (agentMode.value === 'group' && !form.preferredAgentGroupId)
        return ElMessage.error(t('packages_business_choose_agent_group'))
      let tasks = conditionList.value
      // 自动过滤出完整数据，以及索引字段数量不相等的情况
      tasks = tasks.filter((t) => {
        if (form.inspectMethod === 'custom_query') {
          return (
            t.source.connectionId &&
            t.target.connectionId &&
            t.source.customQuery?.trim() &&
            t.target.customQuery?.trim()
          )
        }
        if (
          form.inspectMethod === 'row_count' ||
          form.inspectMethod === 'hash'
        ) {
          return t.source.table && t.target.table
        }
        return (
          t.source.sortColumn &&
          t.source.sortColumn.split(',').length ===
            t.target.sortColumn.split(',').length
        )
      })

      if (!tasks.length) {
        return ElMessage.error(
          t('packages_business_verification_tasksVerifyCondition'),
        )
      }
      const validateMsg = await conditionBox.value.validate()
      if (!isCurrentInspect()) return
      if (validateMsg) {
        return ElMessage.error(validateMsg)
      }

      if (form.inspectMethod === 'jointField') {
        tasks.forEach((item) => {
          item.fullMatch = false
        })
      } else {
        tasks.forEach((item) => {
          item.fullMatch = true
        })
      }
      if (form && form.createTime && form.last_updated) {
        delete form.createTime
        delete form.last_updated
      }

      const alarmSettingsKeys =
        form.inspectMethod === 'row_count'
          ? ['INSPECT_TASK_ERROR', 'INSPECT_COUNT_ERROR']
          : ['INSPECT_TASK_ERROR', 'INSPECT_VALUE_ERROR']
      const alarmSettings = form.alarmSettings.filter((t) =>
        alarmSettingsKeys.includes(t.key),
      )

      await (form.id ? patchInspect : postInspect)(
        Object.assign({}, form, {
          ...inspectAgentSettings(
            agentMode.value,
            form.preferredAgentId,
            form.preferredAgentGroupId,
            form.priorityProcessId,
          ),
          fullMatchKeep: form.keep,
          status: saveOnly ? 'waiting' : 'scheduling',
          ping_time: 0,
          tasks: tasks.map(
            ({
              taskId,
              source,
              target,
              fullMatch,
              showAdvancedVerification,
              script,
              webScript,
              jsEngineName,
              modeType,
              sortFields,
              fieldMappingText,
              customQueryConfig,
            }) => {
              if (modeType === 'all') {
                source.columns = null
                target.columns = null
              }

              if (webScript && webScript !== '') {
                script = `function validate(sourceRow){${webScript}}`
              }

              if (
                source.enableCustomCommand &&
                source.databaseType.toLowerCase().includes('mongo')
              ) {
                source.customCommand.params.collection = source.tableName

                if (source.customCommand.command === 'executeQuery') {
                  source.customCommand.params.op = 'find'
                }
              }

              if (
                target.enableCustomCommand &&
                target.databaseType.toLowerCase().includes('mongo')
              ) {
                target.customCommand.params.collection = target.tableName

                if (target.customCommand.command === 'executeQuery') {
                  target.customCommand.params.op = 'find'
                }
              }

              const newSource = cloneDeep(source)
              const newTarget = cloneDeep(target)
              newSource.fields = []
              newTarget.fields = []

              return {
                taskId,
                customQueryConfig: customQueryConfig
                  ? { ...customQueryConfig, detailLimit: form.limit.keep }
                  : undefined,
                source: newSource,
                target: newTarget,
                fullMatch,
                showAdvancedVerification,
                script,
                webScript,
                jsEngineName,
                sortFields:
                  typeof sortFields === 'string'
                    ? sortFields
                        .split(',')
                        .map((field) => field.trim())
                        .filter(Boolean)
                    : sortFields,
                fieldMapping: Object.fromEntries(
                  (fieldMappingText || '')
                    .split('\n')
                    .map((line) => line.trim())
                    .filter(Boolean)
                    .map((line) => {
                      const separator = line.indexOf('=')
                      return separator === -1
                        ? [line, line]
                        : [
                            line.slice(0, separator).trim(),
                            line.slice(separator + 1).trim(),
                          ]
                    }),
                ),
              }
            },
          ),
          platformInfo: {
            agentType: 'private',
          },
          byFirstCheckId: '',
          browserTimezoneOffset: new Date().getTimezoneOffset(),
          alarmSettings,
          alarmReceivers: form.alarmReceivers,
          useSystemDefaultReceivers: shouldResetInspectReceivers(
            Boolean(form.id),
            resetInspectReceivers.value,
            form.alarmReceivers,
          ),
        }),
      )
      ElMessage.success(t('public_message_save_ok'))
      router.back() // back 保留上个路由的参数
    }
  })
}

const handleChangeAlarmItem = () => {
  form.alarmSettings[0].open = !!form.alarmSettings[0].notify.length
  form.alarmSettings[1].open = !!form.alarmSettings[1].notify.length
  form.alarmSettings[2].open = !!form.alarmSettings[2].notify.length
}

const handleChangeAlarm = (val: boolean, index = 0) => {
  form.alarmSettings[index].notify = val ? ['SYSTEM', 'EMAIL'] : []
}

const handleChangeInspectMethod = () => {
  setVerifyName()
  handleChangeAlarm(true, 0)
  handleChangeAlarm(true, 1)
  handleChangeAlarm(true, 2)
  handleChangeAlarmItem()
  conditionBox.value.validate()
}

const setVerifyName = () => {
  // 任务模式
  if (form.taskMode === 'pipeline') {
    form.name = `${taskName.value} - ${inspectMethodMap[form.inspectMethod]}`
  }
}

const handleSelectTask = (taskId: any) => {
  conditionList.value = []
  taskName.value = taskSelect.value!.selectedLabel as string
  setVerifyName()
  getFlowStages(taskId, conditionBox.value.autoAddTable)
}

const ConnectorMap = ref({})

const runfetchDatabaseTypes = async () => {
  const databaseItems = await fetchDatabaseTypes()

  ConnectorMap.value = databaseItems.reduce((map, item) => {
    map[item.type] = {
      name: item.name,
      pdkHash: item.pdkHash,
      isNullsLast: item.tags?.includes('NullsLast'),
      capabilityMap:
        item.capabilities?.reduce((map, item) => {
          map[item.id] = true
          return map
        }, {}) || {},
    }
    return map
  }, {})
}

const openTaskSelect = () => {
  taskSelect.value?.focus()
  taskSelect.value?.$el.querySelector('input').click()
}

const handleOpenTask = (task: any) => {
  window.open(
    router.resolve({
      name: task.syncType === 'migrate' ? 'MigrationMonitor' : 'TaskMonitor',
      params: {
        id: task.id,
      },
    }).href,
  )
}

runfetchDatabaseTypes()

provide('formData', form)
provide('conditionList', conditionList)
provide('ConnectorMap', ConnectorMap)
</script>

<template>
  <PageContainer
    v-loading="loading"
    mode="auto"
    content-class="flex flex-column flex-1 min-h-0 overflow-auto px-6 position-relative"
  >
    <ElForm
      ref="baseForm"
      class="grey"
      label-position="top"
      :model="form"
      :rules="rules"
      :validate-on-rule-change="false"
    >
      <div class="flex gap-4">
        <ElFormItem
          v-if="form.taskMode === 'pipeline'"
          required
          class="form-item"
          prop="flowId"
          :label="`${$t('packages_business_verification_chooseJob')}`"
        >
          <el-select-v2
            ref="taskSelect"
            v-model="form.flowId"
            class="form-input"
            filterable
            :fit-input-width="false"
            :item-height="46"
            :options="taskOptions"
            :loading="taskOptionsLoading"
            :props="{
              label: 'name',
              value: 'id',
            }"
            popper-class="task-option-popper"
            @change="handleSelectTask"
            @visible-change="runFetchTaskOptions"
          >
            <template #label>
              <span>{{ taskName }}</span>
            </template>
            <template #default="{ item }">
              <div class="flex align-center lh-base gap-2 task-option-item">
                <div class="min-w-0">
                  <div class="flex align-center gap-2">
                    <span :title="item.name" class="ellipsis">{{
                      item.name
                    }}</span>
                    <el-tag
                      class="border-0"
                      :type="STATUS_MAP[item.status].type"
                      disable-transitions
                      size="small"
                      >{{ STATUS_MAP[item.status].text }}</el-tag
                    >
                  </div>
                  <div
                    v-if="item.syncType"
                    class="text-disabled fs-8 flex align-center"
                  >
                    {{ SyncTypeMap[item.syncType] }}
                    <el-divider direction="vertical" />
                    <span>{{ TaskTypeMap[item.type] }}</span>
                  </div>
                </div>

                <el-button
                  v-if="item.syncType"
                  text
                  class="ml-auto task-option-item-button"
                  @click.stop="handleOpenTask(item)"
                >
                  <template #icon>
                    <el-icon>
                      <i-mingcute-external-link-line />
                    </el-icon>
                  </template>
                </el-button>
              </div>
            </template>
          </el-select-v2>
        </ElFormItem>

        <ElFormItem
          required
          class="form-item"
          prop="name"
          :label="`${$t('packages_business_verification_task_name')}`"
        >
          <ElInput v-model="form.name" class="form-input" />
        </ElFormItem>
      </div>

      <ElFormItem
        required
        class="form-item"
        :label="`${$t('packages_business_verification_type')}`"
      >
        <div>
          <el-radio-group
            v-model="form.inspectMethod"
            class="align-top is-button"
            @change="handleChangeInspectMethod"
          >
            <el-radio-button
              value="row_count"
              style="--el-radio-button-checked-bg-color: transparent"
            >
              <div class="flex align-center gap-2">
                <VIcon size="16">Lightning</VIcon>
                {{ inspectMethodMap['row_count'] }}
              </div>
            </el-radio-button>
            <el-radio-button
              value="field"
              style="--el-radio-button-checked-bg-color: transparent"
            >
              <div class="flex align-center gap-2">
                <VIcon size="16">LucideTable</VIcon>
                {{ inspectMethodMap['field'] }}
              </div>
            </el-radio-button>
            <el-radio-button
              value="jointField"
              style="--el-radio-button-checked-bg-color: transparent"
            >
              <div class="flex align-center gap-2">
                <VIcon size="16">LucideLink</VIcon>
                {{ inspectMethodMap['jointField'] }}
              </div>
            </el-radio-button>
            <el-radio-button
              value="hash"
              style="--el-radio-button-checked-bg-color: transparent"
            >
              <div class="flex align-center gap-2">
                <VIcon size="16">LucideHash</VIcon>
                {{ inspectMethodMap['hash'] }}
              </div>
            </el-radio-button>
            <el-radio-button
              value="custom_query"
              style="--el-radio-button-checked-bg-color: transparent"
            >
              <div class="flex align-center gap-2">
                <VIcon size="16">code-json</VIcon>
                {{ inspectMethodMap['custom_query'] }}
              </div>
            </el-radio-button>
          </el-radio-group>
          <div v-if="typTipMap[form.inspectMethod]" class="font-color-light">
            <VIcon class="align-middle mr-1">info</VIcon>
            <span class="align-middle fs-8">{{
              typTipMap[form.inspectMethod]
            }}</span>
          </div>
        </div>
      </ElFormItem>

      <ElCollapse
        v-model="activePanel"
        class="collapse-fill has-sticky last-item-noborder"
        accordion
        expand-icon-position="left"
        style="--collapse-padding-primary: 0"
      >
        <ElCollapseItem name="1">
          <template #title>
            <span>{{
              $t('packages_business_verification_form_gaojipeizhi')
            }}</span>
          </template>
          <ElFormItem
            class="form-item"
            prop="preferredAgentId"
            :label="$t('packages_business_inspect_agent')"
          >
            <ElSelect
              :model-value="agentMode"
              class="form-select"
              @change="changeAgentMode"
            >
              <ElOption
                value="auto"
                :label="$t('packages_business_inspect_agent_auto')"
              />
              <ElOption
                value="manual"
                :label="$t('packages_business_connection_form_manual')"
              />
              <ElOption
                v-if="showAgentGroupOption(isDaas, agentMode)"
                value="group"
                :disabled="!isDaas"
                :label="$t('packages_business_connection_form_group')"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem
            v-if="agentMode === 'group'"
            class="form-item"
            :label="$t('packages_business_choose_agent_group')"
            required
          >
            <ElSelect
              v-model="form.preferredAgentGroupId"
              :disabled="!isDaas"
              class="form-select"
              filterable
              :loading="loadingAgents"
              @change="form.priorityProcessId = ''"
              @visible-change="(open) => open && loadAgents()"
            >
              <ElOption
                v-for="group in agentGroups"
                :key="group.processId"
                :value="group.processId"
                :label="group.accessNodeName || group.processId"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem
            v-if="agentMode === 'group' && form.preferredAgentGroupId"
            class="form-item"
            :label="$t('packages_business_priorityProcessId')"
          >
            <ElSelect
              v-model="form.priorityProcessId"
              :disabled="!isDaas"
              class="form-select"
              filterable
              :empty-values="[null, undefined]"
              :loading="loadingAgents"
              @visible-change="(open) => open && loadAgents()"
            >
              <ElOption
                value=""
                :label="$t('packages_business_inspect_agent_auto')"
              />
              <ElOption
                v-for="agent in groupMembers"
                :key="agent.processId"
                :value="agent.processId"
                :label="agentLabel(agent)"
                :disabled="agent.status !== 'running'"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem
            v-if="agentMode === 'manual'"
            class="form-item"
            :label="$t('packages_business_choose_agent')"
            required
          >
            <ElSelect
              v-model="form.preferredAgentId"
              class="form-select"
              filterable
              :loading="loadingAgents"
              @visible-change="(open) => open && loadAgents()"
            >
              <ElOption
                v-for="agent in agents"
                :key="agent.processId"
                :value="agent.processId"
                :disabled="agent.status !== 'running'"
                :label="agentLabel(agent)"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem
            v-if="!['hash', 'custom_query'].includes(form.inspectMethod)"
            class="form-item"
            prop="inspectDifferenceMode"
            :label="`${$t('packages_business_verification_form_jieguoshuchu')}`"
          >
            <ElSelect
              v-model="form.inspectDifferenceMode"
              filterable
              class="form-select"
            >
              <ElOption
                :label="
                  $t('packages_business_verification_form_shuchusuoyoubu')
                "
                value="All"
              />
              <ElOption
                :label="
                  $t('packages_business_verification_form_zhishuchulaiyuan')
                "
                value="OnSourceExists"
              />
            </ElSelect>
          </ElFormItem>

          <ElFormItem
            class="form-item"
            :label="`${$t('packages_business_verification_frequency')}`"
          >
            <ElSelect
              v-model="form.mode"
              class="form-select"
              @input="form.enabled = true"
            >
              <ElOption
                :label="$t('packages_business_verification_single')"
                value="manual"
              />
              <ElOption
                :label="$t('packages_business_verification_repeating')"
                value="cron"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem
            v-if="form.mode === 'cron'"
            class="form-item"
            :label="`${$t('packages_business_verification_is_enabled')}`"
          >
            <ElSwitch v-model="form.enabled" />
          </ElFormItem>
          <template v-if="form.mode === 'cron'">
            <ElFormItem
              class="form-item"
              prop="timing.start"
              :label="`${$t('packages_business_verification_startAndStopTime')}`"
            >
              <ElDatePicker
                :model-value="[form.timing.start, form.timing.end]"
                class="form-input"
                type="datetimerange"
                range-separator="-"
                align="right"
                :default-time="defaultTime"
                value-format="x"
                @update:model-value="timingChangeHandler"
              />
            </ElFormItem>
            <ElFormItem
              class="form-item"
              prop="timing.intervals"
              :label="`${$t('packages_business_verification_verifyInterval')}`"
            >
              <ElInput
                v-model="form.timing.intervals"
                class="form-input"
                onkeyup="this.value=this.value.replace(/[^\d]/g,'') "
                onafterpaste="this.value=this.value.replace(/[^\d]/g,'') "
              >
                <template #append>
                  <ElSelect
                    v-model="form.timing.intervalsUnit"
                    style="width: 100px"
                  >
                    <ElOption
                      v-for="unit in timeUnitOptions"
                      :key="unit"
                      :label="unit"
                      :value="unit"
                    />
                  </ElSelect>
                </template>
              </ElInput>
            </ElFormItem>
          </template>

          <ElFormItem
            class="form-item"
            :label="`${$t('packages_business_verification_form_task_alarm')}`"
          >
            <div class="inline-block">
              <div>
                <ElCheckbox
                  v-model="form.alarmSettings[0].open"
                  @change="handleChangeAlarm(arguments[0], 0)"
                  >{{
                    $t(
                      'packages_business_verification_form_task_alarm_when_error',
                    )
                  }}
                </ElCheckbox>
              </div>
              <div>
                <ElCheckbox
                  v-show="form.inspectMethod === 'row_count'"
                  v-model="form.alarmSettings[1].open"
                  @change="handleChangeAlarm(arguments[0], 1)"
                  >{{
                    $t(
                      'packages_business_verification_form_task_alarm_when_diff_result_over_count1',
                    )
                  }}
                  <ElInputNumber
                    v-model="form.alarmSettings[1].params.maxDifferentialRows"
                    controls-position="right"
                    :min="0"
                    style="width: 100px"
                    @click.prevent.stop
                    @blur="
                      () => {
                        form.alarmSettings[1].params.maxDifferentialRows =
                          form.alarmSettings[1].params.maxDifferentialRows || 0
                      }
                    "
                  />
                  {{
                    $t(
                      'packages_business_verification_form_task_alarm_when_diff_result_over_count2',
                    )
                  }}
                </ElCheckbox>
                <ElCheckbox
                  v-show="['field', 'jointField'].includes(form.inspectMethod)"
                  v-model="form.alarmSettings[2].open"
                  @change="handleChangeAlarm(arguments[0], 2)"
                  >{{
                    $t(
                      'packages_business_verification_form_task_alarm_when_result_table_over_count1',
                    )
                  }}
                  <ElInputNumber
                    v-model="form.alarmSettings[2].params.maxDifferentialValues"
                    controls-position="right"
                    :min="0"
                    style="width: 100px"
                    @click.prevent.stop
                    @blur="
                      () => {
                        form.alarmSettings[2].params.maxDifferentialValues =
                          form.alarmSettings[2].params.maxDifferentialValues ||
                          0
                      }
                    "
                  />
                  {{
                    $t(
                      'packages_business_verification_form_task_alarm_when_diff_result_over_count2',
                    )
                  }}
                </ElCheckbox>
              </div>
            </div>
            <div class="inline-block ml-8">
              <ElCheckboxGroup
                v-model="form.alarmSettings[0].notify"
                @change="handleChangeAlarmItem"
              >
                <ElCheckbox label="SYSTEM"
                  >{{ $t('packages_business_verification_form_xitongtongzhi') }}
                </ElCheckbox>
                <ElCheckbox label="EMAIL"
                  >{{
                    $t('packages_business_verification_form_youjiantongzhi')
                  }}
                </ElCheckbox>
              </ElCheckboxGroup>
              <SystemAlarmDependencyNotice
                alarm-key="INSPECT_TASK_ERROR"
                :task-open="form.alarmSettings?.[0]?.open"
                :task-notify="form.alarmSettings?.[0]?.notify"
                show-retry
              />
              <ElCheckboxGroup
                v-show="form.inspectMethod === 'row_count'"
                v-model="form.alarmSettings[1].notify"
                @change="handleChangeAlarmItem"
              >
                <ElCheckbox label="SYSTEM"
                  >{{ $t('packages_business_verification_form_xitongtongzhi') }}
                </ElCheckbox>
                <ElCheckbox label="EMAIL"
                  >{{
                    $t('packages_business_verification_form_youjiantongzhi')
                  }}
                </ElCheckbox>
              </ElCheckboxGroup>
              <SystemAlarmDependencyNotice
                v-show="form.inspectMethod === 'row_count'"
                alarm-key="INSPECT_COUNT_ERROR"
                :task-open="form.alarmSettings?.[1]?.open"
                :task-notify="form.alarmSettings?.[1]?.notify"
              />
              <ElCheckboxGroup
                v-show="['field', 'jointField'].includes(form.inspectMethod)"
                v-model="form.alarmSettings[2].notify"
                @change="handleChangeAlarmItem"
              >
                <ElCheckbox label="SYSTEM"
                  >{{ $t('packages_business_verification_form_xitongtongzhi') }}
                </ElCheckbox>
                <ElCheckbox label="EMAIL"
                  >{{
                    $t('packages_business_verification_form_youjiantongzhi')
                  }}
                </ElCheckbox>
              </ElCheckboxGroup>
              <SystemAlarmDependencyNotice
                v-show="['field', 'jointField'].includes(form.inspectMethod)"
                alarm-key="INSPECT_VALUE_ERROR"
                :task-open="form.alarmSettings?.[2]?.open"
                :task-notify="form.alarmSettings?.[2]?.notify"
              />
            </div>
          </ElFormItem>

          <ElFormItem
            class="form-item"
            :label="`${$t('packages_business_verification_form_alarm_receivers')}`"
          >
            <div class="flex flex-column gap-3">
              <ElRadioGroup v-model="alarmReceiverMode">
                <ElRadio value="SYSTEM_DEFAULT">
                  {{
                    $t(
                      'packages_business_verification_form_alarm_receivers_system',
                    )
                  }}
                </ElRadio>
                <ElRadio value="CUSTOM">
                  {{
                    $t(
                      'packages_business_verification_form_alarm_receivers_custom',
                    )
                  }}
                </ElRadio>
              </ElRadioGroup>
              <AlarmReceiverSelector
                v-if="alarmReceiverMode === 'CUSTOM'"
                v-model="customAlarmReceivers"
                :task-name="taskName"
                inspect-scope
                @invalid-change="alarmReceiverInvalid = $event"
              />
              <div
                v-if="receiverPreviewCount !== null && !receiverPreviewStale"
                class="flex align-center gap-2 fs-7"
              >
                {{
                  $t('packages_dag_alarm_receiver_preview', {
                    count: receiverPreviewCount,
                  })
                }}
                <ElButton
                  v-if="receiverPreviewEmails.length"
                  text
                  type="primary"
                  @click="
                    receiverPreviewDetailsOpen = !receiverPreviewDetailsOpen
                  "
                >
                  {{
                    $t(
                      receiverPreviewDetailsOpen
                        ? 'packages_dag_alarm_receiver_preview_hide'
                        : 'packages_dag_alarm_receiver_preview_detail',
                    )
                  }}
                </ElButton>
              </div>
              <ul
                v-if="
                  receiverPreviewDetailsOpen &&
                  !receiverPreviewStale &&
                  receiverPreviewEmails.length
                "
                class="inspect-receiver-preview-list"
              >
                <li
                  v-for="item in receiverPreviewRows"
                  :key="item.email"
                  class="inspect-receiver-preview-item"
                >
                  <span
                    class="inspect-receiver-preview-email"
                    :title="item.email"
                  >
                    {{ item.email }}
                  </span>
                  <small
                    v-if="item.sourceLabel"
                    class="inspect-receiver-preview-source text-secondary"
                    :title="item.sourceLabel"
                  >
                    {{ item.sourceLabel }}
                  </small>
                </li>
              </ul>
              <div
                v-if="receiverPreviewFailed && !receiverPreviewStale"
                class="flex align-center gap-2 fs-7"
              >
                <span>{{
                  $t(
                    receiverPreviewRestricted
                      ? 'packages_business_verification_form_receiver_preview_restricted'
                      : 'packages_dag_alarm_receiver_preview_failed',
                  )
                }}</span>
                <ElButton
                  v-if="!receiverPreviewRestricted"
                  text
                  type="primary"
                  @click="loadReceiverPreview"
                >
                  {{ $t('public_button_retry') }}
                </ElButton>
              </div>
            </div>
          </ElFormItem>

          <ElFormItem
            v-if="form.inspectMethod !== 'hash'"
            class="form-item"
            :label="`${$t('packages_business_verification_form_label_error_save_count')}`"
          >
            <ElSelect v-model="form.limit.keep" class="form-select">
              <ElOption :value="100" label="100(rows)" />
              <ElOption :value="1000" label="1000(rows)" />
              <ElOption :value="10000" label="10000(rows)" />
            </ElSelect>
          </ElFormItem>

          <ElFormItem
            v-if="!isCountOrHash && form.inspectMethod !== 'custom_query'"
            class="form-item"
          >
            <template #label>
              <span class="align-middle mr-1">{{
                $t('packages_business_ignoreTimePrecision')
              }}</span>
              <el-tooltip placement="top">
                <template #content>
                  <div
                    v-html="$t('packages_business_ignoreTimePrecision_tip')"
                  />
                </template>
                <VIcon class="align-self-center" color="#909399" size="14"
                  >info</VIcon
                >
              </el-tooltip>
            </template>
            <div class="flex align-center">
              <ElSwitch v-model="form.ignoreTimePrecision" />

              <template v-if="form.ignoreTimePrecision">
                <el-divider direction="vertical" class="mx-4" />
                <el-radio-group v-model="form.roundingMode">
                  <el-radio value="HALF_UP">
                    {{ $t('packages_business_ignoreTimePrecision_round') }}
                  </el-radio>
                  <el-radio value="DOWN">
                    {{ $t('packages_business_ignoreTimePrecision_truncate') }}
                  </el-radio>
                </el-radio-group>
              </template>
            </div>
          </ElFormItem>

          <ElFormItem
            v-if="!isCountOrHash && form.inspectMethod !== 'custom_query'"
            class="form-item"
          >
            <template #label>
              <span class="align-middle mr-1">{{
                $t('packages_business_treatEmptyStringAsNull')
              }}</span>
              <el-tooltip placement="top">
                <template #content>
                  <div
                    v-html="$t('packages_business_treatEmptyStringAsNull_tip')"
                  />
                </template>
                <VIcon class="align-self-center" color="#909399" size="14"
                  >info</VIcon
                >
              </el-tooltip>
            </template>
            <ElSwitch v-model="form.treatEmptyStringAsNull" />
          </ElFormItem>

          <ElFormItem v-if="!isCountOrHash" class="form-item">
            <template #label>
              <span class="align-middle mr-1">{{
                $t('packages_business_checkTableThreadNum')
              }}</span>
              <el-tooltip
                placement="top"
                :content="$t('packages_business_checkTableThreadNum_tip')"
              >
                <VIcon class="align-self-center" color="#909399" size="14"
                  >info</VIcon
                >
              </el-tooltip>
            </template>
            <ElInputNumber v-model="form.checkTableThreadNum" :min="1" />
          </ElFormItem>

          <template v-if="form.inspectMethod === 'cdcCount'">
            <ElFormItem class="setting-item">
              <label class="item-label">{{
                $t('packages_business_verification_create_window_duration')
              }}</label>
              <ElInput
                v-model="form.cdcDuration"
                class="item-input"
                onkeyup="this.value=this.value.replace(/[^\d]/g,'') "
                onafterpaste="this.value=this.value.replace(/[^\d]/g,'') "
              >
                <template #append> {{ $t('public_time_m') }}</template>
              </ElInput>
            </ElFormItem>
            <ElFormItem class="setting-item" prop="cdcBeginDate">
              <label class="item-label is-required">{{
                $t('packages_business_verification_form_jiaoyankaishishi')
              }}</label>
              <ElDatePicker
                v-model="form.cdcBeginDate"
                class="item-select"
                type="datetime"
                :placeholder="
                  $t('packages_business_verification_form_jiaoyankaishishi')
                "
                format="YYYY-MM-DD HH:mm:ss"
                value-format="x"
              />
            </ElFormItem>
            <ElFormItem v-if="form.mode === 'manual'" class="setting-item">
              <label class="item-label">{{
                $t('packages_business_verification_form_jiaoyanjieshushi')
              }}</label>
              <ElDatePicker
                v-model="form.cdcEndDate"
                class="item-select"
                type="datetime"
                :placeholder="
                  $t('packages_business_verification_form_jiaoyanjieshushi')
                "
                format="YYYY-MM-DD HH:mm:ss"
                value-format="x"
              />
            </ElFormItem>
          </template>
        </ElCollapseItem>

        <ConditionBox
          ref="conditionBox"
          v-model:joint-error-message="jointErrorMessage"
          v-model:error-message-level="errorMessageLevel"
          v-model:auto-add-table-loading="autoAddTableLoading"
          class="condition-panel"
          :task-id="form.flowId"
          :inspect-method="form.inspectMethod"
          :edges="edges"
          :all-stages="allStages"
          :is-d-b="isDbClone"
          @open-task-select="openTaskSelect"
        />
      </ElCollapse>
    </ElForm>

    <div
      class="position-sticky bottom-0 border-top bg-white dark:bg-transparent dark:backdrop-blur-md z-10 mt-auto flex align-center content-footer flex-shrink-0"
    >
      <el-button size="large" @click="goBack()">{{
        $t('public_button_back')
      }}</el-button>
      <el-button
        id="form-save-btn"
        size="large"
        type="primary"
        :disabled="saveDisabled"
        @click="save(true)"
      >
        <template #icon>
          <el-icon size="16">
            <i-mingcute-check-line />
          </el-icon>
        </template>
        {{ $t('public_button_save') }}
      </el-button>

      <template v-if="!!errorMessageLevel">
        <el-divider class="mx-4" direction="vertical" />
        <el-alert
          :type="errorMessageLevel === 'incomplete' ? 'info' : 'error'"
          show-icon
          :closable="false"
          class="w-auto fit-content"
        >
          <template #title>
            <div class="text-truncate" v-html="jointErrorMessage" />
          </template>
        </el-alert>
      </template>
    </div>
  </PageContainer>
</template>

<style lang="scss" scoped>
.inspect-receiver-preview-list {
  max-height: 180px;
  overflow: auto;
  margin: 4px 0 0;
  padding: 4px 8px;
  list-style: none;
  border-radius: 4px;
  background: var(--el-fill-color-lighter);
}

.inspect-receiver-preview-item {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  align-items: center;
  gap: 12px;
  padding: 2px 0;
  line-height: 18px;
}

.inspect-receiver-preview-email,
.inspect-receiver-preview-source {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.inspect-receiver-preview-email {
  text-align: left;
}

.inspect-receiver-preview-source {
  text-align: right;
}

.only-one.el-collapse {
  :deep(.el-collapse-item.is-active) {
    .el-collapse-item__wrap {
      border-bottom: none;
    }
  }
}
.verify-form-wrap {
  height: 100%;
  overflow: hidden;

  .section-wrap-box {
    display: flex;
    flex-direction: column;
    flex: 1;
    padding: 20px;
    border-radius: 4px;
    background-color: #fff;
    box-sizing: border-box;
    height: 100%;
    overflow: auto;
  }
}

.verify-form-title {
  margin-bottom: 24px;
  line-height: 22px;
  font-size: 14px;
  color: var(--text-dark);
}

// .form-item {
//   margin-bottom: 32px;
// }

.form-select {
  width: 276px;
}

:deep(.form-input, .form-item-width) {
  flex-grow: 0;
  width: 500px;
}

:deep(.js-wrap) {
  display: flex;
  flex-wrap: nowrap;
  flex-direction: row;

  .jsBox {
    display: flex;
    flex-direction: column;
    flex: 1;

    .js-fixText {
      line-height: 25px;
    }

    .js-fixContent {
      margin-left: 60px;
    }
  }

  .example {
    width: 300px;
  }

  .js-editor {
    border: 1px solid var(--border-light);
  }
}

.el-form {
  :deep(.el-form-item__error) {
    margin-top: 8px;
  }
}

.has-sticky {
  --sticky-top: 0px;
  :deep(.el-collapse-item__header) {
    position: sticky;
    top: var(--sticky-top);
    z-index: 10;

    &:where(html.dark *) {
      backdrop-filter: blur(12px) !important;
    }
  }
}

.el-collapse {
  &.last-item-noborder {
    border-bottom: none;
    :deep(.el-collapse-item:last-child) {
      margin-bottom: 0;
      .el-collapse-item__header,
      .el-collapse-item__wrap {
        border-bottom: none;
      }
    }
  }
}

.condition-panel {
  &.is-active {
    :deep(.el-collapse-item__wrap) {
      overflow: unset;
    }
    :deep(.condition-footer) {
      position: sticky;
      bottom: 72px;
      backdrop-filter: blur(12px);
      background-color: rgba(255, 255, 255, 0.8);
      z-index: 10;
    }
  }
}

.content-footer {
  height: 72px;
}
</style>

<style>
.task-option-popper {
  .el-select-dropdown__item {
    padding-right: 16px;
    .task-option-item {
      height: 46px;
    }
    .task-option-item-button {
      display: none;
    }
  }

  .is-hovering {
    .task-option-item-button {
      display: flex;
    }
  }
}
</style>
