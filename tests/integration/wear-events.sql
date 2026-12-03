insert into public.account_profiles(owner_id,timezone) values('user_wear_a','America/New_York'),('user_wear_b','UTC');
insert into public.wardrobe_items(owner_id,id,type_id,name,color,formality,seasons,pattern) values
('user_wear_a','40000000-0000-4000-8000-000000000001','tshirt','Original tee','white','Casual',array['Summer'],'Solid'),
('user_wear_a','40000000-0000-4000-8000-000000000002','jeans','Bottom','navy','Casual',array['Summer'],'Solid'),
('user_wear_a','40000000-0000-4000-8000-000000000003','sneakers','Shoes','white','Casual',array['Summer'],'Solid'),
('user_wear_a','40000000-0000-4000-8000-000000000004','jacket','Jacket','black','Casual',array['Winter'],'Solid');
create function public.reject_wear_fixture() returns trigger language plpgsql as $$ begin if new.id='ffffffff-ffff-4fff-8fff-ffffffffffff' then raise exception 'wear receipt fixture failure' using errcode='23514'; end if; return new; end $$;
create trigger reject_wear_fixture before insert on public.wear_mutations for each row execute function public.reject_wear_fixture();
set role authenticated;
select set_config('request.jwt.claims','{"sub":"user_wear_a","email_verified":true}',false);
do $$
declare ids uuid[]:=array['40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000003']::uuid[];
  op uuid:=gen_random_uuid(); second uuid:=gen_random_uuid(); third uuid:=gen_random_uuid(); undo_id uuid:=gen_random_uuid(); result jsonb; original jsonb; state jsonb; stamp timestamptz:=clock_timestamp(); identity text;
begin
  if public.wear_local_date('2026-01-01 00:30:00+00','America/New_York')<>'2025-12-31'::date
    or public.wear_local_date('2026-01-01 12:30:00+00','Pacific/Auckland')<>'2026-01-02'::date
    or public.wear_local_date('2026-03-08 06:59:00+00','America/New_York')<>'2026-03-08'::date
    or public.wear_local_date('2026-03-08 07:01:00+00','America/New_York')<>'2026-03-08'::date
    or public.wear_local_date('2026-11-01 05:30:00+00','America/New_York')<>public.wear_local_date('2026-11-01 06:30:00+00','America/New_York') then raise exception 'midnight/year/DST date boundary failed'; end if;
  original:=public.mutate_wear(op,'log',ids,null); identity:=public.outfit_identity(ids);
  if (original->'event'->>'occurredAt')::timestamptz<stamp or original->'event'->>'timezone'<>'America/New_York'
    or (original->'event'->>'localDate')::date<>public.wear_local_date((original->'event'->>'occurredAt')::timestamptz,'America/New_York') then raise exception 'server timestamp/timezone failed'; end if;
  if public.mutate_wear(op,'log',array[ids[3],ids[1],ids[2]],null)<>original then raise exception 'log retry changed event'; end if;
  perform public.mutate_wear(second,'log',ids,null);
  state:=public.read_wear_state();
  if state->>'eventCount'<>'2' or state->'outfitCounts'->>identity<>'2' or state->'itemCounts'->>ids[1]::text<>'2' or (select count(*) from public.wear_event_items)<>6 then raise exception 'intentional repeat/count membership failed'; end if;
  begin perform public.mutate_wear(op,'undo',null,op); raise exception 'changed receipt accepted'; exception when sqlstate 'P0001' then if sqlerrm<>'wear_payload_conflict' then raise; end if; end;
  begin perform public.mutate_wear('ffffffff-ffff-4fff-8fff-ffffffffffff','log',ids||'40000000-0000-4000-8000-000000000004'::uuid,null); raise exception 'receipt failure accepted'; exception when check_violation then null; end;
  if exists(select 1 from public.wear_events where id='ffffffff-ffff-4fff-8fff-ffffffffffff') or exists(select 1 from public.outfits where id=public.outfit_identity(ids||'40000000-0000-4000-8000-000000000004'::uuid)) then raise exception 'failed event was partially saved'; end if;
  update public.account_profiles set timezone='Pacific/Auckland' where owner_id='user_wear_a';
  update public.wardrobe_items set name='Edited tee',color='black',revision=revision+1 where id=ids[1];
  perform public.mutate_wear(third,'log',ids||'40000000-0000-4000-8000-000000000004'::uuid,null);
  if (select garment->>'name' from public.wear_event_items where event_id=op and item_id=ids[1])<>'Original tee' then raise exception 'tag edit rewrote history'; end if;
  if public.mutate_wear(op,'log',ids,null)<>original then raise exception 'timezone edit rewrote prior receipt/date'; end if;
  if (select timezone from public.wear_events where id=third)<>'Pacific/Auckland' then raise exception 'new event ignored profile timezone'; end if;
  update public.wardrobe_items set removed_at=now() where id=ids[1];
  begin perform public.mutate_wear(gen_random_uuid(),'log',ids,null); raise exception 'removed item accepted'; exception when sqlstate 'P0002' then if sqlerrm<>'wear_items_unavailable' then raise; end if; end;
  perform public.mutate_wear(undo_id,'undo',null,op);
  perform public.mutate_wear(undo_id,'undo',null,op);
  perform public.mutate_wear(gen_random_uuid(),'undo',null,op);
  state:=public.read_wear_state();
  if state->>'eventCount'<>'2' or state->'outfitCounts'->>identity<>'1' or state->'itemCounts'->>ids[1]::text<>'2' then raise exception 'duplicate Undo changed totals more than once'; end if;
  result:=public.mutate_wear(op,'log',ids,null);
  if result->'event'->>'undone'<>'true' or (select count(*) from public.wear_events)<>3 then raise exception 'old log retry revived undone event'; end if;
  if (select garment ? 'photo' from public.wear_event_items where event_id=op and item_id=ids[1]) then raise exception 'private photo copied into history'; end if;
  begin perform public.mutate_wear(gen_random_uuid(),'log',array[ids[1],ids[1],ids[3]],null); raise exception 'duplicate membership accepted'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"user_wear_b","email_verified":true}',false);
