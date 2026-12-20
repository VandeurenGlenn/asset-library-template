import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { AppError, makePhoto, type ImageVariant } from '../image.ts'
import { svgFilename, type MediaSettings } from '../src/media.ts'
import { githubWorkflowToken } from './github-workflow.ts'

interface BuildPhoto { id: string, name: string, settings?: MediaSettings }
interface BuildGallery { site: string, feed: string, title: string, photos: { photo: string, alt: string }[] }
interface ExportPlan { galleries: BuildGallery[], photos: { id: string, variants: ImageVariant[], format?: 'svg' }[], receipt: string, unchanged?: false }
type BuildPlan = ExportPlan | { unchanged: true }
interface FeedPhoto { alt: string, variants: { url: string, width: number, height: number }[] }
interface FeedProject { title: string, photos: FeedPhoto[] }
interface RequestOptions { method?: string, body?: string | Buffer, type?: string }

const output = resolve(process.env.PAGES_OUTPUT ?? 'site')
const pages = new URL(process.env.PAGES_BASE_URL ?? '')
if (!pages.pathname.endsWith('/')) pages.pathname += '/'
if (pages.protocol !== 'https:' || pages.username || pages.password || pages.search || pages.hash) {
  throw new Error('Gebruik een HTTPS-basis-URL voor Pages.')
}

const worker = new URL(process.env.ASSET_WORKER_URL ?? '')
if (worker.protocol !== 'https:' || !/^\/l\/[1-9]\d{0,19}$/.test(worker.pathname)) {
  throw new Error('Gebruik de HTTPS-URL van de gekoppelde bibliotheek.')
}
const syncBase = new URL(worker.href + '/sync/')

async function request(path: string, { method = 'GET', body, type }: RequestOptions = {}) {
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

function json(path: string, method: string, value: unknown) {
  return request(path, { method, body: JSON.stringify(value), type: 'application/json' })
}

async function syncWorker(directory: string): Promise<BuildPlan> {
  const { queue } = await (await request('state?media=2')).json() as { queue: BuildPhoto[] }
  for (const photo of queue) {
    const bytes = Buffer.from(await (await request('original/' + photo.id)).arrayBuffer())
    let converted
    try {
      converted = await makePhoto(directory, bytes, photo.name, photo.settings)
    } catch (error) {
      if (!(error instanceof AppError) || ![413, 422].includes(error.status)) throw error
      await json('photos/' + photo.id, 'POST', { error: error.message })
      continue
    }
    if (converted.variants.some(({ bytes }) => bytes > 8 * 1024 * 1024)) {
      await json('photos/' + photo.id, 'POST', { error: 'Een WebP-formaat is groter dan 8 MB. Kies een lagere kwaliteit of kleinere breedte en upload opnieuw.' })
      await rm(join(directory, 'photos', converted.id), { recursive: true })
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
  return await (await request(process.env.SKIP_UNCHANGED === 'true' ? 'export?unchanged' : 'export')).json() as BuildPlan
}

async function exportPages(plan: ExportPlan) {
  const feeds = new Map<string, FeedProject[]>()
  const photos = new Map(plan.photos.map((photo) => [photo.id, photo]))
  const written = new Set()
  for (const { site, feed, title, photos: placements } of plan.galleries) {
    const key = site + '/' + feed
    const projects = feeds.get(key) ?? []
    feeds.set(key, projects)
    if (!placements.length) continue
    const project: FeedProject = { title, photos: [] }
    for (const { photo, alt } of placements) {
      const file = photos.get(photo)
      if (!file?.variants?.length) throw new Error('Gepubliceerd bestand mist varianten: ' + photo)
      const relative = 'media/' + photo
      if (!written.has(photo)) {
        await mkdir(join(output, relative), { recursive: true })
        for (const { width } of file.variants) {
          const name = file.format === 'svg' ? svgFilename : width + '.webp'
          const target = join(output, relative, name)
          const response = await request(file.format === 'svg' ? 'svg/' + photo : 'variant/' + photo + '/' + width)
          await writeFile(target, Buffer.from(await response.arrayBuffer()))
        }
        written.add(photo)
      }
      project.photos.push({
        alt,
        variants: file.variants.map(({ width, height }) => ({
          width, height, url: new URL(relative + '/' + (file.format === 'svg' ? svgFilename : width + '.webp'), pages).href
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
  else await exportPages(plan)
} finally {
  await rm(directory, { recursive: true, force: true })
}
