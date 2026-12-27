import { GeminiPlanner } from './agent/gemini.ts'
import type { Planner } from './agent/planner.ts'

export function plannerFromEnv(env = process.env): Planner | undefined {
  if (env.PLANNER !== 'gemini') return undefined
  if (!env.GEMINI_API_KEY) throw new Error('Set GEMINI_API_KEY when PLANNER=gemini.')
  return new GeminiPlanner(env.GEMINI_API_KEY, env.GEMINI_MODEL)
}
export const publicOrigin = (env = process.env) => env.PUBLIC_ORIGIN?.replace(/\/$/, '')
