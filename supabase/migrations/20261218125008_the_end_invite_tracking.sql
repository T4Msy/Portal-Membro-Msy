create table public.the_end_invite_links (
  member_id uuid primary key references public.profiles(id),
  code uuid not null unique default gen_random_uuid(),
  opens integer not null default 0 check(opens >= 0),
  first_open timestamptz,
  last_open timestamptz
);
create table public.the_end_invite_open_keys (
  member_id uuid not null references public.the_end_invite_links(member_id),
  visit uuid not null,
  primary key(member_id,visit)
);
alter table public.the_end_invite_links enable row level security;
alter table public.the_end_invite_open_keys enable row level security;
revoke all on public.the_end_invite_links, public.the_end_invite_open_keys from public,anon,authenticated;
insert into public.the_end_invite_links(member_id) select id from public.profiles where status='ativo' on conflict do nothing;

create function public.the_end_invite_open(p_code uuid,p_visit uuid) returns text
language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_name text;
begin
  if p_visit is null or now() >= timestamptz '2026-12-28 03:00:00+00' then return null; end if;
  select l.member_id,p.name into v_id,v_name from public.the_end_invite_links l
  join public.profiles p on p.id=l.member_id where l.code=p_code and p.status='ativo';
  if not found then return null; end if;
  insert into public.the_end_invite_open_keys(member_id,visit) values(v_id,p_visit) on conflict do nothing;
  if found then
    update public.the_end_invite_links set opens=opens+1,first_open=coalesce(first_open,now()),last_open=now() where member_id=v_id;
  end if;
  return split_part(trim(v_name),' ',1);
end; $$;
revoke all on function public.the_end_invite_open(uuid,uuid) from public,anon,authenticated;
grant execute on function public.the_end_invite_open(uuid,uuid) to anon,authenticated;

create function public.the_end_invite_dashboard() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (select 1 from public.profiles p where p.id=auth.uid() and p.status='ativo' and
    (p.tier='diretoria' or p.id='61e6e54e-8635-4be3-80d6-19da85c95735'::uuid)) then
    raise exception 'Painel exclusivo da Diretoria e Hariany.' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('name',p.name,'code',l.code,'opens',l.opens,
    'first',l.first_open,'last',l.last_open) order by lower(p.name)) from public.the_end_invite_links l
    join public.profiles p on p.id=l.member_id where p.status='ativo'),'[]'::jsonb);
end; $$;
revoke all on function public.the_end_invite_dashboard() from public,anon,authenticated;
grant execute on function public.the_end_invite_dashboard() to authenticated;
