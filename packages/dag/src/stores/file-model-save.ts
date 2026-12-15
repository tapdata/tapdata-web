import type { Task } from '@tap/api/src/core/task'

type Transform = Pick<Task, 'editVersion' | 'transformUuid' | 'transformed'>
export type ReadTransform = () => Promise<Transform>
export type LastPatch = Pick<Transform, 'editVersion' | 'transformUuid'> & {
  beforeUuid?: string | null
}

// 4.21 can return the PATCH snapshot before the asynchronous transform
// registers its UUID. Take the baseline inside the save queue, never at click time.
export async function saveAndWaitForTransform(
  readTask: ReadTransform,
  save: (beforeUuid?: string | null) => Promise<LastPatch | undefined>,
  isCurrent: () => boolean,
  previous?: LastPatch,
  wait = () => new Promise<void>((resolve) => setTimeout(resolve, 1000)),
) {
  if (!isCurrent()) return 'stale'
  // A failed baseline read must not leave an unsaved table name in the form.
  const readBaseline = async () => {
    try {
      return await readTask()
    } catch {
      return undefined
    }
  }
  let before = await readBaseline()
  let remaining = 30
  // If the preceding save still shows its old UUID, wait for B to register
  // before sending C. B can stay completed for arbitrarily many polls.
  while (
    previous?.editVersion &&
    before?.editVersion === previous.editVersion &&
    (before.transformUuid ?? null) === (previous.beforeUuid ?? null)
  ) {
    if (!isCurrent()) return 'stale'
    if (remaining === 0) return 'failed'
    remaining--
    await wait()
    if (!isCurrent()) return 'stale'
    before = await readBaseline()
  }
  if (!isCurrent()) return 'stale'
  if (!before) return 'failed'
  if (previous?.editVersion && before.editVersion !== previous.editVersion)
    return 'stale'

  const saved = await save(before.transformUuid)
  if (!isCurrent()) return 'stale'
  if (!saved) return 'failed'
  const version = saved.editVersion
  if (!version || version === before.editVersion) return 'pending'

  // A task snapshot is not a transform receipt. Discard transient completions
  // and stop if another edit supersedes this request.
  let candidate: string | undefined
  while (isCurrent()) {
    const task = await readTask()
    if (!isCurrent()) return 'stale'
    if (
      task?.editVersion !== version &&
      task?.editVersion !== before.editVersion
    )
      return 'stale'
    if (
      task.editVersion === version &&
      task.transformed &&
      task.transformUuid &&
      task.transformUuid !== before.transformUuid
    ) {
      if (candidate === task.transformUuid) {
        // Carry the confirmed UUID into the next queued autosave.
        saved.transformUuid = candidate
        return 'ready'
      }
      candidate = task.transformUuid
    } else {
      candidate = undefined
    }
    if (remaining === 0) break
    remaining--
    await wait()
  }
  return 'pending'
}
