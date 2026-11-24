-- Prepared locally for separate approval. Existing isolated test project only.
begin;
create table public.photo_operations (
  owner_id text not null default public.account_owner() references public.account_profiles(owner_id),
  id uuid not null, payload_hash text not null check(payload_hash ~ '^[0-9a-f]{64}$'),
  proposed_id uuid not null, item_id uuid, expected_revision integer check(expected_revision>0),
  garment jsonb, variant text not null check(variant in ('original','cutout','catalog')),
  separate boolean not null, source_hashes jsonb, assets jsonb,
  phase text not null default 'pending' check(phase in ('pending','committed','cleaning')),
  expires_at timestamptz not null default now()+interval '15 minutes', created_at timestamptz not null default now(),
  primary key(owner_id,id), foreign key(owner_id,item_id) references public.wardrobe_items(owner_id,id),
  check(phase<>'committed' or item_id is not null)
);
create table public.photo_media (
  owner_id text not null default public.account_owner(), id uuid not null, item_id uuid not null,
  variant text not null check(variant in ('original','cutout')), assets jsonb not null,
  created_at timestamptz not null default now(), primary key(owner_id,id),
  foreign key(owner_id,id) references public.photo_operations(owner_id,id),
  foreign key(owner_id,item_id) references public.wardrobe_items(owner_id,id)
);
create table public.photo_cleanup (
  owner_id text not null default public.account_owner() references public.account_profiles(owner_id), id uuid not null,
  reason text not null check(reason in ('abandoned','replaced','removed','staging')), deleting boolean not null default false,
  created_at timestamptz not null default now(), primary key(owner_id,id)
);
alter table public.wardrobe_items add column photo_id uuid;
alter table public.wardrobe_items add constraint wardrobe_photo_owner foreign key(owner_id,photo_id) references public.photo_media(owner_id,id);
alter table public.photo_operations enable row level security; alter table public.photo_operations force row level security;
alter table public.photo_media enable row level security; alter table public.photo_media force row level security;
alter table public.photo_cleanup enable row level security; alter table public.photo_cleanup force row level security;
revoke all on public.photo_operations, public.photo_media, public.photo_cleanup from public,anon,authenticated;
grant select,insert,update,delete on public.photo_operations, public.photo_media, public.photo_cleanup to authenticated;
create policy photo_operations_owner on public.photo_operations for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy photo_media_owner on public.photo_media for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);
create policy photo_cleanup_owner on public.photo_cleanup for all to authenticated using((select public.account_owner())=owner_id) with check((select public.account_owner())=owner_id);

create function public.photo_lifecycle() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if new.removed_at is not null then new.photo_id:=null; end if;
  if new.photo_id is not null and not exists(select 1 from public.photo_media m where m.owner_id=new.owner_id and m.id=new.photo_id and m.item_id=new.id) then
    raise exception 'photo_item_mismatch' using errcode='23503'; end if;
  if old.photo_id is not null and old.photo_id is distinct from new.photo_id then
    insert into public.photo_cleanup(owner_id,id,reason) values(old.owner_id,old.photo_id,case when new.removed_at is null then 'replaced' else 'removed' end) on conflict(owner_id,id) do update set reason=excluded.reason,deleting=false;
  end if;
  return new;
end $$;
create trigger wardrobe_photo_lifecycle before update of photo_id,removed_at on public.wardrobe_items for each row execute function public.photo_lifecycle();
revoke all on function public.photo_lifecycle() from public,anon;
grant execute on function public.photo_lifecycle() to authenticated;

