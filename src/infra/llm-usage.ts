import type { Db } from './db.ts'

const hour = 3600000

// Counted in the database because every server instance shares one provider quota.
export class LlmUsage {
  constructor(
    private db: Db,
    private now: () => number,
    private daily = 1000,
    private hourlyPerUser = 40,
  ) {}
  async allow(user: string) {
    return (
      (await this.count('user:' + user, hour)) <= this.hourlyPerUser &&
      (await this.count('all', 24 * hour)) <= this.daily
    )
  }
  private async count(scope: string, length: number) {
    const now = this.now()
    const period = Math.floor(now / length)
    const [row] = await this.db.query<{ calls: number }>(
      `INSERT INTO llm_usage(scope,period,expires,calls) VALUES($1,$2,$3,1)
      ON CONFLICT (scope,period) DO UPDATE SET calls=llm_usage.calls+1 RETURNING calls`,
      [scope, period, (period + 1) * length],
    )
    if (row.calls === 1) await this.db.run('DELETE FROM llm_usage WHERE expires<$1', [now])
    return row.calls
  }
}
