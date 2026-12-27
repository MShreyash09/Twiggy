import assert from 'node:assert/strict'
import { start, user } from './harness.ts'
import { GeminiPlanner } from '../src/agent/gemini.ts'
if (!process.env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY required')
const server = await start({
  planner: new GeminiPlanner(process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL),
})
try {
  const a = await user(server.url, { allergens: ['peanut'], budget: 500 })
  const { reply, trace, usage } = await a.chat(
    'I feel like a masala dosa today. Keep it under 400 rupees.',
  )
  console.log({
    usage,
    trace,
    outcome: reply.outcome,
    item: reply.cart?.items[0]?.name,
    total: reply.cart?.total,
  })
  // Chat falls back to the local planner on a provider error, so check that Gemini answered.
  assert.notEqual(usage.planner, 'local')
  assert.equal(reply.outcome, 'preview')
  assert.match(reply.cart!.items[0].name, /masala dosa/i)
  assert.ok(reply.cart!.total < 400 && !trace.some((t) => t.tool === 'place_order'))
} finally {
  await server.close()
}
