import { exportData } from './store'
import type { PersistedData } from './types'
import { exportPomodoro, type PomodoroBackup } from './pomodoro'
import { blobToDataUrl, dataUrlToBlob, getImage, putImageRaw } from './images'

export interface BackupFile extends PersistedData {
  /** Imágenes usadas por las preguntas (data URL), para no perderlas al cambiar de dispositivo */
  images?: Record<string, string>
  /** Duraciones y pomodoros completados */
  pomodoro?: PomodoroBackup
}

export async function buildBackup(): Promise<BackupFile> {
  const data = exportData()
  const used = new Set<string>()
  for (const q of Object.values(data.questions)) {
    if (q.image) used.add(q.image)
    if (q.explanationImage) used.add(q.explanationImage)
  }
  const images: Record<string, string> = {}
  for (const k of used) {
    const b = await getImage(k)
    if (b) images[k] = await blobToDataUrl(b)
  }
  return { ...data, images, pomodoro: exportPomodoro() }
}

export async function restoreImages(b: BackupFile): Promise<number> {
  let n = 0
  for (const [k, u] of Object.entries(b.images ?? {})) {
    await putImageRaw(k, await dataUrlToBlob(u))
    n++
  }
  return n
}
