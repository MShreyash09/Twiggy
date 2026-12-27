import type { Db } from './db.ts'

const hour = 3600000

// Counted in the database because every server instance shares one public quota.
export class RateLimit {
  constructor(
    private db: Db,
    private now: () => number,
  ) {}
  async hit(scope: string, limit: number, window = hour) {
    const now = this.now()
    const period = Math.floor(now / window)
    const expires = (period + 1) * window
    const [row] = await this.db.query<{ calls: number }>(
      `INSERT INTO rate_limits(scope,period,expires,calls) VALUES($1,$2,$3,1)
      ON CONFLICT (scope,period) DO UPDATE SET calls=rate_limits.calls+1 RETURNING calls`,
      [scope, period, expires],
    )
    if (row.calls === 1) await this.db.run('DELETE FROM rate_limits WHERE expires<$1', [now])
    return {
      ok: row.calls <= limit,
      retryAfter: Math.max(1, Math.ceil((expires - now) / 1000)),
    }
  }
}
