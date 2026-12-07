-- The End III: private nominations, not the final prize vote.
-- One replaceable response per active member. The round starts closed.
BEGIN;

CREATE TABLE public.the_end_nom_round (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  is_open boolean NOT NULL DEFAULT false
);
INSERT INTO public.the_end_nom_round (singleton) VALUES (true);

CREATE TABLE public.the_end_nom_ballots (
  member_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  picks jsonb NOT NULL CHECK (jsonb_typeof(picks) = 'object'),
  saved_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.the_end_nom_round ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.the_end_nom_ballots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.the_end_nom_round, public.the_end_nom_ballots FROM PUBLIC, anon, authenticated;

-- Do not reuse the public Portal R2 bucket for this round.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'the-end-meme-2026', 'the-end-meme-2026', false, 20971520,
  ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']
);

CREATE FUNCTION public.the_end_nom_bootstrap()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  ballot public.the_end_nom_ballots%ROWTYPE;
BEGIN
  SELECT p.* INTO actor FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'ativo';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Somente membros ativos podem participar das indicações.' USING ERRCODE = '42501';
  END IF;

  SELECT b.* INTO ballot FROM public.the_end_nom_ballots b WHERE b.member_id = actor.id;
  RETURN jsonb_build_object(
    'open', (SELECT r.is_open FROM public.the_end_nom_round r WHERE r.singleton),
    'admin', COALESCE(actor.tier = 'diretoria', false),
    'member', jsonb_build_object('id', actor.id, 'name', actor.name),
    'roster', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) ORDER BY lower(p.name), p.id)
      FROM public.profiles p WHERE p.status = 'ativo'
    ), '[]'::jsonb),
    'picks', COALESCE(ballot.picks, '{}'::jsonb),
    'savedAt', ballot.saved_at
  );
END;
$$;

CREATE FUNCTION public.the_end_nom_save(p_picks jsonb)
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
    ELSIF cat IN ('destaque','revelacao','ativo','dramatico','espirito','bobo','evolucao','coracao') THEN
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

  IF NOT (clean ?& ARRAY['destaque','revelacao','ativo','dramatico','espirito','bobo','meme','evolucao','coracao']) THEN
    RAISE EXCEPTION 'Responda todas as nove categorias antes de enviar.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.the_end_nom_ballots (member_id, picks, saved_at)
  VALUES (actor_id, clean, clock_timestamp())
  ON CONFLICT (member_id) DO UPDATE SET picks = EXCLUDED.picks, saved_at = EXCLUDED.saved_at
  RETURNING saved_at INTO saved;

  RETURN jsonb_build_object('picks', clean, 'savedAt', saved);
END;
$$;

CREATE FUNCTION public.the_end_nom_admin()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'ativo' AND p.tier = 'diretoria'
  ) THEN
    RAISE EXCEPTION 'Só a Diretoria pode consultar as indicações nominais.' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'open', (SELECT r.is_open FROM public.the_end_nom_round r WHERE r.singleton),
    'roster', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) ORDER BY lower(p.name), p.id)
      FROM public.profiles p
      WHERE p.status = 'ativo' OR EXISTS (
        SELECT 1 FROM public.the_end_nom_ballots b
        CROSS JOIN LATERAL jsonb_each(b.picks - 'meme') AS e(cat, value)
        WHERE e.value @> jsonb_build_array(p.id)
      )
    ), '[]'::jsonb),
    'ballots', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'member', jsonb_build_object('id', p.id, 'name', p.name),
        'picks', b.picks,
        'savedAt', b.saved_at
      ) ORDER BY b.saved_at DESC)
      FROM public.the_end_nom_ballots b JOIN public.profiles p ON p.id = b.member_id
    ), '[]'::jsonb)
  );
END;
$$;

