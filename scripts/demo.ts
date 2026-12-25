import { start, user } from './harness.ts'
const server = await start()
try {
  const a = await user(server.url, { allergens: ['peanut'], budget: 500 })
  const mcp = await a.connect()
  try {
    const list = await mcp.client.listTools()
    console.log(
      'Discovered',
      list.tools.map((t) => t.name),
    )
    try {
      await mcp.port.call('add_to_cart', { dish_id: 'D0010' })
    } catch (err) {
      console.log('Blocked', (err as Error).message)
    }
  } finally {
    await mcp.close()
  }
  for (const text of ['order a dosa', 'yes', 'track my order']) {
    const { reply, trace } = await a.chat(text)
    console.log(
      '>',
      text,
      trace.map((t) => t.tool),
      '\n',
      reply.text,
    )
  }
} finally {
  await server.close()
}
