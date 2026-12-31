-- Also purge the device messages `realtime.send` stores (an app that missed one catches up from the
-- envelope queue, so five minutes is plenty), and run the purge every minute instead of daily.

create or replace function famic.purge()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if to_regclass('public.sessions') is not null then
    delete from public.sessions where device_id is null and created_at < now() - interval '10 minutes';
  end if;
  if to_regclass('public.family_invites') is not null then
    delete from public.family_invites where expires_at < now();
  end if;
  if to_regclass('public.link_requests') is not null then
    delete from public.link_requests where expires_at < now();
  end if;
  if to_regclass('public.rate_limits') is not null then
    delete from public.rate_limits where reset_at < now();
  end if;
  if to_regclass('public.last_seen') is not null then
    delete from public.last_seen where seen_at < now() - interval '30 days';
  end if;
  if to_regclass('realtime.messages') is not null then
    delete from realtime.messages where topic like 'd:%' and inserted_at < now() - interval '5 minutes';
  end if;
end $$;

revoke all on function famic.purge() from public;

-- cron.schedule with an existing job name updates that job, so a rerun is harmless.
select cron.schedule('famic-purge', '* * * * *', 'select famic.purge()');
