insert into public.account_profiles(owner_id,timezone) values('user_pref_a','UTC'),('user_pref_b','UTC');
insert into public.wardrobe_items(owner_id,id,type_id,name,color,formality,seasons,pattern) values
('user_pref_a','10000000-0000-4000-8000-000000000001','tshirt','Top','white','Casual',array['Summer'],'Solid'),
('user_pref_a','10000000-0000-4000-8000-000000000002','jeans','Bottom','navy','Casual',array['Summer'],'Solid'),
('user_pref_a','10000000-0000-4000-8000-000000000003','sneakers','Shoes','white','Casual',array['Summer'],'Solid'),
('user_pref_a','10000000-0000-4000-8000-000000000004','shirt','Other top','white','Casual',array['Summer'],'Solid'),
('user_pref_b','20000000-0000-4000-8000-000000000001','tshirt','Foreign top','white','Casual',array['Summer'],'Solid');
create function public.reject_preference_fixture() returns trigger language plpgsql as $$ begin
  if new.id='ffffffff-ffff-4fff-8fff-ffffffffffff' then raise exception 'receipt fixture failure' using errcode='23514'; end if; return new; end $$;
create trigger reject_preference_fixture before insert on public.outfit_preference_mutations for each row execute function public.reject_preference_fixture();
set role authenticated;
select set_config('request.jwt.claims','{"sub":"user_pref_a","email_verified":true}',false);
do $$
declare ids uuid[]:=array['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003']::uuid[];
  op uuid:=gen_random_uuid(); result jsonb; replay jsonb; identity text;
begin
  identity:=public.outfit_identity(ids);
  if identity<>'["10000000-0000-4000-8000-000000000001","10000000-0000-4000-8000-000000000002","10000000-0000-4000-8000-000000000003"]' then raise exception 'identity differs from engine'; end if;
  result:=public.save_outfit_preference(op,ids,'favorite',0);
  if result->>'preference'<>'favorite' or result->>'revision'<>'1' or (select count(*) from public.outfit_items)<>3 then raise exception 'save failed'; end if;
  if public.save_outfit_preference(op,array[ids[3],ids[1],ids[2]],'favorite',0)<>result then raise exception 'reordered retry was not stable'; end if;
  begin perform public.save_outfit_preference(op,ids,'disliked',0); raise exception 'changed receipt accepted'; exception when sqlstate 'P0001' then if sqlerrm<>'preference_payload_conflict' then raise; end if; end;
  begin perform public.save_outfit_preference(gen_random_uuid(),ids,'disliked',0); raise exception 'stale version accepted'; exception when sqlstate 'P0001' then if sqlerrm<>'preference_changed' then raise; end if; end;
  perform public.save_outfit_preference(gen_random_uuid(),ids,'disliked',1);
  perform public.save_outfit_preference(gen_random_uuid(),ids,'neutral',2);
  replay:=public.save_outfit_preference(op,ids,'favorite',0);
  if replay->>'preference'<>'neutral' or replay->>'revision'<>'3' or exists(select 1 from public.outfit_preferences) then raise exception 'old retry overwrote newer choice'; end if;
  begin perform public.save_outfit_preference('ffffffff-ffff-4fff-8fff-ffffffffffff',ids,'favorite',3); raise exception 'failed receipt accepted'; exception when check_violation then null; end;
  if (select revision from public.outfits where id=identity)<>3 or exists(select 1 from public.outfit_preferences) then raise exception 'failed transaction left side effects'; end if;
  begin perform public.save_outfit_preference(gen_random_uuid(),array[ids[1],ids[2],ids[1]],'favorite',0); raise exception 'duplicate ids accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.save_outfit_preference(gen_random_uuid(),array[ids[1],ids[3],'10000000-0000-4000-8000-000000000004'::uuid],'favorite',0); raise exception 'invalid slots accepted'; exception when sqlstate 'P0002' then if sqlerrm<>'preference_items_unavailable' then raise; end if; end;
  begin perform public.save_outfit_preference(gen_random_uuid(),array['20000000-0000-4000-8000-000000000001'::uuid,ids[2],ids[3]],'favorite',0); raise exception 'foreign garment accepted'; exception when sqlstate 'P0002' then null; end;
  update public.wardrobe_items set name='Edited top',revision=revision+1 where id=ids[1];
  perform public.save_outfit_preference(gen_random_uuid(),ids,'favorite',3);
  update public.wardrobe_items set removed_at=now() where id=ids[1];
  begin perform public.save_outfit_preference(gen_random_uuid(),ids,'neutral',4); raise exception 'removed garment accepted'; exception when sqlstate 'P0002' then null; end;
  if (public.list_outfit_preferences()->'preferences'->0->>'preference')<>'favorite' then raise exception 'historical preference unexpectedly lost'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"user_pref_b","email_verified":true}',false);
do $$ declare n integer; begin
  if exists(select 1 from public.outfits) or exists(select 1 from public.outfit_items) or exists(select 1 from public.outfit_preferences) or exists(select 1 from public.outfit_preference_mutations) then raise exception 'cross-owner read'; end if;
  update public.outfit_preferences set preference='disliked' where owner_id='user_pref_a'; get diagnostics n=row_count;
  if n<>0 then raise exception 'cross-owner update'; end if;
  delete from public.outfits where owner_id='user_pref_a'; get diagnostics n=row_count;
  if n<>0 then raise exception 'cross-owner delete'; end if;
  begin insert into public.outfit_items(owner_id,outfit_id,item_id) select 'user_pref_a','forged','20000000-0000-4000-8000-000000000001'; raise exception 'forged owner accepted'; exception when insufficient_privilege then null; end;
  insert into public.outfits(owner_id,id,item_ids) values('user_pref_b',public.outfit_identity(array['20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003']::uuid[]),array['20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003']::uuid[]);
  begin insert into public.outfit_items select 'user_pref_b',id,'10000000-0000-4000-8000-000000000002'::uuid from public.outfits; raise exception 'cross-owner membership accepted'; exception when foreign_key_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"user_pref_a","email_verified":false}',false);
do $$ begin
  if exists(select 1 from public.outfits) then raise exception 'unverified read'; end if;
  begin perform public.list_outfit_preferences(); raise exception 'unverified RPC'; exception when insufficient_privilege then null; end;
end $$;
set role anon;
do $$ begin begin perform public.list_outfit_preferences(); raise exception 'anonymous RPC'; exception when insufficient_privilege then null; end; end $$;
reset role;
