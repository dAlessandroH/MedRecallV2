import { strToU8, unzipSync, zipSync } from 'fflate'
import { parseCsv, toCsv, type ParsedQuestion } from './csv'
import { getImage, ImageFormatError, saveImage } from './images'
import { useStore } from './store'
import type { Question } from './types'
import { normalize } from './utils'

export interface SourceBundle {
  /** Un CSV por archivo (o el texto pegado) */
  csvs: { name: string; altName?: string; text: string }[]
  images: ImageIndex
}

export interface SourceFile {
  /** Ruta con carpetas ("paquete/imagenes/1.png") o solo el nombre */
  path: string
  file: File
}

const IMG_RE = /\.(png|jpe?g|webp|gif|svg|heic|heif|bmp|avif)$/i
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  heic: 'image/heic',
  heif: 'image/heif',
  avif: 'image/avif',
}

export const fileName = (p: string) => p.split(/[\\/]/).pop()!.trim()
const stripExt = (n: string) => n.replace(/\.[^.\s]+$/, '').trim()
const isHidden = (p: string) => /(^|\/)(__MACOSX\/|\.[^/.])/.test(p)

/** Clave para comparar nombres: sin acentos ni mayúsculas, y con espacios = guiones = guiones bajos */
const nameKey = (n: string) => normalize(n).replace(/[\s_-]+/g, ' ')

/** Imágenes disponibles. Busca por nombre tolerando acentos, mayúsculas, espacios y extensión. */
export class ImageIndex {
  readonly items: { path: string; blob: Blob }[] = []

  add(path: string, blob: Blob) {
    const type = MIME[path.split('.').pop()!.toLowerCase()] ?? blob.type
    this.items.push({ path, blob: blob.type === type ? blob : blob.slice(0, blob.size, type) })
  }

  find(name: string): { path: string; blob: Blob } | undefined {
    let wanted = name.trim().replace(/\\/g, '/').replace(/^\.?\//, '')
    try {
      wanted = decodeURIComponent(wanted)
    } catch {
      /* un % suelto en el nombre no es un código de URL */
    }
    const base = nameKey(fileName(wanted))
    const same = this.items.filter((i) => nameKey(fileName(i.path)) === base)
    if (same.length) {
      const full = nameKey(wanted)
      return same.find((i) => ('/' + nameKey(i.path)).endsWith('/' + full)) ?? same[0]
    }
    // Sin extensión o con otra (.jpg / .jpeg / .png): solo si no hay duda de cuál es
    const stem = IMG_RE.test(wanted) ? nameKey(stripExt(fileName(wanted))) : base
    const byStem = this.items.filter((i) => nameKey(stripExt(fileName(i.path))) === stem)
    return byStem.length === 1 ? byStem[0] : undefined
  }
}

export function decodeText(buf: ArrayBuffer | Uint8Array): string {
  const utf8 = new TextDecoder('utf-8').decode(buf)
  // CSV guardados desde Excel en Windows suelen venir en Windows-1252
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8
}

/** Los .zip hechos en Mac guardan los acentos en UTF-8 sin avisar, y se leen como "Ã­": aquí se corrige. */
function fixZipPath(p: string): string {
  if (!/[\x80-\xff]/.test(p) || /[^\x00-\xff]/.test(p)) return p
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(p, (c) => c.charCodeAt(0)))
  } catch {
    return p
  }
}

/** Lo que se eligió con el selector de archivos o de carpeta */
export const fromFileList = (files: Iterable<File>): SourceFile[] =>
  [...files].map((file) => ({ file, path: file.webkitRelativePath || file.name }))

/** Lo que se arrastró, entrando a las carpetas. Llamar directamente en el evento drop. */
export async function fromDrop(dt: DataTransfer): Promise<SourceFile[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e)
  if (!entries.length) return fromFileList(dt.files)
  const out: SourceFile[] = []
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) {
      const file = await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej))
      out.push({ file, path: e.fullPath.replace(/^\//, '') })
      return
    }
    const reader = (e as FileSystemDirectoryEntry).createReader()
    // readEntries entrega por tandas (máx. 100): se repite hasta que venga vacía
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej))
      if (!batch.length) break
      for (const c of batch) await walk(c)
    }
  }
  for (const e of entries) await walk(e)
  return out
}

