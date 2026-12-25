import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { start, user } from '../scripts/harness.ts'
import { mealAt } from '../src/domain/taste.ts'
import { parseLocal } from '../src/agent/planner.ts'
import type { Output, Profile } from '../src/contracts.ts'

const noon = Date.UTC(2026, 11, 25, 7)
test('currency and timing phrases do not become portion counts', () => {
  const a = parseLocal('order dosa up to 350')
  assert.equal(a.maxTotal, 350)
  assert.equal(a.quantity, undefined)
  const b = parseLocal('300 ke andar kuch teekha dikhao')
  assert.equal(b.maxTotal, 300)
  assert.equal(b.action, 'suggest')
  assert.equal(b.quantity, undefined)
})
let app: Awaited<ReturnType<typeof start>>
before(async () => {
  app = await start({ now: () => noon })
})
after(async () => app.close())

test('mealtime uses IST even on a UTC server and changes at the intended boundaries', () => {
  const labels = [5, 11, 16, 19, 23, 0].map((hour) => mealAt(Date.UTC(2026, 11, 25, hour - 5, -30)))
  assert.deepEqual(labels, [
    'breakfast',
    'lunch',
    'evening snack',
    'dinner',
    'late-night bite',
    'late-night bite',
  ])
})

test('personalized MCP results only rank open venues, compatible meals and affordable dishes', async () => {
  const p: Profile = {
    city: 'Bengaluru',
    address: 'Home',
    budget: 350,
    diet: 'veg',
    allergens: ['peanut', 'dairy'],
    preferred_spice: 2,
    favourite_cuisine: 'South Indian',
  }
  const actor = await user(app.url, p)
  const { port, close } = await actor.connect()
  try {
    const r = await port.call('search_restaurants', { personalized: true })
    assert.equal(r.meal, 'lunch')
    assert.equal(r.restaurants[0].cuisine, p.favourite_cuisine)
    assert.ok(r.restaurants[0].reasons?.some((reason) => reason.includes('favourite')))
    for (const venue of r.restaurants) {
      assert.ok(venue.is_open && venue.city === p.city && venue.match.price <= p.budget)
      assert.equal(venue.match.veg_type, 'veg')
      assert.ok(!venue.match.allergens.some((a) => p.allergens.includes(a)))
    }
    assert.equal(
      (await port.call('search_restaurants', { personalized: true, max_price: 1 })).restaurants.length,
      0,
    )
  } finally {
    await close()
  }
})

test('recommendations are read-only until a numbered choice and then still require approval', async () => {
  const a = await user(app.url, { preferred_spice: 2, favourite_cuisine: 'South Indian', budget: 500 })
  const browse = await a.chat('Picks for me')
  assert.equal(browse.reply.outcome, 'suggestions')
  assert.equal(browse.reply.picks?.length, 3)
  assert.ok(!browse.trace.some((t) => t.tool === 'add_to_cart'))
  assert.equal((await a.api('cart')).total, 0)
  const selected = await a.chat('option 2')
  assert.equal(selected.reply.cart?.items[0].name, browse.reply.picks![1].name)
  assert.equal(selected.reply.cart?.total, browse.reply.picks![1].price)
  assert.equal(selected.reply.outcome, 'preview')
  await assert.rejects(a.api('orders/latest'), /ORDER/)
  assert.equal((await a.chat('no')).reply.outcome, 'cart')
  assert.equal((await a.chat('yes')).reply.outcome, 'clarify')
})

test('history is private, optional and excludes cancelled orders', async () => {
  const a = await user(app.url),
    b = await user(app.url)
  const picks = async (who: typeof a) => {
    const data: Output<'search_restaurants'> = await who.api('restaurants/search', {
      personalized: true,
    })
    return data.restaurants.flatMap((r) => r.reasons ?? []).includes('Ordered before')
  }
  await a.api('cart', { dish_id: 'D0001' })
  const preview = await a.api('orders/preview', {})
  await a.api('orders', { confirmation_id: preview.confirmation_id })
  assert.equal(await picks(a), true)
  assert.equal(await picks(b), false)
  const p = await a.api('profile')
  await a.api('profile', { ...p, use_history: false }, 'PUT')
  assert.equal(await picks(a), false)
  await a.api('profile', { ...p, use_history: true }, 'PUT')
  await a.api('orders/cancel', {})
  assert.equal(await picks(a), false)
})

test('fresh menu and revision checks reject stale cards and avoid accidental add', async () => {
  const a = await user(app.url)
  await a.chat('Picks for me')
  await a.api('cart', { dish_id: 'D0001' })
  assert.equal((await a.chat('option 1')).reply.outcome, 'refused')
  assert.equal((await a.api('cart')).total, 343)
  assert.equal((await a.chat('option 1')).reply.outcome, 'clarify')
})

test('allergen conflicts give alternatives, without silently placing or replacing the request', async () => {
  const a = await user(app.url, { diet: 'nonveg', city: 'Chennai', allergens: ['shellfish'] })
  const response = await a.chat('I want prawn curry')
  assert.equal(response.reply.outcome, 'unavailable')
  assert.ok(response.reply.picks?.length)
  assert.equal((await a.api('cart')).total, 0)
  const selected = await a.chat('the first one')
  assert.equal(selected.reply.outcome, 'preview')
  assert.ok(!selected.reply.cart!.items[0].allergens.includes('shellfish'))
})

test('Hinglish choice, quantity and approval, plus a follow-up after an empty cart', async () => {
  const a = await user(app.url, { budget: 2000 })
  assert.equal((await a.chat('mere liye kuch suggest karo')).reply.outcome, 'suggestions')
  assert.equal((await a.chat('pehla wala')).reply.outcome, 'preview')
  assert.equal((await a.chat('isko do kar do')).reply.cart?.items[0].quantity, 2)
  assert.equal((await a.chat('haan')).reply.outcome, 'ordered')
  assert.equal((await a.chat('make it two')).reply.outcome, 'clarify')
  assert.equal((await a.chat('masala dosa')).reply.cart?.items[0].quantity, 2)
})
