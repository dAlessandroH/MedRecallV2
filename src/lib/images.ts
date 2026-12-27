import { createStore, del, entries, get, keys, set } from 'idb-keyval'
import { useEffect, useState } from 'react'

/** Las imágenes viven en su propia base de IndexedDB, separadas del resto de los datos. */
const imgStore = createStore('medsimulator-images', 'img')

const MAX_SIDE = 1400
const QUALITY = 0.82

/** La imagen no se puede abrir en este navegador (p. ej. HEIC fuera de Safari, o archivo dañado). */
export class ImageFormatError extends Error {}

function loadImg(file: Blob): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => (URL.revokeObjectURL(url), res(img))
    img.onerror = () => (URL.revokeObjectURL(url), rej(new ImageFormatError('Formato de imagen no compatible')))
    img.src = url
  })
}

/** Reduce y comprime una imagen para que la app siga ligera en el iPad. Falla si no se puede mostrar. */
export async function compressImage(file: Blob): Promise<Blob> {
  if (file.type === 'image/svg+xml' || file.type === 'image/gif') {
    await loadImg(file)
    return file
  }
  const bmp = await createImageBitmap(file).catch(() => loadImg(file))
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale))
  const h = Math.max(1, Math.round(bmp.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bmp, 0, 0, w, h)
  if ('close' in bmp) bmp.close()
  const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', QUALITY))
  if (!out) return file
  // HEIC/BMP se convierten siempre: así se ven también en otros dispositivos
  const portable = /^image\/(png|jpeg|webp)$/.test(file.type)
  // Si la "comprimida" pesa más (p. ej. un PNG pequeño de líneas), se queda la original
  return portable && out.size >= file.size ? file : out
}

async function digest(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  if (crypto?.subtle) {
    const h = await crypto.subtle.digest('SHA-1', buf)
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 20)
  }
  // Respaldo sin crypto.subtle (contextos no seguros)
  const u8 = new Uint8Array(buf)
  let h = 0x811c9dc5
  for (let i = 0; i < u8.length; i++) {
    h ^= u8[i]
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16) + '-' + u8.length.toString(16)
}

/** Guarda la imagen comprimida y devuelve su clave (por contenido: no se duplican). */
export async function saveImage(file: Blob): Promise<string> {
  const blob = await compressImage(file)
  const key = 'img_' + (await digest(blob))
  if (!(await get(key, imgStore))) await set(key, blob, imgStore)
  return key
}

export const putImageRaw = (key: string, blob: Blob) => set(key, blob, imgStore)
export const getImage = (key: string) => get<Blob>(key, imgStore)
export const deleteImage = (key: string) => del(key, imgStore)
export const allImageKeys = () => keys(imgStore) as Promise<string[]>
export const allImages = () => entries<string, Blob>(imgStore)

const urlCache = new Map<string, string>()

export type ImageState = { status: 'loading' | 'missing' } | { status: 'ready'; url: string }

export function useImageUrl(key?: string): ImageState {
  // Se guarda junto a su clave para no mostrar nunca la imagen de la pregunta anterior
  const [res, setRes] = useState<{ key: string; state: ImageState } | null>(null)
  useEffect(() => {
    if (!key || urlCache.has(key)) return
    let alive = true
    getImage(key)
      .then((b) => {
        if (b && !urlCache.has(key)) urlCache.set(key, URL.createObjectURL(b))
        const url = urlCache.get(key)
        if (alive) setRes({ key, state: url ? { status: 'ready', url } : { status: 'missing' } })
      })
      .catch(() => alive && setRes({ key, state: { status: 'missing' } }))
    return () => {
      alive = false
    }
  }, [key])
  if (!key) return { status: 'missing' }
  const cached = urlCache.get(key)
  if (cached) return { status: 'ready', url: cached }
  return res?.key === key ? res.state : { status: 'loading' }
}

export function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(r.result as string)
    r.onerror = rej
    r.readAsDataURL(b)
  })
}

export async function dataUrlToBlob(u: string): Promise<Blob> {
  return (await fetch(u)).blob()
}

/** Borra las imágenes que ya ninguna pregunta usa. */
export async function pruneImages(used: Set<string>): Promise<number> {
  let n = 0
  for (const k of await allImageKeys()) {
    if (!used.has(k)) {
      await deleteImage(k)
      n++
    }
  }
  return n
}
