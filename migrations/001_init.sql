CREATE TABLE IF NOT EXISTS restaurants(
  id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS dishes(
  id TEXT PRIMARY KEY,
  restaurant TEXT REFERENCES restaurants(id),
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS by_restaurant ON dishes(restaurant);
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  password TEXT,
  profile TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions(
  digest TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id),
  expires BIGINT NOT NULL
);
CREATE TABLE IF NOT EXISTS cart(
  owner TEXT REFERENCES users(id),
  dish TEXT REFERENCES dishes(id),
  quantity INTEGER CHECK(quantity BETWEEN 1 AND 50),
  PRIMARY KEY(owner, dish)
);
CREATE TABLE IF NOT EXISTS cart_limits(
  owner TEXT PRIMARY KEY REFERENCES users(id),
  max_total INTEGER NOT NULL,
  exclusions TEXT NOT NULL,
  diets TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS previews(
  owner TEXT PRIMARY KEY REFERENCES users(id),
  digest TEXT UNIQUE,
  expires BIGINT,
  snapshot TEXT,
  stage INTEGER
);
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES users(id),
  snapshot TEXT NOT NULL,
  placed BIGINT,
  cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS history ON orders(owner, placed DESC);
