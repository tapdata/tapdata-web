export interface TaskThrottleConflictViewLike {
  desiredVersion?: number
  [key: string]: any
}

export interface TaskThrottleConflictDetail {
  errorCode: string
  latestVersion: number
  latestView?: any
}

export function extractTaskThrottleConflict(
  error: any,
): TaskThrottleConflictDetail | null {
  if (!error || typeof error !== 'object') {
    return null
  }
  const status = error?.response?.status ?? error?.status
  if (status !== undefined && status !== 409) {
    return null
  }
  const envelope =
    error?.response?.data ??
    (error?.code === 'VERSION_CONFLICT' ? error : error?.data)
  if (envelope?.code === 'VERSION_CONFLICT') {
    const detail =
      envelope?.data && typeof envelope.data === 'object'
        ? envelope.data
        : envelope
    const latestView = detail?.latestView ?? null
    return {
      errorCode: detail?.errorCode || envelope.code,
      latestVersion: Number(
        detail?.latestVersion ?? latestView?.desiredVersion ?? 0,
      ),
      latestView,
    }
  }
  if (
    error?.errorCode === 'VERSION_CONFLICT' &&
    (error?.latestVersion !== undefined || error?.latestView)
  ) {
    const latestView = error.latestView ?? null
    return {
      errorCode: error.errorCode,
      latestVersion: Number(
        error.latestVersion ?? latestView?.desiredVersion ?? 0,
      ),
      latestView,
    }
  }
  return null
}
