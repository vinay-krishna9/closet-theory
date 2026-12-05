-- Prepared locally; separate approval is required before applying to any hosted database.
begin;
create function public.wear_local_date(p_time timestamptz,p_timezone text) returns date language sql stable strict set search_path='' as $$
  select (p_time at time zone p_timezone)::date;
$$;
create table public.wear_events (
  owner_id text not null default public.account_owner(), id uuid not null, outfit_id text not null,
  occurred_at timestamptz not null, timezone text not null check(public.account_timezone_valid(timezone)),
  local_date date not null, undone_at timestamptz,
  primary key(owner_id,id), foreign key(owner_id,outfit_id) references public.outfits(owner_id,id)
);
create table public.wear_event_items (
  owner_id text not null default public.account_owner(), event_id uuid not null, item_id uuid not null,
  garment jsonb not null check(jsonb_typeof(garment)='object'),
  primary key(owner_id,event_id,item_id), foreign key(owner_id,event_id) references public.wear_events(owner_id,id),
  foreign key(owner_id,item_id) references public.wardrobe_items(owner_id,id)
);
create table public.wear_mutations (
  owner_id text not null default public.account_owner(), id uuid not null, event_id uuid not null,
  action text not null check(action in ('log','undo')), payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'),
  primary key(owner_id,id), foreign key(owner_id,event_id) references public.wear_events(owner_id,id)
);
create index wear_events_valid on public.wear_events(owner_id,occurred_at desc) where undone_at is null;
create index wear_items_by_item on public.wear_event_items(owner_id,item_id);
alter table public.wear_events enable row level security; alter table public.wear_events force row level security;
alter table public.wear_event_items enable row level security; alter table public.wear_event_items force row level security;
alter table public.wear_mutations enable row level security; alter table public.wear_mutations force row level security;
revoke all on public.wear_events,public.wear_event_items,public.wear_mutations from public,anon,authenticated;
grant select,insert,update,delete on public.wear_events,public.wear_event_items,public.wear_mutations to authenticated;
create policy wear_events_owner on public.wear_events for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy wear_items_owner on public.wear_event_items for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy wear_mutations_owner on public.wear_mutations for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);

create function public.read_wear_state() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); item_counts jsonb; outfit_counts jsonb; item_history jsonb; outfit_history jsonb; event_count bigint;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  select count(*) into event_count from public.wear_events where owner_id=account_id and undone_at is null;
  select coalesce(jsonb_object_agg(item_id,n),'{}'::jsonb),coalesce(jsonb_object_agg(item_id,last_worn),'{}'::jsonb) into item_counts,item_history
    from (select i.item_id,count(*) n,extract(epoch from max(e.occurred_at))*1000 last_worn from public.wear_event_items i join public.wear_events e on e.owner_id=i.owner_id and e.id=i.event_id where e.owner_id=account_id and e.undone_at is null group by i.item_id) counts;
  select coalesce(jsonb_object_agg(outfit_id,n),'{}'::jsonb),coalesce(jsonb_object_agg(outfit_id,last_worn),'{}'::jsonb) into outfit_counts,outfit_history
    from (select outfit_id,count(*) n,extract(epoch from max(occurred_at))*1000 last_worn from public.wear_events where owner_id=account_id and undone_at is null group by outfit_id) counts;
  return jsonb_build_object('ownerId',account_id,'eventCount',event_count,'itemCounts',item_counts,'outfitCounts',outfit_counts,'history',jsonb_build_object('items',item_history,'outfits',outfit_history));
end $$;

