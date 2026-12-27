import type { Cart, Dish, Restaurant, Profile, Search, User } from '../contracts.ts'
import type { Db } from '../infra/db.ts'
import { allows, compatible, requireRule, travelMinutes } from './policy.ts'
import { mealAt, rankDish } from './taste.ts'

export class Catalog {
  constructor(
    private db: Db,
    private now: () => number,
  ) {}
  async restaurant(id: string): Promise<Restaurant> {
    const row = (
      await this.db.query<{ data: string }>('SELECT data FROM restaurants WHERE id=$1', [id])
    )[0]
    requireRule(row, 'RESTAURANT', 'Unknown restaurant.', 404)
    return JSON.parse(String(row.data))
  }
  async dish(id: string): Promise<Dish> {
    const row = (await this.db.query<{ data: string }>('SELECT data FROM dishes WHERE id=$1', [id]))[0]
    requireRule(row, 'DISH', 'Unknown dish.', 404)
    return JSON.parse(String(row.data))
  }
  async menu(p: Profile, id: string) {
    const restaurant = await this.restaurant(id)
    requireRule(restaurant.city === p.city, 'CITY', 'This restaurant is outside your city.')
    const rows = await this.db.query<{ data: string }>(
      'SELECT data FROM dishes WHERE restaurant=$1 ORDER BY id',
      [id],
    )
    return { restaurant, dishes: this.servable(p, restaurant, rows) }
  }
  private servable(p: Profile, restaurant: Restaurant, rows: { data: string }[]) {
    const travel = travelMinutes(p, restaurant)
    return rows
      .map((row): Dish => JSON.parse(row.data))
      .filter((d) => compatible(p, d))
      .map((d) => ({ ...d, eta_minutes: travel + d.prep_minutes }))
  }
  private async recentDishes(user: User) {
    const counts = new Map<string, number>()
    if (user.profile.use_history === false) return counts
    const rows = await this.db.query<{ snapshot: string }>(
      `SELECT snapshot FROM orders
      WHERE owner=$1 AND cancelled=0 AND (snapshot::json->>'city')=$2
      ORDER BY placed DESC, id DESC LIMIT 20`,
      [user.id, user.profile.city],
    )
    for (const row of rows) {
      const cart: Cart = JSON.parse(String(row.snapshot))
      for (const d of cart.items) counts.set(d.id, (counts.get(d.id) ?? 0) + 1)
    }
    return counts
  }
  async search(
    user: User,
    q: Search,
    limits?: { total: number; diets: Profile['diet'][]; exclusions: Profile['allergens'] },
  ) {
    const p = user.profile
    const taste = q.personalized
      ? ({ meal: mealAt(this.now()), counts: await this.recentDishes(user) } as const)
      : undefined
    const matches = []
    const name = q.query?.toLowerCase() ?? ''
    const dishes = Map.groupBy(
      await this.db.query<{ restaurant: string; data: string }>(
        `SELECT d.restaurant,d.data FROM dishes d JOIN restaurants r ON r.id=d.restaurant
        WHERE r.city=$1 ORDER BY d.id`,
        [p.city],
      ),
      (row) => row.restaurant,
    )
    for (const row of await this.db.query<{ data: string }>(
      'SELECT data FROM restaurants WHERE city=$1 ORDER BY id',
      [p.city],
    )) {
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
      const [best] = this.servable(p, r, dishes.get(r.id) ?? [])
        .filter(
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
