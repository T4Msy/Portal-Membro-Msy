-- The End III: quem enxerga votos.
-- Votos (apuração da final, indicações nominais e anexos das indicações): só Tales e Naíra.
-- Comparecimento (quem já votou, sem as escolhas): Tales, Naíra e Hariany.
-- Só restringe acesso. Não altera cédulas, lista de finalistas nem o estado das rodadas.
begin;

create table if not exists public.the_end_access (
  member_id uuid primary key references public.profiles(id),
  level text not null check (level in ('votes','turnout'))
);
alter table public.the_end_access enable row level security;
revoke all on public.the_end_access from public, anon, authenticated;

insert into public.the_end_access(member_id, level) values
  ('bcba3663-c3f9-4e2f-a134-1e2b240f11f6','votes'),   -- Tales Masayoshi
  ('f8f1b0b8-18e2-49e1-840a-d5f48dbd417b','votes'),   -- Naíra Hiorara
  ('61e6e54e-8635-4be3-80d6-19da85c95735','turnout')  -- Hariany
on conflict (member_id) do update set level = excluded.level;

-- Nível de acesso da conta logada (null = nenhum). Uso interno das RPCs.
create or replace function public.the_end_access_level() returns text
language sql stable security definer set search_path = ''
as $$
  select a.level from public.the_end_access a
  join public.profiles p on p.id = a.member_id
  where a.member_id = auth.uid() and p.status = 'ativo'
$$;
revoke all on function public.the_end_access_level() from public, anon, authenticated;

-- Snapshot passa a dizer o que a conta pode consultar.
create or replace function public.the_end_final_snapshot() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor public.profiles%rowtype; r public.the_end_final_round%rowtype; own timestamptz; lvl text;
begin
  select * into actor from public.profiles where id=auth.uid() and status='ativo';
  if not found then raise exception 'Conta sem acesso à votação.' using errcode='42501'; end if;
  select * into strict r from public.the_end_final_round where singleton;
  select saved_at into own from public.the_end_final_ballots where member_id=actor.id;
  lvl := public.the_end_access_level();
  return jsonb_build_object('state',r.state,'admin',actor.tier='diretoria','savedAt',own,
    'name', actor.name,
    'canTally', coalesce(lvl = 'votes', false),
    'canTurnout', coalesce(lvl in ('votes','turnout'), false),
    'reviewed', r.slate <> '{}'::jsonb and (r.state <> 'draft' or actor.tier='diretoria'),
    'slate', case
       when r.state <> 'draft' then r.slate
       when actor.tier='diretoria' then coalesce(nullif(r.slate,'{}'::jsonb),public.the_end_final_build_slate())
       else '{}'::jsonb end);
end $$;

-- Apuração: só quem tem nível 'votes'.
create or replace function public.the_end_final_tally() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare r public.the_end_final_round%rowtype;
begin
  if public.the_end_access_level() is distinct from 'votes' then
    raise exception 'Apuração restrita.' using errcode='42501';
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

-- Comparecimento: quem já votou e quem falta. Nunca devolve escolhas.
create or replace function public.the_end_final_turnout() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if public.the_end_access_level() is null then
    raise exception 'Acompanhamento restrito.' using errcode='42501';
  end if;
  return jsonb_build_object(
    'total', (select count(*) from public.profiles where status='ativo'),
    'voted', (select count(*) from public.the_end_final_ballots b
              join public.profiles p on p.id=b.member_id where p.status='ativo'),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('name',p.name,'voted',b.member_id is not null,'savedAt',b.saved_at)
                       order by (b.member_id is not null), lower(p.name))
      from public.profiles p left join public.the_end_final_ballots b on b.member_id=p.id
      where p.status='ativo'), '[]'::jsonb));
end $$;
revoke all on function public.the_end_final_turnout() from public, anon, authenticated;
grant execute on function public.the_end_final_turnout() to authenticated;

