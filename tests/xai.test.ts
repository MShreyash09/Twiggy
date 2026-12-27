import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { start, user } from '../scripts/harness.ts'
import { XaiPlanner } from '../src/agent/xai.ts'
import { menu } from '../src/agent/menu.ts'
import { checkWording } from '../src/agent/wording.ts'
import { plannerFromEnv } from '../src/config.ts'
import { dataset } from '../src/infra/store.ts'

type Call = { input: { role: string; content: string }[]; tools?: unknown }
let model: Server
let app: Awaited<ReturnType<typeof start>>
let calls: Call[] = []
let plan: Record<string, unknown> = {}
let line = ''
let status = 200
let hang = false
before(async () => {
  model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.method !== 'POST') return void res.end()
    const call: Call = JSON.parse(body)
    calls.push(call)
    if (hang) return
    const output = call.tools
      ? [{ type: 'function_call', name: 'plan_meal', arguments: JSON.stringify(plan) }]
      : [{ type: 'message', content: [{ type: 'output_text', text: line }] }]
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify(
        status === 200
          ? { output, usage: { input_tokens: 10, output_tokens: 5 } }
          : { error: { code: status, message: 'unavailable' } },
      ),
    )
  })
  await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + (model.address() as AddressInfo).port
  app = await start({ planner: new XaiPlanner('test-key', 'grok-4.7', fetch, base), llmDailyLimit: 30 })
})
after(async () => {
  await app.close()
  model.close()
})
beforeEach(() => {
  calls = []
  status = 200
  hang = false
})

