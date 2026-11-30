-- Push delivery for automation events. Run after automations.sql.
begin;

do $$
begin
  if to_regclass('public.automation_events') is null then
    raise exception 'Execute automations.sql antes de push_notifications.sql.';
  end if;
end;
$$;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (length(device_id) between 1 and 128),
  platform text not null check (platform in ('web', 'android')),
  endpoint text,
  p256dh text,
  auth text,
  fcm_token text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, device_id),
  check (
    (platform = 'web' and endpoint is not null and p256dh is not null and auth is not null and fcm_token is null)
    or (platform = 'android' and fcm_token is not null and endpoint is null and p256dh is null and auth is null)
  )
);

create table if not exists public.push_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  show_identifier boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.automation_events(id) on delete cascade,
  subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (event_id, subscription_id)
);

create index if not exists push_deliveries_queue_idx
  on public.push_deliveries (status, updated_at, created_at);

alter table public.push_subscriptions enable row level security;
alter table public.push_preferences enable row level security;
alter table public.push_deliveries enable row level security;

drop policy if exists push_subscriptions_select_own on public.push_subscriptions;
create policy push_subscriptions_select_own on public.push_subscriptions
for select to authenticated using (user_id = auth.uid());

drop policy if exists push_subscriptions_insert_own on public.push_subscriptions;
create policy push_subscriptions_insert_own on public.push_subscriptions
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists push_subscriptions_update_own on public.push_subscriptions;
create policy push_subscriptions_update_own on public.push_subscriptions
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

drop policy if exists push_subscriptions_delete_own on public.push_subscriptions;
create policy push_subscriptions_delete_own on public.push_subscriptions
for delete to authenticated using (user_id = auth.uid());

drop policy if exists push_preferences_select_own on public.push_preferences;
create policy push_preferences_select_own on public.push_preferences
for select to authenticated using (user_id = auth.uid());

drop policy if exists push_preferences_insert_own on public.push_preferences;
create policy push_preferences_insert_own on public.push_preferences
for insert to authenticated with check (user_id = auth.uid());

drop policy if exists push_preferences_update_own on public.push_preferences;
create policy push_preferences_update_own on public.push_preferences
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

revoke all on public.push_subscriptions, public.push_preferences, public.push_deliveries
  from public, anon;
revoke all on public.push_deliveries from authenticated;
grant select, insert, update, delete on public.push_subscriptions, public.push_preferences
  to authenticated;
grant all on public.push_subscriptions, public.push_preferences, public.push_deliveries
  to service_role;

create or replace function public.claim_push_deliveries(batch_size integer default 100)
returns setof public.push_deliveries
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Somente o worker de notificações pode reivindicar entregas.';
  end if;

  update public.push_deliveries
  set status = 'pending',
      updated_at = now()
  where status = 'processing'
    and updated_at < now() - interval '10 minutes';

  return query
  with pending_deliveries as (
    select delivery.id
    from public.push_deliveries delivery
    where delivery.status in ('pending', 'failed')
      and delivery.attempts < 5
    order by delivery.created_at
    for update skip locked
    limit greatest(1, least(coalesce(batch_size, 100), 200))
  )
  update public.push_deliveries delivery
  set status = 'processing',
      attempts = delivery.attempts + 1,
      updated_at = now()
  from pending_deliveries
  where delivery.id = pending_deliveries.id
  returning delivery.*;
end;
$$;

revoke all on function public.claim_push_deliveries(integer) from public, anon, authenticated;
grant execute on function public.claim_push_deliveries(integer) to service_role;

commit;