-- Indicações nominais (quem indicou quem): só nível 'votes'.
create or replace function public.the_end_nom_admin() returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  this_round public.the_end_nom_round%rowtype;
begin
  if public.the_end_access_level() is distinct from 'votes' then
    raise exception 'Só o Tales e a Naíra podem consultar as indicações nominais.' using errcode = '42501';
  end if;

  select r.* into strict this_round from public.the_end_nom_round r where r.singleton;
  return jsonb_build_object(
    'open', this_round.is_open,
    'roster', public.the_end_nom_eligible_roster(this_round.excluded_nominee_id),
    'ballots', coalesce((
      select jsonb_agg(jsonb_build_object(
        'member', jsonb_build_object('id', p.id, 'name', p.name),
        'picks', eligible.picks,
        'savedAt', b.saved_at,
        'needsReview', eligible.picks is distinct from b.picks or not (eligible.picks ? 'melhor_pessoa')
      ) order by b.saved_at desc)
      from public.the_end_nom_ballots b join public.profiles p on p.id = b.member_id
      cross join lateral (
        select public.the_end_nom_filter_picks(b.picks, this_round.excluded_nominee_id) as picks
      ) eligible
    ), '[]'::jsonb)
  );
end;
$function$;

-- O botão de gestão das indicações só aparece pra quem pode ver os votos.
create or replace function public.the_end_nom_bootstrap() returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
declare
  actor public.profiles%rowtype;
  ballot public.the_end_nom_ballots%rowtype;
  this_round public.the_end_nom_round%rowtype;
  valid_picks jsonb;
begin
  select p.* into actor from public.profiles p where p.id = auth.uid() and p.status = 'ativo';
  if not found then
    raise exception 'Somente membros ativos podem participar das indicações.' using errcode = '42501';
  end if;

  select r.* into strict this_round from public.the_end_nom_round r where r.singleton;
  select b.* into ballot from public.the_end_nom_ballots b where b.member_id = actor.id;
  valid_picks := public.the_end_nom_filter_picks(ballot.picks, this_round.excluded_nominee_id);
  return jsonb_build_object(
    'open', this_round.is_open,
    'admin', coalesce(public.the_end_access_level() = 'votes', false),
    'member', jsonb_build_object('id', actor.id, 'name', actor.name),
    'roster', public.the_end_nom_eligible_roster(this_round.excluded_nominee_id),
    'picks', valid_picks,
    'savedAt', ballot.saved_at,
    'needsReview', ballot.saved_at is not null and (
      valid_picks is distinct from ballot.picks or not (valid_picks ? 'melhor_pessoa')
    )
  );
end;
$function$;

-- Anexos de meme alheios: só nível 'votes'. Upload e remoção do próprio anexo seguem iguais.
create or replace function public.the_end_nom_media_allowed(p_name text, p_operation text) returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  can_see_votes boolean;
  is_own boolean;
begin
  perform 1 from public.profiles p where p.id = actor_id and p.status = 'ativo';
  if not found or p_name is null then
    return false;
  end if;
  can_see_votes := coalesce(public.the_end_access_level() = 'votes', false);
  is_own := p_name ~ ('^' || actor_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)$');
  case p_operation
    when 'select' then
      return is_own or (can_see_votes and exists (
        select 1 from public.the_end_nom_ballots b where b.picks #>> '{meme,media_path}' = p_name
      ));
    when 'insert' then
      if not is_own then return false; end if;
      perform 1 from public.the_end_nom_round r where r.singleton and r.is_open for share;
      return found;
    when 'delete' then
      if not is_own then return false; end if;
      perform pg_advisory_xact_lock(hashtextextended('the-end-meme-2026/' || p_name, 0));
      return not exists (
        select 1 from public.the_end_nom_ballots b where b.picks #>> '{meme,media_path}' = p_name
      );
    else
      return false;
  end case;
end;
$function$;

commit;
