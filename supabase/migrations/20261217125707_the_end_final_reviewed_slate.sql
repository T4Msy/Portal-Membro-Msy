-- Keep the approved shortlist separate from the changing nomination count.
-- This migration neither selects real nominees nor opens voting.
begin;

create or replace function public.the_end_final_snapshot() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare actor public.profiles%rowtype; r public.the_end_final_round%rowtype; own timestamptz;
begin
  select * into actor from public.profiles where id=auth.uid() and status='ativo';
  if not found then raise exception 'Conta sem acesso à votação.' using errcode='42501'; end if;
  select * into strict r from public.the_end_final_round where singleton;
  select saved_at into own from public.the_end_final_ballots where member_id=actor.id;
  return jsonb_build_object('state',r.state,'admin',actor.tier='diretoria','savedAt',own,
    'reviewed', r.slate <> '{}'::jsonb and (r.state <> 'draft' or actor.tier='diretoria'),
    'slate', case
       when r.state <> 'draft' then r.slate
       when actor.tier='diretoria' then coalesce(nullif(r.slate,'{}'::jsonb),public.the_end_final_build_slate())
       else '{}'::jsonb end);
end $$;

-- Database operator only. Validate identities against currently eligible
-- nominees; selection never depends on a name delivered by the browser.
create function public.the_end_final_review(p_lineup jsonb) returns void
language plpgsql set search_path = ''
as $$
declare available jsonb; k text; options jsonb;
begin
  perform 1 from public.the_end_nom_round where singleton for share;
  if not found then raise exception 'Indicações indisponíveis.' using errcode='55000'; end if;
  perform 1 from public.the_end_final_round where singleton and state='draft' for update;
  if not found then raise exception 'A edição da lista vale só para o rascunho.' using errcode='55000'; end if;
  if jsonb_typeof(p_lineup) is distinct from 'object' then
    raise exception 'Lista inválida.' using errcode='22023';
  end if;
  if not (p_lineup ?& public.the_end_final_keys())
    or exists(select 1 from jsonb_object_keys(p_lineup) as x(key) where not(key=any(public.the_end_final_keys()))) then
    raise exception 'Todas as categorias precisam de uma lista.' using errcode='22023';
  end if;
  available := public.the_end_final_build_slate();
  for k,options in select * from jsonb_each(p_lineup) loop
    if jsonb_typeof(options) is distinct from 'array' then
      raise exception 'A lista precisa ser um array.' using errcode='22023';
    end if;
    if jsonb_array_length(options)=0 or not (available->k @> options)
       or jsonb_array_length(options) <> (select count(distinct o->>'id') from jsonb_array_elements(options) a(o))
       or exists (select 1 from jsonb_array_elements(options) a(o)
                  where not exists (select 1 from jsonb_array_elements(available->k) a2(candidate) where candidate=o)) then
      raise exception 'Um finalista não corresponde às indicações elegíveis ou está duplicado.' using errcode='22023';
    end if;
  end loop;
  update public.the_end_final_round set slate=p_lineup where singleton;
end $$;

create or replace function public.the_end_final_launch() returns void
language plpgsql set search_path = ''
as $$
declare lineup jsonb; available jsonb;
begin
  perform 1 from public.the_end_nom_round where singleton and not is_open for update;
  if not found then raise exception 'Encerre as indicações antes de abrir a votação final.' using errcode='55000'; end if;
  select slate into lineup from public.the_end_final_round where singleton and state='draft' for update;
  if not found then raise exception 'Esta votação já saiu do rascunho.' using errcode='55000'; end if;
  if not (lineup ?& public.the_end_final_keys())
      or exists(select 1 from jsonb_each(lineup) where jsonb_array_length(value)=0) then
    raise exception 'A final precisa de uma lista revisada.' using errcode='55000';
  end if;
  available := public.the_end_final_build_slate();
  if exists(select 1 from jsonb_each(lineup) x(key,options) where not (available->key @> options)) then
    raise exception 'Um finalista perdeu elegibilidade. Revise a lista antes de abrir.' using errcode='55000';
  end if;
  update public.the_end_final_round set state='open' where singleton;
end $$;

revoke all on function public.the_end_final_review(jsonb), public.the_end_final_launch() from public, anon, authenticated;
commit;
