-- Additive read-only RPC. Apply to a hosted environment only after separate authorization.
begin;
create function public.read_statistics(p_cursor uuid default null,p_snapshot text default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); state jsonb; current_snapshot text; active_items jsonb; distribution jsonb; history jsonb;
  cursor_time timestamptz; more boolean; next_cursor uuid; total_items bigint;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  if (p_cursor is null)<>(p_snapshot is null) or (p_snapshot is not null and p_snapshot !~ '^[0-9a-f]{64}$') then raise exception 'invalid_statistics_cursor' using errcode='22023'; end if;
  state:=public.read_wear_state();
  -- All reads in this STABLE RPC use one statement snapshot. Include current
  -- labels/removals and event-time memberships as well as derived counts.
  select encode(sha256(convert_to(jsonb_build_array('statistics-v1',account_id,state,
    (select coalesce(jsonb_agg(to_jsonb(w) order by w.id),'[]') from public.wardrobe_items w where w.owner_id=account_id),
    (select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]') from public.wear_events e where e.owner_id=account_id),
    (select coalesce(jsonb_agg(to_jsonb(i) order by i.event_id,i.item_id),'[]') from public.wear_event_items i where i.owner_id=account_id))::text,'UTF8')),'hex') into current_snapshot;
  if p_snapshot is not null and p_snapshot<>current_snapshot then raise exception 'statistics_changed' using errcode='P0001'; end if;
  if p_cursor is not null then
    select occurred_at into cursor_time from public.wear_events where owner_id=account_id and id=p_cursor and undone_at is null;
    if not found then raise exception 'invalid_statistics_cursor' using errcode='22023'; end if;
  end if;
  select coalesce(jsonb_agg(item || jsonb_build_object('count',coalesce((state->'itemCounts'->>(item->>'id'))::bigint,0))),'[]') into active_items
    from jsonb_array_elements(public.list_wardrobe_items()->'items') item;
  select count(*), jsonb_build_object('Tops',count(*) filter(where garment->>'typeId' in ('tshirt','shirt','sweater')),
    'Bottoms',count(*) filter(where garment->>'typeId' in ('jeans','chinos','shorts')),
    'Shoes',count(*) filter(where garment->>'typeId'='sneakers'), 'Outerwear',count(*) filter(where garment->>'typeId'='jacket'))
    into total_items,distribution from public.wear_event_items i join public.wear_events e on e.owner_id=i.owner_id and e.id=i.event_id where e.owner_id=account_id and e.undone_at is null;
  with page as (select e.* from public.wear_events e where e.owner_id=account_id and e.undone_at is null
    and (p_cursor is null or (e.occurred_at,e.id)<(cursor_time,p_cursor)) order by e.occurred_at desc,e.id desc limit 21),
  shown as (select * from page order by occurred_at desc,id desc limit 20)
  select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'outfitId',s.outfit_id,'occurredAt',s.occurred_at,'timezone',s.timezone,'localDate',s.local_date,'undone',false,
    'items',(select jsonb_agg(jsonb_build_object('garment',i.garment,'removed',w.removed_at is not null) order by i.item_id)
      from public.wear_event_items i join public.wardrobe_items w on w.owner_id=i.owner_id and w.id=i.item_id where i.owner_id=account_id and i.event_id=s.id)) order by s.occurred_at desc,s.id desc),'[]'),
    (select count(*)>20 from page) into history,more from shown s;
  if more then next_cursor:=(history->-1->>'id')::uuid; end if;
  return jsonb_build_object('ownerId',account_id,'snapshot',current_snapshot,'summary',jsonb_build_object('eventCount',(state->>'eventCount')::bigint,'itemWearCount',total_items,'groups',distribution),
    'items',active_items,'events',history,'nextCursor',next_cursor);
end $$;
revoke all on function public.read_statistics(uuid,text) from public,anon;
grant execute on function public.read_statistics(uuid,text) to authenticated;
commit;
