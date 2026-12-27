import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dishSchema, restaurantSchema } from '../contracts.ts'
import { openPglite, openPostgres, type Db, type Queryable } from './db.ts'

export function dataset(file: string) {
  return JSON.parse(readFileSync(join('twiggy_genie_v1 dataset', file + '.json'), 'utf8'))
}

export async function seed(db: Queryable) {
  const restaurants = restaurantSchema.array().parse(dataset('restaurants'))
  const dishes = dishSchema.array().parse(dataset('dishes'))
  await db.run(
    `INSERT INTO restaurants(id,city,data) SELECT * FROM unnest($1::text[],$2::text[],$3::text[])
    ON CONFLICT (id) DO NOTHING`,
    [
      restaurants.map((r) => r.id),
      restaurants.map((r) => r.city),
      restaurants.map((r) => JSON.stringify(r)),
    ],
  )
  await db.run(
    `INSERT INTO dishes(id,restaurant,data) SELECT * FROM unnest($1::text[],$2::text[],$3::text[])
    ON CONFLICT (id) DO NOTHING`,
    [dishes.map((d) => d.id), dishes.map((d) => d.restaurant_id), dishes.map((d) => JSON.stringify(d))],
  )
}

// Hosted Postgres is migrated and seeded by src/migrate.ts during the build, not on each cold start.
export async function openStore(path = ':memory:'): Promise<Db> {
  const url = process.env.DATABASE_URL?.trim()
  if (url) return openPostgres(url)
  if (process.env.CURSOR_APP_ID) throw new Error('DATABASE_URL is not set on the published host.')
  const db = await openPglite(path)
  await seed(db)
  return db
}