create function public.prepare_photo_save(p_operation_id uuid,p_hash text,p_item jsonb,p_revision integer,p_separate boolean,p_variant text,p_assets jsonb,p_timezone text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); canonical jsonb; prior public.photo_operations%rowtype; target public.wardrobe_items%rowtype; proposed uuid;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  if p_operation_id is null or p_hash is null or p_hash!~'^[0-9a-f]{64}$' or p_variant is null or p_variant not in ('original','cutout','catalog')
    or p_separate is null or p_revision<1 or not public.account_timezone_valid(p_timezone) or p_timezone is null then raise exception 'invalid_photo' using errcode='22023'; end if;
  canonical:=public.valid_import_item(p_item);
  begin proposed:=(canonical->>'id')::uuid; exception when invalid_text_representation then raise exception 'invalid_photo' using errcode='22023'; end;
  if proposed is null or (p_variant<>'catalog' and (jsonb_typeof(p_assets) is distinct from 'object'
    or p_assets->>'original' is null or p_assets->>'selected' is null
    or p_assets->>'original'!~'^[0-9a-f]{64}$' or p_assets->>'selected'!~'^[0-9a-f]{64}$'
    or (p_variant='original' and p_assets->>'original'<>p_assets->>'selected'))) then raise exception 'invalid_photo' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  select * into prior from public.photo_operations where owner_id=account_id and id=p_operation_id for update;
  if found then
    if prior.payload_hash<>p_hash then raise exception 'photo_payload_conflict' using errcode='P0001'; end if;
    if prior.phase='cleaning' then raise exception 'photo_cleanup_pending' using errcode='P0001'; end if;
    if prior.phase='pending' then update public.photo_operations set expires_at=now()+interval '15 minutes' where owner_id=account_id and id=p_operation_id; end if;
    return jsonb_build_object('ownerId',account_id,'operationId',p_operation_id,'itemId',coalesce(prior.item_id,prior.proposed_id),'committed',prior.phase='committed');
  end if;
  if p_revision is not null then
    select * into target from public.wardrobe_items where owner_id=account_id and id=proposed and removed_at is null for update;
    if not found then raise exception 'photo_item_unavailable' using errcode='P0002'; end if;
    if target.revision<>p_revision then raise exception 'photo_changed' using errcode='P0001'; end if;
    if target.type_id<>canonical->>'typeId' or p_separate then raise exception 'invalid_photo' using errcode='22023'; end if;
  elsif exists(select 1 from public.wardrobe_items where owner_id=account_id and id=proposed) then
    raise exception 'photo_changed' using errcode='P0001';
  elsif not p_separate and exists(select 1 from public.wardrobe_items where owner_id=account_id and removed_at is null and type_id=canonical->>'typeId' and color=canonical->>'color') then
    raise exception 'photo_similarity' using errcode='P0001';
  end if;
  insert into public.account_profiles(owner_id,timezone) values(account_id,p_timezone) on conflict do nothing;
  insert into public.photo_operations(owner_id,id,payload_hash,proposed_id,expected_revision,garment,variant,separate,source_hashes)
    values(account_id,p_operation_id,p_hash,proposed,p_revision,canonical,p_variant,p_separate,p_assets);
  return jsonb_build_object('ownerId',account_id,'operationId',p_operation_id,'itemId',proposed,'committed',false);
end $$;

create function public.set_photo_assets(p_id uuid,p_assets jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); prior public.photo_operations%rowtype;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  select * into prior from public.photo_operations where owner_id=account_id and id=p_id for update;
  if not found or prior.phase<>'pending' or prior.expires_at<now() then raise exception 'photo_cleanup_pending' using errcode='P0001'; end if;
  if jsonb_typeof(p_assets) is distinct from 'object' or p_assets->>'original' is null or p_assets->>'selected' is null or p_assets->>'thumbnail' is null
    or p_assets->>'original'!~'^[0-9a-f]{64}$' or p_assets->>'selected'!~'^[0-9a-f]{64}$' or p_assets->>'thumbnail'!~'^[0-9a-f]{64}$' then raise exception 'invalid_photo' using errcode='22023'; end if;
  if prior.assets is not null and prior.assets<>p_assets then raise exception 'photo_payload_conflict' using errcode='P0001'; end if;
  update public.photo_operations set assets=p_assets where owner_id=account_id and id=p_id;
end $$;

