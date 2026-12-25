import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { dishSchema, restaurantSchema } from '../contracts.ts'

export function dataset(file: string) {
  return JSON.parse(readFileSync(join('twiggy_genie_v1 dataset', file + '.json'), 'utf8'))
}
export function atomic<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS restaurants(id TEXT PRIMARY KEY, city TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dishes(id TEXT PRIMARY KEY, restaurant TEXT REFERENCES restaurants(id), data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS by_restaurant ON dishes(restaurant);
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, email TEXT UNIQUE, password TEXT, profile TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cart(
      owner TEXT REFERENCES users(id), dish TEXT REFERENCES dishes(id), quantity INTEGER CHECK(quantity BETWEEN 1 AND 50),
      PRIMARY KEY(owner,dish)
    );
    CREATE TABLE IF NOT EXISTS cart_limits(
      owner TEXT PRIMARY KEY REFERENCES users(id), max_total INTEGER NOT NULL, exclusions TEXT NOT NULL, diets TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS previews(
      owner TEXT PRIMARY KEY REFERENCES users(id), digest TEXT UNIQUE, expires INTEGER, snapshot TEXT, stage INTEGER
    );
    CREATE TABLE IF NOT EXISTS orders(
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id), snapshot TEXT NOT NULL, placed INTEGER,
      cancelled INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS history ON orders(owner,placed DESC);
  `)
  atomic(db, () => {
    const insertR = db.prepare('INSERT OR IGNORE INTO restaurants VALUES(?,?,?)')
    const insertD = db.prepare('INSERT OR IGNORE INTO dishes VALUES(?,?,?)')
    for (const r of restaurantSchema.array().parse(dataset('restaurants')))
      insertR.run(r.id, r.city, JSON.stringify(r))
    for (const d of dishSchema.array().parse(dataset('dishes')))
      insertD.run(d.id, d.restaurant_id, JSON.stringify(d))
  })
  return db
}
