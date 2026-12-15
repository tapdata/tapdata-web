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

  const modelName =
    currentModel ||
    (typeof nodeConfig?.modelName === 'string' && nodeConfig.modelName)
  const metadata = await fetchMetadataInstances({
    where: {
      'source.id': connectionId,
      meta_type: { in: ['collection', 'table', 'view'] },
      is_deleted: false,
      sourceType: 'SOURCE',
      original_name: modelName || { neq: '' },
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
    (modelName && model?.original_name !== modelName) ||
    (currentModel && !model?.fields?.length)
  ) {
    return
  }
  return model?.original_name
}
