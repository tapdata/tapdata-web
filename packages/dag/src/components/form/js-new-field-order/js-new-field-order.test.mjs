import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  addFieldName,
  addFieldNames,
  extractFieldNamesFromScript,
  hasRecordPrefix,
  moveField,
  normalizeFieldOrderList,
  parseFieldInput,
  removeFieldAt,
  stripRecordPrefix,
  stripRecordPrefixInList,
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

test('addFieldNames supports comma/newline batch input while skipping duplicates', () => {
  assert.deepEqual(parseFieldInput(' cf40, cf41，cf39;\n  extra_1 \r\n'), [
    'cf40',
    'cf41',
    'cf39',
    'extra_1',
  ])

  const batch = addFieldNames(['cf40'], 'cf40, cf41，cf39\ncf41')
  assert.equal(batch.ok, true)
  assert.deepEqual(batch.added, ['cf41', 'cf39'])
  assert.deepEqual(batch.skippedDuplicates, ['cf40', 'cf41'])
  assert.deepEqual(batch.list, ['cf40', 'cf41', 'cf39'])

  const allDup = addFieldNames(['cf40', 'cf41'], 'cf40, cf41')
  assert.equal(allDup.ok, false)
  assert.equal(allDup.reason, 'duplicate')
  assert.deepEqual(allDup.list, ['cf40', 'cf41'])
})

test('extractFieldNamesFromScript extracts top-level record assignments in order and ignores comments/comparisons', () => {
  const script = `function process(record){
    // record.commented_out = 1;
    /* record.block_comment = 2; */
    if (record.status === 1 || record.flag == 0) {
      record.cdc_create_time = '2026-12-01';
    }
    record['cdc_update_time'] = '2026-12-10';
    record["is_delete"] = 0;
    record.cdc_create_time = 'updated';
    return record;
  }`
  assert.deepEqual(extractFieldNamesFromScript(script), [
    'cdc_create_time',
    'cdc_update_time',
    'is_delete',
  ])

  const customParam = `function process(row){
    row.cf40 = 1;
    row.cf41 = 2;
    row.cf39 = 3;
    return row;
  }`
  assert.deepEqual(extractFieldNamesFromScript(customParam), [
    'cf40',
    'cf41',
    'cf39',
  ])
  assert.deepEqual(extractFieldNamesFromScript(''), [])
})

test('record prefix detection and stripping cleans accidental record.xxx entries', () => {
  assert.equal(hasRecordPrefix('record.cf40'), true)
  assert.equal(hasRecordPrefix('  record.cdc_create_time '), true)
  assert.equal(hasRecordPrefix('cf40'), false)
  assert.equal(hasRecordPrefix('record.'), false)

  assert.equal(stripRecordPrefix(' record.cf40 '), 'cf40')
  assert.equal(stripRecordPrefix('cf40'), 'cf40')
  assert.deepEqual(
    stripRecordPrefixInList([
      'record.cf40',
      'record.cf41',
      'cf40',
      'record.cf39',
    ]),
    ['cf40', 'cf41', 'cf39'],
  )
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
