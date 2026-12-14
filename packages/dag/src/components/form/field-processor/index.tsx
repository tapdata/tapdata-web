import { observer } from '@formily/reactive-vue'
import { resetTable } from '@tap/api/src/core/metadata-instances'
import { getNodeTableInfo } from '@tap/api/src/core/task'
import { VEmpty } from '@tap/component/src/base/v-empty'
import { VirtualList } from '@tap/component/src/base/virtual-list'
import { OverflowTooltip } from '@tap/component/src/overflow-tooltip'
import {
  connect,
  FormGrid,
  FormItem,
  FormLayout,
  mapReadPretty,
  PreviewText,
  useForm,
} from '@tap/form'
import i18n from '@tap/i18n'
import { ElMessageBox } from 'element-plus'
import { debounce } from 'lodash-es'
import {
  computed,
  defineComponent,
  onMounted,
  reactive,
  ref,
  Transition,
  watch,
} from 'vue'
import { useRoute } from 'vue-router'
import { useDataflowStore } from '../../../stores/dataflow.store'
import { restoreSelectedFieldState } from './field-restore.mjs'
import {
  FIELD_VIEW_MODES,
  filterFieldsByViewAndSearch,
  getCheckedSelectionSummary,
  getFieldViewCounts,
  normalizeFieldViewMode,
  pruneCheckedFieldNames,
} from './field-selection.mjs'
import { InnerInput } from './inner-input.mjs'
import './style.scss'

type FieldViewMode = 'all' | 'visible' | 'masked' | 'checked'

interface FieldMappingRow {
  sourceFieldName: string
  targetFieldName: string
  isShow: boolean
  primary_key_position?: number
}

// onChange 懒触发前后缀的变化， 备选方案
const FormInput = defineComponent({
  props: ['value', 'disabled'],
  setup(props, { emit }) {
    const input = ref('')

    watch(
      () => props.value,
      (val) => {
        input.value = val
      },
    )

    onMounted(() => {
      input.value = props.value
    })

    return () => (
      <ElInput
        modelValue={input.value}
        onInput={(val) => {
          input.value = val
        }}
        disabled={props.disabled}
        clearable
        onChange={(val) => {
          emit('change', val)
        }}
      />
    )
  },
})

