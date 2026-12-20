let cached: { audience: string, value: string, until: number } | undefined

export async function githubWorkflowToken(audience: string) {
  if (cached?.audience === audience && cached.until > Date.now()) return cached.value
  const { ACTIONS_ID_TOKEN_REQUEST_URL: endpoint, ACTIONS_ID_TOKEN_REQUEST_TOKEN: authorization } = process.env
  if (!endpoint || !authorization) throw new Error('Deze workflow heeft id-token: write nodig.')
  const url = new URL(endpoint)
  url.searchParams.set('audience', audience)
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + authorization },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000)
  })
  if (!response.ok) throw new Error('GitHub OIDC → HTTP ' + response.status)
  const { value } = await response.json() as { value?: string }
  if (typeof value !== 'string' || !value) throw new Error('GitHub stuurde geen OIDC-token.')
  cached = { audience, value, until: Date.now() + 180_000 }
  return value
}
