import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = readFileSync(
  new URL('./file-schema-refresh.ts', import.meta.url),
)
const { outputText } = ts.transpileModule(source.toString(), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
})

const receipt = {
  requestId: 'refresh-001',
  operationId: 'op-42',
  statusUrl: '/api/task/task-1/nodes/node-2/file-schema-refresh/op-42',
  status: 'PENDING',
}
const success = {
  ...receipt,
  status: 'SUCCEEDED',
  transformId: '1796952000450',
  modelVersion: '1796952000450',
}
const snapshot = {
  operationId: success.operationId,
  modelVersion: success.modelVersion,
  model: { name: 'same_model', fields: [{ field_name: 'customer_id' }] },
}
const published = { ...success, model: snapshot.model }

function setup({ post, get, getModel } = {}) {
  const submissions = []
  const polls = []
  const reads = []
  let now = 0
  const module = { exports: {} }
  const dependencies = {
    '@tap/api/src/core/task': {
      startFileSchemaRefresh(taskId, nodeId, request) {
        submissions.push({ taskId, nodeId, request })
        return post ? Promise.resolve().then(post) : Promise.resolve(receipt)
      },
      getFileSchemaRefreshStatus(taskId, nodeId, operation) {
        polls.push({ taskId, nodeId, operation })
        return get ? Promise.resolve().then(get) : Promise.resolve(success)
      },
      getFileSchemaRefreshModel(taskId, nodeId, operation) {
        reads.push({ taskId, nodeId, operation })
        return getModel
          ? Promise.resolve().then(getModel)
          : Promise.resolve(snapshot)
      },
    },
    '@tap/shared': { uuid: () => receipt.requestId },
    axios: { isAxiosError: (error) => error?.isAxiosError === true },
  }
  new Function('require', 'exports', 'Date', 'setTimeout', outputText)(
    (id) => dependencies[id],
    module.exports,
    { now: () => now },
    (callback, delay) => {
      now += delay
      callback()
    },
  )
  return {
    submissions,
    polls,
    reads,
    isVersionConflict: module.exports.isFileSchemaVersionConflict,
    refresh: (isCurrent = () => true) =>
      module.exports.refreshFileSchema(
        'task-1',
        'node-2',
        '1796952000000',
        isCurrent,
      ),
  }
}

test('reads the published snapshot after the submitted operation succeeds', async () => {
  const states = [receipt, { ...receipt, status: 'RUNNING' }, success]
  const { refresh, submissions, polls, reads } = setup({
    get: () => states.shift(),
    getModel() {
      assert.equal(states.length, 0)
      return snapshot
    },
  })
  assert.deepEqual(await refresh(), published)
  assert.deepEqual(reads, [
    { taskId: 'task-1', nodeId: 'node-2', operation: receipt },
  ])
  assert.deepEqual(submissions, [
    {
      taskId: 'task-1',
      nodeId: 'node-2',
      request: {
        requestId: 'refresh-001',
        expectedEditVersion: '1796952000000',
      },
    },
  ])
  assert.deepEqual(
    polls.map(({ operation }) => operation),
    [receipt, receipt, receipt],
  )
})

test('reuses the same request and version after an ambiguous network error', async () => {
  let attempts = 0
  const { refresh, submissions } = setup({
    post() {
      if (++attempts === 1) {
        throw Object.assign(new Error('Request timed out'), {
          isAxiosError: true,
          code: 'ECONNABORTED',
        })
      }
      return { ...receipt, status: 'SUCCEEDED' }
    },
  })
  assert.deepEqual(await refresh(), published)
  assert.equal(submissions.length, 2)
  assert.equal(submissions[0].request, submissions[1].request)
})

