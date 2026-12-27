import { start } from './app.ts'
import { llmDailyLimit, plannerFromEnv, publicOrigin } from './config.ts'

const env = process.env
const planner = plannerFromEnv()
const server = await start({
  file: env.DB_PATH ?? '.pglite',
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? (env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
  origin: publicOrigin(),
  planner,
  llmDailyLimit: llmDailyLimit(),
})
console.log(`Twiggy Genie at ${server.url} · ${planner ? 'Gemini' : 'local'} planner`)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await server.close()
  })
