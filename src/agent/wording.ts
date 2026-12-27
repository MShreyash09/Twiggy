import type { Turn } from './planner.ts'

const numbers = (text: string) => text.replace(/(\d),(?=\d{3})/g, '$1').match(/\d+/g) ?? []

/**
 * Accepts model wording only if it makes no claim the code has not established.
 * Returns undefined when the fixed wording should be used instead.
 */
export function checkWording(raw: string | undefined, sources: string[], cartChanged = false) {
  const text = raw
    ?.replace(/[*_`#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text || text.length > 320 || /https?:|www\./i.test(text)) return undefined
  const known = new Set(numbers(sources.join(' ')))
  if (numbers(text).some((n) => !known.has(n))) return undefined
  // Dietary safety, approval and order status are always stated by code.
  if (/\b(safe|allergens?|allergy|\w+[- ]free)\b/i.test(text)) return undefined
  if (/\b(say|reply|type|respond)\b.*\byes\b/i.test(text)) return undefined
  if (/\border(ed)?\b[^.!?]*\b(placed|confirmed|cancelled|on (its|the) way)\b/i.test(text))
    return undefined
  if (/\bI(['’]ve| have)?( just)? (placed|ordered|cancelled|booked)\b/i.test(text)) return undefined
  if (!cartChanged && /\bI(['’]ve| have)?( just)? (added|removed|swapped|updated|changed)\b/i.test(text))
    return undefined
  return text
}

/** The delivery address stays out of anything sent to the model. */
export const withoutAddress = (text: string) =>
  text
    .split('\n')
    .filter((line) => !line.startsWith('Deliver to '))
    .join('\n')

export const remember = (history: Turn[], turn: Turn) => [...history, turn].slice(-6)
