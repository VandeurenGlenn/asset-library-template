import { appendFile, readFile } from 'node:fs/promises'
import { githubWorkflowToken } from './github-workflow.ts'

const base = new URL(process.env.ASSET_WORKER_URL ?? '')
if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash ||
    !/^\/l\/[1-9]\d{0,19}$/.test(base.pathname)) throw new Error('Ongeldige bibliotheek-URL.')
const audience = base.href

async function sync(path: string, body?: string) {
  const token = await githubWorkflowToken(audience)
  return fetch(audience + '/sync/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body, redirect: 'error', signal: AbortSignal.timeout(30_000)
  })
}

async function check(response: Response) {
  if (response.ok) return response
  const error = await response.json().catch(() => ({})) as { error?: string }
  throw new Error(error.error || 'Bibliotheek → HTTP ' + response.status)
}

if (process.argv[2] === 'confirm') {
  const receipt = process.env.PUBLICATION_RECEIPT
  if (!receipt) throw new Error('PUBLICATION_RECEIPT ontbreekt.')
  await check(await sync('published', await readFile(receipt, 'utf8')))
} else {
  let response = await sync('state?media=2')
  if (response.status === 404 && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    await check(await sync('setup', JSON.stringify({ password: process.env.ASSET_LIBRARY_KEY })))
    response = await sync('state?media=2')
  }
  const { needsWork, queue } = await (await check(response)).json() as { needsWork: boolean, queue: unknown[] }
  const output = process.env.GITHUB_OUTPUT
  const summary = process.env.GITHUB_STEP_SUMMARY
  if (!output) throw new Error('GITHUB_OUTPUT ontbreekt.')
  await appendFile(output, 'work=' + Boolean(needsWork) + '\n')
  await appendFile(output, 'convert=' + Boolean(queue?.length) + '\n')
  if (summary && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    await appendFile(summary, '[Open je bibliotheek](' + audience + '/)\n')
  }
}
