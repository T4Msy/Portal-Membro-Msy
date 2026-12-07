-- Update this edition's categories only before any nomination has been accepted.
BEGIN;
DO $$ BEGIN
  PERFORM 1 FROM public.the_end_nom_round r WHERE r.singleton AND NOT r.is_open FOR UPDATE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM public.the_end_nom_ballots) THEN
    RAISE EXCEPTION 'A rodada precisa estar fechada e sem indicações antes de alterar as categorias.' USING ERRCODE = '55000';
  END IF;
END $$;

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
  PERFORM 1 FROM public.the_end_nom_round r WHERE r.singleton AND r.is_open FOR UPDATE;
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
        IF NOT ids @> jsonb_build_array(nominee_id) THEN
          IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = nominee_id AND p.status = 'ativo') THEN
            RAISE EXCEPTION 'Uma das pessoas indicadas não é um membro ativo.' USING ERRCODE = '22023';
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

  INSERT INTO public.the_end_nom_ballots (member_id, picks, saved_at)
  VALUES (actor_id, clean, clock_timestamp())
  ON CONFLICT (member_id) DO UPDATE SET picks = EXCLUDED.picks, saved_at = EXCLUDED.saved_at
  RETURNING saved_at INTO saved;

  RETURN jsonb_build_object('picks', clean, 'savedAt', saved);
END;
$$;

COMMIT;
