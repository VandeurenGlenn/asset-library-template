import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'

const execute = promisify(execFile)
const imageOptions = { limitInputPixels: 50_000_000, failOn: 'error' }
export const maxUploadBytes = 25 * 1024 * 1024

export class AppError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function makePhoto(dataDir, bytes, name) {
  if (!bytes.length || bytes.length > maxUploadBytes) {
    throw new AppError(413, 'Voeg een foto van maximaal 25 MB toe.')
  }

  const originalDir = join(dataDir, 'photos')
  const temporary = await mkdtemp(join(originalDir, '.upload-'))
  const id = randomUUID()
  try {
    let source = sharp(bytes, imageOptions)
    let metadata
    try {
      metadata = await source.metadata()
    } catch {
      throw new AppError(422, 'Dit bestand kon niet als foto worden gelezen.')
    }
    const { format, width, height, compression, pages } = metadata
    if (!['jpeg', 'png', 'webp', 'heif'].includes(format) || !width || !height || pages > 1) {
      throw new AppError(422, 'Kies een JPG, PNG, WebP, AVIF of stilstaande HEIC-foto.')
    }
    if (width * height > imageOptions.limitInputPixels) {
      throw new AppError(422, 'Kies een foto van maximaal 50 megapixels.')
    }

    const original = join(temporary, 'original')
    await writeFile(original, bytes, { mode: 0o600 })
    if (format === 'heif' && compression === 'hevc') {
      const decoded = join(temporary, 'decoded.png')
      try {
        await execute('heif-convert', [original, decoded], { timeout: 20_000 })
        source = sharp(decoded, imageOptions)
        metadata = await source.metadata()
      } catch {
        throw new AppError(422, 'Deze HEIC-foto kon niet worden geopend. Probeer een JPG-export.')
      }
    }

    const orientedWidth = metadata.autoOrient?.width ?? metadata.width
    const orientedHeight = metadata.autoOrient?.height ?? metadata.height
    const widths = [...new Set([320, 600, 960, 1200].map((size) => Math.min(size, orientedWidth)))]
    const variants = []
    try {
      for (const size of widths) {
        const output = await source.clone().autoOrient().resize({ width: size, withoutEnlargement: true })
          .webp({ quality: 82 })
          .toFile(join(temporary, size + '.webp'))
        variants.push({ width: output.width, height: output.height, bytes: output.size })
      }
    } catch (error) {
      if (error.code) throw error
      throw new AppError(422, 'Deze foto kon niet worden verwerkt.')
    }
    await rm(join(temporary, 'decoded.png'), { force: true })
    await rename(temporary, join(originalDir, id))
    return { id, name, width: orientedWidth, height: orientedHeight, bytes: bytes.length, variants }
  } finally {
    await rm(temporary, { force: true, recursive: true })
  }
}

