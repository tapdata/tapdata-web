import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  addFieldName,
  addFieldNames,
  appendFieldNames,
  computeCommonInputFieldNames,
  extractFieldNamesFromDeclareScript,
  extractFieldNamesFromScript,
  filterExtractedNewFields,
  hasRecordPrefix,
  loadCommonUpstreamFieldNames,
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

test('nested deletes keep their parent field while direct deletes remove it', () => {
  const script = `
    record.meta = {flag: 1, id: 2};
    delete record.meta.flag;
    record.details = {flag: 1};
    delete record["details"] /* child */ ["flag"];
    record.extra = {};
    delete record.extra?.flag;
    record.临时 = 1;
    delete record.临时;
    return record;
  `
  assert.deepEqual(extractFieldNamesFromScript(script), [
    'meta',
    'details',
    'extra',
  ])
})

test('Unicode identifiers and escaped static keys use their actual field names', () => {
  const script = String.raw`
    record.新增字段 = 1;
    record["\u540d\u79f0"] = 2;
    record.名称 = 3;
    Object.assign(record, { 城市: 'x', '\x41\u{1F600}': 4 });
    record['\\u540d'] = 5;
  `
  assert.deepEqual(extractFieldNamesFromScript(script), [
    '新增字段',
    '名称',
    '城市',
    'A😀',
    String.raw`\u540d`,
  ])
  assert.deepEqual(extractFieldNamesFromScript('record[`\\u540d`] = 1'), ['名'])
  assert.deepEqual(
    extractFieldNamesFromDeclareScript(
      String.raw`TapModelDeclare.addField(table, '\u540d', 'TapString')`,
    ),
    ['名'],
  )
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
  assert.deepEqual(
    computeCommonInputFieldNames([
      { fields: [{ field_name: 'id' }, { field_name: 'flag' }] },
      { fields: [] },
    ]),
    [],
  )
  assert.deepEqual(filterExtractedNewFields(['cf39', 'amount'], []), {
    newFields: ['cf39', 'amount'],
    excludedExisting: [],
  })
})

test('loadCommonUpstreamFieldNames paginates across 101+ tables and falls back conservatively on incomplete data', async () => {
  const tables101 = Array.from({ length: 101 }, (_, idx) => ({
    fields:
      idx < 100
        ? [{ field_name: 'id' }, { field_name: 'flag' }]
        : [{ field_name: 'id' }],
  }))
  const requestedPages = []
  const common101 = await loadCommonUpstreamFieldNames({
    inputNodeIds: ['src_node'],
    isMigrate: true,
    pageSize: 100,
    fetchSchemaPage: ({ page, pageSize }) => {
      requestedPages.push(page)
      const start = (page - 1) * pageSize
      return {
        items: tables101.slice(start, start + pageSize),
        total: tables101.length,
      }
    },
  })
  assert.deepEqual(requestedPages, [1, 2])
  assert.deepEqual(common101, ['id'])
  assert.deepEqual(filterExtractedNewFields(['id', 'flag'], common101), {
    newFields: ['flag'],
    excludedExisting: ['id'],
  })

  // Early exit once intersection becomes empty on page 1
  const earlyPages = []
  const commonEarly = await loadCommonUpstreamFieldNames({
    inputNodeIds: ['src_node'],
    isMigrate: true,
    pageSize: 2,
    fetchSchemaPage: ({ page }) => {
      earlyPages.push(page)
      return {
        items: [
          { fields: [{ field_name: 'a' }] },
          { fields: [{ field_name: 'b' }] },
        ],
        total: 10,
      }
    },
  })
  assert.deepEqual(earlyPages, [1])
  assert.deepEqual(commonEarly, [])

  // Falls back to empty exclusion when a subsequent page errors
  const commonOnError = await loadCommonUpstreamFieldNames({
    inputNodeIds: ['src_node'],
    isMigrate: true,
    pageSize: 100,
    fetchSchemaPage: ({ page }) => {
      if (page === 1) {
        return {
          items: tables101.slice(0, 100),
          total: 101,
        }
      }
      throw new Error('network error')
    },
  })
  assert.deepEqual(commonOnError, [])

  // Falls back to empty exclusion when maxPages is exceeded before checking all tables
  const commonOnCap = await loadCommonUpstreamFieldNames({
    inputNodeIds: ['src_node'],
    isMigrate: true,
    pageSize: 1,
    maxPages: 2,
    fetchSchemaPage: () => ({
      items: [{ fields: [{ field_name: 'flag' }] }],
      total: 5,
    }),
  })
  assert.deepEqual(commonOnCap, [])

  // Falls back to empty exclusion when server returns empty page before reaching total
  const commonOnShortPage = await loadCommonUpstreamFieldNames({
    inputNodeIds: ['src_node'],
    isMigrate: true,
    pageSize: 100,
    fetchSchemaPage: ({ page }) =>
      page === 1
        ? { items: tables101.slice(0, 100), total: 101 }
        : { items: [], total: 101 },
  })
  assert.deepEqual(commonOnShortPage, [])
})

