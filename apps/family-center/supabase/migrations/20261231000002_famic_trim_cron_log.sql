-- pg_cron logs every run in cron.job_run_details and never deletes it: the per-minute purge alone
-- adds 1,440 rows (about 280 KB) a day. Keep one day of runs, trimmed nightly.

-- cron.schedule with an existing job name updates that job, so a rerun is harmless.
select cron.schedule(
  'famic-trim-cron-log',
  '15 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '1 day'$$
);
