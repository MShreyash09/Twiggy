import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { Profile, User } from '../contracts.ts'
import { requireRule } from '../domain/policy.ts'
import type { Db } from './db.ts'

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
    private db: Db,
    private now: () => number,
  ) {}
  private async issue(id: string) {
    const token = secret()
    await this.db.run('INSERT INTO sessions(digest,owner,expires) VALUES($1,$2,$3)', [
      digest(token),
      id,
      this.now() + 86400000,
    ])
    return { token }
  }
  async create(profile: Profile, credentials?: { email: string; password: string }) {
    const id = randomUUID()
    const salt = secret()
    const hash = credentials
      ? salt + ':' + (await derive(credentials.password, salt)).toString('hex')
      : null
    return this.db.tx(async (tx) => {
      const changes = await tx.run(
        'INSERT INTO users(id,email,password,profile) VALUES($1,$2,$3,$4) ON CONFLICT (email) DO NOTHING',
        [id, credentials?.email ?? null, hash, JSON.stringify(profile)],
      )
      requireRule(changes, 'EMAIL_TAKEN', 'Email already in use.')
      const token = secret()
      await tx.run('INSERT INTO sessions(digest,owner,expires) VALUES($1,$2,$3)', [
        digest(token),
        id,
        this.now() + 86400000,
      ])
      return { token }
    })
  }
  async login(email: string, password: string) {
    const row = (await this.db.query<{ id: string; password: string | null }>(
      'SELECT id,password FROM users WHERE email=$1',
      [email],
    ))[0]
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
  async resolve(token: string): Promise<User> {
    const row = (
      await this.db.query<{ id: string; profile: string }>(
        `SELECT id,profile FROM sessions JOIN users ON users.id=sessions.owner
      WHERE digest=$1 AND expires>$2`,
        [digest(token), this.now()],
      )
    )[0]
    requireRule(row, 'AUTH', 'Provide a valid bearer token.', 401)
    return { id: String(row.id), profile: JSON.parse(String(row.profile)) }
  }
  async logout(token: string) {
    await this.db.run('DELETE FROM sessions WHERE digest=$1', [digest(token)])
  }
  async update(user: User, profile: Profile) {
    await this.db.tx(async (tx) => {
      await tx.run('UPDATE users SET profile=$1,revision=revision+1 WHERE id=$2', [
        JSON.stringify(profile),
        user.id,
      ])
      await tx.run('DELETE FROM cart WHERE owner=$1', [user.id])
      await tx.run('DELETE FROM cart_limits WHERE owner=$1', [user.id])
      await tx.run('DELETE FROM previews WHERE owner=$1', [user.id])
    })
  }
}
