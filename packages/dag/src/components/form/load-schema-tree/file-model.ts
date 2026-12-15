import { getConnectionNoSchema } from '@tap/api/src/core/connections'
import { fetchMetadataInstances } from '@tap/api/src/core/metadata-instances'
import { callProxy } from '@tap/api/src/core/proxy'

export async function discoverFileModel(
  connectionId: string,
  nodeId: string,
  nodeConfig: Record<string, unknown> | undefined,
  isCurrent: () => boolean,
  currentModel?: string,
) {
  const previousConnection = currentModel
    ? await getConnectionNoSchema(connectionId)
    : undefined
  if (!isCurrent()) return

  await callProxy({
    className: 'DiscoverSchemaService',
    method: 'discoverSchema',
    nodeId,
    args: [connectionId, { file: 'file', nodeId, ...nodeConfig }],
  })
  if (!isCurrent()) return

  const connection = await getConnectionNoSchema(connectionId)
  if (!isCurrent()) return
  if (connection.loadFieldErrMsg) throw new Error(connection.loadFieldErrMsg)

  if (
    currentModel &&
    (connection.loadFieldsStatus !== 'finished' ||
      !connection.schemaVersion ||
      connection.schemaVersion === previousConnection?.schemaVersion ||
      !connection.lastUpdate)
  ) {
    return
  }

  const metadata = await fetchMetadataInstances({
    where: {
      'source.id': connectionId,
      meta_type: { in: ['collection', 'table', 'view'] },
      is_deleted: false,
      sourceType: 'SOURCE',
      original_name: currentModel || { neq: '' },
      ...(currentModel && { lastUpdate: connection.lastUpdate }),
    },
    page: 1,
    size: 20,
    fields: currentModel
      ? { original_name: true, fields: true }
      : { original_name: true },
    order: ['original_name ASC'],
  })
  if (!isCurrent()) return

  const model = metadata?.items?.[0]
  if (
    currentModel &&
    (model?.original_name !== currentModel || !model.fields?.length)
  ) {
    return
  }
  return model?.original_name
}

export async function waitForFileModelTransform(
  getTask: () => Promise<{ transformed?: boolean; transformUuid?: string }>,
  previousTransformUuid: string | null | undefined,
  isCurrent: () => boolean,
  waitForNextPoll = () =>
    new Promise<void>((resolve) => setTimeout(resolve, 2000)),
) {
  for (let attempt = 0; attempt <= 15 && isCurrent(); attempt++) {
    const task = await getTask()
    if (!isCurrent()) return false
    if (
      task?.transformed &&
      task.transformUuid &&
      task.transformUuid !== previousTransformUuid
    ) {
      return true
    }
    if (attempt < 15) await waitForNextPoll()
  }
  return false
}
