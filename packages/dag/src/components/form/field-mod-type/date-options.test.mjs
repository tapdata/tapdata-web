import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { after, test } from 'node:test'
import { JSDOM } from 'jsdom'
import ts from 'typescript'
import en from '../../../locale/lang/en.js'
import zhCN from '../../../locale/lang/zh-CN.js'
import zhTW from '../../../locale/lang/zh-TW.js'
import { dateOptions } from './date-options.mjs'

const dom = new JSDOM('<!doctype html><html><body></body></html>')
Object.assign(globalThis, {
  window: dom.window,
  document: dom.window.document,
  Element: dom.window.Element,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
  Event: dom.window.Event,
  FocusEvent: dom.window.FocusEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  MouseEvent: dom.window.MouseEvent,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (callback) => setTimeout(callback, 0),
  cancelAnimationFrame: (id) => clearTimeout(id),
  ResizeObserver: class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
})
after(() => dom.window.close())

const require = createRequire(import.meta.url)
const { createForm } = require('@formily/core')
const {
  createSchemaField,
  FormProvider,
  useField,
  useForm,
} = require('@formily/vue')
const { ElInput, ElOption, ElSelect, ElTree } = require('element-plus')
const lodash = require('lodash-es')
const { createApp, defineComponent, h, nextTick } = require('vue')

function loadTranspiledModule(relativePath, moduleMap, globals = {}) {
  const source = readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: relativePath,
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.React,
      jsxFactory: 'jsx',
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  })

  const exportsObj = {}
  const moduleObj = { exports: exportsObj }
  const globalNames = Object.keys(globals)
  const globalValues = Object.values(globals)

  new Function('require', 'exports', 'module', ...globalNames, outputText)(
    (id) => moduleMap[id] ?? require(id),
    exportsObj,
    moduleObj,
    ...globalValues,
  )
  return moduleObj.exports
}

const utilModule = loadTranspiledModule('../field-rename/util.ts', {
  'lodash-es': lodash,
})

const IconButton = defineComponent({
  name: 'IconButton',
  props: ['sm', 'disabled'],
  emits: ['click'],
  setup(props, { emit, slots }) {
    return () =>
      h(
        'button',
        {
          type: 'button',
          class: 'test-icon-button',
          disabled: Boolean(props.disabled),
          onClick: (event) => {
            if (!props.disabled) emit('click', event)
          },
        },
        slots.default ? slots.default() : [],
      )
  },
})

const VIcon = defineComponent({
  name: 'VIcon',
  setup(_, { slots }) {
    return () => h('span', { class: 'test-v-icon' }, slots.default?.() || [])
  },
})

const jsx = (tag, props, ...children) => {
  const normalizedProps =
    props && 'v-model' in props
      ? { ...props, modelValue: props['v-model'] }
      : props
  if (typeof tag === 'string') {
    return h(tag, normalizedProps, children)
  }
  if (
    children.length === 1 &&
    children[0] &&
    typeof children[0] === 'object' &&
    !('__v_isVNode' in children[0]) &&
    typeof children[0].default === 'function'
  ) {
    return h(tag, normalizedProps, children[0])
  }
  return h(
    tag,
    normalizedProps,
    children.length ? { default: () => children } : undefined,
  )
}

function loadFieldModType(locale) {
  const { FieldModType } = loadTranspiledModule(
    './index.tsx',
    {
      '@tap/form': { useField, useForm },
      '@tap/i18n': { t: (key) => locale[key] ?? key },
      '../../../hooks/useAfterTaskSaved': { useAfterTaskSaved: () => {} },
      '../field-rename/util': utilModule,
      './date-options.mjs': { dateOptions },
      '../field-rename/index.scss': {},
    },
    {
      console: { ...console, log: () => {} },
      jsx,
      ElIconSearch: 'span',
      ElInput,
      ElOption,
      ElSelect,
      ElTree,
      IconButton,
      VIcon,
    },
  )
  return FieldModType
}

async function flushUi() {
  await Promise.resolve()
  await nextTick()
  await nextTick()
}

async function mountFieldModType(
  t,
  { fields, operations = [], disabled = false, locale = zhCN },
) {
  const FieldModType = loadFieldModType(locale)
  const { SchemaField } = createSchemaField({
    components: { FieldModType },
  })
  const form = createForm({
    values: {
      id: 'node-1',
      $inputs: ['source-1'],
      operations: JSON.parse(JSON.stringify(operations)),
    },
    disabled,
  })
  const container = document.createElement('div')
  document.body.append(container)

  const app = createApp({
    render: () =>
      h(
        FormProvider,
        { form },
        {
          default: () =>
            h(SchemaField, {
              schema: {
                type: 'object',
                properties: {
                  operations: {
                    type: 'array',
                    'x-component': 'FieldModType',
                    'x-component-props': {
                      disabled,
                      getFields: () =>
                        Promise.resolve(JSON.parse(JSON.stringify(fields))),
                    },
                  },
                },
              },
            }),
        },
      ),
  })

  app.mount(container)
  t.after(() => {
    app.unmount()
    container.remove()
    for (const popper of document.body.querySelectorAll(
      '.el-popper, .el-select__popper',
    )) {
      popper.remove()
    }
  })

  await flushUi()

  function getRow(fieldName) {
    const rows = [...container.querySelectorAll('.tree-node')]
    const row = rows.find(
      (el) => el.children[0]?.textContent?.trim() === fieldName,
    )
    assert.ok(row, `expected row for field ${fieldName}`)
    return row
  }

  function getDisplayedTargetType(fieldName) {
    const row = getRow(fieldName)
    const placeholder = row.querySelector('.el-select__placeholder')
    assert.ok(placeholder, `expected select display for field ${fieldName}`)
    return placeholder.textContent.trim()
  }

  function getResetButton(fieldName) {
    const row = getRow(fieldName)
    const button = row.querySelector('button.test-icon-button')
    assert.ok(button, `expected reset button for field ${fieldName}`)
    return button
  }

  async function selectOption(fieldName, label) {
    const row = getRow(fieldName)
    const wrapper = row.querySelector('.el-select__wrapper')
    assert.ok(wrapper, `expected select wrapper for field ${fieldName}`)
    wrapper.click()
    await flushUi()

    const listboxId = row
      .querySelector('[role="combobox"]')
      ?.getAttribute('aria-controls')
    const listbox = listboxId ? document.querySelector(`#${listboxId}`) : null
    assert.ok(listbox, `expected listbox for field ${fieldName}`)
    const options = [...listbox.querySelectorAll('.el-select-dropdown__item')]
    const target = options.find((el) => el.textContent.trim() === label)
    assert.ok(target, `expected option ${label} for field ${fieldName}`)
    target.click()
    await flushUi()
  }

  return {
    form,
    getDisplayedTargetType,
    getResetButton,
    selectOption,
  }
}

