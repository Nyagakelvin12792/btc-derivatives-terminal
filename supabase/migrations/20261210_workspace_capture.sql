begin;
create table public.chart_workspaces (
 owner uuid primary key references auth.users(id) on delete cascade,
 revision uuid not null, payload jsonb not null check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=2000000)
);
alter table public.chart_workspaces enable row level security;
revoke all on public.chart_workspaces from anon,authenticated;
grant select,insert,update on public.chart_workspaces to authenticated;
create policy own_workspace on public.chart_workspaces for all to authenticated
 using ((select auth.uid())=owner) with check ((select auth.uid())=owner);
create table public.btc_chain_history (
 slot timestamptz primary key, received_at timestamptz not null, spot numeric not null,
 contracts jsonb not null, walls jsonb not null, version integer not null default 1
);
alter table public.btc_chain_history enable row level security;
revoke all on public.btc_chain_history from anon,authenticated;
grant select,insert on public.btc_chain_history to service_role;
commit;
