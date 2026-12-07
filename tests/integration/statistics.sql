insert into public.account_profiles(owner_id,timezone) values('user_stats_a','America/New_York'),('user_stats_b','UTC');
insert into public.wardrobe_items(owner_id,id,type_id,name,color,formality,seasons,pattern) values
('user_stats_a','50000000-0000-4000-8000-000000000001','tshirt','Original tee','white','Casual',array['Summer'],'Solid'),
('user_stats_a','50000000-0000-4000-8000-000000000002','jeans','Bottom','navy','Casual',array['Summer'],'Solid'),
('user_stats_a','50000000-0000-4000-8000-000000000003','sneakers','Shoes','white','Casual',array['Summer'],'Solid'),
('user_stats_a','50000000-0000-4000-8000-000000000004','jacket','Jacket','black','Casual',array['Winter'],'Solid'),
('user_stats_a','50000000-0000-4000-8000-000000000005','shirt','Never worn','navy','Casual',array['Summer'],'Solid');
set role authenticated;
select set_config('request.jwt.claims','{"sub":"user_stats_a","email_verified":true}',false);
do $$
declare ids uuid[]:=array['50000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000003']::uuid[];
  first_page jsonb; second_page jsonb; changed jsonb; original jsonb; op uuid; last_op uuid; jacket_op uuid:=gen_random_uuid(); snap text; cursor_id uuid;
begin
  first_page:=public.read_statistics();
  if first_page->'summary'->>'eventCount'<>'0' or jsonb_array_length(first_page->'items')<>5 or first_page->'events'<>'[]'::jsonb then raise exception 'empty account misrepresented'; end if;
  for i in 1..25 loop
    op:=gen_random_uuid(); perform public.mutate_wear(op,'log',ids,null); last_op:=op;
  end loop;
  perform public.mutate_wear(jacket_op,'log',ids||'50000000-0000-4000-8000-000000000004'::uuid,null);
  first_page:=public.read_statistics(); snap:=first_page->>'snapshot'; cursor_id:=(first_page->>'nextCursor')::uuid;
  if first_page->'summary'->>'eventCount'<>'26' or first_page->'summary'->>'itemWearCount'<>'79' or first_page->'summary'->'groups'->>'Outerwear'<>'1' or jsonb_array_length(first_page->'events')<>20 or cursor_id is null then raise exception 'summary/first page failed'; end if;
  second_page:=public.read_statistics(cursor_id,snap);
  if jsonb_array_length(second_page->'events')<>6 or second_page->>'nextCursor' is not null or second_page->>'snapshot'<>snap then raise exception 'second page failed'; end if;
  if exists(select 1 from jsonb_array_elements(first_page->'events') a join jsonb_array_elements(second_page->'events') b on a->>'id'=b->>'id') then raise exception 'duplicate history'; end if;
  original:=first_page->'events'->0;
  if original->>'timezone'<>'America/New_York' then raise exception 'saved timezone missing'; end if;
  begin perform public.read_statistics(gen_random_uuid(),snap); raise exception 'unknown cursor accepted'; exception when invalid_parameter_value then null; end;
  begin perform public.read_statistics(cursor_id,null); raise exception 'partial cursor accepted'; exception when invalid_parameter_value then null; end;
  update public.account_profiles set timezone='Pacific/Auckland' where owner_id='user_stats_a';
  update public.wardrobe_items set name='Edited tee',color='black',revision=revision+1 where id=ids[1];
  begin perform public.read_statistics(cursor_id,snap); raise exception 'stale edit page accepted'; exception when sqlstate 'P0001' then if sqlerrm<>'statistics_changed' then raise; end if; end;
  changed:=public.read_statistics();
  if changed->'events'->0<>original then raise exception 'edit/timezone rewrote history'; end if;
  if not exists(select 1 from jsonb_array_elements(changed->'items') item where item->>'name'='Edited tee' and item->>'count'='26') then raise exception 'current label/count not updated'; end if;
  update public.wardrobe_items set removed_at=now() where id=any(ids);
  changed:=public.read_statistics();
  if changed->'summary'->>'itemWearCount'<>'79' or jsonb_array_length(changed->'items')<>2 or not exists(select 1 from jsonb_array_elements(changed->'events'->0->'items') item where item->>'removed'='true') then raise exception 'removal lost totals/history or retained ranking'; end if;
  perform public.mutate_wear(gen_random_uuid(),'undo',null,jacket_op);
  changed:=public.read_statistics();
  if changed->'summary'->>'eventCount'<>'25' or changed->'summary'->>'itemWearCount'<>'75' or changed->'summary'->'groups'->>'Outerwear'<>'0' then raise exception 'Undo totals failed'; end if;
  begin perform public.read_statistics(cursor_id,snap); raise exception 'stale Undo page accepted'; exception when sqlstate 'P0001' then if sqlerrm<>'statistics_changed' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"user_stats_b","email_verified":true}',false);
do $$ begin
  if public.read_statistics()->'summary'->>'eventCount'<>'0' or public.read_statistics()->'items'<>'[]'::jsonb then raise exception 'foreign statistics read'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"user_stats_a","email_verified":false}',false);
do $$ begin begin perform public.read_statistics(); raise exception 'unverified statistics allowed'; exception when insufficient_privilege then null; end; end $$;
set role anon;
do $$ begin begin perform public.read_statistics(); raise exception 'anonymous statistics allowed'; exception when insufficient_privilege then null; end; end $$;
reset role;
