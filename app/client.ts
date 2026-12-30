export async function api<T>(path: string, method = 'GET', data?: unknown, signal?: AbortSignal): Promise<T> {
  const form = data instanceof FormData
  const response = await fetch('/api/' + path, {
    method, signal, cache: 'no-store', credentials: 'same-origin',
    headers: data === undefined || form ? undefined : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : form ? data : JSON.stringify(data),
  })
  // Proxies and crashes can return HTML or an empty body; do not let JSON parsing hide the real status.
  const text = await response.text()
  let result = {} as { error?: string } & T
  try { result = text ? JSON.parse(text) as { error?: string } & T : result } catch { /* handled below */ }
  if (!response.ok) {
    if (result.error) throw new Error(result.error)
    throw new Error(response.status === 401 ? 'Your session has ended. Sign in again to keep working.'
      : response.status >= 500 ? 'The server could not complete the request. Try again.' : 'Could not complete the request.')
  }
  return result
}
export function message(error: unknown) { return error instanceof Error ? error.message : 'Could not complete the request.' }