do $$ declare target uuid; begin
  if exists(select 1 from public.wear_events) or exists(select 1 from public.wear_event_items) or exists(select 1 from public.wear_mutations) or public.read_wear_state()->>'eventCount'<>'0' then raise exception 'foreign wear read'; end if;
  begin perform public.mutate_wear(gen_random_uuid(),'log',array['40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000003']::uuid[],null); raise exception 'foreign log accepted'; exception when sqlstate 'P0002' then null; end;
  begin insert into public.wear_events(owner_id,id,outfit_id,occurred_at,timezone,local_date) values('user_wear_b',gen_random_uuid(),public.outfit_identity(array['40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000003']::uuid[]),now(),'UTC',current_date); raise exception 'foreign outfit membership accepted'; exception when foreign_key_violation then null; end;
  begin insert into public.wear_event_items(owner_id,event_id,item_id,garment) values('user_wear_a',gen_random_uuid(),'40000000-0000-4000-8000-000000000001','{}'); raise exception 'forged owner accepted'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare target uuid; begin
  select id into target from public.wear_events where owner_id='user_wear_a' limit 1;
  perform set_config('request.jwt.claims','{"sub":"user_wear_b","email_verified":true}',false);
  set local role authenticated;
  begin perform public.mutate_wear(gen_random_uuid(),'undo',null,target); raise exception 'foreign Undo accepted'; exception when sqlstate 'P0002' then null; end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"user_wear_a","email_verified":false}',false);
do $$ begin if exists(select 1 from public.wear_events) then raise exception 'unverified wear read'; end if; begin perform public.read_wear_state(); raise exception 'unverified RPC'; exception when insufficient_privilege then null; end; end $$;
set role anon;
do $$ begin begin perform public.read_wear_state(); raise exception 'anonymous RPC'; exception when insufficient_privilege then null; end; end $$;
reset role;
