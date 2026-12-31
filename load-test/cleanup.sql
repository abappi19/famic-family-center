-- Removes everything seed.sql made; devices, sessions, envelopes and memberships cascade.
\set ON_ERROR_STOP 1
begin;
delete from families where name = 'Load test';
delete from users where username ~ '^lt[0-9]+$';
commit;
