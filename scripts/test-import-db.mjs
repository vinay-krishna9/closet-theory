import { spawnSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const container = `closet-theory-import-${randomUUID()}`;
function docker(args, input) {
  const result = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    timeout: 30000,
  });
  if (result.status !== 0)
    throw new Error(
      result.stderr ||
        result.error?.message ||
        'Local PostgreSQL operation failed',
    );
  return result.stdout;
}
const sql = (input) =>
  docker(
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-v',
      'ON_ERROR_STOP=1',
      '-q',
    ],
    input,
  );
function parallelSql(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'docker',
      [
        'exec',
        '-i',
        container,
        'psql',
        '-U',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-q',
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let error = '';
    child.stderr.on('data', (bytes) => {
      error += bytes;
    });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(error)),
    );
    child.stdin.end(input);
  });
}
try {
  // Existing official image only; no network, published ports, volumes or hosted credentials.
  docker([
    'run',
    '--pull=never',
    '--rm',
    '--detach',
    '--network',
    'none',
    '--name',
    container,
    '-e',
    'POSTGRES_HOST_AUTH_METHOD=trust',
    'postgres:17-alpine',
  ]);
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      // The entrypoint briefly starts a temporary initialization server first.
      if (
        docker(['exec', container, 'cat', '/proc/1/comm']).trim() !== 'postgres'
      )
        throw new Error('PostgreSQL entrypoint is still initializing');
      docker(['exec', container, 'pg_isready', '-U', 'postgres']);
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!ready) throw new Error('Disposable PostgreSQL did not start');
  sql(`create role anon; create role authenticated; create schema auth;
create function auth.jwt() returns jsonb language sql stable as 'select current_setting(''request.jwt.claims'',true)::jsonb';
grant usage on schema auth,public to authenticated,anon; grant execute on function auth.jwt() to authenticated,anon;`);
  if (process.argv.includes('--photos'))
    sql(`create schema storage;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,unique(bucket_id,name));
alter table storage.objects enable row level security; alter table storage.objects force row level security;
grant usage on schema storage to authenticated,anon; grant select,insert,update,delete on storage.objects to authenticated;`);
  for (const file of [
    '202611230001_account_foundation.sql',
    '202611230002_visitor_import.sql',
    ...(process.argv.includes('--wardrobe')
      ? ['202611230003_synced_wardrobe.sql']
      : []),
    ...(process.argv.includes('--photos')
      ? ['202611240001_private_photos.sql']
      : []),
    ...(process.argv.includes('--preferences')
      ? ['202612020001_outfit_preferences.sql']
      : []),
    ...(process.argv.includes('--wears')
      ? ['202612030001_wear_events.sql']
      : []),
    ...(process.argv.includes('--statistics')
      ? ['202612060001_statistics.sql']
      : []),
  ])
    sql(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  sql(readFileSync('tests/integration/visitor-import.sql', 'utf8'));
  if (process.argv.includes('--statistics')) {
    sql(readFileSync('tests/integration/statistics.sql', 'utf8'));
    console.log(
      'Local statistics totals, snapshots, cursor paging, removal/date retention and owner denial passed.',
    );
  }
  if (process.argv.includes('--wardrobe'))
    sql(readFileSync('tests/integration/synced-wardrobe.sql', 'utf8'));
  if (process.argv.includes('--photos')) {
    sql(readFileSync('tests/integration/private-photos.sql', 'utf8'));
    console.log(
      'Local photo transaction, lifecycle, Storage-policy simulation and owner checks passed (not hosted Storage API evidence).',
    );
  }
  if (process.argv.includes('--preferences')) {
    sql(readFileSync('tests/integration/outfit-preferences.sql', 'utf8'));
    sql(`insert into public.account_profiles(owner_id,timezone) values('user_pref_concurrent','UTC');
insert into public.wardrobe_items(owner_id,id,type_id,name,color,formality,seasons,pattern) values
('user_pref_concurrent','30000000-0000-4000-8000-000000000001','tshirt','Top','white','Casual',array['Summer'],'Solid'),
('user_pref_concurrent','30000000-0000-4000-8000-000000000002','jeans','Bottom','navy','Casual',array['Summer'],'Solid'),
('user_pref_concurrent','30000000-0000-4000-8000-000000000003','sneakers','Shoes','white','Casual',array['Summer'],'Solid');`);
    const ids =
      "array['30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000003']::uuid[]";
    const op = randomUUID();
    const prefix = `set role authenticated; select set_config('request.jwt.claims','{"sub":"user_pref_concurrent","email_verified":true}',false);`;
    await Promise.all(
      Array.from({ length: 3 }, () =>
        parallelSql(
          `${prefix} select public.save_outfit_preference('${op}',${ids},'favorite',0);`,
        ),
      ),
    );
    await Promise.all(
      ['disliked', 'neutral'].map((preference) =>
        parallelSql(
          `${prefix} do $$ begin perform public.save_outfit_preference('${randomUUID()}',${ids},'${preference}',1); exception when sqlstate 'P0001' then if sqlerrm<>'preference_changed' then raise; end if; end $$;`,
        ),
      ),
    );
    sql(
      `do $$ begin if (select count(*) from public.outfit_preference_mutations where owner_id='user_pref_concurrent')<>2 or not exists(select 1 from public.outfits where owner_id='user_pref_concurrent' and revision=2) then raise exception 'concurrent preference writes were not serialized'; end if; end $$;`,
    );
    console.log(
      'Local outfit preference identity, revisions, replay, rollback, removal and owner checks passed.',
    );
  }
  if (process.argv.includes('--wears')) {
    sql(readFileSync('tests/integration/wear-events.sql', 'utf8'));
    const ids =
      "array['40000000-0000-4000-8000-000000000001','40000000-0000-4000-8000-000000000002','40000000-0000-4000-8000-000000000003']::uuid[]";
    sql(
      "update public.wardrobe_items set removed_at=null where owner_id='user_wear_a';",
    );
    const prefix = `set role authenticated; select set_config('request.jwt.claims','{"sub":"user_wear_a","email_verified":true}',false);`;
    const op = randomUUID();
    await Promise.all(
      Array.from({ length: 3 }, () =>
        parallelSql(
          `${prefix} select public.mutate_wear('${op}','log',${ids},null);`,
        ),
      ),
    );
    await Promise.all(
      Array.from({ length: 3 }, () =>
        parallelSql(
          `${prefix} select public.mutate_wear('${randomUUID()}','undo',null,'${op}');`,
        ),
      ),
    );
    sql(
      `do $$ begin if (select count(*) from public.wear_events where owner_id='user_wear_a' and id='${op}')<>1 or (select count(*) from public.wear_event_items where owner_id='user_wear_a' and event_id='${op}')<>3 or not exists(select 1 from public.wear_events where owner_id='user_wear_a' and id='${op}' and undone_at is not null) then raise exception 'concurrent wear retries repeated side effects'; end if; end $$;`,
    );
    console.log(
      'Local wear event/membership transactions, count/Undo consistency, timezone, historical snapshots, concurrent retries and owner checks passed.',
    );
  }
  const item = {
    id: 'concurrent-selection',
    typeId: 'sneakers',
    name: 'Concurrent shoes',
    color: 'white',
    formality: 'Casual',
    seasons: ['Summer'],
    pattern: 'Solid',
  };
  const batch = randomUUID();
  const request = (operationId) =>
    `set role authenticated; select set_config('request.jwt.claims','{"sub":"user_concurrent","email_verified":true}',false); select public.import_visitor_wardrobe('${operationId}','UTC','${JSON.stringify([item])}');`;
  await Promise.all([
    parallelSql(request(batch)),
    parallelSql(request(batch)),
    parallelSql(request(randomUUID())),
  ]);
  sql(
    `do $$ begin if (select count(*) from public.wardrobe_items where owner_id = 'user_concurrent') <> 1 then raise exception 'concurrent imports duplicated clothes'; end if; end $$;`,
  );
  if (process.argv.includes('--wardrobe')) {
    const clothing = { ...item, id: randomUUID() };
    for (const [action, revision, payload] of [
      ['add', null, clothing],
      ['update', 1, { ...clothing, name: 'Updated shoes' }],
      ['remove', 2, { id: clothing.id }],
    ]) {
      const operationId = randomUUID();
      const command = `set role authenticated; select set_config('request.jwt.claims','{"sub":"user_concurrent_crud","email_verified":true}',false); select public.mutate_wardrobe_item('${operationId}','${action}','${JSON.stringify(payload)}',${revision ?? 'null'},false,'UTC');`;
      await Promise.all([
        parallelSql(command),
        parallelSql(command),
        parallelSql(command),
      ]);
    }
    sql(`do $$ begin if (select count(*) from public.wardrobe_items where owner_id='user_concurrent_crud')<>1
      or not exists(select 1 from public.wardrobe_items where owner_id='user_concurrent_crud' and revision=3 and removed_at is not null)
      then raise exception 'concurrent mutations repeated side effects'; end if; end $$;`);
    console.log(
      'PostgreSQL wardrobe CRUD, active lists, revisions, receipt rollback, concurrent retries and owner checks passed.',
    );
  }
  console.log(
    'PostgreSQL import migration, matching, rollback, replay, concurrency and RLS checks passed.',
  );
} finally {
  docker(['stop', container]);
  console.log('Disposable local PostgreSQL container removed.');
}
