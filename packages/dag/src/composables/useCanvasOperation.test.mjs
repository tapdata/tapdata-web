import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)

function transpileCjs(url, fileName) {
  const source = readFileSync(url, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName,
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  })
  return outputText
}

function loadValidateModule() {
  const validateUrl = new URL(
    '../../../form/src/shared/validate.ts',
    import.meta.url,
  )
  const formRequire = createRequire(validateUrl)
  const code = transpileCjs(validateUrl, 'validate.ts')
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    formRequire,
    mod,
    mod.exports,
  )
  return mod.exports
}

function loadCanvasOperationModule(validateMod) {
  const code = transpileCjs(
    new URL('./useCanvasOperation.ts', import.meta.url),
    'useCanvasOperation.ts',
  ).replaceAll('import.meta.env', '({})')
  const noop = () => {}
  const stubs = {
    '@tap/api/src/core/external-storage': {},
    '@tap/api/src/core/proxy': {},
    '@tap/api/src/core/shared-cache': {},
    '@tap/api/src/core/task': {},
    '@tap/business/src/components/error-message': { showErrorMessage: noop },
    '@tap/business/src/shared/task': {},
    '@tap/business/src/views/connections/util': {},
    '@tap/component/src/modal': { Modal: {} },
    '@tap/form/src/shared/reactive': { computed: (fn) => ({ value: fn() }) },
    '@tap/form/src/shared/validate': validateMod,
    '@tap/i18n': { useI18n: () => ({ t: (k) => k }) },
    '@tap/shared': {
      setPageTitle: noop,
      uuid: (() => {
        let i = 1
        return () => `pasted-node-${i++}`
      })(),
    },
    '@vue-flow/core': {
      useVueFlow: () => ({
        findNode: () => null,
        getOutgoers: () => [],
        viewport: { value: { x: 0, y: 0, zoom: 1 } },
      }),
    },
    'lodash-es': {
      cloneDeep: (v) => structuredClone(v),
      isEmpty: (v) => !v || Object.keys(v).length === 0,
    },
    vue: {
      computed: (fn) => ({
        get value() {
          return fn()
        },
      }),
      getCurrentInstance: () => ({ proxy: { $ws: { on: noop, off: noop } } }),
      h: noop,
      inject: () => noop,
      nextTick: async () => {},
      onBeforeUnmount: noop,
      reactive: (v) => v,
      ref: (v) => ({ value: v }),
      shallowRef: (v) => ({ value: v }),
      watch: noop,
    },
    'vue-router': {
      useRoute: () => ({ params: {}, query: {} }),
      useRouter: () => ({ push: noop, replace: noop }),
    },
    vuex: {
      useStore: () => ({ getters: {}, commit: noop, state: {} }),
    },
    '../constants': { normalizeAlarmSettings: (v) => v },
    '../stores/dataflow.store': {
      useDataflowStore: () => globalThis.__testDataflowStore,
    },
    '../stores/history': {
      AddConnectionCommand: class {},
      AddNodeCommand: class {},
      MoveNodeCommand: class {},
      RemoveConnectionCommand: class {},
      RemoveNodeCommand: class {},
    },
    '../stores/history.store': {
      useHistoryStore: () => ({
        pushCommandToUndo: noop,
        startRecordingUndo: noop,
        stopRecordingUndo: noop,
      }),
    },
    '../util': {
      getSchema: noop,
      getTableRenameByConfig: noop,
      ifTableNameConfigEmpty: () => false,
    },
    './useFormScope': { useFormScope: () => ({}) },
  }

  const mod = { exports: {} }
  new Function('require', 'module', 'exports', code)(
    (id) => (id in stubs ? stubs[id] : require(id)),
    mod,
    mod.exports,
  )
  return mod.exports
}