export const FieldRenameProcessorPreview = defineComponent({
  props: ['value', 'nodeId', 'disabled'],
  setup(props, { emit }) {
    const tableRef = ref(null)
    const dataflowStore = useDataflowStore()
    const route = useRoute()
    const formRef = useForm()
    const form = formRef.value
    const list = ref([])
    const tableList = ref<FieldMappingRow[]>([])
    const viewMode = ref<FieldViewMode>(FIELD_VIEW_MODES.ALL)
    const defaultOperation = {
      prefix: '',
      suffix: '',
      capitalized: '',
    }
    const fieldsOperation = {
      ...(form.values.fieldsOperation || defaultOperation),
    }

    const config = reactive({
      visible: false,
      loadingNav: true,
      loadingTable: true,
      selectTableRow: '',
      currentFieldRow: '',
      fieldCount: '',
      checkAll: false,
      checkedTables: [],
      checkedFields: [],
      position: 0,
      dataFlow: '',
      searchTable: '',
      searchField: '',
      operation: {
        ...fieldsOperation,
      },
      page: {
        size: 10,
        current: 1,
        total: 0,
        count: 1,
      },
    })
    const updateDeletedNum = (item) => {
      item.userDeletedNum = item.fieldsMapping.filter(
        (field) => !field.isShow,
      ).length
      return item
    }

    const resetParams = () => {
      config.searchTable = ''
      config.page.current = 1
    }
    //数据初始化
    const loadData = (silence) => {
      config.loadingNav = !silence
      config.loadingTable = !silence

      const where = {
        taskId: route.params.id,
        taskRecordId: route.query?.taskRecordId,
        nodeId: props.nodeId,
        searchTable: config.searchTable,
        page: config.page.current,
        pageSize: config.page.size,
      }

      getNodeTableInfo(where)
        .then((res) => {
          const { total, items = [] } = res
          list.value = items.map(updateDeletedNum)
          config.page.total = total
          config.page.count =
            Math.ceil(total / 10) === 0 ? 1 : Math.ceil(total / 10)
          updateView(config.position)
        })
        .finally(() => {
          config.loadingNav = false
          config.loadingTable = false
        })
    }
    //搜索
    const doSearchTables = debounce(function () {
      config.page.current = 1
      loadData()
    }, 200)

    const doSearchField = () => {
      if (config.searchField.trim()) {
        config.searchField = config.searchField.trim().toString() //去空格
        tableList.value = config.target.filter((v) => {
          const str = `${v.sourceFieldName}${v.targetFieldName}`.toLowerCase()
          return str.includes(config.searchField.toLowerCase())
        })
      } else {
        tableList.value = config.target
      }
    }

    const columns = computed(() => [
      {
        label: i18n.t('public_serial_number'),
        type: 'index',
        width: 36,
        align: 'center',
      },
      {
        label: i18n.t('packages_form_dag_dialog_field_mapping_field'),
        showOverflowTooltip: false,
        prop: 'sourceFieldName',
        slot: 'sourceFieldName',
      },
      {
        label: i18n.t('packages_form_field_processor_index_xinziduanming'),
        showOverflowTooltip: false,
        prop: 'targetFieldName',
        slot: 'targetFieldName',
        class: 'p-0',
      },
    ])

    const viewCounts = computed(() => getFieldViewCounts(tableList.value))

    const viewOptions = computed(() => [
      {
        label: i18n.t('packages_dag_field_processor_view_all', {
          count: viewCounts.value.total,
        }),
        value: FIELD_VIEW_MODES.ALL,
      },
      {
        label: i18n.t('packages_dag_field_processor_view_visible', {
          count: viewCounts.value.visible,
        }),
        value: FIELD_VIEW_MODES.VISIBLE,
      },
      {
        label: i18n.t('packages_dag_field_processor_view_masked', {
          count: viewCounts.value.masked,
        }),
        value: FIELD_VIEW_MODES.MASKED,
      },
    ])

    const filterFieldList = computed(() =>
      filterFieldsByViewAndSearch(tableList.value, {
        viewMode: viewMode.value,
        search: config.searchField,
      }),
    )

    const renderEmptyState = () => {
      const hasSearch = Boolean(config.searchField.trim())
      const isFilteredView = viewMode.value !== FIELD_VIEW_MODES.ALL
      let description = i18n.t('packages_dag_field_processor_empty_search')
      if (!hasSearch && viewMode.value === FIELD_VIEW_MODES.VISIBLE) {
        description = i18n.t('packages_dag_field_processor_empty_visible')
      } else if (!hasSearch && viewMode.value === FIELD_VIEW_MODES.MASKED) {
        description = i18n.t('packages_dag_field_processor_empty_masked')
      }

      return (
        <div class="field-empty-state flex flex-column align-center justify-content-center gap-2 py-6 px-4 text-center">
          <span class="field-empty-state__text">{description}</span>
          {(hasSearch || isFilteredView) && (
            <ElButton
              size="small"
              text
              type="primary"
              onClick={() => {
                config.searchField = ''
                viewMode.value = FIELD_VIEW_MODES.ALL
              }}
            >
              {i18n.t('packages_dag_field_processor_show_all_fields')}
            </ElButton>
          )}
        </div>
      )
    }

    let fieldsMapping = form.values.fieldsMapping
    const restOp = {
      prefix: '',
      suffix: '',
      capitalized: '',
    }
    //转成mapping table级别
    const mapping = (data) => {
      const map = {}
      if (!data || data?.length === 0) return map
      data.forEach((t) => {
        if (!map[t.qualifiedName]) {
          map[t.qualifiedName] = {
            qualifiedName: t?.qualifiedName,
            previousTableName: t?.previousTableName,
            originTableName: t?.originTableName,
            operation: t?.operation,
            fields: t.fields || [],
          }
        }
      })
      return map
    }
    //转成mapping Field级别
    const mappingField = (data) => {
      const map = {}
      if (!data || data?.length === 0) return map
      data.forEach((t) => {
        if (!map[t.sourceFieldName]) {
          map[t.sourceFieldName] = {
            sourceFieldName: t?.sourceFieldName,
            targetFieldName: t?.targetFieldName,
            isShow: t.isShow,
          }
        }
      })
      return map
    }
    //map -> array
    const toList = (map) => {
      const list = []
      for (const key in map) {
        if (key && key !== 'undefined') {
          list.push(map[key])
        }
      }
      return list
    }
    //更新字段名 生成配置
    const doUpdateField = (row, target, val) => {
      const map = mapping(fieldsMapping) || {}
      const qualifiedName = config.selectTableRow?.sourceQualifiedName
      const sourceObjectName = config.selectTableRow?.sourceObjectName
      const targetObjectName = config.selectTableRow?.sinkObjectName
      if (!map[qualifiedName]) {
        map[qualifiedName] = {
          qualifiedName,
          previousTableName: targetObjectName,
          originTableName: sourceObjectName,
          operation: {
            prefix: '',
            suffix: '',
            capitalized: '',
          },
          fields: [],
        }
      }
      const fields = mappingField(map[qualifiedName]?.fields) || {}
      if (
        target === 'rest' &&
        fields[row.sourceFieldName]?.sourceFieldName === row.sourceFieldName
      ) {
        delete fields[row.sourceFieldName]
      } else {
        //先生成所有fields
        fields[row.sourceFieldName] = {
          sourceFieldName: row.sourceFieldName,
          targetFieldName: target === 'rename' ? val : row.targetFieldName,
          isShow: target === 'del' ? val : row.isShow,
          migrateType: 'custom',
        }
      }

      map[qualifiedName].fields = toList(fields)
      fieldsMapping = toList(map)

      form.values.fieldsMapping = fieldsMapping
      // emit('change', fieldsMapping)
    }

    //选择右侧字段
    const doSelectionField = (value) => {
      config.checkedFields = value
    }

    // 清空选中字段
    const doClearSelection = () => {
      config.checkedFields = []
    }

    const updateView = (index) => {
      tableRef.value?.clearSelection()
      config.position = index
      config.selectTableRow = list.value[index]
      config.target = config.selectTableRow?.fieldsMapping || []
      tableList.value = config.target
      config.fieldCount =
        config.selectTableRow?.sourceFieldCount -
          config.selectTableRow?.userDeletedNum || 0
    }

    //单个修改字段名
    const updateName = (row, name) => {
      //修改名字 生成配置
      updateFieldViews(row?.sourceFieldName, name)
      doUpdateField(row, 'rename', name)
    }

    //单个删除字段
    const doShowRow = (row) => {
      for (let i = 0; i < tableList.value.length; i++) {
        if (tableList.value[i].sourceFieldName === row.sourceFieldName) {
          tableList.value[i].isShow = true
        }
      }
      updateDeletedNum(config.selectTableRow)
      doUpdateField(row, 'del', true)
    }

    const doDeleteRow = (row) => {
      for (let i = 0; i < tableList.value.length; i++) {
        if (tableList.value[i].sourceFieldName === row.sourceFieldName) {
          tableList.value[i].isShow = false
        }
      }
      doUpdateField(row, 'del', false)
      updateDeletedNum(config.selectTableRow)
    }

    const tableRowClassName = ({ row }) => {
      if (!row.isShow) {
        return 'row-deleted'
      }
    }

    //前端读取配置及时反馈
    const updateFieldViews = (key, value) => {
      for (let i = 0; i < tableList.value.length; i++) {
        if (tableList.value[i].sourceFieldName === key) {
          tableList.value[i].targetFieldName = value
        }
      }
    }
    //右侧表格slot渲染
    const renderSourceNode = ({ row }) => {
      const show = row?.primary_key_position ? (
        <span class="field-name-text" data-tooltip-content>
          {row.sourceFieldName}
          <VIcon size="12" class="color-darkorange">
            key
          </VIcon>
        </span>
      ) : (
        <span class="field-name-text" data-tooltip-content>
          {row.sourceFieldName}
        </span>
      )
      return show
    }
    const renderNode = ({ row }) => {
      return (
        <div
          class={[
            'pl-1',
            {
              'color-primary':
                row.isShow && row.sourceFieldName !== row.targetFieldName,
            },
          ]}
        >
          <span class="col-new-field-name" data-tooltip-content>
            {row.targetFieldName}
          </span>
        </div>
      )
    }
    const renderOpNode = ({ row }) => {
      const show = row.isShow ? (
        <span
          class="text-primary cursor-pointer"
          onClick={() => doDeleteRow(row)}
        >
          {i18n.t('packages_form_field_processor_index_pingbi')}
        </span>
      ) : (
        <span
          class="text-primary cursor-pointer"
          onClick={() => doShowRow(row)}
        >
          {i18n.t('packages_form_field_processor_index_huifu')}
        </span>
      )
      const disabled = row.isShow ? (
        <span>{i18n.t('packages_form_field_processor_index_pingbi')}</span>
      ) : (
        <span>{i18n.t('packages_form_field_processor_index_huifu')}</span>
      )
      return props.disabled ? disabled : show
    }

    const showBatchRemove = computed(() => {
      return config.checkedFields.some((field) => !!field.isShow)
    })

    const updateFieldsShow = (isShow) => {
      const qualifiedName = config.selectTableRow?.sourceQualifiedName
      let table = fieldsMapping.find(
        (map) => map.qualifiedName === qualifiedName,
      )
      const originTableName = config.selectTableRow?.sourceObjectName
      const previousTableName = config.selectTableRow?.sinkObjectName

      if (!table) {
        table = {
          qualifiedName,
          previousTableName,
          originTableName,
          operation: {
            prefix: '',
            suffix: '',
            capitalized: '',
          },
          fields: [],
        }
        fieldsMapping.push(table)
      }

      const fieldMap = mappingField(table.fields) || {}
      config.checkedFields.forEach((field) => {
        field.isShow = isShow
        fieldMap[field.sourceFieldName] = {
          sourceFieldName: field.sourceFieldName,
          targetFieldName: field.targetFieldName,
          isShow,
          migrateType: 'custom',
        }
      })

      table.fields = toList(fieldMap)
      // form.fieldsMapping = fieldsMapping
      emit('change', fieldsMapping)
      updateDeletedNum(config.selectTableRow)
    }

    watch(
      () => dataflowStore.transformLoading,
      (v) => {
        if (!v) {
          loadData()
        }
      },
    )

    loadData()

    const transferOptions = [
      {
        label: i18n.t('packages_form_field_processor_index_bubian'),
        value: '',
      },
      {
        label: i18n.t('packages_form_field_processor_index_daxie'),
        value: 'toUpperCase',
      },
      {
        label: i18n.t('packages_form_field_processor_index_xiaoxie'),
        value: 'toLowerCase',
      },
      {
        label: i18n.t('packages_form_field_processor_index_snake_to_camel'),
        value: 'toCamelCase',
      },
      {
        label: i18n.t('packages_form_field_processor_index_camel_to_snake'),
        value: 'toSnakeCase',
      },
    ]

    return () => {
      return (
        <PreviewText.Placeholder value="-">
          <div
            class="processor-field-mapping flex flex-column"
            v-loading={dataflowStore.transformLoading}
          >
            <FormLayout feedbackLayout="none">
              <FormGrid maxColumns={3} columnGap={16}>
                <FormGrid.GridColumn>
                  <FormItem.BaseItem
                    label={i18n.t(
                      'packages_form_field_processor_filed_name_daxiaoxie',
                    )}
                  >
                    <PreviewText.Select
                      value={fieldsOperation.capitalized}
                      options={transferOptions}
                    ></PreviewText.Select>
                  </FormItem.BaseItem>
                </FormGrid.GridColumn>
                <FormGrid.GridColumn>
                  <FormItem.BaseItem
                    label={i18n.t(
                      'packages_form_field_processor_index_qianzhui',
                    )}
                    layout="horizontal"
                  >
                    <PreviewText.Input
                      value={fieldsOperation.prefix}
                    ></PreviewText.Input>
                  </FormItem.BaseItem>
                </FormGrid.GridColumn>
                <FormGrid.GridColumn>
                  <FormItem.BaseItem
                    label={i18n.t(
                      'packages_form_field_processor_index_houzhui',
                    )}
                    layout="horizontal"
                  >
                    <PreviewText.Input
                      value={fieldsOperation.suffix}
                    ></PreviewText.Input>
                  </FormItem.BaseItem>
                </FormGrid.GridColumn>
              </FormGrid>
            </FormLayout>

            <div class="task-form-body rounded-4 mt-4">
              <div class="task-form-left pt-0 flex flex-column">
                <div class="flex p-2">
                  <ElInput
                    placeholder={i18n.t(
                      'packages_form_field_mapping_list_qingshurubiaoming',
                    )}
                    clearable
                    modelValue={config.searchTable}
                    onInput={(val) => {
                      config.searchTable = val
                      doSearchTables()
                    }}
                  >
                    {{
                      prefix: () => (
                        <ElIcon>
                          <ILucideSearch />
                        </ElIcon>
                      ),
                    }}
                  </ElInput>
                </div>
                <div class="bg-main flex justify-content-between line-height processor-ml-10 table-checkbox-wrap dark:bg-overlay">
                  <span>
                    <span class="table-name ml-2">
                      {i18n.t('packages_form_field_mapping_list_biaoming')}
                    </span>
                  </span>
                </div>
                <div
                  class="task-form-left__ul flex flex-column"
                  v-loading={config.loadingNav}
                >
                  {list.value.length > 0 ? (
                    <ul>
                      {list.value.map((item, index) => (
                        <li
                          key={index}
                          class={[config.position === index ? 'active' : '']}
                          onClick={() => updateView(index)}
                        >
                          <div class="task-form-text-box">
                            <OverflowTooltip
                              class="w-100 text-truncate target"
                              text={item.sinkObjectName}
                              placement="right"
                              open-delay={400}
                            />
                            <div
                              class="select"
                              onClick={() => updateView(index)}
                            >
                              <span>
                                <span>
                                  {i18n.t(
                                    'packages_form_dag_dialog_field_mapping_selected',
                                  )}
                                </span>
                                {item.sourceFieldCount - item.userDeletedNum} /
                                {item.sourceFieldCount}
                              </span>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div class="task-form-left__ul flex flex-column align-items-center">
                      <VEmpty></VEmpty>
                    </div>
                  )}
                </div>
                <ElPagination
                  small
                  class="flex mt-3 din-font"
                  layout="total, prev, slot, next"
                  onCurrentChange={(page) => {
                    config.page.current = page
                    loadData()
                  }}
                  current-page={config.page.current}
                  total={config.page.total}
                  pager-count={5}
                >
                  <div class="text-center">
                    <span class="page__current" style="min-width: 22px">
                      {config.page.current}
                    </span>
                    <span class="icon-color" style="min-width: 22px">
                      /
                    </span>
                    <span class="icon-color" style="min-width: 22px">
                      {config.page.count}
                    </span>
                  </div>
                </ElPagination>
              </div>
              <div class="main pt-0">
                <div class="field-toolbar flex flex-column gap-2 py-2">
                  <div class="flex field-search-input-wrap">
                    <ElInput
                      placeholder={i18n.t(
                        'packages_form_field_mapping_list_qingshuruziduan',
                      )}
                      clearable
                      modelValue={config.searchField}
                      onInput={(val) => {
                        config.searchField = val
                      }}
                    >
                      {{
                        prefix: () => (
                          <ElIcon>
                            <ILucideSearch />
                          </ElIcon>
                        ),
                      }}
                    </ElInput>
                  </div>
                  <ElSegmented
                    block
                    class="field-view-segmented"
                    modelValue={viewMode.value}
                    options={viewOptions.value}
                    onChange={(val) => {
                      if (val) viewMode.value = val as FieldViewMode
                    }}
                  />
                </div>
                <VirtualList
                  ref={tableRef}
                  data={filterFieldList.value}
                  columns={columns.value}
                  item-key="sourceFieldName"
                  disabled
                  row-class-name={tableRowClassName}
                  class="field-processor-list bg-light dark:bg-white/5 rounded-xl flex-fill h-0 is-disabled"
                >
                  {{
                    sourceFieldName: renderSourceNode,
                    targetFieldName: renderNode,
                    empty: renderEmptyState,
                  }}
                </VirtualList>
              </div>
            </div>
          </div>
        </PreviewText.Placeholder>
      )
    }
  },
})

export const FieldRenameProcessor = connect(
  observer(
    defineComponent({
      props: ['value', 'nodeId', 'disabled'],
      setup(props, { emit }) {
        const tableRef = ref(null)
        const dataflowStore = useDataflowStore()
        const route = useRoute()
        const formRef = useForm()
        const form = formRef.value
        const list = ref([])
        const tableList = ref<FieldMappingRow[]>([])
        const checkedFieldNames = ref(new Set<string>())
        const viewMode = ref<FieldViewMode>(FIELD_VIEW_MODES.ALL)
        const defaultTargetFieldNames = new Map()
        const defaultOperation = {
          prefix: '',
          suffix: '',
          capitalized: '',
        }
        const fieldsOperation = form.values.fieldsOperation || {
          ...defaultOperation,
        }

        const config = reactive({
          visible: false,
          loadingNav: true,
          loadingTable: true,
          selectTableRow: '',
          currentFieldRow: '',
          fieldCount: '',
          checkAll: false,
          checkedTables: [],
          position: 0,
          dataFlow: '',
          searchTable: '',
          searchField: '',
          operation: {
            ...fieldsOperation,
          },
          page: {
            size: 10,
            current: 1,
            total: 0,
            count: 1,
          },
        })
        const updateDeletedNum = (item) => {
          item.userDeletedNum = item.fieldsMapping.filter(
            (field) => !field.isShow,
          ).length
          return item
        }

        const resetParams = () => {
          config.searchTable = ''
          config.page.current = 1
        }
        //数据初始化
        const loadData = (silence) => {
          config.loadingNav = !silence
          config.loadingTable = !silence

          const where = {
            taskId: route.params.id,
            taskRecordId: route.query?.taskRecordId,
            nodeId: props.nodeId,
            searchTable: config.searchTable,
            page: config.page.current,
            pageSize: config.page.size,
          }

          getNodeTableInfo(where)
            .then((res) => {
              const { total, items = [] } = res
              items.forEach((item) => {
                let tableDefaults = defaultTargetFieldNames.get(
                  item.sourceQualifiedName,
                )
                if (!tableDefaults) {
                  tableDefaults = new Map()
                  defaultTargetFieldNames.set(
                    item.sourceQualifiedName,
                    tableDefaults,
                  )
                }
                item.fieldsMapping.forEach((field) => {
                  if (!tableDefaults.has(field.sourceFieldName)) {
                    tableDefaults.set(
                      field.sourceFieldName,
                      field.targetFieldName,
                    )
                  }
                })
              })
              list.value = items.map(updateDeletedNum)
              config.page.total = total
              config.page.count =
                Math.ceil(total / 10) === 0 ? 1 : Math.ceil(total / 10)
              updateView(config.position)
            })
            .finally(() => {
              config.loadingNav = false
              config.loadingTable = false
            })
        }
        //搜索
        const doSearchTables = debounce(function () {
          config.page.current = 1
          loadData()
        }, 200)

        const columns = computed(() => [
          ...(!props.disabled
            ? [
                {
                  type: 'selection',
                },
              ]
            : []),
          {
            label: i18n.t('public_serial_number'),
            type: 'index',
            width: 36,
            align: 'center',
          },
          {
            label: i18n.t('packages_form_dag_dialog_field_mapping_field'),
            showOverflowTooltip: !props.disabled,
            prop: 'sourceFieldName',
            slot: 'sourceFieldName',
          },
          {
            label: i18n.t('packages_form_field_processor_index_xinziduanming'),
            showOverflowTooltip: !props.disabled,
            prop: 'targetFieldName',
            slot: 'targetFieldName',
            class: 'p-0',
          },
          ...(!props.disabled
            ? [
                {
                  label: i18n.t('public_operation_abb'),
                  prop: 'operation',
                  width: 76,
                  headerSlot: 'operationHeader',
                  slot: 'operation',
                },
              ]
            : []),
        ])

        const viewCounts = computed(() => getFieldViewCounts(tableList.value))

        const viewOptions = computed(() => [
          {
            label: i18n.t('packages_dag_field_processor_view_all', {
              count: viewCounts.value.total,
            }),
            value: FIELD_VIEW_MODES.ALL,
          },
          {
            label: i18n.t('packages_dag_field_processor_view_visible', {
              count: viewCounts.value.visible,
            }),
            value: FIELD_VIEW_MODES.VISIBLE,
          },
          {
            label: i18n.t('packages_dag_field_processor_view_masked', {
              count: viewCounts.value.masked,
            }),
            value: FIELD_VIEW_MODES.MASKED,
          },
        ])

        const validCheckedFieldNames = computed(() =>
          pruneCheckedFieldNames(tableList.value, checkedFieldNames.value),
        )

        const effectiveViewMode = computed(
          () =>
            normalizeFieldViewMode(viewMode.value, {
              disabled: !!props.disabled,
              totalChecked: validCheckedFieldNames.value.size,
            }) as FieldViewMode,
        )

        const filterFieldList = computed(() =>
          filterFieldsByViewAndSearch(tableList.value, {
            viewMode: effectiveViewMode.value,
            search: config.searchField,
            checkedFieldNames: validCheckedFieldNames.value,
          }),
        )

        const checkedSummary = computed(() =>
          getCheckedSelectionSummary(
            tableList.value,
            filterFieldList.value,
            validCheckedFieldNames.value,
          ),
        )

        const visibleSelectedFields = computed(
          () => checkedSummary.value.visibleCheckedRows,
        )

        const showSelectionBar = computed(
          () => !props.disabled && checkedSummary.value.totalChecked > 0,
        )

        const selectionBarSnapshot = reactive({
          totalChecked: 0,
          hiddenChecked: 0,
          isCheckedView: false,
        })

        watch(
          () => [
            checkedSummary.value.totalChecked,
            checkedSummary.value.hiddenChecked,
            effectiveViewMode.value === FIELD_VIEW_MODES.CHECKED,
          ],
          ([totalChecked, hiddenChecked, isCheckedView]) => {
            if (totalChecked > 0) {
              selectionBarSnapshot.totalChecked = totalChecked as number
              selectionBarSnapshot.hiddenChecked = hiddenChecked as number
              selectionBarSnapshot.isCheckedView = isCheckedView as boolean
            }
          },
          { immediate: true },
        )

        let fieldsMapping = form.values.fieldsMapping || []
        const restOp = {
          prefix: '',
          suffix: '',
          capitalized: '',
        }
        //转成mapping table级别
        const mapping = (data) => {
          const map = {}
          if (!data || data?.length === 0) return map
          data.forEach((t) => {
            if (!map[t.qualifiedName]) {
              map[t.qualifiedName] = {
                qualifiedName: t?.qualifiedName,
                previousTableName: t?.previousTableName,
                originTableName: t?.originTableName,
                operation: t?.operation,
                fields: t.fields || [],
              }
            }
          })
          return map
        }
        //转成mapping Field级别
        const mappingField = (data) => {
          const map = {}
          if (!data || data?.length === 0) return map
          data.forEach((t) => {
            if (!map[t.sourceFieldName]) {
              map[t.sourceFieldName] = {
                ...t,
                sourceFieldName: t?.sourceFieldName,
                targetFieldName: t?.targetFieldName,
                isShow: t.isShow,
              }
            }
          })
          return map
        }
        //map -> array
        const toList = (map) => {
          const list = []
          for (const key in map) {
            if (key && key !== 'undefined') {
              list.push(map[key])
            }
          }
          return list
        }
        //更新字段名 生成配置
        const doUpdateField = (row, target, val) => {
          fieldsMapping = form.values.fieldsMapping || fieldsMapping || []
          const map = mapping(fieldsMapping) || {}
          const qualifiedName = config.selectTableRow?.sourceQualifiedName
          const sourceObjectName = config.selectTableRow?.sourceObjectName
          const targetObjectName = config.selectTableRow?.sinkObjectName
          if (!map[qualifiedName]) {
            map[qualifiedName] = {
              qualifiedName,
              previousTableName: targetObjectName,
              originTableName: sourceObjectName,
              operation: {
                prefix: '',
                suffix: '',
                capitalized: '',
              },
              fields: [],
            }
          }
          const fields = mappingField(map[qualifiedName]?.fields) || {}
          if (
            target === 'rest' &&
            fields[row.sourceFieldName]?.sourceFieldName === row.sourceFieldName
          ) {
            delete fields[row.sourceFieldName]
          } else {
            //先生成所有fields
            fields[row.sourceFieldName] = {
              sourceFieldName: row.sourceFieldName,
              targetFieldName: target === 'rename' ? val : row.targetFieldName,
              isShow: target === 'del' ? val : row.isShow,
              migrateType: 'custom',
            }
          }

          map[qualifiedName].fields = toList(fields)
          fieldsMapping = toList(map)

          form.setValuesIn('fieldsMapping', fieldsMapping)
          emit('change', fieldsMapping)
        }

        //选择右侧字段
        const doSelectionField = (rows: FieldMappingRow[]) => {
          checkedFieldNames.value = new Set(
            rows.map((row) => row.sourceFieldName),
          )
          if (
            checkedFieldNames.value.size === 0 &&
            viewMode.value === FIELD_VIEW_MODES.CHECKED
          ) {
            viewMode.value = FIELD_VIEW_MODES.ALL
          }
        }

        const clearCheckedSelection = () => {
          tableRef.value?.clearSelection()
          checkedFieldNames.value = new Set()
          if (viewMode.value === FIELD_VIEW_MODES.CHECKED) {
            viewMode.value = FIELD_VIEW_MODES.ALL
          }
        }

        const toggleCheckedOnlyView = () => {
          if (effectiveViewMode.value === FIELD_VIEW_MODES.CHECKED) {
            viewMode.value = FIELD_VIEW_MODES.ALL
          } else {
            config.searchField = ''
            viewMode.value = FIELD_VIEW_MODES.CHECKED
          }
        }

        const updateView = (index) => {
          const prevQualifiedName = config.selectTableRow?.sourceQualifiedName
          const nextTable = list.value[index]
          const isSameTable =
            Boolean(prevQualifiedName) &&
            prevQualifiedName === nextTable?.sourceQualifiedName

          config.position = index
          config.selectTableRow = nextTable
          tableList.value = config.selectTableRow?.fieldsMapping || []
          config.fieldCount =
            config.selectTableRow?.sourceFieldCount -
              config.selectTableRow?.userDeletedNum || 0

          if (isSameTable) {
            const validKeys = new Set(
              tableList.value.map((field) => field.sourceFieldName),
            )
            tableRef.value?.pruneSelections(validKeys)
            checkedFieldNames.value = pruneCheckedFieldNames(
              tableList.value,
              checkedFieldNames.value,
            )
            if (
              checkedFieldNames.value.size === 0 &&
              viewMode.value === FIELD_VIEW_MODES.CHECKED
            ) {
              viewMode.value = FIELD_VIEW_MODES.ALL
            }
          } else {
            clearCheckedSelection()
          }
        }

        //单个修改字段名
        const updateName = (row, name) => {
          //修改名字 生成配置
          updateFieldViews(row?.sourceFieldName, name)
          doUpdateField(row, 'rename', name)
        }

        //重置
        const doOperationRest = () => {
          fieldsMapping = []
          Object.assign(fieldsOperation, defaultOperation)
          config.searchField = ''
          viewMode.value = FIELD_VIEW_MODES.ALL
          clearCheckedSelection()
          resetTable({
            taskId: route.params.id,
            nodeId: props.nodeId,
          }).then(() => {
            resetParams()
            loadData() //更新整个数据
          })
        }

        //单个删除字段
        const doShowRow = (row) => {
          restoreFields([row])
        }

        const doDeleteRow = (row) => {
          for (let i = 0; i < tableList.value.length; i++) {
            if (tableList.value[i].sourceFieldName === row.sourceFieldName) {
              tableList.value[i].isShow = false
            }
          }
          doUpdateField(row, 'del', false)
          updateDeletedNum(config.selectTableRow)
        }

        const tableRowClassName = ({ row }) => {
          if (!row.isShow) {
            return 'row-deleted'
          }
        }

        //前端读取配置及时反馈
        const updateFieldViews = (key, value) => {
          for (let i = 0; i < tableList.value.length; i++) {
            if (tableList.value[i].sourceFieldName === key) {
              tableList.value[i].targetFieldName = value
            }
          }
        }
        //右侧表格slot渲染
        const renderSourceNode = ({ row }) => {
          const show = row?.primary_key_position ? (
            <span class="field-name-text" data-tooltip-content>
              {row.sourceFieldName}
              <VIcon size="12" class="color-darkorange">
                key
              </VIcon>
            </span>
          ) : (
            <span class="field-name-text" data-tooltip-content>
              {row.sourceFieldName}
            </span>
          )
          return show
        }
        const renderNode = ({ row }) => {
          return row.isShow && !props.disabled ? (
            <div
              class={[
                'cursor-pointer',
                {
                  'color-primary': row.sourceFieldName !== row.targetFieldName,
                },
              ]}
            >
              <InnerInput
                readOnly={props.disabled}
                class="rename-table-item-input"
                value={row.targetFieldName}
                onChange={(event) => {
                  const val = event.target.value?.trim()
                  if (val) {
                    row.targetFieldName = val
                    updateName(row, val)
                  } else {
                    event.target.value = row.targetFieldName
                  }
                }}
              ></InnerInput>
            </div>
          ) : (
            <div class={props.disabled ? 'pl-1' : 'cursor-pointer pt-1 pl-1'}>
              <span
                class={
                  props.disabled
                    ? 'col-new-field-name'
                    : 'col-new-field-name inline-block ellipsis align-middle'
                }
                data-tooltip-content
              >
                {row.targetFieldName}
              </span>
            </div>
          )
        }
        const renderOpNode = ({ row }) => {
          const label = i18n.t(
            row.isShow
              ? 'packages_form_field_processor_index_pingbi'
              : 'packages_form_field_processor_index_huifu',
          )
          return (
            <ElTooltip
              content={label}
              placement="top"
              disabled={props.disabled}
              enterable={false}
              hideAfter={0}
            >
              <ElButton
                class="field-visibility-button"
                aria-label={label}
                disabled={props.disabled}
                text
                type="primary"
                onClick={() => (row.isShow ? doDeleteRow(row) : doShowRow(row))}
              >
                {row.isShow ? (
                  <i-lucide-eye-off class="field-visibility-icon" />
                ) : (
                  <i-lucide-eye class="field-visibility-icon" />
                )}
              </ElButton>
            </ElTooltip>
          )
        }

        const restoreFields = (fields: FieldMappingRow[]) => {
          const qualifiedName = config.selectTableRow?.sourceQualifiedName
          const selectedFieldNames = fields.map(
            (field) => field.sourceFieldName,
          )
          if (selectedFieldNames.length === 0) return

          fieldsMapping = restoreSelectedFieldState(
            tableList.value,
            form.values.fieldsMapping || fieldsMapping,
            qualifiedName,
            selectedFieldNames,
            defaultTargetFieldNames.get(qualifiedName),
          )

          tableRef.value?.refreshData(filterFieldList.value)
          form.setValuesIn('fieldsMapping', fieldsMapping)
          emit('change', fieldsMapping)
          updateDeletedNum(config.selectTableRow)
        }

        const batchRemove = () => {
          const fields = visibleSelectedFields.value
          if (fields.length === 0) return

          fieldsMapping = form.values.fieldsMapping || fieldsMapping || []
          const qualifiedName = config.selectTableRow?.sourceQualifiedName
          let table = fieldsMapping.find(
            (map) => map.qualifiedName === qualifiedName,
          )
          const originTableName = config.selectTableRow?.sourceObjectName
          const previousTableName = config.selectTableRow?.sinkObjectName

          if (!table) {
            table = {
              qualifiedName,
              previousTableName,
              originTableName,
              operation: {
                prefix: '',
                suffix: '',
                capitalized: '',
              },
              fields: [],
            }
            fieldsMapping.push(table)
          }

          const fieldMap = mappingField(table.fields) || {}
          fields.forEach((field) => {
            field.isShow = false
            fieldMap[field.sourceFieldName] = {
              sourceFieldName: field.sourceFieldName,
              targetFieldName: field.targetFieldName,
              isShow: false,
              migrateType: 'custom',
            }
          })

          table.fields = toList(fieldMap)
          form.setValuesIn('fieldsMapping', fieldsMapping)
          emit('change', fieldsMapping)
          updateDeletedNum(config.selectTableRow)
        }

        const renderEmptyState = () => {
          const hasSearch = Boolean(config.searchField.trim())
          const isFilteredView =
            effectiveViewMode.value !== FIELD_VIEW_MODES.ALL
          let description = i18n.t('packages_dag_field_processor_empty_search')
          if (
            !hasSearch &&
            effectiveViewMode.value === FIELD_VIEW_MODES.VISIBLE
          ) {
            description = i18n.t('packages_dag_field_processor_empty_visible')
          } else if (
            !hasSearch &&
            effectiveViewMode.value === FIELD_VIEW_MODES.MASKED
          ) {
            description = i18n.t('packages_dag_field_processor_empty_masked')
          }

          return (
            <div class="field-empty-state flex flex-column align-center justify-content-center gap-2 py-6 px-4 text-center">
              <span class="field-empty-state__text">{description}</span>
              {(hasSearch || isFilteredView) && (
                <ElButton
                  size="small"
                  text
                  type="primary"
                  onClick={() => {
                    config.searchField = ''
                    viewMode.value = FIELD_VIEW_MODES.ALL
                  }}
                >
                  {i18n.t('packages_dag_field_processor_show_all_fields')}
                </ElButton>
              )}
            </div>
          )
        }

        const batchShow = async () => {
          const fields = visibleSelectedFields.value
          if (fields.length === 0) return

          const table = config.selectTableRow
          try {
            await ElMessageBox.confirm(
              i18n.t('packages_dag_field_processor_batch_restore_warning', {
                count: fields.length,
              }),
              i18n.t('public_message_title_prompt'),
              {
                type: 'warning',
                confirmButtonText: i18n.t('public_button_confirm'),
                cancelButtonText: i18n.t('public_button_cancel'),
              },
            )
          } catch {
            return
          }

          if (config.selectTableRow === table) {
            restoreFields(fields)
          }
        }

        const batchActionState = computed(() => {
          const count = visibleSelectedFields.value.length
          return {
            disabled: props.disabled || count === 0,
            maskLabel: i18n.t('packages_dag_field_processor_batch_mask', {
              count,
            }),
            restoreLabel: i18n.t('packages_dag_field_processor_batch_restore', {
              count,
            }),
          }
        })

        const renderOperationHeader = () => (
          <div class="field-bulk-actions flex align-center justify-content-center gap-1">
            <ElTooltip
              content={batchActionState.value.maskLabel}
              placement="top"
              disabled={props.disabled}
              enterable={false}
              hideAfter={0}
            >
              <ElButton
                class="field-bulk-button"
                aria-label={batchActionState.value.maskLabel}
                disabled={batchActionState.value.disabled}
                text
                type="primary"
                onClick={batchRemove}
              >
                <i-lucide-eye-off class="field-bulk-icon" />
              </ElButton>
            </ElTooltip>
            <ElTooltip
              content={batchActionState.value.restoreLabel}
              placement="top"
              disabled={props.disabled}
              enterable={false}
              hideAfter={0}
            >
              <ElButton
                class="field-bulk-button"
                aria-label={batchActionState.value.restoreLabel}
                disabled={batchActionState.value.disabled}
                text
                type="primary"
                onClick={batchShow}
              >
                <i-lucide-rotate-ccw class="field-bulk-icon" />
              </ElButton>
            </ElTooltip>
          </div>
        )

        const updateOperation = () => {
          form.setValuesIn('fieldsOperation', {
            ...fieldsOperation,
          })
        }

        watch(
          () => props.disabled,
          (disabled) => {
            if (disabled) {
              clearCheckedSelection()
            }
          },
        )

        watch(
          () => dataflowStore.transformLoading,
          (v) => {
            if (!v) {
              loadData()
            }
          },
        )

        loadData()

        return () => {
          const label = (
            <div class="inline-flex align-center position-absolute w-100">
              <span class="mr-2">
                {i18n.t('packages_form_table_rename_rule_config')}
              </span>
              <ElButton
                disabled={props.disabled}
                onClick={doOperationRest}
                type="primary"
                text
                tag="a"
              >
                <div class="flex align-center px-1">
                  <VIcon class="mr-1">reset</VIcon>
                  {i18n.t('public_button_reset')}
                </div>
              </ElButton>
            </div>
          )

          return (
            <div
              class="processor-field-mapping flex flex-column"
              v-loading={dataflowStore.transformLoading}
            >
              <FormItem.BaseItem class="mb-4" label={label}>
                <div class="border border-form px-4 pb-2 rounded-xl">
                  <div class="flex gap-4">
                    <FormItem.BaseItem
                      label={i18n.t(
                        'packages_form_field_processor_filed_name_daxiaoxie',
                      )}
                      class="flex-1"
                    >
                      <ElSelect
                        modelValue={fieldsOperation.capitalized}
                        disabled={props.disabled}
                        onChange={(val) => {
                          fieldsOperation.capitalized = val
                        }}
                        class="w-100"
                      >
                        <ElOption
                          value=""
                          label={i18n.t(
                            'packages_form_field_processor_index_bubian',
                          )}
                        />
                        <ElOption
                          value="toUpperCase"
                          label={i18n.t(
                            'packages_form_field_processor_index_daxie',
                          )}
                        />
                        <ElOption
                          value="toLowerCase"
                          label={i18n.t(
                            'packages_form_field_processor_index_xiaoxie',
                          )}
                        />
                        <ElOption
                          value="toCamelCase"
                          label={i18n.t(
                            'packages_form_field_processor_index_snake_to_camel',
                          )}
                        />
                        <ElOption
                          value="toSnakeCase"
                          label={i18n.t(
                            'packages_form_field_processor_index_camel_to_snake',
                          )}
                        />
                      </ElSelect>
                    </FormItem.BaseItem>
                    <FormItem.BaseItem
                      label={i18n.t(
                        'packages_form_field_processor_index_qianzhui',
                      )}
                      class="flex-1"
                    >
                      <ElInput
                        modelValue={fieldsOperation.prefix}
                        disabled={props.disabled}
                        clearable
                        onInput={(val) => {
                          fieldsOperation.prefix = val
                        }}
                      />
                    </FormItem.BaseItem>
                    <FormItem.BaseItem
                      label={i18n.t(
                        'packages_form_field_processor_index_houzhui',
                      )}
                      class="flex-1"
                    >
                      <ElInput
                        modelValue={fieldsOperation.suffix}
                        disabled={props.disabled}
                        clearable
                        onInput={(val) => {
                          fieldsOperation.suffix = val
                        }}
                      />
                    </FormItem.BaseItem>
                  </div>
                </div>
              </FormItem.BaseItem>

              <div class="task-form-body rounded-xl">
                <div class="task-form-left pt-0 flex flex-column">
                  <div class="flex p-2">
                    <ElInput
                      placeholder={i18n.t(
                        'packages_form_field_mapping_list_qingshurubiaoming',
                      )}
                      clearable
                      modelValue={config.searchTable}
                      onInput={(val) => {
                        config.searchTable = val
                        doSearchTables()
                      }}
                    >
                      {{
                        prefix: () => (
                          <ElIcon>
                            <ILucideSearch />
                          </ElIcon>
                        ),
                      }}
                    </ElInput>
                  </div>
                  <div class="bg-main flex justify-content-between line-height processor-ml-10 table-checkbox-wrap dark:bg-overlay">
                    <span>
                      <span class="table-name ml-2">
                        {i18n.t('packages_form_field_mapping_list_biaoming')}
                      </span>
                    </span>
                  </div>
                  <div
                    class="task-form-left__ul flex flex-column"
                    v-loading={config.loadingNav}
                  >
                    {list.value.length > 0 ? (
                      <ul>
                        {list.value.map((item, index) => (
                          <li
                            key={index}
                            class={[config.position === index ? 'active' : '']}
                            onClick={() => updateView(index)}
                          >
                            <div class="task-form-text-box">
                              <OverflowTooltip
                                class="w-100 text-truncate target"
                                text={item.sinkObjectName}
                                placement="right"
                                open-delay={400}
                              />
                              <div
                                class="select"
                                onClick={() => updateView(index)}
                              >
                                <span>
                                  <span class="mr-1">
                                    {i18n.t(
                                      'packages_form_dag_dialog_field_mapping_selected',
                                    )}
                                  </span>
                                  <span>
                                    {item.sourceFieldCount -
                                      item.userDeletedNum}
                                    <span class="mx-0.5">/</span>
                                    {item.sourceFieldCount}
                                  </span>
                                </span>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div class="task-form-left__ul flex flex-column align-items-center">
                        <VEmpty></VEmpty>
                      </div>
                    )}
                  </div>
                  <ElPagination
                    small
                    class="flex mt-3 px-3"
                    layout="total, prev, slot, next"
                    onCurrentChange={(page) => {
                      config.page.current = page
                      loadData()
                    }}
                    current-page={config.page.current}
                    total={config.page.total}
                    pager-count={5}
                  >
                    <div class="text-center">
                      <span class="page__current" style="min-width: 22px">
                        {config.page.current}
                      </span>
                      <span class="icon-color" style="min-width: 22px">
                        /
                      </span>
                      <span class="icon-color" style="min-width: 22px">
                        {config.page.count}
                      </span>
                    </div>
                  </ElPagination>
                </div>
                <div class="main pt-0">
                  <div class="field-toolbar flex flex-column gap-2 py-2">
                    <div class="flex field-search-input-wrap">
                      <ElInput
                        placeholder={i18n.t(
                          'packages_form_field_mapping_list_qingshuruziduan',
                        )}
                        clearable
                        modelValue={config.searchField}
                        onInput={(val) => {
                          config.searchField = val
                        }}
                      >
                        {{
                          prefix: () => (
                            <ElIcon>
                              <ILucideSearch />
                            </ElIcon>
                          ),
                        }}
                      </ElInput>
                    </div>
                    <ElSegmented
                      block
                      class="field-view-segmented"
                      modelValue={
                        effectiveViewMode.value === FIELD_VIEW_MODES.CHECKED
                          ? ''
                          : effectiveViewMode.value
                      }
                      options={viewOptions.value}
                      onChange={(val) => {
                        if (val) viewMode.value = val as FieldViewMode
                      }}
                    />
                  </div>
                  <VirtualList
                    ref={tableRef}
                    data={filterFieldList.value}
                    columns={columns.value}
                    item-key="sourceFieldName"
                    disabled={!!props.disabled}
                    row-class-name={tableRowClassName}
                    onSelectionChange={doSelectionField}
                    class={[
                      'field-processor-list bg-light dark:bg-white/5 rounded-xl flex-fill h-0',
                      {
                        'is-disabled': props.disabled,
                        'has-selection-bar': showSelectionBar.value,
                      },
                    ]}
                  >
                    {{
                      sourceFieldName: renderSourceNode,
                      targetFieldName: renderNode,
                      operation: renderOpNode,
                      operationHeader: renderOperationHeader,
                      empty: renderEmptyState,
                    }}
                  </VirtualList>
                  <Transition name="field-action-bar">
                    {showSelectionBar.value && (
                      <div class="field-selection-bar" role="toolbar">
                        <div class="field-selection-bar__pill">
                          <div class="field-selection-bar__prefix">
                            <span class="field-selection-bar__count">
                              {i18n.t(
                                'packages_dag_field_processor_checked_summary',
                                {
                                  count: selectionBarSnapshot.totalChecked,
                                },
                              )}
                            </span>
                            {selectionBarSnapshot.hiddenChecked > 0 && (
                              <span class="field-selection-bar__hidden">
                                {i18n.t(
                                  'packages_dag_field_processor_checked_hidden_tip',
                                  {
                                    count: selectionBarSnapshot.hiddenChecked,
                                  },
                                )}
                              </span>
                            )}
                          </div>
                          <span class="field-selection-bar__divider" />
                          <div class="field-selection-bar__content">
                            <ElButton
                              size="small"
                              text
                              type="primary"
                              class={[
                                'field-selection-bar__btn',
                                {
                                  'is-active':
                                    selectionBarSnapshot.isCheckedView,
                                },
                              ]}
                              onClick={toggleCheckedOnlyView}
                            >
                              {i18n.t(
                                selectionBarSnapshot.isCheckedView
                                  ? 'packages_dag_field_processor_exit_checked'
                                  : 'packages_dag_field_processor_view_checked',
                              )}
                            </ElButton>
                          </div>
                          <span class="field-selection-bar__divider" />
                          <div class="field-selection-bar__suffix">
                            <ElTooltip
                              content={i18n.t(
                                'packages_form_table_rename_index_qingkong',
                              )}
                              placement="top"
                              enterable={false}
                              hideAfter={0}
                            >
                              <ElButton
                                size="small"
                                text
                                circle
                                icon={IconLucideX}
                                aria-label={i18n.t(
                                  'packages_form_table_rename_index_qingkong',
                                )}
                                class="field-selection-bar__clear"
                                onClick={clearCheckedSelection}
                              />
                            </ElTooltip>
                          </div>
                        </div>
                      </div>
                    )}
                  </Transition>
                </div>
              </div>
            </div>
          )
        }
      },
    }),
  ),

  mapReadPretty(FieldRenameProcessorPreview),
)
