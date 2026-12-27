import { LocalPlanner, type Facts, type Planner, type Turn } from './planner.ts'

const fallback = new LocalPlanner()

export type ModelFailure = { status?: number; code: string }

const shortCode = (value: unknown) => {
  const code = String(value ?? '')
    .trim()
    .toLowerCase()
  return /^[a-z0-9_.:-]{1,40}$/.test(code) ? code : 'provider_error'
}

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
      this.lastFailure = { status: 429, code: 'limit' }
    } catch (err) {
      const status = (err as { status?: number })?.status
      const code =
        err instanceof Error && err.name === 'TimeoutError'
          ? 'timeout'
          : shortCode((err as { code?: string })?.code ?? (err as { detail?: string })?.detail)
      this.lastFailure = { ...(status ? { status } : {}), code }
      console.error('Model request failed', this.lastFailure.status ?? '', this.lastFailure.code)
    }
    this.available = false
    return undefined
  }
}
