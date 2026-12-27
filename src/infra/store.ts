import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dishSchema, restaurantSchema } from '../contracts.ts'
import { openDb, type Db } from './db.ts'

export function dataset(file: string) {
  return JSON.parse(readFileSync(join('twiggy_genie_v1 dataset', file + '.json'), 'utf8'))
}

export async function openStore(path = ':memory:') {
  const db = await openDb(path === ':memory:')
  await db.tx(async (tx) => {
    for (const r of restaurantSchema.array().parse(dataset('restaurants')))
      await tx.run('INSERT INTO restaurants(id,city,data) VALUES($1,$2,$3) ON CONFLICT (id) DO NOTHING', [
        r.id,
        r.city,
        JSON.stringify(r),
      ])
    for (const d of dishSchema.array().parse(dataset('dishes')))
      await tx.run(
        'INSERT INTO dishes(id,restaurant,data) VALUES($1,$2,$3) ON CONFLICT (id) DO NOTHING',
        [d.id, d.restaurant_id, JSON.stringify(d)],
      )
  })
  return db
}

export type { Db }
