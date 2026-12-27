import { unzipSync } from 'fflate'
import { parseCsv, type ParsedQuestion } from './csv'
import { saveImage } from './images'

export interface SourceBundle {
  /** Un CSV por archivo (o el texto pegado) */
  csvs: { name: string; text: string }[]
  /** Imágenes disponibles, por nombre de archivo en minúsculas (sin carpetas) */
  images: Map<string, Blob>
}

const IMG_RE = /\.(png|jpe?g|webp|gif|svg|heic|bmp)$/i
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  heic: 'image/heic',
}

export const baseName = (p: string) => p.split(/[\\/]/).pop()!.trim().toLowerCase()

export function decodeText(buf: ArrayBuffer | Uint8Array): string {
  const utf8 = new TextDecoder('utf-8').decode(buf)
  // CSV guardados desde Excel en Windows suelen venir en Windows-1252
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8
}

const stripExt = (n: string) => n.replace(/\.[^.]+$/, '').trim()

/** Lee lo que el usuario eligió: CSV sueltos, imágenes sueltas y/o paquetes .zip */
export async function readFiles(files: File[]): Promise<SourceBundle> {
  const out: SourceBundle = { csvs: [], images: new Map() }
  for (const f of files) {
    const name = f.name
    if (/\.zip$/i.test(name)) {
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()))
      const zipCsvs: { name: string; text: string }[] = []
      for (const [path, data] of Object.entries(entries)) {
        if (path.startsWith('__MACOSX') || baseName(path).startsWith('.') || !data.length) continue
        if (/\.(csv|txt)$/i.test(path)) zipCsvs.push({ name: stripExt(baseName(path)), text: decodeText(data) })
        else if (IMG_RE.test(path)) {
          const ext = path.split('.').pop()!.toLowerCase()
          out.images.set(baseName(path), new Blob([data as BlobPart], { type: MIME[ext] ?? 'application/octet-stream' }))
        }
      }
      // Con un solo CSV dentro, la materia toma el nombre del .zip
      if (zipCsvs.length === 1) zipCsvs[0].name = stripExt(name)
      out.csvs.push(...zipCsvs)
    } else if (/\.(csv|txt)$/i.test(name)) {
      out.csvs.push({ name: stripExt(name), text: decodeText(await f.arrayBuffer()) })
    } else if (IMG_RE.test(name) || f.type.startsWith('image/')) {
      out.images.set(baseName(name), f)
    }
  }
  return out
}

export interface PreparedBatch {
  name: string
  questions: ParsedQuestion[]
  errors: string[]
  /** Imágenes mencionadas en el CSV que no venían en lo que elegiste */
  missingImages: string[]
  imageCount: number
}

export function prepare(bundle: SourceBundle): PreparedBatch[] {
  return bundle.csvs.map(({ name, text }) => {
    const { questions, errors } = parseCsv(text)
    const missing = new Set<string>()
    let imageCount = 0
    for (const q of questions) {
      for (const n of [q.imageName, q.explanationImageName]) {
        if (!n) continue
        if (bundle.images.has(baseName(n))) imageCount++
        else missing.add(n)
      }
    }
    return { name, questions, errors, missingImages: [...missing], imageCount }
  })
}

/** Comprime y guarda las imágenes; deja en cada pregunta la clave de su imagen. */
export async function attachImages(
  batch: PreparedBatch,
  images: Map<string, Blob>,
  onProgress?: (done: number, total: number) => void,
): Promise<ParsedQuestion[]> {
  const cache = new Map<string, string>()
  const total = batch.imageCount
  let done = 0
  const keyFor = async (n?: string) => {
    if (!n) return undefined
    const b = images.get(baseName(n))
    if (!b) return undefined
    const k = baseName(n)
    if (!cache.has(k)) cache.set(k, await saveImage(b))
    done++
    onProgress?.(done, total)
    return cache.get(k)
  }
  const out: ParsedQuestion[] = []
  for (const q of batch.questions) {
    out.push({ ...q, image: await keyFor(q.imageName), explanationImage: await keyFor(q.explanationImageName) })
  }
  return out
}
