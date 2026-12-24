-- #1487: liga cada jogo de uma melhor de 3 à sua série. Opcional: sem a tabela
-- o servidor joga a série e só não grava o vínculo. Só o servidor lê e escreve
-- (RLS ligada, sem policy).
-- Reversão: DROP TABLE "match_series_games";
CREATE TABLE "match_series_games" (
	"match_id" uuid PRIMARY KEY NOT NULL REFERENCES "match_history"("match_id") ON DELETE CASCADE,
	"series_id" uuid NOT NULL,
	"game" integer NOT NULL CHECK ("game" >= 1),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "match_series_games_series_id_idx" ON "match_series_games" ("series_id");
--> statement-breakpoint
ALTER TABLE "match_series_games" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $do$
BEGIN
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_series_games" FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON TABLE "match_series_games" FROM authenticated';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
		EXECUTE 'GRANT ALL ON TABLE "match_series_games" TO service_role';
	END IF;
END
$do$;
