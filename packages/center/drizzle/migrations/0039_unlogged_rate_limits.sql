-- Custom SQL migration file, put your code below! --
-- Rate-limit counters are rewritten on every request and harmless to lose, so they skip the WAL.
-- Drizzle can't declare an unlogged table, hence a custom migration.
ALTER TABLE "rate_limits" SET UNLOGGED;
