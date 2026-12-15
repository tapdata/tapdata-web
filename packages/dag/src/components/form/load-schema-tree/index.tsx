import { LifeCycleTypes } from '@formily/core'
import { observer } from '@formily/reactive-vue'
import { getTaskById } from '@tap/api/src/core/task'
import { useForm } from '@tap/form'
import i18n from '@tap/i18n'
import { cloneDeep, isEqual } from 'lodash-es'
import { defineComponent, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useDataflowStore } from '../../../stores/dataflow.store'
import { discoverFileModel } from './file-model'
import './style.scss'

function getErrorMessage(error: unknown) {
  const details = error as
    | { data?: { message?: string }; message?: string }
    | undefined
  return details?.data?.message || details?.message
}

export const loadSchemaTree = observer(
  defineComponent({
    props: ['findParentNode', 'value', 'tableNameField'],
    setup(props) {
      const dataflowStore = useDataflowStore()
      const route = useRoute()
      const formRef = useForm()
      const form = formRef.value
      const loading = ref(false)
      const title = i18n.t('packages_form_load_schema_tree_button_title')
      const nodeId = form.getValuesIn('id')
      const errorMsg = ref('')
      const loadStatus = ref(false)
      const formIsChange = ref(false)
      let unmounted = false

      watch(
        () => dataflowStore.editVersion,
        () => {
          formIsChange.value = true
        },
      )

      function getTask(taskId: string) {
        const { parent_task_sign } = route.query || {}
        return getTaskById(taskId, {}, { parent_task_sign })
      }

      function showLoadError(message = '') {
        loadStatus.value = true
        errorMsg.value = message
      }

      const subscription = form.subscribe(({ type }) => {
        if (type === 'file-model-previewed') {
          formIsChange.value = false
          loadStatus.value = false
        }
      })

      async function handleLoadSchema() {
        if (loading.value) return

        const pageVersion = dataflowStore.pageVersion
        const { connectionId } = form.values
        const nodeConfig = cloneDeep(form.values.nodeConfig)
        const isCurrent = () =>
          !unmounted &&
          dataflowStore.pageVersion === pageVersion &&
          form.values.id === nodeId &&
          form.values.connectionId === connectionId &&
          isEqual(form.values.nodeConfig, nodeConfig)
        const fieldName = props.tableNameField || 'tableName'
        loading.value = true
        loadStatus.value = false
        errorMsg.value = ''

        try {
          try {
            await form.validate()
          } catch {
            if (isCurrent()) {
              ElMessage.error(i18n.t('packages_form_qingjianchajiedian'))
            }
            return
          }
          if (!isCurrent()) return

          const table = await discoverFileModel(
            connectionId,
            nodeId,
            nodeConfig,
            isCurrent,
          )
          if (!isCurrent()) return

          const taskId =
            dataflowStore.dataflow?.taskId || dataflowStore.dataflow?.id
          if (!table || !taskId) {
            showLoadError()
            return
          }

          const previousTable = form.getValuesIn(fieldName)
          if (previousTable !== table) {
            form.setValuesIn(fieldName, table)
          }
          form.notify(LifeCycleTypes.ON_FORM_INPUT_CHANGE)
          const isCurrentTable = () =>
            isCurrent() && form.getValuesIn(fieldName) === table
          const result = await dataflowStore.saveFileModel(
            () => getTask(taskId),
            isCurrentTable,
          )
          if (!isCurrentTable()) return
          if (result === 'stale') return
          if (result !== 'ready') {
            if (result === 'failed' && previousTable !== table) {
              form.setValuesIn(fieldName, previousTable)
              form.notify(LifeCycleTypes.ON_FORM_INPUT_CHANGE)
            }
            showLoadError()
            return
          }

          form.notify('file-model-loaded', {
            modelName: table,
            isCurrent: isCurrentTable,
          })
        } catch (error) {
          if (isCurrent()) showLoadError(getErrorMessage(error))
        } finally {
          if (!unmounted) {
            loading.value = false
          }
        }
      }

      onUnmounted(() => {
        unmounted = true
        form.unsubscribe(subscription)
      })

      const loadStatusDom = () => {
        return loadStatus.value ? (
          <el-tooltip
            disabled={!errorMsg.value}
            content={errorMsg.value}
            placement="top"
            class="ml-2"
          >
            <span className="inline-flex align-content-center">
              <VIcon
                size="16"
                class="mr-1 color-danger"
                style="padding-bottom: 2px"
              >
                info
              </VIcon>
              <span class="color-danger">
                {i18n.t('packages_form_load_schema_tree_load_fail')}
              </span>
            </span>
          </el-tooltip>
        ) : (
          ''
        )
      }

      const formValuesChangeDom = () => {
        return formIsChange.value ? (
          <span class="ml-2 color-warning">
            {i18n.t('packages_form_load_schema_tree_form_values_change')}
          </span>
        ) : (
          ''
        )
      }

      return () => {
        return (
          <div>
            <div class="mb-2">
              <el-button
                type="primary"
                plain
                loading={loading.value}
                onClick={handleLoadSchema}
              >
                {title}
              </el-button>
              {loadStatusDom()}
              {formValuesChangeDom()}
            </div>
          </div>
        )
      }
    },
  }),
)
