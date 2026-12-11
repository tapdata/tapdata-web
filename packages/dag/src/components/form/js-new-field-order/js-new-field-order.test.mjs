import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  addFieldName,
  addFieldNames,
  computeCommonInputFieldNames,
  extractFieldNamesFromDeclareScript,
  extractFieldNamesFromScript,
  filterExtractedNewFields,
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

test('extractFieldNamesFromScript handles dot, bracket, template, multiline, comments, strings, and regex literals', () => {
  const script = `function process(record){
    // record.commented_out = 1;
    /* record.block_comment = 2; */
    const fakeStr = "record.in_string = 1; Object.assign(record, { fake: 2 })";
    const re = /foo'bar\\//g;
    if (record.status === 1 || record.flag == 0 || record.num != 3 || record.a <= 5 || record.b >= 1) {
      record.cdc_create_time =
        '2026-12-01';
    }
    record['cdc_update_time'] = '2026-12-10';
    record["is_delete"] = 0;
    record[\`static_tpl_col\`] = 'ok';
    record[\`dyn_\${record.id}\`] = 'ignored_dynamic';
    record[dynamicKey] = 'ignored_var';
    record.cdc_create_time = 'updated';
    record.amount += 10;
    record.count++;
    record.nested.sub_col = 99;
    other.record.should_ignore = 1;
    return record;
  }`
  assert.deepEqual(extractFieldNamesFromScript(script), [
    'cdc_create_time',
    'cdc_update_time',
    'is_delete',
    'static_tpl_col',
  ])
})

test('extractFieldNamesFromScript supports Object.assign, return spread literal, defineProperty, aliases, delete, and declareScript', () => {
  const assignScript = `function process(record){
    Object.assign(record, {
      cf39: 1,
      'cf40': { inner_ignored: 2 },
      "cf-41": 'x',
      [dynKey]: 3,
      ...otherObj,
    }, {
      tail_col: true,
    });
    Object.defineProperty(record, 'def_col', { value: 1 });
    return record;
  }`
  assert.deepEqual(extractFieldNamesFromScript(assignScript), [
    'cf39',
    'cf40',
    'cf-41',
    'tail_col',
    'def_col',
  ])

  const spreadReturnScript = `function process(row){
    const alias = row;
    alias.first_col = 1;
    const short_col = 2;
    return {
      ...row,
      second_col: 'a',
      short_col,
      nested_obj: { child_ignored: 1 },
      ['quoted_computed']: 3,
    };
  }`
  assert.deepEqual(extractFieldNamesFromScript(spreadReturnScript), [
    'first_col',
    'second_col',
    'short_col',
    'nested_obj',
    'quoted_computed',
  ])

  const deleteScript = `function process(record){
    record.tmp_removed = 1;
    record.kept_col = 2;
    delete record.tmp_removed;
    delete record['re_added'];
    record.re_added = 3;
    return record;
  }`
  assert.deepEqual(extractFieldNamesFromScript(deleteScript), [
    'kept_col',
    're_added',
  ])

  const declareScript = `
    // TapModelDeclare.addField(schemaApplyResultList, 'commented_decl', 'TapString')
    TapModelDeclare.addField(schemaApplyResultList, 'decl_col_1', 'TapString');
    TapModelDeclare.addField(schemaApplyResultList, "kept_col", 'TapNumber');
  `
  assert.deepEqual(extractFieldNamesFromDeclareScript(declareScript), [
    'decl_col_1',
    'kept_col',
  ])
  assert.deepEqual(extractFieldNamesFromScript(deleteScript, declareScript), [
    'kept_col',
    're_added',
    'decl_col_1',
  ])
  assert.deepEqual(extractFieldNamesFromScript(''), [])
})

test('computeCommonInputFieldNames and filterExtractedNewFields exclude existing source fields (single and multi-table)', () => {
  // Single-table scenario matching user screenshot: t_order_a has (id, amount)
  const singleTableExisting = computeCommonInputFieldNames([
    {
      fields: [
        { field_name: 'id', is_deleted: false },
        { field_name: 'amount', is_deleted: false },
        { field_name: 'removed_col', is_deleted: true },
      ],
    },
  ])
  assert.deepEqual(singleTableExisting, ['id', 'amount'])

  const userScript = `function process(record){
    record.cf39 = 1
    record.cf40 = 1
    record.cf41 = 1
    record.amount = 1
    return record;
  }`
  const raw = extractFieldNamesFromScript(userScript)
  assert.deepEqual(raw, ['cf39', 'cf40', 'cf41', 'amount'])
  const filtered = filterExtractedNewFields(raw, singleTableExisting)
  assert.deepEqual(filtered, {
    newFields: ['cf39', 'cf40', 'cf41'],
    excludedExisting: ['amount'],
  })

  // Multi-table scenario: table A has (id, amount), table B has (id, is_delete, memo)
  // Intersection is only ['id']: 'id' excluded, 'is_delete' kept because it's new on table A!
  const multiTableCommon = computeCommonInputFieldNames([
    { fields: [{ field_name: 'id' }, { field_name: 'amount' }] },
    {
      fields: [
        { field_name: 'id' },
        { field_name: 'is_delete' },
        { field_name: 'memo' },
      ],
    },
  ])
  assert.deepEqual(multiTableCommon, ['id'])
  assert.deepEqual(
    filterExtractedNewFields(
      ['id', 'cdc_create_time', 'is_delete'],
      multiTableCommon,
    ),
    {
      newFields: ['cdc_create_time', 'is_delete'],
      excludedExisting: ['id'],
    },
  )

  // Empty upstream tables -> no exclusions
  assert.deepEqual(computeCommonInputFieldNames([]), [])
  assert.deepEqual(filterExtractedNewFields(['cf39', 'amount'], []), {
    newFields: ['cf39', 'amount'],
    excludedExisting: [],
  })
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
