import { runPurge } from '@famic/center/services/purge.service';
import { runRetention } from '@famic/center/services/retention.service';

const HOUR = 60 * 60 * 1000;

/**
 * What pg_cron does on Supabase, from timers in the process: the retention pass at boot and daily,
 * the purge hourly. Both report failures and never throw.
 */
export function startTimers() {
  void runRetention();
  void runPurge();
  setInterval(runRetention, 24 * HOUR);
  setInterval(runPurge, HOUR);
}
