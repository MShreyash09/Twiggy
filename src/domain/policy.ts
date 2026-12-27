import type { Dish, Profile, Restaurant } from '../contracts.ts'

export class RuleError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 409,
    public retryAfter?: number,
  ) {
    super(message)
  }
}
export function requireRule(
  test: unknown,
  code: string,
  message: string,
  status?: number,
): asserts test {
  if (!test) throw new RuleError(code, message, status)
}

export function allows(diet: Profile['diet'], d: Dish) {
  switch (diet) {
    case 'nonveg':
      return true
    case 'eggetarian':
      return d.veg_type !== 'nonveg'
    case 'veg':
      return d.veg_type === 'veg'
    case 'jain':
      return d.veg_type === 'veg' && d.jain_friendly
  }
}
export function compatible(profile: Profile, dish: Dish) {
  return allows(profile.diet, dish) && !dish.allergens.some((a) => profile.allergens.includes(a))
}
export function checkDish(p: Profile, r: Restaurant, d: Dish) {
  requireRule(r.city === p.city, 'CITY', 'This restaurant is outside your city.')
  requireRule(r.is_open, 'CLOSED', 'This restaurant is closed.')
  requireRule(allows(p.diet, d), 'DIET', 'This dish conflicts with your diet.')
  requireRule(
    !d.allergens.some((a) => p.allergens.includes(a)),
    'ALLERGEN',
    'This dish contains a listed allergen.',
  )
}
export function checkTotal(profile: Profile, total: number, limit = profile.budget) {
  const cap = Math.min(limit, profile.budget)
  requireRule(
    total <= cap,
    'BUDGET',
    `The total of ₹${total} exceeds your ₹${cap} limit. Choose fewer items or review your budget.`,
  )
}
export const requiresExtraConsent = (total: number) => total > 2000

const centres: Record<Profile['city'], [number, number]> = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
}
// Great-circle distance, then a simulated 24 km/h. Round up once.
export function travelMinutes(p: Profile, r: Restaurant) {
  const [lat, lng] = p.location ? [p.location.lat, p.location.lng] : centres[p.city]
  const rad = Math.PI / 180
  const a =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(r.lat * rad) * Math.sin(((lng - r.lng) * rad) / 2) ** 2
  return Math.ceil((2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a))) * 60) / 24)
}
