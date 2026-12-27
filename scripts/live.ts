import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { as, json, request, user } from './harness.ts'

// Checks a running deployment. A second URL sends the approval to another instance.
const [url, other = url] = process.argv.slice(2).map((u) => u.replace(/\/$/, ''))
assert.ok(url, 'Usage: npm run live -- https://your-host')
assert.equal((await request(url, '/health')).status, 200)
const credentials = { email: `check-${randomUUID()}@example.com`, password: randomUUID() }
const profile = { city: 'Bengaluru', diet: 'veg' }
const created = await json(url, '/api/auth/signup', undefined, { ...credentials, profile })
assert.ok(created.token)
const wrong = await request(url, '/api/auth/login', undefined, {
  ...credentials,
  password: randomUUID(),
})
assert.equal(wrong.status, 401)
assert.ok((await wrong.json()).message)
const { token } = await json(other, '/api/auth/login', undefined, credentials)
assert.equal((await request(url, '/api/profile', token)).status, 200)
console.log('Signup and login work')

const guest = await user(url, { budget: 1000 })
const mcp = await guest.connect()
try {
  const { tools } = await mcp.client.listTools()
  assert.equal(tools.length, 8)
} finally {
  await mcp.close()
}
console.log('MCP lists eight tools')

// Restaurants keep opening hours, so an order can only be previewed while one is open.
const preview = (await guest.chat('order chilli paneer')).reply
console.log(preview.text)
assert.equal(preview.outcome, 'preview')
const placed = (await as(other, guest.token).chat('yes')).reply
console.log(placed.text)
assert.equal(placed.outcome, 'ordered')
console.log('Chat ordering works')
