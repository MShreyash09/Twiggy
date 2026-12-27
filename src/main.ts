import { start } from './app.ts'
import {
  chatIpLimit,
  evalTokenIpLimit,
  llmDailyLimit,
  llmUserHourlyLimit,
  plannerFromEnv,
  publicOrigin,
} from './config.ts'

const env = process.env
const planner = plannerFromEnv()
const server = await start({
  file: env.DB_PATH ?? '.pglite',
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? (env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1'),
  origin: publicOrigin(),
  planner,
  llmDailyLimit: llmDailyLimit(),
  llmUserHourlyLimit: llmUserHourlyLimit(),
  evalTokenIpLimit: evalTokenIpLimit(),
  chatIpLimit: chatIpLimit(),
})
console.log(`Twiggy Genie at ${server.url} · ${planner ? 'xAI' : 'local'} planner`)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, async () => {
    await server.close()
  })
