-- Scripture Study: optional account sync.
-- One row per synced record (a highlight, a note, a bookmark, an outline, and later
-- reading-plan progress or anything else). Clients push changed records and pull
-- everything newer than the last change they saw, so each sync touches only what
-- changed, however large a person's notebook grows.

create sequence if not exists public.sync_seq;

create table if not exists public.sync_records (
  user_id    uuid    not null references auth.users (id) on delete cascade,
  -- what the record is: 'highlight', 'note', 'bookmark', 'outline', 'plan', ...
  kind       text    not null check (kind ~ '^[a-z][a-z0-9_-]{0,31}$'),
  id         text    not null check (char_length(id) between 1 and 128),
  data       jsonb,
  deleted    boolean not null default false,
  -- when the person made the change on their device (ms since 1970); the newer edit wins
  updated_at bigint  not null,
  -- server order of writes; clients pull rows with seq above the last one they saw
  seq        bigint  not null,
  primary key (user_id, kind, id),
  constraint sync_records_data_size check (data is null or pg_column_size(data) < 262144)
);

create index if not exists sync_records_user_seq on public.sync_records (user_id, seq);

alter table public.sync_records enable row level security;

-- People can read and delete only their own rows. Writes go through sync_push.
drop policy if exists "read own records" on public.sync_records;
create policy "read own records" on public.sync_records
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "delete own records" on public.sync_records;
create policy "delete own records" on public.sync_records
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.sync_records from anon;
revoke insert, update on public.sync_records from authenticated;
grant select, delete on public.sync_records to authenticated;

-- Save a batch of changes. A change is kept only if it is at least as new as what the
-- server already has; rows where the server's copy is newer are returned so the
-- device can take them instead.
create or replace function public.sync_push(records jsonb)
returns table (kind text, id text, data jsonb, deleted boolean, updated_at bigint, seq bigint)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  if jsonb_typeof(records) <> 'array' or jsonb_array_length(records) > 500 then
    raise exception 'Send between 0 and 500 records at a time' using errcode = '22023';
  end if;
  -- One push at a time per person, so seq order matches commit order for their rows.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  if (select count(*) from public.sync_records s where s.user_id = uid) > 200000 then
    raise exception 'Sync storage limit reached' using errcode = '54000';
  end if;

  return query
  with input as (
    select distinct on (r->>'kind', r->>'id')
      r->>'kind' as kind,
      r->>'id' as id,
      r->'data' as data,
      coalesce((r->>'deleted')::boolean, false) as deleted,
      (r->>'updated_at')::bigint as updated_at
    from jsonb_array_elements(records) r
    order by r->>'kind', r->>'id', (r->>'updated_at')::bigint desc
  ),
  written as (
    insert into public.sync_records as s (user_id, kind, id, data, deleted, updated_at, seq)
    select uid, i.kind, i.id, case when i.deleted then null else i.data end, i.deleted, i.updated_at, nextval('public.sync_seq')
    from input i
    on conflict on constraint sync_records_pkey do update
      set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, seq = excluded.seq
      where excluded.updated_at >= s.updated_at
    returning s.kind, s.id
  )
  select s.kind, s.id, s.data, s.deleted, s.updated_at, s.seq
  from input i
  join public.sync_records s on s.user_id = uid and s.kind = i.kind and s.id = i.id
  where not exists (select 1 from written w where w.kind = i.kind and w.id = i.id);
end;
$$;

revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

-- Delete the signed-in person's account and everything synced to it.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '28000';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
