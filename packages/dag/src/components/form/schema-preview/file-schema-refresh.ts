import {
  getFileSchemaRefreshModel,
  getFileSchemaRefreshStatus,
  startFileSchemaRefresh,
} from '@tap/api/src/core/task'
import { uuid } from '@tap/shared'
import { isAxiosError } from 'axios'

const POLL_INTERVAL_MS = 2000
const POLL_TIMEOUT_MS = 120_000

export function isFileSchemaVersionConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'TASK_VERSION_CHANGED'
  )
}

export async function refreshFileSchema(
  taskId: string,
  nodeId: string,
  expectedEditVersion: string,
  isCurrent: () => boolean,
) {
  const request = { requestId: uuid(), expectedEditVersion }
  const submit = () => startFileSchemaRefresh(taskId, nodeId, request)
  const receipt = await submit().catch((error: unknown) => {
    if (!isCurrent()) return
    if (
      isAxiosError(error) &&
      ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error.code ?? '')
    ) {
      return submit()
    }
    throw error
  })
  if (!receipt || !isCurrent()) return
  if (receipt.requestId !== request.requestId || !receipt.operationId) {
    throw new Error('Invalid file schema refresh receipt')
  }

  const deadline = Date.now() + POLL_TIMEOUT_MS
  while (isCurrent() && Date.now() < deadline) {
    const operation = await getFileSchemaRefreshStatus(taskId, nodeId, receipt)
    if (!isCurrent()) return
    if (
      operation.requestId !== receipt.requestId ||
      operation.operationId !== receipt.operationId
    ) {
      throw new Error('Mismatched file schema refresh operation')
    }
    switch (operation.status) {
      case 'SUCCEEDED': {
        if (!operation.transformId || !operation.modelVersion) {
          throw new Error('Missing published file schema version')
        }
        const snapshot = await getFileSchemaRefreshModel(
          taskId,
          nodeId,
          receipt,
        )
        if (!isCurrent()) return
        if (
          !snapshot ||
          snapshot.operationId !== operation.operationId ||
          snapshot.modelVersion !== operation.modelVersion
        ) {
          throw new Error('Mismatched published file schema')
        }
        if (
          !Array.isArray(snapshot.model?.fields) ||
          !snapshot.model.fields.length
        ) {
          throw new Error('Empty published file schema')
        }
        return { ...operation, model: snapshot.model }
      }
      case 'FAILED':
      case 'SUPERSEDED':
        return operation
      case 'PENDING':
      case 'RUNNING':
        await new Promise<void>((resolve) =>
          setTimeout(resolve, POLL_INTERVAL_MS),
        )
        break
      default:
        throw new Error('Unknown file schema refresh status')
    }
  }
  if (isCurrent()) throw new Error('File schema refresh timed out')
}
