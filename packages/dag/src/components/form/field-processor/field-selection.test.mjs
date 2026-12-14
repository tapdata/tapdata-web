import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FIELD_VIEW_MODES,
  filterFieldsByViewAndSearch,
  getCheckedSelectionSummary,
  getFieldViewCounts,
  normalizeFieldViewMode,
  pruneCheckedFieldNames,
} from './field-selection.mjs'

test('getFieldViewCounts counts total, visible, and masked rows accurately', () => {
  const rows = [
    { sourceFieldName: 'id', targetFieldName: 'id', isShow: true },
    { sourceFieldName: 'name', targetFieldName: 'name', isShow: false },
    { sourceFieldName: 'email', targetFieldName: 'email', isShow: true },
  ]

  assert.deepEqual(getFieldViewCounts(rows), {
    total: 3,
    visible: 2,
    masked: 1,
  })
  assert.deepEqual(getFieldViewCounts([]), {
    total: 0,
    visible: 0,
    masked: 0,
  })
})

test('filterFieldsByViewAndSearch filters by view mode and search across 320+ fields', () => {
  const rows = Array.from({ length: 320 }, (_, i) => ({
    sourceFieldName: i === 12 ? 'txn_amount' : `col_${i + 1}`,
    targetFieldName: i === 12 ? 'transaction_amount' : `col_${i + 1}`,
    isShow: i < 7 || i === 12,
  }))
  const checked = new Set(['col_1', 'txn_amount', 'col_250'])

  const visibleOnly = filterFieldsByViewAndSearch(rows, {
    viewMode: FIELD_VIEW_MODES.VISIBLE,
  })
  assert.equal(visibleOnly.length, 8)
  assert.ok(visibleOnly.every((row) => row.isShow))

  const maskedOnly = filterFieldsByViewAndSearch(rows, {
    viewMode: FIELD_VIEW_MODES.MASKED,
  })
  assert.equal(maskedOnly.length, 312)
  assert.ok(maskedOnly.every((row) => !row.isShow))

  const visibleAndSearched = filterFieldsByViewAndSearch(rows, {
    viewMode: FIELD_VIEW_MODES.VISIBLE,
    search: 'TRANSACTION',
  })
  assert.deepEqual(
    visibleAndSearched.map((r) => r.sourceFieldName),
    ['txn_amount'],
  )

  const checkedOnly = filterFieldsByViewAndSearch(rows, {
    viewMode: FIELD_VIEW_MODES.CHECKED,
    checkedFieldNames: checked,
  })
  assert.deepEqual(
    checkedOnly.map((r) => r.sourceFieldName),
    ['col_1', 'txn_amount', 'col_250'],
  )
})

test('getCheckedSelectionSummary reports cross-search hidden checked counts', () => {
  const allRows = [
    {
      sourceFieldName: 'player_id',
      targetFieldName: 'player_id',
      isShow: true,
    },
    { sourceFieldName: 'txn_id', targetFieldName: 'txn_id', isShow: true },
    {
      sourceFieldName: 'gaming_date',
      targetFieldName: 'gaming_date',
      isShow: false,
    },
    {
      sourceFieldName: 'extra_col',
      targetFieldName: 'extra_col',
      isShow: true,
    },
  ]
  const visibleRows = [allRows[1]]
  const checked = new Set(['player_id', 'txn_id', 'gaming_date'])

  const summary = getCheckedSelectionSummary(allRows, visibleRows, checked)
  assert.equal(summary.totalChecked, 3)
  assert.equal(summary.visibleChecked, 1)
  assert.equal(summary.hiddenChecked, 2)
  assert.deepEqual(
    summary.visibleCheckedRows.map((r) => r.sourceFieldName),
    ['txn_id'],
  )
})

test('normalizeFieldViewMode falls back from checked view when disabled or empty, keeping visible/masked in readonly', () => {
  assert.equal(
    normalizeFieldViewMode(FIELD_VIEW_MODES.CHECKED, {
      disabled: true,
      totalChecked: 3,
    }),
    FIELD_VIEW_MODES.ALL,
  )
  assert.equal(
    normalizeFieldViewMode(FIELD_VIEW_MODES.CHECKED, {
      disabled: false,
      totalChecked: 0,
    }),
    FIELD_VIEW_MODES.ALL,
  )
  assert.equal(
    normalizeFieldViewMode(FIELD_VIEW_MODES.CHECKED, {
      disabled: false,
      totalChecked: 2,
    }),
    FIELD_VIEW_MODES.CHECKED,
  )
  assert.equal(
    normalizeFieldViewMode(FIELD_VIEW_MODES.VISIBLE, {
      disabled: true,
      totalChecked: 0,
    }),
    FIELD_VIEW_MODES.VISIBLE,
  )
  assert.equal(
    normalizeFieldViewMode(FIELD_VIEW_MODES.MASKED, {
      disabled: true,
      totalChecked: 0,
    }),
    FIELD_VIEW_MODES.MASKED,
  )
})

test('pruneCheckedFieldNames drops fields absent from current table', () => {
  const rows = [
    { sourceFieldName: 'a', targetFieldName: 'a', isShow: true },
    { sourceFieldName: 'b', targetFieldName: 'b', isShow: true },
  ]
  const pruned = pruneCheckedFieldNames(rows, new Set(['a', 'missing']))
  assert.deepEqual(Array.from(pruned), ['a'])
})
