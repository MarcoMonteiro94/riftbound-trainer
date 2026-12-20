CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
	meta jsonb := COALESCE(to_jsonb(NEW) -> 'raw_user_meta_data', '{}'::jsonb);
	chosen_name text := COALESCE(
		NULLIF(BTRIM(meta ->> 'display_name'), ''),
		NULLIF(BTRIM(meta ->> 'full_name'), ''),
		NULLIF(BTRIM(meta ->> 'name'), '')
	);
	fallback_name text := NULLIF(SPLIT_PART(COALESCE(to_jsonb(NEW) ->> 'email', ''), '@', 1), '');
BEGIN
	INSERT INTO public.profiles (id, display_name)
	VALUES (NEW.id, COALESCE(chosen_name, fallback_name))
	ON CONFLICT (id) DO NOTHING;
	RETURN NEW;
END
$$;
-- Trigger de signup ganhou fallback `full_name` (metadata do Google OAuth,
-- #1024); premium=false e RLS de profiles continuam iguais.
