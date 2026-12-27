import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import handler from '../src/serverless.ts'
import { json, request, user } from '../scripts/harness.ts'

let host: Server
let url: string
before(async () => {
  host = createServer(handler)
  await new Promise<void>((resolve) => host.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (host.address() as AddressInfo).port
})
// The function keeps its own database and loopback listener open, as it does on the host.
after(() => {
  host.close()
  setImmediate(() => process.exit())
})

test('host rewrites send every backend route to the function', () => {
  const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'))
  const pattern = new RegExp('^' + rewrites[0].source + '$')
  for (const path of [
    '/api/auth/signup',
    '/api/auth/login',
    '/api/eval/token',
    '/api/chat',
    '/mcp',
    '/health',
  ])
    assert.match(path, pattern)
  for (const path of ['/', '/assets/index.js']) assert.doesNotMatch(path, pattern)
})
test('signup, login and chat approval work through the function', async () => {
  const credentials = { email: 'hosted@example.com', password: 'sample-pass-12345' }
  const origin = { Origin: 'https://published.example', 'Content-Type': 'application/json' }
  const body = JSON.stringify({ ...credentials, profile: { city: 'Bengaluru', diet: 'veg' } })
  const signup = (site: string) =>
    fetch(url + '/api/auth/signup', {
      method: 'POST',
      headers: { ...origin, 'Sec-Fetch-Site': site },
      body,
    })
  assert.equal((await signup('cross-site')).status, 403)
  assert.equal((await signup('same-origin')).status, 201)
  assert.ok((await json(url, '/api/auth/login', undefined, credentials)).token)
  assert.equal((await request(url, '/mcp', undefined, {})).status, 401)
  const guest = await user(url, { budget: 1000 })
  assert.equal((await guest.chat('order chilli paneer')).reply.outcome, 'preview')
  assert.equal((await guest.chat('yes')).reply.outcome, 'ordered')
})
