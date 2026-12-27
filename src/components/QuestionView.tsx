import { Check, Flag, ImageOff, PenLine, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Question } from '../lib/types'
import { cx, LETTERS } from '../lib/utils'
import { useStore } from '../lib/store'
import { useImageUrl } from '../lib/images'
import { Badge } from './ui'

function ImageNotice({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cx('flex items-center gap-2 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 px-4 py-3 text-sm text-amber-800', className)}>
      <ImageOff size={16} className="shrink-0" /> <span className="min-w-0 break-words">{text}</span>
    </div>
  )
}

/** Imagen de una pregunta; al tocarla se ve en grande. `pending`: archivo que pide el CSV y aún no se importa. */
export function QImage({ k, pending, className }: { k?: string; pending?: string; className?: string }) {
  const img = useImageUrl(k)
  const [zoom, setZoom] = useState(false)
  const [broken, setBroken] = useState<string | null>(null)

  useEffect(() => {
    if (!zoom) return
    // En captura: que Escape o Espacio cierren la imagen sin activar los atajos de estudio
    const h = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      e.stopPropagation()
      e.preventDefault()
      setZoom(false)
    }
    window.addEventListener('keydown', h, true)
    return () => window.removeEventListener('keydown', h, true)
  }, [zoom])

  if (!k) return pending ? <ImageNotice text={`Falta la imagen «${pending}». Agrégala desde Materias.`} className={className} /> : null
  if (img.status === 'missing' || broken === k)
    return <ImageNotice text="Esta imagen no se puede mostrar en este dispositivo. Vuelve a agregarla con Editar en Materias." className={className} />
  if (img.status !== 'ready') return <div className={cx('h-40 animate-pulse rounded-2xl bg-slate-100', className)} />
  return (
    <>
      <button type="button" onClick={() => setZoom(true)} className={cx('block w-full cursor-zoom-in', className)} title="Toca para ampliar">
        <img src={img.url} alt="Imagen de la pregunta" onError={() => setBroken(k)} className="mx-auto max-h-[45vh] rounded-2xl border border-line bg-white object-contain" />
      </button>
      {zoom &&
        createPortal(
          <div role="dialog" aria-label="Imagen ampliada" className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-slate-950/85 p-3" onClick={() => setZoom(false)}>
            <img src={img.url} alt="Imagen ampliada" className="max-h-full max-w-full rounded-xl bg-white object-contain" />
          </div>,
          document.body,
        )}
    </>
  )
}

export function TypedAnswer({ text }: { text: string }) {
  if (!text.trim()) return null
  return (
    <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3">
      <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-ink-3">
        <PenLine size={13} /> Lo que escribiste
      </div>
      <p className="text-[15px] leading-relaxed whitespace-pre-line text-ink-2">{text}</p>
    </div>
  )
}

