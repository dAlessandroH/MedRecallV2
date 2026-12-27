import { State } from './fsrs'
import type { Deck, Question, StoredCard } from './types'
import { DAY, normalize, splitCategory, uid } from './utils'

/** Tarjeta tal como la guarda MedRecall V2 en localStorage ("mr4_decks"). */
interface MRCard {
  id?: string
  q?: string
  a?: string
  opts?: string[]
  expl?: string
  cat?: string
  st?: 'new' | 'learning' | 'review' | 'relearning'
  s?: number
  d?: number
  due?: number | null
  lastReview?: number | null
  reps?: number
  lapses?: number
  ivl?: number
}
interface MRDeck {
  id?: string
  name?: string
  cards?: MRCard[]
}

const STATE: Record<string, State> = {
  new: State.New,
  learning: State.Learning,
  review: State.Review,
  relearning: State.Relearning,
}

export interface MigrationData {
  decks: Deck[]
  questions: Question[]
  cards: Record<string, StoredCard>
  /** Tarjetas con progreso (ya estudiadas al menos una vez) */
  studied: number
}

/** Busca los mazos de MedRecall en este mismo navegador (mismo sitio: dalessandroh.github.io). */
export function findLocalMedRecall(): MRDeck[] | null {
  try {
    const raw = localStorage.getItem('mr4_decks')
    if (!raw) return null
    const decks = JSON.parse(raw)
    return Array.isArray(decks) && decks.some((d) => d?.cards?.length) ? decks : null
  } catch {
    return null
  }
}

/** Acepta el respaldo .json de MedRecall ({ v, decks, stats }) o directamente el arreglo de mazos. */
export function parseMedRecallBackup(text: string): MRDeck[] | null {
  try {
    const j = JSON.parse(text)
    const decks = Array.isArray(j) ? j : j?.decks
    return Array.isArray(decks) && decks.some((d: MRDeck) => d?.cards?.length) ? decks : null
  } catch {
    return null
  }
}

export function convertMedRecall(src: MRDeck[], now = Date.now()): MigrationData {
  const decks: Deck[] = []
  const questions: Question[] = []
  const cards: Record<string, StoredCard> = {}
  let studied = 0
  src.forEach((d, di) => {
    if (!d?.cards?.length) return
    const deck: Deck = { id: 'mr_' + (d.id ?? uid()), name: (d.name ?? '').trim() || `Mazo ${di + 1}`, color: '#6366f1', createdAt: now }
    decks.push(deck)
    d.cards.forEach((c, ci) => {
      const text = (c.q ?? '').trim()
      const back = (c.a ?? '').trim()
      if (!text) return
      const opts = (c.opts ?? []).map((o) => String(o ?? '').trim()).filter(Boolean)
      let answer = opts.length >= 2 ? opts.findIndex((o) => normalize(o) === normalize(back)) : -1
      const flash = answer < 0
      if (flash) answer = -1
      const category = (c.cat ?? '').trim() || 'General'
      const expl = (c.expl ?? '').trim()
      const qid = `${deck.id}_${ci}`
      questions.push({
        id: qid,
        deckId: deck.id,
        text,
        options: flash ? [] : opts,
        answer,
        category,
        ...splitCategory(category),
        explanation: flash ? (expl && expl !== back ? `${back}\n\n${expl}` : back) : expl,
        createdAt: now + di * 10000 + ci,
        flash,
      })
      const st = STATE[c.st ?? 'new'] ?? State.New
      if (st !== State.New && c.lastReview) {
        studied++
        cards[qid] = {
          due: c.due ?? now,
          stability: Math.max(0.1, c.s ?? 1),
          difficulty: Math.min(10, Math.max(1, c.d ?? 5)),
          elapsed_days: Math.max(0, Math.floor((now - c.lastReview) / DAY)),
          scheduled_days: Math.max(0, Math.round(c.ivl ?? 0)),
          learning_steps: 0,
          reps: c.reps ?? 1,
          lapses: c.lapses ?? 0,
          state: st,
          last_review: c.lastReview,
        }
      }
    })
  })
  return { decks, questions, cards, studied }
}
