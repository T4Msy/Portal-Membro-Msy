/* Local Postgres/WASM acceptance, never connects to the Portal or a remote DB.
 * npm install --prefix /tmp/the-end-qa --no-save @electric-sql/pglite
 * NODE_PATH=/tmp/the-end-qa/node_modules node scripts/test-the-end-nominations.mjs
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { PGlite } = createRequire(import.meta.url)('@electric-sql/pglite');
const db = new PGlite();
const [A, B, C, D, E, F, G] = [1, 2, 3, 4, 5, 6, 7].map(n => `00000000-0000-4000-8000-00000000000${n}`);
const own = `${A}/00000000-0000-4000-8000-000000000010.png`;
const unused = `${A}/00000000-0000-4000-8000-000000000011.mp4`;
const otherFile = `${B}/00000000-0000-4000-8000-000000000012.png`;
const bucket = 'the-end-meme-2026';
const complete = (overrides = {}) => ({
  destaque:[A], revelacao:[B], ativo:[A], espirito:[A], comprometido:[A], criativo:[B], momento:{title:'A primeira entrega',context:'Um momento fictício'},
  bobo:[B], evolucao:[A], coracao:[B], meme:{title:'Meme fictício'}, ...overrides
});
const current = (overrides = {}) => complete({melhor_pessoa:'tales', ...overrides});
const rpc = async (name, ...params) =>
  (await db.query(`select public.the_end_nom_${name}(${params.map((_,i)=>'$'+(i+1)).join(',')}) result`, params)).rows[0].result;
async function become(id, role = 'authenticated') {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id || '']);
  await db.exec(`set role ${role}`);
}
const add = path => db.query('insert into storage.objects (bucket_id,name) values ($1,$2)', [bucket,path]);
const rm = path => db.query('delete from storage.objects where bucket_id=$1 and name=$2 returning name',[bucket,path]);
const visible = async () => (await db.query('select name from storage.objects where bucket_id=$1 order by name',[bucket])).rows.map(row=>row.name);
const rejected = (call, code) => assert.rejects(call, err => err.code === code, `expected SQLSTATE ${code}`);

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create schema storage;
    grant usage on schema auth, storage to public;
    create table public.profiles(id uuid primary key, name text, status text, tier text, join_date date);
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text references storage.buckets(id), name text, primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated, anon;
    -- Simulate a permissive legacy policy; new bucket must remain protected.
    create policy legacy_allow on storage.objects for all using (true) with check (true);
  `);
  for (const [id,name,status,tier,joinDate] of [
    [A,'Membro A','ativo','membro','2025-12-31'],[B,'Membro B','ativo','membro','2026-01-01'],
    [C,'Tales Masayoshi','ativo','diretoria','2026-12-31'],[D,'Inativa','inativo','membro','2026-04-01'],
    [E,'Ex-diretor','inativo','diretoria',null],[F,'Membro futuro','ativo','membro','2027-01-01']
  ]) {
    await db.query('insert into public.profiles values ($1,$2,$3,$4,$5)', [id,name,status,tier,joinDate]);
  }
  await db.exec(await readFile(new URL('../supabase/migrations/20261207040207_the_end_nominations.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/20261207041247_the_end_nominations_category_update.sql',import.meta.url),'utf8'));
  const storage = (await db.query('select * from storage.buckets where id=$1',[bucket])).rows[0];
  assert.equal(storage.public,false);
  assert.equal(Number(storage.file_size_limit),20*1024*1024);
  assert.equal(storage.allowed_mime_types.length,7);

  await become(undefined,'anon');
  await rejected(()=>rpc('bootstrap'),'42501');
  await rejected(()=>add(own),'42501');
  await become(A);
  const initial = await rpc('bootstrap');
  assert.equal(initial.open,false);
  assert.equal(initial.admin,false);
  assert.equal(initial.member.id,A);
  assert.equal(initial.roster.length,4);
  await rejected(()=>rpc('save',{ativo:[A]}),'55000');
  await rejected(()=>add(own),'42501');
  await rejected(()=>db.query('select * from public.the_end_nom_ballots'),'42501');
  await rejected(()=>rpc('admin'),'42501');
  await rejected(()=>rpc('set_open',true),'42501');
  await become(E);
  await rejected(()=>rpc('bootstrap'),'42501');
  await rejected(()=>rpc('admin'),'42501');
  await rejected(()=>rpc('set_open',true),'42501');

  await become(C);
  assert.equal((await rpc('bootstrap')).admin,true);
  assert.deepEqual(await rpc('set_open',true),{open:true});
  await become(A);
  await assert.rejects(()=>rpc('save',{destaque:[A],meme:{title:'Incompleta'}}),err=>err.code==='22023'&&/todas as 11/.test(err.message));
  await assert.rejects(()=>rpc('save',complete({coracao:[]})),err=>err.code==='22023'&&/todas as 11/.test(err.message));
  await rejected(()=>rpc('save',complete({meme:{title:' '}})),'22023');
  assert.deepEqual((await rpc('bootstrap')).picks,{});
  await rejected(()=>rpc('save',complete({momento:{title:' ',context:'Sem título'}})),'22023');
  await rejected(()=>rpc('save',complete({momento:[A]})),'22023');
  await rejected(()=>rpc('save',complete({dramatico:[A]})),'22023');
  await rejected(()=>rpc('save',complete({momento:{title:'Um momento',media_path:own}})),'22023');
  await rejected(()=>rpc('save',{bad:[A]}),'22023');
  await rejected(()=>rpc('save',{ativo:[D]}),'22023');
  await rejected(()=>rpc('save',{ativo:['not-a-uuid']}),'22023');
  await rejected(()=>rpc('save',{ativo:A}),'22023');
  await rejected(()=>rpc('save',{meme:{title:'Teste',media_path:own}}),'22023');
  await rejected(()=>add(otherFile),'42501');
  await add(own);
  await add(unused);
  assert.deepEqual(await visible(),[own,unused]);
  const saved = await rpc('save',complete({
    destaque:[A,B,A,C], revelacao:[A,B,C], ativo:[C],
    meme:{title:' Meme fictício ',credits:' A e B ',media_path:own}
  }));
  assert.deepEqual(saved.picks.destaque,[A,B,C]);
  assert.deepEqual(saved.picks.momento,{title:'A primeira entrega',context:'Um momento fictício'});
  assert.equal(Object.keys(saved.picks).length,11);
  assert.deepEqual(saved.picks.meme,{title:'Meme fictício',credits:'A e B',media_path:own});
  assert.ok(saved.savedAt);

  // Apply this corrective migration while a legacy ballot exists and voting is open.
  // Ambiguous identity aborts atomically; applying after resolving it must keep the data.
  await db.exec('reset role');
  const eligibilitySql = await readFile(new URL('../supabase/migrations/20261207042250_the_end_nomination_eligibility.sql',import.meta.url),'utf8');
  await db.query('insert into public.profiles values ($1,$2,$3,$4,$5)',[G,'Tales Masayoshi','ativo','diretoria','2026-11-01']);
  await rejected(()=>db.exec(eligibilitySql),'55000');
  await db.exec('rollback');
  await db.query('delete from public.profiles where id=$1',[G]);
  await db.exec(eligibilitySql);
  const raw = await db.query('select picks, saved_at from public.the_end_nom_ballots where member_id=$1',[A]);
  assert.deepEqual(raw.rows[0].picks,saved.picks);
  assert.equal(raw.rows[0].saved_at.toISOString(),new Date(saved.savedAt).toISOString());
  assert.equal((await db.query('select is_open,excluded_nominee_id from public.the_end_nom_round')).rows[0].is_open,true);
  assert.equal((await db.query('select excluded_nominee_id from public.the_end_nom_round')).rows[0].excluded_nominee_id,C);

  await become(A);
  const legacy = await rpc('bootstrap');
  assert.equal(legacy.open,true);
  assert.equal(legacy.needsReview,true);
  assert.equal(legacy.roster.some(m=>m.id===C),false);
  assert.deepEqual(legacy.roster.filter(m=>m.eligibleRevelacao).map(m=>m.id),[B]);
  assert.deepEqual(legacy.picks.destaque,[A,B]);
  assert.deepEqual(legacy.picks.revelacao,[B]);
  assert.equal(Object.hasOwn(legacy.picks,'ativo'),false);
  assert.equal(Object.hasOwn(legacy.picks,'melhor_pessoa'),false);
  assert.deepEqual(legacy.picks.meme,saved.picks.meme);
  assert.deepEqual(legacy.picks.momento,saved.picks.momento);
  await rejected(()=>rpc('save',current({revelacao:[A]})),'22023');
  await rejected(()=>rpc('save',current({revelacao:[F]})),'22023');
  for(const key of ['destaque','revelacao','ativo','espirito','bobo','evolucao','coracao','comprometido','criativo']){
    await rejected(()=>rpc('save',current({[key]:[C]})),'22023');
  }
  await assert.rejects(()=>rpc('save',complete()),err=>err.code==='22023'&&/bônus/.test(err.message));
  for(const invalid of [['tales'],'Tales','outra-pessoa',null]){
    await rejected(()=>rpc('save',current({melhor_pessoa:invalid})),'22023');
  }
  assert.equal((await rm(own)).rows.length,0);
  assert.equal((await db.query('update storage.objects set name=$1 where bucket_id=$2 and name=$3 returning name',[otherFile,bucket,own])).rows.length,0);
  await become(B);
  assert.deepEqual((await rpc('bootstrap')).picks,{});
  assert.equal((await rpc('bootstrap')).needsReview,false);
  assert.deepEqual(await visible(),[]);
  await rejected(()=>rpc('save',{meme:{title:'Teste',media_path:own}}),'22023');
  await become(C);
  assert.deepEqual(await visible(),[own]);
  const legacyAdmin = await rpc('admin');
  assert.equal(legacyAdmin.ballots[0].member.id,A);
  assert.equal(legacyAdmin.ballots[0].needsReview,true);
  assert.deepEqual(legacyAdmin.ballots[0].picks,legacy.picks);
  assert.equal(legacyAdmin.roster.some(m=>m.id===C),false);
  const excludedVoter = await rpc('bootstrap');
  assert.equal(excludedVoter.member.id,C);
  assert.equal(excludedVoter.admin,true);
  assert.equal(excludedVoter.needsReview,false);
  await become(undefined,'anon');
  assert.deepEqual(await visible(),[]);

  await become(A);
  const corrected = await rpc('save',current({ativo:[A],meme:{title:'Outro exemplo',media_path:unused}}));
  assert.equal(corrected.picks.melhor_pessoa,'tales');
  assert.equal(corrected.needsReview,false);
  assert.equal((await rpc('bootstrap')).needsReview,false);
  assert.equal((await rm(own)).rows.length,1);
  await become(C);
  const edited = await rpc('admin');
  assert.equal(edited.ballots.length,1);
  assert.deepEqual(edited.ballots[0].picks.ativo,[A]);
  assert.deepEqual(await visible(),[unused]);
  assert.equal((await rpc('save',current({melhor_pessoa:'t4'}))).picks.melhor_pessoa,'t4');
  const updated = await rpc('admin');
  assert.equal(updated.ballots.length,2);
  assert.equal(updated.ballots.find(b=>b.member.id===C).needsReview,false);
  assert.equal(updated.ballots.find(b=>b.member.id===A).needsReview,false);
  assert.deepEqual(await rpc('set_open',false),{open:false});
  await become(A);
  assert.equal((await rpc('bootstrap')).open,false);
  await rejected(()=>rpc('save',{ativo:[A]}),'55000');
  await rejected(()=>add(own),'42501');
  assert.deepEqual(await visible(),[unused]);
  await db.exec('reset role');
  await rejected(async()=>db.exec(await readFile(new URL('../supabase/migrations/20261207041247_the_end_nominations_category_update.sql',import.meta.url),'utf8')),'55000');
  await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int as total from public.the_end_nom_ballots')).rows[0].total, 2);
  console.log('OK: rodada aberta e votos anteriores preservados; elegibilidade de 2026, Tales excluído das categorias mas apto a votar/administrar, 11 obrigatórias + bônus único, revisão e anexos privados.');
} finally {
  await db.close();
}
