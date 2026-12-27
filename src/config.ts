import { GeminiPlanner } from './agent/gemini.ts'
import type { Planner } from './agent/planner.ts'

/** A Gemini key turns the model on. PLANNER=local keeps it off. */
export function plannerFromEnv(env = process.env): Planner | undefined {
  const key = env.GEMINI_API_KEY?.trim()
  if (env.PLANNER === 'gemini' && !key) throw new Error('Set GEMINI_API_KEY when PLANNER=gemini.')
  if (!key || env.PLANNER === 'local') return undefined
  return new GeminiPlanner(key, env.GEMINI_MODEL?.trim() || undefined)
}
export const publicOrigin = (env = process.env) => env.PUBLIC_ORIGIN?.replace(/\/$/, '')
export const llmDailyLimit = (env = process.env) => {
  const limit = Number(env.GEMINI_DAILY_LIMIT || 1000)
  if (!Number.isInteger(limit) || limit < 0)
    throw new Error('GEMINI_DAILY_LIMIT must be a whole number.')
  return limit
}
