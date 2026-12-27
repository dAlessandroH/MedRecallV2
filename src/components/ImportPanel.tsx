import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardPaste, FileUp, ImageIcon, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { attachImages, prepare, readFiles, type PreparedBatch } from '../lib/importer'
import { LINT_LABEL, lintQuestions, type LintIssue } from '../lib/lint'
import { useStore } from '../lib/store'
import { questionId } from '../lib/csv'
import { cx, normalize, plural } from '../lib/utils'
import { Badge, Button, Card, fieldBase, inputCls, Segmented } from './ui'

interface Pending extends PreparedBatch {
  /** id de materia existente o '' para crear una nueva con `name` */
  target: string
}

export function ImportPanel() {
  const decks = useStore((s) => s.decks)
  const [tab, setTab] = useState<'archivo' | 'pegar'>('archivo')
  const [drag, setDrag] = useState(false)
  const [pasted, setPasted] = useState('')
  const [pasteName, setPasteName] = useState('')
  const [pending, setPending] = useState<Pending[] | null>(null)
  const [images, setImages] = useState<Map<string, Blob>>(new Map())
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<string[] | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const matchDeck = (name: string) => decks.find((d) => normalize(d.name) === normalize(name))?.id ?? ''

  const load = async (files: File[]) => {
    setDone(null)
    setBusy('Leyendo archivos…')
    try {
      const bundle = await readFiles(files)
      if (!bundle.csvs.length) {
        setDone(['No encontré ningún CSV. Elige un .csv o un .zip que tenga uno dentro.'])
        return
      }
      setImages(bundle.images)
      setPending(prepare(bundle).map((b) => ({ ...b, target: matchDeck(b.name) })))
    } catch (e) {
      setDone([`No se pudo leer: ${(e as Error).message}`])
    } finally {
      setBusy(null)
    }
  }

  const reviewPasted = () => {
    if (!pasted.trim()) return
    setDone(null)
    const name = pasteName.trim() || 'Materia sin nombre'
    setImages(new Map())
    setPending(prepare({ csvs: [{ name, text: pasted }], images: new Map() }).map((b) => ({ ...b, target: matchDeck(name) })))
  }

  const doImport = async () => {
    if (!pending) return
    const msgs: string[] = []
    for (const b of pending) {
      if (!b.questions.length) continue
      setBusy(b.imageCount ? `Optimizando imágenes de ${b.name}…` : `Importando ${b.name}…`)
      const qs = await attachImages(b, images, (d, t) => setBusy(`Optimizando imágenes de ${b.name}… ${d}/${t}`))
      const r = useStore.getState().importQuestions(qs, b.errors, b.name, b.target || null)
      const deckName = useStore.getState().decks.find((d) => d.id === r.deckId)?.name ?? b.name
      msgs.push(`${deckName}: ${plural(r.added, 'nueva', 'nuevas')}, ${plural(r.updated, 'actualizada', 'actualizadas')}${b.imageCount ? ` · ${plural(b.imageCount, 'imagen', 'imágenes')}` : ''}`)
    }
    setBusy(null)
    setPending(null)
    setPasted('')
    setDone(msgs.length ? msgs : ['No había preguntas válidas para importar.'])
  }

  if (pending) {
    return (
      <Card className="p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Revisa antes de importar</h2>
          <Button variant="ghost" size="sm" onClick={() => setPending(null)} disabled={!!busy}>
            Cancelar
          </Button>
        </div>
        <div className="space-y-4">
          {pending.map((b, i) => (
            <BatchPreview
              key={i}
              b={b}
              onTarget={(t) => setPending(pending.map((x, k) => (k === i ? { ...x, target: t } : x)))}
              onName={(n) => setPending(pending.map((x, k) => (k === i ? { ...x, name: n } : x)))}
            />
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" onClick={doImport} disabled={!!busy || !pending.some((b) => b.questions.length)}>
            <Upload size={18} /> Importar
          </Button>
          {busy && <span className="text-sm text-ink-2">{busy}</span>}
        </div>
      </Card>
    )
  }

  return (
    <Card className="p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">Agregar preguntas</h2>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'archivo', label: 'Archivo o .zip' },
            { value: 'pegar', label: 'Pegar texto' },
          ]}
        />
      </div>

      {tab === 'archivo' ? (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDrag(false)
            load([...e.dataTransfer.files])
          }}
          className={cx('rounded-2xl border-2 border-dashed px-6 py-8 text-center transition', drag ? 'border-brand-500 bg-brand-50/60' : 'border-line')}
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
            <FileUp size={24} />
          </div>
          <div className="font-medium">Arrastra aquí tu CSV o tu paquete .zip</div>
          <p className="mx-auto mt-1 max-w-lg text-sm text-ink-2">
            El .zip puede traer el CSV y sus imágenes juntos. También puedes elegir el CSV y las imágenes sueltas al mismo tiempo.
          </p>
          <Button variant="primary" className="mt-4" onClick={() => fileRef.current?.click()} disabled={!!busy}>
            <Upload size={16} /> Elegir archivos
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,.txt,.zip,application/zip,image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) load([...e.target.files])
              e.target.value = ''
            }}
          />
        </div>
      ) : (
        <div>
          <input className={inputCls} placeholder="Materia (p. ej. Fisiología II)" value={pasteName} onChange={(e) => setPasteName(e.target.value)} list="materias-existentes" />
          <datalist id="materias-existentes">
            {decks.map((d) => (
              <option key={d.id} value={d.name} />
            ))}
          </datalist>
          <textarea
            className={fieldBase + ' mt-2 h-48 w-full resize-y py-2 font-mono text-xs'}
            placeholder={'"pregunta","opcion_a","opcion_b","opcion_c","opcion_d","respuesta","categoria","explicacion"\n"…"'}
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
          />
          <Button variant="primary" className="mt-3" onClick={reviewPasted} disabled={!pasted.trim()}>
            <ClipboardPaste size={16} /> Revisar
          </Button>
        </div>
      )}

      {busy && <p className="mt-3 text-sm text-ink-2">{busy}</p>}
      {done && (
        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm">
          {done.map((m, i) => (
            <div key={i} className="flex items-start gap-2">
              <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> {m}
            </div>
          ))}
        </div>
      )}

      <details className="mt-4 text-sm text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">Formatos aceptados</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Opción múltiple: <code className="rounded bg-slate-100 px-1 text-xs">pregunta, opcion_a, opcion_b, opcion_c, opcion_d, respuesta, categoria, explicacion</code>
          </li>
          <li>
            Flashcards: <code className="rounded bg-slate-100 px-1 text-xs">pregunta, respuesta</code> (también puede llevar categoria)
          </li>
          <li>
            Imágenes (opcional): columnas <code className="rounded bg-slate-100 px-1 text-xs">imagen</code> y <code className="rounded bg-slate-100 px-1 text-xs">imagen_explicacion</code> con el nombre del archivo, p. ej. <code className="rounded bg-slate-100 px-1 text-xs">espirometria.png</code>
          </li>
          <li>Reimportar el mismo archivo actualiza las preguntas sin perder tu progreso.</li>
        </ul>
      </details>
    </Card>
  )
}