/** Lee lo que el usuario eligió: CSV e imágenes sueltas, carpetas y/o paquetes .zip */
export async function readFiles(files: SourceFile[]): Promise<SourceBundle> {
  const out: SourceBundle = { csvs: [], images: new ImageIndex() }
  const loose: { path: string; text: string }[] = []
  for (const { file: f, path } of files) {
    if (isHidden(path)) continue
    if (/\.zip$/i.test(path)) {
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()))
      const zipCsvs: SourceBundle['csvs'] = []
      for (const [raw, data] of Object.entries(entries)) {
        const p = fixZipPath(raw)
        if (isHidden(p) || !data.length) continue
        if (/\.(csv|txt)$/i.test(p)) zipCsvs.push({ name: stripExt(fileName(p)), text: decodeText(data) })
        else if (IMG_RE.test(p)) out.images.add(p, new Blob([data as BlobPart]))
      }
      // Con un solo CSV dentro, la materia toma el nombre del .zip
      if (zipCsvs.length === 1) zipCsvs[0] = { ...zipCsvs[0], altName: zipCsvs[0].name, name: stripExt(fileName(path)) }
      out.csvs.push(...zipCsvs)
    } else if (/\.(csv|txt)$/i.test(path)) {
      loose.push({ path, text: decodeText(await f.arrayBuffer()) })
    } else if (IMG_RE.test(path) || f.type.startsWith('image/')) {
      out.images.add(path, f)
    }
  }
  for (const { path, text } of loose) {
    const own = stripExt(fileName(path))
    const folder = path.includes('/') ? path.split('/')[0] : ''
    // Con un solo CSV en la carpeta, la materia toma el nombre de la carpeta
    out.csvs.push(folder && loose.length === 1 ? { name: folder, altName: own, text } : { name: own, text })
  }
  return out
}

/** Imagen que el CSV no menciona; se puede asignar a mano a una pregunta */
export interface LooseImage {
  path: string
  blob: Blob
  /** Índice de la pregunta elegida, o -1 */
  question: number
  /** La app la propuso por el número en el nombre del archivo */
  suggested: boolean
}

export interface PreparedBatch {
  name: string
  altName?: string
  questions: ParsedQuestion[]
  errors: string[]
  /** Imágenes mencionadas en el CSV que no venían en lo que elegiste */
  missingImages: string[]
  imageCount: number
  /** Imágenes que ninguna pregunta menciona */
  looseImages: LooseImage[]
}

/** "3.png", "pregunta 3.jpg", "img_03.png" → 3 */
function numberInName(path: string): number | null {
  const m = nameKey(stripExt(fileName(path))).match(/^(?:p|q|preg|pregunta|imagen|img|foto|figura|fig)? ?0*(\d{1,3})$/)
  return m ? Number(m[1]) : null
}

/** `unused`: imágenes que ninguna pregunta menciona cuando hay varios CSV (con uno solo van en looseImages) */
export function prepare(bundle: SourceBundle): { batches: PreparedBatch[]; unused: string[] } {
  const used = new Set<string>()
  const batches = bundle.csvs.map(({ name, altName, text }): PreparedBatch => {
    const { questions, errors } = parseCsv(text)
    const missing = new Set<string>()
    let imageCount = 0
    for (const q of questions) {
      for (const n of [q.imageName, q.explanationImageName]) {
        if (!n) continue
        const hit = bundle.images.find(n)
        if (hit) {
          imageCount++
          used.add(hit.path)
        } else missing.add(n)
      }
    }
    return { name, altName, questions, errors, missingImages: [...missing], imageCount, looseImages: [] }
  })
  // Con varios CSV no se sabe a cuál pertenece una imagen suelta: solo se ofrece cuando hay uno
  const free = bundle.images.items.filter((i) => !used.has(i.path))
  if (batches.length === 1) {
    const b = batches[0]
    const taken = new Set<number>()
    b.looseImages = free
      .map((i) => {
        const n = numberInName(i.path)
        const idx = n !== null && b.questions[n - 1] && !b.questions[n - 1].imageName && !taken.has(n - 1) ? n - 1 : -1
        if (idx >= 0) taken.add(idx)
        return { ...i, question: idx, suggested: idx >= 0 }
      })
      .sort((x, y) => x.path.localeCompare(y.path, 'es', { numeric: true }))
    return { batches, unused: [] }
  }
  return { batches, unused: free.map((i) => fileName(i.path)) }
}

