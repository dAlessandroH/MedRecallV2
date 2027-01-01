import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { clamp, dayKey } from './utils'

export type Phase = 'focus' | 'short' | 'long'

export interface PomodoroConfig {
  /** Minutos */
  focus: number
  short: number
  long: number
  /** Pomodoros antes del descanso largo */
  cycle: number
  autoBreak: boolean
  autoFocus: boolean
  sound: boolean
  notify: boolean
}

export interface PomodoroLog {
  [day: string]: { count: number; minutes: number }
}

export interface PomodoroBackup {
  cfg: PomodoroConfig
  log: PomodoroLog
}

/** Aviso al terminar una fase */
export interface PomodoroNotice {
  ended: Phase
  at: number
  /** Terminó con la app cerrada o el equipo suspendido */
  late: boolean
}

interface PomodoroState extends PomodoroBackup {
  phase: Phase
  /** Hora de término si está corriendo. Se guarda la hora (no un contador) para que siga exacto al recargar o en segundo plano. */
  endsAt: number | null
  /** ms restantes si está en pausa; null si la fase no ha empezado */
  left: number | null
  /** Duración de la fase actual (ms) */
  total: number
  /** Pomodoros completados del ciclo actual */
  done: number
  open: boolean
  notice: PomodoroNotice | null
}

export const DEFAULT_CONFIG: PomodoroConfig = {
  focus: 25,
  short: 5,
  long: 15,
  cycle: 4,
  autoBreak: true,
  autoFocus: false,
  sound: true,
  notify: false,
}

export const PHASE_LABEL: Record<Phase, string> = { focus: 'Enfoque', short: 'Descanso', long: 'Descanso largo' }

const ms = (cfg: PomodoroConfig, phase: Phase) => cfg[phase] * 60_000
const fresh = (cfg: PomodoroConfig, phase: Phase) => ({ phase, total: ms(cfg, phase), endsAt: null, left: null })

export const usePomodoro = create<PomodoroState>()(
  persist(
    (): PomodoroState => ({
      cfg: DEFAULT_CONFIG,
      log: {},
      ...fresh(DEFAULT_CONFIG, 'focus'),
      done: 0,
      open: false,
      notice: null,
    }),
    {
      name: 'medsimulator-pomodoro',
      storage: createJSONStorage(() => localStorage),
      partialize: ({ open: _o, notice: _n, ...s }) => s,
      merge: (saved, current) => {
        const p = (saved ?? {}) as Partial<PomodoroState>
        return { ...current, ...p, cfg: { ...DEFAULT_CONFIG, ...p.cfg } }
      },
    },
  ),
)

const { getState: get, setState: set } = usePomodoro

/** Reloj aparte: cambia dos veces por segundo sin reescribir lo guardado */
export const useClock = create(() => ({ now: Date.now() }))

/* ---------- Acciones ---------- */

export function start() {
  unlockAudio()
  const s = get()
  if (s.endsAt !== null) return
  const now = Date.now()
  useClock.setState({ now })
  set({ endsAt: now + (s.left ?? s.total), left: null, notice: null })
}

export function pause() {
  const s = get()
  if (s.endsAt === null) return
  set({ endsAt: null, left: Math.max(1000, s.endsAt - Date.now()) })
}

export const toggle = () => (get().endsAt === null ? start() : pause())

/** Vuelve a empezar la fase actual, detenida */
export function restart() {
  const s = get()
  set({ ...fresh(s.cfg, s.phase), notice: null })
}

/** Pasa a la siguiente fase; un pomodoro saltado no cuenta */
export function skip() {
  const s = get()
  const running = s.endsAt !== null
  set({ ...fresh(s.cfg, s.phase === 'focus' ? 'short' : 'focus'), notice: null, ...(s.phase === 'long' ? { done: 0 } : {}) })
  if (running) start()
}

/** Salta el descanso y empieza el siguiente pomodoro */
export function startFocus() {
  const s = get()
  set({ ...fresh(s.cfg, 'focus'), ...(s.phase === 'long' ? { done: 0 } : {}) })
  start()
}

export function setConfig(patch: Partial<PomodoroConfig>) {
  const s = get()
  const cfg = cleanConfig({ ...s.cfg, ...patch })
  // Si la fase ya empezó, la nueva duración se usa a partir de la siguiente
  const idle = s.endsAt === null && s.left === null
  set({ cfg, ...(idle ? { total: ms(cfg, s.phase) } : {}) })
}

export const setOpen = (open: boolean) => set({ open })
export const dismissNotice = () => set({ notice: null })

function cleanConfig(c: PomodoroConfig): PomodoroConfig {
  const n = (v: unknown, hi: number, def: number) => (Number.isFinite(v) ? clamp(Math.round(v as number), 1, hi) : def)
  return {
    ...c,
    focus: n(c.focus, 180, DEFAULT_CONFIG.focus),
    short: n(c.short, 60, DEFAULT_CONFIG.short),
    long: n(c.long, 90, DEFAULT_CONFIG.long),
    cycle: n(c.cycle, 12, DEFAULT_CONFIG.cycle),
  }
}

/* ---------- Respaldo ---------- */

export const exportPomodoro = (): PomodoroBackup => ({ cfg: get().cfg, log: get().log })

