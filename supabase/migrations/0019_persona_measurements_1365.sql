-- #1365: medições da régua das personas (cada versão contra os quatro bots
-- fixos). Só servidor: RLS sem policies e sem grants para anon/authenticated.
-- Sem esta tabela nada muda: só `pnpm personas:measure --apply` a usa.
CREATE TABLE "persona_measurements" (
	"ruler_version" text NOT NULL,
	"persona_id" text NOT NULL,
	"persona_version" integer NOT NULL,
	"player" text NOT NULL,
	"bot_level" text NOT NULL,
	"deck_id" text NOT NULL,
	"games" integer NOT NULL,
	"wins" integer NOT NULL,
	"unfinished" integer NOT NULL,
	"ci_low" double precision NOT NULL,
	"ci_high" double precision NOT NULL,
	"avg_turns" double precision NOT NULL,
	"avg_points" double precision NOT NULL,
	"avg_bot_points" double precision NOT NULL,
	"measured_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "persona_measurements_pk" PRIMARY KEY("ruler_version","persona_id","persona_version","player","bot_level"),
	CONSTRAINT "persona_measurements_version_check" CHECK ("persona_measurements"."persona_version" >= 0),
	CONSTRAINT "persona_measurements_player_check" CHECK ("persona_measurements"."player" in ('heuristic', 'planner')),
	CONSTRAINT "persona_measurements_level_check" CHECK ("persona_measurements"."bot_level" in ('facil', 'normal', 'dificil', 'mestre')),
	CONSTRAINT "persona_measurements_games_check" CHECK ("persona_measurements"."games" > 0 and "persona_measurements"."wins" >= 0 and "persona_measurements"."unfinished" >= 0 and "persona_measurements"."wins" + "persona_measurements"."unfinished" <= "persona_measurements"."games")
);
--> statement-breakpoint
ALTER TABLE "persona_measurements" ADD CONSTRAINT "persona_measurements_persona_id_personas_id_fk" FOREIGN KEY ("persona_id") REFERENCES "public"."personas"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "persona_measurements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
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
-- DROP TABLE IF EXISTS "persona_measurements";
