import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync, statSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import pg from 'pg'

export type Queryable = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>
  run(text: string, params?: unknown[]): Promise<number>
}
export type Db = Queryable & {
  tx<T>(work: (db: Queryable) => Promise<T>): Promise<T>
  close(): Promise<void>
}

// Reads made through the shared Db inside tx() join that transaction.
const active = new AsyncLocalStorage<Queryable>()

type Result = { rows: unknown[]; count: number }
function queryable(send: (text: string, params: unknown[]) => Promise<Result>): Queryable {
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await send(text, params)).rows as T[],
    run: async (text, params = []) => (await send(text, params)).count,
  }
}
export const pgQueryable = (client: Pick<pg.ClientBase, 'query'>) =>
  queryable(async (text, params) => {
    const result = await client.query(text, params)
    return { rows: result.rows, count: result.rowCount ?? 0 }
  })

export async function migrate(db: Queryable, apply: (sql: string, name: string) => Promise<void>) {
  await db.run(
    'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
  )
  const done = new Set(
    (await db.query<{ name: string }>('SELECT name FROM schema_migrations')).map((r) => r.name),
  )
  const files = (await readdir('migrations')).filter((f) => f.endsWith('.sql') && !done.has(f)).sort()
  for (const file of files) await apply(await readFile(`migrations/${file}`, 'utf8'), file)
}

export function openPostgres(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 5, idleTimeoutMillis: 5000 })
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', (error) => console.error('Idle database connection failed', error.name))
  const base = pgQueryable(pool as unknown as pg.ClientBase)
  const current = () => active.getStore() ?? base
  return {
    query: (text, params) => current().query(text, params),
    run: (text, params) => current().run(text, params),
    tx: async (work) => {
      const client = await pool.connect()
      const db = pgQueryable(client)
      let broken: Error | undefined
      try {
        await client.query('BEGIN')
        const result = await active.run(db, () => work(db))
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK').catch((e: Error) => (broken = e))
        throw error
      } finally {
        client.release(broken)
      }
    },
    close: () => pool.end(),
  }
}

export async function openPglite(path: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite')
  const memory = path === ':memory:'
  if (!memory) {
    if (statSync(path, { throwIfNoEntry: false })?.isFile())
      throw new Error(
        `DB_PATH must be a directory, but ${path} is a file. SQLite files are not supported.`,
      )
    mkdirSync(dirname(path), { recursive: true })
  }
  const local = memory ? new PGlite() : new PGlite(path)
  const wrap = (target: Pick<typeof local, 'query'>) =>
    queryable(async (text, params) => {
      const result = await target.query(text, params)
      return { rows: result.rows, count: result.affectedRows ?? 0 }
    })
  const base = wrap(local)
  const current = () => active.getStore() ?? base
  try {
    await migrate(base, (sql, name) =>
      local.transaction(async (tx) => {
        await tx.exec(sql)
        await tx.query('INSERT INTO schema_migrations(name) VALUES($1)', [name])
      }),
    )
  } catch (error) {
    await local.close().catch(() => undefined)
    throw error
  }
  return {
    query: (text, params) => current().query(text, params),
    run: (text, params) => current().run(text, params),
    tx: (work) =>
      local.transaction((tx) => {
        const db = wrap(tx)
        return active.run(db, () => work(db))
      }),
    close: () => local.close(),
  }
}
