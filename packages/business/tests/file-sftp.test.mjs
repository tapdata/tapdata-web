import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'

const requireForm = createRequire(
  new URL('../../form/package.json', import.meta.url),
)
const { createForm } = requireForm('@formily/core')
function compile(path) {
  const file = new URL(`../src/${path}`, import.meta.url)
  const source = readFileSync(file, 'utf8')
  const script = path.endsWith('.vue')
    ? parse(source).descriptor.script.content
    : source
  const { outputText } = ts.transpileModule(
    script.replaceAll('import.meta.env', '{}'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  )
  return new Function('require', 'exports', outputText)
}

const loadMixin = compile('components/create-connection/mixins.js')
const loadPage = compile('views/connections/DatabaseForm.vue')
const loadDialog = compile('components/create-connection/SceneForm.vue')

async function setup(pdkId, savedProtocol, password = '', dialog = false) {
  const id = savedProtocol ? 'saved' : undefined
  const requests = []
  const properties = {
    sftpPassword: { type: 'string', required: true },
    sftpHost: { type: 'string', required: true },
  }
  const dependencies = {
    '@tap/api/src/core/database-types': {
      fetchDatabaseTypeByPdkHash: () => ({
        pdkId,
        properties: { connection: { properties } },
      }),
    },
    '@tap/api/src/core/connections': {
      updateConnectionById: (id, params) => {
        requests.push({ ...params, id })
        return Promise.resolve({ id })
      },
      createConnection: (params) => Promise.resolve(requests.push(params)),
    },
    '@tap/i18n': { default: { t: (key) => key } },
    './agentSettingsSchema': { createAgentSettingsProperties: () => ({}) },
  }
  const dependenciesFor = (name) => dependencies[name] ?? {}
  const mixin = {}
  const exports = {}
  loadMixin(dependenciesFor, mixin)
  const load = dialog ? loadDialog : loadPage
  load(dependenciesFor, exports)
  const form = createForm({
    values: {
      __TAPDATA: { connection_type: 'source' },
      protocol: 'sftp',
      sftpPassword: password,
      sftpHost: 'example.test',
      path: 'B',
    },
  })
  const vm = {
    ...mixin.default.methods,
    ...exports.default.methods,
    params: { id },
    setConnectionConfig() {},
    $emit() {},
    id,
    model: { id, config: { protocol: savedProtocol } },
    $route: { params: { id }, query: {} },
    $refs: {
      schemaToForm: {
        getFormValues: () => JSON.parse(JSON.stringify(form.values)),
      },
      test: { start: () => requests.push({ ...vm.model }) },
    },
    $el: { querySelector: () => ({ scrollIntoView() {} }) },
    $message: { success() {} },
    lockedFeature: {},
    hasFeature: () => false,
    $t: (key) => key,
    getPdkData() {},
    gotoBackPath() {},
    buried() {},
    checkAgent: (cb) => Promise.resolve(cb()),
    schemaFormInstance: form,
  }
  await vm.getPdkForm()
  assert.equal(properties.sftpPassword.required, true)
  for (const name of Object.keys(properties)) {
    form.createField({
      name,
      required: vm.schemaData.properties[name].required,
    })
  }
  return { vm, form, requests }
}

for (const pdkId of ['json', 'csv', 'xml', 'file-stream', 'excel']) {
  test(`${pdkId} omits blank credentials on test and path-only save`, async () => {
    const { vm, requests, form } = await setup(pdkId, 'sftp')
    await vm.startTest()
    await setImmediate()
    vm.submit()
    await setImmediate()
    assert.equal(requests.length, 2)
    for (const { id, config } of requests) {
      assert.equal(id, 'saved')
      assert.equal(config.path, 'B')
      assert.equal('sftpPassword' in config, false)
    }
    assert.equal(form.values.sftpPassword, '')
  })
}

test('explicit credentials are sent verbatim on both paths', async () => {
  const { vm, requests } = await setup('json', 'sftp', ' new value ')
  await vm.startTest()
  await setImmediate()
  vm.submit()
  await setImmediate()
  assert.deepEqual(
    requests.map((r) => r.config.sftpPassword),
    [' new value ', ' new value '],
  )
})

for (const [pdkId, protocol, field] of [
  ['json', undefined, 'sftpPassword'],
  ['json', 'local', 'sftpPassword'],
  ['other', 'sftp', 'sftpPassword'],
  ['csv', 'sftp', 'sftpHost'],
]) {
  test(`${pdkId} from ${protocol ?? 'new'} still requires ${field}`, async () => {
    const { vm, form, requests } = await setup(pdkId, protocol)
    form.setValuesIn(field, '')
    await vm.startTest()
    await setImmediate()
    vm.submit()
    await setImmediate()
    assert.equal(form.query(field).take().invalid, true)
    assert.deepEqual(requests, [])
  })
}

test('a null password from a redacted connection is omitted on a direct save', async () => {
  const { vm, requests } = await setup('json', 'sftp', null)
  vm.submit()
  await setImmediate()
  assert.equal(requests.length, 1)
  assert.equal('sftpPassword' in requests[0].config, false)
})

for (const target of ['other', undefined]) {
  test(`pending validation cannot submit the previous form to ${target ?? 'create'}`, async () => {
    const { vm, requests } = await setup('json', 'sftp')
    let finish
    const pending = new Promise((resolve) => {
      finish = resolve
    })
    vm.schemaFormInstance = { validate: () => pending }
    await vm.startTest()
    vm.submit()
    vm.$route.params.id = target
    finish()
    await setImmediate()
    assert.deepEqual(requests, [])
    assert.ok(!vm.submitBtnLoading)
  })
}

for (const pdkId of ['json', 'csv', 'xml', 'file-stream', 'excel']) {
  test(`${pdkId} dialog reuses the saved password only for an existing SFTP connection`, async () => {
    for (const protocol of [undefined, 'local', 'sftp']) {
      const { vm, form, requests } = await setup(pdkId, protocol, '', true)
      if (protocol !== 'sftp') {
        await assert.rejects(form.validate(), (errors) =>
          errors.some((e) => e.path === 'sftpPassword'),
        )
        continue
      }
      await vm.startTest()
      await setImmediate()
      vm.submit()
      await setImmediate()
      assert.equal(requests.length, 2)
      for (const { id, config } of requests) {
        assert.equal(id, 'saved')
        assert.equal('sftpPassword' in config, false)
      }
      form.setValuesIn('sftpPassword', ' new value ')
      vm.submit()
      await setImmediate()
      assert.equal(requests[2].config.sftpPassword, ' new value ')
    }
  })
}
