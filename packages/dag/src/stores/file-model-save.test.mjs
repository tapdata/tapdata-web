import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { debounce } from 'lodash-es'
import ts from 'typescript'
import * as vue from 'vue'

function compile(name) {
  const source = readFileSync(new URL(name, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(
    source.replace('import.meta.env.VUE_APP_PLATFORM', 'undefined'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  )
  return new Function('require', 'exports', 'setTimeout', outputText)
}

const loadStore = compile('./dataflow.store.ts')
const transforms = {}
compile('./file-model-save.ts')(null, transforms, (fn) => fn())

function setup(patchTask) {
  const dependencies = {
    vue,
    'lodash-es': { debounce },
    pinia: { defineStore: (_, setup) => setup },
    '@formily/reactive': { observable: (value) => value },
    '@tap/api/src/core/task': { patchTask },
    '@tap/api/src/Http': { isCancel: () => true },
    '@tap/form/src/shared/reactive': { watch() {} },
    '@tap/i18n': { useI18n: () => ({}) },
    '../nodes/loader': { allResourceIns: [] },
    './file-model-save': transforms,
  }
  const api = {}
  loadStore((id) => dependencies[id] || {}, api)
  const store = api.useDataflowStore()
  Object.assign(store.dataflow, { id: 'task', transformUuid: 'A' })
  store.dag.value.nodes.push({ id: 'file', type: 'table', databaseType: 'CSV' })
  return store
}

const task = (editVersion, transformUuid, transformed = true) => ({
  editVersion,
  transformUuid,
  transformed,
})
const current = () => true

test('a queued file refresh waits for autosave B before saving and reading C', async () => {
  const events = []
  const auto = Promise.withResolvers()
  const store = setup(({ editVersion }) => {
    if (!editVersion) {
      events.push('save B')
      return auto.promise
    }
    assert.equal(editVersion, '2')
    events.push('save C')
    return task('3', 'B')
  })
  const snapshots = [
    task('2', 'A'),
    task('2', 'B'),
    task('3', 'B'),
    task('3', 'B'),
    task('3', 'C', false),
    task('3', 'C'),
    task('3', 'C'),
  ]
  const saving = store.patchDataflow()
  const refresh = store.saveFileModel(() => {
    const next = snapshots.shift()
    events.push(next.transformUuid)
    return next
  }, current)
  await Promise.resolve()
  assert.deepEqual(events, ['save B'])
  assert.equal(store.taskSaving.value, true)
  auto.resolve(task('2', 'A'))
  assert.equal(await saving, true)
  assert.equal(await refresh, 'ready')
  assert.deepEqual(events, [
    'save B',
    'A',
    'B',
    'save C',
    'B',
    'B',
    'C',
    'C',
    'C',
  ])
  assert.equal(store.taskSaving.value, false)
})

test('transient B after PATCH cannot satisfy an A to C refresh', async () => {
  const store = setup(() => task('2', 'A'))
  const snapshots = [
    task('1', 'A'),
    task('2', 'B'),
    task('2', 'C'),
    task('2', 'C'),
  ]
  assert.equal(
    await store.saveFileModel(() => snapshots.shift(), current),
    'ready',
  )
  assert.equal(snapshots.length, 0)
})

test('an intervening edit cancels the poll and releases the next save', async () => {
  const store = setup(({ editVersion }) => task(editVersion ? '3' : '2', 'A'))
  let newer
  const result = await store.saveFileModel(() => {
    if (!store.editVersion.value) return task('1', 'A')
    newer = store.patchDataflow()
    return task('2', 'B')
  }, current)
  assert.equal(result, 'stale')
  assert.equal(await newer, true)
  assert.equal(store.editVersion.value, '3')
  assert.equal(store.taskSaving.value, false)
})

test('stale, incomplete and superseded snapshots never authorize a schema read', async () => {
  for (const [snapshot, expected] of [
    [task('2', 'A'), 'pending'],
    [task('2', 'B', false), 'pending'],
    [task('2', null), 'pending'],
    [task('1', 'B'), 'pending'],
    [task('3', 'B'), 'stale'],
  ]) {
    const store = setup(() => task('2', 'A'))
    const read = () => (store.editVersion.value ? snapshot : task('1', 'A'))
    assert.equal(await store.saveFileModel(read, current), expected)
    assert.equal(store.taskSaving.value, false)
  }
})

test('a failed PATCH and missing edit version are not treated as success', async () => {
  for (const [save, expected] of [
    [() => Promise.reject(new Error('cancelled')), 'failed'],
    [() => ({}), 'pending'],
  ]) {
    const store = setup(save)
    let reads = 0
    const result = await store.saveFileModel(() => {
      reads++
      return task('1', 'A')
    }, current)
    assert.equal(result, expected)
    assert.equal(reads, 1)
    assert.equal(store.taskSaving.value, false)
  }
})

test('a completed refresh carries its UUID into a later autosave and reload', async () => {
  const patches = [task('2', 'A'), task('3', 'B'), task('4', 'C')]
  const store = setup(() => patches.shift())
  const first = [task('1', 'A'), task('2', 'B'), task('2', 'B')]
  assert.equal(await store.saveFileModel(() => first.shift(), current), 'ready')
  await store.patchDataflow()
  const next = [
    task('3', 'B'),
    task('3', 'C'),
    task('4', 'C'),
    task('4', 'C'),
    task('4', 'D'),
    task('4', 'D'),
  ]
  assert.equal(await store.saveFileModel(() => next.shift(), current), 'ready')
  assert.equal(next.length, 0)
})

test('a failed baseline read prevents PATCH and releases the queue', async () => {
  let saves = 0
  const store = setup(() => {
    saves++
  })
  assert.equal(
    await store.saveFileModel(
      () => Promise.reject(new Error('unavailable')),
      current,
    ),
    'failed',
  )
  assert.equal(saves, 0)
  assert.equal(store.taskSaving.value, false)
})
