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
const file = new URL(
  '../src/views/connections/DatabaseForm.vue',
  import.meta.url,
)
const { descriptor } = parse(readFileSync(file, 'utf8'))
const { outputText } = ts.transpileModule(
  descriptor.script.content.replaceAll('import.meta.env', '{}'),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
)

async function setup(pdkId, savedProtocol, password = '') {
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
      updateConnectionById: (id, params) =>
        Promise.resolve(requests.push({ id, ...params })),
      createConnection: (params) => Promise.resolve(requests.push(params)),
    },
    '@tap/i18n': { default: { t: (key) => key } },
    './agentSettingsSchema': { createAgentSettingsProperties: () => ({}) },
  }
  const exports = {}
  new Function('require', 'exports', outputText)(
    (name) => dependencies[name] ?? {},
    exports,
  )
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
    ...exports.default.methods,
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
    const field = vm.schemaData.properties.sftpPassword
    assert.equal(field['x-component-props'].placeholder, '••••••••')
    assert.equal(field.description, 'packages_business_sftp_password_unchanged')
    assert.equal(field.default, undefined)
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
    if (field === 'sftpPassword') {
      const password = vm.schemaData.properties.sftpPassword
      assert.equal(password['x-component-props']?.placeholder, undefined)
      assert.equal(password.description, undefined)
    }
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
