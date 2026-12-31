-- Daily cleanup. Envelopes, attachments and applied ops go through the center's own
-- /internal/retention (below), because the attachment files live in Storage. This function only
-- removes rows nothing else needs. Tables are checked first so it runs before or after Drizzle's.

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
end $$;

-- The function-side pass (attachment files need the Storage API). Quiet until the deploy has
-- stored the center URL and the cron secret in Vault as famic_center_url and famic_cron_secret.
create or replace function famic.ping_retention()
returns void language plpgsql security definer set search_path = '' as $$
declare
  url text;
  secret text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'famic_center_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'famic_cron_secret';
  if url is null or secret is null then return; end if;
  perform net.http_post(
    url := url || '/internal/retention',
    headers := jsonb_build_object('authorization', 'Bearer ' || secret, 'content-type', 'application/json'),
    body := '{}'::jsonb
  );
end $$;

revoke all on function famic.purge(), famic.ping_retention() from public;

select cron.schedule('famic-purge', '15 3 * * *', 'select famic.purge()');
select cron.schedule('famic-retention', '30 3 * * *', 'select famic.ping_retention()');