export interface AttachResult {
  questions: ParsedQuestion[]
  attached: number
  /** Archivos que este navegador no puede abrir */
  unreadable: string[]
}

/** Guarda cada imagen una sola vez; recuerda las que no se pudieron abrir. */
function imageSaver() {
  const cache = new Map<Blob, string | undefined>()
  const unreadable = new Set<string>()
  const save = async ({ path, blob }: { path: string; blob: Blob }) => {
    if (!cache.has(blob)) {
      try {
        cache.set(blob, await saveImage(blob))
      } catch (e) {
        if (!(e instanceof ImageFormatError)) throw e
        cache.set(blob, undefined)
        unreadable.add(fileName(path))
      }
    }
    return cache.get(blob)
  }
  return { save, unreadable }
}

/** Comprime y guarda las imágenes; deja en cada pregunta la clave de su imagen. */
export async function attachImages(
  batch: PreparedBatch,
  images: ImageIndex,
  onProgress?: (done: number, total: number) => void,
): Promise<AttachResult> {
  const { save, unreadable } = imageSaver()
  const manual = new Map(batch.looseImages.filter((l) => l.question >= 0).map((l) => [l.question, l]))
  const total = batch.imageCount + manual.size
  let done = 0
  let attached = 0
  const keyFor = async (src?: { path: string; blob: Blob }) => {
    if (!src) return undefined
    const k = await save(src)
    if (k) attached++
    onProgress?.(++done, total)
    return k
  }
  const questions: ParsedQuestion[] = []
  for (const [i, q] of batch.questions.entries()) {
    questions.push({
      ...q,
      image: await keyFor(manual.get(i) ?? (q.imageName ? images.find(q.imageName) : undefined)),
      explanationImage: await keyFor(q.explanationImageName ? images.find(q.explanationImageName) : undefined),
    })
  }
  return { questions, attached, unreadable: [...unreadable] }
}

/** Completa preguntas ya importadas a las que les faltaba el archivo de su imagen. */
export async function attachPending(images: ImageIndex): Promise<{ attached: number; unreadable: string[] }> {
  const { save, unreadable } = imageSaver()
  let attached = 0
  for (const q of Object.values(useStore.getState().questions)) {
    const patch: Partial<Pick<Question, 'image' | 'imageName' | 'explanationImage' | 'explanationImageName'>> = {}
    const front = !q.image && q.imageName ? images.find(q.imageName) : undefined
    const back = !q.explanationImage && q.explanationImageName ? images.find(q.explanationImageName) : undefined
    const fk = front && (await save(front))
    const bk = back && (await save(back))
    if (fk) Object.assign(patch, { image: fk, imageName: undefined })
    if (bk) Object.assign(patch, { explanationImage: bk, explanationImageName: undefined })
    attached += (fk ? 1 : 0) + (bk ? 1 : 0)
    if (fk || bk) useStore.getState().editQuestion(q.id, patch)
  }
  return { attached, unreadable: [...unreadable] }
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }

/** CSV de una materia; si tiene imágenes, un .zip con el CSV y sus imágenes que se puede volver a importar. */
export async function exportDeck(name: string, questions: Question[]): Promise<{ filename: string; blob: Blob }> {
  const safe = name.replace(/[\\/:*?"<>|]/g, '-')
  const names = new Map<string, string>()
  const files: Record<string, Uint8Array> = {}
  for (const k of new Set(questions.flatMap((q) => [q.image, q.explanationImage]))) {
    const b = k && (await getImage(k))
    if (!k || !b) continue
    const f = `${k}.${EXT[b.type] ?? b.type.split('/')[1] ?? 'png'}`
    names.set(k, f)
    files[`imagenes/${f}`] = new Uint8Array(await b.arrayBuffer())
  }
  if (!names.size) return { filename: `${safe}.csv`, blob: new Blob([toCsv(questions)], { type: 'text/csv;charset=utf-8' }) }
  files['preguntas.csv'] = strToU8(toCsv(questions, (k) => names.get(k)))
  return { filename: `${safe}.zip`, blob: new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: 'application/zip' }) }
}
