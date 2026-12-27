import type { IncomingMessage, ServerResponse } from 'node:http'
import { createApp } from './app.ts'
import {
  chatIpLimit,
  evalTokenIpLimit,
  llmDailyLimit,
  llmUserHourlyLimit,
  plannerFromEnv,
  publicOrigin,
} from './config.ts'

let ready: ReturnType<typeof createApp> | undefined

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    ready ??= createApp({
      origin: publicOrigin(),
      planner: plannerFromEnv(),
      llmDailyLimit: llmDailyLimit(),
      llmUserHourlyLimit: llmUserHourlyLimit(),
      evalTokenIpLimit: evalTokenIpLimit(),
      chatIpLimit: chatIpLimit(),
    })
    const { app } = await ready
    app(req, res)
  } catch (error) {
    // Let the next request retry instead of caching a failed start.
    ready = undefined
    console.error('Startup failed', error instanceof Error ? error.message : 'unknown')
    res.statusCode = 503
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({ code: 'UNAVAILABLE', message: 'Twiggy is starting up. Try again shortly.' }),
    )
  }
}