CREATE FUNCTION public.the_end_nom_set_open(p_open boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.status = 'ativo' AND p.tier = 'diretoria'
  ) THEN
    RAISE EXCEPTION 'Só a Diretoria pode abrir ou fechar as indicações.' USING ERRCODE = '42501';
  END IF;
  IF p_open IS NULL THEN
    RAISE EXCEPTION 'Informe se a rodada deve ser aberta ou fechada.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.the_end_nom_round SET is_open = p_open WHERE singleton;
  RETURN jsonb_build_object('open', p_open);
END;
$$;

-- Storage's RLS reads only this boolean; it does not expose ballots or paths.
CREATE FUNCTION public.the_end_nom_media_allowed(p_name text, p_operation text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  actor_id uuid := auth.uid();
  is_director boolean;
  is_own boolean;
BEGIN
  SELECT COALESCE(p.tier = 'diretoria', false) INTO is_director
  FROM public.profiles p WHERE p.id = actor_id AND p.status = 'ativo';
  IF NOT FOUND OR p_name IS NULL THEN
    RETURN false;
  END IF;
  is_own := p_name ~ ('^' || actor_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|gif|mp4|webm|mov)$');
  CASE p_operation
    WHEN 'select' THEN
      RETURN is_own OR (is_director AND EXISTS (
        SELECT 1 FROM public.the_end_nom_ballots b WHERE b.picks #>> '{meme,media_path}' = p_name
      ));
    WHEN 'insert' THEN
      IF NOT is_own THEN RETURN false; END IF;
      PERFORM 1 FROM public.the_end_nom_round r WHERE r.singleton AND r.is_open FOR SHARE;
      RETURN FOUND;
    WHEN 'delete' THEN
      IF NOT is_own THEN RETURN false; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended('the-end-meme-2026/' || p_name, 0));
      RETURN NOT EXISTS (
        SELECT 1 FROM public.the_end_nom_ballots b WHERE b.picks #>> '{meme,media_path}' = p_name
      );
    ELSE
      RETURN false;
  END CASE;
END;
$$;

REVOKE ALL ON FUNCTION public.the_end_nom_bootstrap(), public.the_end_nom_save(jsonb),
  public.the_end_nom_admin(), public.the_end_nom_set_open(boolean), public.the_end_nom_media_allowed(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.the_end_nom_bootstrap(), public.the_end_nom_save(jsonb),
  public.the_end_nom_admin(), public.the_end_nom_set_open(boolean), public.the_end_nom_media_allowed(text, text)
  TO authenticated;

CREATE POLICY the_end_nom_media_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'the-end-meme-2026' AND public.the_end_nom_media_allowed(name, 'select'));
CREATE POLICY the_end_nom_media_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'the-end-meme-2026' AND public.the_end_nom_media_allowed(name, 'insert'));
CREATE POLICY the_end_nom_media_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'the-end-meme-2026' AND public.the_end_nom_media_allowed(name, 'delete'));

-- Restrictive guards keep broader legacy policies from widening this bucket's access.
-- They do not affect any pre-existing bucket.
CREATE POLICY the_end_nom_media_guard_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
USING (bucket_id <> 'the-end-meme-2026') WITH CHECK (bucket_id <> 'the-end-meme-2026');
CREATE POLICY the_end_nom_media_guard_read ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
USING (CASE WHEN bucket_id = 'the-end-meme-2026' THEN public.the_end_nom_media_allowed(name, 'select') ELSE true END);
CREATE POLICY the_end_nom_media_guard_insert ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (CASE WHEN bucket_id = 'the-end-meme-2026' THEN public.the_end_nom_media_allowed(name, 'insert') ELSE true END);
CREATE POLICY the_end_nom_media_guard_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (bucket_id <> 'the-end-meme-2026') WITH CHECK (bucket_id <> 'the-end-meme-2026');
CREATE POLICY the_end_nom_media_guard_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
USING (CASE WHEN bucket_id = 'the-end-meme-2026' THEN public.the_end_nom_media_allowed(name, 'delete') ELSE true END);

COMMIT;
