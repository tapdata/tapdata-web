import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createForm, LifeCycleTypes } from '@formily/core'
import { cloneDeep, isEqual } from 'lodash-es'
import ts from 'typescript'
import { computed, defineComponent, ref } from 'vue'

function compile(path) {
  return ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), 'utf8'),
    {
      fileName: 'index.tsx',
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.React,
        jsxFactory: 'h',
      },
    },
  ).outputText
}
const preview = compile('./index.tsx')
const loader = compile('../load-schema-tree/index.tsx')

async function setup(
  databaseType,
  { target = false, failure, loaded = false, tableName = 'orders' } = {},
) {
  const values = {
    id: 'source-1',
    type: 'table',
    $inputs: target ? ['previous'] : [],
    databaseType,
    connectionId: 'connection-1',
    tableName,
    nodeConfig: { modelName: 'orders', path: '/data' },
    attrs: { hasCreated: true },
  }
  const calls = []
  const errors = []
  const form = createForm({ initialValues: values })
  const store = {
    dataflow: { id: 'task-1' },
    selectedNode: values,
    nodeById: () => values,
    isSchemaFree: () => false,
    saveFileModel: (getTask, isCurrent) => {
      assert.equal(typeof getTask, 'function')
      assert.equal(isCurrent(), true)
      calls.push(['save'])
      if (failure === 'pending') return 'pending'
      return failure === 'save' ? 'failed' : 'ready'
    },
  }
  let initial = true
  const dependencies = {
    vue: { computed, defineComponent, ref, onUnmounted() {}, watch() {} },
    '@formily/core': { LifeCycleTypes },
    '@formily/reactive-vue': { observer: (component) => component },
    'vue-router': { useRoute: () => ({ query: {} }) },
    'lodash-es': {
      cloneDeep,
      isEqual,
      debounce: (fn) => Object.assign(fn, { cancel() {} }),
    },
    '@tap/form': {
      useForm: () => ({ value: form }),
      useField: () => ref({ displayName: 'VoidField' }),
      mapFieldsData: (schema) => schema,
    },
    '@tap/form/src/shared/reactive': { computed },
    '@tap/i18n': {
      default: { t: (key) => key },
      useI18n: () => ({ t: (key) => key }),
    },
    '@tap/component/src/icon-button': { IconButton: 'button' },
    '../../../stores/dataflow.store': { useDataflowStore: () => store },
    '../../../hooks/useAfterTaskSaved': { useSchemaEffect() {} },
    '../../../util': {
      errorFiledType() {},
      getCanUseDataTypes: () => [],
      getMatchedDataTypeLevel() {},
    },
    '@tap/api/src/core/task': {
      refreshTaskSchema: (...args) => calls.push(['generic', ...args]),
    },
    '../load-schema-tree/file-model': {
      discoverFileModel(id, node, config, isCurrent, model) {
        calls.push(['discover', id, node, config, isCurrent(), model])
        if (failure === 'discover') throw new Error('Discovery failed')
        return model || 'orders'
      },
    },
    '@tap/api/src/core/metadata-instances': {
      getNodeSchemaPage({ nodeId }) {
        if (!initial) calls.push(['read', nodeId])
        const label = initial ? 'old' : 'new'
        const fields =
          !initial && failure === 'empty' ? [] : [{ label, field_name: label }]
        const name = !initial && failure === 'wrong model' ? 'other' : 'orders'
        return { items: [{ name, original_name: name, fields }] }
      },
    },
  }

  dependencies['./file-model'] = dependencies['../load-schema-tree/file-model']

  // Capture the actual title button and visible tree from the TSX render.
  const ui = {}
  const bindings = {
    require: (id) => dependencies[id] || {},
    exports: {},
    IconLucideListTree: 'list',
    IconLucideTable2: 'table',
    ElDivider: 'divider',
    ElSegmented: 'segmented',
    ElTree: 'tree',
    ElMessage: { error: (message) => errors.push(message) },
    h(type, props) {
      if (type === 'button') ui.button = props
      if (type === 'tree') ui.tree = props
      if (type === 'el-button') ui.loadButton = props
    },
  }
  const mount = (code) =>
    new Function(...Object.keys(bindings), code)(...Object.values(bindings))
  mount(preview)
  const render = bindings.exports.SchemaPreview.setup({})
  await setImmediate()
  initial = false
  render()
  assert.equal(ui.tree.data[0].label, 'old')
  if (loaded) {
    mount(loader)
    bindings.exports.loadSchemaTree.setup({})()
    await ui.loadButton.onClick()
    await setImmediate()
  } else {
    await ui.button.onClick()
  }
  render()
  assert.equal(ui.button.loading, false)
  return {
    calls,
    errors,
    table: form.values.tableName,
    labels: ui.tree.data.map((field) => field.label),
  }
}

for (const databaseType of ['EXCEL', 'CSV']) {
  test(`${databaseType} source title refresh discovers and renders the file model`, async () => {
    const { calls, labels, errors } = await setup(databaseType)
    assert.deepEqual(calls, [
      [
        'discover',
        'connection-1',
        'source-1',
        { modelName: 'orders', path: '/data' },
        true,
        'orders',
      ],
      ['save'],
      ['read', 'source-1'],
    ])
    assert.deepEqual(labels, ['new'])
    assert.deepEqual(errors, [])
  })
}

test('database sources and Excel targets retain the generic refresh', async () => {
  for (const { calls } of [
    await setup('MYSQL'),
    await setup('EXCEL', { target: true }),
  ]) {
    assert.deepEqual(calls, [
      ['generic', 'task-1', { nodeIds: 'source-1', keys: 'orders' }],
    ])
  }
})

for (const failure of ['discover', 'save', 'empty', 'wrong model']) {
  test(`preserves visible fields when refresh fails (${failure})`, async () => {
    const { labels, errors, calls } = await setup('CSV', { failure })
    assert.deepEqual(labels, ['old'])
    assert.equal(errors.length, 1)
    assert.equal(
      calls.some(([entry]) => entry === 'save'),
      failure !== 'discover',
    )
    assert.equal(
      calls.some(([entry]) => entry === 'read'),
      failure === 'empty' || failure === 'wrong model',
    )
  })
}

test('a completed load button refreshes the visible preview even with the same table name', async () => {
  const { calls, labels } = await setup('EXCEL', { loaded: true })
  assert.deepEqual(
    calls.map(([name]) => name),
    ['discover', 'save', 'read'],
  )
  assert.deepEqual(labels, ['new'])
})

test('only a failed save rolls back the new table on initial load', async () => {
  for (const [failure, expected] of [
    ['save', 'tapdata'],
    ['pending', 'orders'],
  ]) {
    const { table, labels } = await setup('CSV', {
      loaded: true,
      tableName: 'tapdata',
      failure,
    })
    assert.equal(table, expected)
    assert.deepEqual(labels, ['old'])
  }
})
