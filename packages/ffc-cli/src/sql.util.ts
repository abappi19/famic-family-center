const lit = (s: string) => `'${s.replaceAll("'", "''")}'`;

export const storageSql = (uploads: 'on' | 'off', cap: number) =>
  uploads === 'on'
    ? `insert into storage.buckets (id, name, public, file_size_limit) values ('famic-attachments', 'famic-attachments', false, ${(cap + 1) * 1024 * 1024}) on conflict (id) do update set file_size_limit = excluded.file_size_limit;`
    : `delete from storage.buckets b where b.id = 'famic-attachments' and not exists (select 1 from storage.objects where bucket_id = b.id);`;

// One statement per `db query`, so the Vault change is a single DO block.
export const vaultSql = (cronUrl: string, cronSecret: string) => `do $$ begin
  delete from vault.secrets where name in ('famic_center_url', 'famic_cron_secret');
  perform vault.create_secret(${lit(cronUrl)}, 'famic_center_url');
  perform vault.create_secret(${lit(cronSecret)}, 'famic_cron_secret');
end $$;`;

// The center connects as the table owner, which RLS doesn't apply to; this shuts the Data API out.
export const rlsSql = `do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;`;

export const cronCheck = `select jobname, schedule from cron.job where jobname like 'famic-%' order by jobname;`;
