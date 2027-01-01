import { Coffee, Hourglass, Pause, Play, RotateCcw, SkipForward, Volume2, X } from 'lucide-react'
import { useEffect, useState, type MouseEvent } from 'react'
import {
  canNotify,
  chime,
  dismissNotice,
  enableNotify,
  PHASE_LABEL,
  restart,
  setConfig,
  setOpen,
  skip,
  start,
  startEngine,
  startFocus,
  toggle,
  useClock,
  usePomodoro,
  type Phase,
} from '../lib/pomodoro'
import { cx, DAY, dayKey, plural } from '../lib/utils'
import { Button, Chip, Field, inputCls, Modal, Ring, Toggle } from './ui'

const COLOR: Record<Phase, string> = { focus: '#6366f1', short: '#10b981', long: '#10b981' }
const PRESETS = [
  { label: '25 / 5', focus: 25, short: 5, long: 15 },
  { label: '50 / 10', focus: 50, short: 10, long: 20 },
  { label: '90 / 20', focus: 90, short: 20, long: 30 },
]

function useTimer() {
  const now = useClock((c) => c.now)
  const s = usePomodoro()
  const left = Math.min(s.total, Math.max(0, s.endsAt !== null ? s.endsAt - now : (s.left ?? s.total)))
  const sec = Math.ceil(left / 1000)
  return {
    ...s,
    running: s.endsAt !== null,
    started: s.endsAt !== null || s.left !== null,
    clock: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`,
    progress: 1 - left / s.total,
  }
}

/** Suelta el foco tras un clic: si no, la barra espaciadora del repaso volvería a pulsar el botón */
const click = (fn: () => void) => (e: MouseEvent<HTMLButtonElement>) => {
  if (e.detail > 0) e.currentTarget.blur()
  fn()
}

const PhaseIcon = ({ phase, size }: { phase: Phase; size: number }) => (phase === 'focus' ? <Hourglass size={size} /> : <Coffee size={size} />)

/** Tarjeta de la barra lateral */
export function PomodoroWidget() {
  const t = useTimer()
  return (
    <div className="flex items-center gap-1 rounded-2xl border border-line bg-white p-2">
      <button onClick={click(() => setOpen(true))} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl text-left" aria-label="Abrir Pomodoro">
        <Ring value={t.progress} size={36} stroke={4} color={COLOR[t.phase]}>
          <span style={{ color: COLOR[t.phase] }}>
            <PhaseIcon phase={t.phase} size={14} />
          </span>
        </Ring>
        <span className="min-w-0">
          <span className="block text-sm leading-tight font-semibold text-ink tnum">{t.clock}</span>
          <span className="block truncate text-[11px] text-ink-3">{t.started ? PHASE_LABEL[t.phase] + (t.running ? '' : ' · en pausa') : t.phase === 'focus' ? 'Pomodoro' : PHASE_LABEL[t.phase]}</span>
        </span>
      </button>
      <button
        onClick={click(toggle)}
        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-ink-2 hover:bg-slate-100 hover:text-ink"
        aria-label={t.running ? 'Pausar Pomodoro' : 'Iniciar Pomodoro'}
      >
        {t.running ? <Pause size={17} /> : <Play size={17} />}
      </button>
    </div>
  )
}

/** Botón de la barra superior en pantallas pequeñas */
export function PomodoroChip() {
  const t = useTimer()
  return (
    <button
      onClick={click(() => setOpen(true))}
      className={cx(
        'flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold tnum',
        t.phase !== 'focus' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : t.running ? 'border-brand-200 bg-brand-50 text-brand-700' : 'border-line bg-white text-ink-2',
      )}
      aria-label="Abrir Pomodoro"
    >
      {t.started && !t.running ? <Pause size={14} /> : <PhaseIcon phase={t.phase} size={14} />}
      {t.clock}
    </button>
  )
}

/** Motor, panel y avisos: se monta una sola vez en App */
export function PomodoroHost() {
  useEffect(startEngine, [])
  return (
    <>
      <TabTitle />
      <Panel />
      <Notice />
    </>
  )
}

function TabTitle() {
  const t = useTimer()
  const text = t.running ? `${t.clock} · ${PHASE_LABEL[t.phase]}` : null
  useEffect(() => {
    if (!text) return
    const base = document.title
    document.title = text
    return () => {
      document.title = base
    }
  }, [text])
  return null
}

function Panel() {
  const t = useTimer()
  const [denied, setDenied] = useState(false)

  useEffect(() => {
    if (!t.open) return
    // En captura: que las teclas no lleguen a los atajos del repaso o del simulacro
    const h = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [t.open])

  const today = t.log[dayKey(Date.now())] ?? { count: 0, minutes: 0 }
  const week = Array.from({ length: 7 }, (_, i) => t.log[dayKey(Date.now() - i * DAY)]?.minutes ?? 0).reduce((a, b) => a + b, 0)
  const { cfg } = t

  return (
    <Modal open={t.open} onClose={() => setOpen(false)} title="Pomodoro">
      <div className="flex flex-col items-center">
        <Ring value={t.progress} size={184} stroke={10} color={COLOR[t.phase]}>
          <div className="text-4xl font-semibold tracking-tight tnum">{t.clock}</div>
          <div className="mt-1 text-sm text-ink-2">{PHASE_LABEL[t.phase]}</div>
        </Ring>
        <div className="mt-4 flex flex-wrap justify-center gap-1.5" role="img" aria-label={`${t.done} de ${cfg.cycle} pomodoros para el descanso largo`}>
          {Array.from({ length: cfg.cycle }, (_, i) => (
            <span key={i} className={cx('h-2 w-2 rounded-full', i < t.done ? 'bg-brand-500' : 'bg-slate-200')} />
          ))}
        </div>
        <div className="mt-5 flex items-center gap-2">
          <Button variant="ghost" className="max-sm:px-2! max-sm:[&>svg]:hidden" onClick={restart} disabled={!t.started}>
            <RotateCcw size={16} /> Reiniciar
          </Button>
          <Button variant="primary" onClick={toggle} className="w-32">
            {t.running ? <Pause size={16} /> : <Play size={16} />}
            {t.running ? 'Pausar' : t.started ? 'Continuar' : 'Empezar'}
          </Button>
          <Button variant="ghost" className="max-sm:px-2! max-sm:[&>svg]:hidden" onClick={skip}>
            <SkipForward size={16} /> Saltar
          </Button>
        </div>
        <p className="mt-4 text-center text-sm text-ink-2">
          Hoy: <b className="text-ink">{plural(today.count, 'pomodoro', 'pomodoros')}</b> · {today.minutes} min
          <span className="text-ink-3"> · Últimos 7 días: {week} min</span>
        </p>
      </div>

      <div className="mt-5 border-t border-line pt-5">
        <div className="mb-4 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Chip key={p.label} active={cfg.focus === p.focus && cfg.short === p.short && cfg.long === p.long} onClick={() => setConfig({ focus: p.focus, short: p.short, long: p.long })}>
              {p.label}
            </Chip>
          ))}
        </div>
        <div className="grid grid-cols-2 items-end gap-3">
          <NumberField label="Enfoque (min)" value={cfg.focus} max={180} onChange={(focus) => setConfig({ focus })} />
          <NumberField label="Descanso (min)" value={cfg.short} max={60} onChange={(short) => setConfig({ short })} />
          <NumberField label="Descanso largo (min)" value={cfg.long} max={90} onChange={(long) => setConfig({ long })} />
          <NumberField label="Pomodoros por ciclo" value={cfg.cycle} max={12} onChange={(cycle) => setConfig({ cycle })} />
        </div>
        {t.started && <p className="mt-2 text-xs text-ink-3">Los cambios de duración se aplican desde la siguiente fase, o al reiniciar.</p>}
        <div className="mt-2 divide-y divide-line">
          <Toggle checked={cfg.autoBreak} onChange={(autoBreak) => setConfig({ autoBreak })} label="Empezar los descansos automáticamente" />
          <Toggle checked={cfg.autoFocus} onChange={(autoFocus) => setConfig({ autoFocus })} label="Empezar el siguiente pomodoro automáticamente" />
          <Toggle
            checked={cfg.sound}
            onChange={(sound) => {
              setConfig({ sound })
              if (sound) chime()
            }}
            label="Sonido al terminar"
          />
          {canNotify && (
            <Toggle
              checked={cfg.notify}
              onChange={async (on) => {
                if (on) setDenied(!(await enableNotify()))
                else setConfig({ notify: false })
              }}
              label="Notificación si estás en otra pestaña"
              hint={denied ? 'El navegador no dio permiso. Actívalo en la configuración del sitio.' : undefined}
            />
          )}
        </div>
        {cfg.sound && (
          <Button size="sm" variant="ghost" className="mt-1 -ml-3" onClick={() => chime()}>
            <Volume2 size={15} /> Probar sonido
          </Button>
        )}
      </div>
    </Modal>
  )
}

function NumberField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (n: number) => void }) {
  // Borrador local: permite vaciar el campo mientras escribes
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Field label={label}>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={max}
        className={inputCls}
        value={draft ?? value}
        onChange={(e) => {
          setDraft(e.target.value)
          const n = Number(e.target.value)
          if (n >= 1 && n <= max) onChange(n)
        }}
        onBlur={() => {
          const n = Number(draft)
          if (draft && n > max) onChange(max)
          setDraft(null)
        }}
      />
    </Field>
  )
}

const timeOf = new Intl.DateTimeFormat('es-MX', { hour: 'numeric', minute: '2-digit' })

function Notice() {
  const { notice, running, open, phase, cfg } = useTimer()

  useEffect(() => {
    if (!notice || !running) return
    const id = setTimeout(dismissNotice, 15_000)
    return () => clearTimeout(id)
  }, [notice, running])

  if (!notice || open) return null
  const focusEnded = notice.ended === 'focus'
  const text = focusEnded
    ? running
      ? `Tu descanso de ${cfg[phase]} min ya empezó.`
      : `Toca un descanso de ${cfg[phase]} min.`
    : running
      ? `Ya empezaron ${cfg.focus} min de enfoque.`
      : `¿Listo para otros ${cfg.focus} min?`
  return (
    <div role="status" className="card fade-in fixed inset-x-4 top-16 z-40 p-4 shadow-lg md:inset-x-auto md:top-auto md:right-6 md:bottom-6 md:w-80">
      <div className="flex items-start gap-3">
        <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', focusEnded ? 'bg-emerald-50 text-emerald-600' : 'bg-brand-50 text-brand-500')}>
          <PhaseIcon phase={phase} size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{focusEnded ? '¡Pomodoro terminado!' : 'Se acabó el descanso'}</div>
          <p className="mt-0.5 text-sm text-ink-2">
            {notice.late && `Terminó a las ${timeOf.format(notice.at).replace(/\.$/, '')}. `}
            {text}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!running && (
              <Button size="sm" variant="primary" onClick={click(start)}>
                <Play size={14} /> {focusEnded ? 'Empezar descanso' : 'Empezar'}
              </Button>
            )}
            {focusEnded && (
              <Button size="sm" variant="ghost" onClick={click(startFocus)}>
                Saltar descanso
              </Button>
            )}
          </div>
        </div>
        <button onClick={click(dismissNotice)} className="cursor-pointer rounded-lg p-1 text-ink-3 hover:bg-slate-100 hover:text-ink" aria-label="Cerrar aviso">
          <X size={16} />
        </button>
      </div>
    </div>
  )
}
