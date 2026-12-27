import { start } from './app.ts'
import { GeminiPlanner } from './agent/gemini.ts'
import { XaiPlanner } from './agent/xai.ts'

const env = process.env
const requested = env.PLANNER
const useXai = requested === 'xai' || (!requested && Boolean(env.XAI_API_KEY))
const useGemini = requested === 'gemini'
if (useXai && !env.XAI_API_KEY) throw new Error('Set XAI_API_KEY when PLANNER=xai.')
if (useGemini && !env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY when PLANNER=gemini.')
const planner = useXai
  ? new XaiPlanner(env.XAI_API_KEY!, env.XAI_MODEL)
  : useGemini
    ? new GeminiPlanner(env.GEMINI_API_KEY!, env.GEMINI_MODEL)
    : undefined
const server = await start({
  file: env.DB_PATH ?? 'data/twiggy.sqlite',
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? '127.0.0.1',
  origin: env.PUBLIC_ORIGIN,
  planner,
})
const label = useXai ? 'xAI' : useGemini ? 'Gemini' : 'local'
console.log(`Twiggy Genie at ${server.url} · ${label} planner`)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await server.close()
  })
