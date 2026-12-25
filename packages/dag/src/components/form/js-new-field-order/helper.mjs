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

export function appendFieldNames(list, names) {
  const current = normalizeFieldOrderList(list)
  const candidates = (Array.isArray(names) ? names : [])
    .map((name) => (typeof name === 'string' ? name.trim() : ''))
    .filter(Boolean)

  if (candidates.length === 0) {
    return {
      ok: false,
      reason: 'empty',
      fieldName: '',
      added: [],
      skippedDuplicates: [],
      list: current,
    }
  }

  const seen = new Set(current.map((item) => item.trim()).filter(Boolean))
  const next = [...current]
  const added = []
  const skippedDuplicates = []

  for (const name of candidates) {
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
      fieldName: skippedDuplicates[0] || candidates[0],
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

export function addFieldNames(list, rawInput) {
  return appendFieldNames(list, parseFieldInput(rawInput))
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
  return str.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
}

const FIELD_IDENTIFIER = /[$_\p{ID_Start}][$\u200C\u200D\p{ID_Continue}]*/u
  .source
const OBJECT_FIELD = new RegExp(`^(${FIELD_IDENTIFIER})\\s*(?::|$)`, 'u')

const STRING_ESCAPES = {
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
  0: '\0',
}

// Decode static keys without executing any part of the user's script.
function decodeStaticString(raw) {
  return raw.replaceAll(
    /\\(u\{[\da-fA-F]+\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|\r\n|[\s\S])/g,
    (match, escape) => {
      if (/^[\r\n\u2028\u2029]/.test(escape)) return ''
      if (escape.length === 1) return STRING_ESCAPES[escape] ?? escape
      const hex = escape[1] === '{' ? escape.slice(2, -1) : escape.slice(1)
      const point = Number.parseInt(hex, 16)
      return point <= 0x10ffff ? String.fromCodePoint(point) : match
    },
  )
}

function stripCommentsAndMaskStrings(code) {
  const strings = []
  let out = ''
  const len = code.length
  let i = 0

  while (i < len) {
    const ch = code[i]
    const next = code[i + 1]

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2
      while (i < len && code[i] !== '\n' && code[i] !== '\r') {
        i++
      }
      out += ' '
      continue
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2
      while (i < len && (code[i] !== '*' || code[i + 1] !== '/')) {
        if (code[i] === '\n' || code[i] === '\r') {
          out += code[i]
        }
        i++
      }
      i += 2
      out += ' '
      continue
    }

    // Regex literal (avoid quotes/slashes inside /.../ breaking string scanning)
    if (ch === '/' && next !== '/' && next !== '*') {
      const prevNonSpace = out.trimEnd().slice(-1)
      const prevWordMatch = out.trimEnd().match(/([A-Z_$][\w$]*)$/i)
      const prevWord = prevWordMatch ? prevWordMatch[1] : ''
      const canStartRegex =
        !prevNonSpace ||
        '=(:,;![{?&|+-*~^%<>'.includes(prevNonSpace) ||
        prevWord === 'return' ||
        prevWord === 'case' ||
        prevWord === 'typeof'
      if (canStartRegex) {
        let j = i + 1
        let inClass = false
        let closed = false
        while (j < len && code[j] !== '\n' && code[j] !== '\r') {
          if (code[j] === '\\' && j + 1 < len) {
            j += 2
            continue
          }
          if (code[j] === '[') {
            inClass = true
          } else if (code[j] === ']') {
            inClass = false
          } else if (code[j] === '/' && !inClass) {
            closed = true
            j++
            while (j < len && /[a-z]/i.test(code[j])) j++
            break
          }
          j++
        }
        if (closed) {
          out += ' __REGEX__ '
          i = j
          continue
        }
      }
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch
      i++
      let val = ''
      while (i < len && code[i] !== quote) {
        if (code[i] === '\\' && i + 1 < len) {
          val += code.slice(i, i + 2)
          i += 2
        } else {
          val += code[i]
          i++
        }
      }
      i++ // closing quote
      const idx = strings.length
      strings.push(decodeStaticString(val))
      out += ` __STR_${idx}__ `
      continue
    }

    // Template literal
    if (ch === '`') {
      i++
      let val = ''
      let hasInterpolation = false
      let depth = 0
      while (i < len) {
        if (code[i] === '\\' && i + 1 < len) {
          val += code.slice(i, i + 2)
          i += 2
          continue
        }
        if (code[i] === '$' && code[i + 1] === '{') {
          hasInterpolation = true
          depth++
          i += 2
          continue
        }
        if (depth > 0) {
          if (code[i] === '{') depth++
          else if (code[i] === '}') depth--
          i++
          continue
        }
        if (code[i] === '`') {
          i++
          break
        }
        val += code[i]
        i++
      }
      if (!hasInterpolation) {
        const idx = strings.length
        strings.push(decodeStaticString(val))
        out += ` __STR_${idx}__ `
      } else {
        out += ' __TPL__ '
      }
      continue
    }

    out += ch
    i++
  }

  return { masked: out, strings }
}

function findMatchingOpenDelimiter(str, closeIdx, openChar, closeChar, minIdx) {
  let depth = 0
  for (let i = closeIdx; i >= minIdx; i--) {
    if (str[i] === closeChar) depth++
    else if (str[i] === openChar) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function findMainExecutionBody(masked) {
  const fnMatch = /\bfunction\s+process\s*\(/.exec(masked)
  if (!fnMatch) {
    return { start: 0, end: masked.length }
  }
  const openParen = fnMatch.index + fnMatch[0].length - 1
  const closeParen = findMatchingDelimiter(masked, openParen, '(', ')')
  if (closeParen < 0) {
    return null
  }
  let i = closeParen + 1
  while (i < masked.length && /\s/.test(masked[i])) i++
  if (masked[i] !== '{') {
    return null
  }
  const closeBrace = findMatchingDelimiter(masked, i, '{', '}')
  if (closeBrace < 0) {
    return null
  }
  return { start: i + 1, end: closeBrace }
}

const CONTROL_PAREN_KEYWORDS = new Set(['if', 'for', 'while', 'with', 'catch'])
const CONTINUATION_KEYWORDS = new Set([
  'if',
  'else',
  'do',
  'try',
  'catch',
  'finally',
  'return',
  'throw',
  'case',
  'default',
  'yield',
  'await',
  'void',
  'typeof',
  'in',
  'of',
  'instanceof',
  'new',
])
const CONTINUATION_PREV_CHARS = '?:&|,=([{+!~*/%^<>-'

function isIdentChar(ch) {
  return Boolean(ch) && /[\w$]/.test(ch)
}

function getPrecedingWord(str, endExclusive, minIdx) {
  let end = endExclusive - 1
  while (end >= minIdx && /\s/.test(str[end])) end--
  if (end < minIdx || !isIdentChar(str[end])) return ''
  let start = end
  while (start > minIdx && isIdentChar(str[start - 1])) start--
  return str.slice(start, end + 1)
}

function isUnconditionalDeleteStatement(masked, deleteIdx, body) {
  if (!body || deleteIdx < body.start || deleteIdx >= body.end) {
    return false
  }

  let brace = 0
  let paren = 0
  let bracket = 0
  let hasEarlierReturn = false

  let i = body.start
  while (i < deleteIdx) {
    const ch = masked[i]

    // Skip nested function declaration/expression bodies so their inner return does not count as early return
    if (
      ch === 'f' &&
      masked.startsWith('function', i) &&
      !isIdentChar(masked[i - 1]) &&
      !isIdentChar(masked[i + 8])
    ) {
      let j = i + 8
      while (j < body.end && /[\s\w$*]/i.test(masked[j])) j++
      if (masked[j] === '(') {
        const closeParen = findMatchingDelimiter(masked, j, '(', ')')
        if (closeParen >= 0 && closeParen < body.end) {
          let k = closeParen + 1
          while (k < body.end && /\s/.test(masked[k])) k++
          if (masked[k] === '{') {
            const closeBrace = findMatchingDelimiter(masked, k, '{', '}')
            if (closeBrace < 0) return false
            if (deleteIdx > k && deleteIdx < closeBrace) return false
            if (closeBrace < deleteIdx) {
              i = closeBrace + 1
              continue
            }
          }
        }
      }
    }

    // Skip arrow function block bodies: => { ... }
    if (ch === '=' && masked[i + 1] === '>') {
      let k = i + 2
      while (k < body.end && /\s/.test(masked[k])) k++
      if (masked[k] === '{') {
        const closeBrace = findMatchingDelimiter(masked, k, '{', '}')
        if (closeBrace < 0) return false
        if (deleteIdx > k && deleteIdx < closeBrace) return false
        if (closeBrace < deleteIdx) {
          i = closeBrace + 1
          continue
        }
      }
    }

    // Detect early return in main execution body (including inside if/for/try blocks)
    if (
      ch === 'r' &&
      masked.startsWith('return', i) &&
      !isIdentChar(masked[i - 1]) &&
      !isIdentChar(masked[i + 6])
    ) {
      let prev = i - 1
      while (prev >= body.start && /\s/.test(masked[prev])) prev--
      if (prev < body.start || masked[prev] !== '.') {
        hasEarlierReturn = true
      }
    }

    if (ch === '{') brace++
    else if (ch === '}') brace--
    else if (ch === '(') paren++
    else if (ch === ')') paren--
    else if (ch === '[') bracket++
    else if (ch === ']') bracket--

    if (brace < 0 || paren < 0 || bracket < 0) {
      return false
    }
    i++
  }

  if (brace !== 0 || paren !== 0 || bracket !== 0 || hasEarlierReturn) {
    return false
  }

  let prevIdx = deleteIdx - 1
  while (prevIdx >= body.start && /\s/.test(masked[prevIdx])) prevIdx--
  if (prevIdx < body.start) {
    return true
  }

  const between = masked.slice(prevIdx + 1, deleteIdx)
  const hasNewline = /[\r\n]/.test(between)
  const prevChar = masked[prevIdx]

  if (prevChar === ';' || prevChar === '}') {
    return true
  }

  if (prevChar === ')') {
    const openParen = findMatchingOpenDelimiter(
      masked,
      prevIdx,
      '(',
      ')',
      body.start,
    )
    if (openParen < 0) {
      return false
    }
    const keyword = getPrecedingWord(masked, openParen, body.start)
    if (CONTROL_PAREN_KEYWORDS.has(keyword)) {
      return false
    }
    return hasNewline
  }

  if (!hasNewline) {
    return false
  }

  if (CONTINUATION_PREV_CHARS.includes(prevChar)) {
    return false
  }

  const prevWord = getPrecedingWord(masked, prevIdx + 1, body.start)
  if (prevWord && CONTINUATION_KEYWORDS.has(prevWord)) {
    return false
  }

  return true
}

function extractTableFieldSet(table) {
  const rawFields = Array.isArray(table)
    ? table
    : Array.isArray(table?.fields)
      ? table.fields
      : null
  if (!rawFields) {
    return null
  }
  const fieldSet = new Set()
  for (const field of rawFields) {
    if (typeof field === 'string') {
      const trimmed = field.trim()
      if (trimmed) fieldSet.add(trimmed)
    } else if (field && typeof field === 'object' && !field.is_deleted) {
      const name = (field.field_name || field.fieldName || '').trim()
      if (name) fieldSet.add(name)
    }
  }
  return fieldSet
}

function findMatchingDelimiter(str, openIdx, openChar, closeChar) {
  let depth = 0
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === openChar) depth++
    else if (str[i] === closeChar) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

function splitTopLevelArgs(content) {
  const parts = []
  let start = 0
  let brace = 0
  let paren = 0
  let bracket = 0

  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === '{') brace++
    else if (ch === '}') brace = Math.max(0, brace - 1)
    else if (ch === '(') paren++
    else if (ch === ')') paren = Math.max(0, paren - 1)
    else if (ch === '[') bracket++
    else if (ch === ']') bracket = Math.max(0, bracket - 1)
    else if (ch === ',' && brace === 0 && paren === 0 && bracket === 0) {
      parts.push({ text: content.slice(start, i), offset: start })
      start = i + 1
    }
  }
  parts.push({ text: content.slice(start), offset: start })
  return parts
}

function extractTopLevelObjectKeys(objBody, baseOffset, strings) {
  const keys = []
  const entries = splitTopLevelArgs(objBody)
  for (const entry of entries) {
    const trimmed = entry.text.trim()
    if (!trimmed || trimmed.startsWith('...')) {
      continue
    }
    // Computed key [expr]: value -> skip unless static string token
    const computedStr = trimmed.match(/^\[\s*__STR_(\d+)__\s*\]\s*:/)
    if (computedStr) {
      const name = (strings[Number(computedStr[1])] || '').trim()
      if (name) keys.push({ pos: baseOffset + entry.offset, name })
      continue
    }
    // Quoted key: __STR_0__ : value
    const quoted = trimmed.match(/^__STR_(\d+)__\s*:/)
    if (quoted) {
      const name = (strings[Number(quoted[1])] || '').trim()
      if (name) keys.push({ pos: baseOffset + entry.offset, name })
      continue
    }
    // Identifier key: foo: value  OR shorthand property: foo
    const identKey = trimmed.match(OBJECT_FIELD)
    if (identKey) {
      const name = identKey[1]
      if (name !== 'get' && name !== 'set' && name !== 'async') {
        keys.push({ pos: baseOffset + entry.offset, name })
      }
    }
  }
  return keys
}

function collectTargetVariables(masked) {
  const paramMatch = masked.match(
    /\bfunction\s+process\s*\(\s*([A-Za-z_$][\w$]*)/,
  )
  const vars = new Set([paramMatch ? paramMatch[1] : 'record'])

  // Track simple aliases like: const row = record; let r = row;
  let changed = true
  while (changed) {
    changed = false
    const pattern = Array.from(vars).map(escapeRegExp).join('|')
    const aliasRe = new RegExp(
      `\\b(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*(?:${pattern})\\b(?!\\s*[.\\[])`,
      'g',
    )
    let m
    while ((m = aliasRe.exec(masked)) !== null) {
      if (!vars.has(m[1])) {
        vars.add(m[1])
        changed = true
      }
    }
  }
  return vars
}

export function extractFieldNamesFromDeclareScript(declareScript) {
  if (typeof declareScript !== 'string' || !declareScript.trim()) {
    return []
  }
  const { masked, strings } = stripCommentsAndMaskStrings(declareScript)
  const re = /\bTapModelDeclare\s*\.\s*addField\s*\([^,]+,\s*__STR_(\d+)__/g
  const seen = new Set()
  const result = []
  let m
  while ((m = re.exec(masked)) !== null) {
    const name = (strings[Number(m[1])] || '').trim()
    if (name && !seen.has(name)) {
      seen.add(name)
      result.push(name)
    }
  }
  return result
}

export function extractFieldNamesFromScript(script, declareScript = '') {
  const events = []
  const deletePositions = new Map()

  if (typeof script === 'string' && script.trim()) {
    const { masked, strings } = stripCommentsAndMaskStrings(script)
    const targetVars = collectTargetVariables(masked)
    const varPattern = Array.from(targetVars).map(escapeRegExp).join('|')

    // 1. Direct dot assignment: record.field = value (not ==, ===, =>, +=, -=, etc. and not foo.record.field)
    const dotAssignRe = new RegExp(
      `(?<!\\.)\\b(?:${varPattern})\\s*\\.\\s*(${FIELD_IDENTIFIER})\\s*=(?![=>])`,
      'gu',
    )
    let m
    while ((m = dotAssignRe.exec(masked)) !== null) {
      events.push({ pos: m.index, name: m[1].trim() })
    }

    // 2. Bracket static string assignment: record['field'] = value
    const bracketAssignRe = new RegExp(
      `(?<!\\.)\\b(?:${varPattern})\\s*\\[\\s*__STR_(\\d+)__\\s*\\]\\s*=(?![=>])`,
      'g',
    )
    while ((m = bracketAssignRe.exec(masked)) !== null) {
      const name = (strings[Number(m[1])] || '').trim()
      if (name) {
        events.push({ pos: m.index, name })
      }
    }

    // 3. Object.assign(record, { ... }, ...)
    const assignCallRe = /\bObject\s*\.\s*assign\s*\(/g
    while ((m = assignCallRe.exec(masked)) !== null) {
      const openParen = m.index + m[0].length - 1
      const closeParen = findMatchingDelimiter(masked, openParen, '(', ')')
      if (closeParen < 0) continue
      const inner = masked.slice(openParen + 1, closeParen)
      const args = splitTopLevelArgs(inner)
      if (args.length < 2) continue
      const firstArg = args[0].text.trim()
      if (!targetVars.has(firstArg)) continue
      for (let idx = 1; idx < args.length; idx++) {
        const argText = args[idx].text.trim()
        if (argText.startsWith('{') && argText.endsWith('}')) {
          const objBody = argText.slice(1, -1)
          const extracted = extractTopLevelObjectKeys(
            objBody,
            openParen + 1 + args[idx].offset,
            strings,
          )
          events.push(...extracted)
        }
      }
    }

    // 4. return { ...record, cf39: 1, ... }
    const returnObjRe = /\breturn\s*\{/g
    while ((m = returnObjRe.exec(masked)) !== null) {
      const openBrace = m.index + m[0].length - 1
      const closeBrace = findMatchingDelimiter(masked, openBrace, '{', '}')
      if (closeBrace < 0) continue
      const objBody = masked.slice(openBrace + 1, closeBrace)
      const entries = splitTopLevelArgs(objBody)
      const spreadsTarget = entries.some((entry) => {
        const t = entry.text.trim()
        if (!t.startsWith('...')) return false
        return targetVars.has(t.slice(3).trim())
      })
      if (!spreadsTarget) continue
      events.push(...extractTopLevelObjectKeys(objBody, openBrace + 1, strings))
    }

    // 5. Object.defineProperty(record, 'field', ...)
    const definePropRe = new RegExp(
      `\\bObject\\s*\\.\\s*defineProperty\\s*\\(\\s*(?:${varPattern})\\s*,\\s*__STR_(\\d+)__`,
      'g',
    )
    while ((m = definePropRe.exec(masked)) !== null) {
      const name = (strings[Number(m[1])] || '').trim()
      if (name) {
        events.push({ pos: m.index, name })
      }
    }

    // 6. Track unconditional delete record.field / delete record['field']
    const mainBody = findMainExecutionBody(masked)
    const deleteRe = new RegExp(
      `\\bdelete\\s+(?:${varPattern})\\s*(?:\\.\\s*(${FIELD_IDENTIFIER})|\\[\\s*__STR_(\\d+)__\\s*\\])`,
      'gu',
    )
    while ((m = deleteRe.exec(masked)) !== null) {
      // A longer member path deletes a child, leaving the top-level field intact.
      if (/^\s*(?:\??\.|\[)/.test(masked.slice(deleteRe.lastIndex))) continue
      if (!isUnconditionalDeleteStatement(masked, m.index, mainBody)) {
        continue
      }
      const name = (
        m[1] ||
        (m[2] !== undefined ? strings[Number(m[2])] : '') ||
        ''
      ).trim()
      if (name) {
        deletePositions.set(
          name,
          Math.max(deletePositions.get(name) ?? -1, m.index),
        )
      }
    }
  }

  events.sort((a, b) => a.pos - b.pos)

  // Compute last assignment position per field to drop fields unconditionally deleted afterwards
  const lastAssignPos = new Map()
  for (const ev of events) {
    lastAssignPos.set(
      ev.name,
      Math.max(lastAssignPos.get(ev.name) ?? -1, ev.pos),
    )
  }

  const seen = new Set()
  const result = []
  for (const ev of events) {
    if (!ev.name || seen.has(ev.name)) continue
    const delPos = deletePositions.get(ev.name)
    if (delPos !== undefined && delPos > (lastAssignPos.get(ev.name) ?? -1)) {
      continue
    }
    seen.add(ev.name)
    result.push(ev.name)
  }

  // Append explicitly declared fields from declareScript (e.g. TapModelDeclare.addField)
  for (const name of extractFieldNamesFromDeclareScript(declareScript)) {
    if (!seen.has(name)) {
      seen.add(name)
      result.push(name)
    }
  }

  return result
}

export function computeCommonInputFieldNames(tables) {
  if (!Array.isArray(tables) || tables.length === 0) {
    return []
  }

  let common = null
  for (const table of tables) {
    const fieldSet = extractTableFieldSet(table)
    if (!fieldSet || fieldSet.size === 0) {
      return []
    }
    if (common === null) {
      common = Array.from(fieldSet)
    } else {
      common = common.filter((name) => fieldSet.has(name))
      if (common.length === 0) {
        return []
      }
    }
  }
  return common || []
}

export async function loadCommonUpstreamFieldNames({
  inputNodeIds,
  isMigrate,
  fetchSchemaPage,
  fetchSchema,
  pageSize = 100,
  maxPages = 100,
}) {
  const validIds = Array.isArray(inputNodeIds)
    ? inputNodeIds.filter((id) => typeof id === 'string' && Boolean(id))
    : []
  if (validIds.length === 0) {
    return []
  }

  let common = null
  let seenAnyTable = false

  const intersectTable = (table) => {
    const fieldSet = extractTableFieldSet(table)
    if (!fieldSet || fieldSet.size === 0) {
      common = []
      return false
    }
    seenAnyTable = true
    if (common === null) {
      common = Array.from(fieldSet)
    } else {
      common = common.filter((name) => fieldSet.has(name))
      if (common.length === 0) {
        return false
      }
    }
    return true
  }

  try {
    for (const inputNodeId of validIds) {
      if (isMigrate) {
        if (typeof fetchSchemaPage !== 'function') {
          return []
        }
        let page = 1
        let fetched = 0
        let expectedTotal = null

        while (true) {
          const result = await fetchSchemaPage({
            nodeId: inputNodeId,
            fields: ['fields'],
            page,
            pageSize,
          })
          if (!result || !Array.isArray(result.items)) {
            return []
          }
          if (
            typeof result.total === 'number' &&
            Number.isFinite(result.total) &&
            result.total >= 0
          ) {
            expectedTotal = result.total
            if (expectedTotal === 0) {
              return []
            }
          }

          for (const table of result.items) {
            if (!intersectTable(table)) {
              return []
            }
          }

          fetched += result.items.length

          if (expectedTotal !== null) {
            if (fetched >= expectedTotal) {
              break
            }
            if (result.items.length === 0) {
              return []
            }
          } else if (result.items.length < pageSize) {
            break
          }

          if (page >= maxPages) {
            return []
          }
          page++
        }
      } else {
        if (typeof fetchSchema !== 'function') {
          return []
        }
        const data = await fetchSchema(inputNodeId, ['fields'])
        if (!Array.isArray(data) || data.length === 0) {
          return []
        }
        for (const table of data) {
          if (!intersectTable(table)) {
            return []
          }
        }
      }
    }

    return seenAnyTable && common ? common : []
  } catch {
    return []
  }
}

export function filterExtractedNewFields(extractedFields, existingFieldNames) {
  const existingSet = new Set(
    (Array.isArray(existingFieldNames) ? existingFieldNames : [])
      .map((name) => (typeof name === 'string' ? name.trim() : ''))
      .filter(Boolean),
  )
  const newFields = []
  const excludedExisting = []

  for (const field of normalizeFieldOrderList(extractedFields)) {
    const trimmed = field.trim()
    if (!trimmed) continue
    if (existingSet.has(trimmed)) {
      if (!excludedExisting.includes(trimmed)) {
        excludedExisting.push(trimmed)
      }
    } else if (!newFields.includes(trimmed)) {
      newFields.push(trimmed)
    }
  }

  return { newFields, excludedExisting }
}
