CREATE TABLE IF NOT EXISTS llm_usage(
  scope TEXT NOT NULL,
  period BIGINT NOT NULL,
  expires BIGINT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY(scope, period)
);
