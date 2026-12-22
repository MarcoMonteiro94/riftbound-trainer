-- #1316: personas têm identidade própria no banco (id fixo do catálogo + nick),
-- sem conta falsa no Auth. `ranked_id` é a identidade UUID fixa que a
-- Classificação pode usar sem tocar em auth.users/profiles. A tabela fica com
-- RLS sem policies e sem grants para anon/authenticated (só servidor).
CREATE TABLE "personas" (
	"id" text PRIMARY KEY NOT NULL,
	"nick" text NOT NULL,
	"ranked_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "personas_ranked_id_unique" UNIQUE("ranked_id"),
	CONSTRAINT "personas_id_check" CHECK (char_length(btrim("personas"."id")) between 1 and 80),
	CONSTRAINT "personas_nick_check" CHECK (char_length(btrim("personas"."nick")) between 1 and 80)
);
--> statement-breakpoint
-- Catálogo fixo de 24 personas (3 por deck de torneio). O nick é o nome
-- público; o id é o mesmo do catálogo e nunca aparece em API pública.
INSERT INTO "personas" ("id", "nick", "ranked_id") VALUES
	('kuroz7', 'kuroz7', '93ffd3b1-100f-5af4-a870-274a0ff75075'),
	('flickerfox', 'flickerfox', '48b47c34-ec30-50ba-a6b6-5c48056584f1'),
	('RuneRush99', 'RuneRush99', '8662ba10-3fb2-5f31-a86a-248d64191a9a'),
	('VoidMuncher', 'VoidMuncher', '86c570ea-7dc4-5fd8-a7a8-02f363a15200'),
	('BrassBrawler', 'BrassBrawler', '1e834837-d21f-5196-abc7-6ee8994c8fe6'),
	('stack4ever', 'stack4ever', '1adfe9ec-a5ed-550e-af60-f8db185d843b'),
	('SandCastle', 'SandCastle', 'f0d977b5-a8b1-57a2-a0e3-c5f7556ddb74'),
	('GloomKnight', 'GloomKnight', '0b4b8010-1da0-554c-aab1-37fc93ae80dd'),
	('BorrowedTide', 'BorrowedTide', 'df6658a2-5487-558a-aa1b-72cf62c8665c'),
	('Zapz1n', 'Zapz1n', '8109de80-1fbc-5e6f-a8e2-027966dc64b4'),
	('Sunspire', 'Sunspire', '1ad1ddf5-d054-5666-ac95-a05d47a64dd9'),
	('gildedpawn', 'gildedpawn', '368d10a5-bd96-547f-a840-30f2d613bfae'),
	('Nyxtral', 'Nyxtral', 'b4480424-f8c0-57c7-aec6-21865f39411e'),
	('CuratorKid', 'CuratorKid', '3e16d450-0c13-5bad-acfd-b34848cebab4'),
	('DustJackal', 'DustJackal', 'f09a3683-33ee-5880-a399-51b5ec6c31e3'),
	('TempoBlade', 'TempoBlade', '3dd6371c-1ad9-5293-a1dc-47845b53d374'),
	('riposte_gg', 'riposte_gg', '523862b0-e4c2-5f53-ac7b-846fa15cc2d7'),
	('SilverParry', 'SilverParry', '36970971-d8b0-5bf0-a6e2-28bb15f94e4f'),
	('BladeCadence', 'BladeCadence', '1a45f850-438d-51eb-a8eb-f7f14d34766d'),
	('dancinblades', 'dancinblades', '3d531c9b-779d-5ce5-adc2-a8d525863826'),
	('IoniaOrBust', 'IoniaOrBust', '0bb4a28e-1315-5f1c-a6c9-5bd3401be73c'),
	('MoonlitTilt', 'MoonlitTilt', '7e0f271a-05a3-5614-a4cf-6a8d23f9d072'),
	('lunar_lynx', 'lunar_lynx', '11354813-c361-5958-a4aa-077fa33d39f7'),
	('EclipseMain', 'EclipseMain', 'ae7fd7ad-5b3d-54b0-a7a1-e25bc8e359e5')
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p1_persona_id" text;
--> statement-breakpoint
ALTER TABLE "match_history" ADD COLUMN IF NOT EXISTS "p2_persona_id" text;
--> statement-breakpoint
-- Vencedor persona não tem conta: `winner_account_id` passa a aceitar null.
ALTER TABLE "match_history" ALTER COLUMN "winner_account_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "match_history" DROP CONSTRAINT IF EXISTS "match_history_winner_account_check";
--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_winner_account_check" CHECK (("match_history"."winner_seat" = 'p1' and "match_history"."winner_account_id" is not distinct from "match_history"."p1_account_id") or ("match_history"."winner_seat" = 'p2' and "match_history"."winner_account_id" is not distinct from "match_history"."p2_account_id"));
--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p1_persona_check" CHECK (("match_history"."p1_persona_id" is null and "match_history"."p1_account_id" is not null) or ("match_history"."p1_persona_id" is not null and "match_history"."p1_account_id" is null and char_length(btrim("match_history"."p1_persona_id")) between 1 and 80) or ("match_history"."p1_persona_id" is null and "match_history"."p1_account_id" is null));
--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_p2_persona_check" CHECK (("match_history"."p2_persona_id" is null and "match_history"."p2_account_id" is not null) or ("match_history"."p2_persona_id" is not null and "match_history"."p2_account_id" is null and char_length(btrim("match_history"."p2_persona_id")) between 1 and 80) or ("match_history"."p2_persona_id" is null and "match_history"."p2_account_id" is null));
--> statement-breakpoint
ALTER TABLE "match_history" ADD CONSTRAINT "match_history_personas_check" CHECK ("match_history"."p1_persona_id" is null or "match_history"."p2_persona_id" is null or "match_history"."p1_persona_id" <> "match_history"."p2_persona_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "match_history_p1_persona_idx" ON "match_history" USING btree ("p1_persona_id","finished_at" DESC NULLS LAST);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "match_history_p2_persona_idx" ON "match_history" USING btree ("p2_persona_id","finished_at" DESC NULLS LAST);
--> statement-breakpoint
ALTER TABLE "personas" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "personas" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "personas" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "personas" TO service_role';
	END IF;
END
$do$;
--> statement-breakpoint
-- Reversão (manual; produção só com o OK do Marco):
-- ALTER TABLE "match_history" DROP CONSTRAINT IF EXISTS "match_history_personas_check";
-- ALTER TABLE "match_history" DROP CONSTRAINT IF EXISTS "match_history_p2_persona_check";
-- ALTER TABLE "match_history" DROP CONSTRAINT IF EXISTS "match_history_p1_persona_check";
-- ALTER TABLE "match_history" DROP CONSTRAINT IF EXISTS "match_history_winner_account_check";
-- ALTER TABLE "match_history" ADD CONSTRAINT "match_history_winner_account_check" CHECK (("match_history"."winner_seat" = 'p1' and "match_history"."winner_account_id" = "match_history"."p1_account_id") or ("match_history"."winner_seat" = 'p2' and "match_history"."winner_account_id" = "match_history"."p2_account_id"));
-- ALTER TABLE "match_history" ALTER COLUMN "winner_account_id" SET NOT NULL;
-- DROP INDEX IF EXISTS "match_history_p2_persona_idx";
-- DROP INDEX IF EXISTS "match_history_p1_persona_idx";
-- ALTER TABLE "match_history" DROP COLUMN IF EXISTS "p2_persona_id";
-- ALTER TABLE "match_history" DROP COLUMN IF EXISTS "p1_persona_id";
-- DROP TABLE IF EXISTS "personas";
