/**
 * Test helper for routes behind requireHubAuth (route-auth sweep 2026-11-27).
 * Sets a test-only HUB_API_TOKEN and returns the matching Authorization header.
 */
export const TEST_HUB_TOKEN = "test-hub-token-0123456789abcdef0123456789"

export function useTestHubToken(): Record<string, string> {
  process.env.HUB_API_TOKEN = TEST_HUB_TOKEN
  return { authorization: `Bearer ${TEST_HUB_TOKEN}` }
}

export function authedRequest(url: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers)
  for (const [k, v] of Object.entries(useTestHubToken())) headers.set(k, v)
  return new Request(url, { ...init, headers })
}
