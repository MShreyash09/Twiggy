import type { DatabaseSync } from 'node:sqlite'
import type { Cart, Dish, Restaurant, Profile, Search, User } from '../contracts.ts'
import { allows, compatible, requireRule, travelMinutes } from './policy.ts'
import { mealAt, rankDish } from './taste.ts'

export class Catalog {
  constructor(
    private db: DatabaseSync,
    private now: () => number,
  ) {}
  restaurant(id: string): Restaurant {
    const row = this.db.prepare('SELECT data FROM restaurants WHERE id=?').get(id)
    requireRule(row, 'RESTAURANT', 'Unknown restaurant.', 404)
    return JSON.parse(String(row.data))
  }
  dish(id: string): Dish {
    const row = this.db.prepare('SELECT data FROM dishes WHERE id=?').get(id)
    requireRule(row, 'DISH', 'Unknown dish.', 404)
    return JSON.parse(String(row.data))
  }
  menu(p: Profile, id: string) {
    const restaurant = this.restaurant(id)
    requireRule(restaurant.city === p.city, 'CITY', 'This restaurant is outside your city.')
    const travel = travelMinutes(p, restaurant)
    const dishes = this.db
      .prepare('SELECT data FROM dishes WHERE restaurant=? ORDER BY id')
      .all(id)
      .map((row): Dish => JSON.parse(String(row.data)))
      .filter((d) => compatible(p, d))
      .map((d) => ({ ...d, eta_minutes: travel + d.prep_minutes }))
    return { restaurant, dishes }
  }
  private recentDishes(user: User) {
    const counts = new Map<string, number>()
    if (user.profile.use_history === false) return counts
    const rows = this.db
      .prepare(
        `SELECT snapshot FROM orders
      WHERE owner=? AND cancelled=0 AND json_extract(snapshot,'$.city')=?
      ORDER BY placed DESC, rowid DESC LIMIT 20`,
      )
      .all(user.id, user.profile.city)
    for (const row of rows) {
      const cart: Cart = JSON.parse(String(row.snapshot))
      for (const d of cart.items) counts.set(d.id, (counts.get(d.id) ?? 0) + 1)
    }
    return counts
  }
  search(
    user: User,
    q: Search,
    limits?: { total: number; diets: Profile['diet'][]; exclusions: Profile['allergens'] },
  ) {
    const p = user.profile
    const taste = q.personalized
      ? ({ meal: mealAt(this.now()), counts: this.recentDishes(user) } as const)
      : undefined
    const matches = []
    const name = q.query?.toLowerCase() ?? ''
    for (const row of this.db
      .prepare('SELECT data FROM restaurants WHERE city=? ORDER BY id')
      .all(p.city)) {
      const r: Restaurant = JSON.parse(String(row.data))
      if (
        !r.is_open ||
        (q.restaurant_id && q.restaurant_id !== r.id) ||
        (q.cuisine && !r.cuisine.toLowerCase().includes(q.cuisine.toLowerCase())) ||
        r.rating < (q.min_rating ?? 0)
      )
        continue
      const venue = /\d$/.test(name)
        ? r.name.toLowerCase() === name
        : r.name.toLowerCase().includes(name)
      const [best] = this.menu(p, r.id)
        .dishes.filter(
          (d) =>
            d.id !== q.exclude_dish &&
            (venue || d.name.toLowerCase().includes(name)) &&
            (!q.veg || d.veg_type === 'veg') &&
            (!q.diet || allows(q.diet, d)) &&
            (!limits ||
              (d.price <= limits.total &&
                limits.diets.every((diet) => allows(diet, d)) &&
                !d.allergens.some((a) => limits.exclusions.includes(a)))) &&
            !d.allergens.some((a) => q.exclude_allergens?.includes(a)) &&
            d.price <= Math.min(p.budget, q.max_price ?? Infinity) &&
            d.eta_minutes <= (q.max_eta_minutes ?? Infinity) &&
            d.spice_level >= (q.min_spice ?? 0) &&
            d.spice_level <= (q.max_spice ?? 5),
        )
        .map((d) => ({
          match: d,
          ...(taste ? rankDish(p, r, d, taste.meal, taste.counts) : { score: 0, reasons: undefined }),
        }))
        .sort(
          (a, b) =>
            b.score - a.score ||
            b.match.rating - a.match.rating ||
            a.match.price - b.match.price ||
            a.match.eta_minutes - b.match.eta_minutes,
        )
      if (best) matches.push({ ...r, ...best })
    }
    return {
      meal: taste?.meal,
      restaurants: matches
        .sort(
          (a, b) =>
            b.score - a.score ||
            b.match.rating - a.match.rating ||
            b.rating - a.rating ||
            a.match.price - b.match.price,
        )
        .map(({ score, ...result }) => result),
    }
  }
}
