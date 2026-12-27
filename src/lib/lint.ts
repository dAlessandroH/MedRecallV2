import type { ParsedQuestion } from './csv'
import { normalize } from './utils'

export const MAX_PER_TOPIC = 12

export interface LintIssue {
  kind: 'larga' | 'cerrada' | 'tema' | 'repetida' | 'opciones'
  text: string
  /** Texto de la pregunta afectada (si aplica) */
  question?: string
}

const CLOSED = /(qu[eé]|cu[aá]l(es)?) (de las siguientes )?opci[oó]n|cu[aá]l(es)? de (las|los) siguientes|opci[oó]n (correcta|incorrecta)|se[nñ]ala (la|el)|elige (la|el)|marca (la|el)/i

/**
 * Revisa un lote antes de importarlo. No bloquea nada: solo avisa.
 * - Temas con más de 12 preguntas.
 * - Respuesta correcta delatada por ser mucho más larga que las demás.
 * - Preguntas cerradas ("¿qué opción…?") que no sirven para escribir la respuesta primero.
 * - Preguntas u opciones repetidas.
 */
export function lintQuestions(qs: ParsedQuestion[], existingPerCategory?: Map<string, number>): LintIssue[] {
  const out: LintIssue[] = []
  const perCat = new Map<string, number>()
  const seen = new Set<string>()

  for (const q of qs) {
    perCat.set(q.category, (perCat.get(q.category) ?? 0) + 1)
    const key = normalize(q.text)
    if (seen.has(key)) out.push({ kind: 'repetida', text: 'Pregunta repetida en el archivo', question: q.text })
    seen.add(key)

    if (CLOSED.test(q.text)) {
      out.push({ kind: 'cerrada', text: 'Pregunta cerrada: reescríbela para que pida los puntos a responder', question: q.text })
    }
    if (q.flash) continue

    const opts = q.options.map((o) => normalize(o))
    if (new Set(opts).size !== opts.length) out.push({ kind: 'opciones', text: 'Tiene opciones repetidas', question: q.text })

    const lens = q.options.map((o) => o.length)
    const correct = lens[q.answer]
    const others = lens.filter((_, i) => i !== q.answer)
    const maxOther = Math.max(...others)
    const avgOther = others.reduce((a, b) => a + b, 0) / others.length
    if (correct > maxOther * 1.25 && correct - avgOther >= 20) {
      out.push({
        kind: 'larga',
        text: `La correcta es la más larga (${correct} vs. ${Math.round(avgOther)} caracteres en promedio): se puede adivinar`,
        question: q.text,
      })
    }
  }

  for (const [cat, n] of perCat) {
    const total = n + (existingPerCategory?.get(cat) ?? 0)
    if (total > MAX_PER_TOPIC) {
      out.push({ kind: 'tema', text: `"${cat}" quedaría con ${total} preguntas (máximo recomendado: ${MAX_PER_TOPIC})` })
    }
  }
  return out
}

export const LINT_LABEL: Record<LintIssue['kind'], string> = {
  larga: 'Respuesta delatada',
  cerrada: 'Pregunta cerrada',
  tema: 'Tema muy largo',
  repetida: 'Repetida',
  opciones: 'Opciones repetidas',
}
