import type { Input, Output, Reply, Search } from '../contracts.ts'
import type { Conversation } from './genie.ts'

type Match = Output<'search_restaurants'>['restaurants'][number]['match']
export type Selection = {
  items: Match[]
  edit: Omit<Input<'add_to_cart'>, 'dish_id'>
  restrictions: Search
}

export function chooseIndex(command: string) {
  const match = command.match(
    /^(?:(?:choose|pick|add|order|option|the) )?(1|2|3|one|two|three|first|second|third|pehla|doosra|teesra)(?: one| wala)?$/,
  )
  if (!match) return undefined
  const synonyms = [
    ['1', 'one', 'first', 'pehla'],
    ['2', 'two', 'second', 'doosra'],
    ['3', 'three', 'third', 'teesra'],
  ]
  return synonyms.findIndex((row) => row.includes(match[1]))
}

export function offer(
  state: Conversation,
  result: Output<'search_restaurants'>,
  edit: Selection['edit'],
  restrictions: Search,
  miss?: string,
): Reply {
  const distinct = new Set<string>()
  const shortlist = result.restaurants
    .filter((r) => {
      const base = r.match.name.split(' (')[0]
      if (distinct.has(base)) return false
      distinct.add(base)
      return true
    })
    .slice(0, 3)
  state.selection = { items: shortlist.map((r) => r.match), edit, restrictions }
  const picks = shortlist.map((r) => ({
    dish_id: r.match.id,
    quantity: edit.quantity ?? 1,
    name: r.match.name,
    restaurant: r.name,
    price: r.match.price * (edit.quantity ?? 1),
    minutes: r.match.eta_minutes,
    spice: r.match.spice_level,
    reasons: r.reasons ?? [],
  }))
  const intro = miss ? miss + ' Here are other options.' : `Your ${result.meal} picks`
  const prompt = (edit.quantity ?? 1) > 1 ? ` Prices are for ${edit.quantity} portions.` : ''
  const lines = picks.map(
    (d, i) => `${i + 1}. ${d.name} · ₹${d.price} · ${d.minutes} min at ${d.restaurant}`,
  )
  return {
    outcome: miss ? 'unavailable' : 'suggestions',
    picks,
    text: [intro + prompt, ...lines, 'Which option would you like to preview?'].join('\n'),
  }
}
