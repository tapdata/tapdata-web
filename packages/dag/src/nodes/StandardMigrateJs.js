import i18n from '@tap/i18n'
import { NodeType } from './extends/NodeType'

export class StandardJs extends NodeType {
  constructor() {
    super()
  }

  type = 'standard_migrate_js_processor'

  maxInputs = 1 // 最大输入个数

  group = 'processor'

  formSchema = {
    type: 'object',
    properties: {
      $inputs: {
        type: 'array',
        'x-display': 'hidden',
      },
      tabs: {
        type: 'void',
        'x-component': 'FormTab',
        'x-component-props': {
          class: 'config-tabs',
          formTab: '{{formTab}}',
        },
        properties: {
          tab1: {
            type: 'void',
            'x-component': 'FormTab.TabPane',
            'x-component-props': {
              label: i18n.t('public_basic_settings'),
            },
            properties: {
              nameWrap: {
                type: 'void',
                title: i18n.t('public_node_name'),
                'x-decorator': 'FormItem',
                'x-decorator-props': {
                  asterisk: true,
                  feedbackLayout: 'none',
                },
                'x-component': 'FormFlex',
                'x-component-props': {
                  gap: 8,
                  align: 'start',
                },
                properties: {
                  name: {
                    type: 'string',
                    required: true,
                    'x-decorator': 'FormItem',
                    'x-decorator-props': {
                      style: {
                        flex: 1,
                      },
                    },
                    'x-component': 'Input',
                    'x-component-props': {
                      onChange: `{{() => { $values.attrs.hasNameEdited = true }}}`,
                    },
                  },

                  clipboardButton: {
                    type: 'void',
                    'x-component': 'ClipboardButton',
                    'x-component-props': {
                      tooltip: i18n.t('packages_dag_copy_node_id'),
                      finishTooltip: i18n.t('packages_dag_nodes_table_yifuzhi'),
                      content: '{{$values.id}}',
                    },
                  },
                },
              },
              script: {
                title: i18n.t('packages_dag_nodes_javascript_jiaoben'),
                type: 'string',
                required: true,
                default:
                  'function process(record){\n\n\t// Enter your code here\n\treturn record;\n}',
                'x-component': 'JsProcessor',
                'x-component-props': {
                  isStandard: true,
                  height: 500,
                  options: { showPrintMargin: false, wrap: false },
                  includeBeforeAndAfter: true,
                  before: 'function process(record){\n',
                  beforeRegexp: String.raw`^[^]*function\s+process\s*\(record\)\s*\{\n?`,
                  afterRegexp: String.raw`\n?}[^}]*$`,
                  after: '\n}',
                  param: 'schemaApplyResultList',
                  handleAddCompleter: '{{addDeclaredCompleterForSync}}',
                },
              },

              newFieldOrder: {
                type: 'array',
                'x-decorator': 'FormItem',
                'x-decorator-props': {
                  feedbackLayout: 'terse',
                },
                'x-component': 'JsNewFieldOrder',
                'x-validator': {
                  validator: '{{validateJsNewFieldOrder}}',
                },
              },
            },
          },
          tab2: {
            type: 'void',
            'x-component': 'FormTab.TabPane',
            'x-component-props': {
              label: i18n.t('packages_dag_data_schema'),
            },
            properties: {
              schemaPanel: {
                type: 'void',
                'x-component': 'SchemaPanel',
                'x-component-props': {
                  class: 'mx-n4',
                  formTab: '{{formTab}}',
                },
              },
            },
          },
        },
      },
    },
  }
}
