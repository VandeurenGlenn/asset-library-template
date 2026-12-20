import { appendFile, readFile } from 'node:fs/promises'
import { githubWorkflowToken } from './github-workflow.mjs'

const base = new URL(process.env.ASSET_WORKER_URL)
if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash ||
    !/^\/l\/[1-9]\d{0,19}$/.test(base.pathname)) throw new Error('Ongeldige bibliotheek-URL.')
const audience = base.href

async function sync(path, body) {
  const token = await githubWorkflowToken(audience)
  return fetch(audience + '/sync/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body, redirect: 'error', signal: AbortSignal.timeout(30_000)
  })
}

async function check(response) {
  if (response.ok) return response
  const error = await response.json().catch(() => ({}))
  throw new Error(error.error || 'Bibliotheek → HTTP ' + response.status)
}

if (process.argv[2] === 'confirm') {
  await check(await sync('published', await readFile(process.env.PUBLICATION_RECEIPT, 'utf8')))
} else {
  let response = await sync('state')
  if (response.status === 404 && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    await check(await sync('setup', JSON.stringify({ password: process.env.ASSET_LIBRARY_KEY })))
    response = await sync('state')
  }
  const { needsWork, queue } = await (await check(response)).json()
  await appendFile(process.env.GITHUB_OUTPUT, 'work=' + Boolean(needsWork) + '\n')
  await appendFile(process.env.GITHUB_OUTPUT, 'convert=' + Boolean(queue?.length) + '\n')
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, '[Open je bibliotheek](' + audience + '/)\n')
  }
}
