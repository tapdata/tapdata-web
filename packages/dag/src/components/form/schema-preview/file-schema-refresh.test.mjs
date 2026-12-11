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

function setup({ post, get } = {}) {
  const submissions = []
  const polls = []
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
    refresh: (isCurrent = () => true) =>
      module.exports.refreshFileSchema(
        'task-1',
        'node-2',
        '1796952000000',
        isCurrent,
      ),
  }
}

test('polls the submitted operation through pending and running to success', async () => {
  const states = [receipt, { ...receipt, status: 'RUNNING' }, success]
  const { refresh, submissions, polls } = setup({ get: () => states.shift() })
  assert.deepEqual(await refresh(), success)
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
  assert.deepEqual(await refresh(), success)
  assert.equal(submissions.length, 2)
  assert.equal(submissions[0].request, submissions[1].request)
})

test('retains HTTP conflict errors without re-submitting', async () => {
  for (const code of ['TASK_VERSION_CHANGED', 'REFRESH_REQUEST_REUSED']) {
    const error = Object.assign(new Error('Conflict'), {
      isAxiosError: true,
      response: { status: 409, data: { code } },
    })
    const { refresh, submissions, polls } = setup({
      post() {
        throw error
      },
    })
    await assert.rejects(refresh, (reason) => reason === error)
    assert.equal(submissions.length, 1)
    assert.equal(polls.length, 0)
  }
})

test('stops polling at a failed or superseded operation', async () => {
  for (const [status, errorCode] of [
    ['FAILED', 'EMPTY_MODEL'],
    ['SUPERSEDED', 'TASK_VERSION_CHANGED'],
  ]) {
    const terminal = { ...receipt, status, errorCode }
    const { refresh, polls } = setup({ get: () => terminal })
    assert.deepEqual(await refresh(), terminal)
    assert.equal(polls.length, 1)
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
