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

export function normalizeFieldOrderList(value: unknown): string[]
export function validateNewFieldOrderList(
  value: unknown,
): FieldOrderValidationResult
export function addFieldName(
  list: unknown,
  rawName: unknown,
): AddFieldNameResult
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
