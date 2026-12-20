ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "playmat_id" text DEFAULT 'playmat-archive-gold' NOT NULL;
--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "cardback_id" text DEFAULT 'cardback-archive-gold' NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_playmat_id_check') THEN
		ALTER TABLE "profiles" ADD CONSTRAINT "profiles_playmat_id_check" CHECK ("playmat_id" IN (
			'playmat-archive-gold', 'playmat-fury', 'playmat-calm', 'playmat-mind',
			'playmat-body', 'playmat-chaos', 'playmat-order'
		));
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_cardback_id_check') THEN
		ALTER TABLE "profiles" ADD CONSTRAINT "profiles_cardback_id_check" CHECK ("cardback_id" IN (
			'cardback-archive-gold', 'cardback-fury', 'cardback-calm', 'cardback-mind',
			'cardback-body', 'cardback-chaos', 'cardback-order'
		));
	END IF;
END
$$;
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
		IF (NEW.playmat_id IS DISTINCT FROM OLD.playmat_id OR NEW.cardback_id IS DISTINCT FROM OLD.cardback_id)
			AND NOT OLD.premium
			AND current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
			RAISE EXCEPTION 'cosmetics require premium' USING ERRCODE = '42501';
		END IF;
		NEW.updated_at = now();
	END IF;
	RETURN NEW;
END
$$;
--> statement-breakpoint
GRANT UPDATE ("playmat_id", "cardback_id") ON TABLE "profiles" TO authenticated;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "deck_card_arts" (
	"deck_id" uuid NOT NULL REFERENCES "decks"("id") ON DELETE CASCADE,
	"card_name" text NOT NULL,
	"print_id" text NOT NULL,
	PRIMARY KEY ("deck_id", "card_name")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deck_card_arts_deck_id_idx" ON "deck_card_arts" ("deck_id");
--> statement-breakpoint
ALTER TABLE "deck_card_arts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "deck_card_arts_own" ON "deck_card_arts";
--> statement-breakpoint
CREATE POLICY "deck_card_arts_own" ON "deck_card_arts" FOR ALL TO authenticated USING (
	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id = auth.uid())
) WITH CHECK (
	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id = auth.uid())
);
--> statement-breakpoint
DROP POLICY IF EXISTS "deck_card_arts_select_guest" ON "deck_card_arts";
--> statement-breakpoint
CREATE POLICY "deck_card_arts_select_guest" ON "deck_card_arts" FOR SELECT TO anon USING (
	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id IS NULL)
);
--> statement-breakpoint
REVOKE ALL ON TABLE "deck_card_arts" FROM anon, authenticated;
--> statement-breakpoint
GRANT SELECT ON TABLE "deck_card_arts" TO anon;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "deck_card_arts" TO authenticated;
--> statement-breakpoint
GRANT ALL ON TABLE "deck_card_arts" TO service_role;
--> statement-breakpoint
ALTER TABLE "online_matches" ADD COLUMN IF NOT EXISTS "cosmetics" jsonb;
--> statement-breakpoint
ALTER TABLE "online_matches" ADD COLUMN IF NOT EXISTS "card_arts" jsonb;
