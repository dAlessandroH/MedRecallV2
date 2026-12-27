import Papa from 'papaparse'
import type { Question } from './types'
import { hash, normalize, splitCategory } from './utils'

/** imageName / explanationImageName: nombre de archivo tal como viene en el CSV */
export type ParsedQuestion = Omit<Question, 'deckId' | 'id' | 'createdAt'>

export interface ParsedCsv {
  questions: ParsedQuestion[]
  errors: string[]
}

const OPTION_KEYS = ['opcion_a', 'opcion_b', 'opcion_c', 'opcion_d', 'opcion_e', 'opcion_f']

function cleanHeader(h: string) {
  return normalize(h.replace(/^﻿/, '')).replace(/[\s-]+/g, '_')
}

const IMG_WORDS = new Set(['imagen', 'imagenes', 'image', 'images', 'img', 'foto', 'figura'])
const BACK_WORDS = new Set(['explicacion', 'explanation', 'respuesta', 'answer', 'reverso', 'back'])

/** Reconoce la columna de imagen aunque se llame "image", "foto", "Imagen de la pregunta"… */
function imageColumns(fields: string[]) {
  let front: string | undefined = fields.find((f) => f === 'imagen')
  let back: string | undefined = fields.find((f) => f === 'imagen_explicacion')
  for (const f of fields) {
    const words = f.split(/[^a-z0-9]+/)
    if (!words.some((w) => IMG_WORDS.has(w))) continue
    if (words.some((w) => BACK_WORDS.has(w))) back ??= f
    else front ??= f
  }
  return { front, back }
}

/**
 * Formato esperado:
 * pregunta,opcion_a,opcion_b,opcion_c,opcion_d,respuesta,categoria,explicacion
 * (opcion_e/opcion_f opcionales; respuesta como letra, número o texto de la opción)
 */
export function parseCsv(text: string): ParsedCsv {
  const res = Papa.parse<Record<string, string>>(text.trim(), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: cleanHeader,
  })
  const errors: string[] = []
  const fields = res.meta.fields ?? []
  if (!fields.includes('pregunta')) {
    errors.push('No se encontró la columna "pregunta". Revisa el encabezado del CSV.')
    return { questions: [], errors }
  }
  const optKeys = OPTION_KEYS.filter((k) => fields.includes(k))
  const hasAnswer = fields.includes('respuesta')
  const imgCols = imageColumns(fields)
  if (optKeys.length < 2 && !hasAnswer) {
    errors.push('Faltan columnas: usa "pregunta, respuesta" (flashcards) o "pregunta, opcion_a…opcion_d, respuesta" (opción múltiple).')
    return { questions: [], errors }
  }

  const questions: ParsedCsv['questions'] = []
  res.data.forEach((row, i) => {
    const line = i + 2
    const text = (row.pregunta ?? '').trim()
    if (!text) return
    const options = optKeys.map((k) => (row[k] ?? '').trim()).filter((o) => o !== '')
    const raw = (row.respuesta ?? '').trim()
    const category = (row.categoria ?? '').trim() || 'General'
    const { topic, subtopic } = splitCategory(category)
    const imageName = ((imgCols.front && row[imgCols.front]) || '').trim() || undefined
    const explanationImageName = ((imgCols.back && row[imgCols.back]) || '').trim() || undefined
    // Flashcard: sin opciones, la "respuesta" es el reverso de la tarjeta
    if (options.length === 0) {
      if (!raw) {
        errors.push(`Fila ${line}: sin opciones ni respuesta — omitida.`)
        return
      }
      const extra = (row.explicacion ?? '').trim()
      questions.push({
        text,
        options: [],
        answer: -1,
        category,
        topic,
        subtopic,
        explanation: extra ? `${raw}\n\n${extra}` : raw,
        flash: true,
        imageName,
        explanationImageName,
      })
      return
    }
    if (options.length < 2) {
      errors.push(`Fila ${line}: necesita al menos dos opciones — omitida.`)
      return
    }
    let answer = -1
    const letter = raw.toLowerCase().replace(/[^a-f0-9]/g, '')
    if (/^[a-f]$/.test(letter)) answer = letter.charCodeAt(0) - 97
    else if (/^[1-6]$/.test(letter)) answer = Number(letter) - 1
    if (answer < 0 || answer >= options.length) {
      answer = options.findIndex((o) => normalize(o) === normalize(raw))
    }
    if (answer < 0) {
      errors.push(`Fila ${line}: respuesta "${raw}" no válida — omitida.`)
      return
    }
    questions.push({
      text,
      options,
      answer,
      category,
      topic,
      subtopic,
      explanation: (row.explicacion ?? '').trim(),
      flash: false,
      imageName,
      explanationImageName,
    })
  })
  for (const e of res.errors.slice(0, 5)) errors.push(`Fila ${(e.row ?? 0) + 2}: ${e.message}`)
  return { questions, errors }
}

export function questionId(deckId: string, text: string) {
  return `${deckId}_${hash(normalize(text))}`
}

/** `fileFor` da el nombre de archivo de cada imagen; sin él se exporta solo el texto. */
export function toCsv(questions: Question[], fileFor?: (key: string) => string | undefined): string {
  return Papa.unparse(
    questions.map((q) => ({
      pregunta: q.text,
      opcion_a: q.options[0] ?? '',
      opcion_b: q.options[1] ?? '',
      opcion_c: q.options[2] ?? '',
      opcion_d: q.options[3] ?? '',
      respuesta: q.flash ? q.explanation : String.fromCharCode(97 + q.answer),
      categoria: q.category,
      explicacion: q.flash ? '' : q.explanation,
      ...(fileFor && {
        imagen: (q.image && fileFor(q.image)) || q.imageName || '',
        imagen_explicacion: (q.explanationImage && fileFor(q.explanationImage)) || q.explanationImageName || '',
      }),
    })),
    { quotes: true },
  )
}
