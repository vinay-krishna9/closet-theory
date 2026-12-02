-- Prepared locally. Applying to any hosted database requires separate authorization.
begin;
create function public.outfit_identity(p_ids uuid[]) returns text language sql immutable strict set search_path='' as $$
  select array_to_json(array(select id::text from unnest(p_ids) id order by id::text collate "C"))::text;
$$;
create table public.outfits (
  owner_id text not null default public.account_owner() references public.account_profiles(owner_id),
  id text not null, item_ids uuid[] not null, revision integer not null default 0 check(revision>=0),
  primary key(owner_id,id), check(cardinality(item_ids) between 3 and 4),
  check(id=public.outfit_identity(item_ids))
);
create table public.outfit_items (
  owner_id text not null default public.account_owner(), outfit_id text not null, item_id uuid not null,
  primary key(owner_id,outfit_id,item_id),
  foreign key(owner_id,outfit_id) references public.outfits(owner_id,id),
  foreign key(owner_id,item_id) references public.wardrobe_items(owner_id,id)
);
create table public.outfit_preferences (
  owner_id text not null default public.account_owner(), outfit_id text not null,
  preference text not null check(preference in ('favorite','disliked')),
  primary key(owner_id,outfit_id), foreign key(owner_id,outfit_id) references public.outfits(owner_id,id)
);
create table public.outfit_preference_mutations (
  owner_id text not null default public.account_owner(), id uuid not null, outfit_id text not null,
  payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'), applied_revision integer not null check(applied_revision>0),
  primary key(owner_id,id), foreign key(owner_id,outfit_id) references public.outfits(owner_id,id)
);
alter table public.outfits enable row level security; alter table public.outfits force row level security;
alter table public.outfit_items enable row level security; alter table public.outfit_items force row level security;
alter table public.outfit_preferences enable row level security; alter table public.outfit_preferences force row level security;
alter table public.outfit_preference_mutations enable row level security; alter table public.outfit_preference_mutations force row level security;
revoke all on public.outfits,public.outfit_items,public.outfit_preferences,public.outfit_preference_mutations from public,anon,authenticated;
grant select,insert,update,delete on public.outfits,public.outfit_items,public.outfit_preferences,public.outfit_preference_mutations to authenticated;
create policy outfits_owner on public.outfits for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy outfit_items_owner on public.outfit_items for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy outfit_preferences_owner on public.outfit_preferences for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy outfit_preference_mutations_owner on public.outfit_preference_mutations for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);

create function public.list_outfit_preferences() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); result jsonb;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'itemIds',o.item_ids,'revision',o.revision,'preference',coalesce(p.preference,'neutral')) order by o.id),'[]'::jsonb) into result
    from public.outfits o left join public.outfit_preferences p on p.owner_id=o.owner_id and p.outfit_id=o.id where o.owner_id=account_id;
  return jsonb_build_object('ownerId',account_id,'preferences',result);
end $$;

create function public.save_outfit_preference(p_operation_id uuid,p_ids uuid[],p_preference text,p_revision integer) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); identity text; digest text; previous public.outfit_preference_mutations%rowtype; current_revision integer;
  n integer; groups text[]; current_preference text;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  if p_operation_id is null or p_ids is null or cardinality(p_ids) not between 3 and 4 or array_position(p_ids,null) is not null
    or (select count(distinct id) from unnest(p_ids) id)<>cardinality(p_ids)
    or p_preference is null or p_preference not in ('favorite','neutral','disliked') or p_revision is null or p_revision<0 then
    raise exception 'invalid_preference' using errcode='22023'; end if;
  identity:=public.outfit_identity(p_ids);
  digest:=encode(sha256(convert_to(jsonb_build_array(identity,p_preference,p_revision)::text,'UTF8')),'hex');
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  select * into previous from public.outfit_preference_mutations where owner_id=account_id and id=p_operation_id;
  if found then
    if previous.payload_hash<>digest then raise exception 'preference_payload_conflict' using errcode='P0001'; end if;
    -- Replay returns current state, never reapplying an old choice over a newer one.
  else
    select count(*),array_agg(case when type_id in ('tshirt','shirt','sweater') then 'top' when type_id in ('jeans','chinos','shorts') then 'bottom' when type_id='sneakers' then 'shoes' when type_id='jacket' then 'jacket' end)
      into n,groups from public.wardrobe_items where owner_id=account_id and id=any(p_ids) and removed_at is null;
    if n<>cardinality(p_ids) or not (groups @> array['top','bottom','shoes']) or (select count(distinct g) from unnest(groups) g)<>n then
      raise exception 'preference_items_unavailable' using errcode='P0002'; end if;
    select revision into current_revision from public.outfits where owner_id=account_id and id=identity;
    if coalesce(current_revision,0)<>p_revision then raise exception 'preference_changed' using errcode='P0001'; end if;
    insert into public.outfits(owner_id,id,item_ids) values(account_id,identity,array(select id from unnest(p_ids) id order by id)) on conflict do nothing;
    insert into public.outfit_items(owner_id,outfit_id,item_id) select account_id,identity,id from unnest(p_ids) id on conflict do nothing;
    if p_preference='neutral' then delete from public.outfit_preferences where owner_id=account_id and outfit_id=identity;
    else insert into public.outfit_preferences(owner_id,outfit_id,preference) values(account_id,identity,p_preference)
      on conflict(owner_id,outfit_id) do update set preference=excluded.preference; end if;
    update public.outfits set revision=revision+1 where owner_id=account_id and id=identity;
    insert into public.outfit_preference_mutations(owner_id,id,outfit_id,payload_hash,applied_revision) values(account_id,p_operation_id,identity,digest,p_revision+1);
  end if;
  select o.revision,coalesce(p.preference,'neutral') into current_revision,current_preference from public.outfits o
    left join public.outfit_preferences p on p.owner_id=o.owner_id and p.outfit_id=o.id where o.owner_id=account_id and o.id=identity;
  return jsonb_build_object('ownerId',account_id,'operationId',p_operation_id,'outfitId',identity,'preference',current_preference,'revision',current_revision);
end $$;
revoke all on function public.outfit_identity(uuid[]),public.list_outfit_preferences(),public.save_outfit_preference(uuid,uuid[],text,integer) from public,anon;
grant execute on function public.outfit_identity(uuid[]),public.list_outfit_preferences(),public.save_outfit_preference(uuid,uuid[],text,integer) to authenticated;
commit;
