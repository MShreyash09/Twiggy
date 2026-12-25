import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Profile, User } from '../contracts.ts'
import { requireRule } from '../domain/policy.ts'
import { atomic } from './store.ts'

export const secret = () => randomBytes(32).toString('base64url')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  )

export class Accounts {
  constructor(
    private db: DatabaseSync,
    private now: () => number,
  ) {}
  private issue(id: string) {
    const token = secret()
    this.db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token), id, this.now() + 86400000)
    return { token }
  }
  async create(profile: Profile, credentials?: { email: string; password: string }) {
    const id = randomUUID()
    const salt = secret()
    const hash = credentials
      ? salt + ':' + (await derive(credentials.password, salt)).toString('hex')
      : null
    return atomic(this.db, () => {
      const result = this.db
        .prepare('INSERT OR IGNORE INTO users(id,email,password,profile) VALUES(?,?,?,?)')
        .run(id, credentials?.email ?? null, hash, JSON.stringify(profile))
      requireRule(result.changes, 'EMAIL_TAKEN', 'Email already in use.')
      return this.issue(id)
    })
  }
  async login(email: string, password: string) {
    const row = this.db.prepare('SELECT id,password FROM users WHERE email=?').get(email)
    const [salt, hash] = String(row?.password ?? 'unknown:').split(':')
    const key = await derive(password, salt)
    requireRule(
      row && timingSafeEqual(key, Buffer.from(hash, 'hex')),
      'LOGIN',
      'Incorrect email or password.',
      401,
    )
    return this.issue(String(row.id))
  }
  resolve(token: string): User {
    const row = this.db
      .prepare(
        `SELECT id,profile FROM sessions JOIN users ON users.id=sessions.owner
      WHERE digest=? AND expires>?`,
      )
      .get(digest(token), this.now())
    requireRule(row, 'AUTH', 'Provide a valid bearer token.', 401)
    return { id: String(row.id), profile: JSON.parse(String(row.profile)) }
  }
  logout(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(token))
  }
  update(user: User, profile: Profile) {
    atomic(this.db, () => {
      this.db
        .prepare('UPDATE users SET profile=?,revision=revision+1 WHERE id=?')
        .run(JSON.stringify(profile), user.id)
      this.db.prepare('DELETE FROM cart WHERE owner=?').run(user.id)
      this.db.prepare('DELETE FROM cart_limits WHERE owner=?').run(user.id)
      this.db.prepare('DELETE FROM previews WHERE owner=?').run(user.id)
    })
  }
}
