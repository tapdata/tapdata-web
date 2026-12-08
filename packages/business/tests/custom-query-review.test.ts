import assert from 'node:assert/strict'
import test from 'node:test'
import {
  autoMappings,
  defaultQueryConfig,
  isCustomQueryResult,
  queryError,
  querySetupError,
  pendingMappings,
  type QueryItem,
} from '../src/views/verification/components/customQuery.ts'

function itemWithUnmatchedAmounts(): QueryItem {
  const snapshot = (names: string[]) => ({
    fingerprint: 'tested',
    columns: names.map((name) => ({ name, type: 'decimal' })),
    rows: [],
    rowCount: 1,
    hasMore: false,
  })
  const item: QueryItem = {
    source: { querySnapshot: snapshot(['count', 'total_amount']) },
    target: { querySnapshot: snapshot(['count', 'amount_sum']) },
    customQueryConfig: defaultQueryConfig(),
  }
  item.customQueryConfig!.mappings = autoMappings(item)
  return item
}

test('matching counts cannot silently exclude unmatched amount columns', () => {
  assert.equal(queryError(itemWithUnmatchedAmounts()), 'mappingInvalid')
})

test('users can explicitly ignore unmatched amounts or complete their mapping', () => {
  const item = itemWithUnmatchedAmounts()
  const mappings = item.customQueryConfig!.mappings
  for (const mapping of mappings.slice(1)) mapping.role = 'ignore'
  assert.equal(queryError(item), undefined)
  mappings.splice(1, 2, {
    source: 'total_amount',
    target: 'amount_sum',
    role: 'compare',
  })
  assert.equal(queryError(item), undefined)
})

test('historical custom query batches use the legacy result view', () => {
  assert.equal(isCustomQueryResult('custom_query', {}, []), false)
  assert.equal(
    isCustomQueryResult('custom_query', {}, [{ differenceType: undefined }]),
    false,
  )
})

test('query summaries are selected from batch stats or typed differences', () => {
  for (const stats of [
    { sourceQuery: { status: 'running' } },
    { targetQuery: { status: 'error' } },
  ]) {
    assert.equal(isCustomQueryResult('custom_query', stats), true)
    assert.equal(isCustomQueryResult('field', stats), false)
  }
  assert.equal(
    isCustomQueryResult('custom_query', {}, [
      { differenceType: 'VALUE_MISMATCH' },
    ]),
    true,
  )
})

test('pending mappings include incomplete pairs and deleted output mappings', () => {
  const item = itemWithUnmatchedAmounts()
  assert.equal(pendingMappings(item), 2)
  item.customQueryConfig!.mappings[1].role = 'ignore'
  assert.equal(pendingMappings(item), 1)
  item.customQueryConfig!.mappings.pop()
  assert.equal(pendingMappings(item), 1)
  assert.equal(queryError(item), 'mappingInvalid')
  item.customQueryConfig!.mappings.push({
    target: 'amount_sum',
    role: 'ignore',
  })
  assert.equal(pendingMappings(item), 0)
  assert.equal(queryError(item), undefined)
})

test('setup guidance follows connection, query, collection and per-side tests', () => {
  const item: QueryItem = {
    source: {},
    target: {},
    customQueryConfig: defaultQueryConfig(),
  }
  assert.equal(querySetupError(item), 'connectionRequired')
  for (const side of ['source', 'target'] as const) {
    item[side].connectionId = side
    item[side].customQuery = 'select 1'
  }
  item.source.customQuery = ' '
  assert.equal(querySetupError(item), 'queryRequired')
  item.source.customQuery = '[]'
  item.source.queryKind = 'mongoPipeline'
  assert.equal(querySetupError(item), 'collectionRequired')
  item.source.table = 'orders'
  assert.equal(querySetupError(item), 'sourceTestRequired')
  const tested = itemWithUnmatchedAmounts()
  item.source.querySnapshot = tested.source.querySnapshot
  assert.equal(querySetupError(item), 'targetTestRequired')
  item.target.querySnapshot = tested.target.querySnapshot
  item.customQueryConfig!.mappings = autoMappings(item)
  assert.equal(querySetupError(item), undefined)
  assert.equal(queryError(item), 'mappingInvalid')
})
