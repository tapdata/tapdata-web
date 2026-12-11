export interface FieldOrderValidationResult {
  valid: boolean
  duplicates: string[]
  hasEmpty: boolean
}

export interface AddFieldNameResult {
  ok: boolean
  reason: 'empty' | 'duplicate' | null
  fieldName: string
  list: string[]
}

export interface AddFieldNamesResult extends AddFieldNameResult {
  added: string[]
  skippedDuplicates: string[]
}

export interface FilterExtractedNewFieldsResult {
  newFields: string[]
  excludedExisting: string[]
}

export function normalizeFieldOrderList(value: unknown): string[]
export function validateNewFieldOrderList(
  value: unknown,
): FieldOrderValidationResult
export function parseFieldInput(rawInput: unknown): string[]
export function addFieldName(
  list: unknown,
  rawName: unknown,
): AddFieldNameResult
export function addFieldNames(
  list: unknown,
  rawInput: unknown,
): AddFieldNamesResult
export function updateFieldName(
  list: unknown,
  index: number,
  rawName: unknown,
): string[]
export function removeFieldAt(list: unknown, index: number): string[]
export function moveField(
  list: unknown,
  fromIndex: number,
  toIndex: number,
): string[]
export function hasRecordPrefix(name: unknown): boolean
export function stripRecordPrefix(name: unknown): string
export function stripRecordPrefixInList(list: unknown): string[]
export function extractFieldNamesFromDeclareScript(
  declareScript: unknown,
): string[]
export function extractFieldNamesFromScript(
  script: unknown,
  declareScript?: unknown,
): string[]
export function computeCommonInputFieldNames(tables: unknown): string[]
export function filterExtractedNewFields(
  extractedFields: unknown,
  existingFieldNames: unknown,
): FilterExtractedNewFieldsResult
