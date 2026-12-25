<script>
import { getConnectionNoSchema } from '@tap/api/src/core/connections'
import { fetchDatabaseTypeByPdkHash } from '@tap/api/src/core/database-types'
import {
  getLogcollectorDetail,
  patchLogcollectorId,
} from '@tap/api/src/core/logcollector'
import { getTaskById, patchTask } from '@tap/api/src/core/task'
import SchemaToForm from '@tap/form/src/SchemaToForm.vue'
import dayjs from 'dayjs'
import { cloneDeep } from 'lodash-es'
import TaskThrottlePanel from '../../components/task-throttle/TaskThrottlePanel.vue'

export default {
  name: 'Editor',
  components: { SchemaToForm, TaskThrottlePanel },
  emits: ['success'],
  data() {
    return {
      visible: false,
      taskId: '',
      taskStatus: '',
      advancedCollapse: [],
      loading: false,
      saving: false,
      sessionSeq: 0,
      editForm: {
        id: '',
        name: '',
        storageTime: 3,
        syncPoints: [],
      },
      rulesEdit: {
        name: [
          {
            required: true,
            message: this.$t('packages_business_shared_cdc_name'),
            trigger: 'blur',
          },
        ],
      },
      pointTypeOptions: [
        {
          label: this.$t('public_time_user_specified_time'),
          value: 'localTZ',
        },
        {
          label: this.$t('public_time_current'),
          value: 'current',
        },
      ],
      dag: null,
      dagForm: {
        cdcConcurrent: false,
        cdcConcurrentWriteNum: 4,
        increaseReadSize: 1,
      },
      schemaData: null,
      schemaScope: null,
    }
  },
  methods: {
    init(seq = this.sessionSeq) {
      this.editForm = {
        id: '',
        name: '',
        storageTime: 3,
        syncPoints: [],
      }
      this.schemaData = null
      this.dag = null
      this.loadDag(seq)
      this.loadData(seq)
    },

    loadData(seq = this.sessionSeq) {
      const targetTaskId = this.taskId
      if (!targetTaskId) return
      this.loading = true
      getLogcollectorDetail(targetTaskId)
        .then((task) => {
          if (seq !== this.sessionSeq || this.taskId !== targetTaskId) return
          this.taskStatus = task.status || ''
          this.editForm.name = task.name
          this.editForm.storageTime = task.storageTime
          const syncPoints = task.syncPoints
          if (syncPoints) {
            this.editForm.syncPoints = syncPoints
          } else {
            const [connectionId, connectionName] = Object.entries(
              task.connections[0],
            )[0]
            const sourceNodeIds = (task.dag?.edges || []).map((t) => t.source)
            const sourceNodes = (task.dag?.nodes || [])
              .filter((node) => sourceNodeIds.includes(node.id))
              .map((node) => ({
                nodeId: node.id,
                nodeName: node.name,
                connectionId,
                connectionName,
              }))
            const result = sourceNodes.map((item) => {
              const point = {
                ...item,
                timeZone: this.systemTimeZone,
                pointType: 'current', // localTZ: 本地时区； connTZ：连接时区
                dateTime: '',
              }
              return point
            })
            this.editForm.syncPoints = result
          }
        })
        .finally(() => {
          if (seq === this.sessionSeq && this.taskId === targetTaskId) {
            this.loading = false
          }
        })
    },

    // 获取任务的dag
    async loadDag(seq = this.sessionSeq) {
      const targetTaskId = this.taskId
      if (!targetTaskId) return
      let dag = this.$store.getters['dataflow/dag']

      if (!dag?.edges?.length || !dag?.nodes?.length) {
        const task = await getTaskById(targetTaskId)
        if (seq !== this.sessionSeq || this.taskId !== targetTaskId) return
        const outputsMap = {}
        const inputsMap = {}

        dag = task.dag
        dag.edges.forEach(({ source, target }) => {
          const _source = outputsMap[source]
          const _target = inputsMap[target]

          if (!_source) {
            outputsMap[source] = [target]
          } else {
            _source.push(target)
          }

          if (!_target) {
            inputsMap[target] = [source]
          } else {
            _target.push(source)
          }
        })
        dag.nodes.forEach((node) => {
          node.$inputs = inputsMap[node.id] || []
          node.$outputs = outputsMap[node.id] || []
        })
      }

      if (seq !== this.sessionSeq || this.taskId !== targetTaskId) return
      this.dag = dag

      for (const node of dag.nodes) {
        if (seq !== this.sessionSeq || this.taskId !== targetTaskId) return
        if (node.type === 'hazelcastIMDG') {
          this.dagForm.cdcConcurrent = node.cdcConcurrent || false
          this.dagForm.cdcConcurrentWriteNum = node.cdcConcurrentWriteNum || 4
        } else if (node.type === 'logCollector') {
          // 获取连接信息
          const con = await fetchDatabaseTypeByPdkHash(node.attrs.pdkHash)
          if (seq !== this.sessionSeq || this.taskId !== targetTaskId) return
          const nodeProperties = con.properties?.node?.properties

          this.dagForm.increaseReadSize = node.increaseReadSize ?? 1

          if (!nodeProperties || !Object.keys(nodeProperties).length) {
            this.schemaData = null
            return
          }

          const {
            nodeConfig,
            attrs,
            connectionIds: [connectionId],
            $inputs,
            $outputs,
          } = node

          if (nodeConfig) {
            if (connectionId) {
              const connectionInfo = await getConnectionNoSchema(connectionId)
              if (seq !== this.sessionSeq || this.taskId !== targetTaskId) {
                return
              }
              attrs.db_version = connectionInfo.db_version
            }

            const values = {
              nodeConfig,
              attrs,
              $inputs,
              $outputs,
            }

            this.$refs.schemaToForm.getForm()?.setValues(values)
            this.schemaData = {
              type: 'object',
              'x-component': 'FormLayout',
              'x-decorator': 'FormItem',
              properties: {
                $inputs: {
                  type: 'array',
                  'x-display': 'hidden',
                  default: [],
                },
                $outputs: {
                  type: 'array',
                  'x-display': 'hidden',
                  default: [],
                },
                nodeConfig: {
                  type: 'object',
                  properties: nodeProperties,
                },
              },
            }
          }
        }
      }
    },

    open(id) {
      this.sessionSeq += 1
      this.saving = false
      this.taskId = id
      this.advancedCollapse = []
      this.init(this.sessionSeq)
      this.visible = true
      this.$nextTick(() => {
        this.$refs.throttlePanelRef?.reload?.()
      })
    },

    handleClose() {
      this.sessionSeq += 1
      this.saving = false
      this.$refs.throttlePanelRef?.resetDraft?.()
      this.advancedCollapse = []
      this.taskId = ''
      this.dag = null
      this.visible = false
    },

    buildTaskDagPayload(targetTaskId) {
      const { dag } = this
      if (!dag?.nodes?.length || !targetTaskId) return null
      const dagCopy = cloneDeep(dag)
      const { cdcConcurrent, cdcConcurrentWriteNum, increaseReadSize } =
        this.dagForm
      const getFormValues = this.$refs.schemaToForm?.getFormValues() || {}
      dagCopy.nodes.forEach((el) => {
        if (el.type === 'hazelcastIMDG') {
          Object.assign(el, {
            cdcConcurrent,
            cdcConcurrentWriteNum,
          })
        } else if (el.type === 'logCollector') {
          const { $inputs, $outputs, ...formVal } = getFormValues
          Object.assign(el, {
            nodeConfig: formVal.nodeConfig,
            storageTime: this.editForm.storageTime,
            increaseReadSize,
          })
        }
      })
      return {
        id: targetTaskId,
        dag: dagCopy,
      }
    },

    async handleSave(...args) {
      if (this.saving) return
      const saveSessionSeq = this.sessionSeq
      const targetTaskId = this.taskId
      if (!targetTaskId) return
      const isStale = () =>
        !this.visible ||
        this.sessionSeq !== saveSessionSeq ||
        this.taskId !== targetTaskId

      const valid = await this.$refs.form
        ?.validate()
        .then(() => true)
        .catch(() => false)
      if (!valid || this.saving || isStale()) return

      const throttleSnapshot =
        this.$refs.throttlePanelRef?.captureSaveSnapshot?.(targetTaskId)
      if (throttleSnapshot && !throttleSnapshot.valid) {
        this.advancedCollapse = ['throttle']
        return
      }
      if (isStale()) return

      const editFormSnapshot = cloneDeep(this.editForm)
      const dagPayload = this.buildTaskDagPayload(targetTaskId)

      this.saving = true
      try {
        await patchLogcollectorId(targetTaskId, editFormSnapshot)
        if (isStale()) return

        if (dagPayload) {
          await patchTask(dagPayload)
          if (isStale()) return
        }

        if (throttleSnapshot?.needed) {
          const throttleOk =
            (await this.$refs.throttlePanelRef?.saveCapturedSnapshot?.(
              throttleSnapshot,
              isStale,
            )) ?? true
          if (isStale()) return
          if (!throttleOk) {
            this.advancedCollapse = ['throttle']
            this.$message.warning(
              this.$t('packages_business_task_throttle_partial_save_warn'),
            )
            return
          }
        }

        if (isStale()) return
        this.$emit('success', ...args)
        this.$message.success(
          this.$t('packages_business_shared_cdc_setting_message_edit_save'),
        )
        this.handleClose()
      } finally {
        if (this.sessionSeq === saveSessionSeq) {
          this.saving = false
        }
      }
    },

    getPickerOptions(val, item) {
      if (item.pointType === 'connTZ')
        return {
          disabledDate: null,
          selectableRange: null,
        }
      const now = Date.now()
      const formatMap = {
        date: 'YYYY-MM-DD',
        time: 'HH:mm:ss',
        startTime: '00:00:00',
        endTime: '23:59:59',
      }

      const pickDate = dayjs(val).format(formatMap.date)
      const nowDate = dayjs(now).format(formatMap.date)
      const nowTime = dayjs(now).format(formatMap.time)
      if (val > now) {
        item.dateTime = now
      }
      const op = {
        disabledDate: (time) => {
          return new Date(time).getTime() > now
        },
      }
      if (pickDate === nowDate) {
        op.selectableRange = `${formatMap.startTime} - ${nowTime}`
      } else {
        op.selectableRange = `${formatMap.startTime} - ${formatMap.endTime}`
      }
      return op
    },

    saveTaskDag() {
      const { dag } = this
      if (!dag?.nodes?.length) return Promise.resolve()
      const { cdcConcurrent, cdcConcurrentWriteNum, increaseReadSize } =
        this.dagForm

      const getFormValues = this.$refs.schemaToForm?.getFormValues() || {}
      dag.nodes.forEach((el) => {
        if (el.type === 'hazelcastIMDG') {
          Object.assign(el, {
            cdcConcurrent,
            cdcConcurrentWriteNum,
          })
        } else if (el.type === 'logCollector') {
          const { $inputs, $outputs, ...formVal } = getFormValues
          Object.assign(el, {
            nodeConfig: formVal.nodeConfig,
            storageTime: this.editForm.storageTime,
            increaseReadSize,
          })
        }
      })
      return patchTask({
        id: this.taskId,
        dag,
      })
    },
  },
}
</script>

