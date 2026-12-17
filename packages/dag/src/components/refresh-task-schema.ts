export async function refreshWholeTask(
  blocked: boolean,
  setRefreshing: (value: boolean) => void,
  request: () => Promise<unknown>,
) {
  if (blocked) return false

  setRefreshing(true)
  try {
    await request()
    return true
  } catch {
    // The shared request interceptor already displays HTTP and business errors.
    return false
  } finally {
    setRefreshing(false)
  }
}
