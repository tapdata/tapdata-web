export const FIELD_VIEW_MODES = {
  ALL: 'all',
  VISIBLE: 'visible',
  MASKED: 'masked',
  CHECKED: 'checked',
}

export function getFieldViewCounts(rows = []) {
  let visible = 0
  for (const row of rows) {
    if (row?.isShow) visible += 1
  }
  const total = rows.length
  return {
    total,
    visible,
    masked: total - visible,
  }
}

export function filterFieldsByViewAndSearch(
  rows = [],
  { viewMode = FIELD_VIEW_MODES.ALL, search = '', checkedFieldNames } = {},
) {
  const normalizedSearch = String(search || '')
    .trim()
    .toLowerCase()

  return rows.filter((row) => {
    if (viewMode === FIELD_VIEW_MODES.VISIBLE && !row.isShow) return false
    if (viewMode === FIELD_VIEW_MODES.MASKED && row.isShow) return false
    if (
      viewMode === FIELD_VIEW_MODES.CHECKED &&
      !checkedFieldNames?.has(row.sourceFieldName)
    ) {
      return false
    }

    if (normalizedSearch) {
      const text = `${row.sourceFieldName || ''}${row.targetFieldName || ''}`
      return text.toLowerCase().includes(normalizedSearch)
    }

    return true
  })
}

export function getCheckedSelectionSummary(
  allRows = [],
  visibleRows = [],
  checkedFieldNames,
) {
  const checkedSet = checkedFieldNames || new Set()
  if (checkedSet.size === 0 || allRows.length === 0) {
    return {
      allCheckedRows: [],
      visibleCheckedRows: [],
      totalChecked: 0,
      visibleChecked: 0,
      hiddenChecked: 0,
    }
  }

  const allCheckedRows = allRows.filter((row) =>
    checkedSet.has(row.sourceFieldName),
  )
  const visibleCheckedRows = visibleRows.filter((row) =>
    checkedSet.has(row.sourceFieldName),
  )

  const totalChecked = allCheckedRows.length
  const visibleChecked = visibleCheckedRows.length

  return {
    allCheckedRows,
    visibleCheckedRows,
    totalChecked,
    visibleChecked,
    hiddenChecked: Math.max(totalChecked - visibleChecked, 0),
  }
}

export function normalizeFieldViewMode(
  viewMode,
  { disabled = false, totalChecked = 0 } = {},
) {
  if (
    viewMode === FIELD_VIEW_MODES.CHECKED &&
    (disabled || totalChecked === 0)
  ) {
    return FIELD_VIEW_MODES.ALL
  }
  return viewMode || FIELD_VIEW_MODES.ALL
}

export function pruneCheckedFieldNames(rows = [], checkedFieldNames) {
  if (!checkedFieldNames || checkedFieldNames.size === 0) {
    return new Set()
  }
  const existingNames = new Set(rows.map((row) => row.sourceFieldName))
  const next = new Set()
  for (const name of checkedFieldNames) {
    if (existingNames.has(name)) {
      next.add(name)
    }
  }
  return next
}
