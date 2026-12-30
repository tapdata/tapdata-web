import { getConnectionNoSchema } from '@tap/api/src/core/connections'
import {
  fetchExternalStorageList,
  getExternalStorage,
} from '@tap/api/src/core/external-storage'

const fileConnectors = new Set(['json', 'csv', 'xml', 'file-stream', 'excel'])

export default {
  data() {
    return {
      savedSftpConnectionId: null,
      isDaas: import.meta.env.VUE_APP_PLATFORM === 'DAAS',
    }
  },
  methods: {
    getConnectionProperties() {
      const properties = {
        ...this.pdkOptions.properties?.connection?.properties,
      }
      this.savedSftpConnectionId = null
      if (
        this.id &&
        this.id === this.model.id &&
        fileConnectors.has(this.pdkOptions.pdkId) &&
        this.model.config?.protocol === 'sftp' &&
        properties.sftpPassword
      ) {
        // Only relax the current form, never the shared connector schema.
        this.savedSftpConnectionId = this.id
        properties.sftpPassword = {
          ...properties.sftpPassword,
          required: false,
        }
      }
      return properties
    },

    getConnectionFormValues(id) {
      // Validation can finish after navigation to another connection or creation.
      if (
        this.loadingFrom ||
        (this.id || '') !== (id || '') ||
        (id && this.model.id !== id)
      )
        return null

      const values = this.$refs.schemaToForm?.getFormValues()
      if (
        this.savedSftpConnectionId &&
        this.savedSftpConnectionId === id &&
        values?.protocol === 'sftp' &&
        (values.sftpPassword == null || values.sftpPassword === '')
      ) {
        delete values.sftpPassword
      }
      return values
    },

    async getPdkData(id) {
      await getConnectionNoSchema(id).then(async (data) => {
        // 检查外存是否存在，不存在则设置默认外存
        if (data.shareCDCExternalStorageId) {
          const ext = await getExternalStorage(data.shareCDCExternalStorageId)
          if (!ext) {
            data.shareCDCExternalStorageId = ''
            const filter = {
              where: {
                defaultStorage: true,
              },
            }

            const { items = [] } = await fetchExternalStorageList({
              filter: JSON.stringify(filter),
            })
            data.shareCDCExternalStorageId = items[0]?.id
          }
        }

        this.model = data
        const {
          name,
          connection_type,
          table_filter,
          loadAllTables,
          shareCdcEnable,
          accessNodeType,
          accessNodeProcessId,
          priorityProcessId,
          openTableExcludeFilter,
          tableExcludeFilter,
          schemaUpdateHour,
          shareCDCExternalStorageId,
          heartbeatEnable,
          dataSourceMonitor,
          monitorCron,
        } = this.model
        this.schemaFormInstance.setValues({
          __TAPDATA: {
            name,
            connection_type,
            table_filter,
            loadAllTables,
            shareCdcEnable,
            accessNodeType,
            accessNodeProcessId,
            priorityProcessId,
            openTableExcludeFilter,
            tableExcludeFilter,
            shareCDCExternalStorageId,
            schemaUpdateHour,
            heartbeatEnable,
            dataSourceMonitor,
            monitorCron,
          },
          ...this.model?.config,
          id: this.model?.id,
        })
        this.renameData.rename = this.model.name
      })
    },

    hasFeature(feature) {
      return (
        !this.isDaas || this.$store.getters['feature/hasFeature']?.(feature)
      )
    },
  },
}