export function QuestionView({
  q,
  order,
  selected,
  revealed,
  onSelect,
  showExplanation = true,
  hideOptions = false,
  typed = '',
}: {
  q: Question
  /** Orden de presentación: order[i] = índice original de la opción mostrada en posición i */
  order: number[]
  selected: number | null
  revealed: boolean
  onSelect?: (original: number) => void
  showExplanation?: boolean
  /** Ocultar las opciones (fase de escribir la respuesta) */
  hideOptions?: boolean
  /** Respuesta escrita antes de ver las opciones */
  typed?: string
}) {
  const deck = useStore((s) => s.decks.find((d) => d.id === q.deckId))
  const toggleFlag = useStore((s) => s.toggleFlag)
  const flagged = useStore((s) => s.questions[q.id]?.flagged)

  return (
    <div className="fade-in" key={q.id}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {deck && (
          <Badge>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: deck.color }} />
            {deck.name}
          </Badge>
        )}
        <Badge tone="brand">{q.topic}</Badge>
        {q.subtopic && <Badge tone="violet">{q.subtopic}</Badge>}
        <button
          onClick={() => toggleFlag(q.id)}
          className={cx(
            'ml-auto inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs transition',
            flagged ? 'bg-amber-50 text-amber-700' : 'text-ink-3 hover:bg-slate-100 hover:text-ink-2',
          )}
          title="Marcar para repasar (tecla M)"
        >
          <Flag size={14} fill={flagged ? 'currentColor' : 'none'} />
          {flagged ? 'Marcada' : 'Marcar'}
        </button>
      </div>

      <h2 className="text-lg leading-relaxed font-medium whitespace-pre-line text-ink sm:text-xl">{q.text}</h2>
      <QImage k={q.image} pending={q.imageName} className="mt-4" />

      {!hideOptions && <TypedAnswer text={typed} />}

      {!hideOptions && !q.flash && (
        <div className="mt-6 space-y-2.5">
          {order.map((orig, i) => {
            const isSel = selected === orig
            const isCorrect = orig === q.answer
            const state = revealed ? (isCorrect ? 'correct' : isSel ? 'wrong' : 'dim') : isSel ? 'selected' : 'idle'
            return (
              <button
                key={orig}
                disabled={!onSelect}
                onClick={() => onSelect?.(orig)}
                className={cx(
                  'group flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-all',
                  onSelect && 'cursor-pointer',
                  state === 'idle' && 'border-line bg-white hover:border-brand-200 hover:bg-brand-50/40',
                  state === 'selected' && 'border-brand-500 bg-brand-50 ring-4 ring-brand-100',
                  state === 'correct' && 'border-emerald-300 bg-emerald-50',
                  state === 'wrong' && 'border-rose-300 bg-rose-50',
                  state === 'dim' && 'border-line bg-white opacity-60',
                )}
              >
                <span
                  className={cx(
                    'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold',
                    state === 'idle' && 'bg-slate-100 text-ink-2 group-hover:bg-brand-100 group-hover:text-brand-700',
                    state === 'selected' && 'bg-brand-500 text-white',
                    state === 'correct' && 'bg-emerald-500 text-white',
                    state === 'wrong' && 'bg-rose-500 text-white',
                    state === 'dim' && 'bg-slate-100 text-ink-3',
                  )}
                >
                  {state === 'correct' ? <Check size={15} strokeWidth={3} /> : state === 'wrong' ? <X size={15} strokeWidth={3} /> : LETTERS[i]}
                </span>
                <span className="pt-0.5 text-[15px] leading-relaxed text-ink">{q.options[orig]}</span>
              </button>
            )
          })}
        </div>
      )}

      {revealed && showExplanation && q.flash && (
        <div className="fade-in mt-5 rounded-2xl border border-brand-200 bg-brand-50/50 p-4">
          <div className="mb-1.5 text-sm font-semibold text-brand-700">Respuesta</div>
          <p className="text-[15px] leading-relaxed whitespace-pre-line text-ink">{q.explanation}</p>
          <QImage k={q.explanationImage} pending={q.explanationImageName} className="mt-3" />
        </div>
      )}

      {revealed && showExplanation && !q.flash && (
        <div
          className={cx(
            'fade-in mt-5 rounded-2xl border p-4',
            selected === q.answer ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50/60',
          )}
        >
          <div className={cx('mb-1.5 flex flex-wrap items-center gap-x-2 text-sm font-semibold', selected === q.answer ? 'text-emerald-700' : 'text-rose-700')}>
            {selected === null ? 'Sin responder' : selected === q.answer ? '¡Correcto!' : 'Incorrecto'}
            <span className="font-normal text-ink-2">
              · Respuesta: {LETTERS[order.indexOf(q.answer)]}) {q.options[q.answer]}
            </span>
          </div>
          {q.explanation && <p className="text-sm leading-relaxed whitespace-pre-line text-ink-2">{q.explanation}</p>}
          <QImage k={q.explanationImage} pending={q.explanationImageName} className="mt-3" />
        </div>
      )}
    </div>
  )
}

export function makeOrder(q: Question, shuffleIt: boolean): number[] {
  const idx = q.options.map((_, i) => i)
  // No mezclar si hay opciones que dependen de su posición ("Todas las anteriores", "A y B"…)
  const positional = q.options.some((o) => /(todas|ninguna|ambas) (las|de las)? ?anteriores|^ambas|^[a-d] y [a-d]\b/i.test(o.trim()))
  if (!shuffleIt || positional) return idx
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[idx[i], idx[j]] = [idx[j], idx[i]]
  }
  return idx
}