test('a key enables xAI unless PLANNER=local, and a missing key stays local', () => {
  assert.equal(plannerFromEnv({}), undefined)
  assert.equal(plannerFromEnv({ XAI_API_KEY: 'k', PLANNER: 'local' }), undefined)
  assert.ok(plannerFromEnv({ XAI_API_KEY: 'k' }))
  assert.equal(plannerFromEnv({ PLANNER: 'xai' }), undefined)
})
test('the prompt menu matches the dataset', () => {
  const names = (dataset('dishes') as { name: string }[]).map((d) => d.name.split(' (')[0])
  assert.deepEqual([...menu].sort(), [...new Set(names)].sort())
})
test('model wording leads the reply while facts, address and approval stay in code', async () => {
  const a = await user(app.url, { address: '12 Secret Lane' })
  plan = { action: 'clarify', message: 'Hey! Rough day? Tell me what sounds comforting.' }
  assert.equal((await a.chat('hi, long day')).reply.text, plan.message)

  plan = { action: 'find', query: 'Chilli Paneer' }
  line = 'Good choice for a long day, this one has some kick.'
  const { reply, usage } = await a.chat('get me chilli paneer')
  assert.equal(reply.outcome, 'preview')
  assert.ok(reply.text.startsWith(line + '\n1 × Chilli Paneer'))
  assert.match(reply.text, /Deliver to 12 Secret Lane[\s\S]*Reply “yes”/)
  assert.deepEqual([usage.input, usage.output], [20, 10])

  plan = { action: 'checkout' }
  const again = await a.chat('sure, go ahead')
  assert.equal(again.reply.outcome, 'preview')
  assert.ok(!again.trace.some((t) => t.tool === 'place_order'))
  assert.match(JSON.stringify(calls.at(-1)!.input), /long day/)
  assert.doesNotMatch(JSON.stringify(calls), /Secret Lane/)
  assert.equal((await a.chat('yes')).reply.outcome, 'ordered')

  plan = { action: 'cancel' }
  assert.equal((await a.chat('actually I changed my mind about that')).reply.outcome, 'clarify')
  assert.equal((await a.chat('yes')).reply.outcome, 'cancelled')
})
test('invented facts are replaced by the fixed wording', async () => {
  const a = await user(app.url)
  plan = { action: 'suggest' }
  line = 'Your order is placed for ₹1!'
  const { reply } = await a.chat('surprise me')
  assert.match(reply.text, /^Your \w+( \w+)? picks\n/)
  for (const bad of [
    'Only ₹99 today',
    'This is safe for you',
    'It is peanut-free',
    'Just reply yes to finish',
    'I’ve added it for you',
    'See www.example.com',
  ])
    assert.equal(checkWording(bad, ['₹200']), undefined, bad)
  assert.equal(checkWording('Under ₹1,200 it is', ['under 1200']), 'Under ₹1,200 it is')
})
test('chat keeps working when xAI fails, times out or the limit is reached', async () => {
  const a = await user(app.url)
  status = 429
  const failed = await a.chat('order chilli paneer')
  assert.equal(failed.reply.outcome, 'preview')
  assert.equal(failed.usage.planner, 'local')
  assert.equal(failed.usage.fallback?.status, 429)
  assert.equal(calls.length, 1)
  status = 200
  hang = true
  const timed = await a.chat('order chilli paneer')
  hang = false
  assert.equal(timed.reply.outcome, 'preview')
  assert.equal(timed.usage.planner, 'local')
  assert.equal(timed.usage.fallback?.code, 'timeout')
  plan = { action: 'clarify', message: 'Hello there!' }
  for (let i = 0; i < 30; i++) await a.chat('hello')
  calls = []
  assert.equal((await a.chat('order chilli paneer')).reply.outcome, 'preview')
  assert.equal(calls.length, 0)
})
test('model-not-found retries once with a listed chat model', async () => {
  const seen: string[] = []
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return void res.end(JSON.stringify({ data: [{ id: 'grok-imagine-image' }, { id: 'grok-4.6' }] }))
    }
    let body = ''
    for await (const chunk of req) body += chunk
    if (!body) return void res.end()
    const call = JSON.parse(body) as { model: string; tools?: unknown }
    seen.push(call.model)
    if (call.model === 'grok-4.7') {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      return void res.end(JSON.stringify({ code: 'not-found' }))
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        output: call.tools
          ? [
              {
                type: 'function_call',
                name: 'plan_meal',
                arguments: '{"action":"find","query":"Chilli Paneer"}',
              },
            ]
          : [
              {
                type: 'message',
                content: [{ type: 'output_text', text: 'A spicy plate is ready to preview.' }],
              },
            ],
        usage: { input_tokens: 8, output_tokens: 4 },
      }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const retry = await start({ planner: new XaiPlanner('test-key', 'grok-4.7', fetch, base) })
  try {
    const guest = await user(retry.url)
    const turn = await guest.chat('order chilli paneer')
    assert.equal(turn.reply.outcome, 'preview')
    assert.equal(turn.usage.planner, 'grok-4.6')
    assert.ok(seen.includes('grok-4.7') && seen.includes('grok-4.6'))
  } finally {
    await retry.close()
    server.close()
  }
})
test('invalid model replies fall back with invalid_response', async () => {
  const isolated = await start({
    planner: new XaiPlanner(
      'test-key',
      'grok-4.7',
      fetch,
      'http://127.0.0.1:' + (model.address() as AddressInfo).port,
    ),
    llmDailyLimit: 1000,
  })
  try {
    status = 200
    plan = { action: 'not-a-real-action' }
    const guest = await user(isolated.url)
    const turn = await guest.chat('order chilli paneer')
    assert.equal(turn.usage.planner, 'local')
    assert.equal(turn.usage.fallback?.code, 'invalid_response')
  } finally {
    plan = { action: 'find', query: 'Chilli Paneer' }
    await isolated.close()
  }
})
test('a per-user xAI cap falls back to the local planner', async () => {
  const capped = await start({
    planner: new XaiPlanner(
      'test-key',
      'grok-4.7',
      fetch,
      'http://127.0.0.1:' + (model.address() as AddressInfo).port,
    ),
    llmUserHourlyLimit: 1,
    llmDailyLimit: 1000,
  })
  try {
    status = 200
    plan = { action: 'find', query: 'Chilli Paneer' }
    line = 'Here is a chilli paneer preview.'
    const a = await user(capped.url)
    const first = await a.chat('order chilli paneer')
    assert.equal(first.usage.planner, 'grok-4.7')
    const second = await a.chat('order chilli paneer')
    assert.equal(second.reply.outcome, 'preview')
    assert.equal(second.usage.planner, 'local')
  } finally {
    await capped.close()
  }
})
