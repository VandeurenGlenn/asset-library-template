import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { makePhoto } from '../image.mjs'
import { githubWorkflowToken } from './github-workflow.mjs'

const output = resolve(process.env.PAGES_OUTPUT ?? 'site')
const pages = new URL(process.env.PAGES_BASE_URL)
if (!pages.pathname.endsWith('/')) pages.pathname += '/'
if (pages.protocol !== 'https:' || pages.username || pages.password || pages.search || pages.hash) {
  throw new Error('Gebruik een HTTPS-basis-URL voor Pages.')
}

const worker = new URL(process.env.ASSET_WORKER_URL)
if (worker.protocol !== 'https:' || !/^\/l\/[1-9]\d{0,19}$/.test(worker.pathname)) {
  throw new Error('Gebruik de HTTPS-URL van de gekoppelde bibliotheek.')
}
const syncBase = new URL(worker.href + '/sync/')

async function request(path, { method = 'GET', body, type } = {}) {
  const authorization = await githubWorkflowToken(worker.href)
  const response = await fetch(new URL(path, syncBase), {
    method,
    body,
    headers: { Authorization: 'Bearer ' + authorization, ...(type && { 'Content-Type': type }) },
    redirect: 'error',
    signal: AbortSignal.timeout(60_000)
  })
  if (!response.ok) throw new Error('Worker ' + path + ' → HTTP ' + response.status)
  return response
}

function json(path, method, value) {
  return request(path, { method, body: JSON.stringify(value), type: 'application/json' })
}

async function syncWorker(directory) {
  const { queue } = await (await request('state')).json()
  for (const photo of queue) {
    const bytes = Buffer.from(await (await request('original/' + photo.id)).arrayBuffer())
    let converted
    try {
      converted = await makePhoto(directory, bytes, photo.name)
    } catch (error) {
      if (![413, 422].includes(error.status)) throw error
      await json('photos/' + photo.id, 'POST', { error: error.message })
      continue
    }
    for (const { width } of converted.variants) {
      await request('variant/' + photo.id + '/' + width, {
        method: 'PUT', body: await readFile(join(directory, 'photos', converted.id, width + '.webp')), type: 'image/webp'
      })
    }
    const { width, height, variants } = converted
    await json('photos/' + photo.id, 'POST', { width, height, variants })
    await rm(join(directory, 'photos', converted.id), { recursive: true })
  }
  return (await request(process.env.SKIP_UNCHANGED === 'true' ? 'export?unchanged' : 'export')).json()
}

async function exportPages(directory, plan) {
  const feeds = new Map()
  const photos = new Map(plan.photos.map((photo) => [photo.id, photo]))
  const written = new Set()
  for (const { site, feed, title, photos: placements } of plan.galleries) {
    const key = site + '/' + feed
    const projects = feeds.get(key) ?? []
    feeds.set(key, projects)
    if (!placements.length) continue
    const project = { title, photos: [] }
    for (const { photo, alt } of placements) {
      const file = photos.get(photo)
      if (!file?.variants?.length) throw new Error('Gepubliceerde foto mist WebP-versies: ' + photo)
      const relative = 'media/' + photo
      if (!written.has(photo)) {
        await mkdir(join(output, relative), { recursive: true })
        for (const { width } of file.variants) {
          const name = width + '.webp'
          const target = join(output, relative, name)
          const response = await request('variant/' + photo + '/' + width)
          await writeFile(target, Buffer.from(await response.arrayBuffer()))
        }
        written.add(photo)
      }
      project.photos.push({
        alt,
        variants: file.variants.map(({ width, height }) => ({
          width, height, url: new URL(relative + '/' + width + '.webp', pages).href
        }))
      })
    }
    projects.push(project)
  }
  if (!feeds.size) throw new Error('Publicatie zonder fotolijsten is afgebroken.')
  for (const [key, projects] of feeds) {
    const path = join(output, 'feeds', key + '.json')
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, JSON.stringify({ version: 1, projects }))
  }
  await writeFile(join(output, 'index.html'), '<!doctype html><html lang="nl"><meta charset="utf-8"><title>Asset library</title><h1>Fotolijsten</h1><ul>' +
    Array.from(feeds.keys(), (key) => '<li><a href="feeds/' + key + '.json">' + key + '</a></li>').join('') + '</ul></html>\n')
  if (process.env.PUBLICATION_RECEIPT) {
    await writeFile(process.env.PUBLICATION_RECEIPT, JSON.stringify({ receipt: plan.receipt }))
  }
  console.log(written.size + ' foto’s voor ' + feeds.size + ' fotolijst(en).')
}

const directory = await mkdtemp(join(tmpdir(), 'dimac-pages-'))
try {
  await mkdir(join(directory, 'photos'))
  const plan = await syncWorker(directory)
  if (plan.unchanged) console.log('Geen nieuwe publicatie aangevraagd.')
  else await exportPages(directory, plan)
} finally {
  await rm(directory, { recursive: true, force: true })
}
