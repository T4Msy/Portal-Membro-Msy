-- The End III (2026): independent final round. Installation NEVER opens voting.
begin;

create table public.the_end_final_round (
  singleton boolean primary key default true check (singleton),
  state text not null default 'draft' check (state in ('draft','open','closed')),
  slate jsonb not null default '{}'::jsonb
);
insert into public.the_end_final_round default values;
create table public.the_end_final_ballots (
  member_id uuid primary key references public.profiles(id),
  picks jsonb not null check (jsonb_typeof(picks) = 'object'),
  saved_at timestamptz not null default clock_timestamp()
);
alter table public.the_end_final_round enable row level security;
alter table public.the_end_final_ballots enable row level security;
revoke all on public.the_end_final_round, public.the_end_final_ballots from public, anon, authenticated;

create function public.the_end_final_keys() returns text[]
language sql immutable set search_path = ''
as $$ select array['destaque','revelacao','ativo','espirito','evolucao','coracao',
  'comprometido','criativo','momento','bobo','meme','melhor_pessoa']::text[] $$;

-- Only eligible candidates with a nomination. No voter identity, nomination
-- count, media URLs or personalized ranking leaves this helper.
create function public.the_end_final_build_slate() returns jsonb
language sql stable set search_path = ''
as $$
with picks as (
  select public.the_end_nom_filter_picks(b.picks, r.excluded_nominee_id) as j
  from public.the_end_nom_ballots b cross join public.the_end_nom_round r
  where r.singleton
), persons as (
  select distinct e.key as category, p.id::text as id, p.name as label
  from picks cross join lateral jsonb_each(j) e
  cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(e.value) = 'array' then e.value else '[]'::jsonb end
  ) n(id)
  join public.profiles p on p.id::text = n.id
  where e.key = any(public.the_end_final_keys())
), titles as (
  select e.key as category, btrim(regexp_replace(e.value ->> 'title', '[[:space:]]+', ' ', 'g')) as label
  from picks cross join lateral jsonb_each(j) e
  where e.key in ('momento','meme')
), stories as (
  select category, 'obra:' || lower(label) as id, min(label) as label
  from titles where label <> ''
  group by category, lower(label)
), choices as (
  select * from persons union all select * from stories
  union all values ('melhor_pessoa','tales','Tales'),('melhor_pessoa','t4','T4')
), grouped as (
  select category, jsonb_agg(jsonb_build_object('id',id,'label',label) order by lower(label),id) as options
  from choices group by category
)
select jsonb_object_agg(k, coalesce(options,'[]'::jsonb))
from unnest(public.the_end_final_keys()) as x(k) left join grouped on category=k
$$;

create function public.the_end_final_snapshot() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor public.profiles%rowtype; r public.the_end_final_round%rowtype; own timestamp with time zone;
begin
  select * into actor from public.profiles where id=auth.uid() and status='ativo';
  if not found then raise exception 'Conta sem acesso à votação.' using errcode='42501'; end if;
  select * into strict r from public.the_end_final_round where singleton;
  select saved_at into own from public.the_end_final_ballots where member_id=actor.id;
  return jsonb_build_object('state',r.state,'admin',actor.tier='diretoria','savedAt',own,
    'slate',case when r.state <> 'draft' then r.slate
      when actor.tier='diretoria' then public.the_end_final_build_slate()
      else '{}'::jsonb end);
end $$;

create function public.the_end_final_submit(p_picks jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare actor uuid; r public.the_end_final_round%rowtype; k text; entry jsonb; saved timestamptz;
begin
  select id into actor from public.profiles where id=auth.uid() and status='ativo';
  if not found then raise exception 'Conta sem acesso à votação.' using errcode='42501'; end if;
  select * into strict r from public.the_end_final_round where singleton for share;
  if r.state <> 'open' then raise exception 'A votação não está aberta.' using errcode='55000'; end if;
  if jsonb_typeof(p_picks) is distinct from 'object' then
    raise exception 'Cédula inválida.' using errcode='22023';
  end if;
  if not (p_picks ?& public.the_end_final_keys())
    or exists (select 1 from jsonb_object_keys(p_picks) as x(key) where not (key=any(public.the_end_final_keys()))) then
    raise exception 'Responda a todas as categorias exatamente uma vez.' using errcode='22023';
  end if;
  for k,entry in select * from jsonb_each(p_picks) loop
    if jsonb_typeof(entry) <> 'string' or not exists (
      select 1 from jsonb_array_elements(r.slate -> k) as x(o) where o -> 'id'=entry
    ) then raise exception 'Escolha um finalista válido por categoria.' using errcode='22023'; end if;
  end loop;
  insert into public.the_end_final_ballots(member_id,picks) values (actor,p_picks)
    on conflict (member_id) do nothing returning saved_at into saved;
  if saved is null then raise exception 'Já existe um voto desta conta.' using errcode='23505'; end if;
  return jsonb_build_object('savedAt',saved);
end $$;

create function public.the_end_final_tally() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r public.the_end_final_round%rowtype;
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and status='ativo' and tier='diretoria') then
    raise exception 'Apuração exclusiva da Diretoria.' using errcode='42501';
  end if;
  select * into strict r from public.the_end_final_round where singleton;
  return jsonb_build_object('total', (select count(*) from public.the_end_final_ballots),
    'counts', coalesce((
      select jsonb_object_agg(category, entries) from (
        select e.key as category,jsonb_object_agg(o->>'id', (
          select count(*) from public.the_end_final_ballots b where b.picks->>e.key=o->>'id'
        )) as entries
        from jsonb_each(r.slate) e cross join lateral jsonb_array_elements(e.value) as x(o)
        group by e.key
      ) results
    ),'{}'::jsonb));
end $$;

-- Operational step after approval. No API role can invoke this function.
-- Explicitly close nominations separately before freezing the slate.
create function public.the_end_final_launch() returns void
language plpgsql set search_path = ''
as $$
declare lineup jsonb;
begin
  perform 1 from public.the_end_nom_round where singleton and not is_open for update;
  if not found then raise exception 'Encerre as indicações antes de abrir a votação final.' using errcode='55000'; end if;
  perform 1 from public.the_end_final_round where singleton and state='draft' for update;
  if not found then raise exception 'Esta votação já saiu do rascunho.' using errcode='55000'; end if;
  lineup := public.the_end_final_build_slate();
  if exists (select 1 from jsonb_each(lineup) where jsonb_array_length(value)=0)
     or exists (select 1 from unnest(public.the_end_final_keys()) k where not (lineup ? k)) then
    raise exception 'Há categoria sem finalista. Revise antes de abrir.' using errcode='55000';
  end if;
  update public.the_end_final_round set state='open',slate=lineup where singleton;
end $$;

revoke all on function public.the_end_final_keys(), public.the_end_final_build_slate(),
 public.the_end_final_snapshot(), public.the_end_final_submit(jsonb), public.the_end_final_tally(),
 public.the_end_final_launch() from public, anon, authenticated;
grant execute on function public.the_end_final_snapshot(), public.the_end_final_submit(jsonb),
 public.the_end_final_tally() to authenticated;
commit;
