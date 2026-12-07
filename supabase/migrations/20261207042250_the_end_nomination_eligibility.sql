-- Eligibility corrections while The End III nominations are open.
-- Existing ballots stay intact; bootstrap and apuração project only eligible choices.
BEGIN;

ALTER TABLE public.the_end_nom_round ADD COLUMN excluded_nominee_id uuid;
DO $$
DECLARE
  matches uuid[];
BEGIN
  SELECT array_agg(p.id) INTO matches
  FROM public.profiles p
  WHERE p.name = 'Tales Masayoshi' AND p.tier = 'diretoria' AND p.status = 'ativo';
  IF COALESCE(cardinality(matches), 0) <> 1 THEN
    RAISE EXCEPTION 'Não foi possível identificar de forma inequívoca o perfil excluído das indicações.' USING ERRCODE = '55000';
  END IF;
  UPDATE public.the_end_nom_round SET excluded_nominee_id = matches[1] WHERE singleton;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rodada de indicações inexistente.' USING ERRCODE = '55000';
  END IF;
END $$;
ALTER TABLE public.the_end_nom_round ALTER COLUMN excluded_nominee_id SET NOT NULL;

CREATE FUNCTION public.the_end_nom_revelacao_eligible(p_join_date date)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT COALESCE(p_join_date >= DATE '2026-01-01' AND p_join_date < DATE '2027-01-01', false);
$$;

-- Internal helper, accessible only from the trusted RPCs below.
CREATE FUNCTION public.the_end_nom_eligible_roster(p_excluded uuid)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name,
      'eligibleRevelacao', public.the_end_nom_revelacao_eligible(p.join_date::date)
    ) ORDER BY lower(p.name), p.id), '[]'::jsonb
  )
  FROM public.profiles p
  WHERE p.status = 'ativo' AND p.id <> p_excluded;
$$;