test('retains HTTP conflict errors without re-submitting', async () => {
  for (const code of ['TASK_VERSION_CHANGED', 'REFRESH_REQUEST_REUSED']) {
    const error = { code, message: 'Conflict' }
    const { refresh, submissions, polls, isVersionConflict } = setup({
      post() {
        throw error
      },
    })
    await assert.rejects(refresh, (reason) => reason === error)
    assert.equal(submissions.length, 1)
    assert.equal(polls.length, 0)
    assert.equal(isVersionConflict(error), code === 'TASK_VERSION_CHANGED')
  }
})

test('recognizes a version conflict after the request client unwraps HTTP errors', async () => {
  const requestSource = readFileSync(
    new URL(
      '../../../../../request/src/request-client/request-client.ts',
      import.meta.url,
    ),
    'utf8',
  )
  const { outputText } = ts.transpileModule(requestSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  })
  const module = { exports: {} }
  new Function('require', 'exports', outputText)(() => ({}), module.exports)
  const client = Object.create(module.exports.RequestClient.prototype)
  const body = { code: 'TASK_VERSION_CHANGED', message: 'Task changed' }
  client.instance = () =>
    Promise.reject({ response: { status: 409, data: body } })
  const { isVersionConflict } = setup()
  await assert.rejects(
    () => client.post('/api/task/task-1/nodes/node-2/file-schema-refresh', {}),
    (error) => error === body && isVersionConflict(error),
  )
  for (const error of [
    null,
    undefined,
    'TASK_VERSION_CHANGED',
    new Error('Network error'),
  ]) {
    assert.equal(isVersionConflict(error), false)
  }
})

test('stops polling at a failed or superseded operation', async () => {
  for (const [status, errorCode] of [
    ['FAILED', 'EMPTY_MODEL'],
    ['SUPERSEDED', 'TASK_VERSION_CHANGED'],
  ]) {
    const terminal = { ...receipt, status, errorCode }
    const { refresh, polls, reads } = setup({ get: () => terminal })
    assert.deepEqual(await refresh(), terminal)
    assert.equal(polls.length, 1)
    assert.equal(reads.length, 0)
  }
})

test('rejects another operation and a success without a published version', async () => {
  const wrongOperation = setup({
    get: () => ({ ...success, operationId: 'another-operation' }),
  })
  await assert.rejects(wrongOperation.refresh, /Mismatched/)
  const missingVersion = setup({
    get: () => ({ ...success, modelVersion: undefined }),
  })
  await assert.rejects(missingVersion.refresh, /Missing published/)
})

test('discards an in-flight result when the selected file configuration changes', async () => {
  let isCurrent = true
  const { refresh, polls } = setup({
    get() {
      isCurrent = false
      return success
    },
  })
  assert.equal(await refresh(() => isCurrent), undefined)
  assert.equal(polls.length, 1)
})

test('ends polling if the operation fails to reach a terminal state', async () => {
  const { refresh } = setup({ get: () => receipt })
  await assert.rejects(refresh, /timed out/)
})

test('rejects a snapshot for a different operation or model version', async () => {
  for (const model of [
    { ...snapshot, operationId: 'wrong-operation' },
    { ...snapshot, modelVersion: 'newer-model' },
  ]) {
    const { refresh } = setup({ getModel: () => model })
    await assert.rejects(refresh, /Mismatched published/)
  }
})

test('surfaces unavailable or empty snapshots without returning a model', async () => {
  const unavailable = Object.assign(new Error('Snapshot unavailable'), {
    response: { status: 409, data: { code: 'REFRESH_MODEL_UNAVAILABLE' } },
  })
  const failed = setup({
    getModel() {
      throw unavailable
    },
  })
  await assert.rejects(failed.refresh, (reason) => reason === unavailable)
  const empty = setup({
    getModel: () => ({ ...snapshot, model: { fields: [] } }),
  })
  await assert.rejects(empty.refresh, /Empty published/)
})

test('discards the snapshot if the node changes during model retrieval', async () => {
  let isCurrent = true
  const { refresh, reads } = setup({
    getModel() {
      isCurrent = false
      return snapshot
    },
  })
  assert.equal(await refresh(() => isCurrent), undefined)
  assert.equal(reads.length, 1)
})
