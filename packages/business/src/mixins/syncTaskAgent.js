import { findAccessNodeInfo } from '@tap/api/src/core/cluster'
import { flattenAccessNodeOptions } from '../shared/node-task-summary'
import { withPassive } from '@tap/api/src/request'

export default {
  data() {
    const $t = this.$t.bind(this)
    return {
      isDaas: import.meta.env.VUE_APP_PLATFORM === 'DAAS',
      agentMap: null,
      agentStatusLabel: {
        // daas 引擎
        running: $t('cluster_running'),
        stopped: $t('cluster_stopped'),
        // dfs agent 管理
        Creating: $t('public_agent_status_to_be_deployed'),
        Running: $t('public_status_running'),
        Stopping: $t('public_status_stopping'),
        Stopped: $t('public_agent_status_offline'),
      },
    }
  },

  created() {
    this.loop(this.isDaas ? this.getClusterStatus : this.getAgentStatus, 30000)
  },

  unmounted() {
    this.isDestroyed = true
    clearTimeout(this.syncTaskAgentTimer)
  },

  methods: {
    async getClusterStatus() {
      const accessNodes = await findAccessNodeInfo()
      const map = flattenAccessNodeOptions(accessNodes).reduce((res, item) => {
        res[item.value] = {
          status: this.agentStatusLabel[item.status] || '-',
          name: item.label,
          itemId: item.value,
        }
        return res
      }, {})
      this.agentMap = map
    },

    async getAgentStatus() {
      const { items = [] } = await this.$axios.get(
        `api/tcm/agent?filter=${encodeURIComponent(
          JSON.stringify({
            size: 10000,
            page: 1,
          }),
        )}`,
      )

      const map = items.reduce((res, item) => {
        res[item.tmInfo.agentId] = {
          status: this.agentStatusLabel[item.status] || '-',
          name: item.name,
          itemId: item.id,
        }
        return res
      }, {})

      this.agentMap = map
    },

    async loop(callback, timeout) {
      await withPassive(() => callback())

      if (this.syncTaskAgentTimer) {
        clearTimeout(this.syncTaskAgentTimer)
        this.syncTaskAgentTimer = null
      }
      if (this.isDestroyed) return

      this.syncTaskAgentTimer = setTimeout(() => {
        this.loop(callback, timeout)
      }, timeout)
    },
  },
}
