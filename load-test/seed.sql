-- Load-test members: a family of :n users named lt<k>, one Android device and one session each.
-- Run with psql -v n=500 in the db container; prints `token deviceId` per member.
-- Remove them with cleanup.sql. Never run on a center people use.
\set ON_ERROR_STOP 1
begin;
insert into users (username, full_name, password_hash)
  select 'lt' || g, 'Load ' || g, 'x' from generate_series(1, :n) g;
insert into families (name, created_by) select 'Load test', id from users where username = 'lt1';
insert into family_members (family_id, user_id, role, status)
  select f.id, u.id, 'member', 'active' from users u, families f
  where u.username ~ '^lt[0-9]+$' and f.name = 'Load test';
insert into devices (user_id, name, platform, signing_key, identity_key, identity_key_signature,
  signed_prekey_id, signed_prekey, signed_prekey_signature)
  select id, 'load', 'android', 'x', 'x', 'x', 1, 'x', 'x' from users where username ~ '^lt[0-9]+$';
create temp table lt_tokens as
  select d.user_id, d.id as device_id, md5(random()::text) || md5(clock_timestamp()::text || random()::text) as token
  from devices d join users u on u.id = d.user_id where u.username ~ '^lt[0-9]+$';
insert into sessions (user_id, device_id, token_hash)
  select user_id, device_id, encode(sha256(convert_to(token, 'utf8')), 'hex') from lt_tokens;
commit;
\pset format unaligned
\pset tuples_only on
\pset fieldsep ' '
select token, device_id from lt_tokens;
