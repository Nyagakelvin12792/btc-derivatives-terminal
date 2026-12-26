-- Apply to the terminal project only. Activation is deliberately separate.
create schema wall_private;
revoke all on schema wall_private from public, anon, authenticated;
create table wall_private.worker (
    id boolean primary key default true check (id),
    slot bigint not null default 0, ticket uuid, claimed boolean not null default false,
    state jsonb not null default '{}', started bigint, contiguous bigint
);
insert into wall_private.worker default values;
create table wall_private.samples (
    slot bigint primary key, frame jsonb not null, flow boolean not null, observation jsonb not null
);
create table wall_private.tests (
    touched bigint not null, strike numeric not null, event jsonb not null,
    primary key (touched, strike)
);
revoke all on all tables in schema wall_private from public, anon, authenticated;

-- Issue one short-lived, random capability per UTC minute. No key in the URL or repository.
create function wall_private.dispatch() returns void language plpgsql set search_path = '' as $$
declare
    t bigint;
    token uuid := gen_random_uuid();
begin
    perform pg_sleep(5); -- let the exchange finalize the last closed bar
    t := floor(extract(epoch from clock_timestamp())/60)::bigint * 60000;
    update wall_private.worker set ticket=token, slot=t, claimed=false where slot<t;
    if not found then return; end if;
    perform net.http_post(
        url := 'https://btc-terminal-codex.vercel.app/api/cron/wall-validation',
        headers := jsonb_build_object('Authorization','Bearer '||token),
        body := '{}'::jsonb, timeout_milliseconds := 40000
    );
end $$;
revoke all on function wall_private.dispatch() from public, anon, authenticated;

create function public.wall_claim_v1(token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w wall_private.worker;
begin
    update wall_private.worker set claimed=true where ticket=token and not claimed
        and slot=floor(extract(epoch from clock_timestamp())/60)::bigint*60000
        returning * into w;
    if not found then return null; end if;
    return jsonb_build_object('slot',w.slot,'state',w.state,
        'history',coalesce((select jsonb_agg(frame order by slot) from wall_private.samples
            where slot>=w.contiguous and slot in (w.slot-300000,w.slot-360000,w.slot-900000,w.slot-960000)), '[]'),
        'events',coalesce((select jsonb_agg(
            case when (event->>'checked')::int >= 60 then event - 'predictions' - 'probabilities' - 'retests'
                 else event end order by touched,strike) from wall_private.tests
            where (w.state->>'trained')::bigint is distinct from (w.slot/86400000)
               or (event->>'checked')::int < 60), '[]'));
end $$;

create function public.wall_commit_v1(token uuid, payload jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare w wall_private.worker;
begin
    select * into w from wall_private.worker where ticket=token and claimed for update;
    if not found or w.slot<>floor(extract(epoch from clock_timestamp())/60)::bigint*60000
        or payload#>>'{state,scope}' is distinct from '0D'
        or payload#>>'{frame,scope}' is distinct from '0D'
        or (payload#>>'{state,last}')::bigint is distinct from w.slot then return false; end if;
    -- Treat both the chain and every carried forecast as untrusted at this boundary.
    if not coalesce((payload#>>'{observation,expiry}')::bigint - (payload#>>'{frame,at}')::bigint
            between 1 and 86400000, false) or exists (
        select 1 from jsonb_array_elements((payload->'events') || coalesce(payload#>'{state,queue}', '[]')) e
        where not coalesce(
            (e->>'expiry')::bigint - (e->>'chainAt')::bigint between 1 and 86400000
            and (e->>'captured')::bigint >= (e->>'chainAt')::bigint
            and (e->>'captured')::bigint < (e->>'forMinute')::bigint
            and (e->>'expiry')::bigint > (e->>'forMinute')::bigint + 60000
            and e#>>array['pair',e->>'side','level','contracts'] = e->>'expiry'
            and coalesce(e#>>'{pair,call,level,contracts}',e->>'expiry') = e->>'expiry'
            and coalesce(e#>>'{pair,put,level,contracts}',e->>'expiry') = e->>'expiry'
            and jsonb_typeof(e->'signals')='object',false)
    ) then return false; end if;
    insert into wall_private.samples values(w.slot, payload->'frame', (payload->>'flow')::boolean, payload->'observation');
    insert into wall_private.tests
        select (e->>'forMinute')::bigint,(e->>'strike')::numeric,e
        from jsonb_array_elements(payload->'events') e
        on conflict (touched,strike) do update set event=excluded.event;
    update wall_private.worker set state=payload->'state', ticket=null, started=coalesce(started,w.slot),
        contiguous=case when (state->>'last')::bigint=w.slot-60000
          and (payload#>>'{frame,at}')::bigint-(state->>'chainAt')::bigint between 30000 and 90000
          and (w.slot-28800000)/86400000=(w.slot-28860000)/86400000
          then contiguous else w.slot end;
    delete from wall_private.samples where slot<=w.slot-86400000;
    delete from wall_private.tests where (touched,strike) in
        (select touched,strike from wall_private.tests order by touched desc,strike desc offset 5000);
    return true;
end $$;

-- Only the read-only report of derived public market observations is visible.
create function public.wall_report_v1(before_ms bigint default null) returns jsonb
language sql stable security definer set search_path = '' as $$
    with boundary as (
        select floor(extract(epoch from now())/60)::bigint*60000 as current_slot
    ), coverage as (
        select count(*) as minutes, count(*) filter (where flow) as flows,
            count(*) filter (where slot<current_slot) as completed
        from wall_private.samples, boundary where slot>current_slot-86400000
    )
    select jsonb_build_object('scope',state->>'scope','last',(state->>'last')::bigint,'fit',state->'fit',
        'started',started,'minutes',minutes,'flows',flows,
        'missed',greatest(0,least(1439,(current_slot-started)/60000)-completed),
        'total',(select count(*) from wall_private.tests),
        'events',coalesce((select jsonb_agg(event order by touched,strike) from (
            select * from wall_private.tests where before_ms is null or touched < before_ms
            order by touched desc fetch first 200 rows with ties
        ) page),'[]'))
    from wall_private.worker, boundary, coverage;
$$;
revoke all on function public.wall_claim_v1(uuid), public.wall_commit_v1(uuid,jsonb), public.wall_report_v1(bigint) from public;
grant execute on function public.wall_claim_v1(uuid), public.wall_commit_v1(uuid,jsonb), public.wall_report_v1(bigint) to anon, authenticated;
