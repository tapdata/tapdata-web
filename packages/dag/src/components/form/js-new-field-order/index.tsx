import { ArrowDown, ArrowUp, Delete, Plus, Rank } from '@element-plus/icons-vue'
import { useI18n } from '@tap/i18n'
import { computed, defineComponent, ref, watch } from 'vue'
import {
  addFieldName,
  moveField,
  normalizeFieldOrderList,
  removeFieldAt,
  updateFieldName,
  validateNewFieldOrderList,
} from './helper.mjs'
import './style.scss'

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

    const items = computed(() => normalizeFieldOrderList(props.value))
    const activeNames = ref<string[]>(items.value.length ? ['order'] : [])
    const draftName = ref('')
    const inputError = ref('')
    const editDrafts = ref<Record<number, string>>({})
    const dragIndex = ref<number | null>(null)
    const dragOverIndex = ref<number | null>(null)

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

    const emitList = (next: string[]) => {
      emit('change', next)
    }

    const handleAdd = () => {
      if (props.disabled) return
      const res = addFieldName(items.value, draftName.value)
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

    const handleRemove = (index: number) => {
      if (props.disabled) return
      inputError.value = ''
      emitList(removeFieldAt(items.value, index))
    }

    const handleMove = (fromIndex: number, toIndex: number) => {
      if (props.disabled) return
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
    }

    const onDrop = (index: number, event: DragEvent) => {
      if (props.disabled || dragIndex.value === null) return
      event.preventDefault()
      const from = dragIndex.value
      dragIndex.value = null
      dragOverIndex.value = null
      if (from !== index) {
        handleMove(from, index)
      }
    }

    const onDragEnd = () => {
      dragIndex.value = null
      dragOverIndex.value = null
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
                <span class="font-color-light fw-normal">
                  {t('packages_dag_js_new_field_order_title')}
                </span>
                <el-tooltip
                  content={t('packages_dag_js_new_field_order_tooltip')}
                  placement="top"
                >
                  <i class="font-color-sslight header-icon el-icon-info" />
                </el-tooltip>
                {items.value.length > 0 && (
                  <el-tag size="small" type="info" class="ml-1">
                    {items.value.length}
                  </el-tag>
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
                              'is-drag-over':
                                dragOverIndex.value === index &&
                                dragIndex.value !== index,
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
                              <el-icon size={14}>
                                <Rank />
                              </el-icon>
                            </span>
                          )}
                          <span class="js-new-field-order__index">
                            {index + 1}
                          </span>
                          <div class="js-new-field-order__name">
                            {props.disabled ? (
                              <span>{fieldName}</span>
                            ) : (
                              <el-input
                                size="small"
                                modelValue={displayVal}
                                onUpdate:modelValue={(val: string) =>
                                  handleEditInput(index, val)
                                }
                                onBlur={() => commitEdit(index)}
                                onKeyup={(e: KeyboardEvent) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    commitEdit(index)
                                  }
                                }}
                              />
                            )}
                          </div>
                          {!props.disabled && (
                            <div class="js-new-field-order__actions">
                              <el-button
                                text
                                size="small"
                                icon={ArrowUp}
                                disabled={index === 0}
                                title={t(
                                  'packages_dag_js_new_field_order_move_up',
                                )}
                                onClick={() => handleMove(index, index - 1)}
                              />
                              <el-button
                                text
                                size="small"
                                icon={ArrowDown}
                                disabled={index === items.value.length - 1}
                                title={t(
                                  'packages_dag_js_new_field_order_move_down',
                                )}
                                onClick={() => handleMove(index, index + 1)}
                              />
                              <el-button
                                text
                                size="small"
                                type="danger"
                                icon={Delete}
                                title={t(
                                  'packages_dag_js_new_field_order_remove',
                                )}
                                onClick={() => handleRemove(index)}
                              />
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
