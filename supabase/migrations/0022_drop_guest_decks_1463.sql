-- #1463: o site exige login (#1307) e o modo visitante acabou (#1042).
-- Remove as policies de leitura de decks sem dono e tira do anon todo o
-- acesso as tabelas de decks. Policies e grants de authenticated/service_role
-- ficam como estão.
DROP POLICY IF EXISTS "decks_select_guest" ON "decks";--> statement-breakpoint
DROP POLICY IF EXISTS "deck_cards_select_guest" ON "deck_cards";--> statement-breakpoint
DROP POLICY IF EXISTS "deck_card_arts_select_guest" ON "deck_card_arts";--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "decks", "deck_cards", "deck_card_arts" FROM anon';
	END IF;
END
$do$;
--> statement-breakpoint
-- Reversão (manual; produção só com o OK do Marco):
-- GRANT SELECT ON TABLE "decks", "deck_cards", "deck_card_arts" TO anon;
-- CREATE POLICY "decks_select_guest" ON "decks" FOR SELECT TO anon USING (owner_id IS NULL);
-- CREATE POLICY "deck_cards_select_guest" ON "deck_cards" FOR SELECT TO anon USING (
-- 	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id IS NULL)
-- );
-- CREATE POLICY "deck_card_arts_select_guest" ON "deck_card_arts" FOR SELECT TO anon USING (
-- 	EXISTS (SELECT 1 FROM public.decks d WHERE d.id = deck_id AND d.owner_id IS NULL)
-- );
