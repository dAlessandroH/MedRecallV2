import { ImagePlus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { ImageFormatError, saveImage } from '../lib/images'
import { useStore } from '../lib/store'
import type { Question } from '../lib/types'
import { cx, LETTERS } from '../lib/utils'
import { Button, Field, fieldBase, inputCls, Modal } from './ui'
import { QImage } from './QuestionView'

/** Editar (reescribir) una pregunta sin perder su progreso. */
export function EditQuestion({ q, onClose }: { q: Question; onClose: () => void }) {
  const edit = useStore((s) => s.editQuestion)
  const [text, setText] = useState(q.text)
  const [options, setOptions] = useState(q.options.length ? q.options : [])
  const [answer, setAnswer] = useState(q.answer)
  const [category, setCategory] = useState(q.category)
  const [explanation, setExplanation] = useState(q.explanation)
  const [image, setImage] = useState(q.image)
  const [explImage, setExplImage] = useState(q.explanationImage)

  const valid = text.trim() && (q.flash ? explanation.trim() : options.every((o) => o.trim()) && answer >= 0)

  const save = () => {
    if (!valid) return
    edit(q.id, {
      text: text.trim(),
      options: q.flash ? [] : options.map((o) => o.trim()),
      answer: q.flash ? -1 : answer,
      category: category.trim(),
      explanation: explanation.trim(),
      image,
      explanationImage: explImage,
      // Si ya hay imagen (o se quitó a propósito) deja de aparecer como faltante
      imageName: image || q.image ? undefined : q.imageName,
      explanationImageName: explImage || q.explanationImage ? undefined : q.explanationImageName,
    })
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={q.flash ? 'Editar flashcard' : 'Editar pregunta'} wide>
      <div className="space-y-4">
        <Field label="Pregunta">
          <textarea className={fieldBase + ' h-24 w-full resize-y py-2'} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <ImageField label="Imagen de la pregunta" value={image} onChange={setImage} />
        {!q.flash && (
          <div>
            <div className="mb-1.5 text-sm font-medium">Opciones (toca la letra para marcar la correcta)</div>
            <div className="space-y-2">
              {options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAnswer(i)}
                    className={cx(
                      'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-sm font-semibold',
                      answer === i ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-ink-2 hover:bg-slate-200',
                    )}
                  >
                    {LETTERS[i]}
                  </button>
                  <input className={inputCls} value={o} onChange={(e) => setOptions(options.map((x, k) => (k === i ? e.target.value : x)))} />
                </div>
              ))}
            </div>
          </div>
        )}
        <Field label={q.flash ? 'Respuesta' : 'Explicación'}>
          <textarea className={fieldBase + ' h-28 w-full resize-y py-2'} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </Field>
        <ImageField label="Imagen de la explicación" value={explImage} onChange={setExplImage} />
        <Field label="Categoría" hint='Formato "Tema - Subtema"'>
          <input className={inputCls} value={category} onChange={(e) => setCategory(e.target.value)} />
        </Field>
        <p className="text-xs text-ink-3">Cambias el texto; tu progreso de repaso se conserva.</p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" onClick={save} disabled={!valid}>
            Guardar
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function ImageField({ label, value, onChange }: { label: string; value?: string; onChange: (k: string | undefined) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium">{label}</div>
      {value && <QImage k={value} className="mb-2" />}
      <div className="flex gap-2">
        <Button size="sm" onClick={() => ref.current?.click()} disabled={busy}>
          <ImagePlus size={14} /> {busy ? 'Optimizando…' : value ? 'Cambiar' : 'Agregar imagen'}
        </Button>
        {value && (
          <Button size="sm" variant="ghost" onClick={() => onChange(undefined)}>
            <Trash2 size={14} /> Quitar
          </Button>
        )}
      </div>
      {error && <p className="mt-1.5 text-sm text-rose-700">{error}</p>}
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          setBusy(true)
          setError('')
          try {
            onChange(await saveImage(f))
          } catch (err) {
            setError(err instanceof ImageFormatError ? 'Este navegador no puede abrir ese formato. Conviértela a JPG o PNG.' : 'No se pudo guardar la imagen. Revisa si queda espacio en el dispositivo.')
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}
