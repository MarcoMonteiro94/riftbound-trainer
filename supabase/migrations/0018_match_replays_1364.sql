-- #1364: replay das partidas online terminadas (configuração, nomes, listas,
-- cosméticos, jogadas e hashes). Só servidor: RLS sem policies e sem grants
-- para anon/authenticated. Sem esta tabela o servidor e o site seguem como
-- antes, sem replay.
CREATE TABLE "match_replays" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"format_version" integer NOT NULL,
	"config" jsonb NOT NULL,
	"players" jsonb NOT NULL,
	"deck_lists" jsonb NOT NULL,
	"cosmetics" jsonb,
	"card_arts" jsonb,
	"intents" jsonb NOT NULL,
	"defs_hash" text NOT NULL,
	"final_hash" text NOT NULL,
	"engine_version" text NOT NULL,
	"checkpoints" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "match_replays" ADD CONSTRAINT "match_replays_match_id_match_history_match_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."match_history"("match_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "match_replays" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_replays" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_replays" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "match_replays" TO service_role';
	END IF;
END
$do$;
--> statement-breakpoint
-- Reversão (manual; produção só com o OK do Marco):
-- DROP TABLE IF EXISTS "match_replays";
