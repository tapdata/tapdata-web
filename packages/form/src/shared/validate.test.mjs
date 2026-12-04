import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)

function loadValidateModule() {
  const source = readFileSync(new URL('./validate.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    fileName: 'validate.ts',
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  })
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', outputText)(
    require,
    mod,
    mod.exports,
  )
  return mod.exports
}

const { getInitialValuesInBySchema } = loadValidateModule()

const mongoNodeSchema = {
  properties: {
    writeConcern: {
      type: 'string',
      default: 'w1',
    },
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
        fulfill: {
          state: {
            visible: '{{!$deps[0].length}}',
          },
        },
      },
    },
    decodeQueueSize: {
      type: 'integer',
      default: 32,
      'x-reactions': {
        dependencies: ['$inputs'],
        fulfill: {
          state: {
            visible: '{{!$deps[0].length}}',
          },
        },
      },
    },
  },
}

test('getInitialValuesInBySchema preserves reaction-computed values in void wrapper mode (LeftSidebar/LeftSider)', () => {
  const result = getInitialValuesInBySchema(
    {
      properties: {
        attrs: { type: 'object', default: { db_version: '6.0.15' } },
        $inputs: { type: 'array', default: [] },
        $outputs: { type: 'array', default: [] },
        wrap: { ...mongoNodeSchema, type: 'void' },
      },
    },
    {},
  )

  assert.equal(result.writeConcern, 'w1')
  assert.equal(result.decodeThreads, 8)
  assert.equal(result.decodeQueueSize, 32)
  assert.equal(result.preImage, true)
  assert.equal(result.enableFillingModifiedData, false)
})

test('getInitialValuesInBySchema merges reaction-computed values into nested nodeConfig (useCanvasOperation)', () => {
  const result = getInitialValuesInBySchema(
    {
      properties: {
        attrs: { type: 'object', default: { db_version: '7.0.2' } },
        $inputs: { type: 'array', default: [] },
        $outputs: { type: 'array', default: [] },
        nodeConfig: { type: 'object', ...mongoNodeSchema },
      },
    },
    {},
  )

  assert.equal(result.nodeConfig.writeConcern, 'w1')
  assert.equal(result.nodeConfig.decodeThreads, 8)
  assert.equal(result.nodeConfig.decodeQueueSize, 32)
  assert.equal(result.nodeConfig.preImage, true)
  assert.equal(result.nodeConfig.enableFillingModifiedData, false)
})

test('getInitialValuesInBySchema computes MongoDB <6 defaults without enabling preImage', () => {
  const result = getInitialValuesInBySchema(
    {
      properties: {
        attrs: { type: 'object', default: { db_version: '5.0.18' } },
        $inputs: { type: 'array', default: [] },
        $outputs: { type: 'array', default: [] },
        nodeConfig: { type: 'object', ...mongoNodeSchema },
      },
    },
    {},
    'nodeConfig',
  )

  assert.equal(result.writeConcern, 'w1')
  assert.equal(result.enableFillingModifiedData, true)
  assert.notEqual(result.preImage, true)
})

test('getInitialValuesInBySchema evaluates missing defaults with the existing field values', () => {
  const result = getInitialValuesInBySchema(
    {
      properties: {
        nodeConfig: {
          type: 'object',
          properties: {
            mode: { type: 'string', default: 'standard' },
            batchSize: {
              type: 'number',
              'x-reactions': {
                dependencies: ['.mode'],
                fulfill: {
                  state: { value: '{{$deps[0] === "custom" ? 500 : 100}}' },
                },
              },
            },
          },
        },
      },
    },
    {},
    'nodeConfig',
    { mode: 'custom' },
  )

  assert.equal(result.batchSize, 500)
})