-- Do not rewrite already submitted choices. Resolve today's eligibility only at read time.
CREATE FUNCTION public.the_end_nom_filter_picks(p_picks jsonb, p_excluded uuid)
RETURNS jsonb
LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH raw AS (
    SELECT e.key, e.value
    FROM jsonb_each(CASE WHEN jsonb_typeof(p_picks) = 'object' THEN p_picks ELSE '{}'::jsonb END) AS e
  ), member_values AS (
    SELECT r.key, jsonb_agg(p.id ORDER BY v.ord) AS value
    FROM raw r
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(r.value) = 'array' THEN r.value ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS v(item, ord)
    JOIN public.profiles p ON p.id::text = lower(v.item #>> '{}')
    WHERE r.key IN ('destaque','revelacao','ativo','espirito','bobo','evolucao','coracao','comprometido','criativo')
      AND jsonb_typeof(v.item) = 'string'
      AND p.status = 'ativo'
      AND p.id <> p_excluded
      AND (r.key <> 'revelacao' OR public.the_end_nom_revelacao_eligible(p.join_date::date))
    GROUP BY r.key
  ), non_member_values AS (
    SELECT r.key, r.value
    FROM raw r
    WHERE (r.key = 'meme' AND jsonb_typeof(r.value) = 'object')
       OR (r.key = 'momento' AND jsonb_typeof(r.value) = 'object')
       OR (r.key = 'melhor_pessoa' AND r.value IN ('"tales"'::jsonb, '"t4"'::jsonb))
  )
  SELECT COALESCE(jsonb_object_agg(f.key, f.value), '{}'::jsonb)
  FROM (
    SELECT * FROM member_values
    UNION ALL
    SELECT * FROM non_member_values
  ) f;
$$;

REVOKE ALL ON FUNCTION public.the_end_nom_revelacao_eligible(date),
  public.the_end_nom_eligible_roster(uuid), public.the_end_nom_filter_picks(jsonb, uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.the_end_nom_bootstrap()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  ballot public.the_end_nom_ballots%ROWTYPE;
  this_round public.the_end_nom_round%ROWTYPE;
  valid_picks jsonb;
BEGIN
  SELECT p.* INTO actor FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'ativo';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Somente membros ativos podem participar das indicações.' USING ERRCODE = '42501';
  END IF;

  SELECT r.* INTO STRICT this_round FROM public.the_end_nom_round r WHERE r.singleton;
  SELECT b.* INTO ballot FROM public.the_end_nom_ballots b WHERE b.member_id = actor.id;
  valid_picks := public.the_end_nom_filter_picks(ballot.picks, this_round.excluded_nominee_id);
  RETURN jsonb_build_object(
    'open', this_round.is_open,
    'admin', COALESCE(actor.tier = 'diretoria', false),
    'member', jsonb_build_object('id', actor.id, 'name', actor.name),
    'roster', public.the_end_nom_eligible_roster(this_round.excluded_nominee_id),
    'picks', valid_picks,
    'savedAt', ballot.saved_at,
    'needsReview', ballot.saved_at IS NOT NULL AND (
      valid_picks IS DISTINCT FROM ballot.picks OR NOT (valid_picks ? 'melhor_pessoa')
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.the_end_nom_save(p_picks jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor_id uuid := auth.uid();
  cat text;
  value jsonb;
  item jsonb;
  ids jsonb;
  nominee_id uuid;
  excluded_id uuid;
  clean jsonb := '{}'::jsonb;
  meme jsonb;
  title_value text;
  credits_value text;
  object_path text;
  saved timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = actor_id AND p.status = 'ativo') THEN
    RAISE EXCEPTION 'Somente membros ativos podem participar das indicações.' USING ERRCODE = '42501';
  END IF;
  -- Keep "round closed" serialized with the last ballot.
  SELECT r.excluded_nominee_id INTO excluded_id
  FROM public.the_end_nom_round r WHERE r.singleton AND r.is_open FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A rodada de indicações está fechada.' USING ERRCODE = '55000';
  END IF;

  IF p_picks IS NULL OR jsonb_typeof(p_picks) <> 'object' OR octet_length(p_picks::text) > 131072 THEN
    RAISE EXCEPTION 'Indicações em formato inválido.' USING ERRCODE = '22023';
  END IF;

  FOR cat, value IN SELECT e.key, e.value FROM jsonb_each(p_picks) AS e LOOP
    IF cat = 'meme' THEN
      IF jsonb_typeof(value) <> 'object'
        OR (value - ARRAY['title','credits','media_path']) <> '{}'::jsonb
        OR jsonb_typeof(value->'title') IS DISTINCT FROM 'string'
        OR (value ? 'credits' AND jsonb_typeof(value->'credits') NOT IN ('string','null'))
        OR (value ? 'media_path' AND jsonb_typeof(value->'media_path') NOT IN ('string','null')) THEN
        RAISE EXCEPTION 'Preencha o meme com título, créditos e um anexo opcional.' USING ERRCODE = '22023';
      END IF;
      title_value := btrim(value->>'title');
      credits_value := COALESCE(btrim(value->>'credits'), '');
      object_path := NULLIF(value->>'media_path', '');
      IF title_value = '' OR length(title_value) > 180 OR length(credits_value) > 180 THEN
        RAISE EXCEPTION 'O título do meme é obrigatório; título e créditos aceitam até 180 caracteres.' USING ERRCODE = '22023';
      END IF;
      IF object_path IS NOT NULL THEN
        IF object_path !~ ('^' || actor_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)$') THEN
          RAISE EXCEPTION 'Anexo do meme inválido.' USING ERRCODE = '22023';
        END IF;
        -- Serialize file attachment with deletion by its owner. Storage still
        -- performs the actual object deletion, never SQL against its own rows.
        PERFORM pg_advisory_xact_lock(hashtextextended('the-end-meme-2026/' || object_path, 0));
        IF NOT EXISTS (
          SELECT 1 FROM storage.objects o
          WHERE o.bucket_id = 'the-end-meme-2026' AND o.name = object_path
        ) THEN
          RAISE EXCEPTION 'O anexo do meme não existe ou já foi removido.' USING ERRCODE = '22023';
        END IF;
      END IF;
      meme := jsonb_build_object('title', title_value, 'credits', credits_value, 'media_path', object_path);
      clean := jsonb_set(clean, ARRAY[cat], meme);
    ELSIF cat = 'momento' THEN
      IF jsonb_typeof(value) <> 'object'
        OR (value - ARRAY['title','context']) <> '{}'::jsonb
        OR jsonb_typeof(value->'title') IS DISTINCT FROM 'string'
        OR (value ? 'context' AND jsonb_typeof(value->'context') NOT IN ('string','null')) THEN
        RAISE EXCEPTION 'Informe o título do momento; o contexto é opcional.' USING ERRCODE = '22023';
      END IF;
      title_value := btrim(value->>'title');
      credits_value := COALESCE(btrim(value->>'context'), '');
      IF title_value = '' OR length(title_value) > 100 OR length(credits_value) > 320 THEN
        RAISE EXCEPTION 'Preencha o título do momento (até 100 caracteres) e, se quiser, o contexto (até 320).' USING ERRCODE = '22023';
      END IF;
      clean := jsonb_set(clean, ARRAY[cat], jsonb_build_object('title', title_value, 'context', credits_value));
    ELSIF cat = 'melhor_pessoa' THEN
      IF value NOT IN ('"tales"'::jsonb, '"t4"'::jsonb) THEN
        RAISE EXCEPTION 'Escolha uma única resposta no bônus de encerramento.' USING ERRCODE = '22023';
      END IF;
      clean := jsonb_set(clean, ARRAY[cat], value);
    ELSIF cat IN ('destaque','revelacao','ativo','espirito','bobo','evolucao','coracao','comprometido','criativo') THEN
      IF jsonb_typeof(value) <> 'array' THEN
        RAISE EXCEPTION 'Os indicados de cada categoria devem formar uma lista.' USING ERRCODE = '22023';
      END IF;
      ids := '[]'::jsonb;
      FOR item IN SELECT v FROM jsonb_array_elements(value) AS a(v) LOOP
        IF jsonb_typeof(item) <> 'string'
          OR (item #>> '{}') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
          RAISE EXCEPTION 'Indicação inválida.' USING ERRCODE = '22023';
        END IF;
        nominee_id := (item #>> '{}')::uuid;
        IF nominee_id = excluded_id THEN
          RAISE EXCEPTION 'Essa pessoa não é elegível nas categorias principais.' USING ERRCODE = '22023';
        END IF;
        IF NOT ids @> jsonb_build_array(nominee_id) THEN
          IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = nominee_id AND p.status = 'ativo') THEN
            RAISE EXCEPTION 'Uma das pessoas indicadas não é um membro ativo.' USING ERRCODE = '22023';
          END IF;
          IF cat = 'revelacao' AND NOT EXISTS (
            SELECT 1 FROM public.profiles p WHERE p.id = nominee_id
              AND public.the_end_nom_revelacao_eligible(p.join_date::date)
          ) THEN
            RAISE EXCEPTION 'Revelação do Ano é só para membros que entraram em 2026.' USING ERRCODE = '22023';
          END IF;
          ids := ids || jsonb_build_array(nominee_id);
        END IF;
      END LOOP;
      IF jsonb_array_length(ids) > 0 THEN
        clean := jsonb_set(clean, ARRAY[cat], ids);
      END IF;
    ELSE
      RAISE EXCEPTION 'Categoria inválida.' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF NOT (clean ?& ARRAY['destaque','revelacao','ativo','espirito','bobo','meme','evolucao','coracao','comprometido','criativo','momento']) THEN
    RAISE EXCEPTION 'Responda todas as 11 categorias antes de enviar.' USING ERRCODE = '22023';
  END IF;
  IF NOT (clean ? 'melhor_pessoa') THEN
    RAISE EXCEPTION 'Responda ao bônus de encerramento antes de enviar.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.the_end_nom_ballots (member_id, picks, saved_at)
  VALUES (actor_id, clean, clock_timestamp())
  ON CONFLICT (member_id) DO UPDATE SET picks = EXCLUDED.picks, saved_at = EXCLUDED.saved_at
  RETURNING saved_at INTO saved;

  RETURN jsonb_build_object('picks', clean, 'savedAt', saved, 'needsReview', false);
END;
$$;


CREATE OR REPLACE FUNCTION public.the_end_nom_admin()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  this_round public.the_end_nom_round%ROWTYPE;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'ativo' AND p.tier = 'diretoria'
  ) THEN
    RAISE EXCEPTION 'Só a Diretoria pode consultar as indicações nominais.' USING ERRCODE = '42501';
  END IF;

  SELECT r.* INTO STRICT this_round FROM public.the_end_nom_round r WHERE r.singleton;
  RETURN jsonb_build_object(
    'open', this_round.is_open,
    'roster', public.the_end_nom_eligible_roster(this_round.excluded_nominee_id),
    'ballots', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'member', jsonb_build_object('id', p.id, 'name', p.name),
        'picks', eligible.picks,
        'savedAt', b.saved_at,
        'needsReview', eligible.picks IS DISTINCT FROM b.picks OR NOT (eligible.picks ? 'melhor_pessoa')
      ) ORDER BY b.saved_at DESC)
      FROM public.the_end_nom_ballots b JOIN public.profiles p ON p.id = b.member_id
      CROSS JOIN LATERAL (
        SELECT public.the_end_nom_filter_picks(b.picks, this_round.excluded_nominee_id) AS picks
      ) eligible
    ), '[]'::jsonb)
  );
END;
$$;

COMMIT;
