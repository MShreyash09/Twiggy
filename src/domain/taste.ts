import type { Dish, Profile, Restaurant } from '../contracts.ts'

// Every city in the dataset uses Indian Standard Time, including on a UTC host.
export function mealAt(now: number) {
  const hour = new Date(now + 330 * 60000).getUTCHours()
  if (hour >= 5 && hour < 11) return 'breakfast'
  if (hour >= 11 && hour < 16) return 'lunch'
  if (hour >= 16 && hour < 19) return 'evening snack'
  if (hour >= 19 && hour < 23) return 'dinner'
  return 'late-night bite'
}

const mealDishes: Record<ReturnType<typeof mealAt>, RegExp> = {
  breakfast: /dosa|idli|upma|paratha|medu vada|sprouts/i,
  lunch: /thali|rice|biryani|khichdi|bowl|salad|noodles/i,
  'evening snack': /chaat|puri|pav|dabeli|vada|chikki|brownie/i,
  dinner: /paneer|dal |chicken|biryani|noodles|curry|thali|manchurian/i,
  'late-night bite': /dosa|sandwich|pav|noodles|idli|khichdi|roll/i,
}

// The caller has already filtered ineligible meals. These hints can only reorder survivors.
export function rankDish(
  p: Profile,
  r: Restaurant,
  d: Dish,
  meal: ReturnType<typeof mealAt>,
  counts: Map<string, number>,
) {
  const reasons: string[] = []
  let score = 0
  const times = counts.get(d.id) ?? 0
  if (times) {
    score += 4 + Math.min(times, 3)
    reasons.push(times === 1 ? 'Ordered before' : `Ordered ${times} times`)
  }
  if (p.favourite_cuisine === r.cuisine) {
    score += 6
    reasons.push(`${r.cuisine} favourite`)
  }
  if (p.preferred_spice !== undefined) {
    const delta = Math.abs(p.preferred_spice - d.spice_level)
    score += Math.max(0, 3 - delta)
    if (!delta) reasons.push('Your spice level')
  }
  if (mealDishes[meal].test(d.name)) {
    score += 3
    reasons.push(`Good for ${meal}`)
  }
  if (!reasons.length) reasons.push(`${d.rating.toFixed(1)} rating · ${r.cuisine}`)
  return { score, reasons }
}
