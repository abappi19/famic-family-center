-- Realtime Authorization for the private topics. The center mints the JWT (claims: sub = user id,
-- did = device id, role = authenticated). Topics: d:<deviceId>, u:<userId>, f:<familyId>.
-- The center publishes with realtime.send() on its own connection, so no policy lets a client
-- insert on d:. Policies are denied by default.

-- Helpers take text and check the shape first, because a topic is client input.
-- They are plpgsql, so they can be created before the Drizzle tables exist.
create or replace function famic.shares_family(a text, b text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if a !~ '^[0-9a-f-]{36}$' or b !~ '^[0-9a-f-]{36}$' then return false; end if;
  return exists (
    select 1
    from public.family_members x
    join public.family_members y on y.family_id = x.family_id
    where x.user_id = a::uuid and y.user_id = b::uuid
      and x.status = 'active' and y.status = 'active'
  );
end $$;

create or replace function famic.is_active_member(uid text, fid text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if uid !~ '^[0-9a-f-]{36}$' or fid !~ '^[0-9a-f-]{36}$' then return false; end if;
  return exists (
    select 1 from public.family_members
    where user_id = uid::uuid and family_id = fid::uuid and status = 'active'
  );
end $$;

revoke all on function famic.shares_family(text, text), famic.is_active_member(text, text) from public;
grant usage on schema famic to authenticated;
grant execute on function famic.shares_family(text, text), famic.is_active_member(text, text) to authenticated;

drop policy if exists famic_device_read on realtime.messages;
create policy famic_device_read on realtime.messages for select to authenticated
using (
  realtime.topic() like 'd:%'
  and substr(realtime.topic(), 3) = (select auth.jwt() ->> 'did')
);

drop policy if exists famic_user_read on realtime.messages;
create policy famic_user_read on realtime.messages for select to authenticated
using (
  realtime.topic() like 'u:%'
  and substr(realtime.topic(), 3) = (select auth.jwt() ->> 'sub')
);

-- Typing and viewing hints: sent to a person who shares an active family with the sender.
drop policy if exists famic_user_send on realtime.messages;
create policy famic_user_send on realtime.messages for insert to authenticated
with check (
  realtime.topic() like 'u:%'
  and realtime.messages.extension = 'broadcast'
  and famic.shares_family((select auth.jwt() ->> 'sub'), substr(realtime.topic(), 3))
);

drop policy if exists famic_family_read on realtime.messages;
create policy famic_family_read on realtime.messages for select to authenticated
using (
  realtime.topic() like 'f:%'
  and famic.is_active_member((select auth.jwt() ->> 'sub'), substr(realtime.topic(), 3))
);

-- Presence only: members announce "active"; nothing else is sent on f:.
drop policy if exists famic_family_presence on realtime.messages;
create policy famic_family_presence on realtime.messages for insert to authenticated
with check (
  realtime.topic() like 'f:%'
  and realtime.messages.extension = 'presence'
  and famic.is_active_member((select auth.jwt() ->> 'sub'), substr(realtime.topic(), 3))
);

-- Presence on a person's own device or user topic.
drop policy if exists famic_own_presence on realtime.messages;
create policy famic_own_presence on realtime.messages for insert to authenticated
with check (
  realtime.messages.extension = 'presence'
  and (
    (realtime.topic() like 'd:%' and substr(realtime.topic(), 3) = (select auth.jwt() ->> 'did'))
    or (realtime.topic() like 'u:%' and substr(realtime.topic(), 3) = (select auth.jwt() ->> 'sub'))
  )
);
