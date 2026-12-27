import { AlertTriangle, CheckCircle2, ChevronDown, ClipboardPaste, FileUp, FolderOpen, ImageIcon, Upload } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { attachImages, attachPending, fileName, fromDrop, fromFileList, ImageIndex, prepare, readFiles, type LooseImage, type PreparedBatch, type SourceFile } from '../lib/importer'
import { LINT_LABEL, lintQuestions, type LintIssue } from '../lib/lint'
import { useStore } from '../lib/store'
import { questionId } from '../lib/csv'
import { cx, normalize, plural } from '../lib/utils'
import { Badge, Button, Card, fieldBase, inputCls, Segmented } from './ui'

interface Pending extends PreparedBatch {
  /** id de materia existente o '' para crear una nueva con `name` */
  target: string
}

interface Message {
  text: string
  warn?: boolean
}

const unreadableMsg = (names: string[]): Message[] =>
  names.length ? [{ text: `Este navegador no pudo abrir: ${names.join(', ')}. Conviértelas a JPG o PNG y vuelve a agregarlas.`, warn: true }] : []

/** En algunos iPad no se pueden elegir carpetas: ahí se usa el .zip */
const FOLDERS = 'webkitdirectory' in HTMLInputElement.prototype

export function ImportPanel() {
  const decks = useStore((s) => s.decks)
  const [tab, setTab] = useState<'archivo' | 'pegar'>('archivo')
  const [drag, setDrag] = useState(false)
  const [pasted, setPasted] = useState('')
  const [pasteName, setPasteName] = useState('')
  const [pending, setPending] = useState<Pending[] | null>(null)
  const [images, setImages] = useState<ImageIndex>(() => new ImageIndex())
  const [unused, setUnused] = useState<string[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<Message[] | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const folderRef = useRef<HTMLInputElement>(null)

  const matchDeck = (name: string) => decks.find((d) => normalize(d.name) === normalize(name))?.id ?? ''

  /** Materia destino propuesta. El nombre del CSV ("preguntas") se repite entre paquetes: solo cuenta si comparten preguntas. */
  const targetFor = (b: PreparedBatch) => {
    const own = matchDeck(b.name)
    if (own || !b.altName) return own
    const alt = matchDeck(b.altName)
    const existing = useStore.getState().questions
    return alt && b.questions.some((q) => existing[questionId(alt, q.text)]) ? alt : ''
  }

  const load = async (source: SourceFile[] | Promise<SourceFile[]>) => {
    setDone(null)
    setBusy('Leyendo archivos…')
    try {
      const bundle = await readFiles(await source)
      if (!bundle.csvs.length) {
        if (!bundle.images.items.length) {
          setDone([{ text: 'No encontré ningún CSV ni imágenes. Elige un .csv, una carpeta o un .zip.', warn: true }])
          return
        }
        // Solo imágenes: completa las preguntas que las estaban esperando
        setBusy('Buscando las preguntas de esas imágenes…')
        const r = await attachPending(bundle.images)
        setDone([
          r.attached
            ? { text: `Listo: ${plural(r.attached, 'imagen agregada', 'imágenes agregadas')} a preguntas que ya tenías.` }
            : { text: 'Ninguna pregunta está esperando esas imágenes. Elige también el CSV, o agrégalas con Editar en cada pregunta.', warn: true },
          ...unreadableMsg(r.unreadable),
        ])
        return
      }
      const { batches, unused } = prepare(bundle)
      setUnused(unused)
      setImages(bundle.images)
      setPending(batches.map((b) => ({ ...b, target: targetFor(b) })))
    } catch (e) {
      setDone([{ text: `No se pudo leer: ${(e as Error).message}`, warn: true }])
    } finally {
      setBusy(null)
    }
  }

  const reviewPasted = () => {
    if (!pasted.trim()) return
    setDone(null)
    const name = pasteName.trim() || 'Materia sin nombre'
    const none = new ImageIndex()
    setImages(none)
    setUnused([])
    setPending(prepare({ csvs: [{ name, text: pasted }], images: none }).batches.map((b) => ({ ...b, target: matchDeck(name) })))
  }

  const doImport = async () => {
    if (!pending) return
    const msgs: Message[] = []
    try {
      for (const b of pending) {
        if (!b.questions.length) continue
        setBusy(b.imageCount ? `Optimizando imágenes de ${b.name}…` : `Importando ${b.name}…`)
        const { questions: qs, attached, unreadable } = await attachImages(b, images, (d, t) => setBusy(`Optimizando imágenes de ${b.name}… ${d}/${t}`))
        const r = useStore.getState().importQuestions(qs, b.errors, b.name, b.target || null)
        const deckName = useStore.getState().decks.find((d) => d.id === r.deckId)?.name ?? b.name
        msgs.push({ text: `${deckName}: ${plural(r.added, 'nueva', 'nuevas')}, ${plural(r.updated, 'actualizada', 'actualizadas')}${attached ? ` · ${plural(attached, 'imagen', 'imágenes')}` : ''}` })
        msgs.push(...unreadableMsg(unreadable))
      }
      setPending(null)
      setPasted('')
      setDone(msgs.length ? msgs : [{ text: 'No había preguntas válidas para importar.', warn: true }])
    } catch {
      setPending(null)
      setDone([...msgs, { text: 'No se pudieron guardar las imágenes. Revisa si queda espacio en el dispositivo e inténtalo de nuevo.', warn: true }])
    } finally {
      setBusy(null)
    }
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
              onLoose={(l) => setPending(pending.map((x, k) => (k === i ? { ...x, looseImages: l } : x)))}
            />
          ))}
        </div>
        {unused.length > 0 && (
          <p className="mt-4 flex items-start gap-2 text-sm text-amber-700">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>
              Ningún CSV menciona {plural(unused.length, 'esta imagen', 'estas imágenes')}: {unused.slice(0, 4).join(', ')}
              {unused.length > 4 && '…'}. No se importarán. Para asignarlas a mano, importa un CSV a la vez.
            </span>
          </p>
        )}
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
            load(fromDrop(e.dataTransfer))
          }}
          className={cx('rounded-2xl border-2 border-dashed px-6 py-8 text-center transition', drag ? 'border-brand-500 bg-brand-50/60' : 'border-line')}
        >
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-500">
            <FileUp size={24} />
          </div>
          <div className="font-medium">Arrastra aquí tu CSV, tu carpeta o tu paquete .zip</div>
          <p className="mx-auto mt-1 max-w-lg text-sm text-ink-2">
            La carpeta o el .zip pueden traer el CSV y sus imágenes juntos. Si ya importaste el CSV, puedes agregar solo las imágenes que falten.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button variant="primary" onClick={() => fileRef.current?.click()} disabled={!!busy}>
              <Upload size={16} /> Elegir archivos
            </Button>
            {FOLDERS && (
              <Button onClick={() => folderRef.current?.click()} disabled={!!busy}>
                <FolderOpen size={16} /> Elegir carpeta
              </Button>
            )}
          </div>
          <input
            ref={folderRef}
            type="file"
            multiple
            className="hidden"
            {...({ webkitdirectory: '' } as object)}
            onChange={(e) => {
              if (e.target.files?.length) load(fromFileList(e.target.files))
              e.target.value = ''
            }}
          />
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,.txt,.zip,application/zip,image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) load(fromFileList(e.target.files))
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
        <div className={cx('mt-4 space-y-1 rounded-2xl border p-4 text-sm', done.some((m) => m.warn) ? 'border-amber-200 bg-amber-50/60' : 'border-emerald-200 bg-emerald-50/60')}>
          {done.map((m, i) => (
            <div key={i} className="flex items-start gap-2">
              {m.warn ? <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />} {m.text}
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
          <li>Reimportar el mismo archivo actualiza las preguntas sin perder tu progreso ni las imágenes que ya tenían.</li>
        </ul>
      </details>
    </Card>
  )
}

function Thumb({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return <img src={url || undefined} alt="" className="h-14 w-20 shrink-0 rounded-lg border border-line bg-white object-contain" />
}

/** Imágenes que el CSV no menciona: se eligen a mano (con sugerencia si el nombre trae el número de pregunta). */
function LooseImages({ b, onChange }: { b: Pending; onChange: (l: LooseImage[]) => void }) {
  const list = b.looseImages
  const suggested = list.some((l) => l.suggested && l.question >= 0)
  const pick = (i: number, question: number) =>
    onChange(list.map((l, k) => (k === i ? { ...l, question, suggested: false } : question >= 0 && l.question === question ? { ...l, question: -1, suggested: false } : l)))
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
      <p className="flex items-start gap-2 text-sm text-amber-800">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        <span>
          El CSV no dice a qué pregunta {list.length === 1 ? 'pertenece esta imagen' : `pertenecen estas ${list.length} imágenes`}. Elige la pregunta de cada una; las que dejes sin elegir no se importan.
          {suggested && ' Propuse algunas por el número en el nombre del archivo: revísalas.'}
        </span>
      </p>
      <ul className="mt-3 max-h-96 space-y-2 overflow-y-auto">
        {list.map((l, i) => (
          <li key={l.path} className="flex items-center gap-3">
            <Thumb blob={l.blob} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs text-ink-2">{fileName(l.path)}</div>
              <select className={fieldBase + ' mt-1 w-full'} value={l.question} onChange={(e) => pick(i, Number(e.target.value))} aria-label={`Pregunta para ${fileName(l.path)}`}>
                <option value={-1}>Sin asignar</option>
                {b.questions.map((q, k) => (
                  <option key={k} value={k}>
                    {k + 1}. {q.text.slice(0, 90)}
                  </option>
                ))}
              </select>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function BatchPreview({ b, onTarget, onName, onLoose }: { b: Pending; onTarget: (t: string) => void; onName: (n: string) => void; onLoose: (l: LooseImage[]) => void }) {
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
  }, [b.questions, b.target, questions])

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
          {b.missingImages.length > 4 && '…'}. Puedes importar ahora y agregar las imágenes después, o cancelar y elegir la carpeta o el .zip completo.
        </p>
      )}
      {b.looseImages.length > 0 && b.questions.length > 0 && <LooseImages b={b} onChange={onLoose} />}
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
        b.questions.length > 0 &&
        !b.missingImages.length &&
        !b.looseImages.length && (
          <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700">
            <CheckCircle2 size={16} /> Sin problemas detectados
          </p>
        )
      )}
    </div>
  )
}
