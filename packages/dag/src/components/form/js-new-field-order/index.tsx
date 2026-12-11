import {
  ArrowDown,
  ArrowUp,
  Delete,
  MagicStick,
  Plus,
  QuestionFilled,
  WarningFilled,
} from '@element-plus/icons-vue'
import {
  getNodeSchema,
  getNodeSchemaPage,
} from '@tap/api/src/core/metadata-instances'
import { useForm } from '@tap/form'
import { useI18n } from '@tap/i18n'
import { computed, defineComponent, ref, watch } from 'vue'
import {
  addFieldNames,
  computeCommonInputFieldNames,
  extractFieldNamesFromScript,
  filterExtractedNewFields,
  hasRecordPrefix,
  moveField,
  normalizeFieldOrderList,
  removeFieldAt,
  stripRecordPrefix,
  stripRecordPrefixInList,
  updateFieldName,
  validateNewFieldOrderList,
} from './helper.mjs'
import './style.scss'

const DragGripIcon = () => (
  <svg
    viewBox="0 0 16 16"
    width="14"
    height="14"
    fill="currentColor"
    aria-hidden="true"
  >
    <circle cx="5.5" cy="3.5" r="1.2" />
    <circle cx="10.5" cy="3.5" r="1.2" />
    <circle cx="5.5" cy="8" r="1.2" />
    <circle cx="10.5" cy="8" r="1.2" />
    <circle cx="5.5" cy="12.5" r="1.2" />
    <circle cx="10.5" cy="12.5" r="1.2" />
  </svg>
)

