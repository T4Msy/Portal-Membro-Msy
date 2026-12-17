const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const db=new PGlite();
const src=(p)=>fs.readFileSync(p,'utf8');
const root=process.env.NOM_ROOT||path.join(__dirname,'..');
const sql=process.env.FINAL_SQL||path.join(__dirname,'../supabase/migrations/20261217122210_the_end_final_vote.sql');
const keys='destaque revelacao ativo espirito evolucao coracao comprometido criativo momento bobo meme melhor_pessoa'.split(' ');
const [A,B,C,D,E]=[1,2,3,4,5].map(i=>`00000000-0000-4000-8000-00000000000${i}`);
const names=['Antigo fictício','Novo fictício','Tales Masayoshi','Inativo fictício','Nunca indicado'];
const reject=(cb,code)=>assert.rejects(cb,e=>e.code===code);
async function become(id,role='authenticated'){
 await db.exec('reset role');
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);
 await db.exec('set role '+role);
}
const op=async (f,v)=> (await (v===undefined ? db.query(`select public.the_end_final_${f}() res`) :
 db.query(`select public.the_end_final_${f}($1) res`,[v]))).rows[0].res;
(async()=>{
 await db.exec(`
 create role authenticated; create role anon; create schema auth;
 create function auth.uid() returns uuid language sql stable
 as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create schema storage;
 grant usage on schema auth, storage to public;
 create table public.profiles(id uuid primary key,name text,status text,tier text,join_date date);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text references storage.buckets(id),name text,primary key(bucket_id,name));
 alter table storage.objects enable row level security;
 `);
 for(const [i,id] of [A,B,C,D,E].entries()) {
   await db.query('insert into public.profiles values ($1,$2,$3,$4,$5)',[id,names[i],i===3?'inativo':'ativo',i===2?'diretoria':'membro',i===0?'2025-01-01':'2026-01-02']);
 }
 for(const m of ['20261207040207_the_end_nominations.sql','20261207041247_the_end_nominations_category_update.sql','20261207042250_the_end_nomination_eligibility.sql']){
   await db.exec(src(path.join(root,'supabase/migrations',m)));
 }
 const personKeys=keys.filter(k=>!['momento','meme','melhor_pessoa'].includes(k));
 const payload=Object.fromEntries(personKeys.map(k=>[k,[A,B,C,D]]));
 const p={...payload,meme:{title:'O  Vídeo',media_path:'dado-privado'},momento:{title:'A call'},melhor_pessoa:'tales'};
 await db.query('insert into public.the_end_nom_ballots (member_id,picks) values ($1,$2),($3,$4)',[A,p,B,{...p,meme:{title:'o vídeo'}}]);
 await db.exec('update public.the_end_nom_round set is_open=true');
 await db.exec(src(sql));
 await db.exec(src(path.join(root,'supabase/migrations/20261217125707_the_end_final_reviewed_slate.sql')));
 await reject(()=>op('launch'),'55000');
 await become(null,'anon');await reject(()=>op('snapshot'),'42501');
 await become(D);await reject(()=>op('snapshot'),'42501');
 await become(A);
 assert.deepEqual(await op('snapshot'),{admin:false,savedAt:null,state:'draft',slate:{},reviewed:false});
 await reject(()=>op('submit',{}),'55000');
 await reject(()=>op('tally'),'42501');
 await reject(()=>op('launch'),'42501');
 await reject(()=>op('review',{}),'42501');
 await reject(()=>db.query('select * from public.the_end_final_ballots'),'42501');
 await become(C);
 const draft=await op('snapshot');
 assert.equal(draft.state,'draft');
 assert.deepEqual(draft.slate.destaque.map(x=>x.id),[A,B]);
 assert.deepEqual(draft.slate.revelacao.map(x=>x.id),[B]);
 assert.equal(draft.slate.meme.length,1);
 assert.ok(!JSON.stringify(draft).includes('dado-privado'));
 assert.deepEqual(draft.slate.melhor_pessoa.map(x=>x.id).sort(),['t4','tales']);
 await db.exec('reset role');
 await db.exec('update public.the_end_nom_round set is_open=false');
 await reject(()=>op('launch'),'55000');
 const reviewed={...draft.slate,destaque:draft.slate.destaque.filter(x=>x.id===A)};
 await reject(()=>op('review',{...reviewed,destaque:[{id:E,label:'Nunca indicado'}]}),'22023');
 await reject(()=>op('review',{...reviewed,destaque:[...reviewed.destaque,...reviewed.destaque]}),'22023');
 await op('review',reviewed);
 await become(C);
 const frozen=await op('snapshot');
 assert.equal(frozen.reviewed,true);
 assert.deepEqual(frozen.slate.destaque,reviewed.destaque);
 await become(A);
 assert.deepEqual((await op('snapshot')).slate,{});
 await db.exec('reset role');
 await op('launch');await reject(()=>op('launch'),'55000');
 const final=Object.fromEntries(keys.map(k=>[k,draft.slate[k][0].id]));
 await become(A);
 assert.equal((await op('snapshot')).state,'open');
 await reject(()=>op('submit',{destaque:A}),'22023');
 await reject(()=>op('submit',{...final,destaque:[A,B]}),'22023');
 await reject(()=>op('submit',{...final,revelacao:A}),'22023');
 await reject(()=>op('submit',{...final,secret:'test'}),'22023');
 await reject(()=>op('submit',{...final,destaque:E}),'22023');
 assert.ok((await op('submit',final)).savedAt);
 await reject(()=>op('submit',final),'23505');
 await reject(()=>op('tally'),'42501');
 await become(C);
 assert.ok((await op('submit',final)).savedAt);
 const tally=await op('tally');
 assert.equal(tally.total,2);
 assert.equal(tally.counts.destaque[A],2);
 assert.equal(tally.counts.destaque[B],undefined);
 assert.ok(!JSON.stringify(tally).includes(C));
 await db.exec('reset role');
 await db.exec("update public.the_end_final_round set state='closed' where singleton");
 await become(B);await reject(()=>op('submit',final),'55000');
 assert.equal((await db.exec('reset role;select count(*) as n from public.the_end_nom_ballots')).at(-1).rows[0].n,2);
 console.log('Database acceptance passed: eligibility, draft privacy, no direct read, launch guard, complete ballots, one vote, private tally, closed round, nominations unchanged.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.close());
