import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  addFieldName,
  moveField,
  normalizeFieldOrderList,
  removeFieldAt,
  updateFieldName,
  validateNewFieldOrderList,
} from './helper.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const nodesDir = path.resolve(__dirname, '../../../nodes')

test('addFieldName appends trimmed field names and rejects empty or duplicate names', () => {
  let res = addFieldName([], '  cdc_create_time  ')
  assert.equal(res.ok, true)
  assert.deepEqual(res.list, ['cdc_create_time'])

  res = addFieldName(res.list, 'cdc_update_time')
  assert.equal(res.ok, true)
  assert.deepEqual(res.list, ['cdc_create_time', 'cdc_update_time'])

  const dup = addFieldName(res.list, ' cdc_create_time ')
  assert.equal(dup.ok, false)
  assert.equal(dup.reason, 'duplicate')
  assert.equal(dup.fieldName, 'cdc_create_time')
  assert.deepEqual(dup.list, ['cdc_create_time', 'cdc_update_time'])

  const empty = addFieldName(res.list, '   ')
  assert.equal(empty.ok, false)
  assert.equal(empty.reason, 'empty')
})

test('moveField, updateFieldName and removeFieldAt reorder and mutate list safely', () => {
  const initial = ['cdc_update_time', 'is_delete', 'cdc_create_time']
  const moved = moveField(initial, 2, 0)
  assert.deepEqual(moved, ['cdc_create_time', 'cdc_update_time', 'is_delete'])
  assert.deepEqual(initial, ['cdc_update_time', 'is_delete', 'cdc_create_time'])

  // out-of-bounds move is a no-op
  assert.deepEqual(moveField(moved, 0, -1), moved)
  assert.deepEqual(moveField(moved, 0, 5), moved)

  const updated = updateFieldName(moved, 1, ' cdc_modify_time ')
  assert.deepEqual(updated, ['cdc_create_time', 'cdc_modify_time', 'is_delete'])

  const removed = removeFieldAt(updated, 1)
  assert.deepEqual(removed, ['cdc_create_time', 'is_delete'])
})

test('validateNewFieldOrderList accepts empty/null and flags duplicates or blank entries', () => {
  assert.deepEqual(validateNewFieldOrderList(null), {
    valid: true,
    duplicates: [],
    hasEmpty: false,
  })
  assert.deepEqual(validateNewFieldOrderList([]), {
    valid: true,
    duplicates: [],
    hasEmpty: false,
  })
  assert.deepEqual(
    validateNewFieldOrderList([
      'cdc_create_time',
      'cdc_update_time',
      'is_delete',
    ]),
    {
      valid: true,
      duplicates: [],
      hasEmpty: false,
    },
  )
  assert.deepEqual(
    validateNewFieldOrderList([
      'cdc_create_time',
      ' cdc_create_time ',
      'is_delete',
      'is_delete',
    ]),
    {
      valid: false,
      duplicates: ['cdc_create_time', 'is_delete'],
      hasEmpty: false,
    },
  )
  assert.deepEqual(validateNewFieldOrderList(['cdc_create_time', '  ']), {
    valid: false,
    duplicates: [],
    hasEmpty: true,
  })
  assert.deepEqual(normalizeFieldOrderList(undefined), [])
})

test('newFieldOrder schema is wired on all 4 JS nodes and excluded from Python nodes', () => {
  const jsNodeFiles = [
    'JavaScript.js',
    'JsProcessor.js',
    'StandardJs.js',
    'StandardMigrateJs.js',
  ]
  for (const file of jsNodeFiles) {
    const content = fs.readFileSync(path.join(nodesDir, file), 'utf8')
    assert.match(
      content,
      /newFieldOrder\s*:/,
      `${file} should define newFieldOrder`,
    )
    assert.match(
      content,
      /'x-component':\s*'JsNewFieldOrder'/,
      `${file} should render JsNewFieldOrder`,
    )
    assert.match(
      content,
      /validateJsNewFieldOrder/,
      `${file} should bind validateJsNewFieldOrder validator`,
    )
  }

  const pyContent = fs.readFileSync(
    path.join(nodesDir, 'PythonProcessor.js'),
    'utf8',
  )
  assert.doesNotMatch(
    pyContent,
    /newFieldOrder/,
    'PythonProcessor.js must not expose newFieldOrder',
  )
})
