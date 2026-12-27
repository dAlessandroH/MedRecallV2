import { ArrowRightLeft, CheckCircle2, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { convertMedRecall, findLocalMedRecall, parseMedRecallBackup } from '../lib/medrecall'
import { useStore } from '../lib/store'
import { plural } from '../lib/utils'
import { Button, Card } from './ui'

function runMigration(src: NonNullable<ReturnType<typeof findLocalMedRecall>>) {
  const data = convertMedRecall(src)
  const r = useStore.getState().mergeMigrated(data)
  return `Listo: ${plural(r.added, 'pregunta nueva', 'preguntas nuevas')}${r.merged ? ` y ${plural(r.merged, 'repetida combinada', 'repetidas combinadas')}` : ''}, con ${plural(data.studied, 'tarjeta', 'tarjetas')} con progreso.`
}

/** Aviso en Inicio: aparece una sola vez si este navegador tiene datos de MedRecall. */
export function MedRecallBanner() {
  const migrated = useStore((s) => s.settings.medrecallMigrated)
  const update = useStore((s) => s.updateSettings)
  const found = useMemo(() => (migrated ? null : findLocalMedRecall()), [migrated])
  const [msg, setMsg] = useState<string | null>(null)

  if (msg) {
    return (
      <Card className="mb-5 flex items-center gap-3 border-emerald-200 bg-emerald-50/60 p-4 text-sm">
        <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
        <span className="flex-1">{msg}</span>
        <Button size="sm" variant="ghost" onClick={() => setMsg(null)}>
          Cerrar
        </Button>
      </Card>
    )
  }
  if (!found) return null
  const cards = found.reduce((n, d) => n + (d.cards?.length ?? 0), 0)
  return (
    <Card className="mb-5 flex flex-wrap items-center gap-4 border-brand-200 bg-brand-50/50 p-5">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-600">
        <ArrowRightLeft size={20} />
      </div>
      <div className="min-w-[200px] flex-1">
        <div className="font-semibold">Encontré tus mazos de MedRecall</div>
        <div className="text-sm text-ink-2">
          {plural(found.length, 'mazo', 'mazos')} · {plural(cards, 'tarjeta', 'tarjetas')}. Se traen con todo tu progreso de repaso; MedRecall no se modifica.
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={() => update({ medrecallMigrated: true })}>
          Ahora no
        </Button>
        <Button variant="primary" onClick={() => setMsg(runMigration(found))}>
          Traer a MedSimulator
        </Button>
      </div>
    </Card>
  )
}

/** En Ajustes: repetir la migración o traerla desde un respaldo .json de MedRecall (otro dispositivo). */
export function MedRecallSettings() {
  const ref = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const local = useMemo(() => findLocalMedRecall(), [])
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!local} onClick={() => local && setMsg(runMigration(local))} title={local ? '' : 'Este navegador no tiene datos de MedRecall'}>
          <ArrowRightLeft size={16} /> Traer desde este navegador
        </Button>
        <Button onClick={() => ref.current?.click()}>
          <Upload size={16} /> Desde respaldo de MedRecall (.json)
        </Button>
      </div>
      <input
        ref={ref}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const decks = parseMedRecallBackup(await f.text())
          setMsg(decks ? runMigration(decks) : 'Ese archivo no parece un respaldo de MedRecall.')
        }}
      />
      {msg && <p className="mt-2 text-sm text-ink-2">{msg}</p>}
      <p className="mt-2 text-xs text-ink-3">Si una pregunta ya existe en la misma materia, se conserva el progreso más reciente.</p>
    </div>
  )
}
