import { randomUUID } from 'node:crypto'
import { statuses, type User, type Cart, type Edit, type Preview, type Order } from '../contracts.ts'
import type { Db, Queryable } from '../infra/db.ts'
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
    private db: Db,
    private catalog: Catalog,
    private now: () => number,
  ) {}

  async view(user: User): Promise<Cart> {
    const { id, profile } = user
    const rows = await this.db.query<{ dish: string; quantity: number }>(
      'SELECT dish,quantity FROM cart WHERE owner=$1 ORDER BY dish',
      [id],
    )
    const restaurant = rows.length
      ? await this.catalog.restaurant((await this.catalog.dish(String(rows[0].dish))).restaurant_id)
      : null
    const travel = restaurant ? travelMinutes(profile, restaurant) : 0
    const items = []
    for (const row of rows) {
      const d = await this.catalog.dish(String(row.dish))
      items.push({ ...d, quantity: Number(row.quantity), eta_minutes: travel + d.prep_minutes })
    }
    const revision = (
      await this.db.query<{ revision: number }>('SELECT revision FROM users WHERE id=$1', [id])
    )[0]
    return {
      items,
      restaurant,
      total: items.reduce((sum, d) => sum + d.quantity * d.price, 0),
      eta_minutes: Math.max(0, ...items.map((d) => d.eta_minutes)),
      revision: Number(revision!.revision),
      address: profile.address,
      city: profile.city,
    }
  }
  private async invalidate(db: Queryable, owner: string) {
    await db.run('UPDATE users SET revision=revision+1 WHERE id=$1', [owner])
    await db.run('DELETE FROM previews WHERE owner=$1', [owner])
  }
  private async constrain(db: Queryable, user: User, edit: Edit) {
    const previous = await this.limits(user)
    const exclusions = new Set([...previous.exclusions, ...(edit.exclude_allergens ?? [])])
    const diets = new Set(previous.diets)
    if (edit.diet) diets.add(edit.diet)
    await db.run(
      `INSERT INTO cart_limits(owner,max_total,exclusions,diets) VALUES($1,$2,$3,$4)
       ON CONFLICT (owner) DO UPDATE SET max_total=EXCLUDED.max_total, exclusions=EXCLUDED.exclusions, diets=EXCLUDED.diets`,
      [
        user.id,
        Math.min(previous.total, edit.max_total ?? Infinity),
        JSON.stringify([...exclusions]),
        JSON.stringify([...diets]),
      ],
    )
  }
  async limits(user: User) {
    const row = (
      await this.db.query<{ max_total: number; exclusions: string; diets: string }>(
        'SELECT * FROM cart_limits WHERE owner=$1',
        [user.id],
      )
    )[0]
    return {
      total: Number(row?.max_total ?? user.profile.budget),
      exclusions: JSON.parse(String(row?.exclusions ?? '[]')) as User['profile']['allergens'],
      diets: JSON.parse(String(row?.diets ?? '[]')) as User['profile']['diet'][],
    }
  }
  private async checked(user: User) {
    const cart = await this.view(user)
    const limit = await this.limits(user)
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
  async edit(user: User, edit: Edit) {
    return this.db.tx(async (tx) => {
      await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id])
      const { id, profile } = user
      const { dish_id, quantity, mode, replace_dish_id, expected_revision } = edit
      const before = await this.view(user)
      requireRule(
        expected_revision === undefined || expected_revision === before.revision,
        'CHANGED',
        'Your cart changed. Please review it.',
      )
      requireRule(mode === 'set' || quantity > 0, 'QUANTITY', 'Use set to remove an item.')
      const remove = (dish: string) => tx.run('DELETE FROM cart WHERE owner=$1 AND dish=$2', [id, dish])
      if (mode === 'swap') {
        requireRule(
          replace_dish_id && (await remove(replace_dish_id)),
          'SWAP',
          'Choose an item in your cart to replace.',
        )
      }
      if (quantity === 0) {
        requireRule(await remove(dish_id), 'MISSING', 'That item is already gone.')
      } else {
        const d = await this.catalog.dish(dish_id)
        checkDish(profile, await this.catalog.restaurant(d.restaurant_id), d)
        const current = (
          await tx.query<{ quantity: number }>('SELECT quantity FROM cart WHERE owner=$1 AND dish=$2', [
            id,
            dish_id,
          ])
        )[0]
        const next = quantity + (mode === 'set' ? 0 : Number(current?.quantity ?? 0))
        requireRule(next <= 50, 'QUANTITY', 'At most 50 of each item.')
        await tx.run(
          `INSERT INTO cart(owner,dish,quantity) VALUES($1,$2,$3)
           ON CONFLICT (owner,dish) DO UPDATE SET quantity=EXCLUDED.quantity`,
          [id, dish_id, next],
        )
      }
      await this.invalidate(tx, id)
      await this.constrain(tx, user, edit)
      const result = await this.checked(user)
      if (!result.items.length) await tx.run('DELETE FROM cart_limits WHERE owner=$1', [id])
      return result
    })
  }
  private async issue(db: Queryable, user: User, cart: Cart, stage: 1 | 2): Promise<Preview> {
    const confirmation_id = secret()
    const expires_at = this.now() + 300000
    await db.run(
      `INSERT INTO previews(owner,digest,expires,snapshot,stage) VALUES($1,$2,$3,$4,$5)
       ON CONFLICT (owner) DO UPDATE SET digest=EXCLUDED.digest, expires=EXCLUDED.expires, snapshot=EXCLUDED.snapshot, stage=EXCLUDED.stage`,
      [user.id, digest(confirmation_id), expires_at, JSON.stringify(cart), stage],
    )
    return {
      ...cart,
      confirmation_id,
      expires_at,
      requires_second_confirmation: stage === 1 && requiresExtraConsent(cart.total),
    }
  }
  async preview(user: User) {
    return this.db.tx(async (tx) => {
      await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id])
      const cart = await this.checked(user)
      requireRule(cart.items.length, 'EMPTY', 'Your cart is empty.')
      return this.issue(tx, user, cart, 1)
    })
  }
  async place(user: User, confirmation_id: string) {
    return this.db.tx(async (tx) => {
      await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id])
      const row = (
        await tx.query<{ snapshot: string; stage: number }>(
          'SELECT * FROM previews WHERE owner=$1 AND digest=$2 AND expires>$3 FOR UPDATE',
          [user.id, digest(confirmation_id), this.now()],
        )
      )[0]
      requireRule(row, 'CONFIRMATION', 'This approval is invalid, used or expired. Preview again.')
      const cart = await this.checked(user)
      requireRule(
        cart.items.length && row.snapshot === JSON.stringify(cart),
        'CHANGED',
        'The order changed. Preview again.',
      )
      if (requiresExtraConsent(cart.total) && row.stage === 1) {
        return { order: null, second_preview: await this.issue(tx, user, cart, 2) }
      }
      const orderId = randomUUID()
      await tx.run('INSERT INTO orders(id,owner,snapshot,placed) VALUES($1,$2,$3,$4)', [
        orderId,
        user.id,
        JSON.stringify(cart),
        this.now(),
      ])
      await tx.run('DELETE FROM cart WHERE owner=$1', [user.id])
      await tx.run('DELETE FROM cart_limits WHERE owner=$1', [user.id])
      await this.invalidate(tx, user.id)
      return { order: await this.track(user, orderId), second_preview: null }
    })
  }
  async track(user: User, id?: string): Promise<Order> {
    const row = (
      await this.db.query<{ id: string; snapshot: string; placed: number; cancelled: number }>(
        `SELECT * FROM orders WHERE owner=$1 AND ($2::text IS NULL OR id=$2)
      ORDER BY placed DESC, id DESC LIMIT 1`,
        [user.id, id ?? null],
      )
    )[0]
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
  async cancel(user: User, id?: string) {
    return this.db.tx(async (tx) => {
      await tx.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user.id])
      const order = await this.track(user, id)
      requireRule(
        ['PLACED', 'ACCEPTED'].includes(order.status),
        'TOO_LATE',
        'Only placed or accepted orders can be cancelled.',
      )
      await tx.run('UPDATE orders SET cancelled=1 WHERE owner=$1 AND id=$2', [user.id, order.order_id])
      return this.track(user, order.order_id)
    })
  }
}
