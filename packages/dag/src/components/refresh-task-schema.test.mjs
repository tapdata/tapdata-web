import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import ts from 'typescript'

const source = readFileSync(
  new URL('./refresh-task-schema.ts', import.meta.url),
)
const { outputText } = ts.transpileModule(source.toString(), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
})
const api = {}
new Function('exports', outputText)(api)

test('manual save or start, autosave and model generation each block refresh', () => {
  const store = { taskSaving: false, transformLoading: false }
  assert.equal(api.isTaskRefreshBlocked(undefined, store), false)
  assert.equal(api.isTaskRefreshBlocked(true, store), true)
  store.taskSaving = true
  assert.equal(api.isTaskRefreshBlocked(false, store), true)
  store.transformLoading = true
  store.taskSaving = false
  assert.equal(api.isTaskRefreshBlocked(false, store), true)
  store.transformLoading = false
  assert.equal(api.isTaskRefreshBlocked(false, store), false)
})

test('blocked or already refreshing prevents a second request', async () => {
  const changes = []
  const set = (value) => changes.push(value)
  const request = () => Promise.resolve()
  assert.equal(await api.refreshWholeTask(true, set, assert.fail), false)
  assert.deepEqual(changes, [])
  const pending = api.refreshWholeTask(false, set, request)
  assert.deepEqual(changes, [true])
  assert.equal(
    await api.refreshWholeTask(changes.at(-1), set, assert.fail),
    false,
  )
  assert.equal(await pending, true)
  assert.deepEqual(changes, [true, false])
})

for (const error of [{ status: 409 }, { status: 200, code: 'IllegalState' }]) {
  test(`releases the refresh button after a rejected ${error.status} response`, async () => {
    const changes = []
    const result = await api.refreshWholeTask(
      false,
      (value) => changes.push(value),
      () => Promise.reject(error),
    )
    assert.equal(result, false)
    assert.deepEqual(changes, [true, false])
  })
}
