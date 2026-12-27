import { LocalPlanner, type Facts, type Planner, type Turn } from './planner.ts'

const fallback = new LocalPlanner()

export type ModelFailure = { name: string; status?: number; detail?: string }

/** Keeps chat working on the local planner when the model fails or a usage limit is reached. */
export class GuardedPlanner implements Planner {
  private available = true
  lastFailure?: ModelFailure
  constructor(
    private inner: Planner,
    private allow: () => Promise<boolean>,
  ) {}
  async plan(text: string, history: Turn[] = []) {
    return (await this.attempt(() => this.inner.plan(text, history))) ?? fallback.plan(text)
  }
  async compose(facts: Facts) {
    return this.attempt(async () => this.inner.compose?.(facts))
  }
  private async attempt<T>(call: () => Promise<T>) {
    if (!this.available) return undefined
    try {
      if (await this.allow()) return await call()
      this.lastFailure = { name: 'Limit', status: 429, detail: 'usage limit reached' }
    } catch (err) {
      const status = (err as { status?: number })?.status
      const detail = (err as { detail?: string })?.detail
      this.lastFailure = {
        name: err instanceof Error ? err.name : 'unknown',
        ...(status ? { status } : {}),
        ...(detail
          ? { detail }
          : err instanceof Error && err.message
            ? { detail: err.message.slice(0, 160) }
            : {}),
      }
      console.error(
        'Model request failed',
        this.lastFailure.name,
        this.lastFailure.status ?? '',
        this.lastFailure.detail ?? '',
      )
    }
    this.available = false
    return undefined
  }
}
