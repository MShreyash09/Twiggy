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
const whole = (value: string | undefined, fallback: number, name: string) => {
  const limit = Number(value || fallback)
  if (!Number.isInteger(limit) || limit < 0) throw new Error(`${name} must be a whole number.`)
  return limit
}
export const llmDailyLimit = (env = process.env) => whole(env.XAI_DAILY_LIMIT, 1000, 'XAI_DAILY_LIMIT')
export const llmUserHourlyLimit = (env = process.env) =>
  whole(env.XAI_USER_HOURLY_LIMIT, 40, 'XAI_USER_HOURLY_LIMIT')
export const evalTokenIpLimit = (env = process.env) =>
  whole(env.EVAL_TOKEN_IP_LIMIT, 300, 'EVAL_TOKEN_IP_LIMIT')
export const chatIpLimit = (env = process.env) => whole(env.CHAT_IP_LIMIT, 1200, 'CHAT_IP_LIMIT')
