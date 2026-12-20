export async function request(path, { method = 'GET', data, csrf, signal } = {}) {
  const headers = {}
  if (data !== undefined) headers['Content-Type'] = 'application/json'
  if (csrf) headers['X-CSRF-Token'] = csrf

  const response = await fetch('/api' + path, {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    signal,
  })
  if (response.status === 204) return
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    const error = new Error(result?.error || 'CampusLost is unavailable. Please try again.')
    error.status = response.status
    throw error
  }
  return result
}
