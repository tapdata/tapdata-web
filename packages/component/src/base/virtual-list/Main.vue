<script>
import { cloneDeep } from 'lodash-es'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import { $emit } from '../../../utils/gogocodeTransfer'
import { getOverflowTooltipContent } from './tooltip-content.mjs'
import { getTooltipPosition } from './tooltip-position.mjs'

export default {
  name: 'Main',
  components: { DynamicScroller, DynamicScrollerItem },
  props: {
    columns: {
      type: Array,
      default: () => [],
    },
    data: {
      type: Array,
      default: () => [],
    },
    remoteMethod: Function,
    itemKey: {
      type: String,
      default: 'id',
    },
    border: {
      type: Boolean,
      default: false,
    },
    itemSize: [Number],
    rowClassName: [String, Function],
    stripe: Boolean,
    highlightCurrentRow: Boolean,
    tooltipEffect: {
      type: String,
      default: 'dark',
    },
    disabled: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['selection-change', 'clear-selection'],
  data() {
    return {
      list: [],
      layoutWidth: 1000,
      selections: [],
      active: '',
      tooltipContent: '',
      tooltipPosition: { top: '0px', left: '0px', visibility: 'hidden' },
      tooltipCell: null,
      widthMap: {
        index: 50,
        selection: 40,
      },
    }
  },
  computed: {
    selectedKeys() {
      return new Set(this.selections.map((row) => row[this.itemKey]))
    },
    visibleSelectedCount() {
      return this.list.filter(this.getCheckboxValue).length
    },
    checkAll() {
      return (
        this.list.length > 0 && this.visibleSelectedCount === this.list.length
      )
    },
    isIndeterminate() {
      return this.visibleSelectedCount > 0 && !this.checkAll
    },
    cols() {
      const result = cloneDeep(this.columns)

      const usedWidth = result
        .filter((t) => !['index', 'selection'].includes(t.type))
        .map((t) => t.width || 0)
        .reduce((pre, cur) => {
          return cur + pre
        }, 0)

      const obligateWidth = result
        .filter((t) => ['index', 'selection'].includes(t.type))
        .map((t) => t.width || this.widthMap[t.type])
        .reduce((pre, cur) => {
          return cur + pre
        }, 0)

      const exWidth = this.layoutWidth - usedWidth - obligateWidth
      const noWidthArr = result
        .filter((t) => !['index', 'selection'].includes(t.type))
        .filter((t) => !t.width)
      noWidthArr.forEach((el) => {
        el.width = Math.floor(exWidth / noWidthArr.length)
      })
      return result
    },
  },
  watch: {
    data: {
      handler(v) {
        v && this.fetch()
      },
    },
  },
  mounted() {
    this.layoutWidth = this.$el.offsetWidth
    this.fetch()
  },
  methods: {
    fetch() {
      if (!this.remoteMethod) {
        this.list = Array.isArray(this.data) ? [...this.data] : []
        return
      }
    },

    refreshData(data = this.data) {
      this.list = Array.isArray(data) ? [...data] : []
    },

    pruneSelections(validKeys) {
      if (!validKeys) return
      const keySet =
        validKeys instanceof Set ? validKeys : new Set(validKeys || [])
      const next = this.selections.filter((row) =>
        keySet.has(row[this.itemKey]),
      )
      if (next.length !== this.selections.length) {
        this.selections = next
        $emit(this, 'selection-change', this.selections)
      }
    },

    getRowNumber(item, index) {
      if (
        Number.isInteger(index) &&
        index >= 0 &&
        this.list[index]?.[this.itemKey] === item[this.itemKey]
      ) {
        return index + 1
      }

      // DynamicScroller normally provides the row index. Fall back to the
      // stable item key if a recycled row briefly has an invalid index.
      const itemIndex = this.list.findIndex(
        (row) => row[this.itemKey] === item[this.itemKey],
      )
      return Math.max(itemIndex, 0) + 1
    },

    toggleRowSelection(row = {}, selected) {
      const index = this.selections.findIndex(
        (t) => t[this.itemKey] === row[this.itemKey],
      )

      index !== -1 && this.selections.splice(index, 1)
      if (selected) {
        this.selections.push(row)
      }

      $emit(this, 'selection-change', this.selections)
    },

    handleCheckAll(checked) {
      const visibleKeys = new Set(this.list.map((row) => row[this.itemKey]))
      const hiddenSelections = this.selections.filter(
        (row) => !visibleKeys.has(row[this.itemKey]),
      )
      this.selections = checked
        ? [...hiddenSelections, ...this.list]
        : hiddenSelections
      $emit(this, 'selection-change', this.selections)
    },

    // 选中所有
    toggleAllSelection() {
      this.handleCheckAll(true)
    },

    // 清空所有选中
    clearSelection() {
      this.selections = []
      $emit(this, 'selection-change', this.selections)
      $emit(this, 'clear-selection')
    },

    getCheckboxValue(item) {
      return this.selectedKeys.has(item[this.itemKey])
    },

    getRowClass(row, rowIndex) {
      const classes = []

      if (this.stripe && rowIndex % 2 === 1) {
        classes.push('el-table__row--striped')
      }

      const rowClassName = this.rowClassName
      if (typeof rowClassName === 'string') {
        classes.push(rowClassName)
      } else if (typeof rowClassName === 'function') {
        classes.push(
          rowClassName.call(null, {
            row,
            rowIndex,
          }),
        )
      }

      return classes
    },

    handleCellMouseEnter(event, colItem) {
      if (!colItem.showOverflowTooltip) {
        this.handleCellMouseLeave()
        return
      }

      const cell = event.target
      const content = getOverflowTooltipContent(cell)
      if (!content) {
        this.handleCellMouseLeave()
        return
      }

      this.tooltipCell = cell
      this.tooltipPosition = { ...this.tooltipPosition, visibility: 'hidden' }
      this.tooltipContent = content
      this.$nextTick(() => {
        if (this.tooltipCell !== cell || !this.$refs.overflowTooltip) return
        this.tooltipPosition = getTooltipPosition(
          cell.getBoundingClientRect(),
          this.$refs.overflowTooltip.getBoundingClientRect(),
          { width: window.innerWidth, height: window.innerHeight },
        )
      })
    },

    handleCellMouseLeave() {
      this.tooltipCell = null
      this.tooltipContent = ''
    },

    getColWidth(item) {
      const map = {
        index: 50,
        selection: 40,
      }

      return `${item.width || map[item.type] || 100}px`
    },

    getColClass(item) {
      const classes = []
      const map = {
        left: 'text-start',
        center: 'text-center',
        right: 'text-end',
      }

      classes.push(map[item.align] || '')

      return classes
    },
  },
}
</script>

<template>
  <div :class="['virtual-list-wrap', { 'is-border': border }]">
    <div class="header-wrapper">
      <div class="header__list flex bg-main dark:bg-overlay">
        <div
          v-for="(item, index) in cols"
          :key="index"
          :class="[
            'column-item',
            `column-${item.prop || item.type}`,
            item.headerClass,
            ...getColClass(item),
          ]"
          :style="{ width: getColWidth(item) }"
        >
          <div v-if="item.type === 'selection'" class="cell">
            <ElCheckbox
              :model-value="checkAll"
              :indeterminate="isIndeterminate"
              :disabled="disabled || list.length === 0"
              @change="handleCheckAll($event)"
            />
          </div>
          <div v-else-if="item.headerSlot" class="cell">
            <slot :name="item.headerSlot" />
          </div>
          <div v-else class="cell">{{ item.label }}</div>
        </div>
      </div>
    </div>
    <div class="body-wrapper">
      <div
        v-if="list.length === 0 && $slots.empty"
        class="virtual-list-empty flex align-center justify-content-center h-100"
      >
        <slot name="empty" />
      </div>
      <DynamicScroller
        v-else
        ref="virtualScroller"
        :items="list"
        :key-field="itemKey"
        :min-item-size="40"
        :item-size="itemSize"
        class="vue-recycle-scroller"
        @scroll="handleCellMouseLeave"
      >
        <template #default="{ item, index, active }">
          <DynamicScrollerItem
            :item="item"
            :active="active"
            :data-index="index"
            :size-dependencies="[item[itemKey]]"
          >
            <div :class="['flex body__row', ...getRowClass(item, index)]">
              <div
                v-for="(colItem, colIndex) in cols"
                :key="colIndex"
                :class="[
                  'column-item',
                  `column-${colItem.prop || colItem.type}`,
                  colItem.class,
                  ...getColClass(colItem),
                ]"
                :style="{ width: getColWidth(colItem) }"
              >
                <div
                  :class="[
                    'cell',
                    { 'el-tooltip': colItem.showOverflowTooltip },
                  ]"
                  @mouseenter="(event) => handleCellMouseEnter(event, colItem)"
                  @mouseleave="(event) => handleCellMouseLeave(event)"
                >
                  <template v-if="colItem.slot">
                    <slot
                      v-bind="{ row: item }"
                      :name="colItem.slot"
                      :row="item"
                    />
                  </template>
                  <template v-else-if="colItem.type === 'index'">{{
                    getRowNumber(item, index)
                  }}</template>

                  <template v-else-if="colItem.type === 'selection'">
                    <ElCheckbox
                      :model-value="getCheckboxValue(item)"
                      :disabled="disabled"
                      @change="toggleRowSelection(item, $event)"
                    />
                  </template>
                  <template v-else>{{ item[colItem.prop] }}</template>
                </div>
              </div>
            </div>
          </DynamicScrollerItem>
        </template>
      </DynamicScroller>
      <Teleport to="body">
        <div
          v-if="tooltipContent"
          ref="overflowTooltip"
          :class="['virtual-list-tooltip', tooltipEffect]"
          :style="tooltipPosition"
          role="tooltip"
        >
          {{ tooltipContent }}
        </div>
      </Teleport>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.virtual-list-wrap {
  display: flex;
  flex-direction: column;
  height: 100%;
  &.is-border {
    .column-item {
      border-right: 1px solid var(--el-border-color);
      border-bottom: 1px solid var(--el-border-color);
    }

    .header-wrapper {
      border-top: 1px solid var(--el-border-color);
      border-left: 1px solid var(--el-border-color);
    }

    .body-wrapper {
      border-left: 1px solid var(--el-border-color);
    }
  }
}
.header__list {
  color: var(--text-dark);
  font-weight: 500;
}
.body-wrapper {
  flex: 1;
  height: 0;
}
.vue-recycle-scroller {
  height: 100%;
}
.body__row {
  color: var(--text-light);
  &:hover {
    background-color: var(--el-bg-color-overlay);
  }
}
.column-item {
  padding: 8px 0;
  width: 110px;
  flex-shrink: 0;
  &.column-index {
    width: 60px;
  }

  &.column-selection {
    width: 40px;
  }
}
.cell {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: normal;
  line-height: 23px;
  padding-left: 10px;
  padding-right: 10px;
  overflow-wrap: break-word;
  word-break: normal;
  box-sizing: border-box;
  &.el-tooltip {
    white-space: nowrap;
    min-width: 50px;
  }
}
.virtual-list-tooltip {
  position: fixed;
  z-index: 3000;
  max-width: min(320px, calc(100vw - 24px));
  padding: 6px 8px;
  border-radius: 6px;
  background: #303133;
  color: #fff;
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
  pointer-events: none;
  box-shadow: 0 2px 8px rgb(0 0 0 / 15%);

  &.light {
    background: #fff;
    color: #303133;
    border: 1px solid #e4e7ed;
  }
}
</style>
