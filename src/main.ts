import { start } from './app.ts'
import { GeminiPlanner } from './agent/gemini.ts'

const env = process.env
const useGemini = env.PLANNER === 'gemini'
if (useGemini && !env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY when PLANNER=gemini.')
const server = await start({
  file: env.DB_PATH ?? 'data/twiggy.sqlite',
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? '127.0.0.1',
  origin: env.PUBLIC_ORIGIN,
  planner: useGemini ? new GeminiPlanner(env.GEMINI_API_KEY!, env.GEMINI_MODEL) : undefined,
})
console.log(`Twiggy Genie at ${server.url} · ${useGemini ? 'Gemini' : 'local'} planner`)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await server.close()
  })