export const JsNewFieldOrder = defineComponent({
  name: 'JsNewFieldOrder',
  props: {
    value: {
      type: Array,
      default: () => [],
    },
    disabled: {
      type: Boolean,
      default: false,
    },
  },
  emits: ['change'],
  setup(props, { emit }) {
    const { t } = useI18n()
    const formRef = useForm()

    const items = computed(() => normalizeFieldOrderList(props.value))
    const activeNames = ref<string[]>(items.value.length ? ['order'] : [])
    const draftName = ref('')
    const inputError = ref('')
    const extractInfo = ref('')
    const extracting = ref(false)
    const editDrafts = ref<Record<number, string>>({})
    const dragIndex = ref<number | null>(null)
    const dragOverIndex = ref<number | null>(null)
    const dragPosition = ref<'top' | 'bottom' | null>(null)

    watch(
      () => items.value,
      (next) => {
        if (next.length && !activeNames.value.includes('order')) {
          activeNames.value = ['order']
        }
        editDrafts.value = {}
      },
      { deep: true },
    )

    const validation = computed(() => validateNewFieldOrderList(items.value))
    const duplicateSet = computed(() => new Set(validation.value.duplicates))
    const hasPrefixWarning = computed(
      () =>
        hasRecordPrefix(draftName.value) ||
        items.value.some((item) => hasRecordPrefix(item)),
    )

    const emitList = (next: string[]) => {
      emit('change', next)
    }

    const loadUpstreamExistingFieldNames = async (): Promise<string[]> => {
      const values = formRef?.value?.values
      const inputs: string[] = Array.isArray(values?.$inputs)
        ? values.$inputs.filter(
            (id: unknown): id is string =>
              typeof id === 'string' && Boolean(id),
          )
        : []
      if (inputs.length === 0) {
        return []
      }
      const isMigrate =
        typeof values?.type === 'string' && values.type.includes('migrate')

      try {
        const tables: unknown[] = []
        for (const inputNodeId of inputs) {
          if (isMigrate) {
            const result = await getNodeSchemaPage({
              nodeId: inputNodeId,
              fields: ['fields'],
              page: 1,
              pageSize: 100,
            })
            if (Array.isArray(result?.items)) {
              tables.push(...result.items)
            }
          } else {
            const data = await getNodeSchema(inputNodeId, ['fields'])
            if (Array.isArray(data)) {
              tables.push(...data)
            }
          }
        }
        return computeCommonInputFieldNames(tables)
      } catch {
        return []
      }
    }

    const handleAdd = () => {
      if (props.disabled) return
      extractInfo.value = ''
      const res = addFieldNames(items.value, draftName.value)
      if (!res.ok) {
        inputError.value =
          res.reason === 'duplicate'
            ? t('packages_dag_js_new_field_order_duplicate', {
                field: res.fieldName,
              })
            : t('packages_dag_js_new_field_order_empty_error')
        return
      }
      inputError.value = ''
      draftName.value = ''
      emitList(res.list)
    }

    const handleExtractFromScript = async (event: MouseEvent) => {
      event.stopPropagation()
      if (props.disabled || extracting.value) return
      if (!activeNames.value.includes('order')) {
        activeNames.value = ['order']
      }
      inputError.value = ''
      extracting.value = true
      try {
        const values = formRef?.value?.values
        const rawExtracted = extractFieldNamesFromScript(
          values?.script,
          values?.declareScript,
        )
        if (rawExtracted.length === 0) {
          extractInfo.value = t('packages_dag_js_new_field_order_extract_empty')
          return
        }

        const existingFieldNames = await loadUpstreamExistingFieldNames()
        const { newFields, excludedExisting } = filterExtractedNewFields(
          rawExtracted,
          existingFieldNames,
        )

        if (newFields.length === 0) {
          extractInfo.value = t(
            'packages_dag_js_new_field_order_extract_only_existing',
            {
              fields: excludedExisting.join(', '),
            },
          )
          return
        }

        const res = addFieldNames(items.value, newFields.join('\n'))
        if (!res.ok || res.added.length === 0) {
          extractInfo.value =
            excludedExisting.length > 0
              ? t(
                  'packages_dag_js_new_field_order_extract_all_exist_with_excluded',
                  {
                    count: excludedExisting.length,
                    fields: excludedExisting.join(', '),
                  },
                )
              : t('packages_dag_js_new_field_order_extract_all_exist')
          return
        }

        extractInfo.value =
          excludedExisting.length > 0
            ? t('packages_dag_js_new_field_order_extract_added_with_excluded', {
                count: res.added.length,
                excludedCount: excludedExisting.length,
                fields: excludedExisting.join(', '),
              })
            : t('packages_dag_js_new_field_order_extract_added', {
                count: res.added.length,
              })
        emitList(res.list)
      } finally {
        extracting.value = false
      }
    }

    const handleClearAll = (event: MouseEvent) => {
      event.stopPropagation()
      if (props.disabled) return
      inputError.value = ''
      extractInfo.value = ''
      emitList([])
    }

    const handleStripRecordPrefix = () => {
      if (props.disabled) return
      if (hasRecordPrefix(draftName.value)) {
        draftName.value = stripRecordPrefix(draftName.value)
      }
      if (items.value.some((item) => hasRecordPrefix(item))) {
        emitList(stripRecordPrefixInList(items.value))
      }
    }

    const handleRemove = (index: number) => {
      if (props.disabled) return
      inputError.value = ''
      extractInfo.value = ''
      emitList(removeFieldAt(items.value, index))
    }

    const handleMove = (fromIndex: number, toIndex: number) => {
      if (props.disabled) return
      extractInfo.value = ''
      emitList(moveField(items.value, fromIndex, toIndex))
    }

    const handleEditInput = (index: number, val: string) => {
      editDrafts.value = {
        ...editDrafts.value,
        [index]: val,
      }
    }

    const commitEdit = (index: number) => {
      if (props.disabled) return
      if (!(index in editDrafts.value)) return
      const draft = editDrafts.value[index] ?? ''
      const nextDrafts = { ...editDrafts.value }
      delete nextDrafts[index]
      editDrafts.value = nextDrafts

      const trimmed = draft.trim()
      if (trimmed === items.value[index]) return
      emitList(updateFieldName(items.value, index, trimmed))
    }

    const onDragStart = (index: number, event: DragEvent) => {
      if (props.disabled) return
      dragIndex.value = index
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', String(index))
      }
    }

    const onDragOver = (index: number, event: DragEvent) => {
      if (props.disabled || dragIndex.value === null) return
      event.preventDefault()
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'move'
      }
      dragOverIndex.value = index
      dragPosition.value = index > dragIndex.value ? 'bottom' : 'top'
    }

    const onDrop = (index: number, event: DragEvent) => {
      if (props.disabled || dragIndex.value === null) return
      event.preventDefault()
      const from = dragIndex.value
      dragIndex.value = null
      dragOverIndex.value = null
      dragPosition.value = null
      if (from !== index) {
        handleMove(from, index)
      }
    }

    const onDragEnd = () => {
      dragIndex.value = null
      dragOverIndex.value = null
      dragPosition.value = null
    }

    return () => (
      <el-collapse
        v-model={activeNames.value}
        expand-icon-position="left"
        class="js-new-field-order-collapse my-4 mx-n4 formily-element-plus-form-collapse inset"
      >
        <el-collapse-item name="order">
          {{
            title: () => (
              <div class="js-new-field-order__header">
                <div class="js-new-field-order__title-group">
                  <span class="font-color-light fw-normal">
                    {t('packages_dag_js_new_field_order_title')}
                  </span>
                  <el-tooltip
                    content={t('packages_dag_js_new_field_order_tooltip')}
                    placement="top"
                    popper-style={{ maxWidth: '320px' }}
                  >
                    <el-icon
                      size={14}
                      class="js-new-field-order__info-icon"
                      onClick={(e: MouseEvent) => e.stopPropagation()}
                    >
                      <QuestionFilled />
                    </el-icon>
                  </el-tooltip>
                  {items.value.length > 0 && (
                    <span class="js-new-field-order__count">
                      {items.value.length}
                    </span>
                  )}
                </div>

                {!props.disabled && (
                  <div class="js-new-field-order__header-actions">
                    <el-button
                      link
                      size="small"
                      type="primary"
                      loading={extracting.value}
                      icon={MagicStick}
                      onClick={handleExtractFromScript}
                    >
                      {t('packages_dag_js_new_field_order_extract')}
                    </el-button>
                    {items.value.length > 0 && (
                      <el-button
                        link
                        size="small"
                        type="info"
                        onClick={handleClearAll}
                      >
                        {t('packages_dag_js_new_field_order_clear')}
                      </el-button>
                    )}
                  </div>
                )}
              </div>
            ),
            default: () => (
              <div class="js-new-field-order__body">
                {!props.disabled && (
                  <>
                    <div class="js-new-field-order__add">
                      <el-input
                        v-model={draftName.value}
                        size="small"
                        clearable
                        placeholder={t(
                          'packages_dag_js_new_field_order_placeholder',
                        )}
                        onInput={() => {
                          if (inputError.value) inputError.value = ''
                          if (extractInfo.value) extractInfo.value = ''
                        }}
                        onKeyup={(e: KeyboardEvent) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            handleAdd()
                          }
                        }}
                      />
                      <el-button
                        size="small"
                        type="primary"
                        plain
                        icon={Plus}
                        onClick={handleAdd}
                      >
                        {t('packages_dag_js_new_field_order_add')}
                      </el-button>
                    </div>

                    {inputError.value && (
                      <div class="js-new-field-order__hint-error">
                        {inputError.value}
                      </div>
                    )}

                    {extractInfo.value && !inputError.value && (
                      <div class="js-new-field-order__hint-info">
                        {extractInfo.value}
                      </div>
                    )}

                    {hasPrefixWarning.value && (
                      <div class="js-new-field-order__hint-warn">
                        <el-icon
                          size={13}
                          class="js-new-field-order__warn-icon"
                        >
                          <WarningFilled />
                        </el-icon>
                        <span class="js-new-field-order__warn-text">
                          {t('packages_dag_js_new_field_order_prefix_warning')}
                        </span>
                        <el-button
                          link
                          size="small"
                          type="primary"
                          onClick={handleStripRecordPrefix}
                        >
                          {t('packages_dag_js_new_field_order_strip_prefix')}
                        </el-button>
                      </div>
                    )}
                  </>
                )}

                {items.value.length === 0 ? (
                  <div class="js-new-field-order__empty">
                    {t('packages_dag_js_new_field_order_empty_tip')}
                  </div>
                ) : (
                  <div class="js-new-field-order__list">
                    {items.value.map((fieldName: string, index: number) => {
                      const trimmed = fieldName.trim()
                      const isInvalid =
                        !trimmed || duplicateSet.value.has(trimmed)
                      const isDragging = dragIndex.value === index
                      const isDragOver =
                        dragOverIndex.value === index &&
                        dragIndex.value !== index
                      const displayVal =
                        index in editDrafts.value
                          ? editDrafts.value[index]
                          : fieldName

                      return (
                        <div
                          key={`${index}-${fieldName}`}
                          class={[
                            'js-new-field-order__item',
                            {
                              'is-dragging': isDragging,
                              'is-drag-over-top':
                                isDragOver && dragPosition.value === 'top',
                              'is-drag-over-bottom':
                                isDragOver && dragPosition.value === 'bottom',
                              'is-duplicate': isInvalid,
                            },
                          ]}
                          draggable={!props.disabled}
                          onDragstart={(e: DragEvent) => onDragStart(index, e)}
                          onDragover={(e: DragEvent) => onDragOver(index, e)}
                          onDrop={(e: DragEvent) => onDrop(index, e)}
                          onDragend={onDragEnd}
                        >
                          {!props.disabled && (
                            <span
                              class="js-new-field-order__drag"
                              title={t('packages_dag_js_new_field_order_drag')}
                            >
                              <DragGripIcon />
                            </span>
                          )}
                          <span class="js-new-field-order__index">
                            {index + 1}
                          </span>
                          <div class="js-new-field-order__name">
                            {props.disabled ? (
                              <span class="js-new-field-order__readonly-text">
                                {fieldName}
                              </span>
                            ) : (
                              <input
                                type="text"
                                class="js-new-field-order__inline-input"
                                value={displayVal}
                                onInput={(e: Event) =>
                                  handleEditInput(
                                    index,
                                    (e.target as HTMLInputElement).value,
                                  )
                                }
                                onBlur={() => commitEdit(index)}
                                onKeyup={(e: KeyboardEvent) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    commitEdit(index)
                                    ;(e.target as HTMLInputElement).blur()
                                  }
                                }}
                              />
                            )}
                          </div>
                          {!props.disabled && (
                            <div class="js-new-field-order__actions">
                              <button
                                type="button"
                                class="js-new-field-order__icon-btn"
                                disabled={index === 0}
                                title={t(
                                  'packages_dag_js_new_field_order_move_up',
                                )}
                                onClick={() => handleMove(index, index - 1)}
                              >
                                <el-icon size={13}>
                                  <ArrowUp />
                                </el-icon>
                              </button>
                              <button
                                type="button"
                                class="js-new-field-order__icon-btn"
                                disabled={index === items.value.length - 1}
                                title={t(
                                  'packages_dag_js_new_field_order_move_down',
                                )}
                                onClick={() => handleMove(index, index + 1)}
                              >
                                <el-icon size={13}>
                                  <ArrowDown />
                                </el-icon>
                              </button>
                              <button
                                type="button"
                                class="js-new-field-order__icon-btn is-danger"
                                title={t(
                                  'packages_dag_js_new_field_order_remove',
                                )}
                                onClick={() => handleRemove(index)}
                              >
                                <el-icon size={13}>
                                  <Delete />
                                </el-icon>
                              </button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            ),
          }}
        </el-collapse-item>
      </el-collapse>
    )
  },
})

export default JsNewFieldOrder
