import pg from 'pg'
import { migrate, pgQueryable } from './infra/db.ts'
import { seed } from './infra/store.ts'

const url = process.env.DATABASE_URL?.trim()
if (!url) {
  console.log('migrate: no DATABASE_URL, nothing to do')
} else {
  // A session lock needs a direct connection, not a transaction pooler.
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED?.trim() || url })
  await client.connect()
  const db = pgQueryable(client)
  try {
    await client.query("SET lock_timeout = '60s'")
    await client.query('SELECT pg_advisory_lock(7272741)')
    await migrate(db, async (sql, name) => {
      await client.query('BEGIN')
      try {
        await client.query(sql)
        await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [name])
        await client.query('COMMIT')
        console.log(`migrate: applied ${name}`)
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    })
    await seed(db)
    console.log('migrate: catalog seeded')
  } finally {
    await client.end()
  }
}
