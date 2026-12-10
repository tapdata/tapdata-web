export function normalizeFieldOrderList(value) {
  if (!Array.isArray(value)) {
    return []
  }
  return value.map((item) => (typeof item === 'string' ? item : ''))
}

export function validateNewFieldOrderList(value) {
  if (value === null || value === undefined) {
    return { valid: true, duplicates: [], hasEmpty: false }
  }
  if (!Array.isArray(value)) {
    return { valid: false, duplicates: [], hasEmpty: true }
  }
  if (value.length === 0) {
    return { valid: true, duplicates: [], hasEmpty: false }
  }

  const seen = new Set()
  const duplicateSet = new Set()
  let hasEmpty = false

  for (const raw of value) {
    if (typeof raw !== 'string') {
      hasEmpty = true
      continue
    }
    const trimmed = raw.trim()
    if (!trimmed) {
      hasEmpty = true
      continue
    }
    if (seen.has(trimmed)) {
      duplicateSet.add(trimmed)
    } else {
      seen.add(trimmed)
    }
  }

  const duplicates = Array.from(duplicateSet)
  return {
    valid: !hasEmpty && duplicates.length === 0,
    duplicates,
    hasEmpty,
  }
}

export function addFieldName(list, rawName) {
  const current = normalizeFieldOrderList(list)
  const trimmed = typeof rawName === 'string' ? rawName.trim() : ''
  if (!trimmed) {
    return { ok: false, reason: 'empty', fieldName: '', list: current }
  }
  const exists = current.some((item) => item.trim() === trimmed)
  if (exists) {
    return {
      ok: false,
      reason: 'duplicate',
      fieldName: trimmed,
      list: current,
    }
  }
  return {
    ok: true,
    reason: null,
    fieldName: trimmed,
    list: [...current, trimmed],
  }
}

export function updateFieldName(list, index, rawName) {
  const current = normalizeFieldOrderList(list)
  if (index < 0 || index >= current.length) {
    return current
  }
  const next = [...current]
  next[index] = typeof rawName === 'string' ? rawName.trim() : ''
  return next
}

export function removeFieldAt(list, index) {
  const current = normalizeFieldOrderList(list)
  if (index < 0 || index >= current.length) {
    return current
  }
  return current.filter((_, idx) => idx !== index)
}

export function moveField(list, fromIndex, toIndex) {
  const current = normalizeFieldOrderList(list)
  if (
    fromIndex < 0 ||
    fromIndex >= current.length ||
    toIndex < 0 ||
    toIndex >= current.length ||
    fromIndex === toIndex
  ) {
    return current
  }
  const next = [...current]
  const [moved] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, moved)
  return next
}
