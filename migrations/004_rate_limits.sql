CREATE TABLE IF NOT EXISTS rate_limits(
  scope TEXT NOT NULL,
  period BIGINT NOT NULL,
  expires BIGINT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY(scope, period)
);
