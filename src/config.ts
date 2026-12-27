import { XaiPlanner } from './agent/xai.ts'
import type { Planner } from './agent/planner.ts'

/** An xAI key turns the model on. PLANNER=local keeps it off. A missing key uses the local planner. */
export function plannerFromEnv(env = process.env): Planner | undefined {
  const key = env.XAI_API_KEY?.trim()
  if (!key || env.PLANNER === 'local') return undefined
  return new XaiPlanner(
    key,
    env.XAI_MODEL?.trim() || undefined,
    fetch,
    env.XAI_BASE_URL?.trim() || undefined,
  )
}
export const publicOrigin = (env = process.env) => env.PUBLIC_ORIGIN?.replace(/\/$/, '')
export const llmDailyLimit = (env = process.env) => {
  const limit = Number(env.XAI_DAILY_LIMIT || 1000)
  if (!Number.isInteger(limit) || limit < 0) throw new Error('XAI_DAILY_LIMIT must be a whole number.')
  return limit
}