create function public.mutate_wear(p_operation_id uuid,p_action text,p_ids uuid[],p_event_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); identity text; digest text; previous public.wear_mutations%rowtype;
  target public.wear_events%rowtype; requested_event uuid; zone text; stamp timestamptz; n integer; groups text[];
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  if p_operation_id is null or p_action is null or p_action not in ('log','undo') then raise exception 'invalid_wear' using errcode='22023'; end if;
  if p_action='log' then
    if p_event_id is not null or p_ids is null or cardinality(p_ids) not between 3 and 4 or array_position(p_ids,null) is not null or (select count(distinct id) from unnest(p_ids) id)<>cardinality(p_ids) then raise exception 'invalid_wear' using errcode='22023'; end if;
    identity:=public.outfit_identity(p_ids); requested_event:=p_operation_id;
  else
    if p_ids is not null or p_event_id is null then raise exception 'invalid_wear' using errcode='22023'; end if;
    requested_event:=p_event_id;
  end if;
  digest:=encode(sha256(convert_to(jsonb_build_array(p_action,identity,requested_event)::text,'UTF8')),'hex');
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  select * into previous from public.wear_mutations where owner_id=account_id and id=p_operation_id;
  if found then
    if previous.payload_hash<>digest then raise exception 'wear_payload_conflict' using errcode='P0001'; end if;
    -- Read current state on replay, including an Undo committed after this log.
  elsif p_action='log' then
    perform 1 from public.wardrobe_items where owner_id=account_id and id=any(p_ids) and removed_at is null for update;
    select count(*),array_agg(case when type_id in ('tshirt','shirt','sweater') then 'top' when type_id in ('jeans','chinos','shorts') then 'bottom' when type_id='sneakers' then 'shoes' when type_id='jacket' then 'jacket' end)
      into n,groups from public.wardrobe_items where owner_id=account_id and id=any(p_ids) and removed_at is null;
    if n<>cardinality(p_ids) or not(groups @> array['top','bottom','shoes']) or (select count(distinct g) from unnest(groups) g)<>n then raise exception 'wear_items_unavailable' using errcode='P0002'; end if;
    select timezone into zone from public.account_profiles where owner_id=account_id for share;
    if zone is null then raise exception 'wear_timezone_required' using errcode='P0002'; end if;
    stamp:=clock_timestamp();
    insert into public.outfits(owner_id,id,item_ids) values(account_id,identity,array(select id from unnest(p_ids) id order by id)) on conflict do nothing;
    insert into public.outfit_items(owner_id,outfit_id,item_id) select account_id,identity,id from unnest(p_ids) id on conflict do nothing;
    insert into public.wear_events(owner_id,id,outfit_id,occurred_at,timezone,local_date) values(account_id,requested_event,identity,stamp,zone,public.wear_local_date(stamp,zone));
    insert into public.wear_event_items(owner_id,event_id,item_id,garment)
      select account_id,requested_event,id,jsonb_strip_nulls(jsonb_build_object('id',id,'typeId',type_id,'name',name,'color',color,'formality',formality,'seasons',seasons,'pattern',pattern,'neckline',neckline,'sleeves',sleeves)) from public.wardrobe_items where owner_id=account_id and id=any(p_ids);
    insert into public.wear_mutations(owner_id,id,event_id,action,payload_hash) values(account_id,p_operation_id,requested_event,p_action,digest);
  else
    select * into target from public.wear_events where owner_id=account_id and id=requested_event for update;
    if not found then raise exception 'wear_event_unavailable' using errcode='P0002'; end if;
    update public.wear_events set undone_at=coalesce(undone_at,clock_timestamp()) where owner_id=account_id and id=requested_event;
    insert into public.wear_mutations(owner_id,id,event_id,action,payload_hash) values(account_id,p_operation_id,requested_event,p_action,digest);
  end if;
  select * into target from public.wear_events where owner_id=account_id and id=requested_event;
  if not found then raise exception 'wear_event_unavailable' using errcode='P0002'; end if;
  return jsonb_build_object('ownerId',account_id,'operationId',p_operation_id,'event',jsonb_build_object('id',target.id,'outfitId',target.outfit_id,'occurredAt',target.occurred_at,'timezone',target.timezone,'localDate',target.local_date,'undone',target.undone_at is not null));
end $$;
revoke all on function public.wear_local_date(timestamptz,text),public.read_wear_state(),public.mutate_wear(uuid,text,uuid[],uuid) from public,anon;
grant execute on function public.wear_local_date(timestamptz,text),public.read_wear_state(),public.mutate_wear(uuid,text,uuid[],uuid) to authenticated;
commit;