const mongoPdkProperties = {
  properties: {
    writeConcern: { type: 'string', default: 'w1' },
    enableFillingModifiedData: {
      type: 'boolean',
      'x-reactions': [
        {
          dependencies: ['$inputs'],
          fulfill: {
            state: {
              visible: '{{!$deps[0].length}}',
              value:
                '{{$values.attrs.db_version !== undefined && parseInt($values.attrs.db_version.match(/\\d+/)[0]) >= 6 ? false : true}}',
            },
          },
        },
        {
          dependencies: ['.preImage'],
          fulfill: {
            state: {
              value: '{{$deps[0] === true ? false : $self.value}}',
            },
          },
        },
      ],
    },
    preImage: {
      type: 'boolean',
      'x-reactions': [
        {
          dependencies: ['$inputs'],
          fulfill: {
            state: {
              visible:
                '{{$values.attrs.db_version !== undefined && parseInt($values.attrs.db_version.match(/\\d+/)[0]) >= 6 && !$deps[0].length}}',
              value:
                '{{$self.visible && $self.value === undefined ? true : $self.value}}',
            },
          },
        },
        {
          dependencies: ['.enableFillingModifiedData'],
          fulfill: {
            state: {
              value: '{{$deps[0] === true ? false : $self.value}}',
            },
          },
        },
      ],
    },
    decodeThreads: {
      type: 'integer',
      default: 8,
      'x-reactions': {
        dependencies: ['$inputs'],
        fulfill: { state: { visible: '{{!$deps[0].length}}' } },
      },
    },
  },
}

test('onPasteNodes and onAddNode preserve custom nodeConfig and fill missing dynamic defaults', () => {
  const validateMod = loadValidateModule()
  const addedNodes = []
  globalThis.__testDataflowStore = {
    pdkPropertiesMap: { 'mongo-hash': mongoPdkProperties },
    dag: { nodes: [], edges: [] },
    lastClickPosition: [100, 100],
    addNode: (n) => {
      addedNodes.push(n)
      globalThis.__testDataflowStore.dag.nodes.push(n)
    },
    getNodeById: (id) =>
      globalThis.__testDataflowStore.dag.nodes.find((n) => n.id === id),
    getCapabilitiesMap: () => ({}),
  }

  const { useCanvasOperation, mergeDefaultNodeConfig } =
    loadCanvasOperationModule(validateMod)
  const { onCopyNodes, onPasteNodes, onAddNode, getDataflowDataToSave } =
    useCanvasOperation()

  // 1. Pasting a node with custom preImage=false & writeConcern=majority preserves both
  const sourceNode = {
    id: 'orig-1',
    type: 'table',
    attrs: { pdkHash: 'mongo-hash', db_version: '6.0.15', position: [0, 0] },
    nodeConfig: { preImage: false, writeConcern: 'majority' },
    $inputs: [],
    $outputs: ['downstream-1'],
  }
  const copied = onCopyNodes([sourceNode])
  const pastedIds = onPasteNodes(copied)
  assert.equal(pastedIds.length, 1)
  const pasted = addedNodes.at(-1)
  assert.equal(pasted.nodeConfig.preImage, false)
  assert.equal(pasted.nodeConfig.writeConcern, 'majority')
  assert.equal(pasted.nodeConfig.enableFillingModifiedData, false)
  assert.equal(pasted.nodeConfig.decodeThreads, 8)

  // 2. Adding a fresh node with empty nodeConfig receives MongoDB 6+ dynamic defaults
  const freshNode = {
    id: 'fresh-1',
    type: 'table',
    attrs: { pdkHash: 'mongo-hash', db_version: '6.0.15', position: [200, 0] },
    nodeConfig: {},
  }
  assert.equal(onAddNode(freshNode, { trackHistory: false }), true)
  assert.equal(freshNode.nodeConfig.preImage, true)
  assert.equal(freshNode.nodeConfig.enableFillingModifiedData, false)
  assert.equal(freshNode.nodeConfig.writeConcern, 'w1')
  assert.equal(freshNode.nodeConfig.decodeThreads, 8)

  // 3. Explicit undefined keys in existing nodeConfig fall back to defaults
  const merged = mergeDefaultNodeConfig(
    { preImage: undefined, writeConcern: 'majority' },
    { preImage: true, writeConcern: 'w1', decodeThreads: 8 },
  )
  assert.deepEqual(merged, {
    preImage: true,
    writeConcern: 'majority',
    decodeThreads: 8,
  })

  // 4. A legacy MongoDB source using filling must not acquire preimages on paste
  const [legacyId] = onPasteNodes(
    onCopyNodes([
      {
        ...sourceNode,
        nodeConfig: {
          enableFillingModifiedData: true,
          writeConcern: 'majority',
        },
      },
    ]),
  )
  const savedLegacyConfig = getDataflowDataToSave().dag.nodes.find(
    (node) => node.id === legacyId,
  ).nodeConfig
  assert.deepEqual(savedLegacyConfig, {
    enableFillingModifiedData: true,
    writeConcern: 'majority',
    decodeThreads: 8,
  })
})