<template>
  <ElDialog
    :title="$t('packages_business_shared_list_edit_title')"
    :model-value="visible"
    :append-to-body="true"
    width="800px"
    top="10vh"
    class="connection-dialog ldp-conection-dialog flex flex-column"
    @close="handleClose"
  >
    <ElForm
      ref="form"
      v-loading="loading"
      :disabled="saving"
      label-position="left"
      label-width="auto"
      :model="editForm"
      :rules="rulesEdit"
    >
      <ElFormItem
        :label="$t('packages_business_shared_form_edit_name')"
        prop="name"
      >
        <ElInput v-model="editForm.name" clearable />
      </ElFormItem>
      <ElFormItem :label="$t('packages_business_shared_form_setting_log_time')">
        <ElInputNumber
          v-model="editForm.storageTime"
          :precision="0"
          :step="1"
          :min="1"
        />
        <span class="ml-2">{{ $t('public_time_d') }}</span>
      </ElFormItem>
      <ElFormItem
        :label="$t('packages_business_shared_list_edit_title_start_time')"
      >
        <div v-for="(item, index) in editForm.syncPoints" :key="index">
          <ElSelect
            v-model="item.pointType"
            :placeholder="$t('public_select_placeholder')"
            style="width: 200px"
          >
            <ElOption
              v-for="op in pointTypeOptions"
              :key="op.value"
              :label="op.label"
              :value="op.value"
            />
          </ElSelect>
          <ElDatePicker
            v-if="item.pointType !== 'current'"
            v-model="item.dateTime"
            :picker-options="getPickerOptions(item.dateTime, item)"
            popper-class="hide-current__dateTime"
            type="datetime"
            format="YYYY-MM-DD HH:mm:ss"
            value-format="x"
            class="ml-4"
          />
        </div>
      </ElFormItem>
      <ElFormItem
        :label="$t('packages_dag_nodes_database_zengliangduoxiancheng')"
      >
        <ElSwitch v-model="dagForm.cdcConcurrent" />
        <ElInputNumber
          v-if="dagForm.cdcConcurrent"
          v-model="dagForm.cdcConcurrentWriteNum"
          class="ml-4"
          :min="0"
        />
      </ElFormItem>
      <ElFormItem :label="$t('packages_dag_nodes_database_zengliangmeipici')">
        <ElInputNumber
          v-model="dagForm.increaseReadSize"
          :min="1"
          controls-position="right"
        />
      </ElFormItem>
      <div
        v-if="schemaData"
        class="border-bottom mb-3 pb-3 fs-6 fw-sub font-color-normal"
      >
        {{ $t('packages_dag_config_datasource') }}
      </div>
      <SchemaToForm
        ref="schemaToForm"
        :schema="schemaData"
        :scope="schemaScope"
        :colon="true"
        label-width="160"
        class="scheme-to-form"
      />
      <ElCollapse v-model="advancedCollapse" class="mt-4">
        <ElCollapseItem
          name="throttle"
          :title="`${$t('public_advanced_settings')} · ${$t('packages_business_task_throttle_title')}`"
        >
          <TaskThrottlePanel
            ref="throttlePanelRef"
            :task-id="taskId"
            :can-edit="!saving"
            task-kind="logCollector"
            sync-mode="cdc"
            :task-status="taskStatus"
            :standalone="false"
          />
        </ElCollapseItem>
      </ElCollapse>
    </ElForm>
    <template #footer>
      <span class="dialog-footer">
        <ElButton @click="handleClose">{{
          $t('public_button_cancel')
        }}</ElButton>
        <ElButton type="primary" :loading="saving" @click="handleSave">{{
          $t('public_button_save')
        }}</ElButton>
      </span>
    </template>
  </ElDialog>
</template>

<style lang="scss" scoped>
.scheme-to-form {
  :deep(.formily-element-plus-form-item) {
    margin-bottom: 10px;
  }
}
</style>
