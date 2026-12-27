import { AsyncLocalStorage } from 'node:async_hooks'
import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

export type Queryable = {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>
  run(text: string, params?: unknown[]): Promise<number>
}

export type Db = Queryable & {
  tx<T>(work: (db: Queryable) => Promise<T>): Promise<T>
  close(): Promise<void>
}

const databaseUrl = process.env.DATABASE_URL?.trim() ?? ''
const published = (process.env.CURSOR_APP_ID?.trim() ?? '') !== ''
const txStore = new AsyncLocalStorage<Queryable>()

export async function openDb(memory = false): Promise<Db> {
  if (databaseUrl !== '') return openPostgres(databaseUrl)
  const building =
    process.env.npm_lifecycle_event === 'build' || process.env.NEXT_PHASE === 'phase-production-build'
  if (published && !building) {
    throw new Error('DATABASE_URL is not set: declare the database in cursor-app.json and publish again')
  }
  return openPglite(memory)
}

function wrapQueryable(
  query: (text: string, params: unknown[]) => Promise<{ rows: Record<string, unknown>[]; count: number }>,
): Queryable {
  return {
    async query<T>(text: string, params: unknown[] = []) {
      return (await query(text, params)).rows as T[]
    },
    async run(text: string, params: unknown[] = []) {
      return (await query(text, params)).count
    },
  }
}

async function migrateLocal(
  exec: (sql: string) => Promise<void>,
  names: () => Promise<string[]>,
  insert: (name: string) => Promise<void>,
) {
  await exec(
    'create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())',
  )
  const done = new Set(await names())
  const files = (await readdir('migrations').catch(() => [])).filter((f) => f.endsWith('.sql')).sort()
  for (const file of files.filter((f) => !done.has(f))) {
    await exec(await readFile(`migrations/${file}`, 'utf8'))
    await insert(file)
  }
}

async function openPglite(memory: boolean): Promise<Db> {
  const local = memory || process.env.NODE_ENV === 'production' ? new PGlite() : new PGlite('.pglite')
  try {
    await migrateLocal(
      async (sql) => {
        await local.exec(sql)
      },
      async () =>
        (await local.query<{ name: string }>('select name from schema_migrations')).rows.map((r) => r.name),
      async (name) => {
        await local.query('insert into schema_migrations (name) values ($1)', [name])
      },
    )
  } catch (error) {
    await local.close().catch(() => undefined)
    throw error
  }

  let chain = Promise.resolve()
  const serial = <T>(work: () => Promise<T>) => {
    const run = chain.then(work, work)
    chain = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  const base = wrapQueryable(async (text, params) => {
    const result = await local.query(text, params)
    return {
      rows: result.rows as Record<string, unknown>[],
      count: result.affectedRows ?? result.rows.length,
    }
  })

  const current = () => txStore.getStore() ?? base
  return {
    query: (text, params) => current().query(text, params),
    run: (text, params) => current().run(text, params),
    tx: (work) =>
      serial(() =>
        local.transaction(async (tx) => {
          const q = wrapQueryable(async (text, params) => {
            const result = await tx.query(text, params)
            return {
              rows: result.rows as Record<string, unknown>[],
              count: result.affectedRows ?? result.rows.length,
            }
          })
          return txStore.run(q, () => work(q))
        }),
      ),
    close: () => local.close(),
  }
}

async function openPostgres(url: string): Promise<Db> {
  const pool = new pg.Pool({ connectionString: url, max: 5 })
  const base = wrapQueryable(async (text, params) => {
    const result = await pool.query(text, params)
    return { rows: result.rows as Record<string, unknown>[], count: result.rowCount ?? 0 }
  })
  const current = () => txStore.getStore() ?? base
  return {
    query: (text, params) => current().query(text, params),
    run: (text, params) => current().run(text, params),
    tx: async (work) => {
      const client = await pool.connect()
      const q = wrapQueryable(async (text, params) => {
        const result = await client.query(text, params)
        return { rows: result.rows as Record<string, unknown>[], count: result.rowCount ?? 0 }
      })
      try {
        await client.query('BEGIN')
        const result = await txStore.run(q, () => work(q))
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      } finally {
        client.release()
      }
    },
    close: () => pool.end(),
  }
}
