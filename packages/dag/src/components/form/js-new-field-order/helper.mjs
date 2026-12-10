const RECORD_PREFIX_RE = /^record\.(.+)$/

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

export function parseFieldInput(rawInput) {
  if (typeof rawInput !== 'string') {
    return []
  }
  return rawInput
    .split(/[,，;\n\r]+/)
    .map((part) => part.trim())
    .filter(Boolean)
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

export function addFieldNames(list, rawInput) {
  const current = normalizeFieldOrderList(list)
  const parsed = parseFieldInput(rawInput)
  if (parsed.length === 0) {
    return {
      ok: false,
      reason: 'empty',
      fieldName: '',
      added: [],
      skippedDuplicates: [],
      list: current,
    }
  }
  if (parsed.length === 1) {
    const single = addFieldName(current, parsed[0])
    return {
      ...single,
      added: single.ok ? [single.fieldName] : [],
      skippedDuplicates:
        single.reason === 'duplicate' ? [single.fieldName] : [],
    }
  }

  const seen = new Set(current.map((item) => item.trim()).filter(Boolean))
  const next = [...current]
  const added = []
  const skippedDuplicates = []

  for (const name of parsed) {
    if (seen.has(name)) {
      if (!skippedDuplicates.includes(name)) {
        skippedDuplicates.push(name)
      }
      continue
    }
    seen.add(name)
    next.push(name)
    added.push(name)
  }

  if (added.length === 0) {
    return {
      ok: false,
      reason: 'duplicate',
      fieldName: skippedDuplicates[0] || parsed[0],
      added,
      skippedDuplicates,
      list: current,
    }
  }

  return {
    ok: true,
    reason: null,
    fieldName: added[0],
    added,
    skippedDuplicates,
    list: next,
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

export function hasRecordPrefix(name) {
  return typeof name === 'string' && RECORD_PREFIX_RE.test(name.trim())
}

export function stripRecordPrefix(name) {
  if (typeof name !== 'string') {
    return ''
  }
  const trimmed = name.trim()
  const match = trimmed.match(RECORD_PREFIX_RE)
  return match ? match[1].trim() : trimmed
}

export function stripRecordPrefixInList(list) {
  const current = normalizeFieldOrderList(list)
  const seen = new Set()
  const next = []
  for (const item of current) {
    const cleaned = stripRecordPrefix(item)
    if (!cleaned || seen.has(cleaned)) {
      continue
    }
    seen.add(cleaned)
    next.push(cleaned)
  }
  return next
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function extractFieldNamesFromScript(script) {
  if (typeof script !== 'string' || !script.trim()) {
    return []
  }
  const cleaned = script
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n\r]*/g, ' ')

  const paramMatch = cleaned.match(
    /function\s+process\s*\(\s*([A-Za-z_$][\w$]*)/,
  )
  const targetVar = paramMatch ? paramMatch[1] : 'record'
  const escapedVar = escapeRegExp(targetVar)

  // Match top-level assignments on record: record.field = ... or record['field'] = ...
  const assignRe = new RegExp(
    `\\b${escapedVar}(?:\\.([A-Za-z_$][\\w$]*)|\\[\\s*['"]([^'"\\n\\r]+)['"]\\s*\\])\\s*=(?!=)`,
    'g',
  )

  const seen = new Set()
  const result = []
  let match
  while ((match = assignRe.exec(cleaned)) !== null) {
    const name = (match[1] || match[2] || '').trim()
    if (!name || seen.has(name)) {
      continue
    }
    seen.add(name)
    result.push(name)
  }
  return result
}
