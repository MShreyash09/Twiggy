import type { Conversation } from '../agent/genie.ts'
import { requireRule } from '../domain/policy.ts'
import type { Db } from './db.ts'

const idle = 3600000
const lease = 120000

// Requests can reach different server instances, so approvals and the per-chat lock live in the database.
export class Conversations {
  constructor(
    private db: Db,
    private now: () => number,
  ) {}
  async begin(key: string) {
    const now = this.now()
    const until = now + lease
    await this.db.run('DELETE FROM conversations WHERE seen<$1 AND busy_until<$2', [now - idle, now])
    const [row] = await this.db.query<{ state: string }>(
      `INSERT INTO conversations(digest,seen,busy_until) VALUES($1,$2,$3)
      ON CONFLICT (digest) DO UPDATE SET seen=EXCLUDED.seen, busy_until=EXCLUDED.busy_until
      WHERE conversations.busy_until<=$2 RETURNING state`,
      [key, now, until],
    )
    requireRule(row, 'BUSY', 'Wait for the current reply.')
    const state: Conversation = JSON.parse(row.state)
    // A chat cleared mid-reply has no row left, so a late save cannot bring its approval back.
    const save = () =>
      this.db.run('UPDATE conversations SET state=$1,busy_until=0 WHERE digest=$2 AND busy_until=$3', [
        JSON.stringify(state),
        key,
        until,
      ])
    return { state, save }
  }
  async clear(key: string) {
    const [row] = await this.db.query<{ busy_until: string }>(
      'SELECT busy_until FROM conversations WHERE digest=$1',
      [key],
    )
    requireRule(!row || Number(row.busy_until) <= this.now(), 'BUSY', 'Wait for the current reply.')
    await this.forget(key)
  }
  async forget(key: string) {
    await this.db.run('DELETE FROM conversations WHERE digest=$1', [key])
  }
}