create function public.commit_photo_save(p_operation_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); op public.photo_operations%rowtype; target public.wardrobe_items%rowtype; tags jsonb; item_seasons text[];
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  select * into op from public.photo_operations where owner_id=account_id and id=p_operation_id for update;
  if not found then raise exception 'photo_item_unavailable' using errcode='P0002'; end if;
  if op.phase='committed' then return jsonb_build_object('ownerId',account_id,'operationId',op.id,'itemId',op.item_id,'committed',true); end if;
  if op.phase<>'pending' or op.expires_at<now() then raise exception 'photo_cleanup_pending' using errcode='P0001'; end if;
  tags:=op.garment; select array_agg(value) into item_seasons from jsonb_array_elements_text(tags->'seasons');
  if op.variant<>'catalog' and (op.assets is null or (select count(*) from storage.objects where bucket_id='wardrobe-photos' and name in (account_id||'/'||op.id||'/original.png',account_id||'/'||op.id||'/selected.png',account_id||'/'||op.id||'/thumbnail.png'))<>3) then
    raise exception 'photo_assets_incomplete' using errcode='P0001'; end if;
  if op.expected_revision is null then
    if exists(select 1 from public.wardrobe_items where owner_id=account_id and id=op.proposed_id) then raise exception 'photo_changed' using errcode='P0001'; end if;
    if not op.separate and exists(select 1 from public.wardrobe_items where owner_id=account_id and removed_at is null and type_id=tags->>'typeId' and color=tags->>'color') then raise exception 'photo_similarity' using errcode='P0001'; end if;
    insert into public.wardrobe_items(id,owner_id,name,type_id,color,formality,seasons,pattern,neckline,sleeves)
      values(op.proposed_id,account_id,tags->>'name',tags->>'typeId',tags->>'color',tags->>'formality',item_seasons,tags->>'pattern',tags->>'neckline',tags->>'sleeves');
  else
    select * into target from public.wardrobe_items where owner_id=account_id and id=op.proposed_id and removed_at is null for update;
    if not found then raise exception 'photo_item_unavailable' using errcode='P0002'; end if;
    if target.revision<>op.expected_revision then raise exception 'photo_changed' using errcode='P0001'; end if;
  end if;
  if op.variant<>'catalog' then insert into public.photo_media(owner_id,id,item_id,variant,assets) values(account_id,op.id,op.proposed_id,op.variant,op.assets); end if;
  update public.wardrobe_items set name=tags->>'name',color=tags->>'color',formality=tags->>'formality',seasons=item_seasons,
    pattern=tags->>'pattern',neckline=tags->>'neckline',sleeves=tags->>'sleeves',photo_id=case when op.variant='catalog' then null else op.id end,
    revision=revision+case when op.expected_revision is null then 0 else 1 end where owner_id=account_id and id=op.proposed_id;
  update public.photo_operations set phase='committed',item_id=op.proposed_id,garment=null,assets=null,source_hashes=null where owner_id=account_id and id=op.id;
  if op.variant<>'catalog' then insert into public.photo_cleanup(owner_id,id,reason) values(account_id,op.id,'staging') on conflict do nothing; end if;
  return jsonb_build_object('ownerId',account_id,'operationId',op.id,'itemId',op.proposed_id,'committed',true);
end $$;

create function public.claim_photo_cleanup() returns jsonb language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); result jsonb;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  insert into public.photo_cleanup(owner_id,id,reason) select account_id,id,'abandoned' from public.photo_operations where owner_id=account_id and phase='pending' and expires_at<now() on conflict do nothing;
  update public.photo_operations set phase='cleaning' where owner_id=account_id and phase='pending' and id in (select id from public.photo_cleanup where owner_id=account_id);
  update public.photo_cleanup set deleting=true where owner_id=account_id and id in (select id from public.photo_cleanup where owner_id=account_id order by created_at,id limit 20)
    and (reason='staging' or not exists(select 1 from public.wardrobe_items where owner_id=account_id and photo_id=photo_cleanup.id and removed_at is null));
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'staging',reason='staging') order by created_at,id),'[]'::jsonb) into result from public.photo_cleanup where owner_id=account_id and deleting=true;
  return result;
end $$;
create function public.finish_photo_cleanup(p_id uuid) returns void language plpgsql security invoker set search_path='' as $$
declare account_id text:=public.account_owner();
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(account_id,12));
  if exists(select 1 from public.photo_cleanup where owner_id=account_id and id=p_id and reason='staging' and deleting) then
    if exists(select 1 from storage.objects where bucket_id='wardrobe-photos' and name in (account_id||'/'||p_id||'/source-upload.png',account_id||'/'||p_id||'/selected-upload.png')) then raise exception 'photo_assets_remain' using errcode='P0001'; end if;
    delete from public.photo_cleanup where owner_id=account_id and id=p_id; return;
  end if;
  if exists(select 1 from public.wardrobe_items where owner_id=account_id and photo_id=p_id and removed_at is null)
    or not exists(select 1 from public.photo_cleanup where owner_id=account_id and id=p_id and deleting) then raise exception 'photo_cleanup_pending' using errcode='P0001'; end if;
  if exists(select 1 from storage.objects where bucket_id='wardrobe-photos' and name in (account_id||'/'||p_id||'/original.png',account_id||'/'||p_id||'/selected.png',account_id||'/'||p_id||'/thumbnail.png',account_id||'/'||p_id||'/source-upload.png',account_id||'/'||p_id||'/selected-upload.png')) then raise exception 'photo_assets_remain' using errcode='P0001'; end if;
  delete from public.photo_media where owner_id=account_id and id=p_id;
  delete from public.photo_operations where owner_id=account_id and id=p_id and phase='cleaning' and item_id is null;
  delete from public.photo_cleanup where owner_id=account_id and id=p_id;
