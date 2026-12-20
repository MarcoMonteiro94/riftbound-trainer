CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text,
	"premium" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Local/CI Postgres sem Supabase: stub do schema auth para a migration aplicar do zero.
CREATE SCHEMA IF NOT EXISTS "auth";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "auth"."users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text,
	"raw_user_meta_data" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
DO $do$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
		WHERE n.nspname = 'auth' AND p.proname = 'uid'
	) THEN
		CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $uid$
			SELECT (NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
		$uid$;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		CREATE ROLE anon NOLOGIN NOINHERIT;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		CREATE ROLE authenticated NOLOGIN NOINHERIT;
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
	END IF;
END
$do$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA "auth", "public" TO anon, authenticated, service_role;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_id_auth_users_id_fk') THEN
		ALTER TABLE "profiles"
			ADD CONSTRAINT "profiles_id_auth_users_id_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE CASCADE;
	END IF;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
	meta jsonb := COALESCE(to_jsonb(NEW) -> 'raw_user_meta_data', '{}'::jsonb);
	chosen_name text := NULLIF(BTRIM(COALESCE(meta ->> 'display_name', meta ->> 'name', '')), '');
	fallback_name text := NULLIF(SPLIT_PART(COALESCE(to_jsonb(NEW) ->> 'email', ''), '@', 1), '');
BEGIN
	INSERT INTO public.profiles (id, display_name)
	VALUES (NEW.id, COALESCE(chosen_name, fallback_name))
	ON CONFLICT (id) DO NOTHING;
	RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS on_auth_user_created ON "auth"."users";
--> statement-breakpoint
CREATE TRIGGER on_auth_user_created AFTER INSERT ON "auth"."users" FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.profiles_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.premium AND current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
			RAISE EXCEPTION 'premium can only be set by the service role' USING ERRCODE = '42501';
		END IF;
	ELSIF TG_OP = 'UPDATE' THEN
		IF NEW.id IS DISTINCT FROM OLD.id THEN
			RAISE EXCEPTION 'profile id cannot change' USING ERRCODE = '42501';
		END IF;
		IF NEW.premium IS DISTINCT FROM OLD.premium AND current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
			RAISE EXCEPTION 'premium can only be changed by the service role' USING ERRCODE = '42501';
		END IF;
		NEW.updated_at = now();
	END IF;
	RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS profiles_guard ON "profiles";
--> statement-breakpoint
CREATE TRIGGER profiles_guard BEFORE INSERT OR UPDATE ON "profiles" FOR EACH ROW EXECUTE FUNCTION public.profiles_guard();
--> statement-breakpoint
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "profiles_select_own" ON "profiles";
--> statement-breakpoint
CREATE POLICY "profiles_select_own" ON "profiles" FOR SELECT TO authenticated USING (id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "profiles_insert_own" ON "profiles";
--> statement-breakpoint
CREATE POLICY "profiles_insert_own" ON "profiles" FOR INSERT TO authenticated WITH CHECK (id = auth.uid() AND premium = false);
--> statement-breakpoint
DROP POLICY IF EXISTS "profiles_update_own" ON "profiles";
--> statement-breakpoint
CREATE POLICY "profiles_update_own" ON "profiles" FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
--> statement-breakpoint
REVOKE ALL ON TABLE "profiles" FROM anon, authenticated;
--> statement-breakpoint
GRANT SELECT ON TABLE "profiles" TO authenticated;
--> statement-breakpoint
GRANT UPDATE ("display_name", "updated_at") ON TABLE "profiles" TO authenticated;
--> statement-breakpoint
GRANT INSERT ("id", "display_name") ON TABLE "profiles" TO authenticated;
--> statement-breakpoint
GRANT ALL ON TABLE "profiles" TO service_role;
--> statement-breakpoint
ALTER TABLE "decks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "decks_select_own" ON "decks";
--> statement-breakpoint
CREATE POLICY "decks_select_own" ON "decks" FOR SELECT TO authenticated USING (owner_id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "decks_insert_own" ON "decks";
--> statement-breakpoint
CREATE POLICY "decks_insert_own" ON "decks" FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "decks_update_own" ON "decks";
--> statement-breakpoint
CREATE POLICY "decks_update_own" ON "decks" FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "decks_delete_own" ON "decks";
--> statement-breakpoint
CREATE POLICY "decks_delete_own" ON "decks" FOR DELETE TO authenticated USING (owner_id = auth.uid());
--> statement-breakpoint
DROP POLICY IF EXISTS "decks_select_guest" ON "decks";
--> statement-breakpoint
CREATE POLICY "decks_select_guest" ON "decks" FOR SELECT TO anon USING (owner_id IS NULL);
--> statement-breakpoint
ALTER TABLE "deck_cards" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deck_cards_own" ON "deck_cards";
--> statement-breakpoint
CREATE POLICY "deck_cards_own" ON "deck_cards" FOR ALL TO authenticated USING (
	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id = auth.uid())
) WITH CHECK (
	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id = auth.uid())
);
--> statement-breakpoint
DROP POLICY IF EXISTS "deck_cards_select_guest" ON "deck_cards";
--> statement-breakpoint
CREATE POLICY "deck_cards_select_guest" ON "deck_cards" FOR SELECT TO anon USING (
	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id IS NULL)
);
--> statement-breakpoint
REVOKE ALL ON TABLE "decks", "deck_cards" FROM anon, authenticated;
--> statement-breakpoint
GRANT SELECT ON TABLE "decks", "deck_cards" TO anon;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "decks", "deck_cards" TO authenticated;
--> statement-breakpoint
GRANT ALL ON TABLE "decks", "deck_cards" TO service_role;
