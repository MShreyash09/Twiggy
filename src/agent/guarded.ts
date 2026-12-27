import { LocalPlanner, type Facts, type Planner, type Turn } from './planner.ts'

const fallback = new LocalPlanner()

/** Keeps chat working on the local planner when the model fails or a usage limit is reached. */
export class GuardedPlanner implements Planner {
  private available = true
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
    } catch (err) {
      console.error(
        'Model request failed',
        err instanceof Error ? err.name : 'unknown',
        (err as { status?: number })?.status ?? '',
      )
    }
    this.available = false
    return undefined
  }
}