function makeField(fieldName, dataType) {
  return {
    id: `field-${fieldName}`,
    field_name: fieldName,
    original_field_name: fieldName,
    previousFieldName: fieldName,
    data_type: dataType,
    previousDataType: dataType,
    table_name: 'test_table',
    is_deleted: false,
  }
}

test('date and time options retain the persisted Date key for DateTime', () => {
  for (const locale of [en, zhCN, zhTW]) {
    assert.deepEqual(
      dateOptions((key) => locale[key]),
      [
        { label: 'DateTime', value: 'Date' },
        { label: 'Date', value: 'DateOnly' },
        { label: 'Time', value: 'TimeOnly' },
      ],
    )
  }
})

test('FieldModType reopens legacy Date as DateTime and persists DateOnly/TimeOnly', async (t) => {
  const fields = [
    makeField('legacy_ts', 'String'),
    makeField('order_date', 'String'),
    makeField('create_time', 'String'),
  ]
  const legacyOp = {
    id: 'field-legacy_ts',
    op: 'CONVERT',
    field: 'legacy_ts',
    operand: 'Date',
    originalDataType: 'String',
  }

  const mounted = await mountFieldModType(t, {
    fields,
    operations: [legacyOp],
  })

  assert.equal(mounted.getDisplayedTargetType('legacy_ts'), 'DateTime')
  assert.equal(mounted.getResetButton('legacy_ts').disabled, false)
  assert.equal(mounted.getDisplayedTargetType('order_date'), 'String')
  assert.equal(mounted.getDisplayedTargetType('create_time'), 'String')

  await mounted.selectOption('order_date', 'Date')
  await mounted.selectOption('create_time', 'Time')

  assert.equal(mounted.getDisplayedTargetType('order_date'), 'Date')
  assert.equal(mounted.getDisplayedTargetType('create_time'), 'Time')
  assert.deepEqual(
    mounted.form.values.operations.map(({ field, op, operand }) => ({
      field,
      op,
      operand,
    })),
    [
      { field: 'legacy_ts', op: 'CONVERT', operand: 'Date' },
      { field: 'order_date', op: 'CONVERT', operand: 'DateOnly' },
      { field: 'create_time', op: 'CONVERT', operand: 'TimeOnly' },
    ],
  )

  const reopened = await mountFieldModType(t, {
    fields,
    operations: mounted.form.values.operations,
    disabled: true,
    locale: en,
  })
  assert.equal(reopened.getDisplayedTargetType('legacy_ts'), 'DateTime')
  assert.equal(reopened.getDisplayedTargetType('order_date'), 'Date')
  assert.equal(reopened.getDisplayedTargetType('create_time'), 'Time')
  assert.equal(reopened.getResetButton('legacy_ts').disabled, true)
})

test('FieldModType keeps unconverted native Date fields as Date and lets users convert and reset them', async (t) => {
  const fields = [makeField('birth_date', 'Date')]
  const mounted = await mountFieldModType(t, { fields })

  assert.equal(mounted.getDisplayedTargetType('birth_date'), 'Date')
  assert.equal(mounted.getResetButton('birth_date').disabled, true)
  assert.deepEqual(mounted.form.values.operations, [])

  await mounted.selectOption('birth_date', 'DateTime')

  assert.equal(mounted.getDisplayedTargetType('birth_date'), 'DateTime')
  assert.equal(mounted.getResetButton('birth_date').disabled, false)
  assert.deepEqual(
    mounted.form.values.operations.map(
      ({ field, op, operand, originalDataType }) => ({
        field,
        op,
        operand,
        originalDataType,
      }),
    ),
    [
      {
        field: 'birth_date',
        op: 'CONVERT',
        operand: 'Date',
        originalDataType: 'Date',
      },
    ],
  )

  mounted.getResetButton('birth_date').click()
  await flushUi()

  assert.deepEqual(mounted.form.values.operations, [])
  assert.equal(mounted.getDisplayedTargetType('birth_date'), 'Date')
  assert.equal(mounted.getResetButton('birth_date').disabled, true)
})