export function restorePomodoro(b?: Partial<PomodoroBackup>) {
  const cfg = cleanConfig({ ...DEFAULT_CONFIG, ...b?.cfg })
  set({ cfg, log: b?.log ?? {}, ...fresh(cfg, 'focus'), done: 0, notice: null })
}

/* ---------- Motor ---------- */

function finish(now: number) {
  // Otra pestaña pudo haber cerrado esta fase: se lee lo último guardado para no contarla dos veces
  usePomodoro.persist.rehydrate()
  const s = get()
  if (s.endsAt === null || s.endsAt > now) return
  const at = s.endsAt
  const late = now - at > 60_000
  const wasFocus = s.phase === 'focus'
  const done = wasFocus ? s.done + 1 : s.phase === 'long' ? 0 : s.done
  const next: Phase = !wasFocus ? 'focus' : done >= s.cfg.cycle ? 'long' : 'short'
  const auto = !late && (wasFocus ? s.cfg.autoBreak : s.cfg.autoFocus)
  let log = s.log
  if (wasFocus) {
    const k = dayKey(at)
    const d = log[k] ?? { count: 0, minutes: 0 }
    log = { ...log, [k]: { count: d.count + 1, minutes: d.minutes + Math.round(s.total / 60_000) } }
  }
  const nextState = fresh(s.cfg, next)
  set({ ...nextState, done, log, notice: { ended: s.phase, at, late }, ...(auto ? { endsAt: now + nextState.total } : {}) })
  if (late) return
  if (s.cfg.sound) chime(wasFocus)
  if (s.cfg.notify && document.hidden) systemNotice(wasFocus, s.cfg[next])
}

function tick() {
  const now = Date.now()
  useClock.setState({ now })
  const { endsAt } = get()
  if (endsAt === null || now < endsAt) return
  // Con varias pestañas abiertas, la visible se adelanta a las ocultas
  if (document.hidden && now < endsAt + 1500) return
  finish(now)
}

/** Arranca el reloj. Usa un worker porque el navegador frena los temporizadores de las pestañas ocultas. */
export function startEngine(): () => void {
  let worker: Worker | null = null
  let timer = 0
  let url = ''
  const run = () => {
    if (worker || timer) return
    try {
      url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),500)'], { type: 'text/javascript' }))
      worker = new Worker(url)
      worker.onmessage = tick
      worker.onerror = () => {
        halt()
        timer = window.setInterval(tick, 500)
      }
    } catch {
      timer = window.setInterval(tick, 500)
    }
  }
  const halt = () => {
    worker?.terminate()
    worker = null
    if (url) URL.revokeObjectURL(url)
    url = ''
    clearInterval(timer)
    timer = 0
  }
  const sync = () => (get().endsAt === null ? halt() : run())
  const onStorage = (e: StorageEvent) => {
    if (e.key === 'medsimulator-pomodoro') usePomodoro.persist.rehydrate()
  }
  const unsub = usePomodoro.subscribe(sync)
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', tick)
  // Tras recargar, el navegador solo permite sonido después de un toque
  const wake = () => get().endsAt !== null && unlockAudio()
  window.addEventListener('pointerdown', wake)
  tick()
  sync()
  return () => {
    halt()
    unsub()
    window.removeEventListener('storage', onStorage)
    document.removeEventListener('visibilitychange', tick)
    window.removeEventListener('pointerdown', wake)
  }
}

/* ---------- Avisos ---------- */

let audio: AudioContext | null = null

function unlockAudio() {
  try {
    audio ??= new AudioContext()
    if (audio.state !== 'running') audio.resume().catch(() => {})
  } catch {
    /* sin audio */
  }
}

/** Campanita de tres notas: sube al terminar el enfoque, baja al terminar el descanso */
export function chime(up = true) {
  unlockAudio()
  if (!audio) return
  const notes = up ? [523.25, 659.25, 783.99] : [783.99, 659.25, 523.25]
  const t0 = audio.currentTime + 0.05
  notes.forEach((f, i) => {
    const t = t0 + i * 0.22
    const osc = audio!.createOscillator()
    const gain = audio!.createGain()
    osc.frequency.value = f
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.25, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9)
    osc.connect(gain).connect(audio!.destination)
    osc.start(t)
    osc.stop(t + 1)
  })
}

export const canNotify = typeof window !== 'undefined' && 'Notification' in window

/** Activa los avisos del sistema; devuelve false si el navegador no dio permiso */
export async function enableNotify(): Promise<boolean> {
  const ok = canNotify && (await Notification.requestPermission()) === 'granted'
  setConfig({ notify: ok })
  return ok
}

async function systemNotice(wasFocus: boolean, minutes: number) {
  if (!canNotify || Notification.permission !== 'granted') return
  const title = wasFocus ? '¡Pomodoro terminado!' : 'Se acabó el descanso'
  const options = { body: wasFocus ? `Descansa ${minutes} min.` : `Siguen ${minutes} min de enfoque.`, icon: './favicon.svg', tag: 'pomodoro' }
  try {
    const n = new Notification(title, options)
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {
    // Android e iPad solo permiten avisos a través del service worker
    const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
    reg?.showNotification(title, options).catch(() => {})
  }
}