test('appendFieldNames preserves exact field names containing commas or semicolons while keeping manual batch split separate', () => {
  const script = `function process(record){
    record['last, first'] = 1;
    record['rank; band'] = 2;
    record['a，b'] = 3;
    return record;
  }`
  const extracted = extractFieldNamesFromScript(script)
  assert.deepEqual(extracted, ['last, first', 'rank; band', 'a，b'])

  const merged = appendFieldNames(['last, first'], extracted)
  assert.equal(merged.ok, true)
  assert.deepEqual(merged.added, ['rank; band', 'a，b'])
  assert.deepEqual(merged.skippedDuplicates, ['last, first'])
  assert.deepEqual(merged.list, ['last, first', 'rank; band', 'a，b'])

  const validation = validateNewFieldOrderList(merged.list)
  assert.deepEqual(validation, { valid: true, duplicates: [], hasEmpty: false })

  // Manual batch input path continues splitting by commas/semicolons/newlines
  const manualBatch = addFieldNames([], 'last, first; rank')
  assert.deepEqual(manualBatch.list, ['last', 'first', 'rank'])

  // Ensure index.tsx uses appendFieldNames directly instead of joining extracted names for splitting
  const indexContent = fs.readFileSync(
    path.join(__dirname, 'index.tsx'),
    'utf8',
  )
  assert.match(indexContent, /appendFieldNames\(items\.value,\s*newFields\)/)
  assert.doesNotMatch(
    indexContent,
    /addFieldNames\(items\.value,\s*newFields\.join/,
  )
})

test('extractFieldNamesFromScript conservatively keeps fields on conditional delete and supports re-assignment', () => {
  // Single-line if without braces
  assert.deepEqual(
    extractFieldNamesFromScript(`function process(record){
      record.score = 1;
      if (record.flag) delete record.score;
      return record;
    }`),
    ['score'],
  )

  // Multi-line if without braces
  assert.deepEqual(
    extractFieldNamesFromScript(`function process(record){
      record.score = 1
      if (record.flag)
        delete record.score
      return record
    }`),
    ['score'],
  )

  // Block if / else / short-circuit / ternary conditional deletes
  assert.deepEqual(
    extractFieldNamesFromScript(`function process(record){
      record.a = 1;
      record.b = 1;
      record.c = 1;
      record.d = 1;
      record.e = 1;
      if (record.flag) {
        delete record.a;
      } else delete record.b;
      record.flag && delete record.c;
      record.flag ? delete record.d : null;
      !record.flag ? null : delete record.e;
      return record;
    }`),
    ['a', 'b', 'c', 'd', 'e'],
  )

  // Top-level delete after an earlier conditional return is not guaranteed to run
  assert.deepEqual(
    extractFieldNamesFromScript(`function process(record){
      record.score = 1;
      if (record.flag) return record;
      delete record.score;
      return record;
    }`),
    ['score'],
  )

  // Unconditional delete followed by re-assignment keeps the field
  assert.deepEqual(
    extractFieldNamesFromScript(`function process(record){
      record.score = 1;
      delete record.score;
      if (record.flag) record.score = 2;
      return record;
    }`),
    ['score'],
  )

  // Unconditional top-level delete (even with helper function return & ASI newlines) still excludes field
  assert.deepEqual(
    extractFieldNamesFromScript(`function process(record){
      const helper = () => { return 1; };
      record.tmp_removed = helper()
      record.kept_col = 2
      delete record.tmp_removed
      return record
    }`),
    ['kept_col'],
  )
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
