begin;

create table if not exists public.training_snapshots (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision >= 1),
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and payload @> '{"schemaVersion": 2}'::jsonb
    and payload ? 'profiles'
    and jsonb_typeof(payload->'profiles') = 'array'
  ),
  updated_at timestamptz not null default now()
);

alter table public.training_snapshots enable row level security;
alter table public.training_snapshots force row level security;
revoke all on public.training_snapshots from public, anon, authenticated;
grant select, insert, update, delete on public.training_snapshots to authenticated;

drop policy if exists train_select_own on public.training_snapshots;
create policy train_select_own on public.training_snapshots for select to authenticated
  using ((select auth.uid()) = user_id);
drop policy if exists train_insert_own on public.training_snapshots;
create policy train_insert_own on public.training_snapshots for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists train_update_own on public.training_snapshots;
create policy train_update_own on public.training_snapshots for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists train_delete_own on public.training_snapshots;
create policy train_delete_own on public.training_snapshots for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.training_snapshot_revision()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.revision <> 1 then raise exception 'Initial revision must be 1'; end if;
  elsif new.user_id <> old.user_id or new.revision <> old.revision + 1 then
    raise exception 'Invalid revision or owner';
  end if;
  new.updated_at := pg_catalog.clock_timestamp();
  return new;
end;
$$;
drop trigger if exists training_snapshot_revision on public.training_snapshots;
create trigger training_snapshot_revision before insert or update on public.training_snapshots
  for each row execute function public.training_snapshot_revision();

commit;
