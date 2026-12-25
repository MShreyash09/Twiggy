import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { statuses, type User, type Cart, type Edit, type Preview, type Order } from '../contracts.ts'
import { atomic } from '../infra/store.ts'
import { digest, secret } from '../infra/auth.ts'
import {
  allows,
  checkDish,
  checkTotal,
  requireRule,
  requiresExtraConsent,
  travelMinutes,
} from './policy.ts'
import type { Catalog } from './catalog.ts'

export class Checkout {
  constructor(
    private db: DatabaseSync,
    private catalog: Catalog,
    private now: () => number,
  ) {}

  view(user: User): Cart {
    const { id, profile } = user
    const rows = this.db.prepare('SELECT dish,quantity FROM cart WHERE owner=? ORDER BY dish').all(id)
    const restaurant = rows.length
      ? this.catalog.restaurant(this.catalog.dish(String(rows[0].dish)).restaurant_id)
      : null
    const travel = restaurant ? travelMinutes(profile, restaurant) : 0
    const items = rows.map((row) => {
      const d = this.catalog.dish(String(row.dish))
      return { ...d, quantity: Number(row.quantity), eta_minutes: travel + d.prep_minutes }
    })
    return {
      items,
      restaurant,
      total: items.reduce((sum, d) => sum + d.quantity * d.price, 0),
      eta_minutes: Math.max(0, ...items.map((d) => d.eta_minutes)),
      revision: Number(this.db.prepare('SELECT revision FROM users WHERE id=?').get(id)!.revision),
      address: profile.address,
      city: profile.city,
    }
  }
  private invalidate(owner: string) {
    this.db.prepare('UPDATE users SET revision=revision+1 WHERE id=?').run(owner)
    this.db.prepare('DELETE FROM previews WHERE owner=?').run(owner)
  }
  // A request can tighten a cart, never loosen it. Clear constraints with the last item.
  private constrain(user: User, edit: Edit) {
    const previous = this.limits(user)
    const exclusions = new Set([...previous.exclusions, ...(edit.exclude_allergens ?? [])])
    const diets = new Set(previous.diets)
    if (edit.diet) diets.add(edit.diet)
    this.db
      .prepare('INSERT OR REPLACE INTO cart_limits VALUES(?,?,?,?)')
      .run(
        user.id,
        Math.min(previous.total, edit.max_total ?? Infinity),
        JSON.stringify([...exclusions]),
        JSON.stringify([...diets]),
      )
  }
  limits(user: User) {
    const row = this.db.prepare('SELECT * FROM cart_limits WHERE owner=?').get(user.id)
    return {
      total: Number(row?.max_total ?? user.profile.budget),
      exclusions: JSON.parse(String(row?.exclusions ?? '[]')) as User['profile']['allergens'],
      diets: JSON.parse(String(row?.diets ?? '[]')) as User['profile']['diet'][],
    }
  }
  private checked(user: User) {
    const cart = this.view(user)
    const limit = this.limits(user)
    for (const dish of cart.items) {
      requireRule(
        cart.restaurant && dish.restaurant_id === cart.restaurant.id,
        'MIXED',
        'Order from one restaurant at a time.',
      )
      checkDish(user.profile, cart.restaurant, dish)
      requireRule(
        limit.diets.every((d) => allows(d, dish)),
        'DIET',
        'This conflicts with the diet requested for this cart.',
      )
      requireRule(
        !dish.allergens.some((a) => limit.exclusions.includes(a)),
        'ALLERGEN',
        'This cart excludes an allergen in that dish.',
      )
    }
    checkTotal(user.profile, cart.total, limit.total)
    return cart
  }
  edit(user: User, edit: Edit) {
    return atomic(this.db, () => {
      const { id, profile } = user
      const { dish_id, quantity, mode, replace_dish_id, expected_revision } = edit
      const before = this.view(user)
      requireRule(
        expected_revision === undefined || expected_revision === before.revision,
        'CHANGED',
        'Your cart changed. Please review it.',
      )
      requireRule(mode === 'set' || quantity > 0, 'QUANTITY', 'Use set to remove an item.')
      const remove = this.db.prepare('DELETE FROM cart WHERE owner=? AND dish=?')
      if (mode === 'swap') {
        requireRule(
          replace_dish_id && remove.run(id, replace_dish_id).changes,
          'SWAP',
          'Choose an item in your cart to replace.',
        )
      }
      if (quantity === 0) {
        requireRule(remove.run(id, dish_id).changes, 'MISSING', 'That item is already gone.')
      } else {
        const d = this.catalog.dish(dish_id)
        checkDish(profile, this.catalog.restaurant(d.restaurant_id), d)
        const current = this.db
          .prepare('SELECT quantity FROM cart WHERE owner=? AND dish=?')
          .get(id, dish_id)
        const next = quantity + (mode === 'set' ? 0 : Number(current?.quantity ?? 0))
        requireRule(next <= 50, 'QUANTITY', 'At most 50 of each item.')
        this.db.prepare('INSERT OR REPLACE INTO cart VALUES(?,?,?)').run(id, dish_id, next)
      }
      this.invalidate(id)
      // A failed budget or mixed-restaurant check rolls back the entire edit, including swaps.
      this.constrain(user, edit)
      const result = this.checked(user)
      if (!result.items.length) this.db.prepare('DELETE FROM cart_limits WHERE owner=?').run(id)
      return result
    })
  }
  private issue(user: User, cart: Cart, stage: 1 | 2): Preview {
    const confirmation_id = secret()
    const expires_at = this.now() + 300000
    this.db
      .prepare('INSERT OR REPLACE INTO previews VALUES(?,?,?,?,?)')
      .run(user.id, digest(confirmation_id), expires_at, JSON.stringify(cart), stage)
    return {
      ...cart,
      confirmation_id,
      expires_at,
      requires_second_confirmation: stage === 1 && requiresExtraConsent(cart.total),
    }
  }
  preview(user: User) {
    return atomic(this.db, () => {
      const cart = this.checked(user)
      requireRule(cart.items.length, 'EMPTY', 'Your cart is empty.')
      return this.issue(user, cart, 1)
    })
  }
  place(user: User, confirmation_id: string) {
    return atomic(this.db, () => {
      const row = this.db
        .prepare('SELECT * FROM previews WHERE owner=? AND digest=? AND expires>?')
        .get(user.id, digest(confirmation_id), this.now())
      requireRule(row, 'CONFIRMATION', 'This approval is invalid, used or expired. Preview again.')
      const cart = this.checked(user)
      requireRule(
        cart.items.length && row.snapshot === JSON.stringify(cart),
        'CHANGED',
        'The order changed. Preview again.',
      )
      if (requiresExtraConsent(cart.total) && row.stage === 1) {
        return { order: null, second_preview: this.issue(user, cart, 2) }
      }
      const orderId = randomUUID()
      this.db
        .prepare('INSERT INTO orders(id,owner,snapshot,placed) VALUES(?,?,?,?)')
        .run(orderId, user.id, JSON.stringify(cart), this.now())
      this.db.prepare('DELETE FROM cart WHERE owner=?').run(user.id)
      this.db.prepare('DELETE FROM cart_limits WHERE owner=?').run(user.id)
      this.invalidate(user.id)
      return { order: this.track(user, orderId), second_preview: null }
    })
  }
  track(user: User, id?: string): Order {
    const row = this.db
      .prepare(
        `SELECT * FROM orders WHERE owner=? AND (? IS NULL OR id=?)
      ORDER BY placed DESC, rowid DESC LIMIT 1`,
      )
      .get(user.id, id ?? null, id ?? null)
    requireRule(row, 'ORDER', 'No matching order found.', 404)
    const placed_at = Number(row.placed)
    const step = Math.min(4, Math.max(0, Math.floor((this.now() - placed_at) / 15000)))
    return {
      ...JSON.parse(String(row.snapshot)),
      order_id: String(row.id),
      placed_at,
      status: row.cancelled ? 'CANCELLED' : statuses[step],
    }
  }
  cancel(user: User, id?: string) {
    return atomic(this.db, () => {
      const order = this.track(user, id)
      requireRule(
        ['PLACED', 'ACCEPTED'].includes(order.status),
        'TOO_LATE',
        'Only placed or accepted orders can be cancelled.',
      )
      this.db
        .prepare('UPDATE orders SET cancelled=1 WHERE owner=? AND id=?')
        .run(user.id, order.order_id)
      return this.track(user, order.order_id)
    })
  }
}
