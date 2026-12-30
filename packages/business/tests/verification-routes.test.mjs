import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'
import { createMemoryHistory, createRouter } from 'vue-router'

function load(path, dependencies) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(
    path.endsWith('.vue') ? parse(source).descriptor.script.content : source,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  )
  const exports = {}
  new Function('require', 'exports', outputText)(
    (id) => dependencies[id] ?? {},
    exports,
  )
  return exports
}

function historyPage(route, fetchInspectResults) {
  const { default: page } = load('../src/views/verification/History.vue', {
    '@tap/api/src/core/inspect-results': { fetchInspectResults },
  })
  return { ...page.data(), ...page.methods, $route: route }
}

const t = (key) => key
for (const [app, path] of [
  ['Cloud', '../../../apps/cloud/src/router/index.js'],
  ['DaaS', '../../../apps/daas/src/router/routes.ts'],
]) {
  const routes = load(path, { '@/i18n': { default: { t, global: { t } } } })
  const verification = (routes.default ?? routes.routes).find(
    (route) => route.name === 'dataVerification',
  )
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [verification],
  })

  test(`${app} changes the form key across tasks and creation`, () => {
    function key(path) {
      const route = router.resolve(`/dataVerification/${path}`)
      const props = route.matched.at(-1).props.default
      return typeof props === 'function' ? props(route).key : undefined
    }
    assert.notEqual(key('A/edit'), key('B/edit'))
    assert.notEqual(key('A/edit'), key('create'))
    assert.equal(key('A/edit'), key('A/edit?taskMode=random'))
  })

  test(`${app} preserves task and batch when opening difference history in a new tab`, async () => {
    const { href } = router.resolve({
      name: 'VerifyDiffHistory',
      params: { inspectId: 'task', id: 'batch' },
    })
    const row = { agentName: 'runner', agentIp: '192.0.2.1' }
    const page = historyPage(router.resolve(href), ({ where }) => {
      assert.deepEqual(where, { inspect_id: 'task', firstCheckId: 'batch' })
      return { items: [{ ...row }], total: 1 }
    })
    await page.search(1)
    assert.equal(page.page.data[0].agentName, row.agentName)
    assert.equal(page.page.data[0].agentIp, row.agentIp)
  })

  test(`${app} keeps regular history grouped by first check`, async () => {
    const page = historyPage(
      router.resolve('/dataVerification/task/history'),
      (filter) => {
        assert.equal(filter.inspectGroupByFirstCheckId, true)
        assert.deepEqual(filter.where, { inspect_id: 'task' })
        return { items: [], total: 0 }
      },
    )
    await page.search(1)
  })

  if (app === 'Cloud') {
    const legacy = router.resolve('/dataVerifyResult/batch/history')
    test('legacy Cloud links resolve the task once across polling requests', async () => {
      const calls = []
      const page = historyPage(legacy, ({ where }) => {
        calls.push(where)
        return { items: [{ inspect_id: 'task' }], total: 1 }
      })
      await page.search(1)
      await page.search(1, true)
      assert.deepEqual(calls, [
        { id: 'batch' },
        { inspect_id: 'task', firstCheckId: 'batch' },
        { inspect_id: 'task', firstCheckId: 'batch' },
      ])
    })

    test('a missing legacy batch never triggers an unscoped request', async () => {
      const page = historyPage(legacy, ({ where }) => {
        assert.deepEqual(where, { id: 'batch' })
        return { items: [], total: 0 }
      })
      await page.search(1)
      assert.deepEqual(page.page.data, [])
    })
  }
}
