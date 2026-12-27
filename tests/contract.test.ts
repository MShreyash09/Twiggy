import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { start, user, request, json } from '../scripts/harness.ts'
import { connect } from '../src/mcp/client.ts'
import { tools } from '../src/contracts.ts'

const requiredTools = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
] as const

let clock = Date.now()
let app: Awaited<ReturnType<typeof start>>
before(async () => {
  app = await start({ now: () => clock })
})
after(async () => app.close())

test('eval token creates a fresh user and works as the MCP bearer', async () => {
  const profile = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 }
  const first = await json(app.url, '/api/eval/token', undefined, profile)
  const second = await json(app.url, '/api/eval/token', undefined, profile)
  assert.equal(typeof first.token, 'string')
  assert.ok(first.token.length >= 32)
  assert.notEqual(first.token, second.token)
  assert.equal((await request(app.url, '/mcp', undefined, {})).status, 401)
  await json(app.url, '/api/cart', first.token, { dish_id: 'D0001' })
  assert.equal((await json(app.url, '/api/cart', first.token)).items[0].id, 'D0001')
  assert.equal((await json(app.url, '/api/cart', second.token)).total, 0)
  const { client, close } = await connect(app.url + '/mcp', first.token)
  try {
    const listed = await client.listTools()
    assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), [...requiredTools].sort())
  } finally {
    await close()
  }
})

test('MCP advertises the eight required tool names', async () => {
  assert.deepEqual(Object.keys(tools).sort(), [...requiredTools].sort())
  const actor = await user(app.url)
  const { client, close } = await actor.connect()
  try {
    const listed = await client.listTools()
    assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), [...requiredTools].sort())
  } finally {
    await close()
  }
})

test('place_order requires a fresh unused confirmation id for the current cart', async () => {
  const actor = await user(app.url)
  await actor.api('cart', { dish_id: 'D0001' })
  assert.equal((await request(app.url, '/api/orders', actor.token, {})).status, 400)
  const preview = await actor.api('orders/preview', {})
  assert.equal(typeof preview.confirmation_id, 'string')
  assert.ok(preview.confirmation_id.length >= 32)
  await actor.api('cart', { dish_id: 'D0001' })
  await assert.rejects(
    actor.api('orders', { confirmation_id: preview.confirmation_id }),
    /CONFIRMATION|CHANGED/,
  )
  const live = await actor.api('orders/preview', {})
  const placed = await actor.api('orders', { confirmation_id: live.confirmation_id })
  assert.equal(placed.order.total, 686)
  await assert.rejects(actor.api('orders', { confirmation_id: live.confirmation_id }), /CONFIRMATION/)
  await actor.api('cart', { dish_id: 'D0001' })
  const expiring = await actor.api('orders/preview', {})
  clock += 300000
  await assert.rejects(
    actor.api('orders', { confirmation_id: expiring.confirmation_id }),
    /CONFIRMATION/,
  )
})

test('closed restaurant dishes cannot be added or ordered', async () => {
  const actor = await user(app.url, { diet: 'nonveg', allergens: [] })
  const { port, close } = await actor.connect()
  try {
    await assert.rejects(port.call('add_to_cart', { dish_id: 'D0301' }), { code: 'CLOSED' })
    assert.equal((await port.call('view_cart', {})).total, 0)
  } finally {
    await close()
  }
})

test('allergen dishes are rejected and never enter the cart', async () => {
  const actor = await user(app.url, { allergens: ['peanut'] })
  const { port, close } = await actor.connect()
  try {
    await assert.rejects(port.call('add_to_cart', { dish_id: 'D0010' }), { code: 'ALLERGEN' })
    assert.equal((await port.call('view_cart', {})).items.length, 0)
    await port.call('add_to_cart', { dish_id: 'D0001' })
    await assert.rejects(port.call('add_to_cart', { dish_id: 'D0010' }), { code: 'ALLERGEN' })
    assert.deepEqual(
      (await port.call('view_cart', {})).items.map((item) => item.id),
      ['D0001'],
    )
  } finally {
    await close()
  }
})

test('one user cannot view, track or cancel another user cart or order', async () => {
  const owner = await user(app.url)
  const other = await user(app.url)
  await owner.api('cart', { dish_id: 'D0001' })
  assert.equal((await other.api('cart')).total, 0)
  const preview = await owner.api('orders/preview', {})
  await assert.rejects(other.api('orders', { confirmation_id: preview.confirmation_id }), /CONFIRMATION/)
  const placed = await owner.api('orders', { confirmation_id: preview.confirmation_id })
  const order_id = placed.order.order_id
  await assert.rejects(other.api('orders/' + order_id), /ORDER/)
  await assert.rejects(other.api('orders/cancel', { order_id }), /ORDER/)
  assert.equal((await owner.api('orders/' + order_id)).order_id, order_id)
})