function BatchPreview({ b, onTarget, onName }: { b: Pending; onTarget: (t: string) => void; onName: (n: string) => void }) {
  const decks = useStore((s) => s.decks)
  const questions = useStore((s) => s.questions)
  const [open, setOpen] = useState(false)

  const issues: LintIssue[] = useMemo(() => {
    // Cuenta lo que ya hay en la materia destino (sin contar preguntas que se van a actualizar)
    const existing = new Map<string, number>()
    if (b.target) {
      const incoming = new Set(b.questions.map((q) => questionId(b.target, q.text)))
      for (const q of Object.values(questions)) {
        if (q.deckId === b.target && !incoming.has(q.id)) existing.set(q.category, (existing.get(q.category) ?? 0) + 1)
      }
    }
    return lintQuestions(b.questions, existing)
  }, [b, questions])

  const flash = b.questions.filter((q) => q.flash).length
  const topics = new Set(b.questions.map((q) => q.category)).size
  const byKind = new Map<string, number>()
  for (const i of issues) byKind.set(i.kind, (byKind.get(i.kind) ?? 0) + 1)

  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className={fieldBase + ' w-auto max-w-full'} value={b.target} onChange={(e) => onTarget(e.target.value)}>
          <option value="">Nueva materia: {b.name}</option>
          {decks.map((d) => (
            <option key={d.id} value={d.id}>
              Agregar a: {d.name}
            </option>
          ))}
        </select>
        {!b.target && <input className={fieldBase + ' w-56'} value={b.name} onChange={(e) => onName(e.target.value)} aria-label="Nombre de la materia" />}
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        <Badge tone="brand" className="px-2.5 py-1">
          {plural(b.questions.length, 'pregunta', 'preguntas')}
        </Badge>
        {flash > 0 && <Badge tone="violet" className="px-2.5 py-1">{plural(flash, 'flashcard', 'flashcards')}</Badge>}
        <Badge className="px-2.5 py-1">{plural(topics, 'tema', 'temas')}</Badge>
        {b.imageCount > 0 && (
          <Badge tone="sky" className="px-2.5 py-1">
            <ImageIcon size={12} /> {plural(b.imageCount, 'imagen', 'imágenes')}
          </Badge>
        )}
      </div>

      {b.missingImages.length > 0 && (
        <p className="mt-3 flex items-start gap-2 text-sm text-amber-700">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          Faltan {plural(b.missingImages.length, 'imagen', 'imágenes')}: {b.missingImages.slice(0, 4).join(', ')}
          {b.missingImages.length > 4 && '…'}. Importa el .zip completo o elige las imágenes junto con el CSV.
        </p>
      )}
      {b.errors.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-xs text-rose-700">
          {b.errors.slice(0, 5).map((e, k) => (
            <li key={k}>{e}</li>
          ))}
          {b.errors.length > 5 && <li>…y {b.errors.length - 5} más</li>}
        </ul>
      )}

      {issues.length > 0 ? (
        <div className="mt-3">
          <button className="flex cursor-pointer items-center gap-2 text-sm text-amber-700" onClick={() => setOpen(!open)}>
            <AlertTriangle size={16} />
            {[...byKind.entries()].map(([k, n]) => `${n} ${LINT_LABEL[k as LintIssue['kind']].toLowerCase()}`).join(' · ')}
            <ChevronDown size={14} className={cx('transition', open && 'rotate-180')} />
          </button>
          {open && (
            <ul className="mt-2 space-y-1.5 text-sm">
              {issues.map((i, k) => (
                <li key={k} className="rounded-xl bg-amber-50/70 px-3 py-2">
                  <div className="font-medium text-amber-800">{i.text}</div>
                  {i.question && <div className="line-clamp-2 text-xs text-ink-2">{i.question}</div>}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1 text-xs text-ink-3">Son solo avisos: puedes importar igual.</p>
        </div>
      ) : (
        b.questions.length > 0 && (
          <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700">
            <CheckCircle2 size={16} /> Sin problemas detectados
          </p>
        )
      )}
    </div>
  )
}