end $$;

create function public.photo_object_access(p_name text,p_mode text) returns boolean language sql stable security invoker set search_path='' as $$
select exists (
  select 1 from public.photo_operations op
  where op.owner_id=public.account_owner()
    and p_name in (op.owner_id||'/'||op.id||'/original.png',op.owner_id||'/'||op.id||'/selected.png',op.owner_id||'/'||op.id||'/thumbnail.png',op.owner_id||'/'||op.id||'/source-upload.png',op.owner_id||'/'||op.id||'/selected-upload.png')
    and (
      (p_mode in ('read','insert') and op.phase='pending' and op.expires_at>now())
      or (p_mode='read' and exists(select 1 from public.wardrobe_items w join public.photo_media m on m.owner_id=w.owner_id and m.id=w.photo_id where w.owner_id=op.owner_id and w.removed_at is null and m.id=op.id))
      or (p_mode in ('read','delete') and op.phase='committed' and p_name in (op.owner_id||'/'||op.id||'/source-upload.png',op.owner_id||'/'||op.id||'/selected-upload.png'))
      or (p_mode in ('read','delete') and exists(
        select 1 from public.photo_cleanup q where q.owner_id=op.owner_id and q.id=op.id and q.deleting
          and (q.reason<>'staging' or p_name in (op.owner_id||'/'||op.id||'/source-upload.png',op.owner_id||'/'||op.id||'/selected-upload.png'))
      ))
    )
);
$$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('wardrobe-photos','wardrobe-photos',false,10485760,array['image/png']);
create policy wardrobe_photo_read on storage.objects for select to authenticated using(bucket_id='wardrobe-photos' and public.photo_object_access(name,'read'));
create policy wardrobe_photo_insert on storage.objects for insert to authenticated with check(bucket_id='wardrobe-photos' and public.photo_object_access(name,'insert'));
create policy wardrobe_photo_delete on storage.objects for delete to authenticated using(bucket_id='wardrobe-photos' and public.photo_object_access(name,'delete'));
-- No UPDATE policy: active photos and a pending operation's existing assets are immutable.

create or replace function public.list_wardrobe_items() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare account_id text:=public.account_owner(); result jsonb;
begin
  if account_id is null then raise exception 'verified_identity_required' using errcode='42501'; end if;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',w.id,'typeId',type_id,'name',name,'color',color,'formality',formality,'seasons',seasons,'pattern',pattern,'neckline',neckline,'sleeves',sleeves,'revision',revision,
    'photo',case when w.photo_id is null then null else jsonb_build_object('id',w.photo_id,'variant',m.variant) end)) order by w.created_at,w.id),'[]'::jsonb) into result
    from public.wardrobe_items w left join public.photo_media m on m.owner_id=w.owner_id and m.id=w.photo_id where w.owner_id=account_id and removed_at is null;
  return jsonb_build_object('ownerId',account_id,'items',result,'photoCleanupPending',exists(select 1 from public.photo_cleanup where owner_id=account_id) or exists(select 1 from public.photo_operations where owner_id=account_id and phase='pending' and expires_at<now()));
end $$;
revoke all on function public.prepare_photo_save(uuid,text,jsonb,integer,boolean,text,jsonb,text),public.set_photo_assets(uuid,jsonb),public.commit_photo_save(uuid),public.claim_photo_cleanup(),public.finish_photo_cleanup(uuid),public.photo_object_access(text,text) from public,anon;
grant execute on function public.prepare_photo_save(uuid,text,jsonb,integer,boolean,text,jsonb,text),public.set_photo_assets(uuid,jsonb),public.commit_photo_save(uuid),public.claim_photo_cleanup(),public.finish_photo_cleanup(uuid),public.photo_object_access(text,text) to authenticated;
commit;
