import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const { outputText } = ts.transpileModule(
  readFileSync(new URL('./file-model.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
)

const config = { path: '/data/orders.csv', delimiter: ';' }
const model = { original_name: 'orders', fields: [{ field_name: 'id' }] }

function setup({ connection, items = [model], onRead } = {}) {
  const requests = []
  const queries = []
  const dependencies = {
    '@tap/api/src/core/connections': {
      getConnectionNoSchema(id) {
        assert.equal(id, 'conn')
        if (!requests.length) return { schemaVersion: 'v1' }
        return {
          loadFieldsStatus: 'finished',
          schemaVersion: 'v2',
          lastUpdate: 123,
          ...connection,
        }
      },
    },
    '@tap/api/src/core/proxy': {
      callProxy: (request) => requests.push(request),
    },
    '@tap/api/src/core/metadata-instances': {
      fetchMetadataInstances(query) {
        queries.push(query)
        onRead?.()
        return { items }
      },
    },
  }
  const api = {}
  new Function('require', 'exports', outputText)((id) => dependencies[id], api)
  return {
    requests,
    queries,
    discover: (name, current = () => true) =>
      api.discoverFileModel('conn', 'node', config, current, name),
  }
}

test('initial load discovers with node settings and accepts name-only metadata', async () => {
  const { discover, requests, queries } = setup({
    items: [{ original_name: 'first' }],
  })
  assert.equal(await discover(), 'first')
  assert.deepEqual(requests, [
    {
      className: 'DiscoverSchemaService',
      method: 'discoverSchema',
      nodeId: 'node',
      args: ['conn', { file: 'file', nodeId: 'node', ...config }],
    },
  ])
  assert.deepEqual(queries[0].where.original_name, { neq: '' })
  assert.equal(queries[0].where.lastUpdate, undefined)
})

test('refresh requests fields for the current file and latest discovery', async () => {
  const { discover, queries } = setup()
  assert.equal(await discover('orders'), 'orders')
  const [{ where, fields }] = queries
  assert.equal(where['source.id'], 'conn')
  assert.equal(where.original_name, 'orders')
  assert.equal(where.lastUpdate, 123)
  assert.equal(fields.fields, true)
})

test('incomplete or stale discovery must not read previous metadata', async () => {
  for (const connection of [
    { loadFieldsStatus: 'loading' },
    { schemaVersion: 'v1' },
    { schemaVersion: null },
    { lastUpdate: null },
  ]) {
    const { discover, queries } = setup({ connection })
    assert.equal(await discover('orders'), undefined)
    assert.equal(queries.length, 0)
  }
})

test('reports the discovery error without reading old fields', async () => {
  const { discover, queries } = setup({
    connection: { loadFieldErrMsg: 'File unavailable' },
  })
  await assert.rejects(discover('orders'), /File unavailable/)
  assert.equal(queries.length, 0)
})

test('refresh rejects missing, empty or unrelated models', async () => {
  for (const items of [
    [],
    [{ ...model, fields: [] }],
    [{ ...model, original_name: 'other' }],
  ]) {
    assert.equal(await setup({ items }).discover('orders'), undefined)
  }
})

test('discards metadata when the node changes during the read', async () => {
  let current = true
  const { discover } = setup({
    onRead() {
      current = false
    },
  })
  assert.equal(await discover('orders', () => current), undefined)
})
