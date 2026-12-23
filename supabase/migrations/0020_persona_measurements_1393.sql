-- #1393: dados que o painel de evolução precisa e a régua (#1365) ainda não
-- guardava: id da rodada, decks cobertos (com o resultado por deck do bot),
-- diferença pareada contra a versão anterior da persona, herança de versão só
-- de pesos na heurística e as impressões da régua (por bot, decks e seeds).
-- A tabela continua só do servidor: RLS sem policies e sem grants públicos.
ALTER TABLE "persona_measurements" ADD COLUMN "round_id" text;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "pairs" integer;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "bot_decks" jsonb;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "deck_results" jsonb;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "paired_version" integer;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "paired_games" integer;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "paired_difference" double precision;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "paired_ci_low" double precision;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "paired_ci_high" double precision;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "inherited_from_version" integer;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "no_effect_on_play" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "ruler_bots" jsonb;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "ruler_decks" text;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD COLUMN "ruler_seeds" text;--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_round_id_check" CHECK ("persona_measurements"."round_id" is null or char_length(btrim("persona_measurements"."round_id")) between 1 and 120);--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_pairs_check" CHECK ("persona_measurements"."pairs" is null or "persona_measurements"."pairs" >= 1);--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_bot_decks_check" CHECK ("persona_measurements"."bot_decks" is null or jsonb_typeof("persona_measurements"."bot_decks") = 'array');--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_deck_results_check" CHECK ("persona_measurements"."deck_results" is null or jsonb_typeof("persona_measurements"."deck_results") = 'array');--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_paired_check" CHECK ((("persona_measurements"."paired_version" is null and "persona_measurements"."paired_games" is null and "persona_measurements"."paired_difference" is null and "persona_measurements"."paired_ci_low" is null and "persona_measurements"."paired_ci_high" is null) or ("persona_measurements"."paired_version" is not null and "persona_measurements"."paired_games" is not null and "persona_measurements"."paired_games" > 0 and "persona_measurements"."paired_difference" is not null and "persona_measurements"."paired_ci_low" is not null and "persona_measurements"."paired_ci_high" is not null)));--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_inherited_check" CHECK ("persona_measurements"."inherited_from_version" is null or "persona_measurements"."inherited_from_version" >= 0);--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_ruler_bots_check" CHECK ("persona_measurements"."ruler_bots" is null or jsonb_typeof("persona_measurements"."ruler_bots") = 'object');--> statement-breakpoint
ALTER TABLE "persona_measurements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "persona_measurements" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "persona_measurements" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "persona_measurements" TO service_role';
	END IF;
END
$do$;
--> statement-breakpoint
-- Reversão (manual; produção só com o OK do Marco):
-- ALTER TABLE "persona_measurements" DROP COLUMN IF EXISTS "ruler_seeds", DROP COLUMN IF EXISTS "ruler_decks", DROP COLUMN IF EXISTS "ruler_bots", DROP COLUMN IF EXISTS "no_effect_on_play", DROP COLUMN IF EXISTS "inherited_from_version", DROP COLUMN IF EXISTS "paired_ci_high", DROP COLUMN IF EXISTS "paired_ci_low", DROP COLUMN IF EXISTS "paired_difference", DROP COLUMN IF EXISTS "paired_games", DROP COLUMN IF EXISTS "paired_version", DROP COLUMN IF EXISTS "deck_results", DROP COLUMN IF EXISTS "bot_decks", DROP COLUMN IF EXISTS "pairs", DROP COLUMN IF EXISTS "round_id";
