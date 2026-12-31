-- Extensions the center needs on Supabase. The app tables come from the Drizzle migrations.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create schema if not exists famic;
